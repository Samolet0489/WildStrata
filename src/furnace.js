import { Block } from './blocks.js';
import { Item, durabilityOf, holdable, maxStack } from './items.js';
import { cellIndex } from './terrain.js';
import { chunkCoord, chunkKey, localCoord } from './world.js';

/** @typedef {import('./inventory.js').Stack} Stack */
/** @typedef {import('./inventory.js').SavedStack} SavedStack */
/** @typedef {import('./inventory.js').Inventory} Inventory */
/** @typedef {import('./world.js').World} World */
/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {'input'|'fuel'|'output'} FurnaceSlot */
/** A saved furnace: position, input, fuel and output stacks, seconds of fuel left, seconds in the burning
 * item, and seconds of cooking. */
/** @typedef {[number, number, number, SavedStack, SavedStack, SavedStack, number, number, number]} SavedFurnace */

/** Seconds a furnace takes to cook or smelt one item. */
export const SMELT_TIME = 8;
/** Furnaces stored in a save, at most. */
export const MAX_FURNACES = 10_000;

/** What each input becomes. */
/** @type {ReadonlyMap<number, number>} */
export const smelting = Object.freeze(new Map([
  [Item.RAW_HAUNCH, Item.ROAST_HAUNCH],
  [Item.RAW_FOWL, Item.ROAST_FOWL],
  [Block.SAND, Block.GLASS],
  [Block.COBBLESTONE, Block.STONE],
  [Block.DIRT, Block.BRICKS],
  [Block.OAK_LOG, Item.CHARCOAL],
]));

/** Seconds each fuel burns. One log, for example, smelts three items. */
/** @type {ReadonlyMap<number, number>} */
export const fuels = Object.freeze(new Map([
  [Block.OAK_LOG, SMELT_TIME * 3],
  [Block.WORKBENCH, SMELT_TIME * 3],
  [Block.OAK_PLANKS, SMELT_TIME],
  [Item.HANDLE, SMELT_TIME / 4],
  [Item.CHARCOAL, SMELT_TIME * 2],
  [Item.COAL, SMELT_TIME * 2],
]));

/** @type {ReadonlySet<number>} */
const products = new Set(smelting.values());
const LONGEST_BURN = Math.max(...fuels.values());

/** Whether a stack belongs in a furnace slot. Output takes only furnace products, and only from the furnace.
 * @param {FurnaceSlot} slot @param {number} id */
export function accepts(slot, id) {
  if (slot === 'input') return smelting.has(id);
  if (slot === 'fuel') return fuels.has(id);
  return false;
}

/** @param {SavedStack} saved @returns {Stack|null} */
function stackOf(saved) {
  return saved ? { id: saved[0], count: saved[1] } : null;
}

/** @param {Stack|null} stack @returns {SavedStack} */
function savedOf(stack) {
  return stack ? [stack.id, stack.count] : null;
}

/** A furnace's slots, fuel and cooking progress. It cooks while it has fuel, something to cook, and room for the result. */
export class Furnace {
  /** @type {Stack|null} */
  input = null;
  /** @type {Stack|null} */
  fuel = null;
  /** @type {Stack|null} */
  output = null;
  /** Seconds left on the burning fuel item. */
  burn = 0;
  /** Seconds the burning fuel item lasts in total. */
  burnTotal = 0;
  /** Seconds spent cooking the current input item. */
  progress = 0;

  /** Whether the furnace holds nothing and is not burning. */
  get empty() {
    return !this.input && !this.fuel && !this.output && this.burn <= 0;
  }

  get burning() {
    return this.burn > 0;
  }

  /** Whether the input can cook into the output slot. */
  get ready() {
    const result = this.input ? smelting.get(this.input.id) : undefined;
    if (result === undefined) return false;
    return !this.output || (this.output.id === result && this.output.count < maxStack(result));
  }

  /** Advance by any number of seconds. @param {number} dt */
  step(dt) {
    if (!(dt > 0)) return;
    for (let left = dt; left > 1e-9; left -= 0.25) this.#tick(Math.min(left, 0.25));
  }

