import { Block, blocks, supportsPost } from './blocks.js';
import { Item } from './items.js';
import { collides, moveAxis } from './player.js';
import { HEIGHT, faunaDefaults } from './settings.js';
import { MAX_DROP, findRoute, standable } from './pathfinding.js';

/** @typedef {import('./world.js').World} World */
/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {'mossback'|'pebblefowl'|'gloamer'} Kind */
/**
 * Hostile species chase a player within `sight` blocks at `chaseSpeed`, and strike for `attack` half hearts.
 * @typedef {Readonly<{kind:Kind, name:string, radius:number, height:number, health:number, speed:number,
 * fleeSpeed:number, drop:Readonly<{id:number, min:number, max:number}>|null, biomes:readonly string[],
 * ground:readonly number[], group:readonly [number, number], hostile:boolean, sight:number, chaseSpeed:number,
 * attack:number}>} Species */

/** Original passive creatures. Sizes are in blocks, speeds in blocks per second, and health in half hearts. */
export const species = /** @type {Readonly<Record<Kind, Species>>} */ (Object.freeze({
  /** A stocky, shaggy grazer with a mossy back, found on grassland and in forests. */
  mossback: Object.freeze({
    kind: 'mossback', name: 'Mossback', radius: 0.4, height: 1.05, health: 8, speed: 1.3, fleeSpeed: 3.6,
    drop: Object.freeze({ id: Item.RAW_HAUNCH, min: 1, max: 2 }),
    biomes: Object.freeze(['Plains', 'Forest']), ground: Object.freeze([Block.GRASS]), group: Object.freeze([2, 4]),
    hostile: false, sight: 0, chaseSpeed: 0, attack: 0,
  }),
  /** A round, speckled ground bird that blends in with stones, found on plains, mountains and sand. */
  pebblefowl: Object.freeze({
    kind: 'pebblefowl', name: 'Pebblefowl', radius: 0.22, height: 0.62, health: 4, speed: 1.6, fleeSpeed: 4.4,
    drop: Object.freeze({ id: Item.RAW_FOWL, min: 1, max: 1 }),
    biomes: Object.freeze(['Plains', 'Mountains', 'Desert']),
    ground: Object.freeze([Block.GRASS, Block.SAND, Block.STONE]), group: Object.freeze([1, 3]),
    hostile: false, sight: 0, chaseSpeed: 0, attack: 0,
  }),
  /** A gaunt, long-armed shade with pale eyes that stalks the dark and fades in daylight. Defeated, it leaves the
   * shards of light it carried. */
  gloamer: Object.freeze({
    kind: 'gloamer', name: 'Gloamer', radius: 0.3, height: 1.75, health: 12, speed: 1, fleeSpeed: 0,
    drop: Object.freeze({ id: Item.GLOAM_SHARD, min: 1, max: 2 }),
    biomes: Object.freeze(/** @type {string[]} */ ([])), ground: Object.freeze(/** @type {number[]} */ ([])),
    group: Object.freeze([1, 1]),
    hostile: true, sight: 16, chaseSpeed: 2.6, attack: 3,
  }),
}));

