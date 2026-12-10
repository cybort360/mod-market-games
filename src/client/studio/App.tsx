import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { modeBlockers } from '../../market/sdk/support.ts';
import { Icon, I } from './Icon.tsx';
import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, Background, BackgroundVariant, MiniMap, Panel, useReactFlow, useViewport, applyNodeChanges, type Connection, type Edge, type Node, type NodeChange } from '@xyflow/react';
import { NODE_DEFS, nodeDef, type NodeCategory } from '../../game/graph/catalog.ts';
import type { GraphNode, VariableDef, ObjectiveDef } from '../../game/graph/model.ts';
import { gameRegistry, GAME_IDS, type GameId } from '../../game/registry.ts';
import { checkSpec, THEMES, validCover, MAX_COVER_CHARS, type GameSpec, type SpecRule } from '../../spec/schema.ts';
import { compileSpecMod } from '../../spec/mod.ts';
import { templates } from '../../spec/templates.ts';
import { DEMO_SEED, liquiditySpec } from '../../spec/liquidity.ts';
import { builtinObjects, builtinObject } from '../../market/sdk/builtins.ts';
import { ObjectEditor } from './ObjectEditor.tsx';
import { ProjectMenu } from './ProjectMenu.tsx';
import { objectReferences } from './object-references.ts';
import { validationNode } from './validation-node.ts';
import { ASSETS, metrics } from '../../market/metrics.ts';
import type { ModState } from '../../game/graph/runtime.ts';
import { cover } from '../art.ts';
import { api, type PublicUser, type Resolution } from '../api.ts';
import { BalancePanel, DEFAULT_SETUP, ManualValues, TestControls, prepareRun, type TestSetup } from './Testing.tsx';
type _Draft = { id: string; spec: GameSpec };
import { mountGame } from '../game/mount.ts';
import { GAME_PITCH, STUDIO_HOME, editedAgo } from './home.ts';
import { useHistory } from './history.ts';
import { ModNode, type ModNodeData } from './ModNode.tsx';
import { newNode, nextId, paramOptions, summary, supportedNodes } from './options.ts';
import { blankSpec, exportSpec, importSpec, projects, type Project } from './project.ts';
import { EXAMPLES } from '../../spec/examples.ts';
import { deleteGroup, instantiateGroup, listGroups, saveGroup, type NodeGroup } from './groups.ts';

const nodeTypes = { mod: ModNode };
/** Readable name for a resolved input: a game parameter's label or a Market Object's name. */
function inputLabel(spec: GameSpec, target: string): string {
  if (target.startsWith('m:')) { const id = target.slice(2); return builtinObject(id)?.name ?? spec.objects?.find((o) => o.id === id)?.name ?? id; }
  return gameRegistry[spec.game].parameters.find((p) => p.id === target)?.label ?? target;
}
/** Shift-click adds to the selection (as in most design tools); Cmd/Ctrl-click still works. */
const MULTI_SELECT_KEYS = ['Shift', 'Meta', 'Control'];
const NO_ISSUES: { path: string; message: string }[] = [];
const NO_VALUES: Record<string, number | boolean> = {};
const EMPTY_GRAPH: NonNullable<GameSpec['graph']> = { nodes: [], edges: [] };
const CATEGORIES: { id: NodeCategory; label: string }[] = [{ id: 'input', label: 'Inputs' }, { id: 'transform', label: 'Transformations' }, { id: 'logic', label: 'Logic' }, { id: 'action', label: 'Actions' }, { id: 'output', label: 'Outputs' }];
/** Market input shortcuts from the brief, each preset to a built-in Market Object. */
const MARKET_PRESETS: [string, string][] = [['Market price', 'mo.solana.price'], ['Market momentum', 'mo.solana.change-24h'], ['Trading volume', 'mo.solana-trending.volume-24h'], ['Liquidity', 'mo.solana-trending.liquidity'], ['Volatility', 'mo.solana.realized-vol-30d'], ['Sector performance', 'mo.category.artificial-intelligence.change-24h']];

