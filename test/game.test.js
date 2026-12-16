import { test } from 'vitest';
import assert from 'node:assert/strict';
import { HEIGHT, REACH, World, affectedChunks, pickBlock } from '../src/world.js';
import { Block, blocks, getBlock } from '../src/blocks.js';
import { Inventory } from '../src/inventory.js';
import { Player, editBlock } from '../src/player.js';
import { VERTEX_SIZE, buildChunkMesh } from '../src/mesher.js';
import { ATLAS_HEIGHT, ATLAS_WIDTH, TILE_SIZE, buildAtlas, texturePixels, textureUVs } from '../src/textures.js';

const step = 1 / 120;
const TEST_Y = 106;

function loadedWorld() {
  const world = new World(undefined, { renderDistance: 2, generationBudget: 25 });
  world.stream(8, 8);
  return world;
}

test('ray picking returns the first solid voxel and its adjacent placement cell', () => {
  const world = loadedWorld();
  world.set(6, TEST_Y, 4, 2);
  world.set(7, TEST_Y, 4, 5);
  assert.deepEqual(pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [3, 0, 0]), {
    cell: [6, TEST_Y, 4], previous: [5, TEST_Y, 4], normal: [-1, 0, 0], material: 2,
  });
  assert.equal(pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [1, 0, 0], 3), null);
  assert.deepEqual(pickBlock(world, [6.5, TEST_Y + 0.5, 4.5], [-1, 0, 0]), {
    cell: [6, TEST_Y, 4], previous: null, normal: null, material: 2,
  });
  assert.equal(pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [0, 0, 0]), null);
});

test('reach is measured in world units and includes the endpoint', () => {
  const world = loadedWorld();
  world.set(10, TEST_Y, 4, Block.STONE);
  assert.equal(REACH, 5);
  assert.deepEqual(pickBlock(world, [5, TEST_Y + 0.5, 4.5], [20, 0, 0])?.cell, [10, TEST_Y, 4]);
  assert.equal(pickBlock(world, [4.99, TEST_Y + 0.5, 4.5], [20, 0, 0]), null);
  assert.ok(pickBlock(world, [4.99, TEST_Y + 0.5, 4.5], [20, 0, 0], 5.02));
  assert.equal(pickBlock(world, [5, TEST_Y + 0.5, 4.5], [Infinity, 0, 0]), null);
});

test('rays and edits work across the negative-coordinate seam', () => {
  const world = loadedWorld();
  const player = new Player(world);
  world.set(0, TEST_Y, 4, Block.GLASS);
  const hit = pickBlock(world, [-1.5, TEST_Y + 0.5, 4.5], [1, 0, 0]);
  assert.deepEqual(hit, {
    cell: [0, TEST_Y, 4], previous: [-1, TEST_Y, 4], normal: [-1, 0, 0], material: Block.GLASS,
  });
  assert.equal(editBlock(world, player, hit, Block.SAND), true);
  assert.equal(world.get(-1, TEST_Y, 4), Block.SAND);
  world.set(-1, TEST_Y, 4, Block.AIR);
  assert.equal(pickBlock(world, [0, TEST_Y + 0.5, 4.5], [-1, 0, 0]), null);
  assert.deepEqual(pickBlock(world, [1, TEST_Y + 0.5, 4.5], [-1, 0, 0])?.normal, [1, 0, 0]);
});

test('vertical rays and exact edge crossings return face-adjacent placement cells', () => {
  const world = loadedWorld();
  world.set(10, TEST_Y, 12, Block.BRICKS);
  assert.deepEqual(pickBlock(world, [10.5, TEST_Y + 2, 12.5], [0, -1, 0])?.previous, [10, TEST_Y + 1, 12]);
  assert.deepEqual(pickBlock(world, [10.5, TEST_Y - 4, 12.5], [0, 1, 0])?.normal, [0, -1, 0]);
  world.set(7, TEST_Y, 8, Block.STONE);
  world.set(8, TEST_Y, 8, Block.GLASS);
  const hit = pickBlock(world, [7.5, TEST_Y + 0.5, 7.5], [1, 0, 1]);
  assert.deepEqual(hit, {
    cell: [8, TEST_Y, 8], previous: [7, TEST_Y, 8], normal: [-1, 0, 0], material: Block.GLASS,
  });
  assert.equal(editBlock(world, new Player(world), hit, Block.DIRT), false);
});

