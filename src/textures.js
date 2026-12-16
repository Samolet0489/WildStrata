export const TILE_SIZE = 16;
const STRIDE = TILE_SIZE + 2;
const COLUMNS = 4;

/** Deterministic integer grain used by the texture patterns. */
/** @param {number} x @param {number} y */
function grain(x, y) {
  const bits = Math.imul(x + 73, 0x45d9f3b) ^ Math.imul(y + 23, 0x27d4eb2d);
  return ((bits ^ (bits >>> 15)) >>> 0) % 101;
}

/** @typedef {[number, number, number, number?]} Pixel */
/** @param {number} x @param {number} y @returns {Pixel} */
function dirt(x, y) {
  const speck = grain(x, y);
  return speck < 13 ? [104, 74, 52] : speck > 81 ? [143, 107, 74] : [124, 88, 61];
}

/** @param {number} x @param {number} y @returns {Pixel} */
function grass(x, y) {
  const patch = grain(x >> 1, y >> 1);
  const shade = patch < 30 ? -8 : patch > 75 ? 7 : 0;
  const fleck = grain(x, y) > 83 ? 6 : 0;
  return [104 + shade + fleck, 137 + shade + fleck, 70 + shade];
}

/** @type {Record<string, (x:number, y:number) => Pixel>} */
const patterns = {
  grass,
  grassSide: (x, y) => y < 3 + (grain(x >> 1, 7) % 4) ?
    grass(x, y + 3) : dirt(x, y),
  dirt,
  stone: (x, y) => {
    const n = 119 + (grain(x >> 1, y >> 1) % 5) * 5 + (grain(x, y) % 4);
    return [n, n + 4, n + 8];
  },
  sand: (x, y) => {
    const n = grain(x, y) % 13;
    return [205 + n, 181 + n, 130 + n];
  },
  copper: (x, y) => {
    const seam = (x + 2 * y + 4 * (x >> 2)) % 13 < 3;
    return seam ? [121, 153, 124] : grain(x, y) > 55 ? [183, 113, 80] : [163, 93, 68];
  },
  cobble: (x, y) => {
    const row = y >> 2;
    const offset = (x + row * 3) % 8;
    if (y % 4 === 0 || offset === 0) return [80, 85, 82];
    const n = 110 + (grain(row, (x + row * 3) >> 3) % 5) * 6 + (y % 4 === 1 ? 9 : 0);
    return [n, n + 4, n + 1];
  },
  bark: (x, y) => {
    const stripe = (x + (grain(x >> 2, y >> 2) % 2)) % 5;
    const n = stripe === 0 ? 76 : stripe === 1 ? 103 : 126;
    return [n, n - 29, n - 52];
  },
  rings: (x, y) => {
    const edge = Math.min(x, y, 15 - x, 15 - y);
    if (edge <= 1) return [104, 77, 53];
    const ring = Math.round(Math.hypot(x - 7.5, (y - 7.5) * 0.92));
    return ring % 3 === 0 ? [153, 110, 65] : [192, 150, 94];
  },
  planks: (x, y) => {
    const row = y >> 2;
    const n = y % 4 === 0 || (x + row * 5) % 16 === 0 ? 120 :
      163 + (grain(row, 2) % 5) * 4 + (grain(x >> 2, y) % 5);
    return [n, n - 35, n - 71];
  },
  leaves: (x, y) => {
    const patch = grain(x >> 1, y >> 1);
    if (patch < 18) return [0, 0, 0, 0];
    return patch < 47 ? [68, 103, 60] : patch > 77 ? [106, 139, 77] : [82, 119, 65];
  },
  bricks: (x, y) => {
    const row = y >> 2;
    const adjustedX = x + (row % 2) * 4;
    if (y % 4 === 0 || adjustedX % 8 === 0) return [156, 142, 124];
    const n = 124 + (grain(adjustedX >> 3, row) % 6) * 6 + (y % 4 === 1 ? 11 : 0);
    return [n, n - 53, n - 63];
  },
  glass: (x, y) => {
    if (x === 0 || y === 0 || x === 15 || y === 15) return [161, 202, 205, 198];
    if (x + y === 8 || (x + y === 11 && x < 7)) return [221, 245, 239, 155];
    return [174, 218, 226, 40];
  },
  bedrock: (x, y) => {
    const n = 45 + grain(x >> 1, y >> 1) % 29 + grain(x, y) % 12;
    return [n, n + 3, n + 5];
  },
  water: (x, y) => {
    const ripple = (y * 3 + (x >> 2) + grain(x >> 2, y >> 1) % 3) % 11 === 0;
    return ripple ? [74, 148, 174, 174] : [44, 116, 151, 177];
  },
  waterSide: (x, y) => {
    const n = grain(x >> 1, y >> 1) % 12;
    return [36 + n, 98 + n, 137 + n, 183];
  },
};

