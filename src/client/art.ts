// Original procedural SVG art (no external assets). Every interpolated value is a number or a fixed string.
// Each flagship game has its own visual language:
//   Market City  — night-time isometric city: lit window bands, amber street light, teal utility glow.
//   Volatility   — futuristic arcade: perspective light grid, angular debris, amber ship with a hot trail.
//   Narrative Wars — strategy map: ink-dark parchment, contour lines, gilded borders, heraldic territories.
import type { GameSpec } from '../spec/schema.ts';
import type { BuildingKind } from '../game/games/city.ts';
import { MAP, FACTION, type FactionId } from '../game/games/wars.ts';

// ---------------------------------------------------------------- Market City (isometric)
const PALETTE: Record<BuildingKind, { front: string; side: string; roof: string; window: string }> = {
  residential: { front: '#3a4458', side: '#2a3243', roof: '#56627a', window: '#ffcf7a' },
  factory: { front: '#4a3a4f', side: '#35293a', roof: '#6a5570', window: '#ff9e6b' },
  commercial: { front: '#2f4a5c', side: '#223644', roof: '#4b6d82', window: '#8fe8ff' },
  power: { front: '#4a4636', side: '#353226', roof: '#6d674c', window: '#ffe27a' },
  solar: { front: '#2b4f86', side: '#203a63', roof: '#7fb2ff', window: '#bcd8ff' },
  lab: { front: '#4c5266', side: '#383d4d', roof: '#cfd6ea', window: '#c9b8ff' },
  defense: { front: '#324d45', side: '#243832', roof: '#4e7468', window: '#7ff0d4' },
};
const HEIGHT: Record<BuildingKind, number> = { residential: 26, factory: 30, commercial: 46, power: 28, solar: 6, lab: 32, defense: 40 };

function building(kind: BuildingKind, level: number, x: number, y: number, lit: number): string {
  const p = PALETTE[kind];
  const h = HEIGHT[kind] + (level - 1) * 12;
  const pad = `<path d="M${x} ${y}l28 -14 28 14 -28 14z" fill="#1b212c" stroke="#2a3342" stroke-width=".6"/>`;
  if (kind === 'solar') {
    return `<g>${pad}<path d="M${x + 7} ${y - 1}l21 -10.5 21 10.5 -21 10.5z" fill="${p.front}" stroke="${p.roof}" stroke-width=".8"/><path d="M${x + 17.5} ${y - 6.25}l21 10.5M${x + 14} ${y + 3.5}l21 -10.5" stroke="${p.roof}" stroke-width=".5" opacity=".7"/></g>`;
  }
  const front = `<path d="M${x + 6} ${y - 1}v-${h}l22 11v${h}z" fill="${p.front}"/>`;
  const side = `<path d="M${x + 28} ${y + 10}v-${h}l22 -11v${h}z" fill="${p.side}"/>`;
  const roof = `<path d="M${x + 6} ${y - 1 - h}l22 -11 22 11 -22 11z" fill="${p.roof}"/>`;
  // Window bands on both faces; how many are lit follows the city's condition.
  let windows = '';
  for (let k = 0, row = 8; row < h - 4; row += 8, k++) {
    const on = (k * 7 + level + x) % 10 < lit;
    const o = on ? 0.95 : 0.12;
    windows += `<path d="M${x + 9} ${y + 1 - row}l16 8v-3l-16 -8z" fill="${p.window}" opacity="${o}"/>`;
    windows += `<path d="M${x + 31} ${y + 9 - row}l16 -8v-3l-16 8z" fill="${p.window}" opacity="${(o * 0.7).toFixed(2)}"/>`;
  }
  const crown = kind === 'factory' ? `<rect x="${x + 38}" y="${y - h - 26}" width="5" height="20" fill="#2a2030"/><circle cx="${x + 40.5}" cy="${y - h - 30}" r="5" fill="#8e8a9e" opacity=".35"/>`
    : kind === 'power' ? `<circle cx="${x + 28}" cy="${y - h - 6}" r="5" fill="#ffe27a" opacity=".9"/><circle cx="${x + 28}" cy="${y - h - 6}" r="11" fill="#ffe27a" opacity=".15"/>`
    : kind === 'lab' ? `<ellipse cx="${x + 28}" cy="${y - h - 13}" rx="11" ry="7" fill="#c9b8ff" opacity=".85"/>`
    : kind === 'defense' ? `<path d="M${x + 28} ${y - h - 32}v20" stroke="#7ff0d4" stroke-width="1.5"/><circle cx="${x + 28}" cy="${y - h - 33}" r="2.5" fill="#7ff0d4"/><circle cx="${x + 28}" cy="${y - h - 33}" r="9" fill="#7ff0d4" opacity=".18"/>`
    : kind === 'commercial' ? `<path d="M${x + 6} ${y - h + 6}l22 11 22 -11" stroke="#8fe8ff" stroke-width="1.2" fill="none" opacity=".8"/>`
    : '';
  return `<g>${pad}${front}${side}${roof}${windows}${crown}</g>`;
}

