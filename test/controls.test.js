import { describe, expect, it } from 'vitest';
import { Block } from '../src/blocks.js';
import { Item } from '../src/items.js';
import { Inventory } from '../src/inventory.js';
import { CROUCH_EYE, EYE, Player } from '../src/player.js';
import { DESPAWN_TIME, Drops, MAX_DROPS, THROW_DELAY } from '../src/drops.js';
import { buildDropMeshes } from '../src/item-models.js';
import { initialSnapshot, validateSnapshot } from '../src/save-format.js';
import { World } from '../src/world.js';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const TEST_Y = 106;
const STEP = 1 / 120;

function loadedWorld() {
  const world = new World(undefined, { renderDistance: 2, generationBudget: 25 });
  world.stream(8, 8);
  return world;
}

/** A stone floor of one row at TEST_Y - 1 from x 4 to x 12, at z 8, with open air around it. */
function ledgeWorld() {
  const world = loadedWorld();
  for (let x = 0; x < 20; x++) {
    for (let z = 4; z < 13; z++) {
      for (let y = TEST_Y - 6; y < TEST_Y + 4; y++) world.set(x, y, z, Block.AIR);
    }
  }
  for (let x = 4; x <= 12; x++) world.set(x, TEST_Y - 1, 8, Block.STONE);
  return world;
}

/** @param {World} world @param {Player} player @param {string[]} held @param {number} ticks @param {boolean} crouch */
function walk(world, player, held, ticks, crouch = false, sprint = false) {
  const keys = new Set(held);
  for (let tick = 0; tick < ticks; tick++) player.step(world, keys, STEP, false, sprint, crouch);
}

describe('crouching', () => {
  it('lowers the view and slows walking', () => {
    const world = ledgeWorld();
    const standing = new Player(world);
    standing.feet = [5.5, TEST_Y, 8.5];
    standing.yaw = Math.PI / 2;
    walk(world, standing, [], 2);
    const crouching = new Player(world);
    crouching.feet = [5.5, TEST_Y, 8.5];
    crouching.yaw = Math.PI / 2;
    walk(world, crouching, [], 2, true);
    expect(crouching.eye[1] - crouching.feet[1]).toBeCloseTo(CROUCH_EYE);
    expect(standing.eye[1] - standing.feet[1]).toBeCloseTo(EYE);
    walk(world, standing, ['KeyW'], 60);
    walk(world, crouching, ['KeyW'], 60, true);
    expect(crouching.feet[0] - 5.5).toBeGreaterThan(0.4);
    expect(crouching.feet[0] - 5.5).toBeLessThan((standing.feet[0] - 5.5) / 2);
  });

  it('keeps the player on a ledge, but not while standing', () => {
    const world = ledgeWorld();
    const player = new Player(world);
    player.feet = [10.5, TEST_Y, 8.5];
    player.yaw = Math.PI / 2;
    walk(world, player, [], 2, true);
    expect(player.grounded).toBe(true);
    // Walk east off the end of the row, then sideways off its edge.
    walk(world, player, ['KeyW'], 600, true);
    expect(player.feet[1]).toBeCloseTo(TEST_Y);
    expect(player.feet[0]).toBeLessThan(13 + 0.3);
    expect(player.feet[0]).toBeGreaterThan(12.5);
    walk(world, player, ['KeyA'], 600, true);
    expect(player.feet[1]).toBeCloseTo(TEST_Y);
    expect(player.feet[2]).toBeLessThan(8.5);
    expect(player.feet[2]).toBeGreaterThan(7.6);
    walk(world, player, ['KeyW'], 240);
    expect(player.feet[1]).toBeLessThan(TEST_Y - 1);
  });

  it('stands up only where there is room, and never sprints', () => {
    const world = ledgeWorld();
    for (let x = 4; x <= 12; x++) world.set(x, TEST_Y + 2, 8, Block.STONE);
    const player = new Player(world);
    // Halfway down a drop, a standing body would reach into the ceiling but a crouching one fits.
    player.feet = [6.5, TEST_Y + 0.4, 8.5];
    player.yaw = Math.PI / 2;
    walk(world, player, [], 1, true);
    walk(world, player, [], 1);
    expect(player.crouching).toBe(true);
    walk(world, player, [], 60);
    expect(player.feet[1]).toBeCloseTo(TEST_Y);
    expect(player.crouching).toBe(false);
    const start = player.feet[0];
    walk(world, player, ['KeyW'], 120, true, true);
    expect(player.feet[0] - start).toBeCloseTo(1.3, 1);
  });
});

