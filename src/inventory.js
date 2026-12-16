import { Block, placeable } from './blocks.js';
import { ARMOR_POINT, ARMOR_SLOTS, MAX_STACK, armorOf, durabilityOf, holdable, maxStack, toolOf } from './items.js';

export { MAX_STACK };
export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 36;

/** @typedef {'survival'|'creative'} GameMode */
/** `wear` counts the uses of a tool or the hits armor has taken. Other stacks have no wear. */
/** @typedef {{id:number, count:number, wear?:number}} Stack */
/** @typedef {[number, number] | [number, number, number] | null} SavedStack */

export const creativeDefaults = Object.freeze([
  Block.GRASS, Block.DIRT, Block.STONE, Block.SAND, Block.COBBLESTONE,
  Block.OAK_LOG, Block.OAK_PLANKS, Block.BRICKS, Block.GLASS,
]);

/** Every material a Creative player can choose from the inventory palette. */
export const creativePalette = Object.freeze(
  Array.from({ length: 64 }, (_, id) => id).filter(placeable),
);

/** @param {SavedStack} saved @returns {Stack|null} */
function restoreStack(saved) {
  if (!saved) return null;
  const [id, count, wear] = saved;
  return durabilityOf(id) ? { id, count: 1, wear: wear ?? 0 } : { id, count };
}

/** @param {number} id @param {number} count @returns {Stack} */
function stack(id, count) {
  return durabilityOf(id) ? { id, count: 1, wear: 0 } : { id, count };
}

/**
 * A 36-slot inventory. Slots 0–8 are the hotbar and 9–35 the backpack.
 * Creative inventories hold one of each chosen material and are never consumed.
 */
export class Inventory {
  /** @type {(Stack|null)[]} */
  slots = Array(INVENTORY_SIZE).fill(null);
  /** Worn armor, in `ARMOR_SLOTS` order: head, body and feet. */
  /** @type {(Stack|null)[]} */
  armor = [null, null, null];
  index = 0;

  /** @param {GameMode} mode */
  constructor(mode = 'survival') {
    this.creative = mode === 'creative';
    if (this.creative) creativeDefaults.forEach((id, slot) => { this.slots[slot] = { id, count: 1 }; });
  }

  /** The selected hotbar item, or air for an empty slot. */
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

  /** Add items, filling matching stacks before empty slots. Tools take one slot each.
   * @param {number} id @param {number} count @returns {number} the count that did not fit */
  add(id, count = 1) {
    if (!holdable(id) || !Number.isInteger(count) || count < 1) return Math.max(0, Math.floor(count) || 0);
    if (this.creative) {
      if (placeable(id) && !this.slots.some(stack => stack?.id === id)) {
        const empty = this.slots.indexOf(null);
        if (empty >= 0) this.slots[empty] = { id, count: 1 };
      }
      return 0;
    }
    const limit = maxStack(id);
    let left = count;
    for (const stack of this.slots) {
      if (!left) break;
      if (stack?.id !== id || stack.count >= limit) continue;
      const moved = Math.min(left, limit - stack.count);
      stack.count += moved;
      left -= moved;
    }
    for (let slot = 0; slot < INVENTORY_SIZE && left; slot++) {
      if (this.slots[slot]) continue;
      const moved = Math.min(left, limit);
      this.slots[slot] = stack(id, moved);
      left -= moved;
    }
    return left;
  }

  /** Remove items, taking from the backpack before the hotbar.
   * @param {number} id @param {number} count @returns {number} the count that was missing */
  remove(id, count) {
    let left = Math.max(0, Math.floor(count) || 0);
    for (let slot = INVENTORY_SIZE - 1; slot >= 0 && left; slot--) {
      const stack = this.slots[slot];
      if (stack?.id !== id) continue;
      const taken = Math.min(left, stack.count);
      stack.count -= taken;
      left -= taken;
      if (!stack.count) this.slots[slot] = null;
    }
    return left;
  }

  /** Add a whole stack, keeping a tool's wear. @param {Stack} stack @returns {number} the count that did not fit */
  insert(stack) {
    if (!durabilityOf(stack.id) || this.creative) return this.add(stack.id, stack.count);
    const empty = this.slots.indexOf(null);
    if (empty < 0) return stack.count;
    this.slots[empty] = { id: stack.id, count: 1, wear: stack.wear ?? 0 };
    return 0;
  }

