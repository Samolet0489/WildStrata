import { describe, expect, it } from 'vitest';
import { Block, blocks } from '../src/blocks.js';
import { ARMOR_POINT, Item, armorOf, getItem, itemName } from '../src/items.js';
import { Inventory } from '../src/inventory.js';
import { blocker, recipes } from '../src/recipes.js';
import { fuels, smelting } from '../src/furnace.js';
import { MAX_LIGHT, OPEN_SKY, lightChunk, unpack } from '../src/lighting.js';
import { buildChunkMesh, VERTEX_SIZE } from '../src/mesher.js';
import { Player, editBlock } from '../src/player.js';
import { breakTime, fallenPost } from '../src/survival.js';
import { CREATURE_STEP, Creature, FADE_TIME, Fauna, species } from '../src/creatures.js';
import { buildCreatureMeshes, models } from '../src/creature-models.js';
import { daylight } from '../src/atmosphere.js';
import { initialSnapshot, validateSnapshot } from '../src/save-format.js';
import { World, chunkKey, pickBlock } from '../src/world.js';
import { texturePixels } from '../src/textures.js';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const TEST_Y = 106;

/** A loaded world with an empty stretch of air from TEST_Y - 8 to the sky, above x and z 0 to 31. */
function openWorld(renderDistance = 1) {
  const world = new World(undefined, { renderDistance, generationBudget: (renderDistance * 2 + 1) ** 2 });
  world.stream(8, 8);
  return world;
}

/** Light every loaded chunk, as meshing does. @param {World} world */
function lightAll(world) {
  for (const chunk of world.chunks.values()) lightChunk(world, chunk);
}

/** @param {World} world @param {number} x @param {number} y @param {number} z */
function light(world, x, y, z) {
  return unpack(/** @type {number} */ (world.lightAt(x, y, z)));
}

/** Stone walls, floor and roof around the cells from (x0, y0, z0) to (x1, y1, z1).
 * @param {World} world @param {number[]} min @param {number[]} max */
function room(world, [x0, y0, z0], [x1, y1, z1]) {
  for (let x = x0 - 1; x <= x1 + 1; x++) {
    for (let y = y0 - 1; y <= y1 + 1; y++) {
      for (let z = z0 - 1; z <= z1 + 1; z++) {
        const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1;
        world.set(x, y, z, inside ? Block.AIR : Block.STONE);
      }
    }
  }
}

