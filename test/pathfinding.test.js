import { describe, expect, it } from 'vitest';
import { Block, blocks } from '../src/blocks.js';
import { Item, getItem } from '../src/items.js';
import { recipes } from '../src/recipes.js';
import { CREATURE_STEP, Creature, Fauna, species } from '../src/creatures.js';
import { MAX_DROP, findRoute, standable } from '../src/pathfinding.js';
import { MAX_LIGHT, lightChunk, unpack } from '../src/lighting.js';
import { Terrain } from '../src/terrain.js';
import { World } from '../src/world.js';
import { SAVE_VERSION, initialSnapshot, validateSnapshot } from '../src/save-format.js';
import { texturePixels } from '../src/textures.js';

const Y = 106;
const HEIGHT = species.gloamer.height;

/** A loaded world with a stone floor under (0..31, Y, 0..31) and open air above it. */
function floor() {
  const world = new World(undefined, { renderDistance: 2, generationBudget: 25 });
  world.stream(8, 8);
  for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) world.set(x, Y - 1, z, Block.STONE);
  return world;
}

/** Fill a box of cells with a material. @param {World} world @param {number[]} min @param {number[]} max @param {number} material */
function fill(world, [x0, y0, z0], [x1, y1, z1], material = Block.STONE) {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) world.set(x, y, z, material);
}

/** Check that each step of a route is one a body can take. @param {World} world @param {import('../src/world.js').Vec3[]} points @param {number[]} from */
function walkable(world, points, from) {
  let [px, py, pz] = from;
  for (const [x, y, z] of points) {
    const cell = [Math.floor(x), y, Math.floor(z)];
    expect(standable(world, cell[0], cell[1], cell[2], 2)).toBe(true);
    expect(Math.max(Math.abs(cell[0] - Math.floor(px)), Math.abs(cell[2] - Math.floor(pz)))).toBe(1);
    expect(y - py).toBeLessThanOrEqual(1);
    expect(py - y).toBeLessThanOrEqual(MAX_DROP);
    [px, py, pz] = [x, y, z];
  }
}

describe('routes', () => {
  it('go around a wall through its gap', () => {
    const world = floor();
    fill(world, [10, Y, 2], [10, Y + 3, 20]);
    const route = findRoute(world, [6.5, Y, 8.5], [14.5, Y, 8.5], HEIGHT);
    expect(route?.complete).toBe(true);
    walkable(world, route?.points ?? [], [6.5, Y, 8.5]);
    // The wall runs from z 2 to 20, so the route passes one of its ends.
    expect(route?.points.some(([x, , z]) => Math.floor(x) === 10 && (z < 2 || z > 21))).toBe(true);
  });

  it('climb one block, but not two', () => {
    const world = floor();
    fill(world, [0, Y, 12], [31, Y, 31]);
    const up = findRoute(world, [8.5, Y, 6.5], [8.5, Y + 1, 16.5], HEIGHT);
    expect(up?.complete).toBe(true);
    walkable(world, up?.points ?? [], [8.5, Y, 6.5]);
    fill(world, [0, Y + 1, 12], [31, Y + 1, 31]);
    const wall = findRoute(world, [8.5, Y, 6.5], [8.5, Y + 2, 16.5], HEIGHT);
    expect(wall?.complete).toBe(false);
    // It stops at the foot of the wall, the reachable cell nearest the goal.
    expect(wall?.points.at(-1)).toEqual([8.5, Y, 11.5]);
  });

  it('take drops of up to three blocks, and not deeper', () => {
    const world = floor();
    fill(world, [0, Y, 0], [31, Y + 2, 11]);
    const down = findRoute(world, [8.5, Y + 3, 6.5], [8.5, Y, 16.5], HEIGHT);
    expect(down?.complete).toBe(true);
    walkable(world, down?.points ?? [], [8.5, Y + 3, 6.5]);
    fill(world, [0, Y + 3, 0], [31, Y + 3, 11]);
    expect(findRoute(world, [8.5, Y + 4, 6.5], [8.5, Y, 16.5], HEIGHT)?.complete).toBe(false);
  });

  it('need headroom for the body', () => {
    const world = floor();
    // A wall with a one-block-high hole at its foot.
    fill(world, [0, Y, 10], [31, Y + 3, 10]);
    world.set(8, Y, 10, Block.AIR);
    expect(findRoute(world, [8.5, Y, 6.5], [8.5, Y, 14.5], HEIGHT)?.complete).toBe(false);
    world.set(8, Y + 1, 10, Block.AIR);
    expect(findRoute(world, [8.5, Y, 6.5], [8.5, Y, 14.5], HEIGHT)?.complete).toBe(true);
  });

  it('stay on loaded terrain and within their budget', () => {
    const world = floor();
    // Chunks beyond x 47 are not loaded at render distance 2 around chunk 0. The floor runs to that edge.
    fill(world, [32, Y - 1, 0], [47, Y - 1, 31]);
    const far = findRoute(world, [40.5, Y, 8.5], [70.5, Y, 8.5], HEIGHT, { range: 40 });
    for (const [x, , z] of far?.points ?? []) expect(world.isLoaded(x, z)).toBe(true);
    expect(far?.complete).toBe(false);
    const small = findRoute(world, [2.5, Y, 2.5], [28.5, Y, 28.5], HEIGHT, { nodes: 12 });
    expect(small?.expanded).toBeLessThanOrEqual(12);
    expect(small?.complete).toBe(false);
  });

  it('find their way along a terrain v2 cave', () => {
    // A tunnel at height 12 under seed 0, measured from the generator.
    const world = new World(new Terrain({ seed: 0 }, 2), { renderDistance: 2, generationBudget: 25 });
    world.stream(-6, -30);
    const route = findRoute(world, [-6.5, 12, -29.5], [2.5, 12, -29.5], HEIGHT);
    expect(route?.complete).toBe(true);
    walkable(world, route?.points ?? [], [-6.5, 12, -29.5]);
  });
});

