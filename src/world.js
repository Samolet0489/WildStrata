import { Block, blocks, blocksLight, getBlock } from './blocks.js';
import { CHUNK_SIZE, HEIGHT, streamingDefaults } from './settings.js';
import { Terrain, cellIndex } from './terrain.js';

/** @typedef {[number, number, number]} Vec3 */
/** @typedef {ReturnType<Terrain['generate']>} Chunk */

export { CHUNK_SIZE, HEIGHT };
export const REACH = 5;

/** @param {number} position */
export const chunkCoord = position => Math.floor(position / CHUNK_SIZE);
/** @param {number} position */
export const localCoord = position => position - chunkCoord(position) * CHUNK_SIZE;
/** @param {number} cx @param {number} cz */
export const chunkKey = (cx, cz) => `${cx},${cz}`;
// Light reaches into all eight neighbors, so each of them is remeshed when a chunk loads or unloads.
const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

/** @param {Vec3} cell */
export function affectedChunks([x, , z]) {
  const cx = chunkCoord(x);
  const cz = chunkCoord(z);
  const keys = [chunkKey(cx, cz)];
  if (localCoord(x) === 0) keys.push(chunkKey(cx - 1, cz));
  if (localCoord(x) === CHUNK_SIZE - 1) keys.push(chunkKey(cx + 1, cz));
  if (localCoord(z) === 0) keys.push(chunkKey(cx, cz - 1));
  if (localCoord(z) === CHUNK_SIZE - 1) keys.push(chunkKey(cx, cz + 1));
  return keys;
}

export class World {
  /** @type {Map<string, Chunk>} */
  chunks = new Map();
  /** @type {Map<string, Map<number, {original: number, material: number}>>} */
  modifications = new Map();
  /** @type {Set<string>} */
  dirtyMeshes = new Set();
  /** @type {{key: string, cx: number, cz: number, distance: number}[]} */
  #requests = [];
  #requestIndex = 0;
  centerX = Infinity;
  centerZ = Infinity;

  /** @param {Terrain} terrain @param {Partial<typeof streamingDefaults>} options */
  constructor(terrain = new Terrain(), options = {}) {
    this.terrain = terrain;
    this.settings = Object.freeze({ ...streamingDefaults, ...options });
    const { renderDistance, unloadMargin, generationBudget, meshBudget } = this.settings;
    if (![renderDistance, unloadMargin, generationBudget, meshBudget].every(Number.isSafeInteger) ||
        renderDistance < 0 || unloadMargin < 0 || generationBudget < 1 || meshBudget < 1) {
      throw new RangeError('Invalid streaming settings.');
    }
  }

  get pendingGeneration() {
    return this.#requests.length - this.#requestIndex;
  }

  /** @param {number} distance */
  setRenderDistance(distance) {
    if (!Number.isInteger(distance) || distance < 2 || distance > 8 || distance === this.settings.renderDistance) return;
    this.settings = Object.freeze({ ...this.settings, renderDistance: distance });
    this.centerX = this.centerZ = Infinity;
  }

  /** @param {number} cx @param {number} cz */
  chunkAt(cx, cz) {
    return this.chunks.get(chunkKey(cx, cz));
  }

  /** @param {number} x @param {number} z */
  isLoaded(x, z) {
    return this.chunks.has(chunkKey(chunkCoord(x), chunkCoord(z)));
  }

  /** @param {number} x @param {number} z */
  stream(x, z) {
    const cx = chunkCoord(x);
    const cz = chunkCoord(z);
    const { renderDistance, unloadMargin, generationBudget } = this.settings;
    if (cx !== this.centerX || cz !== this.centerZ) {
      this.centerX = cx;
      this.centerZ = cz;
      const outer = renderDistance + unloadMargin;
      for (const [key, chunk] of this.chunks) {
        if (Math.max(Math.abs(chunk.cx - cx), Math.abs(chunk.cz - cz)) <= outer) continue;
        this.chunks.delete(key);
        this.dirtyMeshes.delete(key);
        this.#dirtyNeighbors(chunk.cx, chunk.cz);
      }
      this.#requests = [];
      this.#requestIndex = 0;
      for (let dz = -renderDistance; dz <= renderDistance; dz++) {
        for (let dx = -renderDistance; dx <= renderDistance; dx++) {
          const key = chunkKey(cx + dx, cz + dz);
          if (!this.chunks.has(key)) {
            this.#requests.push({ key, cx: cx + dx, cz: cz + dz, distance: dx * dx + dz * dz });
          }
        }
      }
      this.#requests.sort((a, b) => a.distance - b.distance);
    }
    const end = Math.min(this.#requests.length, this.#requestIndex + generationBudget);
    while (this.#requestIndex < end) {
      const { key, cx, cz } = this.#requests[this.#requestIndex++];
      const chunk = this.terrain.generate(cx, cz);
      for (const [index, edit] of this.modifications.get(key) ?? []) {
        chunk.cells[index] = edit.material;
        chunk.topY = Math.max(chunk.topY, index % HEIGHT);
      }
      this.chunks.set(key, chunk);
      this.dirtyMeshes.add(key);
      this.#dirtyNeighbors(cx, cz);
    }
  }

  /** @param {number} cx @param {number} cz */
  #dirtyNeighbors(cx, cz) {
    for (const [dx, dz] of neighbors) {
      const key = chunkKey(cx + dx, cz + dz);
      if (this.chunks.has(key)) this.dirtyMeshes.add(key);
    }
  }

