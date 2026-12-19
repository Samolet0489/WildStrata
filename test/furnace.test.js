import { describe, expect, it } from 'vitest';
import { Block, blocks } from '../src/blocks.js';
import { Item, foodOf, itemName } from '../src/items.js';
import { INVENTORY_SIZE, Inventory, MAX_STACK } from '../src/inventory.js';
import { blocker, recipes } from '../src/recipes.js';
import { breakTime, canHarvest } from '../src/survival.js';
import {
  Furnace, Furnaces, SMELT_TIME, accepts, collect, editedTo, fuels, moveToFurnace, moveToInventory, smelting,
} from '../src/furnace.js';
import { initialSnapshot, validateSnapshot } from '../src/save-format.js';
import { World } from '../src/world.js';
import { texturePixels } from '../src/textures.js';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const TEST_Y = 106;

/** @param {Partial<Furnace>} contents */
function furnace(contents) {
  return Object.assign(new Furnace(), contents);
}

/** Step in small frames, as the game does. @param {Furnace} oven @param {number} seconds */
function run(oven, seconds) {
  for (let frame = 0; frame < Math.round(seconds * 60); frame++) oven.step(1 / 60);
}

describe('furnace block and items', () => {
  it('keeps IDs stable, needs a pick and a workbench, and has original art', () => {
    expect(Block.FURNACE).toBe(15);
    expect(blocks[Block.FURNACE]).toMatchObject({ name: 'Furnace', pick: true, tier: 1 });
    expect(canHarvest(Block.FURNACE, Block.AIR)).toBe(false);
    expect(canHarvest(Block.FURNACE, Item.TIMBER_PICK)).toBe(true);
    expect(breakTime(Block.FURNACE, Item.STONE_PICK)).toBeLessThan(breakTime(Block.FURNACE));
    expect(Item).toMatchObject({ ROAST_HAUNCH: 263, ROAST_FOWL: 264 });
    expect(foodOf(Item.ROAST_HAUNCH)).toBeGreaterThan(foodOf(Item.RAW_HAUNCH));
    expect(foodOf(Item.ROAST_FOWL)).toBeGreaterThan(foodOf(Item.RAW_FOWL));
    const recipe = recipes.find(entry => entry.key === 'furnace');
    expect(recipe).toMatchObject({ output: { id: Block.FURNACE, count: 1 }, inputs: [{ id: Block.COBBLESTONE, count: 8 }], workbench: true });
    const inventory = new Inventory();
    inventory.add(Block.COBBLESTONE, 8);
    expect(blocker(inventory, recipe, false)).toBe('Needs a workbench');
    expect(blocker(inventory, recipe, true)).toBeNull();
    for (const tile of ['furnaceSide', 'furnaceTop', 'roastHaunch', 'roastFowl']) {
      expect(texturePixels(tile).some(value => value > 0)).toBe(true);
    }
  });

  it('cooks meat, smelts sand and cobblestone, and fires dirt', () => {
    expect(smelting.get(Item.RAW_HAUNCH)).toBe(Item.ROAST_HAUNCH);
    expect(smelting.get(Item.RAW_FOWL)).toBe(Item.ROAST_FOWL);
    expect(smelting.get(Block.SAND)).toBe(Block.GLASS);
    expect(smelting.get(Block.COBBLESTONE)).toBe(Block.STONE);
    expect(smelting.get(Block.DIRT)).toBe(Block.BRICKS);
    expect(fuels.get(Block.OAK_LOG)).toBe(SMELT_TIME * 3);
    expect(fuels.get(Block.OAK_PLANKS)).toBe(SMELT_TIME);
    expect(accepts('input', Block.SAND)).toBe(true);
    expect(accepts('input', Block.GLASS)).toBe(false);
    expect(accepts('fuel', Item.HANDLE)).toBe(true);
    expect(accepts('fuel', Block.COBBLESTONE)).toBe(false);
    expect(accepts('output', Block.GLASS)).toBe(false);
  });
});