describe('gloamer chase', () => {
  it('reaches and strikes a player behind a wall', () => {
    const world = floor();
    for (const chunk of world.chunks.values()) lightChunk(world, chunk);
    fill(world, [10, Y, 2], [10, Y + 3, 14]);
    const fauna = new Fauna({ cap: 0, hostileCap: 0 });
    const hunter = new Creature(1, species.gloamer, [6.5, Y, 8.5], 0);
    fauna.creatures = [hunter];
    const player = /** @type {import('../src/world.js').Vec3} */ ([13.5, Y, 8.5]);
    let damage = 0;
    for (let tick = 0; tick < 10 / CREATURE_STEP; tick++) damage += fauna.update(world, player, CREATURE_STEP, { hostiles: true, daylight: 0 });
    expect(damage).toBeGreaterThan(0);
    expect(Math.hypot(hunter.feet[0] - player[0], hunter.feet[2] - player[2])).toBeLessThan(1.5);
  });

  it('follows a winding terrain v2 cave down to strike the player from below', () => {
    // Under seed 0 these cells are 9.5 blocks apart in rock, and the planned walk takes 28 steps through a lower passage.
    const world = new World(new Terrain({ seed: 0 }, 2), { renderDistance: 2, generationBudget: 25 });
    world.stream(-36, -48);
    for (const chunk of world.chunks.values()) lightChunk(world, chunk);
    const player = /** @type {import('../src/world.js').Vec3} */ ([-30.5, 12, -46.5]);
    const route = findRoute(world, [-39.5, 12, -49.5], player, HEIGHT);
    expect(route?.complete).toBe(true);
    expect(route?.points.length).toBeGreaterThan(20);
    const fauna = new Fauna({ cap: 0, hostileCap: 0 });
    const hunter = new Creature(1, species.gloamer, [-39.5, 12, -49.5], 0);
    fauna.creatures = [hunter];
    let damage = 0;
    let deepest = 12;
    for (let tick = 0; tick < 30 / CREATURE_STEP && !damage; tick++) {
      damage += fauna.update(world, player, CREATURE_STEP, { hostiles: true, daylight: 1 });
      deepest = Math.min(deepest, hunter.feet[1]);
    }
    expect(damage).toBeGreaterThan(0);
    // It went down into the lower passage instead of waiting at the start, which is walled off from the player.
    expect(deepest).toBeLessThan(11.5);
  });

  it('waits at the nearest point when the player is out of reach, and forgets its route when the chase ends', () => {
    const world = floor();
    fill(world, [12, Y, 0], [31, Y + 2, 31]);
    const fauna = new Fauna({ cap: 0, hostileCap: 0 });
    const hunter = new Creature(1, species.gloamer, [6.5, Y, 8.5], 0);
    fauna.creatures = [hunter];
    const player = /** @type {import('../src/world.js').Vec3} */ ([14.5, Y + 3, 8.5]);
    for (let tick = 0; tick < 8 / CREATURE_STEP; tick++) fauna.update(world, player, CREATURE_STEP, { hostiles: true, daylight: 0 });
    expect(hunter.feet[0]).toBeGreaterThan(10.5);
    expect(hunter.feet[0]).toBeLessThan(11.75);
    expect(hunter.route).not.toBeNull();
    fauna.update(world, [40, Y, 40], CREATURE_STEP, { hostiles: true, daylight: 0 });
    expect(hunter.route).toBeNull();
  });

  it('plans a limited number of routes per update', () => {
    const world = floor();
    const fauna = new Fauna({ cap: 0, hostileCap: 0, routesPerUpdate: 1 });
    let plans = 0;
    const plan = fauna.plan.bind(fauna);
    fauna.plan = (...args) => { plans++; return plan(...args); };
    fauna.creatures = [0, 1, 2, 3].map(id => new Creature(id, species.gloamer, [4.5 + id * 2, Y, 4.5], 0));
    fauna.update(world, [8.5, Y, 12.5], CREATURE_STEP, { hostiles: true, daylight: 0 });
    expect(plans).toBe(1);
    for (let tick = 0; tick < 3; tick++) fauna.update(world, [8.5, Y, 12.5], CREATURE_STEP, { hostiles: true, daylight: 0 });
    expect(plans).toBe(4);
    expect(fauna.creatures.every(creature => creature.route !== null)).toBe(true);
  });
});

