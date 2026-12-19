import { describe, expect, it } from 'vitest';
import { Block, blocks, placeable } from '../src/blocks.js';
import { Item, getItem, holdable, itemName, maxStack, toolOf } from '../src/items.js';
import { INVENTORY_SIZE, Inventory, MAX_STACK, creativePalette } from '../src/inventory.js';
import { blocker, craft, describeInputs, recipes } from '../src/recipes.js';
import { UNSUITED, breakTime, canHarvest, harvest } from '../src/survival.js';
import { initialSnapshot, validateSnapshot } from '../src/save-format.js';
import { texturePixels } from '../src/textures.js';
import { World } from '../src/world.js';

const recipe = key => recipes.find(entry => entry.key === key);
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const snapshot = () => initialSnapshot({ id: ID, name: 'Crafted', seed: 7, createdAt: '2026-12-16T10:00:00.000Z', lastPlayedAt: null });
const slots = (...first) => [...first, ...Array(INVENTORY_SIZE - first.length).fill(null)];
const legacyPlayer = stacks => ({ feet: [0, 70, 0], yaw: 0, pitch: 0, index: 0, slots: stacks, health: 20, air: 10 });
const player = stacks => ({ ...legacyPlayer(stacks), armor: [null, null, null], food: 20, exhaustion: 0 });

describe('items', () => {
  it('keeps block IDs stable and gives other items IDs from 256', () => {
    expect(Block).toMatchObject({ AIR: 0, STONE: 3, COPPER: 5, OAK_PLANKS: 8, WATER: 13, WORKBENCH: 14 });
    expect(blocks.map(block => block.id)).toEqual(blocks.map((_, index) => index));
    expect(Object.values(Item).every(id => id >= 256)).toBe(true);
    expect(placeable(Block.WORKBENCH)).toBe(true);
    expect(creativePalette).toContain(Block.WORKBENCH);
    expect(itemName(Item.STONE_PICK)).toBe('Stone pick');
    expect(itemName(Block.AIR)).toBe('Empty');
    expect(holdable(Block.WATER)).toBe(false);
    expect(maxStack(Item.HANDLE)).toBe(MAX_STACK);
    expect(maxStack(Item.TIMBER_PICK)).toBe(1);
  });

  it('draws every item icon and the workbench from original tiles', () => {
    for (const id of [...Object.values(Item), Block.WORKBENCH]) {
      const pixels = texturePixels(getItem(id).icon);
      expect(pixels).toHaveLength(16 * 16 * 4);
    }
    // Tool icons sit on a transparent tile; block faces are opaque.
    const pick = texturePixels('copperPick');
    expect(pick[3]).toBe(0);
    expect(Array.from(pick).filter((_, index) => index % 4 === 3 && pick[index] === 255).length).toBeGreaterThan(20);
    for (const face of ['workbenchTop', 'workbenchSide']) {
      const pixels = texturePixels(face);
      expect(Array.from(pixels).every((value, index) => index % 4 !== 3 || value === 255)).toBe(true);
    }
  });
});