describe('light', () => {
  it('fills open air with sky light and leaves a closed room dark', () => {
    const world = openWorld();
    room(world, [4, TEST_Y, 4], [8, TEST_Y + 2, 8]);
    expect(world.lightAt(6, TEST_Y, 6)).toBeNull();
    lightAll(world);
    expect(light(world, 6, TEST_Y + 6, 6)).toEqual({ sky: MAX_LIGHT, block: 0 });
    expect(light(world, 6, TEST_Y + 1, 6)).toEqual({ sky: 0, block: 0 });
    expect(world.lightAt(6, 200, 6)).toBe(OPEN_SKY);
  });

  it('spreads sky light under a roof one level a block, and around corners', () => {
    const world = openWorld();
    // A stone roof over x 0–15 at TEST_Y + 2, open on every side, above a stone floor.
    for (let x = 0; x < 16; x++) {
      for (let z = 0; z < 16; z++) {
        world.set(x, TEST_Y + 2, z, Block.STONE);
        world.set(x, TEST_Y - 1, z, Block.STONE);
      }
    }
    lightAll(world);
    expect(light(world, -1, TEST_Y, 8).sky).toBe(MAX_LIGHT);
    expect(light(world, 0, TEST_Y, 8).sky).toBe(MAX_LIGHT - 1);
    expect(light(world, 3, TEST_Y, 8).sky).toBe(MAX_LIGHT - 4);
    // The middle is 7 or 8 blocks from the nearest open side.
    expect(light(world, 7, TEST_Y, 7).sky).toBe(MAX_LIGHT - 8);
  });

  it('spreads torch light through air, across chunk borders, and not through walls', () => {
    const world = openWorld();
    room(world, [10, TEST_Y, 4], [21, TEST_Y + 2, 8]);
    world.set(10, TEST_Y - 2, 6, Block.STONE);
    expect(world.set(14, TEST_Y, 6, Block.TORCH)).toBe(true);
    lightAll(world);
    expect(light(world, 14, TEST_Y, 6)).toEqual({ sky: 0, block: 14 });
    expect(light(world, 15, TEST_Y, 6).block).toBe(13);
    // x 16 is in the next chunk.
    expect(light(world, 16, TEST_Y, 6).block).toBe(12);
    expect(light(world, 21, TEST_Y + 2, 8).block).toBe(14 - 7 - 2 - 2);
    // The stone walls stop the light: the air just outside is dark below the roof line.
    expect(light(world, 14, TEST_Y, 2).block).toBe(0);
  });

  it('keeps chunk light with the chunk and relights the chunks around a change', () => {
    const world = openWorld();
    lightAll(world);
    world.dirtyMeshes.clear();
    // Stone over stone changes no light: only the chunk is remeshed.
    expect(world.get(8, 3, 8)).toBe(Block.STONE);
    world.set(8, 3, 8, Block.COBBLESTONE);
    expect([...world.dirtyMeshes]).toEqual([chunkKey(0, 0)]);
    world.dirtyMeshes.clear();
    world.set(8, TEST_Y, 8, Block.TORCH);
    expect(world.dirtyMeshes.size).toBe(9);
    expect(world.chunkAt(0, 0)?.light).toBeInstanceOf(Uint8Array);
  });

  it('packs each face with the light of the cell it faces, and draws torches as crossed quads', () => {
    const world = openWorld();
    room(world, [4, TEST_Y, 4], [8, TEST_Y + 2, 8]);
    world.set(6, TEST_Y, 6, Block.TORCH);
    const chunk = /** @type {import('../src/world.js').Chunk} */ (world.chunkAt(0, 0));
    const { opaque } = buildChunkMesh(world, chunk);
    /** Light packed on a cell's top face, found by the corner nearest the origin of its 6 vertices.
     * @param {number} x @param {number} y @param {number} z */
    const topLight = (x, y, z) => {
      for (let face = 0; face < opaque.length; face += VERTEX_SIZE * 6) {
        const value = opaque[face + 5];
        if (Math.floor((value % 16) / 2) !== 2 || opaque[face + 1] !== y + 1) continue;
        let minX = Infinity;
        let minZ = Infinity;
        for (let vertex = face; vertex < face + VERTEX_SIZE * 6; vertex += VERTEX_SIZE) {
          minX = Math.min(minX, opaque[vertex]);
          minZ = Math.min(minZ, opaque[vertex + 2]);
        }
        if (minX === x && minZ === z) return Math.floor(value / 16);
      }
      return -1;
    };
    // The floor beside the torch faces a cell with block light 13 and no sky.
    expect(unpack(topLight(5, TEST_Y - 1, 6))).toEqual({ sky: 0, block: 13 });
    // The roof faces open sky.
    expect(unpack(topLight(6, TEST_Y + 3, 6))).toEqual({ sky: MAX_LIGHT, block: 0 });
    const torchVertices = [];
    for (let index = 0; index < opaque.length; index += VERTEX_SIZE) {
      const x = opaque[index];
      const z = opaque[index + 2];
      if (x > 6 && x < 7 && z > 6 && z < 7) torchVertices.push(index);
    }
    expect(torchVertices).toHaveLength(2 * 2 * 6);
    expect(Math.floor(opaque[torchVertices[0] + 5] / 16)).toBe(14);
  });
});

