import { Block } from './blocks.js';
import { durabilityOf, holdable, maxStack } from './items.js';
import { collides, moveAxis } from './player.js';

/** @typedef {import('./world.js').World} World */
/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {import('./inventory.js').Stack} Stack */
/** @typedef {import('./inventory.js').Inventory} Inventory */
/** @typedef {import('./inventory.js').SavedStack} SavedStack */
/** A saved dropped item: position, stack, and seconds it has lain on loaded terrain. */
/** @typedef {[number, number, number, NonNullable<SavedStack>, number]} SavedDrop */

/** A dropped item's collision box. */
export const DROP_BODY = Object.freeze({ radius: 0.125, height: 0.25 });
/** Seconds on loaded terrain before a dropped item disappears. */
export const DESPAWN_TIME = 300;
/** Seconds before an item the player threw can be picked up again. */
export const THROW_DELAY = 1.5;
/** Seconds before an item that spilled from a full inventory can be picked up. */
export const SPILL_DELAY = 0.5;
/** Dropped items kept at once. The oldest disappears first. */
export const MAX_DROPS = 512;
/** Dropped item physics runs in fixed steps of this many seconds. */
export const DROP_STEP = 1 / 60;
const GRAVITY = 20;
/** Items merge into a matching stack this close. */
const MERGE_DISTANCE = 0.6;

export class ItemDrop {
  /** @type {[number, number, number]} */
  velocity = [0, 0, 0];
  grounded = false;

  /** @param {Stack} stack @param {Vec3} feet @param {number} delay @param {number} age */
  constructor(stack, feet, delay = SPILL_DELAY, age = 0) {
    this.stack = stack.wear === undefined ? { id: stack.id, count: stack.count } : { id: stack.id, count: stack.count, wear: stack.wear };
    this.feet = feet;
    this.delay = delay;
    this.age = age;
  }

  /** @param {World} world @param {number} dt */
  step(world, dt) {
    const [x, y, z] = this.feet;
    const water = world.get(Math.floor(x), Math.floor(y + 0.1), Math.floor(z)) === Block.WATER;
    const [vx, , vz] = this.velocity;
    if (water) {
      // Rise to the surface and drift slowly.
      this.velocity[1] = Math.min(1.2, this.velocity[1] + 14 * dt);
    } else this.velocity[1] = Math.max(-20, this.velocity[1] - GRAVITY * dt);
    const drag = Math.max(0, 1 - (this.grounded || water ? 8 : 0.8) * dt);
    this.velocity[0] = vx * drag;
    this.velocity[2] = vz * drag;
    if (!moveAxis(world, this.feet, 0, this.velocity[0] * dt, DROP_BODY)) this.velocity[0] = 0;
    if (!moveAxis(world, this.feet, 2, this.velocity[2] * dt, DROP_BODY)) this.velocity[2] = 0;
    const moved = moveAxis(world, this.feet, 1, this.velocity[1] * dt, DROP_BODY);
    this.grounded = !moved && this.velocity[1] < 0;
    if (!moved) this.velocity[1] = 0;
  }
}

/** Dropped items in a world. They move and age only on loaded terrain, and stay still while their chunk is unloaded. */
export class Drops {
  /** @type {ItemDrop[]} */
  items = [];
  #accumulator = 0;

  /** Place a stack in the world. Returns null for an empty or unknown stack.
   * @param {Stack} stack @param {Vec3} at @param {Vec3} velocity @param {number} delay */
  spawn(stack, at, velocity = [0, 0, 0], delay = SPILL_DELAY) {
    if (!holdable(stack.id) || !Number.isInteger(stack.count) || stack.count < 1) return null;
    const drop = new ItemDrop(stack, [at[0], at[1], at[2]], delay);
    drop.velocity = [velocity[0], velocity[1], velocity[2]];
    this.items.push(drop);
    if (this.items.length > MAX_DROPS) this.items.shift();
    return drop;
  }

