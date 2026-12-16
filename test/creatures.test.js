import { describe, expect, it } from 'vitest';
import { World } from '../src/world.js';
import { Block } from '../src/blocks.js';
import { Item } from '../src/items.js';
import { collides } from '../src/player.js';
import { CREATURE_STEP, Fauna, rayBox, species } from '../src/creatures.js';
import { buildCreatureMeshes, models } from '../src/creature-models.js';
import { VERTEX_SIZE } from '../src/mesher.js';
import { texturePixels } from '../src/textures.js';

const TEST_Y = 106;

/** A small deterministic generator, so creature behavior repeats. @param {number} seed */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** A loaded world with a grass floor high above the terrain, from 0 to `size` on X and Z. */
function meadow(size = 16, renderDistance = 1) {
  const world = new World(undefined, { renderDistance, generationBudget: (renderDistance * 2 + 1) ** 2 });
  world.stream(8, 8);
  for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) world.set(x, TEST_Y - 1, z, Block.GRASS);
  return world;
}

/** @param {Fauna} fauna @param {World} world @param {number} seconds */
function run(fauna, world, seconds, center = [8, TEST_Y, 8]) {
  for (let tick = 0; tick < Math.round(seconds / CREATURE_STEP); tick++) fauna.update(world, center, CREATURE_STEP);
}

describe('creature species', () => {
  it('are original, passive and drop raw meat', () => {
    expect(Object.keys(species)).toEqual(['mossback', 'pebblefowl', 'gloamer']);
    expect(species.mossback.hostile || species.pebblefowl.hostile).toBe(false);
    expect(species.mossback.drop).toMatchObject({ id: Item.RAW_HAUNCH, min: 1, max: 2 });
    expect(species.pebblefowl.drop).toMatchObject({ id: Item.RAW_FOWL, min: 1, max: 1 });
    for (const [kind, parts] of Object.entries(models)) {
      const { radius, height } = species[/** @type {'mossback'|'pebblefowl'} */ (kind)];
      for (const part of parts) {
        // The models fit their collision boxes, allowing the head to reach a little past the body.
        expect(part.min[1]).toBeGreaterThanOrEqual(0);
        expect(part.max[1]).toBeLessThanOrEqual(height);
        expect(Math.max(Math.abs(part.min[0]), Math.abs(part.max[0]))).toBeLessThanOrEqual(radius);
      }
    }
    for (const tile of ['mossbackHide', 'mossbackBack', 'mossbackFace', 'mossbackLeg', 'fowlFeather', 'fowlFace',
      'fowlLeg', 'berries', 'rawHaunch', 'rawFowl']) {
      expect(texturePixels(tile).some(value => value > 0)).toBe(true);
    }
  });
});

describe('spawning', () => {
  it('places creatures only on suitable, loaded, open ground', () => {
    const world = meadow();
    const fauna = new Fauna({}, seeded(1));
    const mossback = fauna.spawn(world, 'mossback', 4, 4);
    expect(mossback?.feet).toEqual([4.5, TEST_Y, 4.5]);
    expect(fauna.spawn(world, 'mossback', 400, 400)).toBeNull();
    world.set(5, TEST_Y - 1, 5, Block.SAND);
    expect(fauna.spawn(world, 'mossback', 5, 5)).toBeNull();
    expect(fauna.spawn(world, 'pebblefowl', 5, 5)).not.toBeNull();
    world.set(6, TEST_Y, 6, Block.WATER);
    expect(fauna.spawn(world, 'pebblefowl', 6, 6)).toBeNull();
    world.set(7, TEST_Y + 1, 7, Block.STONE);
    world.set(7, TEST_Y, 7, Block.AIR);
    expect(fauna.spawn(world, 'mossback', 7, 7)).toBeNull();
    expect(fauna.creatures).toHaveLength(2);
  });

  it('spawns groups that suit the biome and stays within the cap', () => {
    const world = new World(undefined, { renderDistance: 3, generationBudget: 49 });
    world.stream(8, 8);
    const fauna = new Fauna({ cap: 6, minSpawnDistance: 4, maxSpawnDistance: 40 }, seeded(7));
    for (let attempt = 0; attempt < 400; attempt++) fauna.trySpawn(world, [8, 60, 8]);
    expect(fauna.creatures.length).toBeGreaterThan(0);
    expect(fauna.creatures.length).toBeLessThanOrEqual(6);
    for (const creature of fauna.creatures) {
      const [x, , z] = creature.feet;
      expect(world.isLoaded(x, z)).toBe(true);
      expect(creature.species.biomes).toContain(world.terrain.column(Math.floor(x), Math.floor(z)).biome);
      expect(collides(world, creature.feet, creature.species)).toBe(false);
    }
  });
});

