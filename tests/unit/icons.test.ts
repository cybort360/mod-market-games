import test from 'node:test';
import assert from 'node:assert/strict';
import { I, icon, starRow } from '../../src/client/icons.ts';

test('icons: Hugeicons definitions render as accessible inline SVG', () => {
  const play = icon(I.play);
  assert.match(play, /^<svg class="hi" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">/);
  assert.match(play, /stroke-width="1.5"/, 'camelCase attributes become SVG attributes');
  assert.doesNotMatch(play, /\bkey=/, 'React keys are dropped');
  const labelled = icon(I.remove, { label: 'Demolish "x"', size: 14 });
  assert.match(labelled, /role="img" aria-label="Demolish &quot;x&quot;"/, 'labels are escaped');
  assert.match(labelled, /width="14"/);
  for (const [name, def] of Object.entries(I)) assert.ok(def.length > 0 && def.every(([tag]) => ['path', 'circle', 'rect', 'line', 'ellipse', 'polyline', 'polygon'].includes(tag)), name);
  const stars = starRow(3.4);
  assert.equal((stars.match(/class="hi filled"/g) ?? []).length, 3);
  assert.equal((stars.match(/class="hi empty"/g) ?? []).length, 2);
});
