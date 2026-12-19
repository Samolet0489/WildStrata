import { Block, getBlock } from './blocks.js';
import { CHUNK_SIZE, HEIGHT, MAX_POSITION, survivalDefaults, terrainDefaults } from './settings.js';
import { chunkKey } from './world.js';
import { HOTBAR_SIZE, INVENTORY_SIZE } from './inventory.js';
import { ARMOR_SLOTS, FIRST_COOKED, FIRST_FOOD, FIRST_LIGHT, FIRST_ORE, FIRST_GLOAM, armorOf, durabilityOf, holdable as holdableItem, maxStack } from './items.js';
import { MAX_FURNACES, validFurnaceRecord } from './furnace.js';
import { DESPAWN_TIME, MAX_DROPS } from './drops.js';
import { LATEST_TERRAIN, TERRAIN_VERSIONS, cellIndex } from './terrain.js';

export const SAVE_VERSION = 9;
/** Older formats this version reads and upgrades in memory. */
const UPGRADABLE = [1, 2, 3, 4, 5, 6, 7, 8];
/** The terrain generator new worlds use. Worlds keep the generator they were made with. */
export const TERRAIN_VERSION = LATEST_TERRAIN;
export const MAX_EDITS = 1_000_000;
const CHUNK_LIMIT = Math.ceil(MAX_POSITION / CHUNK_SIZE) + 1;

/** @typedef {import('./world.js').Vec3} Vec3 */
/** @typedef {{id:string, name:string, seed:number, createdAt:string, lastPlayedAt:string|null}} WorldInfo */
/** @typedef {import('./inventory.js').GameMode} GameMode */
/** @typedef {import('./inventory.js').SavedStack} SavedStack */
/** @typedef {{feet:Vec3, yaw:number, pitch:number, index:number, slots:number[]}} PlayerStateV1 */
/** @typedef {{feet:Vec3, yaw:number, pitch:number, index:number, slots:SavedStack[], armor:SavedStack[],
 * health:number, air:number, food:number, exhaustion:number}} PlayerState */
/** @typedef {[number, number, number]} SavedEdit */
/** @typedef {import('./furnace.js').SavedFurnace} SavedFurnace */
/** @typedef {import('./drops.js').SavedDrop} SavedDrop */
/** @typedef {{formatVersion:9, terrainVersion:1|2, info:WorldInfo, terrain:typeof terrainDefaults, mode:GameMode,
 * time:number, dayMinutes:number, player:PlayerState|null, edits:[string, SavedEdit[]][], furnaces:SavedFurnace[],
 * drops:SavedDrop[]}} Snapshot */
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

/** The last block ID each older save version can contain. Version 3 added the workbench, version 5 the furnace,
 * version 7 the torch, version 8 the coal seam, and version 9 the gloam lantern. @param {number} version */
function lastBlock(version) {
  return version < 3 ? Block.WATER : version < 5 ? Block.WORKBENCH : version < 7 ? Block.FURNACE :
    version < 8 ? Block.TORCH : version < 9 ? Block.COAL_SEAM : Infinity;
}