describe('cooking', () => {
  it('burns one fuel item per batch it can cook and stops when fuel runs out', () => {
    const oven = furnace({ input: { id: Item.RAW_HAUNCH, count: 3 }, fuel: { id: Block.OAK_PLANKS, count: 1 } });
    run(oven, SMELT_TIME / 2);
    expect(oven.fuel).toBeNull();
    expect(oven.burning).toBe(true);
    expect(oven.progress).toBeCloseTo(SMELT_TIME / 2, 1);
    run(oven, SMELT_TIME / 2 + 0.05);
    expect(oven.output).toEqual({ id: Item.ROAST_HAUNCH, count: 1 });
    expect(oven.input).toEqual({ id: Item.RAW_HAUNCH, count: 2 });
    expect(oven.burning).toBe(false);
    run(oven, 20);
    expect(oven.output?.count).toBe(1);

    oven.put('fuel', { id: Block.OAK_LOG, count: 1 });
    run(oven, SMELT_TIME * 2 + 0.1);
    expect(oven.output).toEqual({ id: Item.ROAST_HAUNCH, count: 3 });
    expect(oven.input).toBeNull();
    // The rest of the log keeps burning without anything to cook.
    expect(oven.burning).toBe(true);
    expect(oven.progress).toBe(0);
  });

  it('cooks exactly three items with one log at uneven frame rates', () => {
    const oven = furnace({ input: { id: Block.DIRT, count: 10 }, fuel: { id: Block.OAK_LOG, count: 1 } });
    const frames = [1 / 60, 1 / 30, 1 / 144, 0.05, 1 / 24];
    for (let frame = 0; frame < 4000; frame++) oven.step(frames[frame % frames.length]);
    expect(oven.output).toEqual({ id: Block.BRICKS, count: 3 });
    expect(oven.input?.count).toBe(7);
  });

  it('takes the same time in one long step as in many short ones', () => {
    const quick = furnace({ input: { id: Block.SAND, count: 10 }, fuel: { id: Block.OAK_LOG, count: 2 } });
    const slow = furnace({ input: { id: Block.SAND, count: 10 }, fuel: { id: Block.OAK_LOG, count: 2 } });
    quick.step(SMELT_TIME * 5 + 1);
    run(slow, SMELT_TIME * 5 + 1);
    expect(quick.output).toEqual({ id: Block.GLASS, count: 5 });
    expect(slow.output).toEqual(quick.output);
    expect(slow.fuel).toEqual(quick.fuel);
  });

  it('waits without using fuel when the result has no room, and cools without fuel', () => {
    const full = furnace({
      input: { id: Block.SAND, count: 4 }, fuel: { id: Block.OAK_LOG, count: 1 }, output: { id: Block.GLASS, count: MAX_STACK },
    });
    run(full, 10);
    expect(full.fuel?.count).toBe(1);
    expect(full.input?.count).toBe(4);
    const other = furnace({
      input: { id: Block.SAND, count: 4 }, fuel: { id: Block.OAK_LOG, count: 1 }, output: { id: Block.BRICKS, count: 1 },
    });
    run(other, 10);
    expect(other.fuel?.count).toBe(1);

    const cooling = furnace({ input: { id: Block.DIRT, count: 2 }, fuel: { id: Item.HANDLE, count: 1 } });
    // A handle burns for a quarter of a batch. After it goes out, the progress cools for 0.2 seconds.
    run(cooling, SMELT_TIME / 4 + 0.2);
    const reached = cooling.progress;
    expect(reached).toBeCloseTo(SMELT_TIME / 4 - 0.2, 1);
    run(cooling, 1);
    expect(cooling.progress).toBeLessThan(reached);
    run(cooling, 10);
    expect(cooling.progress).toBe(0);
    expect(cooling.output).toBeNull();
  });
});