describe('torches and charcoal', () => {
  it('have stable IDs, original art and their recipes', () => {
    expect(Block.TORCH).toBe(16);
    expect(blocks[Block.TORCH]).toMatchObject({ solid: false, light: 14, post: true });
    expect(breakTime(Block.TORCH)).toBeLessThan(0.1);
    expect(Item).toMatchObject({ CHARCOAL: 265, COPPER_HELM: 266, COPPER_MAIL: 267, COPPER_BOOTS: 268 });
    expect(smelting.get(Block.OAK_LOG)).toBe(Item.CHARCOAL);
    expect(fuels.get(Item.CHARCOAL)).toBeGreaterThan(fuels.get(Block.OAK_PLANKS) ?? 0);
    const torch = recipes.find(entry => entry.key === 'torch');
    expect(torch).toMatchObject({ output: { id: Block.TORCH, count: 4 }, workbench: false });
    const inventory = new Inventory();
    inventory.add(Item.HANDLE, 1);
    inventory.add(Item.CHARCOAL, 1);
    expect(blocker(inventory, /** @type {any} */ (torch), false)).toBeNull();
    expect(itemName(Block.TORCH)).toBe('Torch');
    expect(getItem(Block.TORCH)?.plural).toBe('Torches');
    for (const tile of ['torch', 'charcoal', 'copperHelm', 'copperMail', 'copperBoots', 'gloamerHide', 'gloamerFace']) {
      expect(texturePixels(tile).some(value => value > 0)).toBe(true);
    }
  });

  it('stand only on solid blocks, and fall when the block under them goes', () => {
    const world = openWorld();
    const player = new Player(world);
    player.feet = [20.5, TEST_Y, 20.5];
    world.set(6, TEST_Y - 1, 6, Block.STONE);
    world.set(9, TEST_Y - 1, 6, Block.GLASS);
    const onStone = pickBlock(world, [6.5, TEST_Y + 1.5, 6.5], [0, -1, 0]);
    expect(editBlock(world, player, onStone, Block.TORCH)).toBe(true);
    expect(world.get(6, TEST_Y, 6)).toBe(Block.TORCH);
    const onGlass = pickBlock(world, [9.5, TEST_Y + 1.5, 6.5], [0, -1, 0]);
    expect(editBlock(world, player, onGlass, Block.TORCH)).toBe(false);
    // Against the side of a block, with air below: refused.
    const side = pickBlock(world, [4.5, TEST_Y - 1 + 0.5, 6.5], [1, 0, 0]);
    expect(side?.previous).toEqual([5, TEST_Y - 1, 6]);
    expect(editBlock(world, player, side, Block.TORCH)).toBe(false);
    expect(fallenPost(world, [6, TEST_Y - 1, 6])).toBe(Block.AIR);
    world.set(6, TEST_Y - 1, 6, Block.AIR);
    expect(fallenPost(world, [6, TEST_Y - 1, 6])).toBe(Block.TORCH);
    expect(world.get(6, TEST_Y, 6)).toBe(Block.AIR);
  });
});

describe('armor', () => {
  it('is crafted from copper at a workbench and worn in its own slot', () => {
    for (const [key, id, copper] of /** @type {const} */ ([['copper-helm', Item.COPPER_HELM, 3], ['copper-mail', Item.COPPER_MAIL, 5], ['copper-boots', Item.COPPER_BOOTS, 2]])) {
      expect(recipes.find(entry => entry.key === key)).toMatchObject({ output: { id, count: 1 }, inputs: [{ id: Block.COPPER, count: copper }], workbench: true });
    }
    const inventory = new Inventory();
    inventory.add(Item.COPPER_MAIL);
    inventory.add(Item.COPPER_HELM);
    inventory.add(Block.DIRT, 3);
    expect(inventory.slots[0]).toEqual({ id: Item.COPPER_MAIL, count: 1, wear: 0 });
    expect(inventory.equip(2)).toBe(false);
    expect(inventory.equip(0)).toBe(true);
    expect(inventory.armor).toEqual([null, { id: Item.COPPER_MAIL, count: 1, wear: 0 }, null]);
    expect(inventory.equip(1)).toBe(true);
    expect(inventory.armorPoints).toBe(6);
    // Swap a second helm with the worn one.
    inventory.add(Item.COPPER_HELM);
    inventory.slots[0].wear = 40;
    expect(inventory.equip(0)).toBe(true);
    expect(inventory.slots[0]).toEqual({ id: Item.COPPER_HELM, count: 1, wear: 0 });
    // Take the mail off onto dirt: refused, then onto an empty slot.
    expect(inventory.unequip(1, 2)).toBe(false);
    expect(inventory.unequip(1, 5)).toBe(true);
    expect(inventory.armorPoints).toBe(2);
    expect(new Inventory('creative').equip(0)).toBe(false);
  });

  it('reduces creature damage, wears with each hit, and breaks', () => {
    const inventory = new Inventory();
    expect(inventory.protect(3)).toBe(3);
    inventory.armor = [
      { id: Item.COPPER_HELM, count: 1, wear: 0 }, { id: Item.COPPER_MAIL, count: 1, wear: 0 },
      { id: Item.COPPER_BOOTS, count: 1, wear: 79 },
    ];
    expect(inventory.armorPoints).toBe(7);
    expect(inventory.protect(3)).toBe(Math.round(3 * (1 - 7 * ARMOR_POINT)));
    expect(inventory.protect(3)).toBeLessThan(3);
    expect(inventory.protect(0.1)).toBe(1);
    expect(inventory.wearArmor()).toEqual([Item.COPPER_BOOTS]);
    expect(inventory.armor[2]).toBeNull();
    expect(inventory.armor[0]?.wear).toBe(1);
    const restored = Inventory.restore('survival', Array(36).fill(null), 0, inventory.serializeArmor());
    expect(restored.armor).toEqual(inventory.armor);
    expect(armorOf(Item.COPPER_MAIL)).toMatchObject({ slot: 'body', points: 4 });
  });
});

