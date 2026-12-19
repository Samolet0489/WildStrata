import { describe, expect, it } from 'vitest';
import { World, pickBlock } from '../src/world.js';
import { Block } from '../src/blocks.js';
import { Player } from '../src/player.js';
import { INVENTORY_SIZE, Inventory, MAX_STACK } from '../src/inventory.js';
import { Vitals, bonusDrop, eat, harvest } from '../src/survival.js';
import { Item, attackOf, countName, foodOf, getItem, maxStack } from '../src/items.js';
import { survivalDefaults } from '../src/settings.js';
import { initialSnapshot, validateSnapshot } from '../src/save-format.js';

const step = 1 / 120;
const TEST_Y = 106;
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const { maxFood, maxHealth, exhaustionPerFood, regenFood, sprintFood, starveInterval, regenInterval } = survivalDefaults;

/** A loaded world with a stone floor high above the terrain, and a player standing on it. */
function standing() {
  const world = new World(undefined, { renderDistance: 1, generationBudget: 9 });
  world.stream(8, 8);
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) world.set(x, TEST_Y - 1, z, Block.STONE);
  const player = new Player(world);
  player.feet = [8.5, TEST_Y, 8.5];
  return { world, player };
}

/** @param {number} seconds */
function rest(seconds, vitals = new Vitals(), scene = standing()) {
  const harm = [];
  for (let tick = 0; tick < Math.round(seconds / step); tick++) {
    scene.player.step(scene.world, new Set(), step, false);
    const result = vitals.step(scene.player, scene.world, step);
    if (result) harm.push(result);
  }
  return { vitals, harm };
}

describe('food items', () => {
  it('continue the item IDs and restore food', () => {
    expect(Item).toMatchObject({ BERRIES: 260, RAW_HAUNCH: 261, RAW_FOWL: 262 });
    expect([foodOf(Item.BERRIES), foodOf(Item.RAW_FOWL), foodOf(Item.RAW_HAUNCH)]).toEqual([2, 3, 4]);
    expect(foodOf(Block.DIRT)).toBe(0);
    expect(foodOf(Item.STONE_PICK)).toBe(0);
    expect(maxStack(Item.RAW_HAUNCH)).toBe(MAX_STACK);
    expect(getItem(Item.BERRIES)?.tool).toBeNull();
    expect(countName(Item.RAW_HAUNCH, 2)).toBe('2 raw haunches');
    expect(countName(Item.RAW_FOWL, 1)).toBe('1 raw fowl');
    expect(countName(Block.COBBLESTONE, 3)).toBe('3 cobblestone');
  });

  it('picks strike harder than a hand', () => {
    expect(attackOf(Block.AIR)).toBe(2);
    expect(attackOf(Item.BERRIES)).toBe(2);
    expect([attackOf(Item.TIMBER_PICK), attackOf(Item.STONE_PICK), attackOf(Item.COPPER_PICK)]).toEqual([3, 4, 5]);
  });
});

describe('hunger', () => {
  it('uses one food point for each full measure of exhaustion', () => {
    const vitals = new Vitals();
    vitals.exert(exhaustionPerFood - 0.5);
    expect(vitals.food).toBe(maxFood);
    vitals.exert(1);
    expect(vitals.food).toBe(maxFood - 1);
    expect(vitals.exhaustion).toBeCloseTo(0.5);
    vitals.exert(exhaustionPerFood * 3);
    expect(vitals.food).toBe(maxFood - 4);
    vitals.exert(-5);
    vitals.exert(Number.NaN);
    expect(vitals.food).toBe(maxFood - 4);

    vitals.exert(exhaustionPerFood * 100);
    expect(vitals.food).toBe(0);
    expect(vitals.exhaustion).toBeLessThan(exhaustionPerFood);
  });

  it('runs down slowly at rest, about one point every 75 seconds', () => {
    const { vitals, harm } = rest(76);
    expect(vitals.food).toBe(maxFood - 1);
    expect(harm).toEqual([]);
  });

  it('stops sprinting once the meter is low', () => {
    const vitals = new Vitals();
    vitals.food = sprintFood + 1;
    expect(vitals.canSprint).toBe(true);
    vitals.food = sprintFood;
    expect(vitals.canSprint).toBe(false);
  });

  it('regenerates health only while nearly full, and healing costs food', () => {
    const hungry = new Vitals();
    hungry.health = 10;
    hungry.food = regenFood - 1;
    rest(regenInterval * 3, hungry);
    expect(hungry.health).toBe(10);

    const fed = new Vitals();
    fed.health = 10;
    rest(regenInterval * 3 + 0.1, fed);
    expect(fed.health).toBe(13);
    expect(fed.food).toBeLessThan(maxFood);
  });

  it('starves the player down to half a heart without knocking them out', () => {
    const vitals = new Vitals();
    vitals.health = 3;
    vitals.food = 0;
    const { harm } = rest(starveInterval * 5, vitals);
    expect(vitals.health).toBe(survivalDefaults.starveFloor);
    expect(vitals.dead).toBe(false);
    expect(harm).toEqual([{ amount: 1, cause: 'starvation' }, { amount: 1, cause: 'starvation' }]);
  });

  it('refills on respawn and round-trips through serialize', () => {
    const vitals = new Vitals();
    vitals.food = 7;
    vitals.exert(1.25);
    const saved = vitals.serialize();
    expect(saved).toMatchObject({ food: 7, exhaustion: 1.25 });
    const restored = new Vitals();
    restored.restore(saved);
    expect(restored.serialize()).toEqual(saved);
    restored.restore({ health: 5, air: 2 });
    expect(restored.food).toBe(maxFood);
    restored.reset();
    expect(restored.food).toBe(maxFood);
    expect(restored.health).toBe(maxHealth);
  });
});

