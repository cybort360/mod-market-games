import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSpec, CURRENT_SCHEMA_VERSION, upgradeSpec, validateSpec } from '../../src/spec/schema.ts';
import { templates } from '../../src/spec/templates.ts';
import { AppError } from '../../src/platform/errors.ts';

const legacy = JSON.parse(readFileSync(new URL('../fixtures/v0.2-publications.json', import.meta.url), 'utf8')) as { spec: Record<string, unknown> }[];

test('every v0.2 (schema v1) spec is accepted and upgraded without changing its content', () => {
  for (const { spec } of legacy) {
    assert.equal(spec.schemaVersion, undefined);
    const upgraded = validateSpec(spec);
    assert.equal(upgraded.schemaVersion, CURRENT_SCHEMA_VERSION);
    const { schemaVersion: _v, ...rest } = upgraded;
    assert.deepEqual(rest, spec);
  }
});

test('v0.2 templates (without schemaVersion) still validate', () => {
  for (const t of templates) {
    const { schemaVersion: _v, ...v1 } = t;
    assert.deepEqual(validateSpec(v1), t);
  }
});

test('unknown future schema versions are rejected, not guessed', () => {
  assert.equal(checkSpec({ ...templates[0], schemaVersion: 99 }).ok, false);
  assert.deepEqual(upgradeSpec(null), null);
});

test('validation errors are structured with field paths', () => {
  const bad = structuredClone(templates[1]!) as unknown as { rules: { high: number }[]; title: string };
  bad.rules[1]!.high = 999;
  bad.title = '';
  try {
    validateSpec(bad);
    assert.fail('should throw');
  } catch (e) {
    assert.ok(e instanceof AppError);
    assert.equal(e.code, 'VALIDATION_FAILED');
    const paths = e.details!.map((d) => d.path);
    assert.ok(paths.includes('title'));
    assert.ok(paths.includes('rules.1.high'));
  }
});

test('output bounds come from the game registry', () => {
  const r = structuredClone(templates[0]!) as unknown as { rules: { low: number }[] };
  r.rules[0]!.low = 24; // production min is 25
  assert.equal(checkSpec(r).ok, false);
  r.rules[0]!.low = 25;
  assert.equal(checkSpec(r).ok, true);
});

test('rules must bind every parameter of the chosen game, and only those', () => {
  const missing = { ...templates[0]!, rules: [templates[0]!.rules[0]!] };
  assert.equal(checkSpec(missing).ok, false);
  const wrongGame = { ...templates[0]!, game: 'arcade' };
  assert.equal(checkSpec(wrongGame).ok, false);
});

test('unknown fields are stripped, prototype keys cannot leak through', () => {
  const s = validateSpec({ ...templates[0], extra: 1, ...JSON.parse('{"__proto__":{"polluted":true}}') });
  assert.equal((s as Record<string, unknown>).extra, undefined);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('non-finite and non-numeric rule values are rejected', () => {
  for (const v of [Number.NaN, Number.POSITIVE_INFINITY, '5']) {
    // The Volatility template still has an inline metric rule (speed ← SOL 24h change).
    const s = structuredClone(templates[1]!) as unknown as { rules: { min?: unknown }[] };
    s.rules.find((r) => r.min !== undefined)!.min = v;
    assert.equal(checkSpec(s).ok, false, String(v));
  }
});