  /** @param {number} dt */
  #tick(dt) {
    if (!this.burning && this.ready && this.fuel) {
      this.burn = this.burnTotal = fuels.get(this.fuel.id) ?? 0;
      if (!--this.fuel.count) this.fuel = null;
    }
    const burning = this.burning;
    // The burn time this tick, which is all the cooking it can do.
    const heat = Math.min(dt, this.burn);
    this.burn = Math.max(0, this.burn - dt);
    if (!this.ready) {
      this.progress = 0;
      return;
    }
    if (!burning) {
      this.progress = Math.max(0, this.progress - dt);
      return;
    }
    this.progress += heat;
    if (this.progress < SMELT_TIME - 1e-9) return;
    // Carry heat past a finished item into the next, so each fuel item cooks its full share.
    this.progress = Math.max(0, this.progress - SMELT_TIME);
    const input = /** @type {Stack} */ (this.input);
    const result = /** @type {number} */ (smelting.get(input.id));
    if (!--input.count) this.input = null;
    if (this.output) this.output.count++;
    else this.output = { id: result, count: 1 };
  }

  /** Put a stack in a slot. Matching stacks merge and a different one swaps out.
   * @param {FurnaceSlot} slot @param {Stack} stack @returns {Stack|null} what is left over or swapped out */
  put(slot, stack) {
    if (!accepts(slot, stack.id)) return stack;
    const current = this[slot];
    if (current?.id === stack.id) {
      const moved = Math.min(stack.count, maxStack(stack.id) - current.count);
      current.count += moved;
      return stack.count - moved > 0 ? { id: stack.id, count: stack.count - moved } : null;
    }
    this[slot] = { id: stack.id, count: stack.count };
    if (slot === 'input') this.progress = 0;
    return current;
  }

  /** Empty a slot. @param {FurnaceSlot} slot */
  take(slot) {
    const stack = this[slot];
    this[slot] = null;
    if (slot === 'input') this.progress = 0;
    return stack;
  }

  /** @param {Vec3} cell @returns {SavedFurnace} */
  serialize([x, y, z]) {
    const round = (/** @type {number} */ value) => Math.round(value * 1000) / 1000;
    return [x, y, z, savedOf(this.input), savedOf(this.fuel), savedOf(this.output),
      round(this.burn), round(this.burnTotal), round(this.progress)];
  }

  /** @param {SavedFurnace} saved */
  static restore([, , , input, fuel, output, burn, burnTotal, progress]) {
    const furnace = new Furnace();
    furnace.input = stackOf(input);
    furnace.fuel = stackOf(fuel);
    furnace.output = stackOf(output);
    furnace.burn = burn;
    furnace.burnTotal = burnTotal;
    furnace.progress = progress;
    return furnace;
  }
}

/** Whether a saved furnace record is well formed. The position is checked against the world edits separately.
 * @param {unknown} value */
export function validFurnaceRecord(value) {
  if (!Array.isArray(value) || value.length !== 9) return false;
  const [, , , input, fuel, output, burn, burnTotal, progress] = value;
  /** @param {unknown} saved @param {(id:number) => boolean} allowed */
  const stack = (saved, allowed) => saved === null || (Array.isArray(saved) && saved.length === 2 &&
    Number.isInteger(saved[0]) && holdable(saved[0]) && !durabilityOf(saved[0]) && allowed(saved[0]) &&
    Number.isInteger(saved[1]) && saved[1] >= 1 && saved[1] <= maxStack(saved[0]));
  const number = (/** @type {unknown} */ n, /** @type {number} */ max) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max;
  return stack(input, id => accepts('input', id)) && stack(fuel, id => accepts('fuel', id)) &&
    stack(output, id => products.has(id)) && number(burnTotal, LONGEST_BURN) &&
    number(burn, /** @type {number} */ (burnTotal)) && number(progress, SMELT_TIME) && progress !== SMELT_TIME;
}

/** The furnaces in a world, by block position. Each keeps working while the world is open, loaded or not. */
export class Furnaces {
  /** @type {Map<string, {cell:Vec3, furnace:Furnace}>} */
  entries = new Map();

  /** @param {Vec3} cell */
  static key([x, y, z]) {
    return x + ',' + y + ',' + z;
  }

