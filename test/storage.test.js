import { test, expect } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorldStore } from '../electron/storage.js';
import { collectEdits, restoreEdits, validateSnapshot } from '../src/save-format.js';
import { preferences } from '../src/preferences.js';
import { SaveQueue, autosaveDue } from '../src/save-queue.js';
import { World } from '../src/world.js';
import { Terrain } from '../src/terrain.js';
import { Block } from '../src/blocks.js';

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

test('sparse edits, player, world clock and settings round-trip in independent worlds', () => withStore(async store => {
  const first = await store.create({ name: 'Blue Basin', seed: -11 });
  const second = await store.create({ name: 'Copper Dunes', seed: 77 });
  const world = new World(new Terrain(first.terrain), { renderDistance: 0 });
  world.stream(-1, 1);
  const original = world.get(-1, 20, 1);
  expect(world.set(-1, 111, 1, Block.BRICKS)).toBe(true);
  expect(world.set(-1, 20, 1, Block.AIR)).toBe(true);
  first.edits = collectEdits(world);
  expect(first.edits[0][1]).toHaveLength(2);
  const slots = Array(36).fill(null);
  slots[0] = [2, 64];
  slots[8] = [9, 3];
  slots[35] = [6, 1];
  first.player = { feet: [-1, 65, 1], yaw: 2, pitch: -0.13, index: 8, slots, armor: [null, null, null], health: 13, air: 4.5, food: 13, exhaustion: 1.25 };
  first.time = 0.86;
  first.dayMinutes = 11;
  await store.save(first.info.id, first);
  await store.writeSettings({ radius: 7, fullscreen: true, sensitivity: 2, autosave: 17 });
  const nextStore = new WorldStore(store.base);
  const { snapshot } = await nextStore.load(first.info.id);
  expect(snapshot.player).toEqual(first.player);
  expect(snapshot.time).toBe(0.86);
  expect(snapshot.dayMinutes).toBe(11);
  const regenerated = new World(new Terrain(snapshot.terrain), { renderDistance: 0 });
  restoreEdits(regenerated, snapshot.edits);
  regenerated.stream(16, 1);
  regenerated.stream(-1, 1);
  expect(regenerated.get(-1, 111, 1)).toBe(Block.BRICKS);
  expect(regenerated.get(-1, 20, 1)).toBe(Block.AIR);
  regenerated.set(-1, 20, 1, original);
  regenerated.set(-1, 111, 1, Block.AIR);
  expect(collectEdits(regenerated)).toEqual([]);
  expect((await nextStore.load(second.info.id)).snapshot.edits).toEqual([]);
  expect((await nextStore.list())[0].info.id).toBe(first.info.id);
  expect(await nextStore.readSettings()).toMatchObject({ radius: 7, fullscreen: true, sensitivity: 2, autosave: 17 });
}));

test('invalid and incompatible metadata, edits and world IDs are rejected', () => withStore(async (store, base) => {
  const snapshot = await store.create({ name: 'Marsh', seed: 1 });
  const id = snapshot.info.id;
  await expect(store.create({ name: ' ', seed: 0 })).rejects.toThrow('World names');
  await expect(store.create({ name: 'Valid', seed: '4' })).rejects.toThrow('Seed');
  await expect(store.load('../settings.json')).rejects.toThrow('Invalid world ID');
  await expect(store.delete('C:/Windows')).rejects.toThrow('Invalid world ID');
  expect(() => validateSnapshot({ ...snapshot, formatVersion: 10 }, id)).toThrow('save format');
  expect(() => validateSnapshot({ ...snapshot, terrainVersion: 3 }, id)).toThrow('terrain generator');
  expect(() => validateSnapshot({ ...snapshot, info: { ...snapshot.info, createdAt: 'yesterday' } }, id)).toThrow('metadata');
  expect(() => validateSnapshot({ ...snapshot, edits: [['0,0', [[128, 0, 1]]]] }, id)).toThrow('material edit');
  await store.save(id, snapshot);
  await writeFile(join(base, 'worlds', id, 'world.json'), JSON.stringify({ ...snapshot, terrainVersion: 3 }));
  await expect(store.load(id)).rejects.toThrow('terrain generator');
  await expect(store.save(id, snapshot)).rejects.toThrow('terrain generator');
  expect(JSON.parse(await readFile(join(base, 'worlds', id, 'world.json'), 'utf8')).terrainVersion).toBe(3);
}));