  /** Take one of the selected item, or its whole stack, out of the inventory to drop it. Creative players cannot drop.
   * @param {boolean} whole @returns {Stack|null} */
  dropSelected(whole = false) {
    const stack = this.slots[this.index];
    if (!stack || this.creative) return null;
    const count = whole ? stack.count : 1;
    stack.count -= count;
    if (!stack.count) this.slots[this.index] = null;
    return stack.wear === undefined ? { id: stack.id, count } : { id: stack.id, count, wear: stack.wear };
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

  /** Wear the selected tool by one use. Returns true if the tool broke and was removed. */
  wearSelected() {
    const stack = this.slots[this.index];
    const tool = stack && toolOf(stack.id);
    if (!stack || !tool || this.creative) return false;
    stack.wear = (stack.wear ?? 0) + 1;
    if (stack.wear < tool.durability) return false;
    this.slots[this.index] = null;
    return true;
  }

  /** Total armor points worn. */
  get armorPoints() {
    return this.armor.reduce((total, stack) => total + (stack ? armorOf(stack.id)?.points ?? 0 : 0), 0);
  }

  /** Damage left after worn armor, rounded to whole half hearts and at least one. @param {number} amount */
  protect(amount) {
    if (!(amount > 0)) return 0;
    return Math.max(1, Math.round(amount * Math.max(0, 1 - this.armorPoints * ARMOR_POINT)));
  }

  /** Put on the armor in an inventory slot, swapping it with any piece already worn there.
   * @param {number} index @returns {boolean} */
  equip(index) {
    const stack = this.slots[index];
    const armor = stack && armorOf(stack.id);
    if (!stack || !armor || this.creative) return false;
    const worn = ARMOR_SLOTS.indexOf(armor.slot);
    this.slots[index] = this.armor[worn];
    this.armor[worn] = stack;
    return true;
  }

  /** Take off a worn piece into an inventory slot, swapping with armor of the same kind there.
   * @param {number} worn armor slot index @param {number} index inventory slot @returns {boolean} */
  unequip(worn, index) {
    const piece = this.armor[worn];
    if (!piece || !this.#valid(index)) return false;
    const target = this.slots[index];
    if (target && armorOf(target.id)?.slot !== ARMOR_SLOTS[worn]) return false;
    this.armor[worn] = target;
    this.slots[index] = piece;
    return true;
  }

  /** Wear every worn piece by one hit. Returns the IDs of pieces that broke and were removed. @returns {number[]} */
  wearArmor() {
    /** @type {number[]} */
    const broken = [];
    this.armor.forEach((stack, worn) => {
      if (!stack) return;
      stack.wear = (stack.wear ?? 0) + 1;
      if (stack.wear < durabilityOf(stack.id)) return;
      broken.push(stack.id);
      this.armor[worn] = null;
    });
    return broken;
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

  /** Move a stack onto another slot, merging matching items or swapping. @param {number} from @param {number} to */
  move(from, to) {
    if (!this.#valid(from) || !this.#valid(to) || from === to) return false;
    const source = this.slots[from];
    const target = this.slots[to];
    if (!source) return false;
    if (target?.id === source.id && !this.creative) {
      const moved = Math.min(source.count, maxStack(source.id) - target.count);
      if (moved <= 0) {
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
    return this.slots.map(stack => !stack ? null : stack.wear === undefined ? [stack.id, stack.count] : [stack.id, stack.count, stack.wear]);
  }

  /** @returns {SavedStack[]} */
  serializeArmor() {
    return this.armor.map(stack => stack ? [stack.id, stack.count, stack.wear ?? 0] : null);
  }

  /** Replace every slot from saved stacks. @param {SavedStack[]} slots */
  load(slots) {
    this.slots = slots.map(restoreStack);
  }

  /** @param {GameMode} mode @param {SavedStack[]} slots @param {number} index @param {SavedStack[]} armor */
  static restore(mode, slots, index, armor = [null, null, null]) {
    const inventory = new Inventory(mode);
    inventory.load(slots);
    inventory.armor = armor.map(restoreStack);
    inventory.select(index);
    return inventory;
  }

  /** @param {number} slot */
  #valid(slot) {
    return Number.isInteger(slot) && slot >= 0 && slot < INVENTORY_SIZE;
  }
}