export function mountStudio(el: HTMLElement, user: PublicUser | null): () => void {
  if (!document.querySelector('link[data-xyflow]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/xyflow.css'; l.dataset.xyflow = '1'; document.head.appendChild(l); }
  const root = createRoot(el);
  root.render(<Boundary><StudioRoot user={user} /></Boundary>);
  return () => root.unmount();
}

/** Shows studio crashes instead of an empty page; drafts are already autosaved. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  override componentDidCatch(error: Error) { console.error('MOD Studio crashed:', error); }
  override render() {
    return this.state.error ? <div className="notice error" data-testid="studio-crash">MOD Studio hit an error: {this.state.error.message}. Your draft was autosaved — <a href="/mod/studio"><u>back to projects</u></a>.</div> : this.props.children;
  }
}

function StudioRoot({ user }: { user: PublicUser | null }) {
  const q = new URLSearchParams(location.search);
  const [project, setProject] = useState<Project | null>(() => (q.get('project') ? projects.get(q.get('project')!) : null));
  const [error, setError] = useState<string | null>(null);
  const [community, setCommunity] = useState(false);
  useEffect(() => { api.config().then((c) => setCommunity(c.community)).catch(() => {}); }, []);
  const author = user?.displayName ?? 'Independent creator';
  const open = (p: Project) => { history.replaceState(null, '', `/mod/studio?project=${p.id}`); setProject(p); };
  useEffect(() => {
    // Legacy entry points: ?template=N and ?remix=ID create a project and open it.
    if (q.get('guided') === 'liquidity' && !q.get('project')) {
      const p: Project = { ...projects.create(liquiditySpec(author, q.get('rule') === 'reversed' ? 'reversed' : 'original')), guided: 'liquidity' };
      projects.save(p); open(p);
    }
    else if (q.get('template') !== null && !q.get('project')) { const t = templates[Number(q.get('template'))] ?? templates[0]!; open(projects.create({ ...structuredClone(t), author })); }
    else if (q.get('remix')) {
      api.publication(q.get('remix')!).then((e) => open(projects.create({ ...structuredClone(e.spec), title: `${e.spec.title.slice(0, 60)} remix`, author }, e.id, `${e.spec.title} by ${e.owner?.displayName ?? e.spec.author}`))).catch((e) => setError((e as Error).message));
    } else if (q.get('project') && !project) {
      // Not on this device: restore from the signed-in creator's server drafts.
      (user ? api.drafts() : Promise.resolve([])).then((ds) => {
        const d = ds.find((x) => x.id === q.get('project'));
        if (!d) return setError('Project not found on this device.');
        const p = cloudProject(d);
        projects.save(p); setProject(p);
      }).catch(() => setError('Project not found on this device.'));
    }
  }, []);
  if (error) return <div className="notice error">{error} <a href="/mod/studio"><u>Back to projects</u></a></div>;
  if (!project) return <ProjectList author={author} onOpen={open} user={user} />;
  return <ReactFlowProvider><Workspace key={project.id} initial={project} user={user} community={community} /></ReactFlowProvider>;
}

function projectMetadata(p: Project): Record<string, unknown> {
  return { parent: p.parent, parentTitle: p.parentTitle, gameId: p.gameId, gameSlug: p.gameSlug, publishedId: p.publishedId, guided: p.guided };
}

function cloudProject(d: Awaited<ReturnType<typeof api.drafts>>[number]): Project {
  return { ...(d.project ?? {}), id: d.id, spec: importSpec(JSON.stringify(d.spec)), parent: typeof d.project?.parent === 'string' ? d.project.parent : null, createdAt: d.updatedAt, updatedAt: d.updatedAt, versions: [] } as Project;
}

function ProjectList({ author, onOpen, user }: { author: string; onOpen: (p: Project) => void; user: PublicUser | null }) {
  const [list, setList] = useState(projects.list());
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [doomed, setDoomed] = useState<Project | null>(null);
  const remove = (p: Project) => setDoomed(p);
  const [cloud, setCloud] = useState<Awaited<ReturnType<typeof api.drafts>>>([]);
  const [cloudError, setCloudError] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(!!user);
  const loadCloud = () => { setCloudLoading(true); setCloudError(false); api.drafts().then(setCloud).catch(() => setCloudError(true)).finally(() => setCloudLoading(false)); };
  useEffect(() => { if (user) loadCloud(); }, [user]);

  return (
    <div className="studio-home" data-testid="studio-home">
      <header className="sh-head">
        <div><h1>{STUDIO_HOME.title}</h1><p>{STUDIO_HOME.description}</p></div>
        <button className="secondary small" onClick={() => fileRef.current?.click()}>Import spec…</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden data-testid="import-file" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const spec = importSpec(await f.text()); onOpen(projects.create({ ...spec, title: `${spec.title.slice(0, 60)} (imported)`, author })); } catch (err) { setMsg((err as Error).message); } }} />
      </header>
      {msg ? <div className="notice error" data-testid="import-error">{msg}</div> : null}
      <div className="notice warn studio-mobile-note">The studio is built for desktop screens (1024px and wider). You can browse and preview here, but editing the rules graph works best with a mouse and keyboard.</div>
      {list.length ? <section className="sh-section" aria-labelledby="sh-drafts">
        <div className="sh-title"><h3 id="sh-drafts">Your drafts</h3><small>{list.length} on this device</small></div>
        <ul className="drafts">{list.map((p) => <li key={p.id} className="draft">
          <button className="draft-open" onClick={() => onOpen(p)} title={`Open “${p.spec.title}”`}>
            <span className="draft-cover" aria-hidden="true" dangerouslySetInnerHTML={{ __html: cover({ game: p.spec.game }) }} />
            <span className="draft-text"><b>{p.spec.title}</b><small>{gameRegistry[p.spec.game].title} · edited {editedAgo(p.updatedAt)}{p.versions.length ? ` · ${p.versions.length} saved ${p.versions.length === 1 ? 'version' : 'versions'}` : ''}</small></span>
          </button>
          <div className="draft-actions">
            <button className="ghost small tb-icon" aria-label={`Duplicate “${p.spec.title}”`} title="Duplicate" onClick={() => { projects.duplicate(p.id); setList(projects.list()); }}><Icon icon={I.copy} size={16} /></button>
            <button className="ghost small tb-icon draft-delete" aria-label={`Delete “${p.spec.title}”`} title="Delete" onClick={() => remove(p)}><Icon icon={I.remove} size={16} /></button>
          </div>
        </li>)}</ul>
      </section> : null}
      {user ? <section className="sh-section" aria-label="Cloud drafts">
        <div className="sh-title"><h3>Saved to your account</h3><button className="secondary small" onClick={loadCloud} disabled={cloudLoading}>{cloudLoading ? 'Loading…' : 'Refresh cloud drafts'}</button></div>
        {cloudError ? <div className="notice error">Cloud drafts did not load. Check your connection and select Refresh cloud drafts.</div> : cloudLoading ? <p role="status">Loading account drafts…</p> : cloud.length ? <ul className="drafts">{cloud.map((d) => <li className="draft" key={d.id}><button className="draft-open" onClick={() => { try { const p = cloudProject(d); if (projects.get(d.id)) { const copy = projects.duplicate(d.id); if (!copy) throw new Error('Unable to preserve the local copy. Export the project before opening the cloud copy.'); } projects.save(p); onOpen(p); } catch (e) { setMsg((e as Error).message); } }}><span className="draft-text"><b>{d.title}</b><small>Cloud copy · saved {editedAgo(d.updatedAt)}{projects.get(d.id) ? ' · local copy preserved as a duplicate when opened' : ''}</small></span></button></li>)}</ul> : <p className="muted">Open a project to save a copy to your account.</p>}
      </section> : <p className="notice"><a href="/mod/signup?next=%2Fmod%2Fstudio">Create an account</a> or <a href="/mod/account?next=%2Fmod%2Fstudio">sign in</a> to save drafts across devices. Local drafts stay on this browser.</p>}
      <section className="studio-guide-start panel" aria-label="Guided first game">
        <div><h3>{STUDIO_HOME.guidedTitle}</h3><p>{STUDIO_HOME.guidedDescription}</p></div>
        <a className="button amber" href="/mod/studio?guided=liquidity">Start guided game</a>
      </section>
      <section className="sh-section" aria-labelledby="sh-new">
        <div className="sh-title"><h3 id="sh-new">Start a new game</h3><small>Blank starts with only the required market settings. The template adds the full set.</small></div>
        <div className="sh-games">{GAME_IDS.map((g) => { const ti = templates.findIndex((t) => t.game === g); return <article key={g} className="sh-game" data-identity={g}>
          <span className="cover" aria-hidden="true" dangerouslySetInnerHTML={{ __html: cover({ game: g }) }} />
          <div className="sh-game-text"><h4>{gameRegistry[g].title}</h4><p>{GAME_PITCH[g]}</p></div>
          <div className="sh-game-actions">
            <button className="small" data-testid={`new-${g}`} onClick={() => onOpen(projects.create(blankSpec(g, author)))}><Icon icon={I.plus} size={15} />Blank game</button>
            {ti >= 0 ? <button className="secondary small" data-testid={`template-${ti}`} onClick={() => onOpen(projects.create({ ...structuredClone(templates[ti]!), author }))}>Use template</button> : null}
          </div>
        </article>; })}</div>
      </section>
      <section className="sh-section" aria-labelledby="sh-examples">
        <div className="sh-title"><h3 id="sh-examples">Learn from an example</h3><small>Small projects that each show one rules pattern. Open one and change it.</small></div>
        <div className="examples">{EXAMPLES.map((x) => <button key={x.id} className="example" data-testid={`template-${x.id}`} onClick={() => onOpen(projects.create(x.build(author)))}>
          <span className="example-top"><b>{x.title}</b><span className="example-game">{gameRegistry[x.game].title}</span></span><small>{x.teaches}</small>
        </button>)}</div>
      </section>
      {doomed ? <ConfirmDelete title={`Delete “${doomed.spec.title}”?`} onClose={() => setDoomed(null)} onConfirm={() => { projects.remove(doomed.id); setList(projects.list()); }}
        body={<>This removes the draft{doomed.versions.length ? <> and its {doomed.versions.length} saved {doomed.versions.length === 1 ? 'version' : 'versions'}</> : null} from this device. It can’t be undone.{doomed.publishedId ? ' Games you already published stay on MOD.' : ''}</>} /> : null}
    </div>
  );
}

type Tab = 'components' | 'market' | 'variables' | 'objectives';
type Bottom = 'preview' | 'debugger' | 'timeline' | 'balance';

function Workspace({ initial, user, community }: { initial: Project; user: PublicUser | null; community: boolean }) {
  const hist = useHistory<GameSpec>(initial.spec);
  const spec = hist.value;
  const [project, setProject] = useState(initial);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [localFailed, setLocalFailed] = useState(false);
  const [cloudState, setCloudState] = useState<'pending' | 'saving' | 'saved' | 'failed'>('pending');
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>('components');
  const [bottom, setBottom] = useState<Bottom>('preview');
  const [libraryHidden, setLibraryHidden] = useState(() => matchMedia('(max-width: 1100px)').matches);
  const [inspectorHidden, setInspectorHidden] = useState(() => matchMedia('(max-width: 720px)').matches);
  const [focusTest, setFocusTest] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const testDockRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [edgeSel, setEdgeSel] = useState<string[]>([]);
  const [objEdit, setObjEdit] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [modal, setModal] = useState<'history' | 'shortcuts' | 'publish' | null>(null);
  const [doomedObject, setDoomedObject] = useState<string | null>(null);
  const [doomedGroup, setDoomedGroup] = useState<NodeGroup | null>(null);
  const [published, setPublished] = useState<{ id: string; slug?: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishBusy = useRef(false);
  const [pubForm, setPubForm] = useState({ visibility: 'public', notes: '', category: '' });
  const [setup, setSetup] = useState<TestSetup>(() => initial.guided ? { ...DEFAULT_SETUP, scenario: 'storm', dataSeed: DEMO_SEED, gameSeed: DEMO_SEED } : DEFAULT_SETUP);
  const historicalBlocked = useMemo(() => modeBlockers(spec, 'historical'), [spec]);
  const historicalNote = historicalBlocked.length ? `No historical data for: ${historicalBlocked.map((b) => b.source).join(', ')}` : null;
  // If the bindings change so Historical no longer works, fall back instead of leaving a dead mode selected.
  useEffect(() => { if (setup.source === 'historical' && historicalBlocked.length) setSetup((t) => ({ ...t, source: 'sandbox' })); }, [historicalBlocked, setup.source]);
  const [preview, setPreview] = useState<{ resolution: Resolution | null; error: string | null; running: boolean; mod: ModState | null; note?: string; seed?: number; params?: Record<string, number | null> }>({ resolution: null, error: null, running: false, mod: null });
  const previewRef = useRef<HTMLDivElement>(null);
  const previewSeq = useRef(0);
  const [testedSpec, setTestedSpec] = useState<string | null>(null);
  const previewGame = useRef<{ dispose(): void } | null>(null);
  const rf = useReactFlow();
  const say = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 4000); };
  const update = (next: GameSpec, key?: string) => hist.set(next, key);
  const graph = spec.graph ?? EMPTY_GRAPH;
  const setGraph = (g: typeof graph, key?: string) => update({ ...spec, graph: g }, key);

  // Autosave every change to the local draft.
  // Autosave reads the latest project through a ref: a timer scheduled before a publish must not
  // overwrite the project's new game link with a stale copy.
  const projectRef = useRef(project); projectRef.current = project;
  const specRef = useRef(spec); specRef.current = spec;
  useEffect(() => {
    const flush = () => { projects.save({ ...projectRef.current, spec: specRef.current }); };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, []);

  useEffect(() => { const t = setTimeout(() => { const p = { ...projectRef.current, spec }; const ok = projects.save(p); setLocalFailed(!ok); if (ok) setSavedAt(new Date().toLocaleTimeString()); setProject(p); }, 300); return () => clearTimeout(t); }, [spec]);
  // Signed-in creators also keep a server copy of the draft (dashboard, other devices).
  useEffect(() => {
    if (!user || !community) return;
    let active = true; setCloudState('pending');
    const t = setTimeout(() => {
      setCloudState('saving');
      const p = projectRef.current;
      const metadata = projectMetadata(p);
      api.saveDraft(p.id, spec.title || 'Untitled', spec, metadata).then(() => { if (active) setCloudState('saved'); }).catch(() => { if (active) setCloudState('failed'); });
    }, 1500);
    return () => { active = false; clearTimeout(t); };
  }, [spec, user, community, saveAttempt, project.gameId, project.publishedId]);
  useEffect(() => {
    const reconnect = () => setSaveAttempt((n) => n + 1);
    window.addEventListener('online', reconnect); return () => window.removeEventListener('online', reconnect);
  }, []);


  const check = useMemo(() => checkSpec(spec), [spec]);
  const issues = useMemo(() => (check.ok ? NO_ISSUES : check.issues), [check]);
  const nodeIssues = useMemo(() => { const m = new Map<string, string[]>(); for (const i of issues) { const id = validationNode(spec, i.path); if (id) m.set(id, [...(m.get(id) ?? []), i.message]); } return m; }, [issues, spec]);
  const values = preview.mod?.lastValues ?? NO_VALUES;
  const testSignature = useMemo(() => JSON.stringify({ spec: check.ok ? check.spec : spec, setup }), [check, spec, setup]);
  const previewStale = testedSpec !== null && testedSpec !== testSignature;

  const [rfNodes, setRfNodes] = useState<Node[]>([]);
  useEffect(() => {
    setRfNodes((prev) => graph.nodes.map((n) => {
      const old = prev.find((p) => p.id === n.id);
      const data: ModNodeData = { nodeType: n.type, params: n.params, issues: nodeIssues.get(n.id) ?? [], summary: summary(spec, n), values: Object.fromEntries(Object.entries(values).filter(([k]) => k.startsWith(`${n.id}.`)).map(([k, v]) => [k.slice(n.id.length + 1), v])) };
      // Keep React Flow's measurements (width/height/handle bounds); without them edges cannot render.
      return { ...(old ?? {}), id: n.id, type: 'mod', position: old?.dragging ? old.position : n.position, data, selected: selected.includes(n.id) };
    }));
  }, [graph.nodes, nodeIssues, values, selected, spec]);
  const rfEdges: Edge[] = useMemo(() => graph.edges.map((e) => ({ id: e.id, source: e.from.node, sourceHandle: e.from.port, target: e.to.node, targetHandle: e.to.port, selected: edgeSel.includes(e.id), animated: values[`${e.from.node}.${e.from.port}`] === true, className: `edge-${portType(e.from.node, e.from.port)}` })), [graph.edges, edgeSel, values]);

  function portType(nodeId: string, port: string, dir: 'in' | 'out' = 'out') {
    const n = graph.nodes.find((x) => x.id === nodeId); const d = n && nodeDef(n.type);
    return (dir === 'out' ? d?.outputs : d?.inputs)?.find((p) => p.id === port)?.type;
  }
  const connectionError = (c: Connection | { source: string; sourceHandle: string | null; target: string; targetHandle: string | null }): string | null => {
    if (!c.sourceHandle || !c.targetHandle) return 'Connect an output port to an input port';
    if (c.source === c.target) return 'A node cannot connect to itself';
    const a = portType(c.source, c.sourceHandle, 'out'), b = portType(c.target, c.targetHandle, 'in');
    if (!a || !b) return 'Unknown port';
    if (a !== b) return `Type mismatch: ${a} output cannot feed a ${b} input`;
    if (graph.edges.some((e) => e.to.node === c.target && e.to.port === c.targetHandle)) return 'That input already has a connection — delete it first';
    // Reject connections that would create a cycle.
    const reach = (from: string, to: string): boolean => from === to || graph.edges.filter((e) => e.from.node === from).some((e) => reach(e.to.node, to));
    if (reach(c.target, c.source)) return 'That connection would create a cycle';
    return null;
  };
  const connect = (c: Connection) => {
    const why = connectionError(c);
    if (why) return say(why);
    setGraph({ ...graph, edges: [...graph.edges, { id: nextId('e', graph.edges.map((e) => e.id)), from: { node: c.source!, port: c.sourceHandle! }, to: { node: c.target!, port: c.targetHandle! } }] });
  };
  const addNode = (type: string, overrides: Record<string, number | string> = {}, at?: { x: number; y: number }) => {
    const id = nextId(type.slice(0, 4), graph.nodes.map((n) => n.id));
    const pos = at ?? { x: 40 + (graph.nodes.length % 4) * 240, y: 40 + Math.floor(graph.nodes.length / 4) * 170 };
    setGraph({ ...graph, nodes: [...graph.nodes, newNode(spec, type, id, pos, overrides)] });
    setSelected([id]);
    setInspectorHidden(false);
    return id;
  };
  const deleteSelection = () => {
    if (!selected.length && !edgeSel.length) return;
    setGraph({ nodes: graph.nodes.filter((n) => !selected.includes(n.id)), edges: graph.edges.filter((e) => !edgeSel.includes(e.id) && !selected.includes(e.from.node) && !selected.includes(e.to.node)) });
    setSelected([]); setEdgeSel([]);
  };
  const duplicateSelection = () => {
    if (!selected.length) return;
    const ids = graph.nodes.map((n) => n.id), map = new Map<string, string>();
    const copies = graph.nodes.filter((n) => selected.includes(n.id)).map((n) => { const id = nextId(n.type.slice(0, 4), [...ids, ...map.values()]); map.set(n.id, id); return { ...structuredClone(n), id, position: { x: n.position.x + 40, y: n.position.y + 40 } }; });
    const edges = graph.edges.filter((e) => map.has(e.from.node) && map.has(e.to.node)).map((e, i) => ({ id: nextId('e', [...graph.edges.map((x) => x.id), ...Array.from({ length: i }, (_, k) => `dup${k}`)]) + `d${i}`, from: { ...e.from, node: map.get(e.from.node)! }, to: { ...e.to, node: map.get(e.to.node)! } }));
    setGraph({ nodes: [...graph.nodes, ...copies], edges: [...graph.edges, ...edges] });
    setSelected([...map.values()]);
  };
  const [groups, setGroups] = useState<NodeGroup[]>(() => listGroups());
  const insertGroup = (g: NodeGroup) => {
    if (graph.nodes.length + g.nodes.length > 64) return say('That group would take the graph past 64 nodes.');
    const at = { x: 40, y: graph.nodes.length ? Math.max(...graph.nodes.map((n) => n.position.y)) + 200 : 40 };
    const add = instantiateGroup(g, graph, at);
    setGraph({ nodes: [...graph.nodes, ...add.nodes], edges: [...graph.edges, ...add.edges] });
    setSelected(add.ids);
    say(`Inserted “${g.name}”. Check the Rules debugger if any setting refers to something this project doesn’t have.`);
  };
  const saveVersion = (label = 'Saved version') => { const p = projects.addVersion({ ...project, spec }, label); setProject(p); say(`${label} · ${p.versions.length} in history`); };

  async function runPreview() {
    const request = ++previewSeq.current;
    setBottom('preview');
    testDockRef.current?.scrollIntoView({ block: 'start' });
    previewGame.current?.dispose();
    if (!check.ok) { setPreparing(false); setPreview({ resolution: null, error: `Fix ${issues.length} validation issue(s) first (see Rules debugger).`, running: false, mod: null }); return; }
    setPreparing(true);
    setPreview((p) => ({ ...p, running: true, error: null }));
    try {
      const run = await prepareRun(check.spec, setup);
      if (request !== previewSeq.current) return;
      setPreview({ resolution: run.resolution, error: null, running: true, mod: null, note: run.note, params: run.params });
      const el = previewRef.current!;
      const g = mountGame(el, check.spec, run.params, { saveKey: `studio:${project.id}`, ...(run.timeline ? { timeline: run.timeline } : {}), ...(setup.gameSeed !== null ? { seed: setup.gameSeed } : {}) });
      previewGame.current = g;
      const ctl = g.controller();
      if (ctl) { setTestedSpec(JSON.stringify({ spec: check.spec, setup })); const tick = () => { const c = g.controller(); setPreview((p) => ({ ...p, mod: (c?.state as { mod?: ModState } | undefined)?.mod ?? null, seed: c?.session.seed })); }; ctl.subscribe(tick); tick(); }
    } catch (e) { if (request === previewSeq.current) setPreview({ resolution: null, error: (e as Error).message, running: false, mod: null }); }
    finally { if (request === previewSeq.current) setPreparing(false); }
  }
  useEffect(() => () => { previewSeq.current++; previewGame.current?.dispose(); }, []);

  async function publish(confirmed = false) {
    if (publishBusy.current) return;
    if (!check.ok) { showDebugger(); return say(`Publishing blocked: ${issues.length} validation issue(s).`); }
    if (!user && community && !(await api.config()).anonymousPublishing) { location.href = `/mod/account?next=${encodeURIComponent(`/mod/studio?project=${project.id}`)}`; return; }
    if (user && community && !confirmed) return setModal('publish');
    publishBusy.current = true; setPublishing(true);
    try {
      const r = await api.resolve(check.spec, { mode: 'sandbox', scenario: 'normal', seed: 42 });
      const missing = r.bindings.filter((b) => b.value === null);
      if (missing.length) { showDebugger(); return say(`Publishing blocked: ${missing.map((m) => m.target).join(', ')} cannot be resolved.`); }
      if (user && community) {
        // Platform publishing: first release creates the game (stable URL); later ones add immutable versions.
        const g = project.gameId ? await api.releaseVersion(project.gameId, check.spec, pubForm.notes) : await api.createGame(check.spec, pubForm.visibility, pubForm.notes || 'Initial release', project.parent, pubForm.category || undefined);
        const p = projects.addVersion({ ...projectRef.current, spec, publishedId: g.currentVersion!, gameId: g.id, gameSlug: g.slug }, `Published ${g.currentVersion!.slice(0, 8)}`);
        projectRef.current = p;
        setProject(p);
        // Persist stable publication identity before showing a link that leaves Studio.
        try { await api.saveDraft(p.id, spec.title || 'Untitled', spec, projectMetadata(p)); }
        catch { setCloudState('failed'); say('Published successfully. Cloud draft update failed. Keep the device copy and retry the cloud save.'); }
        setPublished({ id: g.currentVersion!, slug: g.slug }); setModal(null);
        return;
      }
      const item = await api.publish(check.spec, project.publishedId ?? project.parent);
      const p = projects.addVersion({ ...project, spec, publishedId: item.id }, `Published ${item.id.slice(0, 8)}`);
      setProject(p); setPublished({ id: item.id });
    } catch (e) { say((e as Error).message); }
    finally { publishBusy.current = false; setPublishing(false); }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      if (mod && k === 's') { e.preventDefault(); saveVersion(); return; }
      if (typing || modal || doomedGroup || doomedObject) return;
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); hist.undo(); }
      else if (mod && ((k === 'z' && e.shiftKey) || k === 'y')) { e.preventDefault(); hist.redo(); }
      else if (mod && k === 'd') { e.preventDefault(); duplicateSelection(); }
      else if (mod && k === 'enter') { e.preventDefault(); void runPreview(); }
      else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSelection(); }
      else if (k === '?') setModal('shortcuts');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setRfNodes((ns) => applyNodeChanges(changes, ns));
    const ended = changes.filter((c): c is NodeChange & { type: 'position'; id: string; dragging?: boolean; position?: { x: number; y: number } } => c.type === 'position' && c.dragging === false);
    if (ended.length) {
      const pos = new Map(rfNodesRef.current.map((n) => [n.id, n.position]));
      setGraph({ ...graph, nodes: graph.nodes.map((n) => (ended.some((c) => c.id === n.id) && pos.get(n.id) ? { ...n, position: { x: Math.round(pos.get(n.id)!.x), y: Math.round(pos.get(n.id)!.y) } } : n)) });
    }
  }, [graph]);
  const rfNodesRef = useRef(rfNodes); rfNodesRef.current = rfNodes;
  // React Flow requires a memoized selection handler (an inline one re-subscribes every render and loops).
  const onSelectionChange = useCallback(({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) => {
    const n = nodes.map((x) => x.id).sort(), ed = edges.map((x) => x.id).sort();
    setSelected((s) => (s.join() === n.join() ? s : n));
    setEdgeSel((s) => (s.join() === ed.join() ? s : ed));
    if (n.length) setObjEdit(null);
  }, []);

  const [revealNode, setRevealNode] = useState<string | null>(null);
  const showDebugger = () => { setBottom('debugger'); requestAnimationFrame(() => testDockRef.current?.scrollIntoView({ block: 'start' })); };
  const inspectIssue = (id: string) => {
    setFocusTest(false); setInspectorHidden(false); setObjEdit(null); setSelected([id]); setEdgeSel([]); setRevealNode(id);
  };
  useEffect(() => {
    if (!revealNode || focusTest) return;
    const timer = setTimeout(() => {
      const node = rf.getNode(revealNode);
      if (node) void rf.fitView({ nodes: [node], padding: 0.6, maxZoom: 1, duration: 0 });
      const element = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${revealNode}"]`);
      element?.scrollIntoView({ block: 'center' }); element?.focus({ preventScroll: true });
      setRevealNode(null);
    }, 80);
    return () => clearTimeout(timer);
  }, [revealNode, focusTest, rf]);
  const deleteObject = (id: string) => {
    // Recheck current references at confirmation time. Referenced objects stay intact.
    if (objectReferences(spec, id).length) return;
    update({ ...spec, objects: spec.objects!.filter(o => o.id !== id) });
    if (objEdit === id) setObjEdit(null);
    say('Market object deleted. Use Undo to restore.');
  };

  const selNode = selected.length === 1 ? graph.nodes.find((n) => n.id === selected[0]) : undefined;
  const def = gameRegistry[spec.game];

  return (
    <div className="workspace" data-testid="workspace" data-library={libraryHidden ? 'closed' : 'open'} data-inspector={inspectorHidden ? 'closed' : 'open'} data-test-focus={focusTest ? 'on' : 'off'}>
      <div className="ws-top" role="toolbar" aria-label="Project">
        <div className="tb-group tb-project">
          <a className="button ghost small tb-back" href="/mod/studio"><Icon icon={I.back} size={16} /> Projects</a>
          <span className="tb-sep" aria-hidden="true" />
          <div className="tb-title"><b data-testid="ws-title">{spec.title}</b>
            <small><span>{def.title}</span>{project.parent ? <span data-testid="remix-of">Remix of {project.parentTitle ?? project.parent.slice(0, 8)}</span> : null}<span className={savedAt ? 'tb-saved' : ''} data-testid="autosave">{localFailed ? 'Device save failed' : savedAt ? `Draft saved ${savedAt}` : 'Draft'}</span></small></div>
        </div>
        <div className="tb-group tb-edit">
          <button className="ghost small tb-icon" data-testid="undo" disabled={!hist.canUndo} onClick={hist.undo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon icon={I.undo} size={16} /></button>
          <button className="ghost small tb-icon" data-testid="redo" disabled={!hist.canRedo} onClick={hist.redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon icon={I.redo} size={16} /></button>
          <span className="tb-sep" aria-hidden="true" />
          <button className="ghost small" data-testid="save-version" onClick={() => saveVersion()} title="Ctrl+S"><Icon icon={I.save} size={15} />Save version</button>
          <span className="tb-sep" aria-hidden="true" />
          <button className="ghost small" data-testid="toggle-library" aria-expanded={!libraryHidden && !focusTest} aria-controls="studio-library" onClick={() => { setFocusTest(false); setLibraryHidden(focusTest ? false : !libraryHidden); }}>Library</button>
          <button className="ghost small" data-testid="toggle-inspector" aria-expanded={!inspectorHidden && !focusTest} aria-controls="studio-inspector" onClick={() => { setFocusTest(false); setInspectorHidden(focusTest ? false : !inspectorHidden); }}>Inspector</button>
          <ProjectMenu>
          <button className="ghost small" data-testid="open-history" onClick={() => setModal('history')}><Icon icon={I.history} size={15} />History ({project.versions.length})</button>
          <button className="ghost small" data-testid="export" onClick={() => { try { const blob = new Blob([exportSpec(spec)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${spec.title.replace(/[^\w-]+/g, '-').toLowerCase()}.mod.json`; a.click(); URL.revokeObjectURL(a.href); } catch (e) { say((e as Error).message); } }}><Icon icon={I.download} size={15} />Export</button>
          <button className="ghost small" onClick={() => setModal('shortcuts')} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts"><Icon icon={I.help} size={16} />Keyboard shortcuts</button>
          </ProjectMenu>
        </div>
        <div className="tb-group tb-ship">
          <button className={`ws-status tb-status ${check.ok ? 'good' : 'bad'}`} data-testid="validation" onClick={showDebugger} title={check.ok ? 'Open the rules debugger' : issues.map((i) => `${i.path ? i.path + ' ' : ''}${i.message}`).join('\n')}>{check.ok ? <><Icon icon={I.done} size={14} /> <span>{`Valid · ${graph.nodes.length} nodes, ${graph.edges.length} connections`}</span></> : <><Icon icon={I.warn} size={14} /> <span>{`${issues.length} issue(s): ${issues[0]!.path ? issues[0]!.path + ' ' : ''}${issues[0]!.message}`}</span></>}</button>
          <button className="amber small" data-testid="run-test" onClick={() => void runPreview()} disabled={preparing} title="Ctrl+Enter"><Icon icon={preparing ? I.hourglass : I.play} size={14} />{preparing ? 'Resolving…' : 'Test game'}</button>
          <button id="publish" className="small" data-testid="publish" onClick={() => void publish()} disabled={!check.ok || publishing}>{project.gameId ? 'Release version' : 'Publish'}</button>
        </div>
      </div>
      {project.guided ? <section className="studio-guide panel" aria-label="Guided creation" data-testid="creation-guide">
        <div><h2>Your first market rule</h2><p>Start with synthetic Storm and fixed seeds. Use the test controls below to explore other inputs.</p></div>
        <ol>
          <li><b>1. Choose a rule</b><span>Solana trending-pool liquidity sets debris density.</span><div className="row">
            {(['original', 'reversed'] as const).map((rule) => { const low = rule === 'original' ? 90 : 20; const active = spec.rules.some((r) => r.target === 'density' && 'object' in r && r.object === 'mo.solana-trending.liquidity' && r.low === low && r.high === 110 - low); return <button key={rule} className="secondary small" data-testid={`guide-${rule}`} aria-pressed={active} onClick={() => { update({ ...spec, rules: spec.rules.map((r) => r.target === 'density' ? { target: 'density', object: 'mo.solana-trending.liquidity', low, high: 110 - low } : r) }); setSetup({ ...DEFAULT_SETUP, scenario: 'storm', dataSeed: DEMO_SEED, gameSeed: DEMO_SEED }); }}>{rule === 'original' ? 'Thin liquidity, more debris' : 'Thin liquidity, less debris'}</button>; })}
          </div></li>
          <li><b>2. Test your version</b><span>{testedSpec === testSignature ? 'Current rules tested. Try steering through the course below.' : 'Run the course, then reverse the rule and test again.'}</span><button className="secondary small" disabled={!check.ok} onClick={() => { void runPreview(); previewRef.current?.scrollIntoView({ block: 'start' }); }}>Test guided game</button></li>
          <li><b>3. Publish and share</b><span>Give your game a name in Project settings. Publishing preserves this version.</span><button className="small" disabled={!check.ok} onClick={() => void publish()}>Publish your version</button></li>
        </ol>
      </section> : null}
      {localFailed ? <div className="notice error" role="alert">Device storage is full or unavailable. Keep this page open and export your project from the Project menu.</div> : null}
      {user && community ? <div className={`notice ${cloudState === 'failed' ? 'error' : ''}`} data-testid="cloud-save" role="status">{cloudState === 'saved' ? 'Saved to your account. Open this project from cloud drafts on another device.' : cloudState === 'failed' ? <>Cloud save failed. Your device copy is separate. <button className="secondary small" onClick={() => setSaveAttempt((n) => n + 1)}>Retry cloud save</button> <a href={`/mod/account?next=${encodeURIComponent(`/mod/studio?project=${project.id}`)}`}>Sign in again</a></> : 'Saving to your account…'} <a href="/mod/me#settings">Set up account recovery</a></div> : <p className="notice"><a href={`/mod/account?next=${encodeURIComponent(`/mod/studio?project=${project.id}`)}`}>Sign in to publish and save to your account</a>. Your draft stays on this browser.</p>}
      {published ? <div className="notice good" data-testid="published">Published immutable version · <a className="publishlink" href={`/mod/p/${published.id}`}><u>Open public game</u> <Icon icon={I.external} size={14} /></a> <code>{location.origin}/mod/p/{published.id}</code><button className="secondary small" data-testid="copy-published-link" onClick={async () => { try { await navigator.clipboard.writeText(`${location.origin}/mod/p/${published.id}`); say('Public game link copied.'); } catch { say(`Copy this link: ${location.origin}/mod/p/${published.id}`); } }}>Copy game link</button>{published.slug ? <> · <a data-testid="game-page" href={`/mod/g/${published.slug}`}><u>Game page (stable URL)</u> <Icon icon={I.external} size={14} /></a></> : null}</div> : null}
      {toast ? <div className="notice" role="status" data-testid="toast">{toast}</div> : null}
      <div className="ws-main" hidden={focusTest}>
        <aside className="ws-left panel" id="studio-library" aria-label="Studio library" hidden={libraryHidden}><div className="ws-panel-head"><b>Library</b><span>Build your rules</span></div>
          <div className="sidetabs" role="tablist" aria-label="Building blocks">{(['components', 'market', 'variables', 'objectives'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className="sidetab" data-testid={`tab-${t}`} onClick={() => setTab(t)}>{t === 'components' ? 'Nodes' : t[0]!.toUpperCase() + t.slice(1)}</button>)}</div>
          <div className="sidebody">
          {tab === 'components' ? <Palette spec={spec} onAdd={(t, o) => addNode(t, o)} groups={groups} onInsertGroup={insertGroup} onDeleteGroup={(g) => setDoomedGroup(g)} /> : null}
          {tab === 'market' ? <MarketLibrary spec={spec} update={update} onAdd={(id) => addNode('market', { object: id })} onEdit={(id) => { setObjEdit(id); setSelected([]); setInspectorHidden(false); }} onDelete={setDoomedObject} /> : null}
          {tab === 'variables' ? <Variables spec={spec} update={update} /> : null}
          {tab === 'objectives' ? <Objectives spec={spec} update={update} /> : null}
          </div>
        </aside>
        <section className="ws-canvas" data-testid="canvas" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const t = e.dataTransfer.getData('application/mod-node'); if (!t) return; const [type, extra] = t.split('|'); addNode(type!, extra ? { object: extra } : {}, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })); }}>
          <header className="canvas-head"><b>Rules graph</b><span>Drag between ports to connect nodes</span></header>
          <div className="ws-flow">
          <ReactFlow nodes={rfNodes} edges={rfEdges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onConnect={connect} isValidConnection={(c) => !connectionError(c as Connection)}
            onSelectionChange={onSelectionChange}
            colorMode="dark" deleteKeyCode={null} multiSelectionKeyCode={MULTI_SELECT_KEYS} fitView fitViewOptions={{ maxZoom: 1 }} minZoom={0.2} maxZoom={2} proOptions={{ hideAttribution: false }}
            connectionLineStyle={{ stroke: 'var(--paper)', strokeWidth: 1.75, strokeDasharray: '5 4' }}>
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.3} />
            <CanvasControls />
            {graph.nodes.length ? <MiniMap pannable zoomable position="bottom-right" style={{ width: 148, height: 96 }} ariaLabel="Overview of the rules graph" /> : null}
          </ReactFlow>
          {!graph.nodes.length ? <div className="canvas-empty" data-testid="canvas-empty"><b>Your rules graph is empty</b><p>Click or drag a node from the <strong>Nodes</strong> tab to place it here. Then drag from an output dot to an input dot to connect them.</p><small>Start with a Market Object: it feeds live market values into your rules.</small></div> : null}
          </div>
        </section>
        <aside className="ws-right panel" id="studio-inspector" data-testid="inspector" aria-label="Inspector" hidden={inspectorHidden}>
          <div className="ws-panel-head inspector-panel-head"><b>Inspector</b><button className="ghost small" data-testid="project-settings-button" onClick={() => { setSelected([]); setEdgeSel([]); setObjEdit(null); }}>Project</button></div>
          {objEdit ? <ObjectEditor key={objEdit + JSON.stringify(spec.objects?.find(o => o.id === objEdit))} spec={spec} id={objEdit} update={s => { update(s); say('Market object applied.'); }} onClose={() => setObjEdit(null)} />
            : selNode ? <NodeInspector key={selNode.id} spec={spec} node={selNode} graph={graph} setGraph={setGraph} connectionError={connectionError} onDelete={deleteSelection} onDuplicate={duplicateSelection} issues={nodeIssues.get(selNode.id) ?? []} />
            : selected.length > 1 ? <div className="insp"><header className="insp-head"><h3>{selected.length} nodes selected</h3><p>Shift-click a node to add or remove it.</p></header>
              <div className="insp-actions"><button className="secondary small" onClick={duplicateSelection} title="Ctrl+D">Duplicate</button><button className="ghost small danger" onClick={deleteSelection} title="Delete or Backspace">Delete</button></div>
              <form className="insp-section" data-testid="save-group" onSubmit={(e) => { e.preventDefault(); const name = new FormData(e.currentTarget).get('name'); const g = saveGroup(String(name ?? ''), spec.game, graph, selected); if (g) { setGroups(listGroups()); say(`Saved group “${g.name}” (${g.nodes.length} nodes). Find it under Nodes → Your groups.`); e.currentTarget.reset(); } else say('Could not save the group: give it a name (and keep it to 32 nodes or fewer).'); }}>
                <h4>Reuse these nodes</h4><p className="insp-hint">Save them as a group to insert into any project on this device.</p><label>Group name<input name="name" maxLength={40} required placeholder="e.g. Volatility alarm" data-testid="group-name" /></label><button className="secondary small" type="submit">Save as group</button></form></div>
            : <ProjectSettings spec={spec} update={update} user={user} />}
        </aside>
      </div>
      <div className="ws-bottom panel testpanel" ref={testDockRef} role="region" aria-label="Test workspace">
        <div className="testpanel-title"><div><h2>Test your game</h2><p>Choose market inputs, run the draft, and inspect the result.</p></div><div className="row"><button className="secondary small" data-testid="focus-test-area" aria-pressed={focusTest} onClick={() => setFocusTest(!focusTest)}>{focusTest ? 'Show graph' : 'Focus test area'}</button><button className="amber small" data-testid="dock-run-test" disabled={preparing} onClick={() => void runPreview()}><Icon icon={preparing ? I.hourglass : I.play} size={14} />{preparing ? 'Resolving…' : 'Run test'}</button></div></div>
        <div className="testpanel-head">
          <div className="testtabs" role="tablist" aria-label="Test tools">{(['preview', 'debugger', 'timeline', 'balance'] as Bottom[]).map((t) => {
            const count = t === 'debugger' ? issues.length : t === 'timeline' ? preview.mod?.timeline.length ?? 0 : 0;
            return <button key={t} role="tab" aria-selected={bottom === t} className="testtab" data-testid={`bottom-${t}`} onClick={() => setBottom(t)}>{t === 'preview' ? 'Game preview' : t === 'debugger' ? 'Rules debugger' : t === 'timeline' ? 'Timeline' : 'Balance'}{count ? <span className={`testcount ${t === 'debugger' ? 'bad' : ''}`}>{count}</span> : null}</button>;
          })}</div>
          <div className="testcontrols" role="group" aria-label="Market test settings"><TestControls spec={spec} setup={setup} setSetup={setSetup} historicalBlocked={historicalNote} lastParams={preview.params ?? null} /></div>
        </div>
        <div className="testpanel-body">
        <div className="testpane" hidden={bottom !== 'preview'}>
          {preview.error ? <div className="notice error" data-testid="preview-error">{preview.error}</div> : null}
          {preview.resolution && previewStale ? <p className="notice warn" data-testid="preview-stale">Draft or market settings changed. Run another test to apply the changes.</p> : null}
          <ManualValues spec={spec} setup={setup} setSetup={setSetup} />
          {preview.resolution ? <div className="runinfo" data-testid="preview-inputs"><span className="runinfo-note">{preview.note}</span>
            {preview.resolution.bindings.map((b) => { const v = preview.params?.[b.target]; return <span key={b.target} className="runchip" data-testid={`input-${b.target}`} title={b.target}><span>{inputLabel(spec, b.target)}</span><b>{typeof v === 'number' ? Math.round(v * 100) / 100 : '—'}</b></span>; })}
            {preview.seed !== undefined ? <span className="runchip"><span>Game seed</span><b data-testid="preview-seed">{preview.seed}</b></span> : null}
            {preview.seed !== undefined && setup.gameSeed !== preview.seed ? <button className="ghost small" data-testid="keep-seed" onClick={() => setSetup({ ...setup, gameSeed: preview.seed! })}>Keep this seed</button> : null}
          </div> : <p className="testempty">Press <b>Test</b> to play this draft with {setup.source === 'sandbox' ? 'synthetic sandbox' : setup.source} market inputs. Rules run inside the real game runtime.</p>}
          <div id="preview" ref={previewRef} className="preview" data-testid="preview" />
        </div>
        {bottom === 'debugger' ? <Debugger issues={issues} spec={spec} values={values} onSelect={inspectIssue} /> : null}
        {bottom === 'timeline' ? <Timeline mod={preview.mod} stepLabel={def.hooks.stepLabel} /> : null}
        <div hidden={bottom !== 'balance'}><BalancePanel spec={spec} setup={setup} valid={check.ok} /></div>
        </div>
      </div>
      {modal === 'history' ? <Modal title="Version history" description="Saved snapshots of this project. Restoring one replaces the current draft; undo brings it back." onClose={() => setModal(null)}
        footer={project.publishedId ? <small className="dialog-note">New publishes are linked to <a href={`/mod/p/${project.publishedId}`}><u>the latest published version</u></a>.</small> : undefined}>
        {project.versions.length ? <ol className="versions" data-testid="history-list">{project.versions.map((v, i) => <li key={i} className="version">
          <div><b>{v.label}</b><small>{v.at.slice(0, 16).replace('T', ' ')} · {v.spec.graph?.nodes.length ?? 0} nodes{v.spec.title !== spec.title ? ` · ${v.spec.title}` : ''}</small></div>
          <button className="secondary small" data-testid={`restore-${i}`} onClick={() => { update(structuredClone(v.spec)); setModal(null); say(`Restored “${v.label}” (undo to revert)`); }}>Restore</button>
        </li>)}</ol> : <div className="dialog-empty"><b>No versions yet</b><small>Use Save version (Ctrl/⌘ S) to keep a snapshot. Publishing also records one.</small></div>}
      </Modal> : null}
      {modal === 'publish' ? <Modal title={project.gameId ? 'Release a new version' : 'Publish to MOD'}
        description={project.gameId ? <>Updates <a href={`/mod/g/${project.gameSlug}`}><u>your game page</u></a>. Earlier versions stay in its version history.</> : 'Choose who can find this game, then add a note about what it is.'}
        onClose={() => setModal(null)}
        footer={<><button className="ghost small" onClick={() => setModal(null)}>Cancel</button><button className="small" data-testid="pub-confirm" disabled={publishing} onClick={() => void publish(true)}>{project.gameId ? 'Release version' : 'Publish'}</button></>}>
        <p className="muted">By publishing, you confirm permission to share this content and allow attributed remixes under the <a href="/mod/terms" target="_blank" rel="noreferrer">Terms and creator rules</a>.</p>
        {project.gameId ? null : <><label>Visibility<select data-testid="pub-visibility" value={pubForm.visibility} onChange={(e) => setPubForm({ ...pubForm, visibility: e.target.value })}><option value="public">Public — listed in Discover</option><option value="unlisted">Unlisted — anyone with the link</option><option value="private">Private preview — only you and preview-link holders</option></select></label>
          <label>Category<select value={pubForm.category} onChange={(e) => setPubForm({ ...pubForm, category: e.target.value })}><option value="">Default for {def.title}</option>{['strategy', 'economy', 'arcade', 'survival', 'territory', 'challenge', 'casual'].map((c) => <option key={c}>{c}</option>)}</select></label></>}
        <label>Release notes<input data-testid="pub-notes" maxLength={500} value={pubForm.notes} onChange={(e) => setPubForm({ ...pubForm, notes: e.target.value })} placeholder="What changed?" /></label>
      </Modal> : null}
      {doomedObject ? <ConfirmDelete title="Delete market object?" onClose={() => setDoomedObject(null)} onConfirm={() => deleteObject(doomedObject)} disabled={objectReferences(spec, doomedObject).length > 0}
        body={<span className="object-delete-body"><b>{spec.objects?.find(o => o.id === doomedObject)?.name}</b>{objectReferences(spec, doomedObject).length ? <><span>Remove or replace these references before deleting this object:</span><span className="object-reference-list">{objectReferences(spec, doomedObject).map((r, i) => <span key={i}>{r.label}</span>)}</span></> : <span>No rules use this object. Deleting removes the definition from this project. Undo restores the object.</span>}</span>} /> : null}
      {doomedGroup ? <ConfirmDelete title={`Delete the group “${doomedGroup.name}”?`} onClose={() => setDoomedGroup(null)} onConfirm={() => { deleteGroup(doomedGroup.id); setGroups(listGroups()); }}
        body="This removes the group from this device. Projects that already use its nodes keep them." /> : null}
      {modal === 'shortcuts' ? <Modal title="Keyboard shortcuts" onClose={() => setModal(null)}>
        <dl className="keys">{SHORTCUTS.map(([keys, what]) => <div key={what}><dt>{what}</dt><dd>{keys.map((alt, i) => <span key={i}>{i ? <small>or</small> : null}{alt.split(' ').map((k) => <kbd key={k}>{k}</kbd>)}</span>)}</dd></div>)}</dl>
      </Modal> : null}
    </div>
  );
}

const SHORTCUTS: readonly (readonly [readonly string[], string])[] = [
  [['Ctrl/⌘ Z'], 'Undo'], [['Ctrl/⌘ Shift Z', 'Ctrl Y'], 'Redo'], [['Ctrl/⌘ S'], 'Save version'], [['Shift Click'], 'Add a node to the selection'],
  [['Ctrl/⌘ D'], 'Duplicate selected nodes'], [['Delete', 'Backspace'], 'Delete selection'], [['Ctrl/⌘ Enter'], 'Test in preview'], [['?'], 'Show this list'],
];

/** Asks before deleting something stored only on this device. Cancel has focus, so Enter can't delete by accident. */
function ConfirmDelete({ title, body, onConfirm, onClose, disabled = false }: { title: string; body: ReactNode; onConfirm: () => void; onClose: () => void; disabled?: boolean }) {
  return <Modal tone="danger" title={title} description={body} onClose={onClose}
    footer={<><button className="ghost small" autoFocus onClick={onClose} data-testid="confirm-cancel">Cancel</button><button className="small destructive" data-testid="confirm-delete" disabled={disabled} onClick={() => { onConfirm(); onClose(); }}><Icon icon={I.remove} size={15} />Delete</button></>} />;
}

/** Studio dialog: header with title, optional description and a close button; scrolling body; optional footer for actions. Escape or a click outside closes it. */
/** Bottom-left canvas toolbar: zoom out, the current zoom (click for 100%), zoom in, fit the graph to the view. */
function CanvasControls() {
  const rf = useReactFlow(), { zoom } = useViewport();
  return <Panel position="bottom-left" className="canvas-controls" aria-label="Canvas zoom">
    <button className="ghost small tb-icon" onClick={() => void rf.zoomOut({ duration: 150 })} aria-label="Zoom out" title="Zoom out"><Icon icon={I.minus} size={15} /></button>
    <button className="ghost small canvas-zoom" onClick={() => void rf.zoomTo(1, { duration: 150 })} title="Reset to 100%" data-testid="canvas-zoom">{Math.round(zoom * 100)}%</button>
    <button className="ghost small tb-icon" onClick={() => void rf.zoomIn({ duration: 150 })} aria-label="Zoom in" title="Zoom in"><Icon icon={I.plus} size={15} /></button>
    <span className="tb-sep" aria-hidden="true" />
    <button className="ghost small tb-icon" onClick={() => void rf.fitView({ maxZoom: 1, duration: 200 })} aria-label="Fit graph to view" title="Fit graph to view"><Icon icon={I.fit} size={15} /></button>
  </Panel>;
}

function Modal({ title, description, footer, children, onClose, tone }: { title: string; description?: ReactNode; footer?: ReactNode; children?: ReactNode; onClose: () => void; tone?: 'danger' }) {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
      if (e.key === 'Tab') {
        const items = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]') ?? [])].filter(el => el.getClientRects().length > 0);
        const first = items[0], last = items.at(-1);
        if (!first) { e.preventDefault(); box.current?.focus(); }
        else if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || document.activeElement === box.current)) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); before?.focus(); };
  }, []);
  return <div className="overlay ws-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) close.current(); }}>
    <div className={`dialog${tone ? ` dialog-${tone}` : ''}`} ref={box} tabIndex={-1} role={tone ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="dialog-title" aria-describedby={description ? 'dialog-desc' : undefined}>
      <header className="dialog-head">
        <div><h3 id="dialog-title">{title}</h3>{description ? <p id="dialog-desc">{description}</p> : null}</div>
        <button className="ghost small tb-icon" onClick={onClose} aria-label="Close" title="Close (Esc)"><Icon icon={I.close} size={16} /></button>
      </header>
      {children ? <div className="dialog-body">{children}</div> : null}
      {footer ? <footer className="dialog-foot">{footer}</footer> : null}
    </div>
  </div>;
}

