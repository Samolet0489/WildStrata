import { Block, blocks, supportsPost } from './blocks.js';
import { Item, foodOf, toolOf } from './items.js';
import { EYE } from './player.js';
import { survivalDefaults } from './settings.js';

/** @typedef {import('./world.js').World} World */
/** @typedef {import('./player.js').Player} Player */
/** @typedef {NonNullable<ReturnType<typeof import('./world.js').pickBlock>>} Hit */
/** @typedef {'fall'|'drowning'|'starvation'} DamageCause */

export const CRACK_STAGES = 4;
/** Breaking a pick block without a high enough pick takes this many times longer. */
export const UNSUITED = 5;

/** Seconds to break a block while holding an item, or Infinity.
 * @param {number} material @param {number} held */
export function breakTime(material, held = Block.AIR) {
  const block = blocks[material];
  if (!block) return Infinity;
  if (!block.pick) return block.hardness;
  const tool = toolOf(held);
  if (!tool || tool.tier < block.tier) return block.hardness * UNSUITED;
  return block.hardness / tool.speed;
}

/** Whether a block drops anything when broken with an item. @param {number} material @param {number} held */
export function canHarvest(material, held = Block.AIR) {
  const block = blocks[material];
  return Boolean(block) && (toolOf(held)?.tier ?? 0) >= block.tier;
}

/** The material added to the inventory when a block breaks, or air for none.
 * @param {number} material @param {() => number} random */
export function blockDrop(material, random = Math.random) {
  const block = blocks[material];
  if (!block || block.drop === Block.AIR) return Block.AIR;
  return block.dropChance >= 1 || random() < block.dropChance ? block.drop : Block.AIR;
}

/** Extra items some blocks can yield besides their drop, with the chance of each. */
/** @type {Readonly<Record<number, Readonly<{id:number, chance:number}>>>} */
const bonusDrops = Object.freeze({
  [Block.LEAVES]: Object.freeze({ id: Item.BERRIES, chance: 0.12 }),
});

/** A bonus item found when a block breaks, or air. @param {number} material @param {() => number} random */
export function bonusDrop(material, random = Math.random) {
  const bonus = bonusDrops[material];
  return bonus && random() < bonus.chance ? bonus.id : Block.AIR;
}

/** Tracks how long the player has held the break control on one block. */
export class Mining {
  /** @type {string|null} */
  target = null;
  progress = 0;
  hardness = Infinity;

  /** Fraction of the current block broken, from 0 to 1. */
  get fraction() {
    return this.target && Number.isFinite(this.hardness) ? Math.min(1, this.progress / this.hardness) : 0;
  }

  /** Crack overlay stage, or −1 when nothing is being mined. */
  get stage() {
    return this.target && this.progress > 0 ? Math.min(CRACK_STAGES - 1, Math.floor(this.fraction * CRACK_STAGES)) : -1;
  }

  reset() {
    this.target = null;
    this.progress = 0;
    this.hardness = Infinity;
  }

  /** Advance mining while holding an item. Returns the hit once the block has broken.
   * @param {Hit|null} hit @param {number} dt @param {number} held */
  update(hit, dt, held = Block.AIR) {
    if (!hit || !(dt >= 0)) {
      this.reset();
      return null;
    }
    const key = hit.cell.join(',') + ':' + hit.material + ':' + held;
    if (key !== this.target) {
      this.target = key;
      this.progress = 0;
      this.hardness = breakTime(hit.material, held);
    }
    this.progress += dt;
    if (this.progress < this.hardness) return null;
    this.reset();
    return hit;
  }
}

/** Health, air, food, fall tracking and natural recovery for a Survival player. */
export class Vitals {
  /** @type {number} */
  health = survivalDefaults.maxHealth;
  /** @type {number} */
  air = survivalDefaults.maxAir;
  /** @type {number} */
  food = survivalDefaults.maxFood;
  /** Exhaustion gathered toward the next food point, below `exhaustionPerFood`. */
  /** @type {number} */
  exhaustion = 0;
  /** Highest feet height since the player last stood or swam. */
  /** @type {number|null} */
  peak = null;
  drowning = 0;
  regeneration = 0;
  starving = 0;

  get dead() {
    return this.health <= 0;
  }

  /** Whether there is enough food to sprint. */
  get canSprint() {
    return this.food > survivalDefaults.sprintFood;
  }

  reset() {
    this.health = survivalDefaults.maxHealth;
    this.air = survivalDefaults.maxAir;
    this.food = survivalDefaults.maxFood;
    this.exhaustion = 0;
    this.peak = null;
    this.drowning = 0;
    this.regeneration = 0;
    this.starving = 0;
  }

  /** Add exhaustion from an activity. Every `exhaustionPerFood` uses up one food point. @param {number} amount */
  exert(amount) {
    const { exhaustionPerFood } = survivalDefaults;
    if (!(amount > 0) || this.dead) return;
    this.exhaustion += amount;
    while (this.exhaustion >= exhaustionPerFood) {
      if (this.food === 0) {
        this.exhaustion = exhaustionPerFood - 0.001;
        return;
      }
      this.exhaustion -= exhaustionPerFood;
      this.food--;
    }
  }

  /** Restore food points, up to the maximum. Returns false when the player is already full. @param {number} points */
  feed(points) {
    if (!(points > 0) || this.dead || this.food >= survivalDefaults.maxFood) return false;
    this.food = Math.min(survivalDefaults.maxFood, this.food + Math.floor(points));
    return true;
  }

