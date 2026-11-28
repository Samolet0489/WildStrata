import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Block, blocks } from '../src/blocks.js';
import { Terrain, cellIndex } from '../src/terrain.js';
import { HEIGHT, World, chunkCoord, localCoord, pickBlock } from '../src/world.js';
import { Player, editBlock } from '../src/player.js';
import { Renderer } from '../src/renderer.js';
import { buildChunkMesh, VERTEX_SIZE } from '../src/mesher.js';

const step = 1 / 120;

test('coordinate conversion handles negative positions and exact seam positions', () => {
  for (const [position, chunk, local] of [[-33, -3, 15], [-16, -1, 0], [-1, -1, 15], [0, 0, 0], [16, 1, 0]]) {
    assert.equal(chunkCoord(position), chunk);
    assert.equal(localCoord(position), local);
  }
  assert.equal(chunkCoord(-0.01), -1);
});

test('equal seeds reproduce full chunks even when generated in reverse order', () => {
  const first = new Terrain({ seed: 6138 });
  const second = new Terrain({ seed: 6138 });
  const third = new Terrain({ seed: 16 });
  const coords = [[0, 0], [-1, -1], [-3, 1], [3, 2]];
  const chunks = coords.map(([x, z]) => first.generate(x, z).cells);
  for (const [index, [x, z]] of [...coords.entries()].reverse()) {
    assert.deepEqual(second.generate(x, z).cells, chunks[index]);
    assert.notDeepEqual(third.generate(x, z).cells, chunks[index]);
  }
});

test('terrain has distinct biome characteristics and continuous height across signed seams', () => {
  const terrain = new Terrain();
  const plains = terrain.column(12, -8);
  const forest = terrain.column(-4, -64);
  const mountain = terrain.column(40, 0);
  const desert = terrain.column(0, -124);
  assert.deepEqual([plains.biome, forest.biome, mountain.biome, desert.biome],
    ['Plains', 'Forest', 'Mountains', 'Desert']);
  assert.ok(forest.treeChance > plains.treeChance);
  assert.ok(mountain.top > plains.top + 20);
  assert.equal(mountain.surface, Block.STONE);
  assert.equal(desert.surface, Block.SAND);
  assert.equal(desert.treeChance, 0);
  for (const x of [-32, -16, 0, 16, 32]) {
    const left = terrain.generate(chunkCoord(x - 1), 0);
    const right = terrain.generate(chunkCoord(x), 0);
    for (let z = 0; z < 16; z++) {
      const a = terrain.column(x - 1, z);
      const b = terrain.column(x, z);
      assert.equal(left.cells[cellIndex(15, a.top, z)], a.surface);
      assert.equal(right.cells[cellIndex(0, b.top, z)], b.surface);
      assert.ok(Math.abs(a.top - b.top) <= 5);
      assert.equal(right.cells[cellIndex(0, 0, z)], Block.BEDROCK);
    }
  }
});

test('trees rooted on a seam write a connected canopy into the adjacent chunk', () => {
  const terrain = new Terrain();
  let root;
  for (let z = -128; z <= 128 && !root; z++) {
    for (let x = -64; x <= 64 && !root; x += 16) {
      const column = terrain.column(x, z);
      const height = terrain.treeHeight(x, z, column);
      if (height && terrain.column(x - 1, z).top < column.top + height - 1) root = { x, z, height, top: column.top };
    }
  }
  assert.ok(root);
  const { x, z, height, top } = root;
  const cx = chunkCoord(x);
  const cz = chunkCoord(z);
  const adjacent = terrain.generate(cx - 1, cz);
  const own = terrain.generate(cx, cz);
  for (let y = top + 1; y <= top + height; y++) {
    assert.equal(own.cells[cellIndex(0, y, localCoord(z))], Block.OAK_LOG);
  }
  assert.equal(adjacent.cells[cellIndex(15, top + height - 1, localCoord(z))], Block.LEAVES);
  assert.deepEqual(terrain.generate(cx - 1, cz).cells, adjacent.cells);
});

