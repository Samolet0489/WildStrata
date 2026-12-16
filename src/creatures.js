import { Block, blocks } from './blocks.js';
import { Item } from './items.js';
import { collides, moveAxis } from './player.js';
import { HEIGHT, faunaDefaults } from './settings.js';

/** @typedef {import('./world.js').World} World */
/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {'mossback'|'pebblefowl'} Kind */
/** @typedef {Readonly<{kind:Kind, name:string, radius:number, height:number, health:number, speed:number,
 * fleeSpeed:number, drop:Readonly<{id:number, min:number, max:number}>, biomes:readonly string[],
 * ground:readonly number[], group:readonly [number, number]}>} Species */

/** Original passive creatures. Sizes are in blocks, speeds in blocks per second, and health in half hearts. */
export const species = /** @type {Readonly<Record<Kind, Species>>} */ (Object.freeze({
  /** A stocky, shaggy grazer with a mossy back, found on grassland and in forests. */
  mossback: Object.freeze({
    kind: 'mossback', name: 'Mossback', radius: 0.4, height: 1.05, health: 8, speed: 1.3, fleeSpeed: 3.6,
    drop: Object.freeze({ id: Item.RAW_HAUNCH, min: 1, max: 2 }),
    biomes: Object.freeze(['Plains', 'Forest']), ground: Object.freeze([Block.GRASS]), group: Object.freeze([2, 4]),
  }),
  /** A round, speckled ground bird that blends in with stones, found on plains, mountains and sand. */
  pebblefowl: Object.freeze({
    kind: 'pebblefowl', name: 'Pebblefowl', radius: 0.22, height: 0.62, health: 4, speed: 1.6, fleeSpeed: 4.4,
    drop: Object.freeze({ id: Item.RAW_FOWL, min: 1, max: 1 }),
    biomes: Object.freeze(['Plains', 'Mountains', 'Desert']),
    ground: Object.freeze([Block.GRASS, Block.SAND, Block.STONE]), group: Object.freeze([1, 3]),
  }),
}));

const kinds = /** @type {Kind[]} */ (Object.keys(species));
/** Creature physics runs in fixed steps of this many seconds. */
export const CREATURE_STEP = 1 / 60;
const GRAVITY = 20;
const STEP_JUMP = 7;
const TURN_RATE = 5;
const HURT_TIME = 0.35;
const FLEE_TIME = 4;
/** Creatures turn back rather than step off a drop deeper than this. */
const SAFE_DROP = 3;

