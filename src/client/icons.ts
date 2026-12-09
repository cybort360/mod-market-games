// Every UI icon in MOD comes from the Hugeicons free pack (@hugeicons/core-free-icons, MIT).
// Icons are rendered as inline SVG (no icon font, no network): `icon(I.play)` for HTML strings,
// `iconPath2D` for canvas drawing, and the studio's React `<Icon>` uses the same definitions.
import {
  Alert02Icon, ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowRight02Icon, ArrowUp01Icon, ArrowUpRight01Icon,
  ChartLineData02Icon, CheckmarkCircle02Icon, CircleIcon, Compass01Icon, Copy01Icon, DashboardSquare01Icon, Delete02Icon,
  FavouriteIcon, GitForkIcon, HourglassIcon, Link01Icon, Medal01Icon, PlayIcon, PlusSignIcon, Redo02Icon, Undo02Icon, Search01Icon, Shield01Icon,
  ShoppingBag02Icon, StarIcon, Clock01Icon, Download04Icon, HelpCircleIcon, FloppyDiskIcon, Tick02Icon, Cancel01Icon, MinusSignIcon, CenterFocusIcon, UserAdd01Icon, UserIcon, Wallet01Icon, WorkflowSquare10Icon,
} from '@hugeicons/core-free-icons';

export type IconDef = readonly (readonly [string, Readonly<Record<string, string | number>>])[];

/** Named icons used across the app (one place to swap a glyph). */
export const I = {
  discover: Compass01Icon, studio: WorkflowSquare10Icon, market: ChartLineData02Icon, shop: ShoppingBag02Icon,
  dashboard: DashboardSquare01Icon, admin: Shield01Icon, user: UserIcon, follow: UserAdd01Icon,
  play: PlayIcon, favourite: FavouriteIcon, star: StarIcon, medal: Medal01Icon, check: Tick02Icon, done: CheckmarkCircle02Icon,
  pending: CircleIcon, warn: Alert02Icon, external: ArrowUpRight01Icon, back: ArrowLeft01Icon, next: ArrowRight01Icon,
  flow: ArrowRight02Icon, up: ArrowUp01Icon, down: ArrowDown01Icon, remove: Delete02Icon, copy: Copy01Icon, remix: GitForkIcon,
  search: Search01Icon, undo: Undo02Icon, redo: Redo02Icon, wallet: Wallet01Icon, link: Link01Icon, shield: Shield01Icon, hourglass: HourglassIcon, plus: PlusSignIcon,
  history: Clock01Icon, download: Download04Icon, help: HelpCircleIcon, save: FloppyDiskIcon, close: Cancel01Icon, minus: MinusSignIcon, fit: CenterFocusIcon,
} as const satisfies Record<string, IconDef>;

const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const attr = (v: string | number) => String(v).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]!);

/**
 * Inline SVG markup for a Hugeicons definition. Decorative by default (aria-hidden);
 * pass `label` when the icon is the only content of a control.
 */
export function icon(def: IconDef, o: { size?: number; label?: string; cls?: string; strokeWidth?: number } = {}): string {
  const size = o.size ?? 18;
  const body = def.map(([tag, a]) => `<${tag} ${Object.entries(a).filter(([k]) => k !== 'key').map(([k, v]) => `${kebab(k)}="${attr(k === 'strokeWidth' && o.strokeWidth ? o.strokeWidth : v)}"`).join(' ')}/>`).join('');
  const a11y = o.label ? `role="img" aria-label="${attr(o.label)}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="hi${o.cls ? ` ${o.cls}` : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ${a11y}>${body}</svg>`;
}

/** Canvas drawing: the icon's paths and circles as a Path2D in a 24×24 box (stroke them). */
export function iconPath2D(def: IconDef): Path2D {
  const p = new Path2D();
  for (const [tag, a] of def) {
    if (tag === 'path' && a.d) p.addPath(new Path2D(String(a.d)));
    else if (tag === 'circle') { const c = new Path2D(); c.arc(Number(a.cx), Number(a.cy), Number(a.r), 0, Math.PI * 2); p.addPath(c); }
    else if (tag === 'rect') { const r = new Path2D(); r.roundRect(Number(a.x), Number(a.y), Number(a.width), Number(a.height), Number(a.rx ?? 0)); p.addPath(r); }
  }
  return p;
}

/** Five rating stars: filled up to `value` (rounded), outlined after. */
export const starRow = (value: number, size = 14) =>
  `<span class="stars" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => icon(I.star, { size, cls: i < Math.round(value) ? 'filled' : 'empty' })).join('')}</span>`;
