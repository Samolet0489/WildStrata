import { test, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { World, pickBlock } from '../src/world.js';
import { Block, blocks } from '../src/blocks.js';
import { Player } from '../src/player.js';
import { INVENTORY_SIZE, Inventory, MAX_STACK, creativePalette } from '../src/inventory.js';
import { CRACK_STAGES, Mining, UNSUITED, Vitals, blockDrop, harvest } from '../src/survival.js';
import { Item } from '../src/items.js';
import { survivalDefaults } from '../src/settings.js';
import { validateSnapshot } from '../src/save-format.js';
import { WorldStore } from '../electron/storage.js';
import { cubeVertices } from '../src/mesher.js';
import { texturePixels } from '../src/textures.js';
import { AppState } from '../src/app-state.js';

const step = 1 / 120;
const TEST_Y = 106;

function loadedWorld() {
  const world = new World(undefined, { renderDistance: 2, generationBudget: 25 });
  world.stream(8, 8);
  return world;
}

/** Build a flat stone floor with its top surface at `y`. */
function floor(world, y, from = 0, to = 16) {
  for (let x = from; x < to; x++) {
    for (let z = from; z < to; z++) world.set(x, y - 1, z, Block.STONE);
  }
}

/** @param {World} world @param {Player} player @param {Vitals} vitals @param {number} ticks */
function simulate(world, player, vitals, ticks, keys = new Set()) {
  const damage = [];
  for (let tick = 0; tick < ticks; tick++) {
    player.step(world, keys, step, false);
    const harm = vitals.step(player, world, step);
    if (harm) damage.push(harm);
  }
  return damage;
}

test('survival inventories stack to 64, fill the hotbar first and report overflow', () => {
  const inventory = new Inventory();
  expect(inventory.slots).toHaveLength(INVENTORY_SIZE);
  expect(inventory.selected).toBe(Block.AIR);
  expect(inventory.add(Block.DIRT, 70)).toBe(0);
  expect(inventory.slots[0]).toEqual({ id: Block.DIRT, count: MAX_STACK });
  expect(inventory.slots[1]).toEqual({ id: Block.DIRT, count: 6 });
  expect(inventory.add(Block.STONE)).toBe(0);
  expect(inventory.slots[2]).toEqual({ id: Block.STONE, count: 1 });
  expect(inventory.add(Block.DIRT, 3)).toBe(0);
  expect(inventory.slots[1].count).toBe(9);
  expect(inventory.add(Block.WATER)).toBe(1);
  expect(inventory.add(Block.BEDROCK, 2)).toBe(2);
  expect(inventory.count(Block.DIRT)).toBe(73);

  const full = new Inventory();
  expect(full.add(Block.SAND, MAX_STACK * INVENTORY_SIZE + 5)).toBe(5);
  expect(full.add(Block.GLASS)).toBe(1);
});

test('placing consumes the selected stack and empties the slot', () => {
  const inventory = new Inventory();
  inventory.add(Block.BRICKS, 2);
  expect(inventory.consumeSelected()).toBe(true);
  expect(inventory.slots[0].count).toBe(1);
  expect(inventory.consumeSelected()).toBe(true);
  expect(inventory.slots[0]).toBeNull();
  expect(inventory.consumeSelected()).toBe(false);

  const creative = new Inventory('creative');
  const before = creative.serialize();
  expect(creative.consumeSelected()).toBe(true);
  expect(creative.serialize()).toEqual(before);
});

test('moving stacks swaps, combines up to the limit and pick fetches from the backpack', () => {
  const inventory = new Inventory();
  inventory.slots[0] = { id: Block.DIRT, count: 60 };
  inventory.slots[9] = { id: Block.DIRT, count: 10 };
  inventory.slots[10] = { id: Block.SAND, count: 4 };
  expect(inventory.move(9, 0)).toBe(true);
  expect(inventory.slots[0].count).toBe(64);
  expect(inventory.slots[9]).toEqual({ id: Block.DIRT, count: 6 });
  expect(inventory.move(9, 0)).toBe(true);
  expect(inventory.slots[0].count).toBe(6);
  expect(inventory.slots[9].count).toBe(64);
  expect(inventory.move(10, 0)).toBe(true);
  expect(inventory.slots[0].id).toBe(Block.SAND);
  expect(inventory.slots[10].id).toBe(Block.DIRT);
  expect(inventory.move(20, 0)).toBe(false);
  expect(inventory.move(0, 36)).toBe(false);

  inventory.select(4);
  inventory.pick(Block.DIRT);
  expect(inventory.index).toBe(4);
  expect(inventory.slots[4]).toEqual({ id: Block.DIRT, count: 64 });
  inventory.pick(Block.SAND);
  expect(inventory.index).toBe(0);
  inventory.pick(Block.COPPER);
  expect(inventory.index).toBe(0);

  const restored = Inventory.restore('survival', inventory.serialize(), 4);
  expect(restored.slots).toEqual(inventory.slots);
  expect(restored.index).toBe(4);
});

test('creative choices fill the selected slot from a palette of every placeable material', () => {
  const inventory = new Inventory('creative');
  expect(creativePalette).toContain(Block.COPPER);
  expect(creativePalette).not.toContain(Block.WATER);
  expect(creativePalette).not.toContain(Block.BEDROCK);
  inventory.select(3);
  expect(inventory.choose(3, Block.LEAVES)).toBe(true);
  expect(inventory.selected).toBe(Block.LEAVES);
  expect(inventory.choose(3, Block.BEDROCK)).toBe(false);
  expect(new Inventory().choose(0, Block.DIRT)).toBe(false);
});

test('blocks have hand-mining times and drop their survival materials', () => {
  for (const block of blocks) {
    if (block.id === Block.AIR || block.id === Block.WATER || block.id === Block.BEDROCK) {
      expect(block.hardness).toBe(Infinity);
    } else expect(block.hardness).toBeGreaterThan(0);
  }
  expect(blockDrop(Block.GRASS)).toBe(Block.DIRT);
  expect(blockDrop(Block.STONE)).toBe(Block.COBBLESTONE);
  expect(blockDrop(Block.COPPER)).toBe(Block.COPPER);
  expect(blockDrop(Block.GLASS)).toBe(Block.AIR);
  expect(blockDrop(Block.LEAVES, () => 0.1)).toBe(Block.LEAVES);
  expect(blockDrop(Block.LEAVES, () => 0.9)).toBe(Block.AIR);
});

test('mining takes the block time, restarts on a new target and never breaks bedrock', () => {
  const world = loadedWorld();
  world.set(6, TEST_Y, 4, Block.STONE);
  world.set(6, TEST_Y + 1, 4, Block.DIRT);
  const stone = pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [1, 0, 0]);
  const dirt = pickBlock(world, [2.5, TEST_Y + 1.5, 4.5], [1, 0, 0]);
  const mining = new Mining();
  expect(mining.stage).toBe(-1);
  let broken = null;
  let ticks = 0;
  const stages = new Set();
  while (!broken && ticks < 1000) {
    broken = mining.update(stone, 0.25);
    if (!broken) stages.add(mining.stage);
    ticks++;
  }
  // Stone is a pick block, so bare hands take longer.
  expect(ticks * 0.25).toBeCloseTo(blocks[Block.STONE].hardness * UNSUITED, 5);
  expect([...stages].sort()).toEqual([0, 1, 2, 3].slice(0, CRACK_STAGES));
  expect(broken).toBe(stone);

  mining.update(stone, 1);
  expect(mining.update(dirt, 0.3)).toBeNull();
  expect(mining.fraction).toBeCloseTo(0.6);
  expect(mining.update(null, 0.3)).toBeNull();
  expect(mining.fraction).toBe(0);

  const bedrock = { cell: [0, 0, 0], previous: null, normal: null, material: Block.BEDROCK };
  for (let tick = 0; tick < 100; tick++) expect(mining.update(bedrock, 10)).toBeNull();
});

