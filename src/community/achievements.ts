// Achievements are computed from real recorded activity only.
export interface ActivityFacts { plays: number; wins: number; distinctGames: number; archetypes: string[]; verifiedScores: number; publicGames: number; remixes: number; ratings: number; comments: number; followers: number }
export const ACHIEVEMENTS: readonly { id: string; label: string; description: string; earned: (f: ActivityFacts) => boolean }[] = [
  { id: 'first-play', label: 'First steps', description: 'Play any game.', earned: (f) => f.plays >= 1 },
  { id: 'first-win', label: 'Victorious', description: 'Win a game.', earned: (f) => f.wins >= 1 },
  { id: 'regular', label: 'Regular', description: 'Play 10 sessions.', earned: (f) => f.plays >= 10 },
  { id: 'explorer', label: 'Explorer', description: 'Play 3 different games.', earned: (f) => f.distinctGames >= 3 },
  { id: 'all-archetypes', label: 'Polymath', description: 'Play a city, an arcade and a war game.', earned: (f) => ['city', 'arcade', 'wars'].every((a) => f.archetypes.includes(a)) },
  { id: 'verified', label: 'On the board', description: 'Post a server-verified challenge score.', earned: (f) => f.verifiedScores >= 1 },
  { id: 'creator', label: 'Creator', description: 'Publish a public game.', earned: (f) => f.publicGames >= 1 },
  { id: 'remixer', label: 'Remixer', description: 'Publish a remix of another game.', earned: (f) => f.remixes >= 1 },
  { id: 'critic', label: 'Critic', description: 'Rate 5 games.', earned: (f) => f.ratings >= 5 },
  { id: 'voice', label: 'Community voice', description: 'Post a comment.', earned: (f) => f.comments >= 1 },
  { id: 'followed', label: 'Followed', description: 'Gain a follower.', earned: (f) => f.followers >= 1 },
];