export interface CityArtInput { turn: number; buildings: Record<BuildingKind, { count: number; level: number }>; storm: number; hazardThisTurn?: number; condition?: number; reducedMotion?: boolean; hud?: boolean }

export function cityArt(s: CityArtInput): string {
  const order: BuildingKind[] = ['power', 'solar', 'factory', 'lab', 'commercial', 'residential', 'defense'];
  const list = order.flatMap((k) => Array.from({ length: Math.min(s.buildings[k].count, 12) }, () => ({ k, lv: s.buildings[k].level })));
  const shown = list.slice(0, 36);
  // Lay buildings on an isometric lattice centred in the frame (back rows first for correct overlap).
  const slots: { x: number; y: number }[] = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) slots.push({ x: 282 + (c - r) * 30, y: 118 + (c + r) * 15 });
  // Grow from the centre of the plot outwards so small cities look settled, not stranded on an edge.
  slots.sort((a, b) => Math.hypot(a.x - 282, (a.y - 193) * 2) - Math.hypot(b.x - 282, (b.y - 193) * 2));
  const lit = Math.max(2, Math.min(9, Math.round(((s.condition ?? 100) / 100) * 9)));
  const placed = shown.map((b, i) => ({ ...b, ...slots[i]! })).sort((a, b) => a.y - b.y);
  const tiles = placed.map((b) => building(b.k, b.lv, b.x, b.y, lit)).join('');
  // Ground plate with a street grid.
  const plate = `<path d="M310 98 L490 188 L310 278 L130 188 Z" fill="#141a24" stroke="#253042"/>`;
  let streets = '';
  for (let i = 0; i <= 6; i++) {
    streets += `<path d="M${310 - i * 30} ${98 + i * 15}l180 90" stroke="#202a39" stroke-width="1"/>`;
    streets += `<path d="M${310 + i * 30} ${98 + i * 15}l-180 90" stroke="#202a39" stroke-width="1"/>`;
  }
  const dark = s.storm > 60 || (s.hazardThisTurn ?? 0) > 0;
  const skyline = Array.from({ length: 22 }, (_, i) => { const w = 14 + ((i * 7) % 16), hh = 20 + ((i * 37) % 60); return `<rect x="${i * 30}" y="${140 - hh}" width="${w}" height="${hh}" fill="#121722"/>`; }).join('');
  const rain = dark ? Array.from({ length: Math.floor(14 + s.storm / 2) }, (_, i) => `<path d="M${(i * 41) % 620} ${(i % 7) * 22}l-7 20" stroke="#9fb0e6" stroke-width="1" opacity=".35"/>`).join('') : '';
  const bolt = dark ? '<path d="M470 20l-18 40h14l-12 34 30 -46h-14l14 -28z" fill="#c9b8ff" opacity=".7"/>' : '';
  const wear = (s.condition ?? 100) < 50 ? `<rect width="620" height="330" fill="#3b1a14" opacity="${((50 - (s.condition ?? 100)) / 110).toFixed(2)}"/>` : '';
  const hud = s.hud === false ? '' : `<text x="18" y="28" fill="#ffd08a" font-family="system-ui,sans-serif" font-size="12" font-weight="700">Month ${s.turn}</text>${list.length > shown.length ? `<text x="18" y="316" fill="#9a9db0" font-family="system-ui,sans-serif" font-size="11">+${list.length - shown.length} more buildings</text>` : ''}`;
  return `<svg viewBox="${s.hud === false ? '105 20 410 270' : '0 0 620 330'}" role="img" aria-label="Isometric city at night: ${shown.length} buildings shown"><defs><linearGradient id="citysky" x2="0" y2="1"><stop stop-color="${dark ? '#1a1426' : '#0f1626'}"/><stop offset="1" stop-color="#0a0d14"/></linearGradient><radialGradient id="cityglow" cx=".5" cy=".62" r=".45"><stop stop-color="#f5a524" stop-opacity=".16"/><stop offset="1" stop-color="#f5a524" stop-opacity="0"/></radialGradient></defs><rect width="620" height="330" fill="url(#citysky)"/>${skyline}<rect width="620" height="330" fill="url(#cityglow)"/>${plate}${streets}${tiles}${rain}${bolt}${wear}${hud}</svg>`;
}