describe('dropping items', () => {
  it('drops one or a whole stack, keeps tool wear, and refuses in Creative', () => {
    const inventory = new Inventory();
    inventory.add(Block.DIRT, 5);
    expect(inventory.dropSelected()).toEqual({ id: Block.DIRT, count: 1 });
    expect(inventory.slots[0]).toEqual({ id: Block.DIRT, count: 4 });
    expect(inventory.dropSelected(true)).toEqual({ id: Block.DIRT, count: 4 });
    expect(inventory.slots[0]).toBeNull();
    expect(inventory.dropSelected()).toBeNull();
    inventory.slots[1] = { id: Item.STONE_PICK, count: 1, wear: 30 };
    inventory.select(1);
    const pick = inventory.dropSelected();
    expect(pick).toEqual({ id: Item.STONE_PICK, count: 1, wear: 30 });
    expect(inventory.insert(/** @type {any} */ (pick))).toBe(0);
    expect(inventory.slots[0]).toEqual({ id: Item.STONE_PICK, count: 1, wear: 30 });
    const creative = new Inventory('creative');
    expect(creative.dropSelected()).toBeNull();
  });

  it('throws an item that falls, rests, and is picked up only after a delay', () => {
    const world = ledgeWorld();
    const drops = new Drops();
    const eye = /** @type {[number, number, number]} */ ([6.5, TEST_Y + 1.55, 8.5]);
    drops.toss(world, { id: Block.DIRT, count: 1 }, eye, [1, 0, 0]);
    const inventory = new Inventory();
    // The thrower cannot catch it straight away.
    expect(drops.collect([6.5, TEST_Y, 8.5], inventory)).toEqual([]);
    for (let frame = 0; frame < 120; frame++) drops.update(world, 1 / 60);
    const [item] = drops.items;
    expect(item.grounded).toBe(true);
    expect(item.feet[1]).toBeCloseTo(TEST_Y);
    expect(item.feet[0]).toBeGreaterThan(7);
    expect(item.feet[0]).toBeLessThan(10);
    expect(item.delay).toBeCloseTo(0, 5);
    expect(drops.collect([item.feet[0], TEST_Y, 8.5], inventory)).toEqual([{ id: Block.DIRT, count: 1 }]);
    expect(drops.items).toEqual([]);
    expect(inventory.slots[0]).toEqual({ id: Block.DIRT, count: 1 });
    expect(THROW_DELAY).toBeGreaterThan(1);
  });

  it('leaves what does not fit, merges resting stacks, and floats in water', () => {
    const world = ledgeWorld();
    const drops = new Drops();
    drops.spawn({ id: Block.SAND, count: 10 }, [5.5, TEST_Y + 0.5, 8.5], [0, 0, 0], 0);
    drops.spawn({ id: Block.SAND, count: 20 }, [5.6, TEST_Y + 0.5, 8.5], [0, 0, 0], 0);
    for (let frame = 0; frame < 60; frame++) drops.update(world, 1 / 60);
    expect(drops.items).toHaveLength(1);
    expect(drops.items[0].stack).toEqual({ id: Block.SAND, count: 30 });
    const full = new Inventory();
    for (let index = 0; index < full.slots.length; index++) full.slots[index] = { id: Block.STONE, count: 64 };
    full.slots[3] = { id: Block.SAND, count: 50 };
    expect(drops.collect([5.5, TEST_Y, 8.5], full)).toEqual([{ id: Block.SAND, count: 14 }]);
    expect(drops.items[0].stack.count).toBe(16);

    for (let y = TEST_Y - 4; y < TEST_Y; y++) world.set(15, y, 8, Block.WATER);
    world.set(15, TEST_Y - 5, 8, Block.STONE);
    const floating = drops.spawn({ id: Item.BERRIES, count: 1 }, [15.5, TEST_Y - 3.5, 8.5], [0, 0, 0], 0);
    for (let frame = 0; frame < 240; frame++) drops.update(world, 1 / 60);
    expect(floating?.feet[1]).toBeGreaterThan(TEST_Y - 1.2);
  });

  it('ages only on loaded terrain, disappears after five minutes, and is bounded', () => {
    const world = ledgeWorld();
    const drops = new Drops();
    const near = drops.spawn({ id: Block.DIRT, count: 1 }, [5.5, TEST_Y, 8.5]);
    const far = drops.spawn({ id: Block.DIRT, count: 1 }, [900.5, 80, 900.5]);
    for (let second = 0; second < DESPAWN_TIME - 1; second++) {
      for (let frame = 0; frame < 4; frame++) drops.update(world, 0.25);
    }
    expect(drops.items).toEqual([near, far]);
    expect(far?.feet).toEqual([900.5, 80, 900.5]);
    expect(far?.age).toBe(0);
    for (let frame = 0; frame < 8; frame++) drops.update(world, 0.25);
    expect(drops.items).toEqual([far]);
    for (let index = 0; index < MAX_DROPS + 5; index++) drops.spawn({ id: Block.DIRT, count: 1 }, [900.5, 80 + index * 0.001, 900.5]);
    expect(drops.items).toHaveLength(MAX_DROPS);
    expect(drops.items).not.toContain(far);
    expect(drops.spawn({ id: 9999, count: 1 }, [0, 0, 0])).toBeNull();
    expect(drops.spawn({ id: Block.DIRT, count: 0 }, [0, 0, 0])).toBeNull();
  });

  it('round-trips through saves and draws blocks and icons', () => {
    const world = ledgeWorld();
    const drops = new Drops();
    drops.spawn({ id: Block.DIRT, count: 3 }, [5.5, TEST_Y, 8.5]);
    drops.spawn({ id: Item.STONE_PICK, count: 1, wear: 12 }, [6.5, TEST_Y, 8.5]);
    drops.update(world, 0.5);
    const saved = drops.serialize();
    const loaded = new Drops();
    loaded.load(saved);
    expect(loaded.serialize()).toEqual(saved);
    expect(loaded.items[1].stack).toEqual({ id: Item.STONE_PICK, count: 1, wear: 12 });
    expect(loaded.items.every(item => item.delay === 0)).toBe(true);
    // A block is a cube of 6 faces and an icon is 2 faces, each of 2 triangles with 6 values a vertex.
    expect(buildDropMeshes(loaded.items, [5, TEST_Y + 1.5, 8]).length).toBe((6 + 2) * 6 * 6);
    expect(buildDropMeshes(loaded.items, [5, TEST_Y + 1.5, 8], 0.1).length).toBe(0);
  });
});

