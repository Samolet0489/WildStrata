import { Block, blocks } from './blocks.js';
import { CHUNK_SIZE, HEIGHT } from './settings.js';
import { cellIndex } from './terrain.js';

/** @typedef {import('./world.js').World} World */
/** @typedef {import('./world.js').Vec3} Vec3 */

/** The deepest drop a route may take in one step, in blocks. */
export const MAX_DROP = 3;

/** Route limits: `range` blocks from the start along x and z, at most `nodes` cells expanded per search, and how
 * `near` the goal a cell must be, in blocks along each axis, to end the route there. */
export const routeDefaults = Object.freeze({ range: 24, nodes: 600, near: 0 });

const STRAIGHT = 1;
const DIAGONAL = Math.SQRT2;
/** Extra cost for climbing a block, and for each block of a drop, so flat routes are preferred. */
const CLIMB = 0.5;
const FALL = 0.3;
const SIDES = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);
const CORNERS = Object.freeze([[1, 1], [1, -1], [-1, 1], [-1, -1]]);

const solid = Uint8Array.from(blocks, block => Number(block.solid));

/** Reads cells straight from chunk data for one search, keeping the chunks it has looked up, since a search reads
 * thousands of cells from a handful of chunks. */
class Reader {
  /** @type {Map<number, Uint8Array|null>} */
  #chunks = new Map();
  #cx = NaN;
  #cz = NaN;
  /** @type {Uint8Array|null} */
  #cells = null;

  /** @param {World} world */
  constructor(world) {
    this.world = world;
  }