// ---------------------------------------------------------------- Narrative Wars (strategy map)
const CONTOURS = Array.from({ length: 9 }, (_, i) => {
  const cx = [120, 480, 300, 80, 540, 250, 420, 170, 360][i]!, cy = [90, 70, 230, 300, 310, 140, 180, 220, 330][i]!;
  return [0, 1, 2].map((k) => `<ellipse cx="${cx}" cy="${cy}" rx="${40 + k * 22}" ry="${24 + k * 14}" transform="rotate(${(i * 23) % 60 - 30} ${cx} ${cy})" fill="none" stroke="#3b3322" stroke-width=".8" opacity="${(0.7 - k * 0.18).toFixed(2)}"/>`).join('');
}).join('');
const GRATICULE = Array.from({ length: 13 }, (_, i) => `<path d="M${i * 52} 0V400" stroke="#2a251a" stroke-width=".5"/>`).join('') + Array.from({ length: 9 }, (_, i) => `<path d="M0 ${i * 50}H620" stroke="#2a251a" stroke-width=".5"/>`).join('');

export function warsMapArt(owners: (FactionId | null)[], opts: { troops?: number[]; selected?: number | null; targets?: number[]; interactive?: boolean } = {}): string {
  const edges = MAP.flatMap((t) => t.adj.filter((j) => j > t.id).map((j) => `<line x1="${t.x}" y1="${t.y}" x2="${MAP[j]!.x}" y2="${MAP[j]!.y}" stroke="#7a6640" stroke-width="1.6" stroke-dasharray="2 5" stroke-linecap="round"/>`)).join('');
  const nodes = MAP.map((t, i) => {
    const owner = owners[i];
    const fill = owner ? FACTION[owner].color : '#2b281f';
    const sel = opts.selected === i, tgt = opts.targets?.includes(i);
    const ring = sel ? '#fff4d6' : tgt ? '#ff8a6b' : owner ? '#e7c08a' : '#5a4e36';
    const hex = Array.from({ length: 6 }, (_, k) => { const a = (Math.PI / 3) * k + Math.PI / 6; return `${(t.x + 34 * Math.cos(a)).toFixed(1)},${(t.y + 34 * Math.sin(a)).toFixed(1)}`; }).join(' ');
    const inner = Array.from({ length: 6 }, (_, k) => { const a = (Math.PI / 3) * k + Math.PI / 6; return `${(t.x + 28 * Math.cos(a)).toFixed(1)},${(t.y + 28 * Math.sin(a)).toFixed(1)}`; }).join(' ');
    return `<g ${opts.interactive ? `data-territory="${i}" tabindex="0" role="button" aria-label="${t.name}, ${owner ? FACTION[owner].name : 'neutral'}${opts.troops ? `, ${opts.troops[i]} troops` : ''}"` : ''} class="territory"><polygon points="${hex}" fill="${fill}" fill-opacity="${owner ? 0.88 : 0.75}" stroke="${ring}" stroke-width="${sel || tgt ? 3.5 : 1.6}"/><polygon points="${inner}" fill="none" stroke="${owner ? '#16130c' : '#5a4e36'}" stroke-opacity=".35" stroke-width=".8"/></g>`;
  }).join('');
  // Labels sit in their own non-interactive layer so each territory button contains no text of its own.
  const labels = `<g aria-hidden="true" pointer-events="none">${MAP.map((t, i) => { const ink = owners[i] ? '#16130c' : '#e9dcc0'; return `<text x="${t.x}" y="${t.y - 5}" text-anchor="middle" font-family="Georgia,'Iowan Old Style',serif" font-size="10" letter-spacing=".5" fill="${ink}">${t.name.split(' ')[0]}</text>${opts.troops ? `<text x="${t.x}" y="${t.y + 13}" text-anchor="middle" font-family="Georgia,serif" font-size="14" font-weight="700" fill="${ink}">${opts.troops[i]}</text>` : ''}`; }).join('')}</g>`;
  const rose = '<g transform="translate(578 46)" opacity=".75"><circle r="18" fill="none" stroke="#7a6640"/><path d="M0 -24L4 0 0 24 -4 0Z" fill="#e7c08a"/><path d="M-24 0L0 -3 24 0 0 3Z" fill="#7a6640"/><text y="-28" text-anchor="middle" font-family="Georgia,serif" font-size="9" fill="#e7c08a">N</text></g>';
  return `<svg viewBox="0 0 620 400" ${opts.interactive ? 'role="group" aria-label="Territory map: choose a territory"' : 'role="img" aria-label="Territory map"'}><defs><radialGradient id="parch" cx=".5" cy=".45" r=".75"><stop stop-color="#231f15"/><stop offset="1" stop-color="#110f0a"/></radialGradient></defs><rect width="620" height="400" fill="url(#parch)"/>${GRATICULE}${CONTOURS}<rect x="6" y="6" width="608" height="388" fill="none" stroke="#5a4e36" stroke-width="1"/><rect x="11" y="11" width="598" height="378" fill="none" stroke="#3b3322" stroke-width=".6"/>${rose}${edges}${nodes}${labels}</svg>`;
}

