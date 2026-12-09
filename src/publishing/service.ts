import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import { AppError } from '../platform/errors.ts';
import type { PublicUser } from '../auth/service.ts';
import type { PublicationRecord, Repository } from '../persistence/types.ts';
import { validateSpec, type GameSpec } from '../spec/schema.ts';

export const publishInput = z.object({ spec: z.unknown(), parent: z.string().max(100).nullish() });

export interface PublicationView {
  id: string;
  createdAt: string;
  parent: string | null;
  spec: GameSpec;
  /** Present when published by a signed-in creator; `spec.author` is then their display name. */
  owner: { id: string; displayName: string } | null;
  gameId?: string | null;
}

/** Publishing: immutable versions, remix attribution, ownership. */
export function createPublishingService(repo: Repository, options: { allowAnonymous: boolean; now?: () => number }) {
  const now = options.now ?? Date.now;
  const ownerCache = new Map<string, string>();
  async function view(p: PublicationRecord): Promise<PublicationView> {
    let owner: PublicationView['owner'] = null;
    if (p.ownerId) {
      let name = ownerCache.get(p.ownerId);
      if (name === undefined) {
        name = (await repo.users.getById(p.ownerId))?.displayName ?? '';
        ownerCache.set(p.ownerId, name);
      }
      if (name) owner = { id: p.ownerId, displayName: name };
    }
    return { id: p.id, createdAt: p.createdAt, parent: p.parent, spec: p.spec, owner, gameId: p.gameId ?? null };
  }
  return {
    async list(limit = 100) {
      return Promise.all((await repo.publications.list(Math.min(Math.max(1, limit), 100))).map(view));
    },
    async get(id: string) {
      const p = await repo.publications.get(id);
      if (!p) throw new AppError('NOT_FOUND', 'Publication not found');
      return view(p);
    },
    async publish(input: unknown, user: PublicUser | null): Promise<PublicationView> {
      if (!user && !options.allowAnonymous) throw new AppError('UNAUTHENTICATED', 'Sign in to publish');
      const parsed = publishInput.safeParse(input);
      if (!parsed.success) throw new AppError('VALIDATION_FAILED', 'Body must be {spec, parent?}');
      let spec = validateSpec(parsed.data.spec);
      // Signed-in creators publish under their account name; anonymous names stay self-declared.
      if (user) spec = { ...spec, author: user.displayName };
      let parent: string | null = null;
      if (parsed.data.parent) {
        const p = await repo.publications.get(parsed.data.parent);
        if (!p || p.spec.game !== spec.game) throw new AppError('VALIDATION_FAILED', 'Invalid remix parent');
        parent = p.id;
      }
      const record = await repo.publications.create({ id: randomUUID(), createdAt: new Date(now()).toISOString(), parent, ownerId: user?.id ?? null, spec });
      return view(record);
    },
  };
}
export type PublishingService = ReturnType<typeof createPublishingService>;
