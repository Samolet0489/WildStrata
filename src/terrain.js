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

/** @param {number} x @param {number} y @param {number} z */
export function cellIndex(x, y, z) {
  return y + HEIGHT * (x + CHUNK_SIZE * z);
}

const CANOPY_RADIUS = 2;

export class Terrain {
  /** @param {Partial<typeof terrainDefaults>} options */
  constructor(options = {}) {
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
    return 4 + Math.floor(hash(x, z, seed + 107) * 3);
  }

  /** @param {number} cx @param {number} cz */
  generate(cx, cz) {
    const cells = new Uint8Array(CHUNK_SIZE ** 2 * HEIGHT);
    const { seaLevel, seed } = this.settings;
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;
    let topY = seaLevel;
    const roots = [];
    // Include roots outside the chunk, then clip every structure write to this chunk.
    for (let z = -CANOPY_RADIUS; z < CHUNK_SIZE + CANOPY_RADIUS; z++) {
      for (let x = -CANOPY_RADIUS; x < CHUNK_SIZE + CANOPY_RADIUS; x++) {
        const column = this.column(startX + x, startZ + z);
        const { top, surface } = column;
        const height = this.treeHeight(startX + x, startZ + z, column);
        if (height) roots.push({ x, z, top, height });
        if (x >= 0 && x < CHUNK_SIZE && z >= 0 && z < CHUNK_SIZE) {
          const base = cellIndex(x, 0, z);
          cells[base] = Block.BEDROCK;
          cells.fill(Block.STONE, base + 1, base + top + 1);
          // Keep copper discoverable through mining, using sparse clusters near the surface.
          for (let y = Math.max(2, top - 17); y < top - 3; y++) {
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
        if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1 && Math.abs(column.top - top) > 1) return false;
        if (this.treeHeight(x + dx, z + dz, column)) return false;
      }
    }
    return true;
  }
}