describe('movement', () => {
  it('wanders without entering unloaded terrain or solid blocks', () => {
    const world = meadow(48, 1);
    const fauna = new Fauna({ cap: 0, despawnDistance: 1000 }, seeded(3));
    for (const [x, z] of [[2, 2], [8, 8], [13, 3], [3, 13]]) fauna.spawn(world, 'mossback', x, z);
    fauna.spawn(world, 'pebblefowl', 10, 10);
    let walked = 0;
    for (let second = 0; second < 90; second++) {
      const before = fauna.creatures.map(creature => [...creature.feet]);
      run(fauna, world, 1);
      fauna.creatures.forEach((creature, index) => {
        walked += Math.hypot(creature.feet[0] - before[index][0], creature.feet[2] - before[index][2]);
        expect(world.isLoaded(creature.feet[0], creature.feet[2])).toBe(true);
        expect(collides(world, creature.feet, creature.species)).toBe(false);
      });
    }
    expect(fauna.creatures).toHaveLength(5);
    expect(walked).toBeGreaterThan(20);
  });

  it('steps up one block but not two, and falls under gravity', () => {
    const world = meadow();
    const fauna = new Fauna({ cap: 0 }, seeded(5));
    const climber = /** @type {import('../src/creatures.js').Creature} */ (fauna.spawn(world, 'mossback', 4, 8));
    // A one-block ledge from X 7 to the edge of the meadow.
    for (let x = 7; x < 16; x++) for (let z = 0; z < 16; z++) world.set(x, TEST_Y, z, Block.STONE);
    // Face east (+X) and keep walking.
    const east = Math.PI / 2;
    const walkEast = () => {
      climber.yaw = climber.heading = east;
      climber.walking = true;
      climber.timer = 10;
    };
    for (let tick = 0; tick < 240; tick++) {
      walkEast();
      climber.step(world, () => 0.5, CREATURE_STEP);
    }
    expect(climber.feet[0]).toBeGreaterThan(7);
    expect(climber.feet[1]).toBeCloseTo(TEST_Y + 1, 3);

    for (let z = 0; z < 16; z++) {
      world.set(10, TEST_Y + 1, z, Block.STONE);
      world.set(10, TEST_Y + 2, z, Block.STONE);
    }
    for (let tick = 0; tick < 240; tick++) {
      walkEast();
      climber.step(world, () => 0.5, CREATURE_STEP);
    }
    expect(climber.feet[0]).toBeLessThan(10);

    const faller = /** @type {import('../src/creatures.js').Creature} */ (fauna.spawn(world, 'pebblefowl', 2, 2));
    faller.feet[1] = TEST_Y + 4;
    for (let tick = 0; tick < 120; tick++) faller.step(world, () => 0.99, CREATURE_STEP);
    expect(faller.feet[1]).toBeCloseTo(TEST_Y, 3);
    expect(faller.grounded).toBe(true);
  });
});