  /** @param {number} x @param {number} y @param {number} z */
  get(x, y, z) {
    if (y < 0 || y >= HEIGHT || !Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) return Block.AIR;
    return this.chunkAt(chunkCoord(x), chunkCoord(z))?.cells[cellIndex(localCoord(x), y, localCoord(z))] ?? Block.AIR;
  }

  /** @param {number} x @param {number} y @param {number} z @param {number} material */
  set(x, y, z, material) {
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z) || !Number.isInteger(y) ||
        y <= 0 || y >= HEIGHT || !getBlock(material) || material === Block.BEDROCK) return false;
    const key = chunkKey(chunkCoord(x), chunkCoord(z));
    const chunk = this.chunks.get(key);
    if (!chunk) return false;
    const index = cellIndex(localCoord(x), y, localCoord(z));
    const before = chunk.cells[index];
    if (before === material) return true;

    let edits = this.modifications.get(key);
    const original = edits?.get(index)?.original ?? before;
    if (material === original) {
      edits?.delete(index);
      if (edits?.size === 0) this.modifications.delete(key);
    } else {
      if (!edits) this.modifications.set(key, edits = new Map());
      edits.set(index, { original, material });
    }
    chunk.cells[index] = material;
    chunk.topY = Math.max(chunk.topY, y);
    for (const affected of affectedChunks([x, y, z])) {
      if (this.chunks.has(affected)) this.dirtyMeshes.add(affected);
    }
    // Light can change up to 15 blocks away: relight the chunks around the edit too.
    if (blocksLight(before) !== blocksLight(material) || blocks[before].light !== blocks[material].light) {
      this.#dirtyNeighbors(chunk.cx, chunk.cz);
    }
    return true;
  }

  /** Packed light of a cell (sky × 16 + block), or null where its chunk is not loaded or not yet lit.
   * @param {number} x @param {number} y @param {number} z */
  lightAt(x, y, z) {
    const chunk = this.chunkAt(chunkCoord(x), chunkCoord(z));
    if (!chunk?.light) return null;
    if (y >= HEIGHT) return 15 * 16;
    if (y < 0) return 0;
    return chunk.light[cellIndex(localCoord(Math.floor(x)), Math.floor(y), localCoord(Math.floor(z)))];
  }
}


/** @param {World} world @param {Vec3} origin @param {Vec3} direction @param {number} maxDistance */
export function pickBlock(world, origin, direction, maxDistance = REACH) {
  const magnitude = Math.hypot(...direction);
  if (!magnitude || !Number.isFinite(magnitude) || !Number.isFinite(maxDistance) ||
      maxDistance < 0 || !origin.every(Number.isFinite)) return null;
  const cell = /** @type {Vec3} */ (origin.map(Math.floor));
  const step = direction.map(Math.sign);
  const delta = direction.map(value => value ? Math.abs(magnitude / value) : Infinity);
  let faceAxis = -1;
  const next = origin.map((value, axis) => {
    if (!step[axis]) return Infinity;
    if (value === cell[axis]) {
      if (faceAxis < 0) faceAxis = axis;
      if (step[axis] < 0) cell[axis]--;
    }
    const gap = step[axis] > 0 ? cell[axis] + 1 - value : value - cell[axis];
    return gap * delta[axis];
  });
  let distance = 0;
  while (distance <= maxDistance) {
    if (cell[1] >= 0 && cell[1] < HEIGHT && !world.isLoaded(cell[0], cell[2])) return null;
    const material = world.get(...cell);
    if (material !== Block.AIR && material !== Block.WATER) {
      const normal = /** @type {Vec3|null} */ (faceAxis < 0 ? null : [0, 0, 0]);
      const previous = /** @type {Vec3|null} */ (normal ? [...cell] : null);
      if (normal && previous) {
        normal[faceAxis] = -step[faceAxis];
        previous[faceAxis] -= step[faceAxis];
      }
      return { cell, previous, normal, material };
    }
    distance = Math.min(next[0], next[1], next[2]);
    faceAxis = next.indexOf(distance);
    // A tied crossing enters the diagonal cell. Use X, then Y, then Z for the face.
    for (let axis = 0; axis < 3; axis++) {
      if (next[axis] === distance || Math.abs(next[axis] - distance) <= 1e-10) {
        cell[axis] += step[axis];
        next[axis] += delta[axis];
      }
    }
  }
  return null;
}

