import type { GameSpec } from '../spec/schema.ts';

export interface PublicationRecord {
  id: string;
  createdAt: string;
  parent: string | null;
  ownerId: string | null;
  spec: GameSpec;
  /** Platform game this version belongs to (PostgreSQL only); access rules then apply. */
  gameId?: string | null;
}
export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  recoveryHash?: string | null;
  createdAt: string;
}
export interface SessionRecord {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

/**
 * Immutable market-input capture for a challenge. Derived game inputs are kept permanently;
 * provider-sourced raw values live in `raw` and are purged at `rawExpiresAt` (retention policy).
 */
export interface CaptureRecord {
  id: string;
  createdAt: string;
  mode: string;
  modeOptions: Record<string, unknown>;
  spec: GameSpec;
  params: Record<string, number>;
  /** Readings without raw provider values (status, normalized, output, timestamps, provenance). */
  readings: unknown[];
  raw: Record<string, number | null> | null;
  rawExpiresAt: string | null;
  inputHash: string;
  /** Fixed play settings for every player of this challenge. */
  play: { difficulty: string; options: Record<string, string>; rulesVersion?: number };
}

export interface ScoreRecord {
  id: string;
  createdAt: string;
  challengeId: string;
  game: string;
  rulesVersion: number;
  score: number;
  outcome: 'won' | 'lost';
  reason: string;
  summary: { label: string; value: number }[];
  actions: unknown[];
  userId: string | null;
  playerName: string;
}

/** Storage port. Domain services depend on this, never on a concrete database. */
export interface Repository {
  readonly kind: 'postgres' | 'file' | 'memory';
  publications: {
    list(limit: number): Promise<PublicationRecord[]>;
    get(id: string): Promise<PublicationRecord | null>;
    /** Inserts an immutable version. */
    create(record: PublicationRecord): Promise<PublicationRecord>;
  };
  users: {
    create(user: UserRecord): Promise<UserRecord>;
    getById(id: string): Promise<UserRecord | null>;
    getByEmail(email: string): Promise<UserRecord | null>;
    replaceCredentials(user: UserRecord, passwordHash: string, recoveryHash: string | null): Promise<boolean>;
  };
  captures: {
    create(c: CaptureRecord): Promise<CaptureRecord>;
    get(id: string): Promise<CaptureRecord | null>;
    /** Removes raw provider values whose retention expired; returns rows affected. */
    purgeExpiredRaw(now: Date): Promise<number>;
  };
  scores: {
    create(s: ScoreRecord): Promise<ScoreRecord>;
    top(challengeId: string, limit: number): Promise<Omit<ScoreRecord, 'actions'>[]>;
    byUser(userId: string): Promise<Omit<ScoreRecord, 'actions'>[]>;
  };
  daily: {
    get(day: string, game: string): Promise<string | null>;
    /** Records the day's challenge if none exists; returns the winning id (first writer wins). */
    claim(day: string, game: string, challengeId: string): Promise<string>;
  };
  sessions: {
    create(session: SessionRecord): Promise<void>;
    get(tokenHash: string): Promise<SessionRecord | null>;
    delete(tokenHash: string): Promise<void>;
    deleteExpired(now: Date): Promise<number>;
  };
  health(): Promise<void>;
  close(): Promise<void>;
}