/** @param {number} angle */
function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class Creature {
  /** @type {Vec3} */
  feet;
  yaw = 0;
  /** The direction the creature is turning toward. */
  heading = 0;
  velocityY = 0;
  grounded = false;
  walking = false;
  /** Seconds left in the current walk or rest. */
  timer = 0;
  /** Seconds left fleeing, and the point it flees from. */
  flee = 0;
  /** @type {[number, number]} */
  threat = [0, 0];
  /** Seconds left in the hurt flash. */
  hurt = 0;
  /** @type {[number, number]} */
  knock = [0, 0];
  /** Distance walked, which drives the leg swing. */
  stride = 0;

  /** @param {number} id @param {Species} kind @param {Vec3} feet @param {number} yaw */
  constructor(id, kind, feet, yaw) {
    this.id = id;
    this.species = kind;
    this.feet = feet;
    this.yaw = this.heading = yaw;
    this.health = kind.health;
  }

  get body() {
    return this.species;
  }

  /** @param {World} world @param {() => number} random @param {number} dt */
  step(world, random, dt) {
    const { speed, fleeSpeed } = this.species;
    this.hurt = Math.max(0, this.hurt - dt);
    this.timer -= dt;
    if (this.flee > 0) {
      this.flee -= dt;
      this.walking = true;
      this.heading = Math.atan2(this.feet[0] - this.threat[0], -(this.feet[2] - this.threat[1]));
    } else if (this.timer <= 0) {
      this.walking = !this.walking;
      this.timer = this.walking ? 1.5 + random() * 3 : 2 + random() * 5;
      if (this.walking) this.heading = random() * Math.PI * 2 - Math.PI;
    }
    const turn = wrap(this.heading - this.yaw);
    this.yaw = wrap(this.yaw + Math.sign(turn) * Math.min(Math.abs(turn), TURN_RATE * dt));

    const [x, y, z] = this.feet;
    const water = world.get(Math.floor(x), Math.floor(y + 0.15), Math.floor(z)) === Block.WATER;
    const pace = this.walking ? (this.flee > 0 ? fleeSpeed : speed) * (water ? 0.6 : 1) : 0;
    const dx = Math.sin(this.yaw) * pace * dt + this.knock[0] * dt;
    const dz = -Math.cos(this.yaw) * pace * dt + this.knock[1] * dt;
    const fade = Math.max(0, 1 - 6 * dt);
    this.knock[0] *= fade;
    this.knock[1] *= fade;
    if (this.walking && this.flee <= 0 && this.grounded && !water && this.#dropAhead(world)) {
      // Turn around at a ledge, then keep walking away from it.
      this.heading = wrap(this.yaw + Math.PI);
      this.yaw = this.heading;
      return;
    }
    const blockedX = !moveAxis(world, this.feet, 0, dx, this.body);
    const blockedZ = !moveAxis(world, this.feet, 2, dz, this.body);
    this.stride += Math.hypot(this.feet[0] - x, this.feet[2] - z);
    if ((blockedX || blockedZ) && this.walking) {
      if (this.grounded || water) this.velocityY = STEP_JUMP;
      else if (this.flee <= 0) this.heading = random() * Math.PI * 2 - Math.PI;
    }
    if (water) {
      // Float with the head above the surface.
      const submerged = world.get(Math.floor(x), Math.floor(y + this.species.height * 0.6), Math.floor(z)) === Block.WATER;
      this.velocityY = submerged ? Math.min(2.4, this.velocityY + 18 * dt) : Math.max(-1.5, this.velocityY - 10 * dt);
    } else this.velocityY = Math.max(-21, this.velocityY - GRAVITY * dt);
    const moved = moveAxis(world, this.feet, 1, this.velocityY * dt, this.body);
    this.grounded = !moved && this.velocityY < 0;
    if (!moved) this.velocityY = 0;
  }

  /** Whether the ground ahead falls away more than a safe drop. @param {World} world */
  #dropAhead(world) {
    const reach = this.species.radius + 0.35;
    const x = Math.floor(this.feet[0] + Math.sin(this.yaw) * reach);
    const z = Math.floor(this.feet[2] - Math.cos(this.yaw) * reach);
    if (!world.isLoaded(x, z)) return true;
    const y = Math.floor(this.feet[1] + 0.01);
    for (let depth = 1; depth <= SAFE_DROP + 1; depth++) {
      const material = world.get(x, y - depth, z);
      if (blocks[material].solid || material === Block.WATER) return false;
    }
    return true;
  }
}

/** The highest solid block in a loaded column, or −1. @param {World} world @param {number} x @param {number} z */
function surface(world, x, z) {
  for (let y = HEIGHT - 2; y > 0; y--) {
    const material = world.get(x, y, z);
    if (material !== Block.AIR) return blocks[material].solid ? y : -1;
  }
  return -1;
}

/**
 * The passive creatures around the player. Creatures spawn on loaded terrain, are kept within a cap, and are
 * released when their chunk unloads or they wander too far away. They are not saved.
 */
export class Fauna {
  /** @type {Creature[]} */
  creatures = [];
  #nextId = 1;
  #spawnTimer = 0;
  #accumulator = 0;

  /** @param {Partial<typeof faunaDefaults>} settings @param {() => number} random */
  constructor(settings = {}, random = Math.random) {
    this.settings = Object.freeze({ ...faunaDefaults, ...settings });
    this.random = random;
  }

  /** Spawn, move and release creatures around a point. @param {World} world @param {Vec3} center @param {number} dt */
  update(world, center, dt) {
    if (!(dt > 0)) return;
    const { despawnDistance, spawnInterval } = this.settings;
    this.creatures = this.creatures.filter(creature => world.isLoaded(creature.feet[0], creature.feet[2]) &&
      Math.hypot(creature.feet[0] - center[0], creature.feet[2] - center[2]) <= despawnDistance);
    this.#spawnTimer += dt;
    if (this.#spawnTimer >= spawnInterval) {
      this.#spawnTimer = 0;
      this.trySpawn(world, center);
    }
    this.#accumulator = Math.min(this.#accumulator + dt, 0.25);
    while (this.#accumulator >= CREATURE_STEP) {
      for (const creature of this.creatures) creature.step(world, this.random, CREATURE_STEP);
      this.#accumulator -= CREATURE_STEP;
    }
  }

