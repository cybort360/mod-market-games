// Studio projects: local drafts with autosave, version history, import/export.
import { exampleById } from '../../spec/examples.ts';
import { checkSpec, upgradeSpec, type GameSpec } from '../../spec/schema.ts';

export interface Version { at: string; label: string; spec: GameSpec }
export interface Project { guided?: 'liquidity'; id: string; spec: GameSpec; parent: string | null; parentTitle?: string; publishedId?: string; gameId?: string; gameSlug?: string; createdAt: string; updatedAt: string; versions: Version[] }

const INDEX = 'mod.studio.index.v1';
const key = (id: string) => `mod.studio.project.${id}`;
const read = <T>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const projects = {
  list(): Project[] { return read<string[]>(INDEX, []).map((id) => read<Project | null>(key(id), null)).filter((p): p is Project => !!p).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); },
  get(id: string): Project | null { return read<Project | null>(key(id), null); },
  save(p: Project): boolean {
    const ids = read<string[]>(INDEX, []);
    if (!ids.includes(p.id)) write(INDEX, [p.id, ...ids]);
    return write(key(p.id), { ...p, updatedAt: new Date().toISOString() });
  },
  remove(id: string) { write(INDEX, read<string[]>(INDEX, []).filter((x) => x !== id)); try { localStorage.removeItem(key(id)); } catch { /* ignore */ } },
  duplicate(id: string): Project | null {
    const p = projects.get(id); if (!p) return null;
    const copy: Project = { ...structuredClone(p), id: newId(), spec: { ...structuredClone(p.spec), title: `${p.spec.title.slice(0, 62)} (copy)` }, publishedId: undefined as never, versions: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    delete copy.publishedId;
    delete copy.gameId;
    delete copy.gameSlug;
    return projects.save(copy) ? copy : null;
  },
  create(spec: GameSpec, parent: string | null = null, parentTitle?: string): Project {
    const now = new Date().toISOString();
    const p: Project = { id: newId(), spec: structuredClone(spec), parent, ...(parentTitle ? { parentTitle } : {}), createdAt: now, updatedAt: now, versions: [] };
    projects.save(p); return p;
  },
  addVersion(p: Project, label: string): Project { const n = { ...p, versions: [{ at: new Date().toISOString(), label, spec: structuredClone(p.spec) }, ...p.versions].slice(0, 30) }; projects.save(n); return n; },
};

export { blankSpec } from '../../spec/examples.ts';
/** Example template demonstrating a rules graph: volatility drives storms and cuts factory efficiency. */
export const stormFrontSpec = (author: string): GameSpec => exampleById('storm')!.build(author);

/** Export: the validated spec only. Specs never contain market values — only bindings — so no provider data leaves. */
export function exportSpec(spec: GameSpec): string {
  const r = checkSpec(spec);
  if (!r.ok) throw new Error(`Fix validation errors before exporting: ${r.issues[0]!.path} ${r.issues[0]!.message}`);
  return JSON.stringify({ format: 'mod-game-spec', exportedAt: new Date().toISOString(), spec: r.spec }, null, 2);
}

export function importSpec(text: string): GameSpec {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('File is not valid JSON'); }
  const raw = data && typeof data === 'object' && 'spec' in (data as object) ? (data as { spec: unknown }).spec : data;
  const r = checkSpec(upgradeSpec(raw));
  if (!r.ok) throw new Error(`Invalid game specification: ${r.issues.slice(0, 3).map((i) => `${i.path || 'spec'} ${i.message}`).join('; ')}`);
  return r.spec;
}