describe('furnace slots', () => {
  it('merges, swaps and refuses stacks that do not belong', () => {
    const oven = new Furnace();
    expect(oven.put('input', { id: Block.GLASS, count: 2 })).toEqual({ id: Block.GLASS, count: 2 });
    expect(oven.put('output', { id: Block.GLASS, count: 2 })).toEqual({ id: Block.GLASS, count: 2 });
    expect(oven.put('input', { id: Block.SAND, count: 60 })).toBeNull();
    expect(oven.put('input', { id: Block.SAND, count: 10 })).toEqual({ id: Block.SAND, count: 6 });
    oven.progress = 3;
    expect(oven.put('input', { id: Block.DIRT, count: 5 })).toEqual({ id: Block.SAND, count: MAX_STACK });
    expect(oven.progress).toBe(0);
    expect(oven.take('input')).toEqual({ id: Block.DIRT, count: 5 });
    expect(oven.take('input')).toBeNull();
  });

  it('moves stacks between the inventory and the furnace without losing any', () => {
    const inventory = new Inventory();
    inventory.add(Item.RAW_FOWL, 5);
    inventory.add(Block.OAK_PLANKS, 3);
    inventory.add(Block.COBBLESTONE, 2);
    const oven = new Furnace();
    expect(moveToFurnace(inventory, 0, oven, 'fuel')).toBe(false);
    expect(moveToFurnace(inventory, 0, oven, 'input')).toBe(true);
    expect(moveToFurnace(inventory, 1, oven, 'fuel')).toBe(true);
    expect(inventory.slots[0]).toBeNull();
    expect(oven.input).toEqual({ id: Item.RAW_FOWL, count: 5 });

    // A cobblestone stack in the target swaps with the input, because the input accepts it.
    expect(moveToInventory(oven, 'input', inventory, 2)).toBe(true);
    expect(inventory.slots[2]).toEqual({ id: Item.RAW_FOWL, count: 5 });
    expect(oven.input).toEqual({ id: Block.COBBLESTONE, count: 2 });
    // Planks in the fuel slot cannot swap with raw fowl, which does not burn.
    expect(moveToInventory(oven, 'fuel', inventory, 2)).toBe(false);
    expect(moveToInventory(oven, 'fuel', inventory, 5)).toBe(true);
    expect(inventory.slots[5]).toEqual({ id: Block.OAK_PLANKS, count: 3 });

    oven.output = { id: Block.STONE, count: 7 };
    expect(collect(oven, 'output', inventory)).toBe(0);
    expect(oven.output).toBeNull();
    expect(inventory.count(Block.STONE)).toBe(7);

    const full = new Inventory();
    full.slots = Array.from({ length: INVENTORY_SIZE }, () => ({ id: Block.DIRT, count: MAX_STACK }));
    oven.output = { id: Block.STONE, count: 7 };
    expect(collect(oven, 'output', full)).toBe(7);
    expect(oven.output).toEqual({ id: Block.STONE, count: 7 });
    expect(collect(new Furnace(), 'output', inventory)).toBe(0);
  });
});

describe('furnaces in a world', () => {
  it('release their contents and save only furnaces that still stand', () => {
    const world = new World(undefined, { renderDistance: 1, generationBudget: 9 });
    world.stream(8, 8);
    const all = new Furnaces();
    const standing = /** @type {[number, number, number]} */ ([3, TEST_Y, 4]);
    const broken = /** @type {[number, number, number]} */ ([5, TEST_Y, 4]);
    world.set(...standing, Block.FURNACE);
    world.set(...broken, Block.FURNACE);
    all.at(standing).put('input', { id: Block.SAND, count: 3 });
    all.at(broken).put('fuel', { id: Block.OAK_LOG, count: 2 });
    all.at([7, TEST_Y, 4]);
    expect(all.get(standing)?.input?.count).toBe(3);
    world.set(...broken, Block.AIR);
    expect(editedTo(world.modifications, standing)).toBe(Block.FURNACE);
    expect(editedTo(world.modifications, broken)).toBeUndefined();

    const records = all.serialize(world);
    expect(records).toEqual([[3, TEST_Y, 4, [Block.SAND, 3], null, null, 0, 0, 0]]);
    expect(all.release(broken)).toEqual([{ id: Block.OAK_LOG, count: 2 }]);
    expect(all.release(broken)).toEqual([]);

    all.at(standing).put('fuel', { id: Block.OAK_LOG, count: 1 });
    all.step(SMELT_TIME * 1.5);
    const restored = new Furnaces();
    restored.load(all.serialize(world));
    expect(restored.get(standing)).toEqual(all.get(standing));
    expect(restored.get(standing)?.output).toEqual({ id: Block.GLASS, count: 1 });
    expect(restored.get(standing)?.progress).toBeCloseTo(SMELT_TIME / 2);
    all.clear();
    expect(all.entries.size).toBe(0);
  });
});

