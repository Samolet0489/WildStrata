export const Block = Object.freeze({
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, COPPER: 5,
  COBBLESTONE: 6, OAK_LOG: 7, OAK_PLANKS: 8, LEAVES: 9, BRICKS: 10, GLASS: 11,
  BEDROCK: 12, WATER: 13,
});

/** @param {number} id @param {string} name @param {string} side
 * @param {{top?: string, bottom?: string, solid?: boolean, opacity?: 'opaque'|'cutout'|'translucent'}} options */
function define(id, name, side, { top = side, bottom = side, solid = true, opacity = 'opaque' } = {}) {
  return Object.freeze({ id, name, solid, opacity, textures: Object.freeze({ side, top, bottom }) });
}

export const blocks = Object.freeze([
  define(Block.AIR, 'Air', '', { solid: false }),
  define(Block.GRASS, 'Grass', 'grassSide', { top: 'grass', bottom: 'dirt' }),
  define(Block.DIRT, 'Dirt', 'dirt'),
  define(Block.STONE, 'Stone', 'stone'),
  define(Block.SAND, 'Sand', 'sand'),
  define(Block.COPPER, 'Copper', 'copper'),
  define(Block.COBBLESTONE, 'Cobblestone', 'cobble'),
  define(Block.OAK_LOG, 'Oak log', 'bark', { top: 'rings', bottom: 'rings' }),
  define(Block.OAK_PLANKS, 'Oak planks', 'planks'),
  define(Block.LEAVES, 'Leaves', 'leaves', { opacity: 'cutout' }),
  define(Block.BRICKS, 'Bricks', 'bricks'),
  define(Block.GLASS, 'Glass', 'glass', { opacity: 'translucent' }),
  define(Block.BEDROCK, 'Bedrock', 'bedrock'),
  define(Block.WATER, 'Water', 'waterSide', { top: 'water', solid: false, opacity: 'translucent' }),
]);

/** @param {number} id */
export function getBlock(id) {
  return Number.isInteger(id) && id >= 0 && id < blocks.length ? blocks[id] : undefined;
}
