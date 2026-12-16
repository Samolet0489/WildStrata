import { test, expect } from 'vitest';
import { AppState } from '../src/app-state.js';
import { advanceClock, atmosphere } from '../src/atmosphere.js';
import { Renderer } from '../src/renderer.js';
import { World } from '../src/world.js';

test('application views require a running or loading world before pausing and saving', () => {
  const app = new AppState();
  expect(() => app.move('playing')).toThrow();
  for (const view of ['create', 'loading', 'playing', 'paused', 'settings', 'paused', 'saving', 'home']) {
    app.move(view);
    expect(app.view).toBe(view);
  }
  expect(() => app.move('paused')).toThrow();
});

test('day clock wraps, twilight warms the horizon and night retains ambient light', () => {
  expect(advanceClock(0.9, 12, 1)).toBeCloseTo(0.1);
  expect(advanceClock(0.75, 0, 20)).toBe(0.75);
  expect(atmosphere(0).ambient).toBeGreaterThan(0.4);
  expect(atmosphere(0).ambient).toBeLessThan(atmosphere(0.5).ambient);
  expect(atmosphere(0.75).horizon[0]).toBeGreaterThan(atmosphere(0.75).horizon[2]);
  expect(atmosphere(0.25).sun[0]).toBeGreaterThan(atmosphere(0.75).sun[0]);
});

test('changing render distance evicts the outer ring and budgets new meshes', () => {
  const world = new World(undefined, { renderDistance: 4, generationBudget: 81, unloadMargin: 0 });
  world.stream(0, 0);
  expect(world.chunks.size).toBe(81);
  world.setRenderDistance(2);
  world.stream(0, 0);
  expect(world.chunks.size).toBe(25);
  expect(world.dirtyMeshes.has('4,4')).toBe(false);
  expect(world.settings.meshBudget).toBe(2);
});

test('disposing a renderer releases its chunks, atlas, program and outline', () => {
  const renderer = Object.create(Renderer.prototype);
  const deleted = [];
  renderer.gl = {
    deleteBuffer(id) { deleted.push(id); },
    deleteTexture(id) { deleted.push(id); },
    useProgram(id) { expect(id).toBeNull(); },
    deleteProgram(id) { deleted.push(id); },
  };
  renderer.chunks = new Map([['0,0', { opaque: 'solid', translucent: 'water' }]]);
  renderer.program = 'terrain';
  renderer.atlas = 'atlas';
  renderer.outline = 'outline';
  renderer.crack = 'crack';
  renderer.creatures = 'creatures';
  renderer.dispose();
  expect(deleted).toEqual(['solid', 'water', 'outline', 'crack', 'creatures', 'atlas', 'terrain']);
  expect(renderer.chunks.size).toBe(0);
});