/** @param {unknown} material @param {unknown} version */
function materialId(material, version = SAVE_VERSION) {
  return typeof material === 'number' && Boolean(getBlock(material)) && material !== Block.BEDROCK &&
    material <= lastBlock(/** @type {number} */ (version));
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

/** A block an older save may hold in its hotbar. @param {unknown} slot */
function holdable(slot) {
  return materialId(slot, 2) && slot !== Block.AIR && slot !== Block.WATER;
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

/** Whether a save of this version could hold an item. Version 2 saves hold only blocks, version 3 saves no food,
 * version 4 saves no cooked food or furnaces, versions 5 and 6 no torches, charcoal or armor, version 7 no coal, and version 8 no gloam shards.
 * @param {number} id @param {number} version */
function knownItem(id, version) {
  if (version < 3) return holdable(id);
  if (!holdableItem(id) || (id < 256 && id > lastBlock(version))) return false;
  if (version >= 9) return true;
  if (version === 8) return id < FIRST_GLOAM;
  if (version === 7) return id < FIRST_ORE;
  return id < (version >= 5 ? FIRST_LIGHT : version === 4 ? FIRST_COOKED : FIRST_FOOD);
}

/** A saved stack: [block or item, count], or [tool, 1, wear] with wear below its durability.
 * @param {unknown} slot @param {number} version */
function savedStack(slot, version) {
  if (slot === null) return true;
  if (!Array.isArray(slot)) return false;
  const [id, count, wear] = slot;
  if (typeof id !== 'number' || !Number.isInteger(count) || !knownItem(id, version)) return false;
  const durability = durabilityOf(id);
  if (durability) return slot.length === 3 && count === 1 && Number.isInteger(wear) && between(wear, 0, durability - 1);
  return slot.length === 2 && between(count, 1, maxStack(id));
}

/** Validate a saved player. Players from version 3 and earlier, which had no hunger, get a full food meter.
 * @param {unknown} value @param {number} version @returns {PlayerState} */
function validatePlayer(value, version) {
  const player = record(value);
  const { slots, armor, health, air, food, exhaustion } = player;
  const { maxHealth, maxAir, maxFood, exhaustionPerFood } = survivalDefaults;
  const hunger = version >= 4
    ? between(food, 0, maxFood) && Number.isInteger(food) && between(exhaustion, 0, exhaustionPerFood) &&
      exhaustion !== exhaustionPerFood
    : food === undefined && exhaustion === undefined;
  if (!validatePose(player) || !Array.isArray(slots) || slots.length !== INVENTORY_SIZE ||
      !Array.from(slots).every(slot => savedStack(slot, version)) ||
      !between(health, 1, maxHealth) || !Number.isInteger(health) ||
      !between(air, 0, maxAir) || !hunger || !validArmor(armor, version)) {
    throw new InvalidSave('Invalid player state.');
  }
  const worn = version < 7 ? [null, null, null] : armor;
  if (version < 4) return /** @type {PlayerState} */ (/** @type {unknown} */ ({ ...player, armor: worn, food: maxFood, exhaustion: 0 }));
  return /** @type {PlayerState} */ (/** @type {unknown} */ ({ ...player, armor: worn }));
}

/** Worn armor: head, body and feet, each empty or a piece for that slot. Saves before version 7 have none.
 * @param {unknown} armor @param {number} version */
function validArmor(armor, version) {
  if (version < 7) return armor === undefined;
  return Array.isArray(armor) && armor.length === ARMOR_SLOTS.length && armor.every((slot, worn) => slot === null ||
    (savedStack(slot, version) && armorOf(slot[0])?.slot === ARMOR_SLOTS[worn]));
}

/** Upgrade a Creative-only version 1 player to the version 2 inventory.
 * @param {PlayerStateV1} player @returns {PlayerState} */
export function migratePlayerV1({ feet, yaw, pitch, index, slots }) {
  return {
    feet: [...feet], yaw, pitch, index,
    slots: [...slots.map(id => /** @type {SavedStack} */ ([id, 1])), ...Array(INVENTORY_SIZE - HOTBAR_SIZE).fill(null)],
    armor: [null, null, null],
    health: survivalDefaults.maxHealth, air: survivalDefaults.maxAir,
    food: survivalDefaults.maxFood, exhaustion: 0,
  };
}

/** Validate a stored world. Version 1 worlds are upgraded in memory to Creative worlds. Version 2 worlds, which hold
 * no tools, version 3 worlds, which hold no food or hunger, version 4 worlds, which hold no furnaces, version 5
 * worlds, which hold no dropped items, version 6 worlds, which hold no torches or armor, version 7 worlds, which
 * hold no coal, and version 8 worlds, which hold no gloam shards or lanterns, read as version 9. Every world before
 * version 8 keeps terrain v1.
 * @param {unknown} value @param {string} id @returns {Snapshot} */
export function validateSnapshot(value, id) {
  const save = record(value);
  const version = save.formatVersion;
  const known = version === SAVE_VERSION || UPGRADABLE.includes(/** @type {number} */ (version));
  if (Number.isInteger(version) && !known) {
    throw new IncompatibleSave('This world uses a different save format.');
  }
  const terrainVersion = save.terrainVersion;
  if (Number.isInteger(terrainVersion) && !TERRAIN_VERSIONS.includes(/** @type {number} */ (terrainVersion))) {
    throw new IncompatibleSave('This world requires a different terrain generator.');
  }
  if (!known || !TERRAIN_VERSIONS.includes(/** @type {number} */ (terrainVersion))) {
    throw new InvalidSave('Missing world versions.');
  }
  // Terrain v2 arrived with save version 8, so older saves always use terrain v1.
  if (/** @type {number} */ (version) < 8 && terrainVersion !== 1) throw new InvalidSave('Invalid terrain version for this save.');
  const info = record(save.info);
  const seed = validateSeed(info.seed);
  if (validateId(info.id) !== id || validateName(info.name) !== info.name || !date(info.createdAt) ||
      (info.lastPlayedAt !== null && (!date(info.lastPlayedAt) || info.lastPlayedAt < info.createdAt))) {
    throw new InvalidSave('Invalid world metadata.');
  }
  const terrain = record(save.terrain);
  for (const [key, expected] of Object.entries({ ...terrainDefaults, seed })) {
    if (terrain[key] !== expected) throw new InvalidSave('Invalid terrain configuration.');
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
    if (save.player !== null) player = validatePlayer(save.player, /** @type {number} */ (version));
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
          index % HEIGHT === 0 || indices.has(index) || !materialId(original, version) || !materialId(material, version) ||
          original === material) throw new InvalidSave('Invalid material edit.');
      indices.add(index);
    }
  }
  const furnaces = validateFurnaces(save.furnaces, /** @type {number} */ (version), save.edits);
  const drops = validateDrops(save.drops, /** @type {number} */ (version));
  if (version === 1) {
    return /** @type {Snapshot} */ (/** @type {unknown} */ ({ ...save, formatVersion: SAVE_VERSION, mode: 'creative', player, furnaces, drops }));
  }
  return /** @type {Snapshot} */ (/** @type {unknown} */ ({ ...save, formatVersion: SAVE_VERSION, player, furnaces, drops }));
}

