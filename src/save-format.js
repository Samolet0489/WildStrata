import { Block, getBlock } from './blocks.js';
import { CHUNK_SIZE, HEIGHT, MAX_POSITION, survivalDefaults, terrainDefaults } from './settings.js';
import { chunkKey } from './world.js';
import { HOTBAR_SIZE, INVENTORY_SIZE, MAX_STACK } from './inventory.js';

export const SAVE_VERSION = 2;
export const TERRAIN_VERSION = 1;
export const MAX_EDITS = 1_000_000;
const CHUNK_LIMIT = Math.ceil(MAX_POSITION / CHUNK_SIZE) + 1;

/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {{id:string, name:string, seed:number, createdAt:string, lastPlayedAt:string|null}} WorldInfo */
/** @typedef {import('./inventory.js').GameMode} GameMode */
/** @typedef {import('./inventory.js').SavedStack} SavedStack */
/** @typedef {{feet:Vec3, yaw:number, pitch:number, index:number, slots:number[]}} PlayerStateV1 */
/** @typedef {{feet:Vec3, yaw:number, pitch:number, index:number, slots:SavedStack[], health:number, air:number}} PlayerState */
/** @typedef {[number, number, number]} SavedEdit */
/** @typedef {{formatVersion:2, terrainVersion:1, info:WorldInfo, terrain:typeof terrainDefaults, mode:GameMode,
 * time:number, dayMinutes:number, player:PlayerState|null, edits:[string, SavedEdit[]][]}} Snapshot */
/** @typedef {{info:WorldInfo, mode:GameMode, recovered:boolean} | {id:string, error:string}} WorldListing */

export class InvalidSave extends Error {}
export class IncompatibleSave extends Error {}

/** @param {unknown} value @returns {Record<string, unknown>} */
export function record(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidSave('Expected an object.');
  return /** @type {Record<string, unknown>} */ (value);
}

/** @param {unknown} value @param {number} min @param {number} max @returns {value is number} */
export function between(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

/** @param {unknown} value */
export function validateId(value) {
  if (typeof value !== 'string' || !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(value)) {
    throw new InvalidSave('Invalid world ID.');
  }
  return value;
}

/** @param {unknown} value */
export function validateName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60 || /[\p{Cc}\p{Cf}]/u.test(value)) {
    throw new InvalidSave('World names must contain 1–60 printable characters.');
  }
  return value.trim();
}

/** @param {unknown} value */
export function validateSeed(value) {
  if (!between(value, -2147483648, 2147483647) || !Number.isInteger(value)) throw new InvalidSave('Seed must be a signed 32-bit integer.');
  return value;
}