describe('save format 6', () => {
  const snapshot = () => initialSnapshot({ id: ID, name: 'Drops', seed: 7, createdAt: '2026-12-16T10:00:00.000Z', lastPlayedAt: null });
  const record = [5.5, 106, -8.25, [Item.STONE_PICK, 1, 20], 31.5];

  it('stores dropped items', () => {
    expect(validateSnapshot({ ...snapshot(), drops: [record, [1, 2, 3, [Block.DIRT, 64], 0]] }, ID).drops).toHaveLength(2);
    expect(validateSnapshot(snapshot(), ID).drops).toEqual([]);
  });

  it('rejects malformed dropped items and drops in older versions', () => {
    const invalid = [
      record.slice(0, 4),
      [Number.NaN, ...record.slice(1)],
      [record[0], -5, ...record.slice(2)],
      [...record.slice(0, 3), [9999, 1], record[4]],
      [...record.slice(0, 3), [Block.DIRT, 65], record[4]],
      [...record.slice(0, 3), null, record[4]],
      [...record.slice(0, 4), DESPAWN_TIME],
      [...record.slice(0, 4), -1],
    ];
    for (const value of invalid) expect(() => validateSnapshot({ ...snapshot(), drops: [value] }, ID)).toThrow('dropped item');
    expect(() => validateSnapshot({ ...snapshot(), drops: undefined }, ID)).toThrow('dropped items');
    expect(() => validateSnapshot({ ...snapshot(), drops: Array(MAX_DROPS + 1).fill(record) }, ID)).toThrow('dropped items');
    expect(() => validateSnapshot({ ...snapshot(), formatVersion: 5, terrainVersion: 1, drops: [record] }, ID)).toThrow('dropped items');
    expect(validateSnapshot({ ...snapshot(), formatVersion: 5, terrainVersion: 1, drops: undefined }, ID)).toMatchObject({ formatVersion: 9, drops: [] });
  });
});
