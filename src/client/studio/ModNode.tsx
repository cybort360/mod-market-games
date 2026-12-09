import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Icon, I } from './Icon.tsx';
import { nodeDef } from '../../game/graph/catalog.ts';

export interface ModNodeData { nodeType: string; params: Record<string, number | string>; issues: string[]; values: Record<string, number | boolean>; summary: string; [k: string]: unknown }

const ROW = 24;
const CATEGORY: Record<string, string> = { input: 'Input', transform: 'Transform', logic: 'Logic', action: 'Action', output: 'Output' };
const typeName = (t: string) => (t === 'number' ? 'number' : 'true/false');
const fmt = (v: number | boolean | undefined) => (v === undefined ? '' : typeof v === 'boolean' ? (v ? 'true' : 'false') : String(Math.round(v * 100) / 100));

/** Graph node with typed handles (number ●, boolean ◆) and live debug values. */
export function ModNode({ id, data, selected }: NodeProps) {
  const d = data as ModNodeData;
  const def = nodeDef(d.nodeType);
  if (!def) return <div className="modnode bad">Unknown node</div>;
  const rows = Math.max(def.inputs.length, def.outputs.length);
  return (
    <div className={`modnode ${d.issues.length ? 'invalid' : ''} ${selected ? 'selected' : ''}`} data-testid={`node-${id}`} title={d.issues.join('\n') || def.description}>
      <div className="modnode-head"><span>{def.label}</span><small>{CATEGORY[def.category] ?? def.category}</small></div>
      {d.summary ? <div className="modnode-summary">{d.summary}</div> : null}
      <div className="modnode-ports" style={{ minHeight: rows * ROW + 8 }}>
        {def.inputs.map((p, i) => (
          <div key={p.id} className="port in" style={{ top: 4 + i * ROW }} title={`${p.label}: ${typeName(p.type)}${p.optional ? ', optional' : ''}`}>
            <Handle type="target" position={Position.Left} id={p.id} className={`h-${p.type}`} data-testid={`in-${id}-${p.id}`} />
            <span>{p.label}{p.optional ? '' : <em aria-label="required">*</em>}</span>
          </div>
        ))}
        {def.outputs.map((p, i) => (
          <div key={p.id} className="port out" style={{ top: 4 + i * ROW }} title={`${p.label}: ${typeName(p.type)}`}>
            <span>{d.values[p.id] !== undefined ? <b className="live">{fmt(d.values[p.id])}</b> : null}{p.label}</span>
            <Handle type="source" position={Position.Right} id={p.id} className={`h-${p.type}`} data-testid={`out-${id}-${p.id}`} />
          </div>
        ))}
      </div>
      {d.issues.length ? <div className="modnode-issue"><Icon icon={I.warn} size={12} /> {d.issues[0]}</div> : null}
    </div>
  );
}
