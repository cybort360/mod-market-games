import type { AnyGame, ParameterDefinition } from './runtime/types.ts';
import { cityGame } from './games/city.ts';
import { arcadeGame } from './games/arcade.ts';
import { warsGame } from './games/wars.ts';

/**
 * Game type registry. Adding a game = implement GameDefinition (src/game/runtime/types.ts),
 * register it here and add a renderer in src/client/renderers. The spec schema derives
 * parameter bounds and required bindings from this registry.
 */
export const GAME_IDS = ['city', 'arcade', 'wars'] as const;
export type GameId = (typeof GAME_IDS)[number];

export const gameRegistry: Readonly<Record<GameId, AnyGame>> = { city: cityGame, arcade: arcadeGame, wars: warsGame };

export function gameDefinition(id: GameId): AnyGame {
  return gameRegistry[id];
}

export function parameterDefinition(game: GameId, target: string): ParameterDefinition | undefined {
  return gameRegistry[game].parameters.find((p) => p.id === target);
}
