export const Block = Object.freeze({
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, COPPER: 5,
  COBBLESTONE: 6, OAK_LOG: 7, OAK_PLANKS: 8, LEAVES: 9, BRICKS: 10, GLASS: 11,
  BEDROCK: 12, WATER: 13,
});

/**
 * Hardness is the time in seconds to break a block by hand in Survival. Infinity cannot be broken.
 * `drop` is the material added to the inventory, and `dropChance` is its probability.
 * @param {number} id @param {string} name @param {string} side
 * @param {{top?: string, bottom?: string, solid?: boolean, opacity?: 'opaque'|'cutout'|'translucent',
 * hardness?: number, drop?: number, dropChance?: number}} options */
function define(id, name, side, {
  top = side, bottom = side, solid = true, opacity = 'opaque', hardness = Infinity, drop = id, dropChance = 1,
} = {}) {
  return Object.freeze({ id, name, solid, opacity, hardness, drop, dropChance, textures: Object.freeze({ side, top, bottom }) });
}

export const blocks = Object.freeze([
  define(Block.AIR, 'Air', '', { solid: false }),
  define(Block.GRASS, 'Grass', 'grassSide', { top: 'grass', bottom: 'dirt', hardness: 0.6, drop: Block.DIRT }),
  define(Block.DIRT, 'Dirt', 'dirt', { hardness: 0.5 }),
  define(Block.STONE, 'Stone', 'stone', { hardness: 1.6, drop: Block.COBBLESTONE }),
  define(Block.SAND, 'Sand', 'sand', { hardness: 0.5 }),
  define(Block.COPPER, 'Copper', 'copper', { hardness: 3 }),
  define(Block.COBBLESTONE, 'Cobblestone', 'cobble', { hardness: 2 }),
  define(Block.OAK_LOG, 'Oak log', 'bark', { top: 'rings', bottom: 'rings', hardness: 2 }),
  define(Block.OAK_PLANKS, 'Oak planks', 'planks', { hardness: 1.8 }),
  define(Block.LEAVES, 'Leaves', 'leaves', { opacity: 'cutout', hardness: 0.2, dropChance: 0.25 }),
  define(Block.BRICKS, 'Bricks', 'bricks', { hardness: 2.2 }),
  define(Block.GLASS, 'Glass', 'glass', { opacity: 'translucent', hardness: 0.3, drop: Block.AIR }),
  define(Block.BEDROCK, 'Bedrock', 'bedrock'),
  define(Block.WATER, 'Water', 'waterSide', { top: 'water', solid: false, opacity: 'translucent', drop: Block.AIR }),
]);

/** @param {number} id */
export function getBlock(id) {
  return Number.isInteger(id) && id >= 0 && id < blocks.length ? blocks[id] : undefined;
}

/** Materials a player can hold and place. @param {number} id */
export function placeable(id) {
  return Boolean(getBlock(id)) && id !== Block.AIR && id !== Block.WATER && id !== Block.BEDROCK;
}
