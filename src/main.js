import { Player, editBlock } from './player.js';
import { Renderer } from './renderer.js';
import { Block, blocks } from './blocks.js';
import { Hotbar } from './hotbar.js';
import { TILE_SIZE, texturePixels } from './textures.js';
import { World, chunkCoord, chunkKey, pickBlock } from './world.js';
import { Terrain } from './terrain.js';
import { streamingDefaults, terrainDefaults } from './settings.js';

/** @param {string} id */
function element(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing game UI element: ${id}`);
  return node;
}

const canvas = element('field');
const enter = element('enter');
const game = document.querySelector('.game');
if (!(canvas instanceof HTMLCanvasElement) || !(enter instanceof HTMLButtonElement) || !game) {
  throw new Error('Invalid game UI.');
}
const status = element('status');
const title = element('title');
const description = element('description');
const coordinates = element('coordinates');
const fps = element('fps');
const debug = element('debug');
const selection = element('selected');
const slots = element('slots');
const query = new URLSearchParams(location.search);
const seedText = query.get('seed');
const requestedSeed = Number(seedText);
const seed = seedText && /^-?\d+$/.test(seedText) && (requestedSeed | 0) === requestedSeed
  ? requestedSeed : terrainDefaults.seed;
const radius = Number(query.get('radius'));
const renderDistance = Number.isInteger(radius) && radius >= 2 && radius <= 8 ? radius : streamingDefaults.renderDistance;
element('seed').textContent = String(seed);

const hotbar = new Hotbar();
let nameTimeout = 0;
/** @type {{button: HTMLButtonElement, context: CanvasRenderingContext2D|null, id: number}[]} */
const buttons = hotbar.slots.map((_, index) => {
  const button = document.createElement('button');
  button.className = 'slot';
  button.type = 'button';
  const number = document.createElement('span');
  number.textContent = String(index + 1);
  number.setAttribute('aria-hidden', 'true');
  const icon = document.createElement('canvas');
  icon.width = TILE_SIZE;
  icon.height = TILE_SIZE;
  icon.setAttribute('aria-hidden', 'true');
  button.append(number, icon);
  button.addEventListener('click', () => {
    hotbar.select(index);
    showSelection();
  });
  slots.append(button);
  return { button, context: icon.getContext('2d'), id: Block.AIR };
});

function showSelection() {
  selection.textContent = blocks[hotbar.selected].name;
  clearTimeout(nameTimeout);
  nameTimeout = window.setTimeout(() => { selection.textContent = ''; }, 1400);
  buttons.forEach((slot, index) => {
    const id = hotbar.slots[index];
    slot.button.setAttribute('aria-pressed', String(index === hotbar.index));
    if (id === slot.id) return;
    const { name, textures } = blocks[id];
    slot.id = id;
    slot.button.title = name;
    slot.button.setAttribute('aria-label', name);
    slot.context?.putImageData(new ImageData(texturePixels(textures.side), TILE_SIZE), 0, 0);
  });
}
showSelection();

try {
  start(canvas, enter, game);
} catch (error) {
  console.error(error);
  enter.disabled = true;
  status.textContent = 'The field could not start. Enable WebGL in a desktop browser and reload.';
}

/** @param {HTMLCanvasElement} canvas @param {HTMLButtonElement} enter @param {Element} game */
function start(canvas, enter, game) {
  const world = new World(new Terrain({ seed }), { renderDistance });
  const player = new Player(world);
  const renderer = new Renderer(canvas);
  const spawnX = chunkCoord(player.feet[0]);
  const spawnZ = chunkCoord(player.feet[2]);
  const spawnArea = [-1, 0, 1].flatMap(dz => [-1, 0, 1].map(dx => chunkKey(spawnX + dx, spawnZ + dz)));
  enter.disabled = true;
  status.textContent = 'Preparing nearby terrain…';
  const dragHint = element('drag-hint');
  const keys = new Set();
  const movement = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight',
    'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  ]);
  const step = 1 / 120;
  let accumulator = 0;
  let lastTime = performance.now();
  let sampleStart = lastTime;
  let frames = 0;
  let slowest = 0;
  let spawnReady = false;
  /** @type {'menu' | 'locked' | 'drag'} */
  let mode = 'menu';
  let awaitingLock = false;
  let useDrag = false;
  let jump = false;
  let lostContext = false;
  /** @type {{ id: number, x: number, y: number, dragged: boolean } | null} */
  let pointer = null;

  /** @param {'menu' | 'locked' | 'drag'} next */
  function setMode(next) {
    if (next === mode) return;
    mode = next;
    const playing = mode !== 'menu';
    game.classList.toggle('playing', playing);
    game.classList.toggle('drag-look', mode === 'drag');
    dragHint.hidden = mode !== 'drag';
    slots.inert = playing;
    keys.clear();
    jump = false;
    accumulator = 0;
    pointer = null;
    if (playing) {
      canvas.focus();
      showSelection();
      return;
    }
    game.classList.add('paused');
    title.textContent = 'Paused.';
    description.textContent = useDrag ? 'Drag or use the arrow keys to look. Press Q to remove and E to place.' : 'Resume to keep exploring and building.';
    const label = enter.firstChild;
    if (label) label.textContent = 'Resume field ';
    if (!lostContext) enter.focus();
  }

  const useDragMode = () => {
    if (!awaitingLock || lostContext) return;
    awaitingLock = false;
    useDrag = true;
    setMode('drag');
  };
  enter.addEventListener('click', () => {
    if (awaitingLock || lostContext) return;
    if (useDrag) {
      setMode('drag');
      return;
    }
    awaitingLock = true;
    try {
      canvas.requestPointerLock()?.catch(useDragMode);
    } catch {
      useDragMode();
    }
  });
  document.addEventListener('pointerlockerror', useDragMode);
  document.addEventListener('pointerlockchange', () => {
    awaitingLock = false;
    if (lostContext) return;
    if (document.pointerLockElement === canvas) setMode('locked');
    else if (mode === 'locked') setMode('menu');
  });
  window.addEventListener('blur', () => {
    keys.clear();
    jump = false;
    if (mode === 'locked') document.exitPointerLock();
    if (mode === 'drag') setMode('menu');
  });

  /** @param {number} material */
  function edit(material) {
    const hit = pickBlock(world, player.eye, player.direction);
    editBlock(world, player, hit, material);
  }

  function pickMaterial() {
    const hit = pickBlock(world, player.eye, player.direction);
    if (!hit) return;
    hotbar.pick(hit.material);
    showSelection();
  }

  document.addEventListener('keydown', event => {
    if (event.code === 'F3' && !event.repeat) {
      event.preventDefault();
      debug.hidden = !debug.hidden;
      return;
    }
    if (mode === 'menu') return;
    if (movement.has(event.code)) {
      event.preventDefault();
      if (!event.repeat) {
        keys.add(event.code);
        if (event.code === 'Space') jump = true;
      }
    } else if (/^(Digit|Numpad)[1-9]$/.test(event.code)) {
      event.preventDefault();
      hotbar.select(Number(event.code.at(-1)) - 1);
      showSelection();
    } else if ((event.code === 'KeyQ' || event.code === 'KeyE') && !event.repeat) {
      event.preventDefault();
      edit(event.code === 'KeyQ' ? Block.AIR : hotbar.selected);
    } else if (event.code === 'KeyR' && !event.repeat) {
      event.preventDefault();
      pickMaterial();
    } else if (event.code === 'Escape' && mode === 'drag') {
      event.preventDefault();
      setMode('menu');
    }
  });
  document.addEventListener('keyup', event => keys.delete(event.code));
  document.addEventListener('mousemove', event => {
    if (mode === 'locked') player.look(event.movementX, event.movementY);
  });
  canvas.addEventListener('wheel', event => {
    if (mode === 'menu' || event.ctrlKey) return;
    event.preventDefault();
    if (event.deltaY === 0) return;
    hotbar.cycle(event.deltaY);
    showSelection();
  }, { passive: false });
  canvas.addEventListener('contextmenu', event => {
    if (mode !== 'menu') event.preventDefault();
  });
  document.addEventListener('mousedown', event => {
    if (mode !== 'locked' || document.pointerLockElement !== canvas) return;
    event.preventDefault();
    if (event.button === 0) edit(Block.AIR);
    if (event.button === 1) pickMaterial();
    if (event.button === 2) edit(hotbar.selected);
  });
  canvas.addEventListener('pointerdown', event => {
    if (mode !== 'drag' || !event.isPrimary) return;
    event.preventDefault();
    if (event.button === 1) pickMaterial();
    if (event.button === 2) edit(hotbar.selected);
    if (event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.dragged && Math.hypot(dx, dy) < 4) return;
    player.look(dx, dy);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: true };
  });
  canvas.addEventListener('pointerup', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!pointer.dragged && event.button === 0) edit(Block.AIR);
    pointer = null;
  });
  canvas.addEventListener('auxclick', event => {
    if (mode !== 'menu') event.preventDefault();
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = null; });
  canvas.addEventListener('webglcontextlost', () => {
    lostContext = true;
    enter.disabled = true;
    status.textContent = 'The graphics context was lost. Reload to return to the field.';
    if (mode === 'locked') document.exitPointerLock();
    setMode('menu');
  });

  /** @param {number} time */
  function frame(time) {
    const frameMs = Math.max(0, time - lastTime);
    const elapsed = Math.min(frameMs / 1000, 0.05);
    lastTime = time;
    if (lostContext) return;
    frames++;
    slowest = Math.max(slowest, frameMs);
    world.stream(player.feet[0], player.feet[2]);
    renderer.sync(world);
    if (!spawnReady && spawnArea.every(key => renderer.chunks.has(key))) {
      spawnReady = true;
      enter.disabled = false;
      status.textContent = '';
    }
    if (mode !== 'menu') {
      accumulator += elapsed;
      while (accumulator >= step) {
        const lookX = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
        const lookY = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'));
        if (lookX || lookY) player.look(lookX * 6, lookY * 6);
        player.step(world, keys, step, jump);
        jump = false;
        accumulator -= step;
      }
    }
    const [x, y, z] = player.feet;
    const position = player.feet.map(value => Math.floor(value + 0.00002)).join(' / ');
    if (coordinates.textContent !== position) coordinates.textContent = position;
    const eye = player.eye;
    const underwater = world.get(Math.floor(x), Math.floor(eye[1]), Math.floor(z)) === Block.WATER;
    const target = mode === 'menu' ? null : pickBlock(world, eye, player.direction)?.cell ?? null;
    renderer.render(player, target, renderDistance, underwater);
    if (time - sampleStart >= 500) {
      const mean = (time - sampleStart) / frames;
      fps.textContent = `${Math.round(1000 / mean)} FPS`;
      if (!debug.hidden) {
        debug.textContent = [
          `${fps.textContent} · ${mean.toFixed(1)} ms avg · ${slowest.toFixed(1)} ms max`,
          `XYZ ${x.toFixed(1)} / ${y.toFixed(1)} / ${z.toFixed(1)}`,
          `Chunk ${chunkCoord(x)} / ${chunkCoord(z)} · ${world.terrain.column(Math.floor(x), Math.floor(z)).biome}`,
          `Seed ${seed} · Render distance ${renderDistance}`,
          `Loaded ${world.chunks.size} · Generation ${world.pendingGeneration} · Mesh ${world.dirtyMeshes.size}`,
          `Drawn triangles ${renderer.triangles.toLocaleString()}`,
        ].join('\n');
      }
      frames = 0;
      slowest = 0;
      sampleStart = time;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