test('harvesting removes the block, collects the drop and reports a full inventory', () => {
  const world = loadedWorld();
  world.set(6, TEST_Y, 4, Block.STONE);
  const inventory = new Inventory();
  inventory.add(Item.TIMBER_PICK);
  const hit = pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [1, 0, 0]);
  expect(harvest(world, hit, inventory)).toEqual({
    drop: Block.COBBLESTONE, bonus: Block.AIR, lost: 0, bonusLost: false, unsuited: false, broke: false,
  });
  expect(world.get(6, TEST_Y, 4)).toBe(Block.AIR);
  expect(inventory.count(Block.COBBLESTONE)).toBe(1);
  expect(harvest(world, hit, inventory)).toBeNull();

  world.set(6, TEST_Y, 4, Block.DIRT);
  const full = new Inventory();
  full.add(Block.SAND, MAX_STACK * INVENTORY_SIZE);
  expect(harvest(world, pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [1, 0, 0]), full)).toEqual({
    drop: Block.DIRT, bonus: Block.AIR, lost: 1, bonusLost: false, unsuited: false, broke: false,
  });
  expect(harvest(world, { cell: [6, 0, 4], previous: null, normal: null, material: world.get(6, 0, 4) }, full)).toBeNull();
});

test('falls past three blocks deal damage, while jumps and water landings do not', () => {
  const world = loadedWorld();
  floor(world, TEST_Y);
  const player = new Player(world);
  const vitals = new Vitals();
  player.feet = [8.5, TEST_Y, 8.5];
  simulate(world, player, vitals, 5);
  player.step(world, new Set(), step, true);
  expect(simulate(world, player, vitals, 120)).toEqual([]);
  expect(vitals.health).toBe(survivalDefaults.maxHealth);

  player.feet = [8.5, TEST_Y + 9.5, 8.5];
  const damage = simulate(world, player, vitals, 240);
  expect(damage).toEqual([{ amount: 6, cause: 'fall' }]);
  expect(vitals.health).toBe(14);
  expect(player.grounded).toBe(true);

  for (let x = 6; x < 11; x++) {
    for (let z = 6; z < 11; z++) {
      for (let y = TEST_Y; y < TEST_Y + 3; y++) world.set(x, y, z, Block.WATER);
    }
  }
  player.feet = [8.5, TEST_Y + 12, 8.5];
  expect(simulate(world, player, vitals, 360)).toEqual([]);
});