test('generation obeys its budget, prioritizes nearby chunks and discards stale requests', () => {
  class CountingTerrain extends Terrain {
    calls = [];
    generate(x, z) {
      this.calls.push([x, z]);
      return super.generate(x, z);
    }
  }
  const terrain = new CountingTerrain();
  const world = new World(terrain, { renderDistance: 1, generationBudget: 2, unloadMargin: 1 });
  world.stream(-1, -1);
  assert.deepEqual(terrain.calls, [[-1, -1], [-1, -2]]);
  world.stream(-2, -2);
  assert.equal(world.pendingGeneration, 5);
  assert.ok(terrain.calls.slice(0, 4).every(([x, z]) => (x + 1) ** 2 + (z + 1) ** 2 <= 1));
  world.stream(16, -1);
  assert.ok(world.chunkAt(-1, -1), 'retain chunks in the hysteresis band');
  world.stream(800, 800);
  assert.equal(world.chunks.size, 2);
  assert.deepEqual(terrain.calls.slice(-2), [[50, 50], [50, 49]]);
  for (let i = 0; i < 10; i++) world.stream(800, 800);
  assert.equal(world.chunks.size, 9);
  assert.equal(world.pendingGeneration, 0);
  assert.equal(new Set(terrain.calls.map(coords => coords.join(','))).size, terrain.calls.length);
});

test('placed blocks, removed terrain and modified trees survive regeneration', () => {
  const world = new World(undefined, { renderDistance: 0, unloadMargin: 0 });
  world.stream(-4, -64);
  const chunk = world.chunkAt(-1, -4);
  const logIndex = chunk.cells.indexOf(Block.OAK_LOG);
  assert.ok(logIndex >= 0);
  const lx = Math.floor(logIndex / HEIGHT) % 16;
  const lz = Math.floor(logIndex / HEIGHT / 16);
  const log = [-16 + lx, logIndex % HEIGHT, -64 + lz];
  const x = -4;
  const z = -64;
  const { top, surface } = world.terrain.column(x, z);
  world.set(...log, Block.AIR);
  world.set(x, top, z, Block.AIR);
  world.set(x, 110, z, Block.BRICKS);
  world.stream(99, -80);
  assert.equal(world.chunkAt(-1, -4), undefined);
  assert.equal(world.set(x, top, z, Block.STONE), false);
  world.stream(x, z);
  assert.equal(world.get(...log), Block.AIR);
  assert.equal(world.get(x, top, z), Block.AIR);
  assert.equal(world.get(x, 110, z), Block.BRICKS);
  world.set(...log, Block.OAK_LOG);
  world.set(x, top, z, surface);
  world.set(x, 110, z, Block.AIR);
  assert.equal(world.modifications.size, 0);
  assert.equal(world.set(x, 0, z, Block.AIR), false);
  assert.equal(world.set(x, HEIGHT, z, Block.STONE), false);
});

test('unloading a neighbor restores exposed faces and never retains dirty work for unloaded chunks', () => {
  const world = new World(undefined, { renderDistance: 1, unloadMargin: 0, generationBudget: 9 });
  world.stream(16, 0);
  const east = world.chunkAt(1, 0);
  const interior = buildChunkMesh(world, east).opaque.length;
  world.dirtyMeshes.clear();
  world.stream(32, 0);
  assert.equal(world.chunkAt(0, 0), undefined);
  assert.ok(world.dirtyMeshes.has('1,0'));
  assert.ok(buildChunkMesh(world, east).opaque.length > interior);
  assert.ok([...world.dirtyMeshes].every(key => world.chunks.has(key)));
});

test('renderer budgets uploads and releases GPU handles for evicted chunks', () => {
  const world = new World(undefined, { renderDistance: 1, generationBudget: 9, unloadMargin: 0, meshBudget: 1 });
  const renderer = Object.create(Renderer.prototype);
  const buffers = new Set();
  renderer.chunks = new Map();
  renderer.gl = {
    createBuffer() {
      const handle = {};
      buffers.add(handle);
      return handle;
    },
    deleteBuffer(handle) { buffers.delete(handle); },
    bindBuffer() {},
    bufferData() {},
  };
  world.stream(0, 0);
  renderer.sync(world);
  assert.deepEqual([...renderer.chunks.keys()], ['0,0']);
  assert.equal(world.dirtyMeshes.size, 8);
  const handle = renderer.chunks.get('0,0').opaque;
  assert.ok(buffers.has(handle));
  world.stream(160, 160);
  renderer.sync(world);
  assert.deepEqual([...renderer.chunks.keys()], ['10,10']);
  assert.ok(!buffers.has(handle));
});

test('spawn is dry, clear and supported for several seeds', () => {
  for (const seed of [6138, 16, 45, -166, 0, 1, -2147483648, 2147483647]) {
    const world = new World(new Terrain({ seed }));
    const player = new Player(world);
    assert.deepEqual(player.feet, new Terrain({ seed }).spawn());
    const [x, y, z] = player.feet.map(Math.floor);
    world.stream(x, z);
    assert.ok(blocks[world.get(x, y - 1, z)].solid);
    assert.equal(world.get(x, y, z), Block.AIR);
    assert.equal(world.get(x, y + 1, z), Block.AIR);
    assert.ok(y > world.terrain.settings.seaLevel);
    player.step(world, new Set(), step, false);
    assert.equal(player.grounded, true);
  }
});