test('backup recovery keeps a complete generation and ignores unfinished writes', () => withStore(async (store, base) => {
  const snapshot = await store.create({ name: 'Cliff', seed: 42 });
  const id = snapshot.info.id;
  const directory = join(base, 'worlds', id);
  await store.save(id, { ...snapshot, time: 0.60 });
  await store.save(id, { ...snapshot, time: 0.81 });
  await writeFile(join(directory, '.write-interrupted'), '{');
  expect((await store.load(id)).snapshot.time).toBe(0.81);
  await writeFile(join(directory, 'world.json'), '{');
  expect(await store.load(id)).toMatchObject({ recovered: true, snapshot: { time: 0.60 } });
  await store.save(id, { ...snapshot, time: 0.92 });
  expect(await store.load(id)).toMatchObject({ recovered: false, snapshot: { time: 0.92 } });
  expect(JSON.parse(await readFile(join(directory, 'world.bak.json'), 'utf8')).time).toBe(0.60);
}));

test('rename stays with the same world and deletion moves the world out of the active list', () => withStore(async store => {
  const original = await store.create({ name: 'Old', seed: 21 });
  const id = original.info.id;
  await store.rename(id, 'New');
  await store.save(id, original);
  expect((await store.load(id)).snapshot.info.name).toBe('New');
  await store.delete(id);
  expect(await store.list()).toEqual([]);
  await expect(store.save(id, original)).rejects.toMatchObject({ code: 'ENOENT' });
}));

test('world folders cannot redirect storage through a junction or symlink', () => withStore(async (store, base) => {
  const existing = await store.create({ name: 'Existing', seed: 21 });
  const alias = 'ab07cd72-c90f-4c66-a64c-dbf1b1215821';
  await symlink(join(base, 'worlds', existing.info.id), join(base, 'worlds', alias), 'junction');
  await expect(store.load(alias)).rejects.toThrow('Unexpected file or directory');
  await expect(store.delete(alias)).rejects.toThrow('Unexpected file or directory');
  expect((await store.load(existing.info.id)).snapshot.info.name).toBe('Existing');
}));

test('corrupt settings recover and range checks constrain application settings', () => withStore(async (store, base) => {
  await writeFile(join(base, 'settings.json'), '{');
  expect(await store.readSettings()).toEqual(preferences(null));
  expect(await store.writeSettings({ fov: 999, mute: true, autosave: 3 })).toMatchObject({ fov: 72, mute: true, autosave: 60 });
  await expect(store.writeSettings(null)).rejects.toThrow('Expected an object');
}));

test('autosave interval and save failures preserve newer edits for a serialized retry', async () => {
  expect(autosaveDue(60_999, 1_000, 60)).toBe(false);
  expect(autosaveDue(61_000, 1_000, 60)).toBe(true);
  let value = 1;
  let unblock;
  let rejectNext = true;
  const writes = [];
  const firstWrite = new Promise(resolve => { unblock = resolve; });
  const queue = new SaveQueue(() => value, async snapshot => {
    writes.push(snapshot);
    if (snapshot === 1) await firstWrite;
    if (snapshot === 2 && rejectNext) {
      rejectNext = false;
      throw Error('disk full');
    }
  });
  queue.mark();
  const first = queue.save();
  await Promise.resolve();
  value = 2;
  queue.mark();
  const second = queue.save();
  const failed = expect(second).rejects.toThrow('disk full');
  expect(writes).toEqual([1]);
  unblock();
  await first;
  await failed;
  expect(queue.dirty).toBe(true);
  await queue.save();
  expect(writes).toEqual([1, 2, 2]);
  expect(queue.dirty).toBe(false);
  expect(queue.lastSaved).toBeGreaterThan(0);
});

