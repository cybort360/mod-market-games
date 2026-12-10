import { useState } from 'react';
import { DATASETS, POOL_SAMPLES, datasets, metricCatalog, type Dataset } from '../../market/sdk/catalog.ts';
import { analyzeTransform, marketObjectSchema, type MarketObject, type SourceRef, type TransformNode } from '../../market/sdk/schema.ts';
import type { GameSpec } from '../../spec/schema.ts';

const labels: Record<string, string> = { const: 'Fixed value', metric: 'Market source', last: 'Latest value', sma: 'Simple moving average', ema: 'Exponential moving average', returns: 'Returns', pctChange: 'Percentage change', realizedVolatility: 'Realized volatility', normalize: 'Normalize', invert: 'Invert', clamp: 'Clamp', scale: 'Scale', threshold: 'Threshold steps', weighted: 'Weighted inputs', relative: 'Compare inputs', min: 'Minimum', max: 'Maximum', periods: 'Periods', annualizationDays: 'Annualization days', factor: 'Multiplier', offset: 'Offset', below: 'Value below first step', value: 'Value' };
const choices: Record<string, string[]> = { method: ['log', 'simple'], scale: ['linear', 'log'], missing: ['reject', 'renormalize'] };
function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return <label>{label}<input type="number" step="any" value={Number.isFinite(value) ? value : ''} onChange={e => onChange(e.target.value === '' ? NaN : Number(e.target.value))} /></label>;
}
function defaultSource(dataset: Dataset): SourceRef {
  if (dataset === 'recorded') return { dataset, of: { dataset: 'coin', assetId: 'solana' }, metric: 'price', hours: 6 };
  if (dataset === 'coin-history') return { dataset, assetId: 'solana', days: 31 };
  if (dataset === 'pool-history') return { dataset, network: 'solana', assetId: '', days: 31 };
  if (dataset === 'pool') return { dataset, network: 'solana', assetId: '' };
  if (dataset === 'pool-sample') return { dataset, network: 'solana', assetId: 'trending-24h' };
  return { dataset, assetId: dataset === 'category' ? 'artificial-intelligence' : 'solana' };
}
function SourceFields({ source, metric, onChange }: { source: SourceRef; metric: string; onChange: (s: SourceRef, m: string) => void }) {
  const list = metricCatalog.filter(m => m.dataset === source.dataset);
  return <div className="object-fields">
    <label>Dataset<select value={source.dataset} onChange={e => { const ds = e.target.value as Dataset; onChange(defaultSource(ds), metricCatalog.find(m => m.dataset === ds)!.id); }}>{DATASETS.filter(ds => datasets[ds].kind === datasets[source.dataset].kind).map(ds => <option key={ds} value={ds}>{datasets[ds].label}</option>)}</select></label>
    {source.dataset === 'recorded' ? <><SourceFields source={source.of} metric={source.metric} onChange={(of, m) => { if (of.dataset === 'coin' || of.dataset === 'category' || of.dataset === 'pool' || of.dataset === 'pool-sample') onChange({ ...source, of, metric: m }, metric); }} /><NumberField label="Recording window (hours)" value={source.hours} onChange={hours => onChange({ ...source, hours }, metric)} /></> : <>
      {source.dataset === 'pool-sample' ? <label>Pool sample<select value={source.assetId} onChange={e => onChange({ ...source, assetId: e.target.value as typeof source.assetId }, metric)}>{POOL_SAMPLES.map(s => <option key={s}>{s}</option>)}</select></label> : <label>{source.dataset === 'pool' || source.dataset === 'pool-history' ? 'Solana pool address' : source.dataset === 'category' ? 'Category ID' : 'CoinGecko coin ID'}<input value={source.assetId} onChange={e => onChange({ ...source, assetId: e.target.value }, metric)} /></label>}
      {'days' in source ? <NumberField label="History window (days)" value={source.days} onChange={days => onChange({ ...source, days }, metric)} /> : null}
    </>}
    <label>Source metric<select value={metric} onChange={e => onChange(source, e.target.value)}>{list.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
  </div>;
}
function TransformFields({ value, onChange }: { value: TransformNode; onChange: (v: TransformNode) => void }) {
  const patch = (p: Record<string, unknown>) => onChange({ ...value, ...p } as TransformNode);
  return <fieldset className="object-transform"><legend>{labels[value.op]}</legend>
    {value.op === 'metric' ? <SourceFields source={value.source} metric={value.metric} onChange={(source, metric) => patch({ source, metric })} /> : null}
    <div className="object-fields">{Object.entries(value).filter(([key, v]) => key !== 'op' && (typeof v === 'number' || typeof v === 'string')).map(([key, v]) => typeof v === 'number'
      ? <NumberField key={key} label={labels[key] ?? key} value={v} onChange={n => patch({ [key]: n })} />
      : value.op !== 'metric' ? <label key={key}>{key === 'method' ? 'Comparison method' : key === 'missing' ? 'Missing inputs' : key}<select value={v as string} onChange={e => patch({ [key]: e.target.value })}>{(key === 'method' && value.op === 'relative' ? ['difference', 'ratio', 'percentDifference'] : choices[key] ?? [v as string]).map(c => <option key={c}>{c}</option>)}</select></label> : null)}</div>
    {'input' in value ? <TransformFields value={value.input} onChange={input => patch({ input })} /> : null}
    {value.op === 'relative' ? <><TransformFields value={value.a} onChange={a => patch({ a })} /><TransformFields value={value.b} onChange={b => patch({ b })} /></> : null}
    {value.op === 'weighted' ? value.inputs.map((v, i) => <div key={i}><NumberField label={`Input ${i + 1} weight`} value={v.weight} onChange={weight => patch({ inputs: value.inputs.map((x, j) => j === i ? { ...x, weight } : x) })} /><TransformFields value={v.input} onChange={input => patch({ inputs: value.inputs.map((x, j) => j === i ? { ...x, input } : x) })} /></div>) : null}
    {value.op === 'threshold' ? value.steps.map((s, i) => <div className="object-fields" key={i}><NumberField label={`Step ${i + 1} minimum`} value={s.min} onChange={min => patch({ steps: value.steps.map((x, j) => j === i ? { ...x, min } : x) })} /><NumberField label={`Step ${i + 1} value`} value={s.value} onChange={v => patch({ steps: value.steps.map((x, j) => j === i ? { ...x, value: v } : x) })} /></div>) : null}
  </fieldset>;
}
export function ObjectEditor({ spec, id, update, onClose }: { spec: GameSpec; id: string; update: (s: GameSpec) => void; onClose: () => void }) {
  const obj = spec.objects?.find(o => o.id === id);
  const [draft, setDraft] = useState<MarketObject>(() => structuredClone(obj!));
  const [advanced, setAdvanced] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  if (!obj) return <div>Object removed. <button onClick={onClose}>Close</button></div>;
  const patch = (p: Partial<MarketObject>) => { setDraft(d => ({ ...d, ...p })); setSaved(false); setErr(null); };
  const read = (): MarketObject | null => {
    let candidate: unknown = draft;
    if (advanced) { try { candidate = JSON.parse(text); } catch { setErr('JSON syntax is invalid. Correct the JSON before applying.'); return null; } }
    const result = marketObjectSchema.safeParse(candidate);
    if (!result.success) { setErr(result.error.issues.slice(0, 4).map(i => `${i.path.join('.')}: ${i.message}`).join('. ')); return null; }
    if (result.data.id !== id) { setErr('Keep the object ID unchanged so existing rules retain their references. Duplicate the object to create another ID.'); return null; }
    return result.data;
  };
  return <form className="object-editor" data-testid="object-editor" onSubmit={e => { e.preventDefault(); const value = read(); if (!value) return; update({ ...spec, objects: spec.objects!.map(o => o.id === id ? value : o) }); setDraft(value); setErr(null); setSaved(true); }}>
    <header><h3>Edit market object</h3><p>Changes apply to every rule using this object. Apply when ready.</p></header>
    <button type="button" className="secondary small" aria-expanded={advanced} onClick={() => { if (advanced) { const value = read(); if (!value) return; setDraft(value); } else setText(JSON.stringify(draft, null, 2)); setAdvanced(!advanced); setErr(null); }}>{advanced ? 'Back to form' : 'Advanced JSON'}</button>
    {advanced ? <label>Object JSON<textarea className="code" rows={20} value={text} onChange={e => { setText(e.target.value); setSaved(false); }} /></label> : <>
      <section><h4>Details</h4><label>Name<input data-testid="object-name" value={draft.name} maxLength={80} onChange={e => patch({ name: e.target.value })} /></label><label>Description<textarea value={draft.description} maxLength={500} onChange={e => patch({ description: e.target.value })} /></label><label>Observation window label<input value={draft.window} maxLength={40} onChange={e => patch({ window: e.target.value })} /></label><label>Metric label<input value={draft.metric.label} onChange={e => patch({ metric: { ...draft.metric, label: e.target.value } })} /></label><label>Units<select value={draft.metric.unit} onChange={e => patch({ metric: { ...draft.metric, unit: e.target.value as MarketObject['metric']['unit'] } })}>{['USD', '%', 'count', 'ratio', 'score'].map(u => <option key={u}>{u}</option>)}</select></label><label>Methodology<textarea value={draft.methodology} maxLength={1000} onChange={e => patch({ methodology: e.target.value })} /></label></section>
      <section><h4>Source and calculation</h4><p>Source controls change the data read by the calculation. Review the name, units, methodology, value mapping, and historical proxy after changing sources.</p><TransformFields value={draft.transform} onChange={transform => { const sources = analyzeTransform(transform).sources; const source = sources.length === 1 ? sources[0] : null; const asset = source?.dataset === 'recorded' ? source.of : source; patch({ transform, ...(asset && 'assetId' in asset ? { asset: { id: asset.assetId, kind: asset.dataset === 'coin-history' ? 'coin' : asset.dataset === 'pool-history' ? 'pool' : asset.dataset }, provider: source?.dataset === 'recorded' ? 'mod' : 'coingecko' } : {}) }); }} /></section>
      <section><h4>Value mapping</h4><p>The input range maps to the output range.</p><NumberField label="Input minimum" value={draft.input.min} onChange={min => patch({ input: { ...draft.input, min } })} /><NumberField label="Input maximum" value={draft.input.max} onChange={max => patch({ input: { ...draft.input, max } })} /><label>Input scale<select value={draft.input.scale} onChange={e => patch({ input: { ...draft.input, scale: e.target.value as 'linear' | 'log' } })}><option value="linear">Linear</option><option value="log">Logarithmic</option></select></label><NumberField label="Output low" value={draft.output.low} onChange={low => patch({ output: { ...draft.output, low } })} /><NumberField label="Output high" value={draft.output.high} onChange={high => patch({ output: { ...draft.output, high } })} /></section>
      <section><h4>Freshness</h4><NumberField label="Refresh interval (seconds)" value={draft.refreshSeconds} onChange={refreshSeconds => patch({ refreshSeconds })} /><NumberField label="Stale after (seconds)" value={draft.stalenessSeconds} onChange={stalenessSeconds => patch({ stalenessSeconds })} /></section>
      {draft.historicalProxy ? <details><summary>Historical proxy</summary><p>Historical tests use this separate calculation.</p><label>Proxy label<input value={draft.historicalProxy.label} onChange={e => patch({ historicalProxy: { ...draft.historicalProxy!, label: e.target.value } })} /></label><TransformFields value={draft.historicalProxy.transform} onChange={transform => patch({ historicalProxy: { ...draft.historicalProxy!, transform } })} /></details> : null}
    </>}
    {err ? <div className="notice error" role="alert" data-testid="object-error">{err}</div> : null}
    {saved ? <p role="status">Object applied. Draft autosave follows.</p> : null}
    <footer className="object-editor-actions"><button type="submit" data-testid="apply-object">Apply changes</button><button type="button" className="secondary" onClick={onClose}>Close</button></footer>
  </form>;
}