  /** One attempt to spawn a group at a random distance from a point. Returns the number spawned.
   * @param {World} world @param {Vec3} center */
  trySpawn(world, center) {
    const { cap, minSpawnDistance, maxSpawnDistance } = this.settings;
    if (this.creatures.length >= cap) return 0;
    const angle = this.random() * Math.PI * 2;
    const distance = minSpawnDistance + this.random() * (maxSpawnDistance - minSpawnDistance);
    const x = Math.floor(center[0] + Math.sin(angle) * distance);
    const z = Math.floor(center[2] + Math.cos(angle) * distance);
    if (!world.isLoaded(x, z)) return 0;
    const biome = world.terrain.column(x, z).biome;
    const options = kinds.filter(kind => species[kind].biomes.includes(biome));
    if (!options.length) return 0;
    const kind = species[options[Math.floor(this.random() * options.length)]];
    const [least, most] = kind.group;
    const size = Math.min(cap - this.creatures.length, least + Math.floor(this.random() * (most - least + 1)));
    let spawned = 0;
    for (let member = 0; member < size; member++) {
      const mx = member ? x + Math.floor(this.random() * 5) - 2 : x;
      const mz = member ? z + Math.floor(this.random() * 5) - 2 : z;
      if (this.spawn(world, kind.kind, mx, mz)) spawned++;
    }
    return spawned;
  }

  /** Place a creature on the surface of a loaded column, if its ground suits it and there is room.
   * @param {World} world @param {Kind} kind @param {number} x @param {number} z */
  spawn(world, kind, x, z) {
    const info = species[kind];
    if (!info || !world.isLoaded(x, z)) return null;
    const top = surface(world, x, z);
    if (top < 0 || !info.ground.includes(world.get(x, top, z))) return null;
    /** @type {Vec3} */
    const feet = [x + 0.5, top + 1, z + 0.5];
    if (collides(world, feet, info)) return null;
    const creature = new Creature(this.#nextId++, info, feet, this.random() * Math.PI * 2 - Math.PI);
    this.creatures.push(creature);
    return creature;
  }

  /** The nearest creature a ray reaches within a distance.
   * @param {Vec3} origin @param {Vec3} direction @param {number} maxDistance
   * @returns {{creature:Creature, distance:number}|null} */
  pick(origin, direction, maxDistance) {
    const length = Math.hypot(...direction);
    if (!length || !Number.isFinite(length)) return null;
    const unit = direction.map(value => value / length);
    /** @type {{creature:Creature, distance:number}|null} */
    let nearest = null;
    for (const creature of this.creatures) {
      const { radius, height } = creature.species;
      const [x, y, z] = creature.feet;
      const distance = rayBox(origin, unit, [x - radius, y, z - radius], [x + radius, y + height, z + radius]);
      if (distance !== null && distance <= maxDistance && (!nearest || distance < nearest.distance)) {
        nearest = { creature, distance };
      }
    }
    return nearest;
  }

  /**
   * Strike a creature from a point. It flashes, is knocked back and flees. A defeated creature is removed and
   * returns its drop.
   * @param {Creature} creature @param {number} damage @param {Vec3} from
   * @returns {{defeated:boolean, drop:{id:number, count:number}|null}} */
  strike(creature, damage, from) {
    if (!this.creatures.includes(creature) || !(damage > 0)) return { defeated: false, drop: null };
    creature.health -= damage;
    creature.hurt = HURT_TIME;
    creature.flee = FLEE_TIME;
    creature.threat = [from[0], from[2]];
    const dx = creature.feet[0] - from[0];
    const dz = creature.feet[2] - from[2];
    const length = Math.hypot(dx, dz) || 1;
    creature.knock = [dx / length * 5, dz / length * 5];
    if (creature.grounded) creature.velocityY = 4.5;
    if (creature.health > 0) return { defeated: false, drop: null };
    this.creatures.splice(this.creatures.indexOf(creature), 1);
    const { id, min, max } = creature.species.drop;
    return { defeated: true, drop: { id, count: min + Math.floor(this.random() * (max - min + 1)) } };
  }

  /** Release every creature, when the world closes. */
  clear() {
    this.creatures = [];
    this.#accumulator = 0;
    this.#spawnTimer = 0;
  }
}

/** Distance along a unit ray to an axis-aligned box, or null when it misses or lies behind.
 * @param {Vec3} origin @param {number[]} unit @param {Vec3} min @param {Vec3} max */
export function rayBox(origin, unit, min, max) {
  let near = 0;
  let far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (unit[axis] === 0) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) return null;
      continue;
    }
    const a = (min[axis] - origin[axis]) / unit[axis];
    const b = (max[axis] - origin[axis]) / unit[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  return near;
}