describe('the gloamer', () => {
  /** A stone floor at TEST_Y - 1 over x and z 0–15, open to the sky. */
  function field() {
    const world = openWorld();
    for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) world.set(x, TEST_Y - 1, z, Block.STONE);
    lightAll(world);
    return world;
  }

  it('is original and hostile, and drops gloam shards', () => {
    expect(species.gloamer).toMatchObject({ hostile: true, drop: { id: Item.GLOAM_SHARD, min: 1, max: 2 }, attack: 3 });
    expect(models.gloamer.length).toBeGreaterThan(4);
    for (const piece of models.gloamer) {
      for (const axis of [0, 2]) {
        expect(Math.abs(piece.min[axis])).toBeLessThanOrEqual(species.gloamer.radius);
        expect(Math.abs(piece.max[axis])).toBeLessThanOrEqual(species.gloamer.radius);
      }
      expect(piece.max[1]).toBeLessThanOrEqual(species.gloamer.height);
    }
  });

  it('spawns only in the dark: at night under the sky, and never by a torch', () => {
    const world = field();
    const fauna = new Fauna();
    expect(fauna.darkEnough(world, 8, TEST_Y, 8, daylight(0.5))).toBe(false);
    expect(fauna.darkEnough(world, 8, TEST_Y, 8, daylight(0))).toBe(true);
    // Not inside a block, and not in the air above nothing.
    expect(fauna.darkEnough(world, 8, TEST_Y - 1, 8, 0)).toBe(false);
    expect(fauna.darkEnough(world, 8, TEST_Y + 3, 8, 0)).toBe(false);
    world.set(10, TEST_Y, 8, Block.TORCH);
    lightAll(world);
    expect(fauna.darkEnough(world, 8, TEST_Y, 8, 0)).toBe(false);
    expect(fauna.darkEnough(world, 6, TEST_Y, 8, 0)).toBe(false);
    // 14 blocks from the torch its light is gone.
    expect(fauna.darkEnough(world, 2, TEST_Y, 2, 0)).toBe(true);
    expect(fauna.darkEnough(world, 15, TEST_Y, 15, 0)).toBe(true);
  });

  it('spawns at night away from the player, up to its cap, and only with hostiles on', () => {
    const world = openWorld(3);
    lightAll(world);
    const fauna = new Fauna({ cap: 0 }, () => 0.5);
    for (let second = 0; second < 60; second++) fauna.update(world, [8, 80, 8], 1, { hostiles: false, daylight: 0 });
    expect(fauna.creatures).toEqual([]);
    for (let second = 0; second < 60; second++) fauna.update(world, [8, 80, 8], 0.25, { hostiles: true, daylight: 0 });
    const hostiles = fauna.creatures.filter(creature => creature.species.hostile);
    expect(hostiles.length).toBeGreaterThan(0);
    expect(hostiles.length).toBeLessThanOrEqual(fauna.settings.hostileCap);
    // Turning hostiles off releases them.
    fauna.update(world, [8, 80, 8], CREATURE_STEP);
    expect(fauna.creatures.filter(creature => creature.species.hostile)).toEqual([]);
  });

  it('chases and strikes the player once a second, and does not flee when struck', () => {
    const world = field();
    const fauna = new Fauna({ cap: 0, hostileCap: 0 });
    const player = /** @type {[number, number, number]} */ ([12.5, TEST_Y, 8.5]);
    const hunter = new Creature(99, species.gloamer, [4.5, TEST_Y, 8.5], 0);
    fauna.creatures = [hunter];
    let damage = 0;
    for (let tick = 0; tick < 4 / CREATURE_STEP; tick++) damage += fauna.update(world, player, CREATURE_STEP, { hostiles: true, daylight: 0 });
    expect(hunter.feet[0]).toBeGreaterThan(11);
    expect(damage).toBeGreaterThanOrEqual(species.gloamer.attack);
    expect(damage % species.gloamer.attack).toBe(0);
    expect(damage).toBeLessThanOrEqual(species.gloamer.attack * 3);
    fauna.strike(hunter, 4, player);
    expect(hunter.flee).toBe(0);
    expect(hunter.hurt).toBeGreaterThan(0);
    expect(fauna.strike(hunter, 20, player)).toMatchObject({ defeated: true, drop: { id: Item.GLOAM_SHARD } });
  });

  it('fades away in daylight under open sky and shrinks as it goes', () => {
    const world = field();
    const fauna = new Fauna({ cap: 0, hostileCap: 0 });
    fauna.creatures = [new Creature(7, species.gloamer, [8.5, TEST_Y, 8.5], 0)];
    for (let tick = 0; tick < (FADE_TIME / 2) / CREATURE_STEP; tick++) fauna.update(world, [30, TEST_Y, 30], CREATURE_STEP, { hostiles: true, daylight: 1 });
    expect(fauna.creatures).toHaveLength(1);
    const half = buildCreatureMeshes(fauna.creatures, [8.5, TEST_Y, 8.5]).normal;
    let top = 0;
    for (let index = 1; index < half.length; index += VERTEX_SIZE) top = Math.max(top, half[index]);
    expect(top).toBeLessThan(species.gloamer.height * 0.6);
    for (let tick = 0; tick < FADE_TIME / CREATURE_STEP; tick++) fauna.update(world, [30, TEST_Y, 30], CREATURE_STEP, { hostiles: true, daylight: 1 });
    expect(fauna.creatures).toEqual([]);
  });
});