  /** @param {number} amount */
  damage(amount) {
    if (!(amount > 0) || this.dead) return 0;
    const dealt = Math.min(this.health, Math.floor(amount));
    this.health -= dealt;
    this.regeneration = 0;
    return dealt;
  }

  /** Update after one physics step. Returns any damage taken during the step.
   * @param {Player} player @param {World} world @param {number} dt
   * @returns {{amount:number, cause:DamageCause}|null} */
  step(player, world, dt) {
    const {
      maxHealth, maxAir, safeFall, drownInterval, drownDamage, regenInterval, airRefill,
      regenFood, healExhaustion, restExhaustion, starveInterval, starveFloor,
    } = survivalDefaults;
    if (this.dead) return null;
    const [x, y, z] = player.feet;
    const cellX = Math.floor(x);
    const cellZ = Math.floor(z);
    const wading = world.get(cellX, Math.floor(y + 0.15), cellZ) === Block.WATER;
    const submerged = world.get(cellX, Math.floor(y + EYE), cellZ) === Block.WATER;
    /** @type {{amount:number, cause:DamageCause}|null} */
    let result = null;

    if (wading || this.peak === null) this.peak = y;
    else if (player.grounded) {
      const fall = this.peak - y;
      this.peak = y;
      const amount = this.damage(Math.floor(fall - safeFall));
      if (amount) result = { amount, cause: 'fall' };
    } else this.peak = Math.max(this.peak, y);

    if (submerged) {
      this.air = Math.max(0, this.air - dt);
      if (this.air === 0) {
        this.drowning += dt;
        if (this.drowning >= drownInterval) {
          this.drowning -= drownInterval;
          const amount = this.damage(drownDamage);
          if (amount) result = { amount: (result?.amount ?? 0) + amount, cause: 'drowning' };
        }
      }
    } else {
      this.air = Math.min(maxAir, this.air + dt * airRefill);
      this.drowning = 0;
    }

    if (this.dead) return result;
    this.exert(restExhaustion * dt);

    if (this.health < maxHealth && this.air > 0 && this.food >= regenFood) {
      this.regeneration += dt;
      if (this.regeneration >= regenInterval) {
        this.regeneration -= regenInterval;
        this.health++;
        this.exert(healExhaustion);
      }
    } else this.regeneration = 0;

    // An empty food meter wears health down, but never knocks the player out.
    if (this.food === 0 && this.health > starveFloor) {
      this.starving += dt;
      if (this.starving >= starveInterval) {
        this.starving -= starveInterval;
        const amount = this.damage(Math.min(1, this.health - starveFloor));
        if (amount && !result) result = { amount, cause: 'starvation' };
      }
    } else this.starving = 0;
    return result;
  }

  /** @returns {{health:number, air:number, food:number, exhaustion:number}} */
  serialize() {
    return {
      health: this.health, air: Math.round(this.air * 1000) / 1000,
      food: this.food, exhaustion: Math.round(this.exhaustion * 1000) / 1000,
    };
  }

  /** @param {{health:number, air:number, food?:number, exhaustion?:number}} state */
  restore({ health, air, food = survivalDefaults.maxFood, exhaustion = 0 }) {
    this.reset();
    this.health = health;
    this.air = air;
    this.food = food;
    this.exhaustion = exhaustion;
  }
}

/** Eat the selected item. Nothing is used up unless it is food and the player is hungry.
 * @param {import('./inventory.js').Inventory} inventory @param {Vitals} vitals
 * @returns {'ate'|'full'|'inedible'} */
export function eat(inventory, vitals) {
  const points = foodOf(inventory.selected);
  if (!points) return 'inedible';
  if (vitals.food >= survivalDefaults.maxFood) return 'full';
  if (!inventory.consumeSelected()) return 'inedible';
  vitals.feed(points);
  return 'ate';
}

/** Remove a post such as a torch left standing on nothing after the block under it changed. Returns the post's ID,
 * or air when nothing fell. @param {World} world @param {import('./world.js').Vec3} cell the changed block */
export function fallenPost(world, [x, y, z]) {
  const above = world.get(x, y + 1, z);
  if (!blocks[above]?.post || supportsPost(world.get(x, y, z)) || !world.set(x, y + 1, z, Block.AIR)) return Block.AIR;
  return above;
}

/** Break a targeted block with the selected item, collect its drop and any bonus item, and wear the pick.
 * `unsuited` means the block needed a better pick and dropped nothing.
 * @param {World} world @param {Hit|null} hit @param {import('./inventory.js').Inventory} inventory @param {() => number} random
 * `lost` counts the drop that did not fit, and `bonusLost` whether the bonus item did not fit.
 * @returns {{drop:number, bonus:number, lost:number, bonusLost:boolean, unsuited:boolean, broke:boolean}|null} */
export function harvest(world, hit, inventory, random = Math.random) {
  if (!hit || hit.cell[1] <= 0 || world.get(...hit.cell) !== hit.material || !world.set(...hit.cell, Block.AIR)) return null;
  const held = inventory.selected;
  const unsuited = !canHarvest(hit.material, held);
  const drop = unsuited ? Block.AIR : blockDrop(hit.material, random);
  const bonus = unsuited ? Block.AIR : bonusDrop(hit.material, random);
  const lost = drop === Block.AIR ? 0 : inventory.add(drop);
  const bonusLost = bonus !== Block.AIR && inventory.add(bonus) > 0;
  // Picks wear only on the blocks they are made for.
  const broke = Boolean(blocks[hit.material]?.pick && toolOf(held)) && inventory.wearSelected();
  return { drop, bonus, lost, bonusLost, unsuited, broke };
}
