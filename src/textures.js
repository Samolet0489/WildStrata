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

/** @param {number} x @param {number} y @returns {Pixel} */
function plank(x, y) {
  return patterns.planks(x, y);
}

/** Workbench top: a dark timber frame around planks, with a lighter square inlay for work. */
patterns.workbenchTop = (x, y) => {
  const edge = Math.min(x, y, 15 - x, 15 - y);
  if (edge === 0) return [74, 50, 31];
  if (edge === 1) return [104, 72, 44];
  if (edge >= 4 && edge <= 5 && (x === 4 || y === 4 || x === 11 || y === 11)) return [205, 168, 112];
  return plank(x, y);
};

/** Workbench side: a planked top rail over two legs, with a shelf between them. */
patterns.workbenchSide = (x, y) => {
  if (y === 0) return [74, 50, 31];
  if (y <= 4) return plank(x, y);
  if (y === 5) return [92, 63, 39];
  const leg = x <= 2 || x >= 13;
  if (leg) return x === 2 || x === 13 ? [88, 60, 37] : [118, 82, 51];
  if (y === 11) return [150, 108, 66];
  if (y === 12) return [96, 66, 41];
  return y < 11 ? [52, 38, 27] : [43, 32, 23];
};

/**
 * Item icons on a transparent tile: a handle runs from the lower left, and picks add a
 * two-pixel head across its upper end. @param {Pixel} head @param {Pixel} edge
 */
function pickIcon(head, edge) {
  /** @param {number} x @param {number} y @returns {Pixel} */
  return (x, y) => {
    const across = x - y;
    if (across >= 3 && across <= 4 && x >= 5 && x <= 14 && y >= 1 && y <= 10) {
      const tip = x <= 6 || x >= 13;
      return across === 4 && !tip ? edge : head;
    }
    const along = x + y;
    if (along >= 16 && along <= 17 && x >= 2 && x <= 10) return along === 17 ? [96, 66, 39] : [139, 99, 59];
    return [0, 0, 0, 0];
  };
}

patterns.handle = (x, y) => {
  const along = x + y;
  if (along >= 15 && along <= 16 && x >= 3 && x <= 12) return along === 16 ? [104, 72, 43] : [158, 114, 68];
  return [0, 0, 0, 0];
};
patterns.timberPick = pickIcon([190, 146, 90], [128, 92, 54]);
patterns.stonePick = pickIcon([150, 155, 158], [96, 100, 104]);
patterns.copperPick = pickIcon([206, 128, 86], [146, 84, 58]);

/** Two dark eyes with a light glint, shared by the creature faces. @param {number} x @param {number} y */
function eye(x, y) {
  const left = x >= 3 && x <= 4;
  const right = x >= 11 && x <= 12;
  if ((!left && !right) || y < 5 || y > 6) return null;
  return (x === 3 || x === 11) && y === 5 ? /** @type {Pixel} */ ([236, 232, 218]) : /** @type {Pixel} */ ([24, 20, 18]);
}

/** Mossback hide: long, streaked brown fur. */
patterns.mossbackHide = (x, y) => {
  const strand = grain(x, y >> 2) % 7;
  const n = strand < 2 ? 88 : strand > 5 ? 128 : 108;
  return [n, n - 26, n - 48];
};
/** Mossback back: a mat of moss growing through the fur. */
patterns.mossbackBack = (x, y) => {
  const patch = grain(x >> 1, y >> 1);
  if (patch < 16) return [104, 80, 54];
  return patch > 80 ? [128, 150, 74] : patch > 45 ? [98, 124, 60] : [80, 104, 50];
};
/** Mossback face: a mossy brow, two eyes and a pale snout with nostrils. */
patterns.mossbackFace = (x, y) => {
  if (y <= 2) return patterns.mossbackBack(x, y);
  const eyes = eye(x, y);
  if (eyes) return eyes;
  if (y >= 9 && y <= 14 && x >= 4 && x <= 11) {
    if (y === 11 && (x === 6 || x === 9)) return [58, 40, 32];
    return [168, 134, 102];
  }
  return patterns.mossbackHide(x, y);
};
/** Mossback legs: dark fur over flat hooves. */
patterns.mossbackLeg = (x, y) => {
  if (y >= 13) return [46, 38, 32];
  const n = 72 + grain(x, y >> 2) % 3 * 8;
  return [n, n - 20, n - 34];
};
/** Pebblefowl feathers: grey and tan speckles, like a gravel bank. */
patterns.fowlFeather = (x, y) => {
  const speck = grain(x, y);
  if (speck < 14) return [98, 92, 82];
  if (speck > 86) return [204, 196, 178];
  const n = 146 + grain(x >> 1, y >> 1) % 4 * 6;
  return [n, n - 8, n - 24];
};
/** Pebblefowl face: a pale band across two eyes. */
patterns.fowlFace = (x, y) => {
  const eyes = eye(x, y);
  if (eyes) return eyes;
  if (y >= 4 && y <= 7) return [224, 216, 194];
  return patterns.fowlFeather(x, y);
};
/** Pebblefowl beak and legs: bright orange. */
patterns.fowlLeg = (x, y) => (grain(x, y) > 80 ? [196, 120, 44] : [226, 150, 62]);