/** @param {unknown} value @returns {value is string} */
function date(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

/** @param {unknown} material */
function materialId(material) {
  return typeof material === 'number' && Boolean(getBlock(material)) && material !== Block.BEDROCK;
}

/** @param {unknown} value */
export function validateMode(value) {
  if (value !== 'survival' && value !== 'creative') throw new InvalidSave('Game mode must be Survival or Creative.');
  return value;
}

/** @param {Record<string, unknown>} player */
function validatePose({ feet, yaw, pitch, index }) {
  return Array.isArray(feet) && feet.length === 3 && between(feet[0], -MAX_POSITION, MAX_POSITION) &&
    between(feet[1], 0, HEIGHT + 10) && between(feet[2], -MAX_POSITION, MAX_POSITION) &&
    between(yaw, -Math.PI * 2, Math.PI * 2) && between(pitch, -1.54, 1.54) &&
    between(index, 0, HOTBAR_SIZE - 1) && Number.isInteger(index);
}

/** @param {unknown} slot */
function holdable(slot) {
  return materialId(slot) && slot !== Block.AIR && slot !== Block.WATER;
}

/** @param {unknown} value @returns {PlayerStateV1} */
function validatePlayerV1(value) {
  const player = record(value);
  if (!validatePose(player) || !Array.isArray(player.slots) || player.slots.length !== HOTBAR_SIZE ||
      !Array.from(player.slots).every(holdable)) {
    throw new InvalidSave('Invalid player state.');
  }
  return /** @type {PlayerStateV1} */ (/** @type {unknown} */ (player));
}

/** @param {unknown} value @returns {PlayerState} */
function validatePlayer(value) {
  const player = record(value);
  const { slots, health, air } = player;
  if (!validatePose(player) || !Array.isArray(slots) || slots.length !== INVENTORY_SIZE ||
      !Array.from(slots).every(slot => slot === null || (Array.isArray(slot) && slot.length === 2 &&
        holdable(slot[0]) && between(slot[1], 1, MAX_STACK) && Number.isInteger(slot[1]))) ||
      !between(health, 1, survivalDefaults.maxHealth) || !Number.isInteger(health) ||
      !between(air, 0, survivalDefaults.maxAir)) {
    throw new InvalidSave('Invalid player state.');
  }
  return /** @type {PlayerState} */ (/** @type {unknown} */ (player));
}

/** Upgrade a Creative-only version 1 player to the version 2 inventory.
 * @param {PlayerStateV1} player @returns {PlayerState} */
export function migratePlayerV1({ feet, yaw, pitch, index, slots }) {
  return {
    feet: [...feet], yaw, pitch, index,
    slots: [...slots.map(id => /** @type {SavedStack} */ ([id, 1])), ...Array(INVENTORY_SIZE - HOTBAR_SIZE).fill(null)],
    health: survivalDefaults.maxHealth, air: survivalDefaults.maxAir,
  };
}

/** Validate a stored world. Version 1 worlds are upgraded in memory to version 2 Creative worlds.
 * @param {unknown} value @param {string} id @returns {Snapshot} */
export function validateSnapshot(value, id) {
  const save = record(value);
  const version = save.formatVersion;
  if (Number.isInteger(version) && version !== 1 && version !== SAVE_VERSION) {
    throw new IncompatibleSave('This world uses a different save format.');
  }
  if (Number.isInteger(save.terrainVersion) && save.terrainVersion !== TERRAIN_VERSION) {
    throw new IncompatibleSave('This world requires a different terrain generator.');
  }
  if ((version !== 1 && version !== SAVE_VERSION) || save.terrainVersion !== TERRAIN_VERSION) {
    throw new InvalidSave('Missing world versions.');
  }
  const info = record(save.info);
  const seed = validateSeed(info.seed);
  if (validateId(info.id) !== id || validateName(info.name) !== info.name || !date(info.createdAt) ||
      (info.lastPlayedAt !== null && (!date(info.lastPlayedAt) || info.lastPlayedAt < info.createdAt))) {
    throw new InvalidSave('Invalid world metadata.');
  }
  const terrain = record(save.terrain);
  for (const [key, expected] of Object.entries({ ...terrainDefaults, seed })) {
    if (terrain[key] !== expected) throw new InvalidSave('Invalid terrain v1 configuration.');
  }
  if (!between(save.time, 0, 1) || save.time === 1 || !between(save.dayMinutes, 1, 120)) {
    throw new InvalidSave('Invalid world clock.');
  }
  /** @type {PlayerState|null} */
  let player = null;
  if (version === 1) {
    if (save.player !== null) player = migratePlayerV1(validatePlayerV1(save.player));
  } else {
    validateMode(save.mode);
    if (save.player !== null) player = validatePlayer(save.player);
  }
  if (!Array.isArray(save.edits) || save.edits.length > MAX_EDITS) throw new InvalidSave('Invalid chunk edits.');
  const chunks = new Set();
  let total = 0;
  for (const group of save.edits) {
    if (!Array.isArray(group) || group.length !== 2 || typeof group[0] !== 'string' || !Array.isArray(group[1])) {
      throw new InvalidSave('Invalid edit group.');
    }
    const [key, cells] = group;
    const parts = key.split(',');
    const [x, z] = parts.map(Number);
    if (parts.length !== 2 || !Number.isInteger(x) || !Number.isInteger(z) ||
        Math.abs(x) > CHUNK_LIMIT || Math.abs(z) > CHUNK_LIMIT || key !== chunkKey(x, z) ||
        chunks.has(key) || !cells.length || (total += cells.length) > MAX_EDITS) {
      throw new InvalidSave('Invalid edited chunk.');
    }
    chunks.add(key);
    const indices = new Set();
    for (const cell of cells) {
      if (!Array.isArray(cell) || cell.length !== 3) throw new InvalidSave('Invalid cell edit.');
      const [index, original, material] = cell;
      if (!between(index, 1, CHUNK_SIZE ** 2 * HEIGHT - 1) || !Number.isInteger(index) ||
          index % HEIGHT === 0 || indices.has(index) || !materialId(original) || !materialId(material) ||
          original === material) throw new InvalidSave('Invalid material edit.');
      indices.add(index);
    }
  }
  if (version === 1) {
    return /** @type {Snapshot} */ (/** @type {unknown} */ ({ ...save, formatVersion: SAVE_VERSION, mode: 'creative', player }));
  }
  return /** @type {Snapshot} */ (/** @type {unknown} */ (save));
}

/** @param {WorldInfo} info @param {number} dayMinutes @param {GameMode} mode @returns {Snapshot} */
export function initialSnapshot(info, dayMinutes = 20, mode = 'survival') {
  return {
    formatVersion: SAVE_VERSION, terrainVersion: TERRAIN_VERSION,
    info, terrain: { ...terrainDefaults, seed: info.seed }, mode,
    time: 0.35, dayMinutes, player: null, edits: [],
  };
}

/** @param {import('./world.js').World} world @returns {Snapshot['edits']} */
export function collectEdits(world) {
  return Array.from(world.modifications, ([key, cells]) => [
    key, Array.from(cells, ([index, { original, material }]) => [index, original, material]),
  ]);
}

/** @param {import('./world.js').World} world @param {Snapshot['edits']} edits */
export function restoreEdits(world, edits) {
  for (const [key, cells] of edits) {
    world.modifications.set(key, new Map(cells.map(([index, original, material]) => [index, { original, material }])));
  }
}


