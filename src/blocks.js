export const Block = Object.freeze({
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, COPPER: 5,
  COBBLESTONE: 6, OAK_LOG: 7, OAK_PLANKS: 8, LEAVES: 9, BRICKS: 10, GLASS: 11,
  BEDROCK: 12, WATER: 13, WORKBENCH: 14, FURNACE: 15, TORCH: 16, COAL_SEAM: 17, GLOAM_LANTERN: 18,
});

/**
 * Hardness is the time in seconds to break a block by hand in Survival. Infinity cannot be broken.
 * `drop` is the material added to the inventory, and `dropChance` is its probability.
 * `pick` blocks break faster with a pick, and drop nothing unless the pick's tier reaches `tier`.
 * `light` is the block light a block gives, from 0 to 15. A `post` is drawn as two crossed quads instead of a cube
 * and needs a solid block beneath it.
 * @param {number} id @param {string} name @param {string} side
 * @param {{top?: string, bottom?: string, solid?: boolean, opacity?: 'opaque'|'cutout'|'translucent',
 * hardness?: number, drop?: number, dropChance?: number, pick?: boolean, tier?: number, light?: number,
 * post?: boolean}} options */
function define(id, name, side, {
  top = side, bottom = side, solid = true, opacity = 'opaque', hardness = Infinity, drop = id, dropChance = 1,
  pick = false, tier = 0, light = 0, post = false,
} = {}) {
  return Object.freeze({
    id, name, solid, opacity, hardness, drop, dropChance, pick, tier, light, post,
    textures: Object.freeze({ side, top, bottom }),
  });
}

export const blocks = Object.freeze([
  define(Block.AIR, 'Air', '', { solid: false }),
  define(Block.GRASS, 'Grass', 'grassSide', { top: 'grass', bottom: 'dirt', hardness: 0.6, drop: Block.DIRT }),
  define(Block.DIRT, 'Dirt', 'dirt', { hardness: 0.5 }),
  define(Block.STONE, 'Stone', 'stone', { hardness: 1.6, drop: Block.COBBLESTONE, pick: true, tier: 1 }),
  define(Block.SAND, 'Sand', 'sand', { hardness: 0.5 }),
  define(Block.COPPER, 'Copper', 'copper', { hardness: 3, pick: true, tier: 2 }),
  define(Block.COBBLESTONE, 'Cobblestone', 'cobble', { hardness: 2, pick: true, tier: 1 }),
  define(Block.OAK_LOG, 'Oak log', 'bark', { top: 'rings', bottom: 'rings', hardness: 2 }),
  define(Block.OAK_PLANKS, 'Oak planks', 'planks', { hardness: 1.8 }),
  define(Block.LEAVES, 'Leaves', 'leaves', { opacity: 'cutout', hardness: 0.2, dropChance: 0.25 }),
  define(Block.BRICKS, 'Bricks', 'bricks', { hardness: 2.2, pick: true, tier: 1 }),
  define(Block.GLASS, 'Glass', 'glass', { opacity: 'translucent', hardness: 0.3, drop: Block.AIR }),
  define(Block.BEDROCK, 'Bedrock', 'bedrock'),
  define(Block.WATER, 'Water', 'waterSide', { top: 'water', solid: false, opacity: 'translucent', drop: Block.AIR }),
  define(Block.WORKBENCH, 'Workbench', 'workbenchSide', { top: 'workbenchTop', bottom: 'planks', hardness: 2.5 }),
  define(Block.FURNACE, 'Furnace', 'furnaceSide', { top: 'furnaceTop', bottom: 'cobble', hardness: 3.5, pick: true, tier: 1 }),
  define(Block.TORCH, 'Torch', 'torch', { solid: false, opacity: 'cutout', hardness: 0.05, light: 14, post: true }),
  // A coal seam drops coal, item 269 (`Item.COAL` in items.js, which imports this module).
  define(Block.COAL_SEAM, 'Coal seam', 'coalSeam', { hardness: 2.2, drop: 269, pick: true, tier: 1 }),
  // A lantern lets light through like leaves, so its own glow spreads from its cell, while it stays a solid block.
  define(Block.GLOAM_LANTERN, 'Gloam lantern', 'gloamLantern', { opacity: 'cutout', hardness: 0.6, light: 15 }),
]);

/** Whether a block stops light. Only opaque cubes do. @param {number} id */
export function blocksLight(id) {
  return id !== Block.AIR && blocks[id]?.opacity === 'opaque';
}

/** Whether a post such as a torch may stand on a block. @param {number} id */
export function supportsPost(id) {
  return Boolean(blocks[id]?.solid) && blocks[id].opacity === 'opaque';
}

/** @param {number} id */
export function getBlock(id) {
  return Number.isInteger(id) && id >= 0 && id < blocks.length ? blocks[id] : undefined;
}

/** Materials a player can hold and place. @param {number} id */
export function placeable(id) {
  return Boolean(getBlock(id)) && id !== Block.AIR && id !== Block.WATER && id !== Block.BEDROCK;
}
