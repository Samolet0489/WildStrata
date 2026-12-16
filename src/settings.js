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

/** Survival balance. Health is in half hearts, and air is in seconds below the surface. */
export const survivalDefaults = Object.freeze({
  maxHealth: 20,
  maxAir: 10,
  safeFall: 3,
  drownInterval: 1,
  drownDamage: 2,
  regenInterval: 4,
  airRefill: 4,
});
