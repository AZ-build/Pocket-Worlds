import { TestRoomWorld } from './testroom/TestRoomWorld.js';
import { AquariumWorld } from './aquarium/AquariumWorld.js';
import { aquariumConfig } from './aquarium/config.js';

/**
 * World registry. Each entry is a factory so a world is only built when used.
 * New habitats (jungle, dragon's den…) register here with their own config.
 */
export const WORLDS = {
  aquarium: () => new AquariumWorld(aquariumConfig),
  test: () => new TestRoomWorld(),
};

export const DEFAULT_WORLD = 'aquarium';
