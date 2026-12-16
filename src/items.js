import { Block, blocks, placeable } from './blocks.js';

/** Stack size for blocks and other stackable items. */
export const MAX_STACK = 64;

/**
 * Item IDs that are not blocks. They start at 256 so they never overlap block IDs,
 * which also appear in world edits. Keep them stable: they are stored in saves.
 */
export const Item = Object.freeze({
  HANDLE: 256, TIMBER_PICK: 257, STONE_PICK: 258, COPPER_PICK: 259,
  BERRIES: 260, RAW_HAUNCH: 261, RAW_FOWL: 262, ROAST_HAUNCH: 263, ROAST_FOWL: 264,
});

/** The first food item. Version 3 saves can hold only items below it. */
export const FIRST_FOOD = Item.BERRIES;
/** The first cooked food. Version 4 saves can hold only items below it. */
export const FIRST_COOKED = Item.ROAST_HAUNCH;

/** @typedef {{tier:number, speed:number, durability:number, attack:number}} Tool */
/** @typedef {{id:number, name:string, plural:string, icon:string, stack:number, block:boolean, tool:Tool|null, food:number}} ItemInfo */

/** `food` is the number of food points eating one restores, or 0 for items that are not food.
 * @param {number} id @param {string} name @param {string} icon @param {{tool?:Tool, food?:number, plural?:string}} options
 * @returns {ItemInfo} */
function define(id, name, icon, { tool, food = 0, plural = name + 's' } = {}) {
  return Object.freeze({
    id, name, plural, icon, stack: tool ? 1 : MAX_STACK, block: false, tool: tool ? Object.freeze(tool) : null, food,
  });
}

/** Picks: `tier` sets which blocks drop, `speed` divides their breaking time, `durability` counts uses,
 * and `attack` is the damage a strike deals to a creature. */
const tools = [
  define(Item.HANDLE, 'Handle', 'handle'),
  define(Item.TIMBER_PICK, 'Timber pick', 'timberPick', { tool: { tier: 1, speed: 2, durability: 48, attack: 3 } }),
  define(Item.STONE_PICK, 'Stone pick', 'stonePick', { tool: { tier: 2, speed: 3, durability: 120, attack: 4 } }),
  define(Item.COPPER_PICK, 'Copper pick', 'copperPick', { tool: { tier: 2, speed: 4.5, durability: 260, attack: 5 } }),
  define(Item.BERRIES, 'Wild berries', 'berries', { food: 2, plural: 'wild berries' }),
  define(Item.RAW_HAUNCH, 'Raw haunch', 'rawHaunch', { food: 4, plural: 'raw haunches' }),
  define(Item.RAW_FOWL, 'Raw fowl', 'rawFowl', { food: 3, plural: 'raw fowl' }),
  define(Item.ROAST_HAUNCH, 'Roast haunch', 'roastHaunch', { food: 8, plural: 'roast haunches' }),
  define(Item.ROAST_FOWL, 'Roast fowl', 'roastFowl', { food: 6, plural: 'roast fowl' }),
];

/** Damage a strike deals with an empty hand or any item that is not a pick. */
export const HAND_ATTACK = 2;

/** @type {Map<number, ItemInfo>} */
const registry = new Map([
  ...blocks.filter(block => placeable(block.id)).map(block => /** @type {[number, ItemInfo]} */ ([block.id, Object.freeze({
    id: block.id, name: block.name, plural: block.name, icon: block.textures.side, stack: MAX_STACK, block: true, tool: null, food: 0,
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

/** Food points that eating an item restores, or 0. @param {number} id */
export function foodOf(id) {
  return registry.get(id)?.food ?? 0;
}

/** Damage a strike deals while holding an item. @param {number} id */
export function attackOf(id) {
  return toolOf(id)?.attack ?? HAND_ATTACK;
}

/** "1 raw haunch", "2 raw haunches", "3 cobblestone". @param {number} id @param {number} count */
export function countName(id, count) {
  const item = registry.get(id);
  if (!item) return count + ' unknown items';
  return count + ' ' + (count === 1 ? item.name : item.plural).toLowerCase();
}

/** Display name for a held item, or "Empty". @param {number} id */
export function itemName(id) {
  return id === Block.AIR ? 'Empty' : registry.get(id)?.name ?? 'Unknown item';
}