test('editing protects the foundation and player, and changes the targeted cell', () => {
  const world = loadedWorld();
  const player = new Player(world);
  world.set(6, TEST_Y, 4, 2);
  const hit = pickBlock(world, [2.5, TEST_Y + 0.5, 4.5], [1, 0, 0]);
  player.feet = [5.5, TEST_Y, 4.5];
  assert.equal(editBlock(world, player, hit, 5), false);
  player.feet = [3.5, TEST_Y, 4.5];
  assert.equal(editBlock(world, player, hit, 5), true);
  assert.equal(world.get(5, TEST_Y, 4), 5);
  assert.equal(editBlock(world, player, hit, 0), true);
  assert.equal(world.get(6, TEST_Y, 4), 0);
  assert.equal(editBlock(world, player, { cell: [0, 0, 0], material: Block.BEDROCK, previous: null, normal: null }, 0), false);
  assert.equal(editBlock(world, player, hit, 5), false);
});

test('breaking the block below the player takes effect on the next physics step', () => {
  const world = loadedWorld();
  const player = new Player(world);
  player.feet = [16.5, TEST_Y, 10.5];
  world.set(16, TEST_Y - 1, 10, Block.GLASS);
  player.step(world, new Set(), step, false);
  assert.equal(player.grounded, true);
  const hit = pickBlock(world, player.eye, [0, -1, 0]);
  assert.equal(editBlock(world, player, hit, Block.AIR), true);
  player.step(world, new Set(), step, false);
  assert.equal(player.grounded, false);
  assert.ok(player.feet[1] < TEST_Y);
});

test('player jumps, lands, and stops at a wall', () => {
  const world = loadedWorld();
  const player = new Player(world);
  for (let x = 10; x < 18; x++) {
    for (let z = 10; z < 18; z++) world.set(x, TEST_Y - 2, z, 3);
  }
  for (let y = TEST_Y - 1; y < HEIGHT; y++) world.set(12, y, 13, 3);
  player.feet = [11.5, TEST_Y - 1, 13.5];
  player.yaw = 0;
  const stationary = new Set();
  player.step(world, stationary, step, false);
  player.step(world, stationary, step, true);
  for (let tick = 0; tick < 35; tick++) player.step(world, stationary, step, false);
  assert.ok(player.feet[1] > TEST_Y);
  for (let tick = 0; tick < 100; tick++) player.step(world, stationary, step, false);
  assert.ok(Math.abs(player.feet[1] - (TEST_Y - 1)) < 0.001);
  assert.equal(player.grounded, true);
  const right = new Set(['KeyD']);
  for (let tick = 0; tick < 100; tick++) player.step(world, right, step, false, true);
  assert.ok(Math.abs(player.feet[0] - 11.71) < 0.001);
});

test('a low ceiling and inside corner stop a sprinting jump without clipping', () => {
  const world = loadedWorld();
  const player = new Player(world);
  const x = 12;
  const z = 12;
  world.set(x, TEST_Y - 1, z, Block.STONE);
  world.set(x, TEST_Y + 2, z, Block.STONE);
  for (let y = TEST_Y; y <= TEST_Y + 2; y++) {
    world.set(x + 1, y, z, Block.STONE);
    world.set(x, y, z + 1, Block.STONE);
  }
  player.feet = [x + 0.5, TEST_Y, z + 0.5];
  player.yaw = Math.PI;
  const keys = new Set(['KeyW', 'KeyA']);
  player.step(world, keys, step, false, true);
  assert.ok(player.grounded);
  let peak = 0;
  for (let tick = 0; tick < 120; tick++) {
    player.step(world, keys, step, tick === 0, true);
    peak = Math.max(peak, player.feet[1]);
  }
  assert.ok(peak > TEST_Y && peak < TEST_Y + 0.221);
  assert.ok(Math.abs(player.feet[0] - (x + 0.71)) < 0.001);
  assert.ok(Math.abs(player.feet[2] - (z + 0.71)) < 0.001);
  assert.ok(player.grounded);
});