test('unavailable columns block movement and placement until the neighbor is generated', () => {
  const world = new World(undefined, { renderDistance: 0, generationBudget: 1, unloadMargin: 1 });
  world.stream(0, 0);
  const player = new Player(world);
  player.feet = [0.5, 106, 4.5];
  player.yaw = 0;
  for (let x = 0; x <= 1; x++) world.set(x, 105, 4, Block.STONE);
  const left = new Set(['KeyA']);
  for (let i = 0; i < 100; i++) player.step(world, left, step, false);
  assert.ok(Math.abs(player.feet[0] - 0.29) < 0.001);
  assert.equal(player.grounded, true);
  assert.equal(world.set(-1, 106, 4, Block.SAND), false);
  assert.equal(pickBlock(world, [-1.5, 105.5, 4.5], [1, 0, 0]), null);
  world.stream(-1, 4);
  world.set(-1, 105, 4, Block.STONE);
  for (let i = 0; i < 20; i++) player.step(world, left, step, false);
  assert.ok(player.feet[0] < 0);
});

test('water is non-solid, surfaces can be reached and internal water geometry is culled', () => {
  const world = new World(undefined, { renderDistance: 1, generationBudget: 9 });
  world.stream(0, 12);
  const { seaLevel } = world.terrain.settings;
  const x = -5;
  const z = 12;
  const { top } = world.terrain.column(x, z);
  assert.ok(top < seaLevel);
  assert.equal(world.get(x, seaLevel, z), Block.WATER);
  assert.equal(world.get(x, seaLevel + 1, z), Block.AIR);
  const player = new Player(world);
  player.feet = [x + 0.5, top + 1, z + 0.5];
  const stationary = new Set();
  player.step(world, stationary, step, false);
  assert.equal(player.grounded, true);
  const hit = pickBlock(world, player.eye, [0, -1, 0]);
  assert.equal(hit.cell[1], top);
  assert.equal(editBlock(world, player, hit, Block.BRICKS), false);
  const swim = new Set(['Space']);
  for (let i = 0; i < 300 && player.feet[1] < seaLevel + 1; i++) player.step(world, swim, step, false);
  assert.ok(player.feet[1] >= seaLevel + 1);

  const left = world.chunkAt(-1, 0);
  const right = world.chunkAt(0, 0);
  const face = 6 * VERTEX_SIZE;
  const count = () => buildChunkMesh(world, left).translucent.length;
  const before = count();
  world.set(-1, 108, 8, Block.WATER);
  assert.equal(count(), before + 6 * face);
  world.set(0, 108, 8, Block.WATER);
  assert.equal(count(), before + 5 * face);
  assert.ok(right.cells.includes(Block.WATER));
});

test('a player can swim across signed chunk seams and find edits after a round trip', () => {
  const world = new World();
  const player = new Player(world);
  const [startX, , startZ] = player.feet;
  for (let i = 0; i < 81; i++) world.stream(startX, startZ);
  const place = pickBlock(world, player.eye, [1, -1, 0]);
  const remove = pickBlock(world, player.eye, [0, -1, -1]);
  assert.ok(editBlock(world, player, place, Block.BRICKS));
  assert.ok(editBlock(world, player, remove, Block.AIR));

  const keys = new Set(['KeyW', 'ShiftLeft', 'Space']);
  let sawWater = false;
  let peakLoaded = 0;
  for (const [yaw, axis, limit, sign] of [
    [-Math.PI / 2, 0, -90, -1], [Math.PI, 2, 20, 1],
    [0, 2, startZ, -1], [Math.PI / 2, 0, 10, 1],
  ]) {
    player.yaw = yaw;
    for (let frame = 0; frame < 1500 && sign * (player.feet[axis] - limit) < 0; frame++) {
      const [x, y, z] = player.feet;
      world.stream(x, z);
      peakLoaded = Math.max(peakLoaded, world.chunks.size);
      sawWater ||= world.get(Math.floor(x), Math.floor(y + 0.15), Math.floor(z)) === Block.WATER;
      player.step(world, keys, step, player.grounded && frame % 48 === 0);
      player.step(world, keys, step, false);
    }
    assert.ok(sign * (player.feet[axis] - limit) >= 0, 'reach the next waypoint with ordinary movement');
    if (axis === 2) assert.equal(world.isLoaded(startX, startZ), false);
  }
  assert.ok(sawWater);
  assert.ok(peakLoaded <= 121);
  assert.equal(world.get(...place.previous), Block.BRICKS);
  assert.equal(world.get(...remove.cell), Block.AIR);
});