/** Grow deterministic crack paths from the tile center. Each later stage extends the earlier paths. */
function crackMasks(stages = 4) {
  /** @type {Set<number>[]} */
  const masks = [];
  const walkers = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]].map(([dx, dy]) => ({ x: 7, y: 8, dx, dy }));
  const reached = new Set();
  for (let stage = 0; stage < stages; stage++) {
    for (let move = 0; move < 3 + stage; move++) {
      walkers.forEach((walker, index) => {
        if (stage < 1 && index > 3) return;
        const turn = grain(walker.x * 3 + index, walker.y + stage * 5) % 5;
        const x = walker.x + walker.dx + (turn === 0 ? walker.dy : 0);
        const y = walker.y + walker.dy + (turn === 1 ? walker.dx : 0);
        if (x < 0 || y < 0 || x >= TILE_SIZE || y >= TILE_SIZE) return;
        walker.x = x;
        walker.y = y;
        reached.add(x + y * TILE_SIZE);
      });
    }
    masks.push(new Set(reached));
  }
  return masks;
}

crackMasks().forEach((mask, stage) => {
  patterns['crack' + stage] = (x, y) => mask.has(x + y * TILE_SIZE) ? [28, 25, 22, 215] : [0, 0, 0, 0];
});

const names = Object.keys(patterns);
export const ATLAS_WIDTH = COLUMNS * STRIDE;
export const ATLAS_HEIGHT = Math.ceil(names.length / COLUMNS) * STRIDE;

/** @param {string} name */
export function texturePixels(name) {
  const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  const pattern = patterns[name];
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const [r, g, b, alpha = 255] = pattern(x, y);
      data.set([r, g, b, alpha], (x + y * TILE_SIZE) * 4);
    }
  }
  return data;
}

export function buildAtlas() {
  const atlas = new Uint8Array(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
  names.forEach((name, index) => {
    const pixels = texturePixels(name);
    const startX = (index % COLUMNS) * STRIDE;
    const startY = Math.floor(index / COLUMNS) * STRIDE;
    for (let y = 0; y < STRIDE; y++) {
      for (let x = 0; x < STRIDE; x++) {
        const sourceX = Math.min(TILE_SIZE - 1, Math.max(0, x - 1));
        const sourceY = Math.min(TILE_SIZE - 1, Math.max(0, y - 1));
        const source = (sourceX + sourceY * TILE_SIZE) * 4;
        atlas.set(pixels.subarray(source, source + 4), (startX + x + (startY + y) * ATLAS_WIDTH) * 4);
      }
    }
  });
  return atlas;
}

export const textureUVs = Object.fromEntries(names.map((name, index) => {
  const x = (index % COLUMNS) * STRIDE + 1;
  const y = Math.floor(index / COLUMNS) * STRIDE + 1;
  const left = x / ATLAS_WIDTH;
  const right = (x + TILE_SIZE) / ATLAS_WIDTH;
  const top = y / ATLAS_HEIGHT;
  const bottom = (y + TILE_SIZE) / ATLAS_HEIGHT;
  return [name, [[left, bottom], [left, top], [right, top], [right, bottom]]];
}));
