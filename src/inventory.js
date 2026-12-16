import { Block, placeable } from './blocks.js';

export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 36;
export const MAX_STACK = 64;

/** @typedef {'survival'|'creative'} GameMode */
/** @typedef {{id:number, count:number}} Stack */
/** @typedef {[number, number] | null} SavedStack */

export const creativeDefaults = Object.freeze([
  Block.GRASS, Block.DIRT, Block.STONE, Block.SAND, Block.COBBLESTONE,
  Block.OAK_LOG, Block.OAK_PLANKS, Block.BRICKS, Block.GLASS,
]);

/** Every material a Creative player can choose from the inventory palette. */
export const creativePalette = Object.freeze(
  Array.from({ length: 64 }, (_, id) => id).filter(placeable),
);

/**
 * A 36-slot inventory. Slots 0–8 are the hotbar and 9–35 the backpack.
 * Creative inventories hold one of each chosen material and are never consumed.
 */
export class Inventory {
  /** @type {(Stack|null)[]} */
  slots = Array(INVENTORY_SIZE).fill(null);
  index = 0;

  /** @param {GameMode} mode */
  constructor(mode = 'survival') {
    this.creative = mode === 'creative';
    if (this.creative) creativeDefaults.forEach((id, slot) => { this.slots[slot] = { id, count: 1 }; });
  }

  /** The selected hotbar material, or air for an empty slot. */
  get selected() {
    return this.slots[this.index]?.id ?? Block.AIR;
  }

  /** @param {number} index */
  select(index) {
    if (Number.isInteger(index) && index >= 0 && index < HOTBAR_SIZE) this.index = index;
  }

  /** @param {number} direction */
  cycle(direction) {
    if (!Number.isFinite(direction) || !direction) return;
    this.select((this.index + Math.sign(direction) + HOTBAR_SIZE) % HOTBAR_SIZE);
  }

  /** @param {number} id */
  count(id) {
    return this.slots.reduce((total, stack) => total + (stack?.id === id ? stack.count : 0), 0);
  }

  /** Add items, filling matching stacks before empty slots. @param {number} id @param {number} count
   * @returns {number} the count that did not fit */
  add(id, count = 1) {
    if (!placeable(id) || !Number.isInteger(count) || count < 1) return Math.max(0, Math.floor(count) || 0);
    if (this.creative) {
      if (!this.slots.some(stack => stack?.id === id)) {
        const empty = this.slots.indexOf(null);
        if (empty >= 0) this.slots[empty] = { id, count: 1 };
      }
      return 0;
    }
    let left = count;
    for (const stack of this.slots) {
      if (!left) break;
      if (stack?.id !== id || stack.count >= MAX_STACK) continue;
      const moved = Math.min(left, MAX_STACK - stack.count);
      stack.count += moved;
      left -= moved;
    }
    for (let slot = 0; slot < INVENTORY_SIZE && left; slot++) {
      if (this.slots[slot]) continue;
      const moved = Math.min(left, MAX_STACK);
      this.slots[slot] = { id, count: moved };
      left -= moved;
    }
    return left;
  }

  /** Use one of the selected material. Creative inventories are unlimited. */
  consumeSelected() {
    const stack = this.slots[this.index];
    if (!stack) return false;
    if (this.creative) return true;
    stack.count--;
    if (!stack.count) this.slots[this.index] = null;
    return true;
  }

  /** Select or fetch a targeted material into the hotbar. @param {number} id */
  pick(id) {
    if (!placeable(id)) return;
    const hotbar = this.slots.findIndex((stack, slot) => slot < HOTBAR_SIZE && stack?.id === id);
    if (hotbar >= 0) {
      this.select(hotbar);
      return;
    }
    if (this.creative) {
      this.slots[this.index] = { id, count: 1 };
      return;
    }
    const stored = this.slots.findIndex(stack => stack?.id === id);
    if (stored >= 0) this.move(stored, this.index);
  }

  /** Move a stack onto another slot, merging matching materials or swapping. @param {number} from @param {number} to */
  move(from, to) {
    if (!this.#valid(from) || !this.#valid(to) || from === to) return false;
    const source = this.slots[from];
    const target = this.slots[to];
    if (!source) return false;
    if (target?.id === source.id && !this.creative) {
      const moved = Math.min(source.count, MAX_STACK - target.count);
      if (!moved) {
        [this.slots[from], this.slots[to]] = [target, source];
        return true;
      }
      target.count += moved;
      source.count -= moved;
      if (!source.count) this.slots[from] = null;
      return true;
    }
    [this.slots[from], this.slots[to]] = [target, source];
    return true;
  }

  /** Put a Creative palette material in a slot. @param {number} slot @param {number} id */
  choose(slot, id) {
    if (!this.creative || !this.#valid(slot) || !placeable(id)) return false;
    this.slots[slot] = { id, count: 1 };
    return true;
  }

  /** @returns {SavedStack[]} */
  serialize() {
    return this.slots.map(stack => stack ? [stack.id, stack.count] : null);
  }

  /** @param {GameMode} mode @param {SavedStack[]} slots @param {number} index */
  static restore(mode, slots, index) {
    const inventory = new Inventory(mode);
    inventory.slots = slots.map(stack => stack ? { id: stack[0], count: stack[1] } : null);
    inventory.select(index);
    return inventory;
  }

  /** @param {number} slot */
  #valid(slot) {
    return Number.isInteger(slot) && slot >= 0 && slot < INVENTORY_SIZE;
  }
}