/** Validate dropped items. Saves before version 6 have none. @param {unknown} value @param {number} version
 * @returns {SavedDrop[]} */
function validateDrops(value, version) {
  if (version < 6) {
    if (value !== undefined) throw new InvalidSave('Invalid dropped items.');
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_DROPS) throw new InvalidSave('Invalid dropped items.');
  for (const drop of value) {
    if (!Array.isArray(drop) || drop.length !== 5) throw new InvalidSave('Invalid dropped item.');
    const [x, y, z, stack, age] = drop;
    if (!between(x, -MAX_POSITION, MAX_POSITION) || !between(y, 0, HEIGHT + 10) || !between(z, -MAX_POSITION, MAX_POSITION) ||
        stack === null || !savedStack(stack, version) || !between(age, 0, DESPAWN_TIME) || age === DESPAWN_TIME) {
      throw new InvalidSave('Invalid dropped item.');
    }
  }
  return /** @type {SavedDrop[]} */ (value);
}

/** Validate furnace records. Each must sit on an edit that placed a furnace, once. Saves before version 5 have none.
 * @param {unknown} value @param {number} version @param {[string, SavedEdit[]][]} edits @returns {SavedFurnace[]} */
function validateFurnaces(value, version, edits) {
  if (version < 5) {
    if (value !== undefined) throw new InvalidSave('Invalid furnaces.');
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_FURNACES) throw new InvalidSave('Invalid furnaces.');
  const placed = new Map(edits.map(([key, cells]) => [key, new Map(cells.map(([index, , material]) => [index, material]))]));
  const seen = new Set();
  for (const record of value) {
    if (!validFurnaceRecord(record) || [record[3], record[4], record[5]].some(stack => stack && !knownItem(stack[0], version))) {
      throw new InvalidSave('Invalid furnace.');
    }
    const [x, y, z] = record;
    if (![x, y, z].every(Number.isInteger) || Math.abs(x) > MAX_POSITION || Math.abs(z) > MAX_POSITION ||
        y < 1 || y >= HEIGHT) throw new InvalidSave('Invalid furnace.');
    const key = x + ',' + y + ',' + z;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const material = placed.get(chunkKey(cx, cz))?.get(cellIndex(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE));
    if (seen.has(key) || material !== Block.FURNACE) throw new InvalidSave('Invalid furnace.');
    seen.add(key);
  }
  return /** @type {SavedFurnace[]} */ (value);
}

/** @param {WorldInfo} info @param {number} dayMinutes @param {GameMode} mode @returns {Snapshot} */
export function initialSnapshot(info, dayMinutes = 20, mode = 'survival') {
  return {
    formatVersion: SAVE_VERSION, terrainVersion: TERRAIN_VERSION,
    info, terrain: { ...terrainDefaults, seed: info.seed }, mode,
    time: 0.35, dayMinutes, player: null, edits: [], furnaces: [], drops: [],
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