describe('picks', () => {
  it('speed up stone-type blocks and decide which of them drop', () => {
    expect(breakTime(Block.STONE)).toBeCloseTo(1.6 * UNSUITED);
    expect(breakTime(Block.STONE, Item.TIMBER_PICK)).toBeCloseTo(0.8);
    expect(breakTime(Block.COPPER, Item.TIMBER_PICK)).toBeCloseTo(3 * UNSUITED);
    expect(breakTime(Block.COPPER, Item.STONE_PICK)).toBeCloseTo(1);
    expect(breakTime(Block.COPPER, Item.COPPER_PICK)).toBeLessThan(breakTime(Block.COPPER, Item.STONE_PICK));
    expect(breakTime(Block.DIRT, Item.COPPER_PICK)).toBe(blocks[Block.DIRT].hardness);
    expect(breakTime(Block.BEDROCK, Item.COPPER_PICK)).toBe(Infinity);
    expect(canHarvest(Block.STONE)).toBe(false);
    expect(canHarvest(Block.STONE, Block.DIRT)).toBe(false);
    expect(canHarvest(Block.STONE, Item.TIMBER_PICK)).toBe(true);
    expect(canHarvest(Block.COPPER, Item.TIMBER_PICK)).toBe(false);
    expect(canHarvest(Block.COPPER, Item.STONE_PICK)).toBe(true);
    expect(canHarvest(Block.OAK_LOG)).toBe(true);
  });

  it('wear on pick blocks only, and break after their durability', () => {
    const world = new World(undefined, { renderDistance: 1, generationBudget: 25 });
    world.stream(8, 8);
    const inventory = new Inventory();
    inventory.add(Item.TIMBER_PICK);
    const hit = material => {
      world.set(4, 100, 4, material);
      return { cell: [4, 100, 4], previous: null, normal: null, material };
    };
    expect(harvest(world, hit(Block.DIRT), inventory)).toMatchObject({ drop: Block.DIRT, broke: false });
    expect(inventory.slots[0].wear).toBe(0);
    const { durability } = toolOf(Item.TIMBER_PICK);
    for (let use = 1; use < durability; use++) {
      expect(harvest(world, hit(Block.STONE), inventory)).toMatchObject({ drop: Block.COBBLESTONE, broke: false });
    }
    expect(inventory.slots[0]).toEqual({ id: Item.TIMBER_PICK, count: 1, wear: durability - 1 });
    expect(harvest(world, hit(Block.STONE), inventory)).toMatchObject({ broke: true });
    expect(inventory.slots[0]).toBeNull();
    expect(harvest(world, hit(Block.STONE), inventory)).toMatchObject({ drop: Block.AIR, unsuited: true, broke: false });
    expect(harvest(world, hit(Block.COPPER), inventory)).toMatchObject({ drop: Block.AIR, unsuited: true });
  });

  it('take one slot each, keep their wear when moved, and never wear in Creative', () => {
    const inventory = new Inventory();
    expect(inventory.add(Item.STONE_PICK, 2)).toBe(0);
    expect(inventory.slots.slice(0, 3)).toEqual([
      { id: Item.STONE_PICK, count: 1, wear: 0 }, { id: Item.STONE_PICK, count: 1, wear: 0 }, null,
    ]);
    inventory.slots[1].wear = 7;
    expect(inventory.move(1, 0)).toBe(true);
    expect(inventory.slots[0].wear).toBe(7);
    expect(inventory.slots[1].wear).toBe(0);
    const restored = Inventory.restore('survival', inventory.serialize(), 0);
    expect(restored.slots).toEqual(inventory.slots);
    expect(inventory.serialize().slice(0, 2)).toEqual([[Item.STONE_PICK, 1, 7], [Item.STONE_PICK, 1, 0]]);

    const creative = new Inventory('creative');
    expect(creative.add(Item.STONE_PICK)).toBe(0);
    expect(creative.count(Item.STONE_PICK)).toBe(0);
    expect(creative.wearSelected()).toBe(false);
  });
});

