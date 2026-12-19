import { describe, expect, it } from 'vitest';
import { Block, blocks } from '../src/blocks.js';
import { Item, getItem } from '../src/items.js';
import { fuels } from '../src/furnace.js';
import { recipes } from '../src/recipes.js';
import { blockDrop } from '../src/survival.js';
import { CHUNK_SIZE, HEIGHT } from '../src/settings.js';
import { LATEST_TERRAIN, Terrain, cellIndex } from '../src/terrain.js';
import { SAVE_VERSION, initialSnapshot, validateSnapshot } from '../src/save-format.js';

const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

/** FNV-1a over a chunk's cells. @param {Uint8Array} cells */
function fingerprint(cells) {
  let value = 0x811c9dc5;
  for (const cell of cells) value = Math.imul(value ^ cell, 16777619);
  return (value >>> 0).toString(16).padStart(8, '0');
}

/** Read cells across a block of generated chunks. @param {Terrain} terrain */
function sampler(terrain) {
  const chunks = new Map();
  /** @param {number} x @param {number} y @param {number} z */
  return (x, y, z) => {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const key = cx + ',' + cz;
    if (!chunks.has(key)) chunks.set(key, terrain.generate(cx, cz));
    return chunks.get(key).cells[cellIndex(x - cx * CHUNK_SIZE, y, z - cz * CHUNK_SIZE)];
  };
}

describe('terrain v1', () => {
  // Recorded from the v0.2.0 generator before terrain v2 was added. Any change here alters existing worlds.
  const recorded = {
    6138: [['f2c6cac0', 46], ['9c05aae0', 41], ['90c8f6dd', 65], ['be332b1a', 46], [12.5, 43, -7.5]],
    [-2147483648]: [['ae8ac42d', 72], ['7122676d', 92], ['cbdf1c27', 49], ['3e407a49', 69], [0.5, 64, 0.5]],
    2147483647: [['081963b5', 40], ['5e9b6ea5', 38], ['28757ffd', 100], ['7f043e60', 40], [0.5, 41, 0.5]],
    0: [['9cc8020b', 73], ['9b9a566b', 62], ['d29a5bf2', 54], ['dc14ef9e', 70], [0.5, 65, 0.5]],
  };

  it('generates the same chunks and spawns as v0.2.0', () => {
    for (const [seed, expected] of Object.entries(recorded)) {
      const terrain = new Terrain({ seed: Number(seed) }, 1);
      const chunks = [[0, 0], [-3, 5], [17, -40], [-1, -1]].map(([cx, cz]) => {
        const chunk = terrain.generate(cx, cz);
        return [fingerprint(chunk.cells), chunk.topY];
      });
      expect([...chunks, terrain.spawn()]).toEqual(expected);
    }
  });

  it('is the default and never opens caves', () => {
    const terrain = new Terrain({ seed: 6138 });
    expect(terrain.version).toBe(1);
    expect(terrain.open(0, 20, 0)).toBe(false);
    expect(() => new Terrain({}, 3)).toThrow('terrain version');
  });
});

describe('terrain v2', () => {
  const terrain = new Terrain({ seed: 0 }, 2);
  const get = sampler(terrain);
  const range = { from: -3 * CHUNK_SIZE, to: 3 * CHUNK_SIZE };

  it('is deterministic for a seed and matches single-cell queries', () => {
    const again = new Terrain({ seed: 0 }, 2);
    for (const [cx, cz] of [[0, 0], [2, -1], [-5, 4]]) {
      expect(fingerprint(again.generate(cx, cz).cells)).toBe(fingerprint(terrain.generate(cx, cz).cells));
    }
    let opened = 0;
    for (let z = range.from; z < range.to; z += 5) {
      for (let x = range.from; x < range.to; x += 3) {
        const column = terrain.column(x, z);
        for (let y = 1; y <= column.top; y += 2) {
          const open = terrain.open(x, y, z, column);
          if (open) opened++;
          expect(open).toBe(get(x, y, z) === Block.AIR);
        }
      }
    }
    expect(opened).toBeGreaterThan(100);
  });

  it('keeps the floor and bedrock, and never opens a cave into water', () => {
    let air = 0;
    let underground = 0;
    for (let z = range.from; z < range.to; z++) {
      for (let x = range.from; x < range.to; x++) {
        const { top } = terrain.column(x, z);
        expect(get(x, 0, z)).toBe(Block.BEDROCK);
        for (let y = 1; y < 4; y++) expect(get(x, y, z)).not.toBe(Block.AIR);
        for (let y = 4; y <= top; y++) {
          underground++;
          if (get(x, y, z) !== Block.AIR) continue;
          air++;
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
            expect(get(x + dx, y + dy, z + dz)).not.toBe(Block.WATER);
          }
        }
      }
    }
    expect(air / underground).toBeGreaterThan(0.02);
    expect(air / underground).toBeLessThan(0.15);
  });

  it('carves passages tall enough to walk through', () => {
    // Tunnels open at least three cells over their floor. Only cavern edges and the cells under the roof limit
    // may be lower.
    let floors = 0;
    let tall = 0;
    for (let z = range.from; z < range.to; z += 2) {
      for (let x = range.from; x < range.to; x += 2) {
        const { top } = terrain.column(x, z);
        for (let y = 5; y < top - 6; y++) {
          if (get(x, y, z) !== Block.AIR || get(x, y - 1, z) === Block.AIR) continue;
          floors++;
          if (get(x, y + 1, z) === Block.AIR && get(x, y + 2, z) === Block.AIR) tall++;
        }
      }
    }
    expect(floors).toBeGreaterThan(200);
    expect(tall / floors).toBeGreaterThan(0.9);
  });

  it('stands trees and the spawn on solid ground', () => {
    let trunks = 0;
    for (let z = range.from; z < range.to; z++) {
      for (let x = range.from; x < range.to; x++) {
        for (let y = 2; y < HEIGHT - 1; y++) {
          if (get(x, y, z) === Block.OAK_LOG && get(x, y - 1, z) !== Block.OAK_LOG) {
            trunks++;
            expect(get(x, y - 1, z)).toBe(Block.GRASS);
          }
        }
      }
    }
    expect(trunks).toBeGreaterThan(0);
    for (const seed of [0, 6138, -2147483648, 2147483647]) {
      const other = new Terrain({ seed }, 2);
      const [x, y, z] = other.spawn().map(Math.floor);
      const read = sampler(other);
      expect(blocks[read(x, y - 1, z)].solid).toBe(true);
      expect([read(x, y, z), read(x, y + 1, z)]).toEqual([Block.AIR, Block.AIR]);
    }
  });

  it('places coal and copper veins in stone, with coal shallower and more common', () => {
    /** @type {Record<number, number[]>} */
    const heights = { [Block.COAL_SEAM]: [], [Block.COPPER]: [] };
    for (let z = range.from; z < range.to; z++) {
      for (let x = range.from; x < range.to; x++) {
        const { top } = terrain.column(x, z);
        for (let y = 1; y <= top; y++) {
          const material = get(x, y, z);
          if (!(material in heights)) continue;
          heights[material].push(y);
          expect(y).toBeLessThan(top - 3);
        }
      }
    }
    const coal = heights[Block.COAL_SEAM];
    const copper = heights[Block.COPPER];
    const mean = (/** @type {number[]} */ values) => values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(coal.length).toBeGreaterThan(copper.length);
    expect(copper.length).toBeGreaterThan(36 * 15);
    expect(mean(coal)).toBeGreaterThan(mean(copper));
    expect(Math.max(...copper)).toBeLessThanOrEqual(46 + 24);
  });
});