describe('the gloamer reward', () => {
  it('appends the gloam shard and lantern', () => {
    expect(Block.COAL_SEAM).toBe(17);
    expect(Block.GLOAM_LANTERN).toBe(18);
    expect(Item.COAL).toBe(269);
    expect(Item.GLOAM_SHARD).toBe(270);
    expect(getItem(Item.GLOAM_SHARD)?.name).toBe('Gloam shard');
    expect(blocks[Block.GLOAM_LANTERN]).toMatchObject({ solid: true, light: MAX_LIGHT });
    for (const tile of ['gloamLantern', 'gloamShard']) expect(texturePixels(tile).length).toBe(16 * 16 * 4);
  });

  it('drops from a defeated gloamer and crafts into a lantern', () => {
    const fauna = new Fauna({ cap: 0, hostileCap: 0 }, () => 0.99);
    const gloamer = new Creature(1, species.gloamer, [4.5, Y, 4.5], 0);
    fauna.creatures = [gloamer];
    expect(fauna.strike(gloamer, 99, [2, Y, 2])).toEqual({ defeated: true, drop: { id: Item.GLOAM_SHARD, count: 2 } });
    const lantern = recipes.find(entry => entry.key === 'gloam-lantern');
    expect(lantern).toMatchObject({ output: { id: Block.GLOAM_LANTERN, count: 1 }, workbench: true });
    expect(lantern?.inputs).toEqual([{ id: Item.GLOAM_SHARD, count: 2 }, { id: Block.GLASS, count: 1 }]);
  });

  it('lights a sealed room fully', () => {
    const world = floor();
    fill(world, [3, Y, 3], [9, Y + 4, 9]);
    fill(world, [4, Y, 4], [8, Y + 3, 8], Block.AIR);
    world.set(6, Y, 6, Block.GLOAM_LANTERN);
    for (const chunk of world.chunks.values()) lightChunk(world, chunk);
    expect(unpack(/** @type {number} */ (world.lightAt(6, Y, 6)))).toEqual({ sky: 0, block: MAX_LIGHT });
    expect(unpack(/** @type {number} */ (world.lightAt(7, Y, 6))).block).toBe(MAX_LIGHT - 1);
  });

  it('is saved in format 9, and not accepted in older saves', () => {
    const info = { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', name: 'Glow', seed: 3, createdAt: '2026-12-19T11:00:00.000Z', lastPlayedAt: null };
    const slots = (/** @type {unknown[]} */ ...first) => [...first, ...Array(36 - first.length).fill(null)];
    const player = { feet: [0, 70, 0], yaw: 0, pitch: 0, index: 0, slots: slots([Item.GLOAM_SHARD, 3], [Block.GLOAM_LANTERN, 1]),
      armor: [null, null, null], health: 20, air: 10, food: 20, exhaustion: 0 };
    const save = { ...initialSnapshot(info), player, edits: [['0,0', [[1000, 0, Block.GLOAM_LANTERN]]]] };
    expect(SAVE_VERSION).toBe(9);
    expect(validateSnapshot(save, info.id).player?.slots[0]).toEqual([Item.GLOAM_SHARD, 3]);
    expect(() => validateSnapshot({ ...save, formatVersion: 8 }, info.id)).toThrow('player state');
    expect(() => validateSnapshot({ ...save, formatVersion: 8, player: { ...player, slots: slots() } }, info.id)).toThrow('material edit');
  });
});