describe('striking', () => {
  it('picks the nearest creature along a ray', () => {
    const world = meadow();
    const fauna = new Fauna({ cap: 0 }, seeded(2));
    const near = fauna.spawn(world, 'mossback', 6, 8);
    fauna.spawn(world, 'mossback', 9, 8);
    const eye = [2.5, TEST_Y + 0.6, 8.5];
    const hit = fauna.pick(eye, [1, 0, 0], 5);
    expect(hit?.creature).toBe(near);
    expect(hit?.distance).toBeCloseTo(6.5 - 0.4 - 2.5);
    expect(fauna.pick(eye, [1, 0, 0], 3)).toBeNull();
    expect(fauna.pick(eye, [-1, 0, 0], 5)).toBeNull();
    expect(fauna.pick(eye, [0, 0, 0], 5)).toBeNull();
    expect(rayBox([0, 0, 0], [1, 0, 0], [1, -1, -1], [2, 1, 1])).toBe(1);
    expect(rayBox([0, 5, 0], [1, 0, 0], [1, -1, -1], [2, 1, 1])).toBeNull();
  });

  it('knocks back, makes it flee, and drops meat when defeated', () => {
    const world = meadow();
    const fauna = new Fauna({ cap: 0 }, () => 0.99);
    const mossback = /** @type {import('../src/creatures.js').Creature} */ (fauna.spawn(world, 'mossback', 8, 8));
    const from = [5.5, TEST_Y, 8.5];
    expect(fauna.strike(mossback, 3, from)).toEqual({ defeated: false, drop: null });
    expect(mossback.health).toBe(5);
    expect(mossback.hurt).toBeGreaterThan(0);
    expect(mossback.flee).toBeGreaterThan(0);
    expect(mossback.knock[0]).toBeGreaterThan(0);
    run(fauna, world, 1);
    expect(mossback.feet[0]).toBeGreaterThan(9);
    expect(mossback.hurt).toBe(0);

    expect(fauna.strike(mossback, 5, from)).toEqual({ defeated: true, drop: { id: Item.RAW_HAUNCH, count: 2 } });
    expect(fauna.creatures).toHaveLength(0);
    expect(fauna.strike(mossback, 5, from)).toEqual({ defeated: false, drop: null });
  });
});

describe('release', () => {
  it('releases creatures when their chunk unloads, when far away, and when cleared', () => {
    const world = meadow(16, 1);
    const fauna = new Fauna({ cap: 0, despawnDistance: 40 }, seeded(4));
    fauna.spawn(world, 'mossback', 4, 4);
    fauna.spawn(world, 'pebblefowl', 12, 12);
    fauna.update(world, [8, TEST_Y, 8], 0.01);
    expect(fauna.creatures).toHaveLength(2);
    fauna.update(world, [8, TEST_Y, 60], 0.01);
    expect(fauna.creatures).toHaveLength(0);

    fauna.spawn(world, 'mossback', 4, 4);
    world.stream(200, 200);
    for (let frame = 0; frame < 20; frame++) world.stream(200, 200);
    fauna.update(world, [8, TEST_Y, 8], 0.01);
    expect(fauna.creatures).toHaveLength(0);

    const other = meadow();
    fauna.spawn(other, 'mossback', 4, 4);
    fauna.clear();
    expect(fauna.creatures).toEqual([]);
  });
});

describe('creature models', () => {
  it('build camera-relative triangles and separate hurt creatures', () => {
    const world = meadow();
    const fauna = new Fauna({ cap: 0 }, seeded(9));
    const mossback = /** @type {import('../src/creatures.js').Creature} */ (fauna.spawn(world, 'mossback', 4, 4));
    const fowl = /** @type {import('../src/creatures.js').Creature} */ (fauna.spawn(world, 'pebblefowl', 8, 8));
    fowl.hurt = 0.2;
    const camera = [4.5, TEST_Y + 1.5, 10];
    const { normal, hurt } = buildCreatureMeshes(fauna.creatures, camera);
    expect(normal.length).toBe(models.mossback.length * 36 * VERTEX_SIZE);
    expect(hurt.length).toBe(models.pebblefowl.length * 36 * VERTEX_SIZE);
    for (let index = 0; index < normal.length; index += VERTEX_SIZE) {
      expect(Math.abs(normal[index] + camera[0] - mossback.feet[0])).toBeLessThan(1);
      expect(normal[index + 1] + camera[1] - mossback.feet[1]).toBeGreaterThanOrEqual(-0.01);
      expect(Math.abs(normal[index + 2] + camera[2] - mossback.feet[2])).toBeLessThan(1);
      expect(Math.floor((normal[index + 5] % 16) / 2)).toBeLessThan(6);
    }
    expect(buildCreatureMeshes(fauna.creatures, camera, 3).normal.length).toBe(0);
    mossback.walking = true;
    mossback.stride = 0.3;
    expect(buildCreatureMeshes([mossback], camera).normal).not.toEqual(normal);
  });
});