test('air runs out underwater, drowning repeats, and air and health recover on land', () => {
  const world = loadedWorld();
  floor(world, TEST_Y);
  for (let y = TEST_Y; y < TEST_Y + 4; y++) world.set(8, y, 8, Block.WATER);
  const player = new Player(world);
  const vitals = new Vitals();
  player.feet = [8.5, TEST_Y, 8.5];
  const seconds = ticks => ticks * 120;
  expect(simulate(world, player, vitals, seconds(survivalDefaults.maxAir) - 2)).toEqual([]);
  expect(vitals.air).toBeGreaterThan(0);
  const damage = simulate(world, player, vitals, seconds(3) + 2);
  expect(vitals.air).toBe(0);
  expect(damage.map(entry => entry.cause)).toEqual(['drowning', 'drowning', 'drowning']);
  expect(vitals.health).toBe(survivalDefaults.maxHealth - 3 * survivalDefaults.drownDamage);

  world.set(8, TEST_Y, 8, Block.AIR);
  world.set(8, TEST_Y + 1, 8, Block.AIR);
  simulate(world, player, vitals, seconds(survivalDefaults.regenInterval * 2) + 2);
  expect(vitals.air).toBe(survivalDefaults.maxAir);
  expect(vitals.health).toBe(survivalDefaults.maxHealth - 6 + 2);

  vitals.health = 1;
  simulate(world, player, vitals, 1);
  expect(vitals.damage(5)).toBe(1);
  expect(vitals.dead).toBe(true);
  expect(vitals.step(player, world, step)).toBeNull();
  vitals.reset();
  expect(vitals.serialize()).toEqual({
    health: survivalDefaults.maxHealth, air: survivalDefaults.maxAir, food: survivalDefaults.maxFood, exhaustion: 0,
  });
});

test('respawning returns the player to the deterministic spawn', () => {
  const world = loadedWorld();
  const player = new Player(world);
  player.feet = [3, 90, -4];
  player.velocityY = -12;
  player.respawn();
  expect(player.feet).toEqual(world.terrain.spawn());
  expect(player.velocityY).toBe(0);
});

test('crack overlays use transparent tiles and a closed unit cube', () => {
  for (let stage = 0; stage < CRACK_STAGES; stage++) {
    const pixels = texturePixels('crack' + stage);
    let cracked = 0;
    for (let index = 3; index < pixels.length; index += 4) if (pixels[index]) cracked++;
    expect(cracked).toBeGreaterThan(0);
    expect(cracked).toBeLessThan(256);
    if (stage) {
      const previous = texturePixels('crack' + (stage - 1));
      for (let index = 3; index < pixels.length; index += 4) if (previous[index]) expect(pixels[index]).toBeGreaterThan(0);
    }
  }
  const cube = cubeVertices('crack0');
  expect(cube.length).toBe(36 * 6);
  for (let index = 0; index < cube.length; index += 6) {
    for (let axis = 0; axis < 3; axis++) expect(Math.abs(cube[index + axis] - 0.5)).toBeCloseTo(0.504);
  }
});