describe('save format 5', () => {
  // Cell index 1000 of chunk 0,0 is X 7, Y 104, Z 0.
  const edits = [['0,0', [[1000, 3, Block.FURNACE]]]];
  const record = [7, 104, 0, [Item.RAW_HAUNCH, 3], [Block.OAK_LOG, 2], [Item.ROAST_HAUNCH, 1], 5.5, 24, 2.25];
  const snapshot = () => ({
    ...initialSnapshot({ id: ID, name: 'Kiln', seed: 7, createdAt: '2026-12-16T10:00:00.000Z', lastPlayedAt: null }),
    edits,
  });

  it('stores furnaces on placed furnace blocks', () => {
    expect(validateSnapshot({ ...snapshot(), furnaces: [record] }, ID).furnaces).toEqual([record]);
    expect(validateSnapshot(snapshot(), ID).furnaces).toEqual([]);
  });

  it('rejects furnaces that are malformed, misplaced or repeated', () => {
    const invalid = [
      [0, 104, 0, ...record.slice(3)],
      [...record.slice(0, 3), [Block.GLASS, 1], ...record.slice(4)],
      [...record.slice(0, 4), [Block.SAND, 1], ...record.slice(5)],
      [...record.slice(0, 5), [Item.RAW_HAUNCH, 1], ...record.slice(6)],
      [...record.slice(0, 3), [Item.RAW_HAUNCH, 65], ...record.slice(4)],
      [...record.slice(0, 6), 25, 24, 0],
      [...record.slice(0, 6), 1, 99, 0],
      [...record.slice(0, 8), SMELT_TIME],
      [...record.slice(0, 8), -1],
      record.slice(0, 8),
    ];
    for (const value of invalid) expect(() => validateSnapshot({ ...snapshot(), furnaces: [value] }, ID)).toThrow('furnace');
    expect(() => validateSnapshot({ ...snapshot(), furnaces: [record, record] }, ID)).toThrow('furnace');
    expect(() => validateSnapshot({ ...snapshot(), furnaces: {} }, ID)).toThrow('furnaces');
    expect(() => validateSnapshot({ ...snapshot(), furnaces: undefined }, ID)).toThrow('furnaces');
  });

  it('reads version 4 worlds without furnaces or roast meat', () => {
    const player = {
      feet: [0, 70, 0], yaw: 0, pitch: 0, index: 0, health: 20, air: 10, food: 20, exhaustion: 0,
      slots: [[Item.RAW_HAUNCH, 2], ...Array(INVENTORY_SIZE - 1).fill(null)],
    };
    const version4 = { ...snapshot(), formatVersion: 4, terrainVersion: 1, edits: [], furnaces: undefined, drops: undefined, player };
    expect(validateSnapshot(version4, ID)).toMatchObject({ formatVersion: 9, furnaces: [], drops: [] });
    expect(() => validateSnapshot({ ...version4, furnaces: [] }, ID)).toThrow('furnaces');
    expect(() => validateSnapshot({ ...version4, edits }, ID)).toThrow('material edit');
    for (const id of [Item.ROAST_HAUNCH, Block.FURNACE]) {
      const slots = [[id, 1], ...Array(INVENTORY_SIZE - 1).fill(null)];
      expect(() => validateSnapshot({ ...version4, player: { ...player, slots } }, ID), itemName(id)).toThrow('player state');
    }
  });
});
