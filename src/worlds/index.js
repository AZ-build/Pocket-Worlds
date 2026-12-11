import { TestRoomWorld } from './testroom/TestRoomWorld.js';
import { AquariumWorld } from './aquarium/AquariumWorld.js';
import { aquariumConfig } from './aquarium/config.js';
import { JungleWorld } from './jungle/JungleWorld.js';
import { jungleConfig } from './jungle/config.js';
import { DenWorld } from './den/DenWorld.js';
import { denConfig } from './den/config.js';
import { GlowmoonWorld } from './glowmoon/GlowmoonWorld.js';
import { glowmoonConfig } from './glowmoon/config.js';
import { GrottoWorld } from './grotto/GrottoWorld.js';
import { grottoConfig } from './grotto/config.js';

/**
 * World registry. Each entry is a factory so a world is only built when used.
 * New habitats (jungle, dragon's den…) register here with their own config.
 */
export const WORLDS = {
  aquarium: () => new AquariumWorld(aquariumConfig),
  jungle: () => new JungleWorld(jungleConfig),
  den: () => new DenWorld(denConfig),
  glowmoon: () => new GlowmoonWorld(glowmoonConfig),
  grotto: () => new GrottoWorld(grottoConfig),
  test: () => new TestRoomWorld(),
};

export const DEFAULT_WORLD = 'aquarium';

/** what the world picker shows, in order */
export const WORLD_LIST = [
  { id: 'aquarium', name: 'Living Aquarium', blurb: 'Fish, coral and caustic light', swatch: 'linear-gradient(160deg,#5fd0e6,#0b4a5c)' },
  { id: 'jungle', name: 'Jungle Treehouse', blurb: 'A lemur, a rope swing, a waterfall', swatch: 'linear-gradient(160deg,#cfe8a8,#2f5a2a)' },
  { id: 'den', name: "Dragon's Den", blurb: 'A hearth, a hoard, a tiny dragon', swatch: 'linear-gradient(160deg,#ffb060,#3a1a0a)' },
  { id: 'glowmoon', name: 'Glowmoon Terrarium', blurb: 'Floating islands and glowing drifters', swatch: 'linear-gradient(160deg,#8a6aff,#0a0628)' },
  { id: 'grotto', name: 'Mossglow Hollow', blurb: 'A fox-moth, mushrooms and fairy lights', swatch: 'linear-gradient(160deg,#ffd8a0,#1a2a18)' },
];