describe('eating', () => {
  it('eats held food only when hungry', () => {
    const inventory = new Inventory();
    const vitals = new Vitals();
    inventory.add(Item.BERRIES, 3);
    expect(eat(inventory, vitals)).toBe('full');
    expect(inventory.count(Item.BERRIES)).toBe(3);

    vitals.food = 10;
    expect(eat(inventory, vitals)).toBe('ate');
    expect(vitals.food).toBe(12);
    expect(inventory.count(Item.BERRIES)).toBe(2);

    vitals.food = maxFood - 1;
    expect(eat(inventory, vitals)).toBe('ate');
    expect(vitals.food).toBe(maxFood);

    const tools = new Inventory();
    tools.add(Item.TIMBER_PICK);
    vitals.food = 4;
    expect(eat(tools, vitals)).toBe('inedible');
    expect(eat(new Inventory(), vitals)).toBe('inedible');
    expect(vitals.food).toBe(4);
  });

  it('finds wild berries in some leaves', () => {
    expect(bonusDrop(Block.LEAVES, () => 0.05)).toBe(Item.BERRIES);
    expect(bonusDrop(Block.LEAVES, () => 0.5)).toBe(Block.AIR);
    expect(bonusDrop(Block.DIRT, () => 0)).toBe(Block.AIR);

    const world = new World(undefined, { renderDistance: 1, generationBudget: 9 });
    world.stream(8, 8);
    world.set(6, TEST_Y, 4, Block.LEAVES);
    const inventory = new Inventory();
    // The first roll decides the leaves drop, and the second the berries.
    const rolls = [0.9, 0.01];
    const hit = pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [1, 0, 0]);
    expect(harvest(world, hit, inventory, () => rolls.shift() ?? 1)).toMatchObject({
      drop: Block.AIR, bonus: Item.BERRIES, bonusLost: false,
    });
    expect(inventory.count(Item.BERRIES)).toBe(1);
  });
});

describe('save formats 4 and 5', () => {
  const snapshot = () => initialSnapshot({ id: ID, name: 'Larder', seed: 7, createdAt: '2026-12-16T10:00:00.000Z', lastPlayedAt: null });
  const slots = (...first) => [...first, ...Array(INVENTORY_SIZE - first.length).fill(null)];
  const player = { feet: [0, 70, 0], yaw: 0, pitch: 0, index: 0, health: 20, air: 10, armor: [null, null, null] };

  it('stores food items with hunger', () => {
    const stacks = slots([Item.BERRIES, 64], [Item.RAW_HAUNCH, 3], [Item.RAW_FOWL, 1]);
    const save = { ...snapshot(), player: { ...player, slots: stacks, food: 0, exhaustion: 3.999 } };
    expect(validateSnapshot(save, ID).player).toMatchObject({ slots: stacks, food: 0, exhaustion: 3.999 });
    expect(() => validateSnapshot({ ...save, player: { ...save.player, slots: slots([Item.BERRIES, 65]) } }, ID))
      .toThrow('player state');
  });

  it('rejects food in version 3 files and hunger in older players', () => {
    const version3 = { ...snapshot(), formatVersion: 3, terrainVersion: 1, furnaces: undefined, drops: undefined };
    const { armor, ...older } = player;
    expect(() => validateSnapshot({ ...version3, player: { ...older, slots: slots([Item.BERRIES, 1]) } }, ID))
      .toThrow('player state');
    expect(() => validateSnapshot({ ...version3, player: { ...older, slots: slots(), food: 10, exhaustion: 0 } }, ID))
      .toThrow('player state');
    expect(validateSnapshot({ ...version3, player: { ...older, slots: slots([Item.HANDLE, 2]) } }, ID).player)
      .toMatchObject({ food: maxFood, exhaustion: 0 });
  });
});