/** Wild berries: a cluster of dark red berries under a leaf. */
patterns.berries = (x, y) => {
  if (y <= 4 && x >= 6 && x <= 11 && Math.abs(x - 8.5 - (4 - y) * 0.5) <= 2 - y * 0.3) return [82, 128, 64];
  for (const [cx, cy] of [[5.5, 9], [10.5, 8.5], [8, 12.5]]) {
    const distance = Math.hypot(x - cx, y - cy);
    if (distance <= 2.7) {
      if (Math.hypot(x - cx + 1, y - cy + 1) <= 0.8) return [236, 150, 170];
      return distance > 2 ? [96, 22, 46] : [164, 38, 72];
    }
  }
  return [0, 0, 0, 0];
};

/** A cut of meat along the diagonal, with a bone end at the upper right. @param {Pixel} flesh @param {Pixel} rim @param {number} size */
function meatIcon(flesh, rim, size) {
  /** @param {number} x @param {number} y @returns {Pixel} */
  return (x, y) => {
    const along = (x - y) / Math.SQRT2;
    const across = (x + y - 15) / Math.SQRT2;
    if (along > 3 && along <= 8 && Math.abs(across) <= 1) return [234, 228, 210];
    if (along > 7 && along <= 9 && Math.abs(across) <= 2) return [214, 206, 186];
    const shape = (along + 2) ** 2 / (size * size) + across ** 2 / ((size * 0.62) ** 2);
    if (shape <= 1) return shape > 0.7 ? rim : grain(x, y) > 82 ? [236, 206, 196] : flesh;
    return [0, 0, 0, 0];
  };
}
patterns.rawHaunch = meatIcon([196, 84, 86], [150, 56, 60], 6.5);
patterns.rawFowl = meatIcon([226, 156, 144], [186, 114, 104], 5.2);
patterns.roastHaunch = meatIcon([156, 88, 44], [104, 56, 28], 6.5);
patterns.roastFowl = meatIcon([202, 132, 70], [148, 88, 44], 5.2);

/** Furnace side: a cobblestone body with an arched fire mouth and embers on its floor. */
patterns.furnaceSide = (x, y) => {
  const inside = x >= 4 && x <= 11 && y >= 7 && y <= 13 && !(y === 7 && (x === 4 || x === 11));
  if (inside) {
    if (y >= 12) return grain(x, y) > 50 ? [236, 132, 48] : [178, 70, 30];
    return y === 11 && grain(x, 3) > 70 ? [120, 46, 22] : [30, 24, 22];
  }
  if (y === 14 && x >= 3 && x <= 12) return [84, 88, 86];
  return patterns.cobble(x, y);
};
/** Furnace top: cobblestone around a sooty flue. */
patterns.furnaceTop = (x, y) => {
  if (x >= 5 && x <= 10 && y >= 5 && y <= 10) return x === 5 || y === 5 || x === 10 || y === 10 ? [60, 58, 56] : [26, 22, 20];
  return patterns.cobble(x, y);
};

/** Torch: a wooden stick with a glowing head, on a clear background. */
patterns.torch = (x, y) => {
  if (x < 7 || x > 8) return [0, 0, 0, 0];
  if (y <= 1) return x === 7 ? [255, 238, 150] : [255, 214, 110];
  if (y <= 3) return [246, 158, 58];
  if (y === 4) return [120, 70, 34];
  return x === 7 ? [138, 98, 58] : [112, 78, 46];
};
/** Charcoal: a dark, cracked lump. */
patterns.charcoal = (x, y) => {
  const shape = ((x - 7.5) / 6) ** 2 + ((y - 8.5) / 5) ** 2;
  if (shape > 1) return [0, 0, 0, 0];
  if (shape > 0.72) return [28, 26, 26];
  const n = grain(x, y);
  return n > 86 ? [92, 86, 82] : (x + y * 2) % 7 === 0 ? [22, 20, 20] : [52, 48, 46];
};