// ---------------------------------------------------------------- Volatility (arcade)
function arcadeArt(o: { density?: number; seed?: number } = {}): string {
  const density = o.density ?? 50, seed = o.seed ?? 7;
  // Perspective light grid to a horizon.
  let grid = '';
  for (let i = -10; i <= 10; i++) grid += `<path d="M310 150L${310 + i * 70} 330" stroke="#7b61ff" stroke-width=".8" opacity="${(0.55 - Math.abs(i) * 0.03).toFixed(2)}"/>`;
  for (let k = 0; k < 9; k++) { const y = 150 + Math.pow(k / 8, 1.8) * 180; grid += `<path d="M0 ${y.toFixed(1)}H620" stroke="#7b61ff" stroke-width=".8" opacity="${(0.15 + k * 0.05).toFixed(2)}"/>`; }
  // Angular debris: count follows density.
  const n = Math.round(6 + density / 6);
  let debris = '';
  for (let i = 0; i < n; i++) {
    const x = 240 + ((i * 131 + seed * 17) % 360), y = 40 + ((i * 89 + seed * 29) % 230), r = 7 + ((i * 13) % 14);
    const a = (i * 47) % 360;
    debris += `<path d="M${x} ${y - r}L${x + r * 0.9} ${y - r * 0.2}L${x + r * 0.4} ${y + r}L${x - r * 0.8} ${y + r * 0.5}L${x - r} ${y - r * 0.4}Z" transform="rotate(${a} ${x} ${y})" fill="${i % 4 === 0 ? '#2c2357' : '#1d1838'}" stroke="${i % 3 === 0 ? '#b49cff' : '#6c58d6'}" stroke-width="1.2"/>`;
  }
  const shards = [0, 1, 2].map((i) => { const x = 300 + i * 90, y = 120 + ((i * 53) % 90); return `<path d="M${x} ${y - 7}l5 7 -5 7 -5 -7z" fill="#7fe7ff"/><circle cx="${x}" cy="${y}" r="11" fill="#7fe7ff" opacity=".18"/>`; }).join('');
  const stars = Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 97) % 620}" cy="${(i * 37) % 140}" r="${i % 5 === 0 ? 1.4 : 0.8}" fill="#d7ccff" opacity="${(0.25 + (i % 4) * 0.15).toFixed(2)}"/>`).join('');
  const speed = Array.from({ length: 9 }, (_, i) => `<path d="M${20 + i * 11} ${120 + i * 9}H${120 + i * 6}" stroke="#ffb547" stroke-width="${i % 2 ? 1 : 2}" opacity="${(0.15 + i * 0.05).toFixed(2)}" stroke-linecap="round"/>`).join('');
  const ship = '<g transform="translate(150 170)"><path d="M-70 -6L0 -2 0 2 -70 6Z" fill="#ff7a3d" opacity=".55"/><path d="M-40 -3L0 -1 0 1 -40 3Z" fill="#ffd08a"/><path d="M38 0L-8 -18L0 0L-8 18Z" fill="#f5a524"/><path d="M38 0L-8 -18L4 -4Z" fill="#ffd08a"/><circle cx="12" cy="0" r="3" fill="#1a1205"/></g>';
  return `<svg viewBox="0 0 620 330" role="img" aria-label="Volatility course: ship flying through ${n} pieces of debris"><defs><linearGradient id="arcsky" x2="0" y2="1"><stop stop-color="#0c0a1f"/><stop offset=".45" stop-color="#1a1240"/><stop offset=".46" stop-color="#120d2c"/><stop offset="1" stop-color="#07060f"/></linearGradient><radialGradient id="sun" cx=".5" cy="1" r=".6"><stop stop-color="#f5a524" stop-opacity=".9"/><stop offset=".35" stop-color="#e0407a" stop-opacity=".45"/><stop offset="1" stop-color="#7b61ff" stop-opacity="0"/></radialGradient></defs><rect width="620" height="330" fill="url(#arcsky)"/>${stars}<ellipse cx="310" cy="150" rx="120" ry="60" fill="url(#sun)"/><rect y="150" width="620" height="180" fill="#07060f" opacity=".55"/>${grid}${debris}${shards}${speed}${ship}</svg>`;
}