describe('save format 7', () => {
  const snapshot = () => initialSnapshot({ id: ID, name: 'Lantern', seed: 7, createdAt: '2026-12-16T10:00:00.000Z', lastPlayedAt: null });
  const slots = (/** @type {unknown[]} */ ...first) => [...first, ...Array(36 - first.length).fill(null)];
  const player = { feet: [0, 70, 0], yaw: 0, pitch: 0, index: 0, slots: slots(), health: 20, air: 10, food: 20, exhaustion: 0 };
  const armor = [[Item.COPPER_HELM, 1, 5], null, [Item.COPPER_BOOTS, 1, 0]];

  it('stores worn armor, torches and charcoal', () => {
    const save = { ...snapshot(), player: { ...player, slots: slots([Block.TORCH, 12], [Item.CHARCOAL, 3]), armor },
      edits: [['0,0', [[1000, 0, Block.TORCH]]]] };
    expect(validateSnapshot(save, ID).player?.armor).toEqual(armor);
  });

  it('rejects misplaced or worn-out armor, and light items in older files', () => {
    const save = { ...snapshot(), player: { ...player, armor } };
    for (const bad of [
      [null, null], [[Item.COPPER_BOOTS, 1, 0], null, null], [[Item.COPPER_HELM, 1, 90], null, null], [[Block.DIRT, 1], null, null],
    ]) expect(() => validateSnapshot({ ...save, player: { ...player, armor: bad } }, ID)).toThrow('player state');
    expect(() => validateSnapshot({ ...save, player: { ...player, armor: undefined } }, ID)).toThrow('player state');
    const version6 = { ...snapshot(), formatVersion: 6, terrainVersion: 1, player };
    expect(validateSnapshot(version6, ID)).toMatchObject({ formatVersion: 9, player: { armor: [null, null, null] } });
    expect(() => validateSnapshot({ ...version6, player: { ...player, armor: [null, null, null] } }, ID)).toThrow('player state');
    expect(() => validateSnapshot({ ...version6, player: { ...player, slots: slots([Item.CHARCOAL, 1]) } }, ID)).toThrow('player state');
    expect(() => validateSnapshot({ ...version6, player: { ...player, slots: slots([Block.TORCH, 1]) } }, ID)).toThrow('player state');
    expect(() => validateSnapshot({ ...version6, edits: [['0,0', [[1000, 0, Block.TORCH]]]] }, ID)).toThrow('material edit');
    const furnace = [7, 104, 0, null, null, [Item.CHARCOAL, 1], 0, 0, 0];
    const kiln = { edits: [['0,0', [[1000, 3, Block.FURNACE]]]], furnaces: [furnace] };
    expect(validateSnapshot({ ...snapshot(), ...kiln }, ID).furnaces).toEqual([furnace]);
    expect(() => validateSnapshot({ ...version6, ...kiln }, ID)).toThrow('furnace');
  });
});