describe('recipes', () => {
  it('turn logs into planks, handles and a workbench anywhere', () => {
    const inventory = new Inventory();
    inventory.add(Block.OAK_LOG, 3);
    expect(craft(inventory, recipe('planks'), false)).toEqual({ ok: true });
    expect(craft(inventory, recipe('planks'), false)).toEqual({ ok: true });
    expect(inventory.count(Block.OAK_LOG)).toBe(1);
    expect(inventory.count(Block.OAK_PLANKS)).toBe(8);
    expect(craft(inventory, recipe('handle'), false)).toEqual({ ok: true });
    expect(inventory.count(Item.HANDLE)).toBe(4);
    expect(craft(inventory, recipe('workbench'), false)).toEqual({ ok: true });
    expect(inventory.count(Block.WORKBENCH)).toBe(1);
    expect(inventory.count(Block.OAK_PLANKS)).toBe(2);
    expect(craft(inventory, recipe('workbench'), false)).toEqual({ ok: false, reason: 'Missing materials' });
  });

  it('make picks only at a workbench', () => {
    const inventory = new Inventory();
    inventory.add(Block.COBBLESTONE, 3);
    inventory.add(Item.HANDLE, 2);
    expect(blocker(inventory, recipe('stone-pick'), false)).toBe('Needs a workbench');
    expect(craft(inventory, recipe('stone-pick'), false)).toEqual({ ok: false, reason: 'Needs a workbench' });
    expect(inventory.count(Block.COBBLESTONE)).toBe(3);
    expect(craft(inventory, recipe('stone-pick'), true)).toEqual({ ok: true });
    expect(inventory.count(Block.COBBLESTONE)).toBe(0);
    expect(inventory.count(Item.HANDLE)).toBe(0);
    expect(inventory.slots.find(stack => stack?.id === Item.STONE_PICK)).toEqual({ id: Item.STONE_PICK, count: 1, wear: 0 });
    expect(blocker(inventory, recipe('copper-pick'), true)).toBe('Missing materials');
  });

  it('change nothing when the result does not fit', () => {
    const inventory = new Inventory();
    inventory.add(Block.SAND, MAX_STACK * (INVENTORY_SIZE - 1));
    inventory.add(Block.OAK_PLANKS, MAX_STACK);
    const before = inventory.serialize();
    expect(craft(inventory, recipe('handle'), false)).toEqual({ ok: false, reason: 'No room in the inventory' });
    expect(inventory.serialize()).toEqual(before);
    // Using up a whole stack frees its slot, so the result fits.
    const tight = new Inventory();
    tight.add(Block.SAND, MAX_STACK * (INVENTORY_SIZE - 1));
    tight.add(Block.OAK_LOG, 1);
    expect(craft(tight, recipe('planks'), false)).toEqual({ ok: true });
  });

  it('describe their ingredients in plain words', () => {
    expect(describeInputs(recipe('stone-pick'))).toBe('3 cobblestone and 2 handles');
    expect(describeInputs(recipe('planks'))).toBe('1 oak log');
  });
});

describe('save formats 3 to 5', () => {
  it('stores tools with their wear and the workbench in edits', () => {
    const stacks = slots([Item.COPPER_PICK, 1, 12], [Item.HANDLE, 5], [Block.WORKBENCH, 1]);
    const save = { ...snapshot(), player: player(stacks), edits: [['0,0', [[1000, 3, Block.WORKBENCH]]]] };
    expect(validateSnapshot(save, ID)).toMatchObject({ formatVersion: 8, player: { slots: stacks } });
    const version3 = { ...save, formatVersion: 3, terrainVersion: 1, player: legacyPlayer(stacks), furnaces: undefined, drops: undefined };
    expect(validateSnapshot(version3, ID)).toMatchObject({ formatVersion: 8, player: { slots: stacks, food: 20, exhaustion: 0 }, furnaces: [] });
  });

  it('rejects impossible tool stacks', () => {
    const invalid = [
      [Item.TIMBER_PICK, 2, 0], [Item.TIMBER_PICK, 1], [Item.TIMBER_PICK, 1, 48], [Item.TIMBER_PICK, 1, -1],
      [Item.TIMBER_PICK, 1, 0.5], [Item.HANDLE, 65], [Item.HANDLE, 1, 0], [999, 1], [Block.WATER, 1],
    ];
    for (const stack of invalid) {
      expect(() => validateSnapshot({ ...snapshot(), player: player(slots(stack)) }, ID)).toThrow('player state');
    }
  });

  it('reads version 2 worlds, which cannot hold tools or workbenches, as version 8', () => {
    const legacy = { ...snapshot(), formatVersion: 2, terrainVersion: 1, player: legacyPlayer(slots([Block.DIRT, 9])), furnaces: undefined, drops: undefined };
    expect(validateSnapshot(legacy, ID)).toMatchObject({ formatVersion: 8, player: { slots: legacy.player.slots } });
    expect(() => validateSnapshot({ ...legacy, player: legacyPlayer(slots([Item.HANDLE, 1])) }, ID)).toThrow('player state');
    expect(() => validateSnapshot({ ...legacy, player: legacyPlayer(slots([Block.WORKBENCH, 1])) }, ID)).toThrow('player state');
    expect(() => validateSnapshot({ ...legacy, edits: [['0,0', [[1000, 3, Block.WORKBENCH]]]] }, ID)).toThrow('material edit');
  });
});