test('inventory and death screens are reachable only from active play', () => {
  const app = new AppState();
  for (const view of ['create', 'loading', 'playing', 'inventory', 'playing', 'dead', 'playing', 'inventory', 'paused']) {
    app.move(view);
  }
  expect(() => app.move('dead')).toThrow();
  app.move('playing');
  app.move('dead');
  expect(() => app.move('paused')).toThrow();
  app.move('saving');
});

/** @param {(store: WorldStore, base: string) => Promise<void>} check */
async function withStore(check) {
  const base = await mkdtemp(join(tmpdir(), 'wildstrata-'));
  try {
    const store = new WorldStore(base);
    await store.prepare();
    await check(store, base);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

test('version 1 worlds open as Creative with their hotbar and save as version 7', () => withStore(async (store, base) => {
  const created = await store.create({ name: 'Legacy', seed: 6138 });
  const id = created.info.id;
  const legacy = {
    formatVersion: 1, terrainVersion: 1, info: created.info, terrain: created.terrain,
    time: 0.4, dayMinutes: 20, edits: [['0,0', [[1000, 3, 10]]]],
    player: { feet: [1, 70, 2], yaw: 1, pitch: 0, index: 2, slots: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
  };
  await writeFile(join(base, 'worlds', id, 'world.json'), JSON.stringify(legacy));
  const { snapshot } = await store.load(id);
  expect(snapshot.formatVersion).toBe(7);
  expect(snapshot.mode).toBe('creative');
  expect(snapshot.edits).toEqual(legacy.edits);
  expect(snapshot.player.slots.slice(0, 9)).toEqual([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1]]);
  expect(snapshot.player.slots.slice(9).every(slot => slot === null)).toBe(true);
  expect(snapshot.player).toMatchObject({ feet: [1, 70, 2], index: 2, health: 20, air: 10, food: 20, exhaustion: 0 });
  const inventory = Inventory.restore(snapshot.mode, snapshot.player.slots, snapshot.player.index);
  expect(inventory.creative).toBe(true);
  expect(inventory.selected).toBe(3);

  await store.save(id, snapshot);
  const written = JSON.parse(await readFile(join(base, 'worlds', id, 'world.json'), 'utf8'));
  expect(written).toMatchObject({ formatVersion: 7, mode: 'creative' });
  expect((await store.list())[0]).toMatchObject({ mode: 'creative' });
  expect(() => validateSnapshot({ ...legacy, player: { ...legacy.player, slots: [1, 2] } }, id)).toThrow('player state');
}));

test('survival worlds validate stacks, health, air, food and keep their game mode', () => withStore(async store => {
  const survival = await store.create({ name: 'Trail', seed: 4 });
  expect(survival.mode).toBe('survival');
  const creative = await store.create({ name: 'Studio', seed: 4, mode: 'creative' });
  expect(creative.mode).toBe('creative');
  await expect(store.create({ name: 'Bad', seed: 4, mode: 'hardcore' })).rejects.toThrow('Game mode');
  const id = survival.info.id;
  const slots = Array(36).fill(null);
  const player = { feet: [0, 70, 0], yaw: 0, pitch: 0, index: 0, slots, armor: [null, null, null], health: 20, air: 10, food: 20, exhaustion: 0 };
  expect(validateSnapshot({ ...survival, player }, id).player).toEqual(player);
  const invalid = [
    { ...player, slots: slots.slice(1) },
    { ...player, slots: [[Block.DIRT, 65], ...slots.slice(1)] },
    { ...player, slots: [[Block.DIRT, 0], ...slots.slice(1)] },
    { ...player, slots: [[Block.WATER, 1], ...slots.slice(1)] },
    { ...player, slots: [[Block.BEDROCK, 1], ...slots.slice(1)] },
    { ...player, health: 0 },
    { ...player, health: 2.5 },
    { ...player, air: 11 },
    { ...player, food: 21 },
    { ...player, food: 2.5 },
    { ...player, food: undefined },
    { ...player, exhaustion: survivalDefaults.exhaustionPerFood },
    { ...player, exhaustion: -1 },
    { ...player, index: 9 },
  ];
  for (const value of invalid) expect(() => validateSnapshot({ ...survival, player: value }, id)).toThrow('player state');
  expect(() => validateSnapshot({ ...survival, mode: 'spectator' }, id)).toThrow('Game mode');
  await expect(store.save(id, { ...survival, mode: 'creative' })).rejects.toThrow('identity');
  await store.save(id, { ...survival, player });
  expect((await store.load(id)).snapshot.player).toEqual(player);
}));