/** Passive species, which spawn by biome in daylight or dark. */
const kinds = /** @type {Kind[]} */ (Object.keys(species)).filter(kind => !species[kind].hostile);
/** Seconds between a hostile creature's strikes. */
export const ATTACK_COOLDOWN = 1;
/** Seconds a hostile creature takes to fade away in daylight. */
export const FADE_TIME = 1;
const PLAYER_RADIUS = 0.29;
/** Creature physics runs in fixed steps of this many seconds. */
export const CREATURE_STEP = 1 / 60;
const GRAVITY = 20;
const STEP_JUMP = 7;
const TURN_RATE = 5;
const HURT_TIME = 0.35;
const FLEE_TIME = 4;
/** Route cells a chaser looks ahead to cut corners. */
const LOOK_AHEAD = 6;
/** Creatures turn back rather than step off a drop deeper than this, the same drop routes may take. */
const SAFE_DROP = MAX_DROP;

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
  /** The point a hostile creature is chasing, or null. */
  /** @type {Vec3|null} */
  target = null;
  /** Seconds until a hostile creature can strike again. */
  cooldown = 0;
  /** Seconds a hostile creature has been fading in daylight, or 0. */
  fading = 0;
  /** A chasing creature's route: cell centers to walk through, the next one to reach, and the goal it was planned
   * for. Null until planned, and dropped when the chase ends. */
  /** @type {Vec3[]|null} */
  route = null;
  waypoint = 0;
  /** @type {Vec3|null} */
  routeGoal = null;
  /** Seconds until the route is planned again. */
  replan = 0;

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
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.timer -= dt;
    const chasing = this.target !== null;
    /** @type {Vec3|null} */
    let aim = null;
    if (this.target) {
      aim = this.#lookAhead(world) ?? this.target;
      const close = Math.hypot(this.target[0] - this.feet[0], this.target[2] - this.feet[2]) <= this.species.radius + PLAYER_RADIUS;
      // With a route that ends short of the player, stop at its end rather than press into a wall.
      const stuck = this.route !== null && aim === this.target && !this.#routeReaches(this.target);
      this.walking = !close && !stuck;
      this.heading = Math.atan2(aim[0] - this.feet[0], -(aim[2] - this.feet[2]));
    } else if (this.flee > 0) {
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
    const pace = this.walking ? (chasing ? this.species.chaseSpeed : this.flee > 0 ? fleeSpeed : speed) * (water ? 0.6 : 1) : 0;
    const dx = Math.sin(this.yaw) * pace * dt + this.knock[0] * dt;
    const dz = -Math.cos(this.yaw) * pace * dt + this.knock[1] * dt;
    const fade = Math.max(0, 1 - 6 * dt);
    this.knock[0] *= fade;
    this.knock[1] *= fade;
    // A route may lead down a safe drop, so a chaser following one steps off when its next cell is lower.
    const descending = aim !== null && aim !== this.target && aim[1] < this.feet[1] - 0.5;
    if (this.walking && this.flee <= 0 && this.grounded && !water && !descending && this.#dropAhead(world)) {
      // Turn around at a ledge, then keep walking away from it. A chaser waits at the edge instead.
      if (!chasing) {
        this.heading = wrap(this.yaw + Math.PI);
        this.yaw = this.heading;
      }
      return;
    }
    const blockedX = !moveAxis(world, this.feet, 0, dx, this.body);
    const blockedZ = !moveAxis(world, this.feet, 2, dz, this.body);
    this.stride += Math.hypot(this.feet[0] - x, this.feet[2] - z);
    if ((blockedX || blockedZ) && this.walking) {
      if (this.grounded || water) this.velocityY = STEP_JUMP;
      else if (this.flee <= 0 && !chasing) this.heading = random() * Math.PI * 2 - Math.PI;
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

  /** Set a route to follow, from a search toward `goal`. @param {Vec3[]|null} points @param {Vec3} goal */
  follow(points, goal) {
    this.route = points;
    this.waypoint = 0;
    this.routeGoal = [goal[0], goal[1], goal[2]];
  }

  /** Drop the route, when the chase ends. */
  forget() {
    this.route = null;
    this.routeGoal = null;
    this.waypoint = 0;
    this.replan = 0;
  }

  /** The next route cell to walk to, skipping those already reached, or null when the route is done or absent. */
  #nextWaypoint() {
    const route = this.route;
    if (!route) return null;
    while (this.waypoint < route.length) {
      const [x, y, z] = route[this.waypoint];
      if (Math.hypot(x - this.feet[0], z - this.feet[2]) > 0.3 || Math.abs(y - this.feet[1]) > 1.2) return route[this.waypoint];
      this.waypoint++;
    }
    return null;
  }

  /** The farthest of the next few route cells the creature can walk to in a straight line on its level, so it cuts
   * corners instead of stepping from cell center to cell center. @param {World} world */
  #lookAhead(world) {
    const next = this.#nextWaypoint();
    const route = this.route;
    if (!next || !route) return next;
    const level = Math.floor(this.feet[1] + 0.01);
    let aim = next;
    for (let ahead = this.waypoint + 1; ahead < Math.min(route.length, this.waypoint + LOOK_AHEAD); ahead++) {
      const point = route[ahead];
      if (point[1] !== level || !this.#straight(world, point, level)) break;
      aim = point;
    }
    return aim;
  }

  /** Whether every cell on the line from the feet to a point is one the body can stand in at a level.
   * @param {World} world @param {Vec3} point @param {number} level */
  #straight(world, [x, , z], level) {
    const dx = x - this.feet[0];
    const dz = z - this.feet[2];
    const samples = Math.ceil(Math.hypot(dx, dz) / 0.4);
    const cells = Math.ceil(this.species.height);
    for (let sample = 1; sample <= samples; sample++) {
      const t = sample / samples;
      if (!standable(world, Math.floor(this.feet[0] + dx * t), level, Math.floor(this.feet[2] + dz * t), cells)) return false;
    }
    return true;
  }

  /** Whether the route ends in the player's cell or next to it. An empty route ends where the creature stands.
   * @param {Vec3} target */
  #routeReaches(target) {
    const end = this.route?.at(-1) ?? this.feet;
    return Math.max(Math.abs(end[0] - target[0]), Math.abs(end[2] - target[2])) < 1.6 && Math.abs(end[1] - target[1]) < 1.5;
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
  #hostileTimer = 0;
  #accumulator = 0;

  /** @param {Partial<typeof faunaDefaults>} settings @param {() => number} random */
  constructor(settings = {}, random = Math.random) {
    this.settings = Object.freeze({ ...faunaDefaults, ...settings });
    this.random = random;
  }

  /**
   * Spawn, move and release creatures around a point, the player's feet. With `hostiles`, hostile creatures spawn in
   * the dark and chase the player, and `daylight` (0 at night to 1 at noon) makes those under open sky fade away.
   * Returns the damage hostile creatures dealt to the player, before armor.
   * @param {World} world @param {Vec3} center @param {number} dt
   * @param {{hostiles?:boolean, daylight?:number}} conditions @returns {number} */
  update(world, center, dt, { hostiles = false, daylight = 1 } = {}) {
    if (!(dt > 0)) return 0;
    const { despawnDistance, spawnInterval, hostileInterval } = this.settings;
    this.creatures = this.creatures.filter(creature => world.isLoaded(creature.feet[0], creature.feet[2]) &&
      Math.hypot(creature.feet[0] - center[0], creature.feet[2] - center[2]) <= despawnDistance &&
      creature.fading < FADE_TIME && (hostiles || !creature.species.hostile));
    this.#spawnTimer += dt;
    if (this.#spawnTimer >= spawnInterval) {
      this.#spawnTimer = 0;
      this.trySpawn(world, center);
    }
    this.#hostileTimer += dt;
    if (hostiles && this.#hostileTimer >= hostileInterval) {
      this.#hostileTimer = 0;
      this.trySpawnHostile(world, center, daylight);
    }
    let damage = 0;
    let routes = this.settings.routesPerUpdate;
    this.#accumulator = Math.min(this.#accumulator + dt, 0.25);
    while (this.#accumulator >= CREATURE_STEP) {
      for (const creature of this.creatures) {
        if (creature.species.hostile) {
          damage += this.#hunt(world, creature, center, daylight);
          if (!creature.target) {
            if (creature.route) creature.forget();
          } else if ((creature.replan -= CREATURE_STEP) <= 0 || this.#goalMoved(creature, creature.target)) {
            // Searches are limited per update. A creature that misses out keeps its route and tries next time.
            if (routes > 0) {
              routes--;
              this.plan(world, creature, creature.target);
            }
          }
        }
        creature.step(world, this.random, CREATURE_STEP);
      }
      this.#accumulator -= CREATURE_STEP;
    }
    return damage;
  }

  /** Plan a creature's route toward a point, bounded by the route settings. A creature with no route that brings it
   * closer is given an empty one, so it waits instead of walking into a wall.
   * @param {World} world @param {Creature} creature @param {Vec3} goal */
  plan(world, creature, goal) {
    const route = findRoute(world, creature.feet, goal, creature.species.height, { nodes: this.settings.routeNodes, near: 1 });
    creature.follow(route ? route.points : [], goal);
    creature.replan = this.settings.repathInterval;
    return route;
  }

  /** Whether the player moved far enough from a route's goal to plan again. @param {Creature} creature @param {Vec3} goal */
  #goalMoved(creature, goal) {
    const planned = creature.routeGoal;
    return !planned || Math.hypot(goal[0] - planned[0], goal[1] - planned[1], goal[2] - planned[2]) > this.settings.repathDistance;
  }

  /** Aim a hostile creature at the player, strike when in reach, and fade in daylight. Returns damage dealt.
   * @param {World} world @param {Creature} creature @param {Vec3} player @param {number} daylight */
  #hunt(world, creature, player, daylight) {
    const { radius, height, sight, attack } = creature.species;
    const [x, y, z] = creature.feet;
    const sky = (world.lightAt(x, y + height - 0.2, z) ?? 0) >> 4;
    if (creature.fading > 0 || (daylight > 0.5 && sky >= 12)) {
      creature.fading += CREATURE_STEP;
      creature.target = null;
      creature.walking = false;
      return 0;
    }
    const away = Math.hypot(player[0] - x, player[2] - z);
    creature.target = away <= sight && Math.abs(player[1] - y) < 6 ? player : null;
    if (!creature.target || creature.cooldown > 0 || away > radius + PLAYER_RADIUS + 0.6 ||
        player[1] > y + height || player[1] + 1.78 < y) return 0;
    creature.cooldown = ATTACK_COOLDOWN;
    return attack;
  }

  /** Whether a hostile creature may appear in a cell: dark enough, on solid ground, with room for its body.
   * @param {World} world @param {number} x @param {number} y @param {number} z @param {number} daylight */
  darkEnough(world, x, y, z, daylight) {
    const { darkBlock, darkSky } = this.settings;
    const light = world.lightAt(x, y, z);
    if (light === null || (light & 15) > darkBlock || (light >> 4) * daylight > darkSky) return false;
    return supportsPost(world.get(x, y - 1, z)) && !collides(world, [x + 0.5, y, z + 0.5], species.gloamer);
  }

  /** One attempt to spawn a hostile creature in the dark at a random distance from the player. Returns it or null.
   * @param {World} world @param {Vec3} center @param {number} daylight */
  trySpawnHostile(world, center, daylight) {
    const { hostileCap, minHostileDistance, maxHostileDistance } = this.settings;
    if (this.creatures.filter(creature => creature.species.hostile).length >= hostileCap) return null;
    const angle = this.random() * Math.PI * 2;
    const distance = minHostileDistance + this.random() * (maxHostileDistance - minHostileDistance);
    const x = Math.floor(center[0] + Math.sin(angle) * distance);
    const z = Math.floor(center[2] + Math.cos(angle) * distance);
    if (!world.isLoaded(x, z)) return null;
    /** @type {number[]} */
    const spots = [];
    for (let y = HEIGHT - 3; y > 0; y--) {
      if (this.darkEnough(world, x, y, z, daylight)) spots.push(y);
    }
    if (!spots.length) return null;
    const y = spots[Math.floor(this.random() * spots.length)];
    const creature = new Creature(this.#nextId++, species.gloamer, [x + 0.5, y, z + 0.5], this.random() * Math.PI * 2 - Math.PI);
    this.creatures.push(creature);
    return creature;
  }

  /** One attempt to spawn a group at a random distance from a point. Returns the number spawned.
   * @param {World} world @param {Vec3} center */
  trySpawn(world, center) {
    const { cap, minSpawnDistance, maxSpawnDistance } = this.settings;
    const passive = this.creatures.filter(creature => !creature.species.hostile).length;
    if (passive >= cap) return 0;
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
    const size = Math.min(cap - passive, least + Math.floor(this.random() * (most - least + 1)));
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
   * Strike a creature from a point. It flashes and is knocked back, and a passive one flees. A defeated creature is
   * removed and returns its drop, if it has one.
   * @param {Creature} creature @param {number} damage @param {Vec3} from
   * @returns {{defeated:boolean, drop:{id:number, count:number}|null}} */
  strike(creature, damage, from) {
    if (!this.creatures.includes(creature) || !(damage > 0)) return { defeated: false, drop: null };
    creature.health -= damage;
    creature.hurt = HURT_TIME;
    if (!creature.species.hostile) creature.flee = FLEE_TIME;
    creature.threat = [from[0], from[2]];
    const dx = creature.feet[0] - from[0];
    const dz = creature.feet[2] - from[2];
    const length = Math.hypot(dx, dz) || 1;
    creature.knock = [dx / length * 5, dz / length * 5];
    if (creature.grounded) creature.velocityY = 4.5;
    if (creature.health > 0) return { defeated: false, drop: null };
    this.creatures.splice(this.creatures.indexOf(creature), 1);
    if (!creature.species.drop) return { defeated: true, drop: null };
    const { id, min, max } = creature.species.drop;
    return { defeated: true, drop: { id, count: min + Math.floor(this.random() * (max - min + 1)) } };
  }

  /** Release every hostile creature, when the player is knocked out, so none wait at the spawn. */
  releaseHostiles() {
    this.creatures = this.creatures.filter(creature => !creature.species.hostile);
  }

  /** Release every creature, when the world closes. */
  clear() {
    this.creatures = [];
    this.#accumulator = 0;
    this.#spawnTimer = 0;
    this.#hostileTimer = 0;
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