test('an invalid pose respawns and an obstructed saved pose recovers only on loaded terrain', () => {
  const world = new World(undefined, { renderDistance: 0 });
  const player = new Player(world);
  const spawn = [...player.feet];
  player.feet[1] = -2;
  player.velocityY = -21;
  player.grounded = true;
  assert.equal(player.respawnOutOfBounds(), true);
  assert.deepEqual(player.feet, spawn);
  assert.equal(player.velocityY, 0);
  assert.equal(player.grounded, false);
  assert.equal(player.respawnOutOfBounds(), false);

  world.stream(0, 4);
  world.set(0, TEST_Y, 4, Block.GLASS);
  world.set(0, TEST_Y + 1, 4, Block.GLASS);
  player.feet = [0.1, TEST_Y, 4.5];
  assert.equal(player.recoverPosition(world), false);
  assert.deepEqual(player.feet, [0.1, TEST_Y, 4.5]);
  world.stream(-1, 4);
  assert.equal(player.recoverPosition(world), true);
  assert.deepEqual(player.feet, [0.1, TEST_Y + 2, 4.5]);
  assert.equal(player.recoverPosition(world), false);
  assert.equal(world.get(0, TEST_Y, 4), Block.GLASS);
});

test('camera turns right and down, and sprint is faster without diagonal acceleration', () => {
  const world = loadedWorld();
  for (let x = 10; x < 25; x++) {
    for (let z = 10; z < 25; z++) world.set(x, TEST_Y - 2, z, 3);
  }
  const start = [17.5, TEST_Y - 1, 17.5];
  function distance(keys, sprint = false) {
    const player = new Player(world);
    const held = new Set(keys);
    player.feet = [...start];
    player.yaw = 0;
    for (let tick = 0; tick < 100; tick++) player.step(world, held, step, false, sprint);
    return Math.hypot(player.feet[0] - start[0], player.feet[2] - start[2]);
  }
  const walk = distance(['KeyW']);
  assert.ok(Math.abs(distance(['KeyW', 'KeyD']) - walk) < 0.001);
  assert.ok(distance(['KeyW'], true) > walk);
  const camera = new Player(world);
  camera.yaw = 0;
  camera.pitch = 0;
  camera.look(60, 60);
  assert.ok(camera.direction[0] > 0 && camera.direction[1] < 0 && camera.direction[2] < 0);
});

test('chunk meshes update shared exposed faces after placement and removal at a seam', () => {
  const world = loadedWorld();
  const player = new Player(world);
  const face = 6 * VERTEX_SIZE;
  const count = chunk => buildChunkMesh(world, world.chunkAt(chunk, 0)).opaque.length;
  const west = count(0);
  const east = count(1);
  world.set(16, TEST_Y, 4, Block.STONE);
  assert.equal(count(1) - east, 6 * face);
  const hit = pickBlock(world, [14.5, TEST_Y + 0.5, 4.5], [1, 0, 0]);
  assert.equal(editBlock(world, player, hit, Block.COBBLESTONE), true);
  assert.deepEqual(affectedChunks(hit.previous), ['0,0', '1,0']);
  assert.equal(count(0) - west, 5 * face);
  assert.equal(count(1) - east, 5 * face);
  const cover = pickBlock(world, [14.5, TEST_Y + 0.5, 4.5], [1, 0, 0]);
  assert.equal(editBlock(world, player, cover, Block.AIR), true);
  assert.equal(count(0), west);
  assert.equal(count(1) - east, 6 * face);
});

