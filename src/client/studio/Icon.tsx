// React rendering of the shared Hugeicons definitions (same source as ../icons.ts).
import { createElement } from 'react';
import type { IconDef } from '../icons.ts';
export { I } from '../icons.ts';

export function Icon({ icon, size = 16, label, className }: { icon: IconDef; size?: number; label?: string; className?: string }) {
  return createElement('svg', { className: `hi${className ? ` ${className}` : ''}`, width: size, height: size, viewBox: '0 0 24 24', fill: 'none', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: 'false' }) },
    icon.map(([tag, attrs], i) => { const { key: _k, ...rest } = attrs as Record<string, string | number>; return createElement(tag, { key: i, ...rest }); }));
}