const CITY_COVER = { turn: 12, storm: 10, hud: false, buildings: { residential: { count: 9, level: 2 }, factory: { count: 4, level: 1 }, commercial: { count: 6, level: 2 }, power: { count: 2, level: 1 }, solar: { count: 3, level: 1 }, lab: { count: 2, level: 2 }, defense: { count: 2, level: 1 } } } as const;
const covers: Record<GameSpec['game'], () => string> = {
  city: () => cityArt({ ...CITY_COVER, buildings: { ...CITY_COVER.buildings } }),
  arcade: () => arcadeArt(),
  wars: () => warsMapArt(MAP.map((_, i) => (i < 3 ? 'builders' : i < 5 ? 'yield' : i === 8 || i === 9 ? 'memes' : i === 11 ? 'vaults' : null))),
};
/** Cover art is decorative: it always sits inside a labelled link/button or beside the game title. */
export const cover = (spec: Pick<GameSpec, 'game'>): string => covers[spec.game]().replace(/^<svg ([^>]*?)role="img" aria-label="[^"]*"/, '<svg preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" $1');
/** Volatility course preview driven by a real debris-density parameter (used by the landing demo). */
export const arcadePreview = (density: number, seed = 7): string => arcadeArt({ density, seed });

/**
 * The landing stage: a wide Volatility debris field whose piece count follows a real debris-density
 * parameter (20 → sparse, 90 → crowded). Deterministic for a given (density, seed).
 */