/** Coal seam: stone with dark, glossy lumps of coal. */
patterns.coalSeam = (x, y) => {
  const lump = grain(x >> 2, y >> 2) % 3 === 0 && Math.hypot((x % 4) - 1.5, (y % 4) - 1.5) < 1.9;
  if (!lump) return patterns.stone(x, y);
  return grain(x, y) > 84 ? [96, 96, 104] : [34, 33, 36];
};
/** Coal: a dark, angular lump with a cool sheen, set apart from the warmer charcoal. */
patterns.coal = (x, y) => {
  const edge = Math.abs(x - 7.5) + Math.abs(y - 8) * 1.15;
  if (edge > 7) return [0, 0, 0, 0];
  if (edge > 5.9) return [18, 18, 22];
  if (x + y < 11 && grain(x, y) > 40) return [112, 116, 128];
  return grain(x, y) > 82 ? [70, 72, 80] : [38, 38, 44];
};

/** Gloam lantern: a dark iron frame around a pale, glowing violet core. */
patterns.gloamLantern = (x, y) => {
  const edge = Math.min(x, y, 15 - x, 15 - y);
  if (edge === 0) return [36, 32, 44];
  if (edge === 1 || x === 7 || x === 8) return grain(x, y) > 70 ? [70, 64, 82] : [52, 48, 62];
  const glow = 1 - Math.hypot(x - 7.5, y - 7.5) / 9;
  const n = grain(x, y) % 12;
  return [Math.round(196 + 50 * glow) + n, Math.round(176 + 60 * glow) + n, 250];
};
/** Gloam shard: a slim crystal of pale violet light. */
patterns.gloamShard = (x, y) => {
  const across = Math.abs((x - 7.5) + (y - 8) * 0.35);
  if (y < 2 || y > 14 || across > 3.2 - Math.abs(y - 8) * 0.38) return [0, 0, 0, 0];
  if (across > 2.2 - Math.abs(y - 8) * 0.3) return [118, 96, 170];
  return x < 8 ? [242, 232, 255] : [198, 178, 246];
};

/** Copper armor icons share a metal ramp with a bright upper edge. @param {(x:number, y:number) => boolean} inside */
function copperIcon(inside) {
  /** @param {number} x @param {number} y @returns {Pixel} */
  return (x, y) => {
    if (!inside(x, y)) return [0, 0, 0, 0];
    const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
    if (edge) return [112, 62, 42];
    if (!inside(x, y - 2)) return [232, 156, 110];
    return grain(x, y) > 78 ? [204, 124, 84] : [182, 104, 70];
  };
}
/** A rounded cap with a nose guard. */
patterns.copperHelm = copperIcon((x, y) => (y >= 3 && y <= 10 && Math.hypot(x - 7.5, (y - 9) * 1.2) <= 6.5) ||
  (x >= 7 && x <= 8 && y >= 10 && y <= 13));
/** A tunic of mail with short sleeves. */
patterns.copperMail = copperIcon((x, y) => (y >= 2 && y <= 13 && x >= 4 && x <= 11 && !(y <= 3 && x >= 6 && x <= 9)) ||
  (y >= 2 && y <= 6 && x >= 1 && x <= 14));
/** A pair of boots. */
patterns.copperBoots = copperIcon((x, y) => (y >= 5 && y <= 12 && ((x >= 2 && x <= 5) || (x >= 10 && x <= 13))) ||
  (y >= 10 && y <= 12 && ((x >= 0 && x <= 5) || (x >= 10 && x <= 15))));

/** Gloamer hide: dusky slate with faint violet mottling. */
patterns.gloamerHide = (x, y) => {
  const patch = grain(x >> 1, y >> 2);
  if (patch > 84) return [62, 50, 78];
  const n = 38 + (grain(x, y) % 9);
  return [n, n + 2, n + 10];
};
/** Gloamer face: the hide, with two pale, glowing eyes and a thin mouth. */
patterns.gloamerFace = (x, y) => {
  if (y >= 5 && y <= 7 && ((x >= 3 && x <= 5) || (x >= 10 && x <= 12))) return y === 6 ? [228, 250, 236] : [150, 226, 206];
  if (y === 11 && x >= 5 && x <= 10) return [22, 18, 28];
  return patterns.gloamerHide(x, y);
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