  /** The furnace at a block, created empty on first use. @param {Vec3} cell */
  at(cell) {
    const key = Furnaces.key(cell);
    let entry = this.entries.get(key);
    if (!entry) this.entries.set(key, entry = { cell: [cell[0], cell[1], cell[2]], furnace: new Furnace() });
    return entry.furnace;
  }

  /** @param {Vec3} cell */
  get(cell) {
    return this.entries.get(Furnaces.key(cell))?.furnace;
  }

  /** Remove the furnace at a broken block and return its stacks. @param {Vec3} cell @returns {Stack[]} */
  release(cell) {
    const key = Furnaces.key(cell);
    const furnace = this.entries.get(key)?.furnace;
    this.entries.delete(key);
    return furnace ? /** @type {Stack[]} */ ([furnace.input, furnace.fuel, furnace.output].filter(Boolean)) : [];
  }

  /** Advance every furnace. Returns true if any is burning. @param {number} dt */
  step(dt) {
    let active = false;
    for (const { furnace } of this.entries.values()) {
      furnace.step(dt);
      active ||= furnace.burning;
    }
    return active;
  }

  /** Saved records for furnaces that hold something and still stand in the world edits. @param {World} world
   * @returns {SavedFurnace[]} */
  serialize(world) {
    const records = [];
    for (const { cell, furnace } of this.entries.values()) {
      if (!furnace.empty && editedTo(world.modifications, cell) === Block.FURNACE) records.push(furnace.serialize(cell));
    }
    return records;
  }

  /** @param {SavedFurnace[]} records */
  load(records) {
    this.entries.clear();
    for (const record of records) {
      const cell = /** @type {Vec3} */ (record.slice(0, 3));
      this.entries.set(Furnaces.key(cell), { cell, furnace: Furnace.restore(record) });
    }
  }

  clear() {
    this.entries.clear();
  }
}

/** The material a sparse edit puts at a block, or undefined when the block is unedited.
 * @param {Map<string, Map<number, {original:number, material:number}>>} modifications @param {Vec3} cell */
export function editedTo(modifications, [x, y, z]) {
  return modifications.get(chunkKey(chunkCoord(x), chunkCoord(z)))?.get(cellIndex(localCoord(x), y, localCoord(z)))?.material;
}

/** Move a stack from an inventory slot into a furnace slot. A different stack already there swaps back.
 * @param {Inventory} inventory @param {number} index @param {Furnace} furnace @param {FurnaceSlot} slot */
export function moveToFurnace(inventory, index, furnace, slot) {
  const stack = inventory.slots[index];
  if (!stack || !accepts(slot, stack.id)) return false;
  inventory.slots[index] = furnace.put(slot, stack);
  return true;
}

/** Move a furnace slot onto an inventory slot: into an empty slot, onto a matching stack, or swapping with a stack
 * the furnace slot accepts. @param {Furnace} furnace @param {FurnaceSlot} slot @param {Inventory} inventory @param {number} index */
export function moveToInventory(furnace, slot, inventory, index) {
  const stack = furnace[slot];
  const target = inventory.slots[index];
  if (!stack || inventory.creative) return false;
  if (!target) {
    inventory.slots[index] = furnace.take(slot);
    return true;
  }
  if (target.id === stack.id && !durabilityOf(target.id)) {
    const moved = Math.min(stack.count, maxStack(target.id) - target.count);
    if (moved <= 0) return false;
    target.count += moved;
    stack.count -= moved;
    if (!stack.count) furnace.take(slot);
    return true;
  }
  if (!accepts(slot, target.id)) return false;
  furnace.take(slot);
  furnace.put(slot, target);
  inventory.slots[index] = stack;
  return true;
}

/** Collect a furnace slot into the inventory wherever it fits. Returns the count that did not fit.
 * @param {Furnace} furnace @param {FurnaceSlot} slot @param {Inventory} inventory */
export function collect(furnace, slot, inventory) {
  const stack = furnace[slot];
  if (!stack || inventory.creative) return 0;
  const left = inventory.add(stack.id, stack.count);
  if (left) stack.count = left;
  else furnace.take(slot);
  return left;
}
