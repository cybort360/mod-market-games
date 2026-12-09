import type { GameId } from '../../game/registry.ts';
import { arcadeRenderer } from './arcade.ts';
import { cityRenderer } from './city.ts';
import { warsRenderer } from './wars.ts';
import type { GameRenderer } from './types.ts';

/** One renderer per registered game type; the Record type forces new game IDs to add one. */
export const renderers: Readonly<Record<GameId, GameRenderer>> = { city: cityRenderer, arcade: arcadeRenderer, wars: warsRenderer };