  /** Throw a stack ahead of an eye position. If the throw would start inside a block, it starts at the eye.
   * @param {World} world @param {Stack} stack @param {Vec3} eye @param {Vec3} direction */
  toss(world, stack, eye, direction) {
    const length = Math.hypot(...direction) || 1;
    const [dx, dy, dz] = direction.map(value => value / length);
    /** @type {Vec3} */
    let at = [eye[0] + dx * 0.4, eye[1] - 0.35 + dy * 0.4, eye[2] + dz * 0.4];
    if (collides(world, at, DROP_BODY)) at = [eye[0], eye[1] - 0.3, eye[2]];
    return this.spawn(stack, at, [dx * 4.5, dy * 4.5 + 1.8, dz * 4.5], THROW_DELAY);
  }

  /** Spill a stack at a block or point with a small random hop.
   * @param {Stack} stack @param {Vec3} at @param {() => number} random */
  spill(stack, at, random = Math.random) {
    const angle = random() * Math.PI * 2;
    return this.spawn(stack, at, [Math.sin(angle) * 1.2, 3, Math.cos(angle) * 1.2], SPILL_DELAY);
  }

  /** Move, age and merge items on loaded terrain. @param {World} world @param {number} dt */
  update(world, dt) {
    if (!(dt > 0)) return;
    this.#accumulator = Math.min(this.#accumulator + dt, 0.25);
    while (this.#accumulator >= DROP_STEP) {
      this.#accumulator -= DROP_STEP;
      for (const drop of this.items) {
        if (!world.isLoaded(drop.feet[0], drop.feet[2])) continue;
        drop.age += DROP_STEP;
        drop.delay = Math.max(0, drop.delay - DROP_STEP);
        drop.step(world, DROP_STEP);
      }
    }
    this.items = this.items.filter(drop => drop.age < DESPAWN_TIME);
    this.#merge();
  }

  /** Combine resting matching stacks that lie close together. Tools never merge. */
  #merge() {
    for (let a = 0; a < this.items.length; a++) {
      const first = this.items[a];
      if (durabilityOf(first.stack.id) || !first.grounded) continue;
      for (let b = a + 1; b < this.items.length; b++) {
        const second = this.items[b];
        if (second.stack.id !== first.stack.id || !second.grounded ||
            Math.hypot(second.feet[0] - first.feet[0], second.feet[1] - first.feet[1], second.feet[2] - first.feet[2]) > MERGE_DISTANCE) continue;
        const moved = Math.min(second.stack.count, maxStack(first.stack.id) - first.stack.count);
        if (moved <= 0) continue;
        first.stack.count += moved;
        second.stack.count -= moved;
        first.age = Math.min(first.age, second.age);
        first.delay = Math.max(first.delay, second.delay);
      }
    }
    this.items = this.items.filter(drop => drop.stack.count > 0);
  }

  /** Pick up every ready item near the player's feet. Returns what was collected.
   * @param {Vec3} feet @param {Inventory} inventory @returns {Stack[]} */
  collect(feet, inventory) {
    /** @type {Stack[]} */
    const collected = [];
    for (const drop of this.items) {
      const [x, y, z] = drop.feet;
      if (drop.delay > 0 || Math.hypot(x - feet[0], z - feet[2]) > 1.2 || y < feet[1] - 0.7 || y > feet[1] + 2) continue;
      const before = drop.stack.count;
      const left = inventory.insert(drop.stack);
      if (left === before) continue;
      drop.stack.count = left;
      collected.push({ id: drop.stack.id, count: before - left });
    }
    this.items = this.items.filter(drop => drop.stack.count > 0);
    return collected;
  }

  /** @returns {SavedDrop[]} */
  serialize() {
    const round = (/** @type {number} */ value) => Math.round(value * 1000) / 1000;
    return this.items.map(({ feet, stack, age }) => [
      round(feet[0]), round(feet[1]), round(feet[2]),
      stack.wear === undefined ? [stack.id, stack.count] : [stack.id, stack.count, stack.wear], round(age),
    ]);
  }

  /** @param {SavedDrop[]} records */
  load(records) {
    this.items = records.map(([x, y, z, [id, count, wear], age]) =>
      new ItemDrop(wear === undefined ? { id, count } : { id, count, wear }, [x, y, z], 0, age));
  }

  clear() {
    this.items = [];
    this.#accumulator = 0;
  }
}