export function heroScene(density: number, seed = 7): string {
  const W = 1600, H = 760, HZ = 330, VX = 1080; // vanishing point sits right of centre so the copy stays clear
  const n = Math.round(12 + density * 0.95);
  const rnd = (i: number, k: number) => { const x = Math.sin((i + 1) * 12.9898 + seed * 78.233 + k * 37.719) * 43758.5453; return x - Math.floor(x); };
  let grid = '';
  for (let i = -16; i <= 16; i++) grid += `<path d="M${VX} ${HZ}L${VX + i * 150} ${H}" stroke="#EEF0F8" stroke-width="1" opacity="${(0.16 - Math.abs(i) * 0.008).toFixed(3)}"/>`;
  for (let k = 1; k < 11; k++) { const y = HZ + Math.pow(k / 10, 1.9) * (H - HZ); grid += `<path d="M0 ${y.toFixed(1)}H${W}" stroke="#EEF0F8" stroke-width="1" opacity="${(0.03 + k * 0.012).toFixed(3)}"/>`; }
  let debris = '';
  for (let i = 0; i < n; i++) {
    const depth = rnd(i, 1); // 0 far … 1 near
    const x = 760 + rnd(i, 2) * 840, y = 60 + rnd(i, 3) * 620, r = 5 + depth * 26, a = rnd(i, 4) * 360;
    const near = depth > 0.72;
    debris += `<path d="M${x} ${y - r}L${x + r * 0.9} ${y - r * 0.2}L${x + r * 0.4} ${y + r}L${x - r * 0.8} ${y + r * 0.5}L${x - r} ${y - r * 0.4}Z" transform="rotate(${a.toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})" fill="${near ? '#232852' : '#191d3d'}" stroke="${near ? '#C9D0FF' : '#6F7BC4'}" stroke-opacity="${(0.35 + depth * 0.5).toFixed(2)}" stroke-width="${near ? 1.6 : 1}"/>`;
  }
  const stars = Array.from({ length: 90 }, (_, i) => `<circle cx="${(rnd(i, 7) * W).toFixed(0)}" cy="${(rnd(i, 8) * (HZ - 20)).toFixed(0)}" r="${rnd(i, 9) > 0.85 ? 1.6 : 0.9}" fill="#EEF0F8" opacity="${(0.2 + rnd(i, 10) * 0.5).toFixed(2)}"/>`).join('');
  const shards = [0, 1, 2, 3].map((i) => { const x = 1000 + i * 150, y = 200 + rnd(i, 11) * 300; return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="18" fill="#7fe7ff" opacity=".14"/><path d="M${x.toFixed(0)} ${(y - 9).toFixed(0)}l7 9 -7 9 -7 -9z" fill="#7fe7ff"/>`; }).join('');
  const trail = Array.from({ length: 10 }, (_, i) => `<path d="M${650 + i * 16} ${450 + i * 5}H${860 + i * 9}" stroke="#E9BC5A" stroke-width="${i % 2 ? 1 : 2}" opacity="${(0.08 + i * 0.04).toFixed(2)}" stroke-linecap="round"/>`).join('');
  const ship = '<g transform="translate(990 470) scale(1.5)"><path d="M-90 -6L0 -2 0 2 -90 6Z" fill="#FF7A90" opacity=".45"/><path d="M-50 -3L0 -1 0 1 -50 3Z" fill="#F3D9A0"/><path d="M38 0L-8 -18L0 0L-8 18Z" fill="#E9BC5A"/><path d="M38 0L-8 -18L4 -4Z" fill="#F3D9A0"/><circle cx="12" cy="0" r="3" fill="#1a1205"/></g>';
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Volatility course: a ship flying through ${n} pieces of debris"><defs><linearGradient id="hs-sky" x2="0" y2="1"><stop stop-color="#0B0E1E"/><stop offset=".43" stop-color="#1B1F4A"/><stop offset=".434" stop-color="#121533"/><stop offset="1" stop-color="#0B0E1E"/></linearGradient><radialGradient id="hs-sun" cx=".5" cy="1" r=".6"><stop stop-color="#E9BC5A" stop-opacity=".85"/><stop offset=".4" stop-color="#FF7A90" stop-opacity=".28"/><stop offset="1" stop-color="#0F1226" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#hs-sky)"/>${stars}<ellipse cx="${VX}" cy="${HZ}" rx="330" ry="150" fill="url(#hs-sun)"/>${grid}${debris}${shards}${trail}${ship}</svg>`;
}
