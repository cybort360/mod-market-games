// Shared copy and helpers for the Studio start screen. Used by both the pre-painted HTML
// (pages/studio.ts) and the React screen (studio/App.tsx) so the two stay identical.
import type { GameId } from '../../game/registry.ts';

export const STUDIO_HOME = {
  title: 'Make a market-driven game.',
  description: 'Start from a game type, use a template, or continue a draft. Your work saves on this device.',
  guidedTitle: 'Build your first market rule',
  guidedDescription: 'Change a liquidity rule, test the course, then publish your version.',
} as const;

/** One line per game type: what kind of game it is and how you win. */
export const GAME_PITCH: Readonly<Record<GameId, string>> = {
  city: 'Turn-based city builder. Grow population, reserves, happiness and research before your term ends.',
  arcade: 'Real-time flight course. Steer through debris and reach the finish before your hull gives out.',
  wars: 'Turn-based territory war. Hold 8 of 12 territories, or lead the rankings when the war ends.',
};

/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date. */
export function editedAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return iso.slice(0, 10);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) { const d = Math.floor(s / 86400); return `${d} day${d === 1 ? '' : 's'} ago`; }
  return iso.slice(0, 10);
}
