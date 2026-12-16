import { blocks, blocksLight } from './blocks.js';
import { CHUNK_SIZE, HEIGHT } from './settings.js';
import { cellIndex } from './terrain.js';

/** @typedef {import('./world.js').World} World */
/** @typedef {import('./world.js').Chunk} Chunk */

/** The brightest sky and block light. */
export const MAX_LIGHT = 15;
/** Light packed as sky × 16 + block, for open air with no torch. */
export const OPEN_SKY = MAX_LIGHT * 16;

// The region around a chunk that can light it: the chunk and the eight around it. Cells are stored a column at a
// time, like chunk cells: index = (z × SPAN + x) × HEIGHT + y.
const SPAN = CHUNK_SIZE * 3;
const LAYER = SPAN * SPAN;
const VOLUME = LAYER * HEIGHT;
const ROW = SPAN * HEIGHT;
const opaque = new Uint8Array(VOLUME);
const sky = new Uint8Array(VOLUME);
const glow = new Uint8Array(VOLUME);
const queue = new Int32Array(VOLUME);
const heights = new Int32Array(LAYER);
const stops = Uint8Array.from(blocks, block => Number(blocksLight(block.id)));
const emits = Uint8Array.from(blocks, block => block.light);

/**
 * Spread light outward from the queued cells, one level a block, through cells that do not stop light.
 * The queue is a ring, so a cell may be queued again when a brighter path reaches it.
 * @param {Uint8Array} light @param {number} count @param {number} top
 */
function spread(light, count, top) {
  let head = 0;
  let tail = count;
  let pending = count;
  while (pending > 0) {
    const index = queue[head];
    head = head + 1 === VOLUME ? 0 : head + 1;
    pending--;
    const next = light[index] - 1;
    if (next <= 0) continue;
    const y = index % HEIGHT;
    const column = (index - y) / HEIGHT;
    const x = column % SPAN;
    const z = (column - x) / SPAN;
    for (let side = 0; side < 6; side++) {
      let target;
      if (side === 0) { if (x === SPAN - 1) continue; target = index + HEIGHT; }
      else if (side === 1) { if (x === 0) continue; target = index - HEIGHT; }
      else if (side === 2) { if (z === SPAN - 1) continue; target = index + ROW; }
      else if (side === 3) { if (z === 0) continue; target = index - ROW; }
      else if (side === 4) { if (y === top - 1) continue; target = index + 1; }
      else { if (y === 0) continue; target = index - 1; }
      if (opaque[target] || light[target] >= next) continue;
      light[target] = next;
      queue[tail] = target;
      tail = tail + 1 === VOLUME ? 0 : tail + 1;
      pending++;
    }
  }
}

/**
 * Light for a chunk and the ring of cells around it, from the chunk and its eight neighbors. Sky light is full in
 * open air above the highest light-stopping block of a column, and spreads into covered space from there. Block
 * light spreads from blocks that give light. Unloaded neighbors stop all light. Above the highest block of the
 * region every cell is open sky.
 * @param {World} world @param {Chunk} chunk
 */
export function lightChunk(world, chunk) {
  const { cx, cz } = chunk;
  let top = 0;
  /** @type {(Chunk|undefined)[]} */
  const region = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const near = dx || dz ? world.chunkAt(cx + dx, cz + dz) : chunk;
      region.push(near);
      if (near) top = Math.max(top, near.topY);
    }
  }
  top = Math.min(HEIGHT, top + 2);
  let seeds = 0;
  for (let part = 0; part < 9; part++) {
    const near = region[part];
    const ox = (part % 3) * CHUNK_SIZE;
    const oz = Math.floor(part / 3) * CHUNK_SIZE;
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const column = (oz + z) * SPAN + ox + x;
        const start = column * HEIGHT;
        let height = top;
        glow.fill(0, start, start + top);
        if (near) {
          const cells = near.cells;
          const base = cellIndex(x, 0, z);
          height = 0;
          for (let y = 0; y < top; y++) {
            const id = cells[base + y];
            const stop = stops[id];
            opaque[start + y] = stop;
            if (stop) height = y + 1;
            else if (emits[id]) {
              glow[start + y] = emits[id];
              queue[seeds++] = start + y;
            }
          }
        } else opaque.fill(1, start, start + top);
        heights[column] = height;
        sky.fill(0, start, start + height);
        sky.fill(MAX_LIGHT, start + height, start + top);
      }
    }
  }
  spread(glow, seeds, top);

  // Covered air beside a lower, open column takes sky light from it.
  seeds = 0;
  for (let z = 0; z < SPAN; z++) {
    for (let x = 0; x < SPAN; x++) {
      const column = z * SPAN + x;
      const height = heights[column];
      for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
        if (nx < 0 || nz < 0 || nx >= SPAN || nz >= SPAN) continue;
        for (let y = heights[nz * SPAN + nx]; y < height; y++) {
          const index = column * HEIGHT + y;
          if (opaque[index] || sky[index] >= MAX_LIGHT - 1) continue;
          sky[index] = MAX_LIGHT - 1;
          queue[seeds++] = index;
        }
      }
    }
  }
  spread(sky, seeds, top);

  // Keep the chunk's own light for creatures and items.
  const own = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * HEIGHT).fill(OPEN_SKY);
  for (let z = 0; z < CHUNK_SIZE; z++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      const start = ((CHUNK_SIZE + z) * SPAN + CHUNK_SIZE + x) * HEIGHT;
      const base = cellIndex(x, 0, z);
      for (let y = 0; y < top; y++) own[base + y] = sky[start + y] * 16 + glow[start + y];
    }
  }
  chunk.light = own;

  /** Packed light of a cell in chunk coordinates, up to one block outside the chunk.
   * @param {number} x @param {number} y @param {number} z */
  return function sample(x, y, z) {
    if (y >= top) return OPEN_SKY;
    if (y < 0) return 0;
    const index = ((CHUNK_SIZE + z) * SPAN + CHUNK_SIZE + x) * HEIGHT + y;
    return sky[index] * 16 + glow[index];
  };
}

/** Sky and block light from a packed value. @param {number} packed */
export function unpack(packed) {
  return { sky: packed >> 4, block: packed & 15 };
}