test('chunk invalidation includes face neighbors and excludes diagonals', () => {
  assert.deepEqual(affectedChunks([8, 4, 8]), ['0,0']);
  assert.deepEqual(affectedChunks([16, 4, 16]), ['1,1', '0,1', '1,0']);
  assert.deepEqual(affectedChunks([15, 4, 15]), ['0,0', '1,0', '0,1']);
  assert.deepEqual(affectedChunks([-1, 4, -16]), ['-1,-1', '0,-1', '-1,-2']);
});

test('glass uses a separate pass and hides the faces between connected glass blocks', () => {
  const world = loadedWorld();
  const count = () => buildChunkMesh(world, world.chunkAt(0, 0)).translucent.length;
  const face = 6 * VERTEX_SIZE;
  const before = count();
  world.set(8, TEST_Y - 1, 8, Block.GLASS);
  assert.equal(count() - before, 6 * face);
  world.set(9, TEST_Y - 1, 8, Block.GLASS);
  assert.equal(count() - before, 10 * face);
  world.set(10, TEST_Y - 1, 8, Block.BRICKS);
  assert.equal(count() - before, 9 * face);
});

test('the registry preserves IDs and every visible face maps to a deterministic atlas tile', () => {
  assert.deepEqual(blocks.slice(0, 6).map(block => block.name), ['Air', 'Grass', 'Dirt', 'Stone', 'Sand', 'Copper']);
  assert.equal(getBlock(42), undefined);
  assert.equal(getBlock(4.5), undefined);
  assert.equal(getBlock(Block.AIR).solid, false);
  assert.equal(getBlock(Block.GLASS).solid, true);
  assert.equal(getBlock(Block.GLASS).opacity, 'translucent');
  assert.notEqual(getBlock(Block.GRASS).textures.side, getBlock(Block.GRASS).textures.top);
  assert.notEqual(getBlock(Block.OAK_LOG).textures.side, getBlock(Block.OAK_LOG).textures.top);
  const atlas = buildAtlas();
  assert.deepEqual(atlas, buildAtlas());
  for (const block of blocks.slice(1)) {
    for (const name of Object.values(block.textures)) {
      const pixels = texturePixels(name);
      assert.equal(pixels.length, TILE_SIZE ** 2 * 4);
      const [[left, bottom], [, top]] = textureUVs[name];
      const x = Math.round(left * ATLAS_WIDTH);
      const y = Math.round(top * ATLAS_HEIGHT);
      const at = (x + y * ATLAS_WIDTH) * 4;
      assert.deepEqual(Array.from(atlas.slice(at, at + 4)), Array.from(pixels.slice(0, 4)));
      assert.deepEqual(atlas.slice(at - 4, at), atlas.slice(at, at + 4));
      assert.equal(Math.round((bottom - top) * ATLAS_HEIGHT), TILE_SIZE);
    }
  }
});

test('hotbar selects nine slots, wraps both ways, and picks a material without adding slots', () => {
  const hotbar = new Inventory('creative');
  assert.equal(hotbar.slots.length, 36);
  hotbar.cycle(-100);
  assert.equal(hotbar.index, 8);
  assert.equal(hotbar.selected, Block.GLASS);
  hotbar.cycle(1);
  assert.equal(hotbar.index, 0);
  hotbar.select(4);
  hotbar.select(9);
  assert.equal(hotbar.selected, Block.COBBLESTONE);
  hotbar.pick(Block.LEAVES);
  assert.equal(hotbar.selected, Block.LEAVES);
  hotbar.pick(Block.DIRT);
  assert.equal(hotbar.index, 1);
  hotbar.pick(Block.AIR);
  assert.equal(hotbar.selected, Block.DIRT);
  assert.equal(hotbar.slots.filter(Boolean).length, 9);
});