describe('coal', () => {
  it('keeps existing IDs and appends the coal seam and coal', () => {
    expect(Block.TORCH).toBe(16);
    expect(Block.COAL_SEAM).toBe(17);
    expect(Item.COPPER_BOOTS).toBe(268);
    expect(Item.COAL).toBe(269);
    expect(blocks[Block.COAL_SEAM].drop).toBe(Item.COAL);
    expect(getItem(Item.COAL)?.name).toBe('Coal');
  });

  it('drops from a coal seam, burns as fuel and makes torches', () => {
    expect(blockDrop(Block.COAL_SEAM)).toBe(Item.COAL);
    expect(fuels.get(Item.COAL)).toBe(fuels.get(Item.CHARCOAL));
    const torch = recipes.find(entry => entry.key === 'coal-torch');
    expect(torch?.output).toEqual({ id: Block.TORCH, count: 4 });
    expect(torch?.inputs).toEqual([{ id: Item.HANDLE, count: 1 }, { id: Item.COAL, count: 1 }]);
  });
});

describe('save formats 8 and 9', () => {
  const info = { id: ID, name: 'Hollow', seed: 12, createdAt: '2026-12-19T10:00:00.000Z', lastPlayedAt: null };
  const slots = (/** @type {unknown[]} */ ...first) => [...first, ...Array(36 - first.length).fill(null)];
  const player = { feet: [0, 70, 0], yaw: 0, pitch: 0, index: 0, slots: slots(), armor: [null, null, null],
    health: 20, air: 10, food: 20, exhaustion: 0 };

  it('creates new worlds with terrain v2 and stores coal', () => {
    const snapshot = initialSnapshot(info);
    expect(snapshot).toMatchObject({ formatVersion: SAVE_VERSION, terrainVersion: LATEST_TERRAIN });
    expect(SAVE_VERSION).toBe(9);
    const save = { ...snapshot, player: { ...player, slots: slots([Item.COAL, 5], [Block.COAL_SEAM, 2]) },
      edits: [['0,0', [[1000, Block.COAL_SEAM, Block.AIR]]]] };
    expect(validateSnapshot(save, ID).player?.slots.slice(0, 2)).toEqual([[Item.COAL, 5], [Block.COAL_SEAM, 2]]);
    expect(validateSnapshot({ ...snapshot, terrainVersion: 1 }, ID).terrainVersion).toBe(1);
    // A version 8 world from milestone 6A keeps terrain v2 and its coal.
    expect(validateSnapshot({ ...save, formatVersion: 8 }, ID)).toMatchObject({ formatVersion: 9, terrainVersion: 2 });
  });

  it('keeps older worlds on terrain v1 and rejects coal in them', () => {
    const version7 = { ...initialSnapshot(info), formatVersion: 7, terrainVersion: 1, player };
    expect(validateSnapshot(version7, ID)).toMatchObject({ formatVersion: 9, terrainVersion: 1 });
    expect(() => validateSnapshot({ ...version7, terrainVersion: 2 }, ID)).toThrow('terrain version');
    expect(() => validateSnapshot({ ...version7, player: { ...player, slots: slots([Item.COAL, 1]) } }, ID)).toThrow('player state');
    expect(() => validateSnapshot({ ...version7, edits: [['0,0', [[1000, 0, Block.COAL_SEAM]]]] }, ID)).toThrow('material edit');
    expect(() => validateSnapshot({ ...version7, terrainVersion: 3 }, ID)).toThrow('terrain generator');
  });
});