function Palette({ spec, onAdd, groups, onInsertGroup, onDeleteGroup }: { spec: GameSpec; onAdd: (type: string, overrides?: Record<string, string>) => void; groups: NodeGroup[]; onInsertGroup: (g: NodeGroup) => void; onDeleteGroup: (g: NodeGroup) => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const available = supportedNodes(spec);
  const ok = available.filter((d) => `${d.label} ${d.type} ${d.description} ${d.category}`.toLowerCase().includes(q));
  const presets = MARKET_PRESETS.filter(([label, id]) => `${label} ${builtinObject(id)?.name ?? ''}`.toLowerCase().includes(q));
  const matchingGroups = groups.filter((g) => g.name.toLowerCase().includes(q));
  return <div className="stack palette" data-testid="palette">
    <label className="palette-search"><span>Find a building block</span><input type="search" placeholder="Search nodes and groups" aria-label="Search nodes and groups" data-testid="node-search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
    {!ok.length && !presets.length && !matchingGroups.length ? <div className="palette-empty" role="status"><b>No matching building blocks</b><p>Try a node name, a market input, or a rule such as threshold.</p><button className="secondary small" onClick={() => setQuery('')}>Clear search</button></div> : null}
    {presets.length ? <div><div className="kicker">Market shortcuts</div>{presets.map(([label, id]) => <button key={label} draggable className="paletteitem" data-testid={`add-market-${label.toLowerCase().replace(/ /g, '-')}`} onDragStart={(e) => e.dataTransfer.setData('application/mod-node', `market|${id}`)} onClick={() => onAdd('market', { object: id })}>{label}<small>{builtinObject(id)?.name}</small></button>)}</div> : null}
    {CATEGORIES.map((c) => { const items = ok.filter((d) => d.category === c.id); return items.length ? <div key={c.id}><div className="kicker">{c.label}</div>{items.map((d) => <button key={d.type} draggable className="paletteitem" data-testid={`add-${d.type}`} title={d.description} onDragStart={(e) => e.dataTransfer.setData('application/mod-node', d.type)} onClick={() => onAdd(d.type)}>{d.label}</button>)}</div> : null; })}
    <div data-testid="groups"><div className="kicker">Your groups</div>
      {matchingGroups.length ? matchingGroups.map((g) => <div key={g.id} className="groupitem"><button className="paletteitem" data-testid={`insert-group-${g.name}`} title={`Insert ${g.nodes.length} nodes${g.game !== spec.game ? ` (saved from a ${gameRegistry[g.game as GameId]?.title ?? g.game} project: some settings may need changing)` : ''}`} onClick={() => onInsertGroup(g)}>{g.name}<small>{g.nodes.length} nodes{g.game !== spec.game ? ` · from ${gameRegistry[g.game as GameId]?.title ?? g.game}` : ''}</small></button><button className="ghost small" aria-label={`Delete group ${g.name}`} onClick={() => onDeleteGroup(g)}>×</button></div>)
        : <small className="muted">{q ? 'No matching saved groups.' : 'Select nodes and save a group to reuse a rule.'}</small>}
    </div>
    <small className="muted">{NODE_DEFS.length - available.length} node type(s) are not available for {gameRegistry[spec.game].title}.</small>
  </div>;
}

function NodeInspector({ spec, node, graph, setGraph, connectionError, onDelete, onDuplicate, issues }: { spec: GameSpec; node: GraphNode; graph: NonNullable<GameSpec['graph']>; setGraph: (g: NonNullable<GameSpec['graph']>, key?: string) => void; connectionError: (c: { source: string; sourceHandle: string; target: string; targetHandle: string }) => string | null; onDelete: () => void; onDuplicate: () => void; issues: string[] }) {
  const def = nodeDef(node.type)!;
  const setParam = (k: string, v: number | string) => setGraph({ ...graph, nodes: graph.nodes.map((n) => (n.id === node.id ? { ...n, params: { ...n.params, [k]: v } } : n)) }, `${node.id}.${k}`);
  return <div className="insp" data-testid="node-inspector">
    <header className="insp-head"><div className="insp-meta"><span>{def.category[0]!.toUpperCase() + def.category.slice(1)} node</span><code>{node.id}</code></div><h3>{def.label}</h3><p>{def.description}</p></header>
    {issues.map((i) => <div key={i} className="notice error">{i}</div>)}
    {def.params.length ? <section className="insp-section"><h4>Settings</h4>{def.params.map((p) => <label key={p.id}>{p.label}{p.kind === 'select'
      ? <select data-testid={`param-${p.id}`} value={String(node.params[p.id] ?? '')} onChange={(e) => setParam(p.id, e.target.value)}>{paramOptions(spec, p).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      : p.kind === 'text' ? <input data-testid={`param-${p.id}`} maxLength={80} value={String(node.params[p.id] ?? '')} onChange={(e) => setParam(p.id, e.target.value)} />
      : <input data-testid={`param-${p.id}`} type="number" step={p.kind === 'integer' ? 1 : 'any'} min={p.min} max={p.max} value={String(node.params[p.id] ?? '')} onChange={(e) => setParam(p.id, e.target.value === '' ? NaN : Number(e.target.value))} />}</label>)}</section> : null}
    {def.inputs.length ? <section className="insp-section"><h4>Connections</h4>{def.inputs.map((p) => {
      const cur = graph.edges.find((e) => e.to.node === node.id && e.to.port === p.id);
      const choices = graph.nodes.filter((n) => n.id !== node.id).flatMap((n) => nodeDef(n.type)!.outputs.filter((o) => o.type === p.type).map((o) => ({ v: `${n.id}.${o.id}`, l: `${nodeDef(n.type)!.label} (${n.id}) → ${o.label}`, ok: !connectionError({ source: n.id, sourceHandle: o.id, target: node.id, targetHandle: p.id }) })));
      return <label key={p.id}><span className="insp-label">{p.label}<small>{p.type === 'number' ? 'number' : 'true/false'}{p.optional ? ' · optional' : ''}</small></span><select data-testid={`connect-${p.id}`} value={cur ? `${cur.from.node}.${cur.from.port}` : ''} onChange={(e) => {
        const edges = graph.edges.filter((x) => !(x.to.node === node.id && x.to.port === p.id));
        if (!e.target.value) return setGraph({ ...graph, edges });
        const [src, port] = e.target.value.split('.') as [string, string];
        setGraph({ ...graph, edges: [...edges, { id: nextId('e', graph.edges.map((x) => x.id)), from: { node: src, port }, to: { node: node.id, port: p.id } }] });
      }}><option value="">— not connected —</option>{choices.map((c) => <option key={c.v} value={c.v} disabled={!c.ok && c.v !== (cur ? `${cur.from.node}.${cur.from.port}` : '')}>{c.l}</option>)}</select></label>;
    })}</section> : null}
    <div className="insp-actions"><button className="secondary small" data-testid="dup-node" onClick={onDuplicate} title="Ctrl+D">Duplicate</button><button className="ghost small danger" data-testid="del-node" onClick={onDelete} title="Delete or Backspace">Delete node</button></div>
  </div>;
}

function MarketLibrary({ spec, update, onAdd, onEdit, onDelete }: { spec: GameSpec; update: (s: GameSpec) => void; onAdd: (id: string) => void; onEdit: (id: string) => void; onDelete: (id: string) => void }) {
  const [q, setQ] = useState('');
  const list = builtinObjects.filter((o) => (o.name + o.id + o.methodology).toLowerCase().includes(q.toLowerCase()));
  const copy = (id: string) => {
    const src = builtinObject(id) ?? spec.objects?.find((o) => o.id === id)!;
    const newIdv = nextId('my.' + src.id.replace(/^(mo|my)\./, '').slice(0, 40) + '-', [...builtinObjects.map((o) => o.id), ...(spec.objects ?? []).map((o) => o.id)]);
    update({ ...spec, objects: [...(spec.objects ?? []), { ...structuredClone(src), id: newIdv, name: `${src.name} (custom)` }] });
    onEdit(newIdv);
  };
  return <div className="stack market-library" data-testid="market-library">
    <input placeholder="Search Market Objects" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search Market Objects" />
    {spec.objects?.length ? <div className="stack"><div className="kicker">Project objects (reusable)</div>{spec.objects.map((o) => <div key={o.id} className="libitem"><b><Icon icon={I.star} size={13} className="filled" /> {o.name}</b><small><code>{o.id}</code></small><div className="libitem-actions"><button className="small" onClick={() => onAdd(o.id)}>Add node</button><button className="secondary small" onClick={() => onEdit(o.id)}>Edit</button><button className="secondary small" onClick={() => copy(o.id)}>Duplicate</button><button className="secondary small" onClick={() => onDelete(o.id)}>Delete</button></div></div>)}</div> : null}
    <div className="kicker">Built-in ({list.length})</div>
    {list.map((o) => <div key={o.id} className="libitem" draggable onDragStart={(e) => e.dataTransfer.setData('application/mod-node', `market|${o.id}`)}><b>{o.name}</b><small className="muted libitem-meta">{o.metric.unit} · {o.window}</small><details className="libitem-method"><summary>Methodology</summary><p>{o.methodology}</p></details><div className="libitem-actions"><button className="small" data-testid={`lib-add-${o.id}`} onClick={() => onAdd(o.id)}>Add node</button><button className="secondary small" onClick={() => copy(o.id)}>Customize</button><a className="libitem-inspect" href={`/mod/market#${o.id}`} target="_blank" rel="noreferrer">Inspect market data</a></div></div>)}
  </div>;
}


const numIn = (v: number, set: (n: number) => void, testid?: string) => <input type="number" step="any" value={Number.isFinite(v) ? v : ''} data-testid={testid} onChange={(e) => set(Number(e.target.value))} />;

function Variables({ spec, update }: { spec: GameSpec; update: (s: GameSpec, key?: string) => void }) {
  const vars = spec.variables ?? [];
  const set = (i: number, patch: Partial<VariableDef>, key: string) => update({ ...spec, variables: vars.map((v, j) => (j === i ? { ...v, ...patch } : v)) }, `var${i}.${key}`);
  return <div className="stack" data-testid="variables">
    <small className="muted">Variables and resources live in the game state. Rules can read and change them; objectives can test them.</small>
    {vars.map((v, i) => <div key={i} className="libitem stack">
      <div className="fieldgrid"><label>Id<input value={v.id} onChange={(e) => set(i, { id: e.target.value }, 'id')} /></label><label>Label<input data-testid={`var-label-${i}`} value={v.label} onChange={(e) => set(i, { label: e.target.value }, 'label')} /></label>
        <label>Kind<select value={v.kind} onChange={(e) => set(i, { kind: e.target.value as VariableDef['kind'] }, 'kind')}><option value="resource">Resource</option><option value="variable">Variable</option></select></label><label>Display<select value={v.display} onChange={(e) => set(i, { display: e.target.value as VariableDef['display'] }, 'display')}><option value="counter">Counter</option><option value="gauge">Gauge</option><option value="hidden">Hidden</option></select></label>
        <label>Initial{numIn(v.initial, (n) => set(i, { initial: n }, 'initial'))}</label><label>Per step{numIn(v.perStep, (n) => set(i, { perStep: n }, 'perStep'))}</label><label>Min{numIn(v.min, (n) => set(i, { min: n }, 'min'))}</label><label>Max{numIn(v.max, (n) => set(i, { max: n }, 'max'))}</label></div>
      <div className="row"><button className="secondary small" onClick={() => update({ ...spec, variables: [...vars, { ...v, id: nextId(v.id.replace(/\d+$/, ''), vars.map((x) => x.id)), label: `${v.label} copy` }] })}>Duplicate</button><button className="secondary small" onClick={() => update({ ...spec, variables: vars.filter((_, j) => j !== i) })}>Delete</button></div></div>)}
    <button data-testid="add-variable" onClick={() => update({ ...spec, variables: [...vars, { id: nextId('var', vars.map((v) => v.id)), label: 'New resource', kind: 'resource', initial: 0, min: 0, max: 1000, perStep: 0, display: 'counter' }] })}>+ Add variable / resource</button>
  </div>;
}

function Objectives({ spec, update }: { spec: GameSpec; update: (s: GameSpec, key?: string) => void }) {
  const objs = spec.objectives ?? [];
  const signals = gameRegistry[spec.game].hooks.signals;
  const set = (i: number, patch: Partial<ObjectiveDef>, key: string) => update({ ...spec, objectives: objs.map((o, j) => (j === i ? { ...o, ...patch } as ObjectiveDef : o)) }, `obj${i}.${key}`);
  return <div className="stack" data-testid="objectives">
    <label>Objective mode<select data-testid="objective-mode" value={spec.scene?.objectiveMode ?? 'extend'} onChange={(e) => update({ ...spec, scene: { ...(spec.scene ?? {}), objectiveMode: e.target.value as 'extend' | 'replace' } })}><option value="extend">Built-in goals + custom objectives</option><option value="replace">Custom objectives replace built-in goals</option></select></label>
    {objs.map((o, i) => <div key={i} className="libitem stack">
      <label>Label<input data-testid={`obj-label-${i}`} value={o.label} onChange={(e) => set(i, { label: e.target.value }, 'label')} /></label>
      <div className="fieldgrid"><label>Kind<select value={o.kind} onChange={(e) => set(i, { kind: e.target.value as ObjectiveDef['kind'] }, 'kind')}><option value="victory">Victory</option><option value="failure">Failure</option></select></label>
        <label>Measures<select data-testid={`obj-source-${i}`} value={`${o.source.type}:${o.source.id}`} onChange={(e) => { const [type, id] = e.target.value.split(':') as ['variable' | 'signal', string]; set(i, { source: { type, id } }, 'source'); }}>{(spec.variables ?? []).map((v) => <option key={v.id} value={`variable:${v.id}`}>Custom: {v.label}</option>)}{signals.map((s) => <option key={s.id} value={`signal:${s.id}`}>{s.label}</option>)}</select></label>
        <label>Comparator<select value={o.comparator} onChange={(e) => set(i, { comparator: e.target.value as 'gte' | 'lte' }, 'cmp')}><option value="gte">at least</option><option value="lte">at most</option></select></label>
        <label>Target{numIn(o.target, (n) => set(i, { target: n }, 'target'), `obj-target-${i}`)}</label></div>
      <button className="secondary small" onClick={() => update({ ...spec, objectives: objs.filter((_, j) => j !== i) })}>Delete</button></div>)}
    <button data-testid="add-objective" onClick={() => update({ ...spec, objectives: [...objs, { id: nextId('goal', objs.map((o) => o.id)), label: 'Reach {target}', kind: 'victory', source: spec.variables?.[0] ? { type: 'variable', id: spec.variables[0].id } : { type: 'signal', id: signals[0]!.id }, comparator: 'gte', target: 100 }] })}>+ Add objective</button>
  </div>;
}

function ProjectSettings({ spec, update, user }: { spec: GameSpec; update: (s: GameSpec, key?: string) => void; user: PublicUser | null }) {
  const def = gameRegistry[spec.game];
  const [coverErr, setCoverErr] = useState<string | null>(null);
  const scene = spec.scene ?? { objectiveMode: 'extend' as const };
  const setScene = (k: string, v: number | undefined) => update({ ...spec, scene: { ...scene, [k]: v } }, `scene.${k}`);
  const sceneFields: [string, string][] = spec.game === 'city' ? [['startingCredits', 'Starting credits'], ['turnLimit', 'Months'], ['targetPopulation', 'Population goal'], ['targetReserves', 'Reserves goal']] : spec.game === 'arcade' ? [['courseLength', 'Course length']] : [['turnLimit', 'Turns'], ['dominance', 'Territories for dominance']];
  const accent = spec.appearance?.accent ?? '#bda8ff';
  return <div className="insp" data-testid="project-settings">
    <header className="insp-head"><h3>Project settings</h3><p>Select a node on the canvas to edit it here.</p></header>
    <section className="insp-section"><h4>Details</h4>
    <label>Title<input data-field="title" data-testid="title" maxLength={70} value={spec.title} onChange={(e) => update({ ...spec, title: e.target.value }, 'title')} /></label>
    <label>Description<textarea data-testid="description" maxLength={300} value={spec.description} onChange={(e) => update({ ...spec, description: e.target.value }, 'description')} /></label>
    <label>Creator<input data-testid="author" value={user?.displayName ?? spec.author} disabled={!!user} onChange={(e) => update({ ...spec, author: e.target.value }, 'author')} /></label></section>
    <section className="insp-section"><h4>Appearance</h4>
    <div className="fieldgrid"><label>Theme<select value={spec.theme} onChange={(e) => update({ ...spec, theme: e.target.value as GameSpec['theme'] })}>{THEMES.map((t) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}</select></label>
      <label className="colorfield">Accent colour<span className="colorfield-box"><span className="colorfield-swatch" style={{ background: accent }} /><code>{accent.toUpperCase()}</code><input type="color" data-testid="accent" value={accent} onChange={(e) => update({ ...spec, appearance: { ...(spec.appearance ?? {}), accent: e.target.value } }, 'accent')} /></span></label></div>
    <label>Tagline<input data-testid="tagline" maxLength={80} value={spec.appearance?.tagline ?? ''} onChange={(e) => update({ ...spec, appearance: { ...(spec.appearance ?? {}), tagline: e.target.value || undefined } }, 'tagline')} /></label>
    <label className="upload">Cover artwork<span className="upload-box"><b>{spec.appearance?.cover ? 'Replace image' : 'Upload an image'}</b><small>PNG, JPEG or WebP, up to 115 KB</small></span><input type="file" accept="image/png,image/jpeg,image/webp" data-testid="cover-file" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { const url = String(rd.result); if (url.length > MAX_COVER_CHARS) return setCoverErr('Image is too large (max ~115 KB).'); if (!validCover(url)) return setCoverErr('Unsupported image (PNG, JPEG or WebP only).'); setCoverErr(null); update({ ...spec, appearance: { ...(spec.appearance ?? {}), cover: url } }); }; rd.readAsDataURL(f); }} /></label>
    {coverErr ? <div className="notice error">{coverErr}</div> : null}
    {spec.appearance?.cover ? <div className="row"><img className="covermini" src={spec.appearance.cover} alt="Cover preview" data-testid="cover-preview" /><button className="ghost small" onClick={() => { const a = { ...(spec.appearance ?? {}) }; delete a.cover; update({ ...spec, appearance: a }); }}>Remove</button></div> : null}</section>
    <section className="insp-section"><h4>Scene</h4><p className="insp-hint">Leave a field blank to use the {def.title} default.</p>
    <div className="fieldgrid">{sceneFields.map(([k, l]) => <label key={k}>{l}<input type="number" data-testid={`scene-${k}`} placeholder="Default" value={(scene as Record<string, unknown>)[k] as number ?? ''} onChange={(e) => setScene(k, e.target.value === '' ? undefined : Math.round(Number(e.target.value)))} /></label>)}</div></section>
    <section className="insp-section"><h4>Market bindings</h4><p className="insp-hint">Connect each game parameter to a Market Object. Required ones must be connected.</p>
    {def.parameters.map((p) => <Binding key={p.id} spec={spec} update={update} param={p.id} />)}</section>
  </div>;
}

function Binding({ spec, update, param }: { spec: GameSpec; update: (s: GameSpec, key?: string) => void; param: string }) {
  const p = gameRegistry[spec.game].parameters.find((x) => x.id === param)!;
  const i = spec.rules.findIndex((r) => r.target === param);
  const r = spec.rules[i];
  const setRule = (nr: SpecRule | null) => update({ ...spec, rules: nr ? (i >= 0 ? spec.rules.map((x, j) => (j === i ? nr : x)) : [...spec.rules, nr]) : spec.rules.filter((_, j) => j !== i) }, `rule.${param}`);
  const choice = !r ? 'none' : 'object' in r ? r.object : 'inline';
  return <div className="rule" data-testid={`binding-${param}`}><div className="rulehead"><b>{p.label}</b><small>{p.min}–{p.max}{p.required ? ' · required' : ` · default ${p.neutral}`}</small></div><small className="muted">{p.marketRole}: {p.description}</small>
    <select aria-label={`${p.label} market source`} value={choice} onChange={(e) => { const v = e.target.value; const lo = r?.low ?? p.min, hi = r?.high ?? p.max; setRule(v === 'none' ? null : v === 'inline' ? { target: param, asset: 'solana', metric: 'change', min: -20, max: 20, low: lo, high: hi } : { target: param, object: v, low: lo, high: hi }); }}>
      {!p.required ? <option value="none">Unbound (neutral {p.neutral})</option> : null}<option value="inline">Inline metric rule</option>
      {[...builtinObjects, ...(spec.objects ?? [])].map((o) => <option key={o.id} value={o.id}>{spec.objects?.includes(o as never) ? 'Custom: ' : ''}{o.name}</option>)}</select>
    {r && !('object' in r) ? <div className="fieldgrid"><label>Asset<select value={r.asset} onChange={(e) => setRule({ ...r, asset: e.target.value })}>{ASSETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label><label>Metric<select value={r.metric} onChange={(e) => setRule({ ...r, metric: e.target.value as typeof r.metric })}>{Object.entries(metrics).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}</select></label><label>Input min{numIn(r.min, (n) => setRule({ ...r, min: n }))}</label><label>Input max{numIn(r.max, (n) => setRule({ ...r, max: n }))}</label></div> : null}
    {r ? <div className="fieldgrid"><label>Output min{numIn(r.low, (n) => setRule({ ...r, low: n }))}</label><label>Output max{numIn(r.high, (n) => setRule({ ...r, high: n }))}</label></div> : null}
  </div>;
}

function Debugger({ issues, spec, values, onSelect }: { issues: { path: string; message: string }[]; spec: GameSpec; values: Record<string, number | boolean>; onSelect: (id: string) => void }) {
  let order: string[] = [];
  try { order = compileSpecMod(spec)?.order.map((n) => n.id) ?? []; } catch { order = []; }
  return <div className="stack" data-testid="debugger">
    {issues.length ? <ul className="log">{issues.map((i, k) => { const id = validationNode(spec, i.path); return <li key={k} className="bad" data-testid="issue">{id ? <button className="secondary small" onClick={() => onSelect(id)}>{id}</button> : <code>{i.path || 'spec'}</code>} {i.message}</li>; })}</ul> : <div className="notice good">No validation issues. Execution order: <span className="execorder">{order.length ? order.map((id) => <code key={id}>{id}</code>) : '(no nodes)'}</span></div>}
    {Object.keys(values).length ? <table className="scoretable" data-testid="live-values"><thead><tr><th>Node.port</th><th>Last value</th></tr></thead><tbody>{Object.entries(values).map(([k, v]) => <tr key={k}><td><code>{k}</code></td><td>{String(v)}</td></tr>)}</tbody></table> : <p className="testempty">Run a test to see each node’s latest value.</p>}
  </div>;
}

function Timeline({ mod, stepLabel }: { mod: ModState | null; stepLabel: string }) {
  if (!mod) return <p className="testempty">Run a test. Each rules evaluation ({stepLabel}) is recorded here with its market values and the effects applied.</p>;
  return <div className="tablewrap" data-testid="timeline"><table className="scoretable"><thead><tr><th>When</th><th>Market inputs</th><th>Rules fired</th><th>Effects on game state</th></tr></thead><tbody>
    {[...mod.timeline].reverse().map((t, i) => <tr key={i} data-testid="timeline-row"><td>{t.at}</td><td><small>{Object.entries(t.values).map(([k, v]) => `${k}=${v}`).join(', ') || '—'}</small></td><td>{t.fired.join(', ') || '—'}</td><td>{t.effects.join(' · ') || '—'}</td></tr>)}
  </tbody></table></div>;
}
