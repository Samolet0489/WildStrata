export const CHUNK_SIZE = 16;
export const HEIGHT = 128;
export const MAX_POSITION = 2 ** 30;

/** @type {Readonly<{seed: number, seaLevel: number, continentScale: number,
 * biomeScale: number, reliefScale: number, detailScale: number}>} */
export const terrainDefaults = Object.freeze({
  seed: 6138,
  seaLevel: 38,
  continentScale: 220,
  biomeScale: 115,
  reliefScale: 52,
  detailScale: 19,
});

/** @type {Readonly<{renderDistance: number, unloadMargin: number, generationBudget: number, meshBudget: number}>} */
export const streamingDefaults = Object.freeze({
  renderDistance: 4,
  unloadMargin: 1,
  generationBudget: 1,
  meshBudget: 2,
});

/**
 * Survival balance. Health and food are in half icons, and air is in seconds below the surface.
 * Activities add exhaustion. Each `exhaustionPerFood` of exhaustion uses up one food point.
 */
export const survivalDefaults = Object.freeze({
  maxHealth: 20,
  maxAir: 10,
  safeFall: 3,
  drownInterval: 1,
  drownDamage: 2,
  regenInterval: 4,
  airRefill: 4,
  maxFood: 20,
  /** Health regenerates only at or above this food level. */
  regenFood: 18,
  /** Sprinting needs more food than this. */
  sprintFood: 6,
  exhaustionPerFood: 4,
  /** Exhaustion per second while alive, so food runs down slowly even at rest. */
  restExhaustion: 4 / 75,
  walkExhaustion: 0.01,
  sprintExhaustion: 0.06,
  jumpExhaustion: 0.05,
  sprintJumpExhaustion: 0.2,
  mineExhaustion: 0.025,
  attackExhaustion: 0.1,
  healExhaustion: 2,
  /** An empty food meter costs one half heart per interval, down to `starveFloor`. */
  starveInterval: 4,
  starveFloor: 1,
});

/** Passive creature population around the player. Distances are in blocks. */
export const faunaDefaults = Object.freeze({
  cap: 10,
  spawnInterval: 1.5,
  minSpawnDistance: 18,
  maxSpawnDistance: 44,
  /** Creatures farther than this from the player are released. */
  despawnDistance: 80,
  /** Hostile creatures kept at once, apart from the passive cap. */
  hostileCap: 4,
  hostileInterval: 3,
  minHostileDistance: 16,
  maxHostileDistance: 40,
  /** Hostiles spawn where block light is at most this, and sky light scaled by daylight is at most `darkSky`. */
  darkBlock: 3,
  darkSky: 4,
  /** Route searches for chasing hostiles allowed in one update, cells each may expand, and seconds between
   * re-planning a route. A route is also re-planned when the player moves `repathDistance` blocks from its goal. */
  routesPerUpdate: 1,
  routeNodes: 600,
  repathInterval: 0.5,
  repathDistance: 1.5,
});
