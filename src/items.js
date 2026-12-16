import { Block, blocks, placeable } from './blocks.js';

/** Stack size for blocks and other stackable items. */
export const MAX_STACK = 64;

/**
 * Item IDs that are not blocks. They start at 256 so they never overlap block IDs,
 * which also appear in world edits. Keep them stable: they are stored in saves.
 */
export const Item = Object.freeze({
  HANDLE: 256, TIMBER_PICK: 257, STONE_PICK: 258, COPPER_PICK: 259,
});

/** @typedef {{tier:number, speed:number, durability:number}} Tool */
/** @typedef {{id:number, name:string, icon:string, stack:number, block:boolean, tool:Tool|null}} ItemInfo */

/** @param {number} id @param {string} name @param {string} icon @param {Tool|null} tool @returns {ItemInfo} */
function define(id, name, icon, tool = null) {
  return Object.freeze({ id, name, icon, stack: tool ? 1 : MAX_STACK, block: false, tool: tool && Object.freeze(tool) });
}

/** Picks: `tier` sets which blocks drop, `speed` divides their breaking time, `durability` counts uses. */
const tools = [
  define(Item.HANDLE, 'Handle', 'handle'),
  define(Item.TIMBER_PICK, 'Timber pick', 'timberPick', { tier: 1, speed: 2, durability: 48 }),
  define(Item.STONE_PICK, 'Stone pick', 'stonePick', { tier: 2, speed: 3, durability: 120 }),
  define(Item.COPPER_PICK, 'Copper pick', 'copperPick', { tier: 2, speed: 4.5, durability: 260 }),
];

/** @type {Map<number, ItemInfo>} */
const registry = new Map([
  ...blocks.filter(block => placeable(block.id)).map(block => /** @type {[number, ItemInfo]} */ ([block.id, Object.freeze({
    id: block.id, name: block.name, icon: block.textures.side, stack: MAX_STACK, block: true, tool: null,
  })])),
  ...tools.map(item => /** @type {[number, ItemInfo]} */ ([item.id, item])),
]);

/** Everything a player can hold. @param {number} id */
export function getItem(id) {
  return registry.get(id);
}

/** @param {number} id */
export function holdable(id) {
  return registry.has(id);
}

/** @param {number} id */
export function maxStack(id) {
  return registry.get(id)?.stack ?? 0;
}

/** The tool data for a held item, or null for blocks, handles and empty hands. @param {number} id */
export function toolOf(id) {
  return registry.get(id)?.tool ?? null;
}

/** Display name for a held item, or "Empty". @param {number} id */
export function itemName(id) {
  return id === Block.AIR ? 'Empty' : registry.get(id)?.name ?? 'Unknown item';
}
