import { readFileSync } from 'node:fs';
import { checkSpec } from '../spec/schema.ts';
import type { Repository } from './types.ts';

export interface ImportReport { imported: number; skippedExisting: number; invalid: { id: unknown; reason: string }[]; orphanedParents: string[] }

/**
 * Imports a MOD v0.2 `.storage/publications.json` into any repository.
 * Specs are validated and upgraded to the current schema; IDs, timestamps and parent links
 * are preserved. Idempotent: records that already exist are skipped.
 */
export async function importLegacyPublications(file: string, repo: Repository): Promise<ImportReport> {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) throw new Error('Legacy publications file must contain an array');
  const report: ImportReport = { imported: 0, skippedExisting: 0, invalid: [], orphanedParents: [] };
  const ids = new Set(data.map((x: { id?: unknown }) => x?.id));
  // Parents were always published before their remixes; sorting by time keeps FK order valid.
  const sorted = [...data].sort((a, b) => String(a?.createdAt).localeCompare(String(b?.createdAt)));
  for (const raw of sorted as Record<string, unknown>[]) {
    const r = checkSpec(raw?.spec);
    if (typeof raw?.id !== 'string' || !r.ok) {
      report.invalid.push({ id: raw?.id, reason: r.ok ? 'missing id' : r.issues.map((i) => `${i.path} ${i.message}`).join('; ') });
      continue;
    }
    if (await repo.publications.get(raw.id)) { report.skippedExisting++; continue; }
    let parent = typeof raw.parent === 'string' ? raw.parent : null;
    if (parent && !ids.has(parent)) { report.orphanedParents.push(raw.id); parent = null; }
    const createdAt = typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString();
    await repo.publications.create({ id: raw.id, createdAt, parent, ownerId: null, spec: r.spec });
    report.imported++;
  }
  return report;
}