  /** The cells of the chunk holding a column, or null when it is not loaded. @param {number} x @param {number} z */
  #chunk(x, z) {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    if (cx !== this.#cx || cz !== this.#cz) {
      this.#cx = cx;
      this.#cz = cz;
      // Chunk coordinates stay within ±2^26, so this key is exact.
      const key = cx * 2 ** 27 + cz;
      let cells = this.#chunks.get(key);
      if (cells === undefined) {
        cells = this.world.chunkAt(cx, cz)?.cells ?? null;
        this.#chunks.set(key, cells);
      }
      this.#cells = cells;
    }
    return this.#cells;
  }

  /** @param {number} x @param {number} z */
  loaded(x, z) {
    return this.#chunk(x, z) !== null;
  }

  /** The block in a cell, or −1 when its chunk is not loaded. @param {number} x @param {number} y @param {number} z */
  get(x, y, z) {
    const cells = this.#chunk(x, z);
    if (!cells) return -1;
    if (y < 0 || y >= HEIGHT) return Block.AIR;
    return cells[cellIndex(x - this.#cx * CHUNK_SIZE, y, z - this.#cz * CHUNK_SIZE)];
  }

  /** Whether a cell blocks a body. Unloaded cells and cells below the world do. @param {number} x @param {number} y @param {number} z */
  blocked(x, y, z) {
    if (y < 0) return true;
    const id = this.get(x, y, z);
    return id < 0 || solid[id] === 1;
  }

  /** Whether a body `cells` tall can stand with its feet in a cell.
   * @param {number} x @param {number} y @param {number} z @param {number} cells */
  standable(x, y, z, cells) {
    if (y < 1 || y + cells > HEIGHT || !this.loaded(x, z)) return false;
    if (!this.blocked(x, y - 1, z) || this.get(x, y, z) === Block.WATER) return false;
    for (let up = 0; up < cells; up++) if (this.blocked(x, y + up, z)) return false;
    return true;
  }
}

/**
 * Whether a body `cells` tall can stand with its feet in a cell: the cell and those above it are open and not water,
 * the cell below is solid, and the column is loaded.
 * @param {World} world @param {number} x @param {number} y @param {number} z @param {number} cells
 */
export function standable(world, x, y, z, cells = 2) {
  return new Reader(world).standable(x, y, z, cells);
}

/** The standable cell at or up to `MAX_DROP` below a point, or null. @param {Reader} read @param {Vec3} point @param {number} cells */
function footing(read, [px, py, pz], cells) {
  const x = Math.floor(px);
  const z = Math.floor(pz);
  const y = Math.floor(py + 0.01);
  for (let depth = 0; depth <= MAX_DROP; depth++) {
    if (read.standable(x, y - depth, z, cells)) return /** @type {Vec3} */ ([x, y - depth, z]);
  }
  return null;
}

/** A binary min-heap of node indices ordered by their estimated total cost. */
class Heap {
  /** @type {number[]} */
  items = [];
  /** @param {Float64Array|number[]} score */
  constructor(score) {
    this.score = score;
  }

  /** @param {number} item */
  push(item) {
    const { items, score } = this;
    items.push(item);
    let index = items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (score[items[parent]] <= score[item]) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = item;
  }

  pop() {
    const { items, score } = this;
    const top = items[0];
    const last = /** @type {number} */ (items.pop());
    if (items.length) {
      let index = 0;
      for (;;) {
        let child = index * 2 + 1;
        if (child >= items.length) break;
        if (child + 1 < items.length && score[items[child + 1]] < score[items[child]]) child++;
        if (score[items[child]] >= score[last]) break;
        items[index] = items[child];
        index = child;
      }
      items[index] = last;
    }
    return top;
  }

  get size() {
    return this.items.length;
  }
}

/**
 * Find a walking route for a body from one point to another with A*, over cells it can stand in. A step moves to a
 * side cell on the same level, up one block where there is headroom to jump, or down a drop of up to `MAX_DROP`
 * blocks. Diagonal steps need both side cells open. The search stays within `range` blocks of the start and expands
 * at most `nodes` cells, and ends at the first cell within `near` blocks of the goal. When the goal cannot be reached, the route ends at the reached cell nearest to it.
 * Returns the cells to walk through as feet positions at cell centers, excluding the start, and whether the route
 * reaches the goal. Returns null when the body has no footing or no step brings it closer.
 * @param {World} world @param {Vec3} from @param {Vec3} to @param {number} height Body height in blocks.
 * @param {Partial<typeof routeDefaults>} limits
 * @returns {{points:Vec3[], complete:boolean, expanded:number}|null}
 */
export function findRoute(world, from, to, height, limits = {}) {
  const { range, nodes, near } = { ...routeDefaults, ...limits };
  const cells = Math.max(1, Math.ceil(height));
  const read = new Reader(world);
  const start = footing(read, from, cells);
  if (!start) return null;
  const goal = footing(read, to, cells) ?? /** @type {Vec3} */ ([Math.floor(to[0]), Math.floor(to[1] + 0.01), Math.floor(to[2])]);
  const side = range * 2 + 1;
  /** @param {number} x @param {number} y @param {number} z */
  const key = (x, y, z) => ((x - start[0] + range) * side + (z - start[2] + range)) * HEIGHT + y;
  /** @param {number} x @param {number} y @param {number} z */
  const estimate = (x, y, z) => {
    const dx = Math.abs(x - goal[0]);
    const dz = Math.abs(z - goal[2]);
    return Math.max(dx, dz) + (DIAGONAL - 1) * Math.min(dx, dz) + Math.abs(y - goal[1]);
  };

  /** Node storage, indexed by the order cells are first reached. */
  const position = /** @type {number[]} */ ([]);
  const parent = /** @type {number[]} */ ([]);
  const cost = /** @type {number[]} */ ([]);
  const score = /** @type {number[]} */ ([]);
  const closed = /** @type {boolean[]} */ ([]);
  /** @type {Map<number, number>} */
  const seen = new Map();
  const open = new Heap(score);
  /** @param {number} x @param {number} y @param {number} z @param {number} from @param {number} spent */
  const reach = (x, y, z, from, spent) => {
    if (Math.abs(x - start[0]) > range || Math.abs(z - start[2]) > range) return;
    const id = key(x, y, z);
    const known = seen.get(id);
    if (known !== undefined && (closed[known] || cost[known] <= spent)) return;
    const node = known ?? position.length / 3;
    if (known === undefined) {
      position.push(x, y, z);
      seen.set(id, node);
    }
    parent[node] = from;
    cost[node] = spent;
    score[node] = spent + estimate(x, y, z);
    closed[node] = false;
    open.push(node);
  };
  // Each cell's footing is checked once, since side and corner steps ask about the same cells again.
  /** @type {Map<number, boolean>} */
  const footings = new Map();
  /** @param {number} x @param {number} y @param {number} z */
  const stand = (x, y, z) => {
    if (Math.abs(x - start[0]) > range || Math.abs(z - start[2]) > range) return false;
    const id = key(x, y, z);
    let known = footings.get(id);
    if (known === undefined) {
      known = read.standable(x, y, z, cells);
      footings.set(id, known);
    }
    return known;
  };
  /** @param {number} node */
  const at = node => /** @type {Vec3} */ ([position[node * 3], position[node * 3 + 1], position[node * 3 + 2]]);

  reach(start[0], start[1], start[2], -1, 0);
  let best = 0;
  let bestEstimate = estimate(...start);
  let expanded = 0;
  let found = -1;
  while (open.size && expanded < nodes) {
    const node = open.pop();
    if (closed[node]) continue;
    closed[node] = true;
    expanded++;
    const [x, y, z] = at(node);
    const left = estimate(x, y, z);
    if (left < bestEstimate || (left === bestEstimate && cost[node] < cost[best])) {
      best = node;
      bestEstimate = left;
    }
    if (Math.abs(x - goal[0]) <= near && Math.abs(y - goal[1]) <= near && Math.abs(z - goal[2]) <= near) {
      found = node;
      break;
    }
    const spent = cost[node];
    const headroom = !read.blocked(x, y + cells, z);
    for (const [dx, dz] of SIDES) {
      const nx = x + dx;
      const nz = z + dz;
      if (stand(nx, y, nz)) {
        reach(nx, y, nz, node, spent + STRAIGHT);
      } else if (read.blocked(nx, y, nz)) {
        if (headroom && stand(nx, y + 1, nz)) reach(nx, y + 1, nz, node, spent + STRAIGHT + CLIMB);
      } else if (!read.blocked(nx, y + 1, nz) && read.get(nx, y, nz) !== Block.WATER) {
        // Walk off the edge and fall to the first footing, if it is near enough.
        for (let depth = 1; depth <= MAX_DROP; depth++) {
          if (read.blocked(nx, y - depth, nz)) break;
          if (stand(nx, y - depth, nz)) {
            reach(nx, y - depth, nz, node, spent + STRAIGHT + FALL * depth);
            break;
          }
        }
      }
    }
    for (const [dx, dz] of CORNERS) {
      if (stand(x + dx, y, z + dz) && stand(x + dx, y, z) && stand(x, y, z + dz)) {
        reach(x + dx, y, z + dz, node, spent + DIAGONAL);
      }
    }
  }
  const end = found >= 0 ? found : best;
  if (end === 0) return null;
  /** @type {Vec3[]} */
  const points = [];
  for (let node = end; node > 0; node = parent[node]) {
    const [x, y, z] = at(node);
    points.push([x + 0.5, y, z + 0.5]);
  }
  points.reverse();
  return { points, complete: found >= 0, expanded };
}
