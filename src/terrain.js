import { Block } from './blocks.js';
import { CHUNK_SIZE, HEIGHT, terrainDefaults } from './settings.js';

export const biomes = Object.freeze([
  { name: 'Plains', trees: 0.014 },
  { name: 'Forest', trees: 0.105 },
  { name: 'Mountains', trees: 0.022 },
  { name: 'Desert', trees: 0 },
]);

/** @param {number} x @param {number} z @param {number} seed */
export function hash(x, z, seed) {
  let value = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 144664877);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

/** @param {number} t */
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
/** @param {number} a @param {number} b @param {number} t */
const mix = (a, b, t) => a + (b - a) * t;
/** @param {number} a @param {number} b @param {number} value */
const blend = (a, b, value) => fade(Math.max(0, Math.min(1, (value - a) / (b - a))));

/** Quintic-interpolated value noise sampled in absolute world space.
 * @param {number} x @param {number} z @param {number} seed @param {number} scale */
function noise(x, z, seed, scale) {
  const gx = Math.floor(x / scale);
  const gz = Math.floor(z / scale);
  const u = fade(x / scale - gx);
  const v = fade(z / scale - gz);
  return mix(mix(hash(gx, gz, seed), hash(gx + 1, gz, seed), u),
    mix(hash(gx, gz + 1, seed), hash(gx + 1, gz + 1, seed), u), v);
}

/** Hash of a 3D lattice point, built on the 2D hash. @param {number} x @param {number} y @param {number} z @param {number} seed */
export function hash3(x, y, z, seed) {
  return hash(x ^ Math.imul(y, 0x27d4eb2d), z + Math.imul(y, 0x165667b1), seed);
}

/** Trilinear quintic value noise in absolute world space. `stretch` multiplies y, so values above 1 flatten
 * features into horizontal passages.
 * @param {number} x @param {number} y @param {number} z @param {number} seed @param {number} scale @param {number} stretch */
function noise3(x, y, z, seed, scale, stretch) {
  const sx = x / scale;
  const sy = y * stretch / scale;
  const sz = z / scale;
  const gx = Math.floor(sx);
  const gy = Math.floor(sy);
  const gz = Math.floor(sz);
  const u = fade(sx - gx);
  const v = fade(sy - gy);
  const w = fade(sz - gz);
  /** @param {number} dy @param {number} dz */
  const row = (dy, dz) => mix(hash3(gx, gy + dy, gz + dz, seed), hash3(gx + 1, gy + dy, gz + dz, seed), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

/** @param {number} x @param {number} y @param {number} z */
export function cellIndex(x, y, z) {
  return y + HEIGHT * (x + CHUNK_SIZE * z);
}

const CANOPY_RADIUS = 2;

/** Terrain generators a world can use. Version 1 is the original surface, kept unchanged for existing worlds.
 * Version 2 adds caves and ore veins below the same surface. */
export const TERRAIN_VERSIONS = Object.freeze([1, 2]);
export const LATEST_TERRAIN = 2;

/** Cave fields are sampled on a lattice this many blocks apart and interpolated between, which keeps carving cheap.
 * Lattice points sit at absolute multiples of the step, so every chunk sees the same values. */
const CAVE_STEP = 4;
const CAVE_LAYERS = HEIGHT / CAVE_STEP + 1;
/** The lowest cell caves carve. The cells below stay as a floor over bedrock. */
const CAVE_FLOOR = 4;
/** Solid cells kept between a cave and the lowest neighboring surface, except at entrances. */
const CAVE_ROOF = 5;
/** Ore veins start in cubic regions of this size. A vein starts within its region and walks at most 15 steps, so it
 * reaches at most `VEIN_REACH` cells past the region's corner in any direction. */
const VEIN_REGION = 8;
const VEIN_REACH = VEIN_REGION + 16;
/** Vein kinds by depth: the share of regions that start one in a band of heights, the steps it walks, and how
 * often a step thickens. Coal is common and shallow, and copper is rarer and deeper. */
const veins = Object.freeze([
  { block: Block.COAL_SEAM, chance: 0.42, low: 10, high: 84, steps: [8, 15], thick: 0.55, salt: 401 },
  { block: Block.COPPER, chance: 0.3, low: 4, high: 46, steps: [5, 10], thick: 0.35, salt: 419 },
]);
const STEPS = Object.freeze([[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]);

/** The cave fields at a lattice point: tunnel, where two noise surfaces cross near their middle, and cavern.
 * @param {number} ix @param {number} iy @param {number} iz @param {number} seed @returns {[number, number]} */
function caveLattice(ix, iy, iz, seed) {
  const x = ix * CAVE_STEP;
  const y = iy * CAVE_STEP;
  const z = iz * CAVE_STEP;
  const a = noise3(x, y, z, seed + 301, 34, 1.5) - 0.5;
  const b = noise3(x, y, z, seed + 313, 34, 1.5) - 0.5;
  return [a * a + b * b, noise3(x, y, z, seed + 331, 34, 1.6)];
}

/** A cave field on one lattice layer, interpolated across x and z to a column. Chunks compute this once per
 * column and layer, and single cells call it directly, with the same arithmetic so both agree exactly.
 * @param {(ix:number, iy:number, iz:number) => number} get @param {number} ix @param {number} iy @param {number} iz
 * @param {number} u @param {number} w */
function layerField(get, ix, iy, iz, u, w) {
  return mix(mix(get(ix, iy, iz), get(ix + 1, iy, iz), u), mix(get(ix, iy, iz + 1), get(ix + 1, iy, iz + 1), u), w);
}

/** The lattice cell and offsets for a column. @param {number} x @param {number} z */
function latticeColumn(x, z) {
  const ix = Math.floor(x / CAVE_STEP);
  const iz = Math.floor(z / CAVE_STEP);
  return { ix, iz, u: (x - ix * CAVE_STEP) / CAVE_STEP, w: (z - iz * CAVE_STEP) / CAVE_STEP };
}

/** Cells a tunnel opens above its core, so passages stay tall enough to walk through. */
const HEADROOM = 2;

/** Whether the tunnel field puts a tunnel core at a height. Tunnels narrow toward the cave floor.
 * @param {number} tunnel @param {number} y */
function core(tunnel, y) {
  return tunnel < 0.0075 * blend(CAVE_FLOOR - 1, CAVE_FLOOR + 6, y);
}

/** Whether a cell opens: a tunnel core at it or up to `HEADROOM` cells below, or a cavern, which stays in the
 * deep band. `coreAt(y)` tells whether the cell's column has a tunnel core at a height, and `cavern()` gives the
 * cavern field at the cell.
 * @param {(y:number) => boolean} coreAt @param {() => number} cavern @param {number} y */
function opens(coreAt, cavern, y) {
  for (let below = 0; below <= HEADROOM; below++) if (coreAt(y - below)) return true;
  return cavern() > 0.75 + 0.25 * (1 - blend(8, 14, y)) + 0.25 * blend(30, 44, y);
}

export class Terrain {
  /** @param {Partial<typeof terrainDefaults>} options @param {number} version One of `TERRAIN_VERSIONS`. */
  constructor(options = {}, version = 1) {
    if (!TERRAIN_VERSIONS.includes(version)) throw new RangeError('Unknown terrain version.');
    this.version = version;
    this.settings = Object.freeze({ ...terrainDefaults, ...options });
    const { seed, seaLevel, continentScale, biomeScale, reliefScale, detailScale } = this.settings;
    if ((seed | 0) !== seed || !Number.isInteger(seaLevel) || seaLevel < 2 || seaLevel >= HEIGHT - 12 ||
        ![continentScale, biomeScale, reliefScale, detailScale].every(scale => Number.isFinite(scale) && scale >= 8 && scale <= 2048)) {
      throw new RangeError('Invalid terrain settings.');
    }
  }

  /** @param {number} x @param {number} z */
  column(x, z) {
    const { seed, seaLevel, continentScale, biomeScale, reliefScale, detailScale } = this.settings;
    const continental = noise(x + 78, z - 46, seed + 11, continentScale);
    const land = (continental - 0.42) * 31;
    const relief = noise(x, z, seed + 23, reliefScale);
    const detail = noise(x, z, seed + 41, detailScale) - 0.5;
    const mountain = blend(0.50, 0.78, noise(x - 90, z, seed + 53, biomeScale)) *
      blend(0.38, 0.58, continental);
    const desert = blend(0.53, 0.77, noise(x, z + 60, seed + 67, biomeScale)) * (1 - mountain);
    const forest = blend(0.39, 0.68, noise(x, z, seed + 79, biomeScale * 0.72)) * (1 - desert);
    const hill = (relief - 0.43) * mix(5, 14, forest) + detail * 2.8;
    const dunes = (relief - 0.39) * 8 + detail * 1.8;
    const ridge = 1 - Math.abs(2 * relief - 1);
    const highlands = 12 + ridge * ridge * 35 + detail * 13;
    const top = Math.max(2, Math.min(HEIGHT - 10, Math.floor(seaLevel + land +
      mix(mix(hill, dunes, desert), highlands, mountain))));
    const biome = mountain > 0.47 ? 2 : desert > 0.49 ? 3 : forest > 0.46 ? 1 : 0;
    const sandy = desert > 0.49 || top <= seaLevel + 1;
    const scree = mountain > 0.49 && top > seaLevel + 17 + detail * 10;
    const surface = sandy ? Block.SAND : scree ? Block.STONE : Block.GRASS;
    const treeChance = mix(mix(biomes[0].trees, biomes[1].trees, forest),
      biomes[2].trees, mountain) * (1 - desert);
    return { top, biome: biomes[biome].name, surface, treeChance };
  }

  /** @param {number} x @param {number} z @param {ReturnType<Terrain['column']>} column */
  treeHeight(x, z, column) {
    const { seed, seaLevel } = this.settings;
    if (column.surface !== Block.GRASS || column.top <= seaLevel + 1 ||
        hash(x, z, seed + 101) >= column.treeChance) return 0;
    // Spacing keeps trunks separate. The decision depends only on absolute coordinates.
    const rank = hash(x, z, seed + 103);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if ((dx || dz) && hash(x + dx, z + dz, seed + 103) < rank * 0.38) return 0;
      }
    }
    // Terrain v2 keeps trees off ground opened by a cave entrance.
    if (this.version >= 2 && this.open(x, column.top, z, column)) return 0;
    return 4 + Math.floor(hash(x, z, seed + 107) * 3);
  }

  /** Whether terrain v2 starts a cave entrance in a column: a dry column inside a sparse entrance zone.
   * @param {number} x @param {number} z @param {number} top */
  entrance(x, z, top) {
    const { seed, seaLevel } = this.settings;
    return top > seaLevel + 3 && noise(x + 31, z - 17, seed + 347, 58) > 0.64;
  }

  /** The highest cell caves may open in a column: up to the surface at an entrance, and otherwise `CAVE_ROOF`
   * cells below the lowest of the column and its four neighbors, so caves never meet the sea. Cells above
   * `seaLevel + 1` open at an entrance even where a neighbor is lower.
   * @param {number} y @param {number} top @param {number} lowest @param {boolean} entrance */
  mayOpen(y, top, lowest, entrance) {
    return y >= CAVE_FLOOR && y <= top && (y < lowest - CAVE_ROOF || (entrance && y > this.settings.seaLevel + 1));
  }

  /** Whether terrain v2 carves a cave cell. Version 1 never does. The answer matches `generate` exactly.
   * @param {number} x @param {number} y @param {number} z @param {ReturnType<Terrain['column']>} column */
  open(x, y, z, column = this.column(x, z)) {
    if (this.version < 2) return false;
    const { top } = column;
    const entrance = this.entrance(x, z, top);
    // The neighbors matter only below the surface band, so skip them when an entrance cell is asked about.
    let lowest = top;
    if (!(entrance && y > this.settings.seaLevel + 1)) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lowest = Math.min(lowest, this.column(x + dx, z + dz).top);
    }
    if (!this.mayOpen(y, top, lowest, entrance)) return false;
    const seed = this.settings.seed;
    const { ix, iz, u, w } = latticeColumn(x, z);
    /** @param {number} index @param {number} at */
    const field = (index, at) => {
      const iy = Math.floor(at / CAVE_STEP);
      const v = (at - iy * CAVE_STEP) / CAVE_STEP;
      /** @type {(ix:number, iy:number, iz:number) => number} */
      const get = (gx, gy, gz) => caveLattice(gx, gy, gz, seed)[index];
      return mix(layerField(get, ix, iy, iz, u, w), layerField(get, ix, iy + 1, iz, u, w), v);
    };
    return opens(at => core(field(0, at), at), () => field(1, y), y);
  }

  /** Stamp ore veins that reach a chunk, then carve caves. Veins replace only stone at least four cells under the
   * surface, and caves cut through them afterward, so ore shows on cave walls.
   * @param {Uint8Array} cells @param {number} startX @param {number} startZ @param {Int16Array} tops
   * Column tops for the chunk and a margin of `CANOPY_RADIUS`, row by row. */
  #underground(cells, startX, startZ, tops) {
    const { seed } = this.settings;
    const span = CHUNK_SIZE + CANOPY_RADIUS * 2;
    /** @param {number} x @param {number} z */
    const topOf = (x, z) => tops[(x + CANOPY_RADIUS) + span * (z + CANOPY_RADIUS)];
    const first = (/** @type {number} */ start) => Math.floor((start - VEIN_REACH) / VEIN_REGION);
    const last = (/** @type {number} */ start) => Math.floor((start + CHUNK_SIZE - 1 + VEIN_REACH) / VEIN_REGION);
    for (let rz = first(startZ); rz <= last(startZ); rz++) {
      for (let rx = first(startX); rx <= last(startX); rx++) {
        for (let ry = 0; ry < HEIGHT / VEIN_REGION; ry++) {
          const roll = hash3(rx, ry, rz, seed + 397);
          let floor = 0;
          for (const vein of veins) {
            const middle = ry * VEIN_REGION + VEIN_REGION / 2;
            const chance = middle >= vein.low && middle <= vein.high ? vein.chance : 0;
            if (roll < floor || roll >= floor + chance) { floor += chance; continue; }
            let x = rx * VEIN_REGION + Math.floor(hash3(rx, ry, rz, seed + vein.salt) * VEIN_REGION);
            let y = ry * VEIN_REGION + Math.floor(hash3(rx, ry, rz, seed + vein.salt + 1) * VEIN_REGION);
            let z = rz * VEIN_REGION + Math.floor(hash3(rx, ry, rz, seed + vein.salt + 2) * VEIN_REGION);
            const [least, most] = vein.steps;
            const steps = least + Math.floor(hash3(rx, ry, rz, seed + vein.salt + 3) * (most - least + 1));
            for (let step = 0; step < steps; step++) {
              const pick = hash3(x, y, z, seed + vein.salt + 5);
              this.#ore(cells, x - startX, y, z - startZ, vein.block, topOf);
              if (pick < vein.thick) this.#ore(cells, x - startX, y + 1, z - startZ, vein.block, topOf);
              // Mostly sideways, so veins spread along layers.
              const [dx, dy, dz] = STEPS[Math.min(5, Math.floor(hash3(x, y, z, seed + vein.salt + 7) * 6.6))];
              x += dx; y += dy; z += dz;
            }
            break;
          }
        }
      }
    }
    // Cave fields on the lattice that covers this chunk, up to the highest layer a cave can reach here.
    const baseX = Math.floor(startX / CAVE_STEP);
    const baseZ = Math.floor(startZ / CAVE_STEP);
    const side = CHUNK_SIZE / CAVE_STEP + 1;
    let peak = 0;
    for (const top of tops) peak = Math.max(peak, top);
    const layers = Math.min(CAVE_LAYERS, Math.floor(peak / CAVE_STEP) + 2);
    const tunnels = new Float64Array(side * side * layers);
    const caverns = new Float64Array(side * side * layers);
    for (let iy = 0; iy < layers; iy++) {
      for (let iz = 0; iz < side; iz++) {
        for (let ix = 0; ix < side; ix++) {
          const slot = ix + side * (iz + side * iy);
          [tunnels[slot], caverns[slot]] = caveLattice(baseX + ix, iy, baseZ + iz, seed);
        }
      }
    }
    /** @param {Float64Array} values @returns {(ix:number, iy:number, iz:number) => number} */
    const reader = values => (ix, iy, iz) => values[(ix - baseX) + side * ((iz - baseZ) + side * iy)];
    const tunnel = reader(tunnels);
    const cavern = reader(caverns);
    const columnTunnel = new Float64Array(layers);
    const columnCavern = new Float64Array(layers);
    const cores = new Uint8Array(HEIGHT);
    /** @param {number} at */
    const coreAt = at => cores[at] === 1;
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const top = topOf(x, z);
        const lowest = Math.min(top, topOf(x + 1, z), topOf(x - 1, z), topOf(x, z + 1), topOf(x, z - 1));
        const entrance = this.entrance(startX + x, startZ + z, top);
        const highest = entrance ? top : lowest - CAVE_ROOF - 1;
        if (highest < CAVE_FLOOR) continue;
        const { ix, iz, u, w } = latticeColumn(startX + x, startZ + z);
        const needed = Math.floor(highest / CAVE_STEP) + 1;
        for (let iy = 0; iy <= needed; iy++) {
          columnTunnel[iy] = layerField(tunnel, ix, iy, iz, u, w);
          columnCavern[iy] = layerField(cavern, ix, iy, iz, u, w);
        }
        const index = cellIndex(x, 0, z);
        /** @param {Float64Array} values @param {number} at */
        const along = (values, at) => {
          const iy = Math.floor(at / CAVE_STEP);
          return mix(values[iy], values[iy + 1], (at - iy * CAVE_STEP) / CAVE_STEP);
        };
        // Each height's tunnel core is worked out once and read by the cells up to `HEADROOM` above it.
        cores.fill(0);
        for (let y = CAVE_FLOOR; y <= highest; y++) cores[y] = core(along(columnTunnel, y), y) ? 1 : 0;
        for (let y = CAVE_FLOOR; y <= highest; y++) {
          if (this.mayOpen(y, top, lowest, entrance) && opens(coreAt, () => along(columnCavern, y), y)) cells[index + y] = Block.AIR;
        }
      }
    }
  }

  /** Put ore in a chunk cell if it is stone well under the surface.
   * @param {Uint8Array} cells @param {number} x @param {number} y @param {number} z @param {number} block
   * @param {(x:number, z:number) => number} topOf */
  #ore(cells, x, y, z, block, topOf) {
    if (x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE || y < 1 || y >= topOf(x, z) - 3) return;
    const index = cellIndex(x, y, z);
    if (cells[index] === Block.STONE) cells[index] = block;
  }

  /** @param {number} cx @param {number} cz */
  generate(cx, cz) {
    const cells = new Uint8Array(CHUNK_SIZE ** 2 * HEIGHT);
    const { seaLevel, seed } = this.settings;
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;
    let topY = seaLevel;
    const roots = [];
    const v2 = this.version >= 2;
    const tops = v2 ? new Int16Array((CHUNK_SIZE + CANOPY_RADIUS * 2) ** 2) : null;
    // Include roots outside the chunk, then clip every structure write to this chunk.
    for (let z = -CANOPY_RADIUS; z < CHUNK_SIZE + CANOPY_RADIUS; z++) {
      for (let x = -CANOPY_RADIUS; x < CHUNK_SIZE + CANOPY_RADIUS; x++) {
        const column = this.column(startX + x, startZ + z);
        const { top, surface } = column;
        const height = this.treeHeight(startX + x, startZ + z, column);
        if (height) roots.push({ x, z, top, height });
        if (tops) tops[(x + CANOPY_RADIUS) + (CHUNK_SIZE + CANOPY_RADIUS * 2) * (z + CANOPY_RADIUS)] = top;
        if (x >= 0 && x < CHUNK_SIZE && z >= 0 && z < CHUNK_SIZE) {
          const base = cellIndex(x, 0, z);
          cells[base] = Block.BEDROCK;
          cells.fill(Block.STONE, base + 1, base + top + 1);
          // Terrain v1 keeps copper discoverable through mining, using sparse clusters near the surface.
          // Terrain v2 places copper in veins instead.
          if (!v2) for (let y = Math.max(2, top - 17); y < top - 3; y++) {
            if (hash(Math.floor((startX + x) / 2) + 17 * y, Math.floor((startZ + z) / 2), seed + 129) < 0.015) {
              cells[base + y] = Block.COPPER;
            }
          }
          if (surface !== Block.STONE) {
            cells.fill(surface === Block.SAND ? Block.SAND : Block.DIRT, base + Math.max(1, top - 2), base + top);
            cells[base + top] = surface;
          }
          if (top < seaLevel) cells.fill(Block.WATER, base + top + 1, base + seaLevel + 1);
          topY = Math.max(topY, top);
        }
      }
    }
    if (tops) this.#underground(cells, startX, startZ, tops);
    // Stamp trees after ground so leaves cannot replace terrain or water.
    for (const { x, z, top, height } of roots) {
      const crown = top + height;
      if (x >= 0 && x < CHUNK_SIZE && z >= 0 && z < CHUNK_SIZE) {
        const base = cellIndex(x, 0, z);
        cells.fill(Block.OAK_LOG, base + top + 1, base + crown + 1);
      }
      for (let y = crown - 2; y <= crown + 1; y++) {
        const radius = y >= crown ? 1 : CANOPY_RADIUS;
        for (let lz = Math.max(0, z - radius); lz <= Math.min(CHUNK_SIZE - 1, z + radius); lz++) {
          for (let lx = Math.max(0, x - radius); lx <= Math.min(CHUNK_SIZE - 1, x + radius); lx++) {
            if (Math.abs(lx - x) + Math.abs(lz - z) === 2 * radius &&
                hash(startX + lx, startZ + lz, seed + y) < 0.73) continue;
            const index = cellIndex(lx, y, lz);
            if (cells[index] === Block.AIR) cells[index] = Block.LEAVES;
          }
        }
      }
      topY = Math.max(topY, crown + 1);
    }
    // Light is filled in when the chunk is meshed, and released with the chunk.
    return { cx, cz, cells, topY, light: /** @type {Uint8Array|null} */ (null) };
  }

  /** @returns {[number, number, number]} */
  spawn() {
    const { seaLevel } = this.settings;
    // Search in expanding rings and require a dry clearing with walkable approaches.
    for (let radius = 0; ; radius += 4) {
      for (let z = -radius; z <= radius; z += 4) {
        const xStep = Math.abs(z) === radius ? 4 : radius * 2;
        for (let x = -radius; x <= radius; x += xStep) {
          const { top } = this.column(x, z);
          if (top <= seaLevel + 1 || !this.isClearing(x, z, top)) continue;
          return [x + 0.5, top + 1, z + 0.5];
        }
      }
    }
  }

  /** @param {number} x @param {number} z @param {number} top */
  isClearing(x, z, top) {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const column = this.column(x + dx, z + dz);
        if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1 &&
            (Math.abs(column.top - top) > 1 || this.open(x + dx, column.top, z + dz, column))) return false;
        if (this.treeHeight(x + dx, z + dz, column)) return false;
      }
    }
    return true;
  }
}
