import { FIXED_STEP, MAX_FRAME_TIME, Player, editBlock } from './player.js';
import { Renderer } from './renderer.js';
import { Block, blocks, placeable } from './blocks.js';
import { ARMOR_SLOTS, armorOf, attackOf, countName, durabilityOf, foodOf, getItem, itemName, toolOf } from './items.js';
import { blocker, craft, describeInputs, recipes } from './recipes.js';
import { HOTBAR_SIZE, INVENTORY_SIZE, Inventory, creativePalette } from './inventory.js';
import { Mining, Vitals, eat, fallenPost, harvest } from './survival.js';
import { CHUNK_SIZE, survivalDefaults } from './settings.js';
import { Fauna } from './creatures.js';
import { buildCreatureMeshes } from './creature-models.js';
import { Drops } from './drops.js';
import { buildDropMeshes } from './item-models.js';
import { Furnaces, SMELT_TIME, collect, moveToFurnace, moveToInventory } from './furnace.js';
import { TILE_SIZE, texturePixels } from './textures.js';
import { REACH, World, chunkCoord, chunkKey, pickBlock } from './world.js';
import { Terrain } from './terrain.js';
import { collectEdits, restoreEdits } from './save-format.js';
import { SaveQueue, autosaveDue } from './save-queue.js';
import { platform } from './platform.js';
import { runApp, element } from './app.js';
import { advanceClock, atmosphere, daylight, skyGradient } from './atmosphere.js';
import { OPEN_SKY } from './lighting.js';
import { audio } from './audio.js';

/** @typedef {import('./save-format.js').Snapshot} Snapshot */
/** @typedef {import('./preferences.js').Preferences} Preferences */
/** @typedef {{
 * ready:()=>void, play:()=>void, pause:()=>void, message:(text:string)=>void,
 * debug:(visible:boolean)=>void, inventory:()=>void, died:(cause:string)=>void, }} Callbacks */

const movement = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]);
/** Seconds between two presses of W that start sprinting. */
const DOUBLE_TAP = 0.3;

/** @param {Snapshot} snapshot @param {Preferences} settings @param {Callbacks} callbacks */
function startSession(snapshot, settings, callbacks) {
  const canvas = element('field', HTMLCanvasElement);
  const game = element('game');
  const slots = element('slots');
  const debug = element('debug');
  const selection = element('selected');
  const coordinates = element('coordinates');
  const fps = element('fps');
  const dragHint = element('drag-hint');
  const sky = element('sky');
  const vitalsView = element('vitals');
  const hearts = element('hearts');
  const airView = element('air');
  const foodView = element('food');
  const armorView = element('armor');
  const armorGrid = element('inventory-armor');
  /** Packed light where an entity stands, or open sky before its chunk is lit. @param {number} x @param {number} y @param {number} z */
  const lightAt = (x, y, z) => world.lightAt(x, y, z) ?? OPEN_SKY;
  const hurt = element('hurt');
  const storageGrid = element('inventory-storage');
  const hotbarGrid = element('inventory-hotbar');
  const inventoryHelp = element('inventory-help');
  const inventoryTitle = element('inventory-title');
  const craftingView = element('crafting');
  const furnaceView = element('furnace');
  const furnaceFire = element('furnace-fire');
  const furnaceProgress = element('furnace-progress');
  const recipeList = element('recipes');
  const survival = snapshot.mode === 'survival';
  const world = new World(new Terrain(snapshot.terrain, snapshot.terrainVersion), { renderDistance: settings.radius });
  const player = new Player(world);
  let renderer = new Renderer(canvas);
  let inventory = new Inventory(snapshot.mode);
  const vitals = new Vitals();
  const mining = new Mining();
  const fauna = new Fauna();
  const furnaces = new Furnaces();
  const drops = new Drops();
  restoreEdits(world, snapshot.edits);
  furnaces.load(snapshot.furnaces);
  drops.load(snapshot.drops);
  if (snapshot.player) {
    player.feet = [...snapshot.player.feet];
    player.yaw = snapshot.player.yaw;
    player.pitch = snapshot.player.pitch;
    inventory = Inventory.restore(snapshot.mode, snapshot.player.slots, snapshot.player.index, snapshot.player.armor);
    vitals.restore(snapshot.player);
  }
  function nearbyMeshesReady() {
    const x = chunkCoord(player.feet[0]);
    const z = chunkCoord(player.feet[2]);
    return [-1, 0, 1].every(dz => [-1, 0, 1].every(dx => renderer.chunks.has(chunkKey(x + dx, z + dz))));
  }

  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const keys = new Set();
  let worldTime = snapshot.time;
  let lastSkyUpdate = -Infinity;
  let priorWater = false;
  let stepDistance = 0;
  let selectionTimer = 0;
  let animation = 0;
  let accumulator = 0;
  let frames = 0;
  let slowest = 0;
  let lastTime = performance.now();
  let sampleStart = lastTime;
  let nextDraw = lastTime;
  let lastAttempt = lastTime;
  let saveStatus = snapshot.info.lastPlayedAt ? 'Loaded' : 'New world';
  let savesPending = 0;
  let spawnReady = false;
  let lostContext = false;
  let awaitingLock = false;
  let fallback = false;
  let sprinting = false;
  /** Sprinting from a double tap of W, until W is released. */
  let tapSprint = false;
  let lastForwardTap = -Infinity;
  let jump = false;
  let redraw = true;
  let breaking = false;
  let digSound = 0;
  /** Seconds until the held break control can strike a creature again. */
  let attackCooldown = 0;
  let vitalsShown = '';
  /** The selected inventory, furnace or armor slot, waiting for a destination. */
  /** @type {number|import('./furnace.js').FurnaceSlot|import('./items.js').ArmorSlot|null} */
  let heldSlot = null;
  /** Whether the open inventory was reached from a workbench, which unlocks its recipes. */
  let atWorkbench = false;
  /** The furnace whose screen is open. */
  /** @type {import('./world.js').Vec3|null} */
  let openFurnace = null;
  /** Menu shown over the paused world instead of the pause menu. */
  /** @type {'inventory'|'dead'|null} */
  let overlay = null;
  /** @type {'paused' | 'locked' | 'drag'} */
  let mode = 'paused';
  /** @type {{id:number,x:number,y:number,dragged:boolean}|null} */
  let pointer = null;

  const saver = new SaveQueue(/** @returns {Snapshot} */ () => ({
    ...snapshot,
    time: worldTime,
    player: {
      feet: [...player.feet], yaw: player.yaw, pitch: player.pitch, index: inventory.index,
      slots: inventory.serialize(), armor: inventory.serializeArmor(), ...vitals.serialize(),
    },
    edits: collectEdits(world),
    furnaces: furnaces.serialize(world),
    drops: drops.serialize(),
  }), value => platform.save(snapshot.info.id, value));

  /** @typedef {{button:HTMLButtonElement, context:CanvasRenderingContext2D|null, amount:HTMLElement, wear:HTMLElement, id:number, count:number, used:number}} SlotView */
  /** @param {HTMLElement} parent @param {string} label @returns {SlotView} */
  function slotView(parent, label = '') {
    const button = document.createElement('button');
    button.className = 'slot';
    button.type = 'button';
    const number = document.createElement('span');
    number.textContent = label;
    number.setAttribute('aria-hidden', 'true');
    const icon = document.createElement('canvas');
    icon.width = icon.height = TILE_SIZE;
    icon.setAttribute('aria-hidden', 'true');
    const amount = document.createElement('b');
    amount.setAttribute('aria-hidden', 'true');
    const wear = document.createElement('span');
    wear.className = 'wear';
    wear.hidden = true;
    wear.setAttribute('aria-hidden', 'true');
    wear.append(document.createElement('i'));
    button.append(number, icon, amount, wear);
    parent.append(button);
    return { button, context: icon.getContext('2d'), amount, wear, id: -1, count: -1, used: -1 };
  }

  /** @param {CanvasRenderingContext2D|null} context @param {number} id */
  function drawIcon(context, id) {
    const item = getItem(id);
    context?.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    if (item) context?.putImageData(new ImageData(texturePixels(item.icon), TILE_SIZE), 0, 0);
  }

  /** @param {SlotView} view @param {import('./inventory.js').Stack|null} stack */
  function drawSlot(view, stack) {
    const id = stack?.id ?? Block.AIR;
    const count = stack?.count ?? 0;
    const used = stack?.wear ?? -1;
    if (id === view.id && count === view.count && used === view.used) return;
    view.id = id;
    view.count = count;
    view.used = used;
    const durability = durabilityOf(id);
    const left = durability ? durability - Math.max(0, used) : 0;
    let name = itemName(id);
    if (durability) name += ', ' + left + ' of ' + durability + (armorOf(id) ? ' hits left' : ' uses left');
    else if (survival && id !== Block.AIR) name += ', ' + count;
    view.amount.textContent = survival && count > 1 ? String(count) : '';
    view.button.title = name;
    view.button.setAttribute('aria-label', name);
    view.wear.hidden = !durability || used <= 0;
    if (durability) {
      const share = left / durability;
      const bar = /** @type {HTMLElement} */ (view.wear.firstElementChild);
      bar.style.width = Math.round(share * 100) + '%';
      bar.className = share <= 0.15 ? 'critical' : share <= 0.4 ? 'low' : '';
    }
    drawIcon(view.context, id);
  }

  const buttons = Array.from({ length: HOTBAR_SIZE }, (_, index) => slotView(slots, String(index + 1)));
  /** Inventory screen slots: indices 0–8 are the hotbar row and 9–35 the backpack, or palette in Creative. */
  const hotbarCells = Array.from({ length: HOTBAR_SIZE }, (_, index) => slotView(hotbarGrid, String(index + 1)));
  const storageCells = survival
    ? Array.from({ length: INVENTORY_SIZE - HOTBAR_SIZE }, () => slotView(storageGrid))
    : creativePalette.map(() => slotView(storageGrid));
  const armorCells = ARMOR_SLOTS.map(() => slotView(armorGrid));
  const armorLabels = { head: 'Head', body: 'Body', feet: 'Feet' };
  armorGrid.hidden = !survival;
  craftingView.hidden = !survival;
  const recipeViews = recipes.map(entry => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'recipe';
    button.setAttribute('role', 'listitem');
    const icon = document.createElement('canvas');
    icon.width = icon.height = TILE_SIZE;
    icon.setAttribute('aria-hidden', 'true');
    drawIcon(icon.getContext('2d'), entry.output.id);
    const title = document.createElement('strong');
    title.textContent = itemName(entry.output.id) + (entry.output.count > 1 ? ' × ' + entry.output.count : '');
    const needs = document.createElement('small');
    needs.textContent = 'Uses ' + describeInputs(entry);
    const state = document.createElement('small');
    button.append(icon, title, needs, state);
    recipeList.append(button);
    button.addEventListener('click', () => {
      const result = craft(inventory, entry, atWorkbench);
      if (!result.ok) {
        callbacks.message(result.reason + '.');
        return;
      }
      heldSlot = null;
      audio.play('pickup');
      saver.mark();
      renderInventory();
      showSelection();
    }, options);
    return { entry, button, state };
  });

  function renderCrafting() {
    if (!survival) return;
    for (const { entry, button, state } of recipeViews) {
      const reason = blocker(inventory, entry, atWorkbench);
      button.disabled = Boolean(reason);
      state.textContent = reason ?? 'Ready to craft';
      button.setAttribute('aria-label', button.querySelector('strong')?.textContent + '. Uses ' + describeInputs(entry) + '. ' + state.textContent + '.');
    }
  }

  if (!survival) {
    storageGrid.setAttribute('aria-label', 'All materials');
    inventoryHelp.textContent = 'Select a hotbar slot, then choose a material to put in it.';
  }

  function showSelection() {
    const stack = inventory.slots[inventory.index];
    selection.textContent = stack ? itemName(stack.id) : '';
    clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(() => { selection.textContent = ''; }, 1400);
    buttons.forEach((view, index) => {
      view.button.setAttribute('aria-pressed', String(index === inventory.index));
      drawSlot(view, inventory.slots[index]);
    });
  }

  function renderInventory() {
    hotbarCells.forEach((view, index) => {
      drawSlot(view, inventory.slots[index]);
      view.button.setAttribute('aria-pressed', String(survival ? heldSlot === index : inventory.index === index));
    });
    storageCells.forEach((view, cell) => {
      if (!survival) {
        drawSlot(view, { id: creativePalette[cell], count: 1 });
        return;
      }
      drawSlot(view, inventory.slots[cell + HOTBAR_SIZE]);
      view.button.setAttribute('aria-pressed', String(heldSlot === cell + HOTBAR_SIZE));
    });
    armorCells.forEach((view, worn) => {
      const stack = inventory.armor[worn];
      drawSlot(view, stack);
      const slot = ARMOR_SLOTS[worn];
      const label = armorLabels[slot] + ' armor: ' + (stack ? view.button.title : 'empty');
      if (!stack || !view.button.title.startsWith(armorLabels[slot])) {
        view.button.title = label;
        view.button.setAttribute('aria-label', label);
      }
      view.button.setAttribute('aria-pressed', String(heldSlot === slot));
    });
    renderCrafting();
    renderFurnace();
  }

  /** Select a worn armor slot: put on the held inventory piece, or pick up the worn one. @param {number} worn */
  function chooseArmorSlot(worn) {
    const slot = ARMOR_SLOTS[worn];
    if (typeof heldSlot === 'number') {
      const id = inventory.slots[heldSlot]?.id ?? Block.AIR;
      const armor = armorOf(id);
      if (!armor) callbacks.message(itemName(id) + ' cannot be worn.');
      else if (armor.slot !== slot) callbacks.message(itemName(id) + ' is worn on the ' + armorLabels[armor.slot].toLowerCase() + '.');
      else if (inventory.equip(heldSlot)) audio.play('place');
      heldSlot = null;
    } else if (heldSlot === slot) heldSlot = null;
    else if (inventory.armor[worn]) heldSlot = slot;
    saver.mark();
    renderInventory();
    showVitals();
  }
  armorCells.forEach((view, worn) => view.button.addEventListener('click', () => chooseArmorSlot(worn), options));

  /** @param {number} slot */
  function chooseSlot(slot) {
    if (!survival) {
      inventory.select(slot);
    } else if (heldSlot === null) {
      if (inventory.slots[slot]) heldSlot = slot;
    } else if (typeof heldSlot === 'number') {
      inventory.move(heldSlot, slot);
      heldSlot = null;
    } else if (heldSlot === 'head' || heldSlot === 'body' || heldSlot === 'feet') {
      if (!inventory.unequip(ARMOR_SLOTS.indexOf(heldSlot), slot)) callbacks.message('That slot is taken.');
      heldSlot = null;
      showVitals();
    } else {
      if (openFurnace && !moveToInventory(furnaces.at(openFurnace), heldSlot, inventory, slot)) {
        callbacks.message('That slot is taken.');
      }
      heldSlot = null;
    }
    saver.mark();
    renderInventory();
    showSelection();
  }

  /** Select a furnace slot: put the held inventory stack in it, collect the result, or pick up its stack.
   * @param {import('./furnace.js').FurnaceSlot} slot */
  function chooseFurnaceSlot(slot) {
    if (!openFurnace) return;
    if (heldSlot === 'head' || heldSlot === 'body' || heldSlot === 'feet') heldSlot = null;
    const furnace = furnaces.at(openFurnace);
    if (typeof heldSlot === 'number') {
      const id = inventory.slots[heldSlot]?.id ?? Block.AIR;
      if (!moveToFurnace(inventory, heldSlot, furnace, slot)) {
        callbacks.message(slot === 'fuel' ? itemName(id) + ' does not burn.' :
          slot === 'input' ? itemName(id) + ' cannot be cooked or smelted.' : 'Results can only be taken out.');
      }
      heldSlot = null;
    } else if (heldSlot === slot) {
      heldSlot = null;
    } else if (slot === 'output') {
      heldSlot = null;
      if (collect(furnace, slot, inventory)) callbacks.message('No room in the inventory.');
      else if (furnace.output === null) audio.play('pickup');
    } else if (furnace[slot]) heldSlot = slot;
    saver.mark();
    renderInventory();
    showSelection();
  }

  const furnaceCells = /** @type {const} */ ({
    input: slotView(element('furnace-input')),
    fuel: slotView(element('furnace-fuel')),
    output: slotView(element('furnace-output')),
  });
  const furnaceLabels = { input: 'To cook or smelt', fuel: 'Fuel', output: 'Result' };
  for (const slot of /** @type {const} */ (['input', 'fuel', 'output'])) {
    furnaceCells[slot].button.addEventListener('click', () => chooseFurnaceSlot(slot), options);
  }

  /** Draw the open furnace's slots, fire and progress. */
  function renderFurnace() {
    if (!openFurnace) return;
    const furnace = furnaces.at(openFurnace);
    for (const slot of /** @type {const} */ (['input', 'fuel', 'output'])) {
      const view = furnaceCells[slot];
      const stack = furnace[slot];
      drawSlot(view, stack);
      const label = furnaceLabels[slot] + ': ' + (stack ? itemName(stack.id) + ', ' + stack.count : 'empty');
      if (view.button.getAttribute('aria-label') !== label) {
        view.button.setAttribute('aria-label', label);
        view.button.title = label;
      }
      view.button.setAttribute('aria-pressed', String(heldSlot === slot));
    }
    const fire = furnace.burnTotal > 0 ? furnace.burn / furnace.burnTotal : 0;
    furnaceFire.style.height = Math.round(fire * 100) + '%';
    const cooked = Math.round(furnace.progress / SMELT_TIME * 100);
    /** @type {HTMLElement} */ (furnaceProgress.firstElementChild).style.width = cooked + '%';
    furnaceProgress.setAttribute('aria-valuenow', String(cooked));
  }
  hotbarCells.forEach((view, index) => view.button.addEventListener('click', () => chooseSlot(index), options));
  storageCells.forEach((view, cell) => view.button.addEventListener('click', () => {
    if (survival) chooseSlot(cell + HOTBAR_SIZE);
    else {
      inventory.choose(inventory.index, creativePalette[cell]);
      saver.mark();
      renderInventory();
      showSelection();
    }
  }, options));

  function showVitals() {
    vitalsView.hidden = !survival;
    if (!survival) return;
    const bubbles = Math.ceil(vitals.air / survivalDefaults.maxAir * 10);
    const points = inventory.armorPoints;
    const key = vitals.health + ':' + bubbles + ':' + vitals.food + ':' + points;
    if (key === vitalsShown) return;
    vitalsShown = key;
    armorView.hidden = points === 0;
    armorView.replaceChildren(...Array.from({ length: points }, () => document.createElement('i')));
    armorView.setAttribute('aria-label', 'Armor ' + points + ' points');
    const heartCount = survivalDefaults.maxHealth / 2;
    hearts.replaceChildren(...Array.from({ length: heartCount }, (_, index) => {
      const icon = document.createElement('i');
      const left = vitals.health - index * 2;
      icon.className = left >= 2 ? 'full' : left === 1 ? 'half' : 'empty';
      return icon;
    }));
    hearts.setAttribute('aria-label', 'Health ' + vitals.health / 2 + ' of ' + heartCount + ' hearts');
    const foodCount = survivalDefaults.maxFood / 2;
    foodView.replaceChildren(...Array.from({ length: foodCount }, (_, index) => {
      const icon = document.createElement('i');
      const left = vitals.food - index * 2;
      icon.className = left >= 2 ? 'full' : left === 1 ? 'half' : 'empty';
      return icon;
    }));
    foodView.classList.toggle('starving', vitals.food === 0);
    foodView.setAttribute('aria-label', 'Food ' + vitals.food / 2 + ' of ' + foodCount);
    airView.hidden = bubbles >= 10;
    airView.replaceChildren(...Array.from({ length: 10 }, (_, index) => {
      const icon = document.createElement('i');
      icon.className = index < bubbles ? 'full' : 'empty';
      return icon;
    }));
    airView.setAttribute('aria-label', 'Air ' + bubbles + ' of 10');
  }

  /** @param {string} cause */
  function die(cause) {
    fauna.releaseHostiles();
    breaking = false;
    mining.reset();
    vitals.reset();
    player.respawn();
    saver.mark();
    overlay = 'dead';
    callbacks.died(cause);
    pause();
    spawnReady = false;
  }

  /** Open the inventory, or the screen of a workbench or furnace the player used.
   * @param {'inventory'|'workbench'|'furnace'} screen @param {import('./world.js').Vec3|null} cell the furnace */
  function openInventory(screen = 'inventory', cell = null) {
    breaking = false;
    mining.reset();
    heldSlot = null;
    atWorkbench = screen === 'workbench';
    openFurnace = screen === 'furnace' ? cell : null;
    inventoryTitle.textContent = screen === 'workbench' ? 'Workbench' : screen === 'furnace' ? 'Furnace' : 'Inventory';
    craftingView.hidden = !survival || screen === 'furnace';
    furnaceView.hidden = screen !== 'furnace';
    renderInventory();
    overlay = 'inventory';
    callbacks.inventory();
    pause();
  }

  /** @param {'paused' | 'locked' | 'drag'} next */
  function setMode(next) {
    if (next === mode) return;
    mode = next;
    const playing = mode !== 'paused';
    game.classList.toggle('drag-look', mode === 'drag');
    dragHint.hidden = mode !== 'drag';
    slots.inert = true;
    keys.clear();
    jump = false;
    sprinting = false;
    tapSprint = false;
    accumulator = 0;
    if (pointer && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
    pointer = null;
    redraw = true;
    if (playing) {
      canvas.focus();
      showSelection();
      callbacks.play();
    } else {
      breaking = false;
      mining.reset();
      audio.stopGameplay();
      if (!overlay) callbacks.pause();
    }
  }

  function pause() {
    awaitingLock = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    setMode('paused');
  }

  function dragMode() {
    if (!awaitingLock || lostContext) return;
    awaitingLock = false;
    fallback = true;
    setMode('drag');
  }

  function resume() {
    if (!spawnReady || awaitingLock || lostContext) return;
    overlay = null;
    heldSlot = null;
    if (fallback || !canvas.requestPointerLock) {
      setMode('drag');
      return;
    }
    awaitingLock = true;
    try { canvas.requestPointerLock()?.catch(dragMode); }
    catch { dragMode(); }
  }

  /** @param {number} dx @param {number} dy */
  function look(dx, dy) {
    player.look(dx * settings.sensitivity, dy * settings.sensitivity * (settings.invertY ? -1 : 1));
    saver.mark();
  }

  /** The place control: use a targeted workbench or furnace in Survival, eat held food, or place the selected block.
   * A crouching player holding a block places it against a workbench or furnace instead of using it. */
  function use() {
    const hit = pickBlock(world, player.eye, player.direction);
    const placing = player.crouching && placeable(inventory.selected);
    if (survival && !placing && hit?.material === Block.WORKBENCH) {
      openInventory('workbench');
      return;
    }
    if (survival && !placing && hit?.material === Block.FURNACE) {
      openInventory('furnace', hit.cell);
      return;
    }
    const material = inventory.selected;
    if (survival && armorOf(material)) {
      inventory.equip(inventory.index);
      audio.play('place');
      callbacks.message('Put on the ' + itemName(material).toLowerCase() + '.');
      saver.mark();
      showSelection();
      showVitals();
      return;
    }
    if (survival && foodOf(material)) {
      const result = eat(inventory, vitals);
      if (result === 'full') callbacks.message('You are not hungry.');
      else if (result === 'ate') {
        audio.play('eat');
        saver.mark();
        showSelection();
        showVitals();
      }
      return;
    }
    if (placeable(material)) edit(material);
  }

  /** The creature the crosshair is on within reach, unless a block is in front of it. */
  function targetCreature() {
    const reach = fauna.pick(player.eye, player.direction, REACH);
    if (!reach) return null;
    return pickBlock(world, player.eye, player.direction, reach.distance) ? null : reach.creature;
  }

  /** Strike a creature with the held item, and collect its drop if it is defeated.
   * @param {import('./creatures.js').Creature} creature */
  function strike(creature) {
    const held = inventory.selected;
    const at = /** @type {import('./world.js').Vec3} */ ([creature.feet[0], creature.feet[1] + 0.4, creature.feet[2]]);
    const result = fauna.strike(creature, attackOf(held), player.feet);
    audio.play('strike');
    if (survival) {
      vitals.exert(survivalDefaults.attackExhaustion);
      if (toolOf(held) && inventory.wearSelected()) callbacks.message('Your ' + itemName(held).toLowerCase() + ' broke.');
    }
    if (result.drop && survival) {
      const lost = inventory.add(result.drop.id, result.drop.count);
      if (lost) {
        drops.spill({ id: result.drop.id, count: lost }, at);
        callbacks.message('Inventory full. ' + countName(result.drop.id, lost) + ' fell to the ground.');
      } else audio.play('pickup');
    }
    saver.mark();
    showSelection();
  }

  /** Remove (air) or place a material at the target. In Survival, removing starts timed mining.
   * @param {number} material */
  function edit(material) {
    if (material === Block.AIR && survival) {
      breaking = true;
      return;
    }
    const creature = material === Block.AIR ? targetCreature() : null;
    if (creature) {
      strike(creature);
      return;
    }
    const hit = pickBlock(world, player.eye, player.direction);
    if (editBlock(world, player, hit, material)) {
      if (material === Block.AIR && hit?.material === Block.FURNACE) furnaces.release(hit.cell);
      if (material === Block.AIR && hit) fallenPost(world, hit.cell);
      if (material !== Block.AIR) inventory.consumeSelected();
      saver.mark();
      audio.play(material === Block.AIR ? 'break' : 'place');
      if (material !== Block.AIR) showSelection();
    }
  }

  function pickMaterial() {
    const hit = pickBlock(world, player.eye, player.direction);
    if (!hit) return;
    inventory.pick(hit.material);
    saver.mark();
    showSelection();
  }

  document.addEventListener('pointerlockerror', dragMode, options);
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      if (awaitingLock) setMode('locked');
      else if (mode !== 'locked') document.exitPointerLock();
    } else if (mode === 'locked') setMode('paused');
    awaitingLock = false;
  }, options);
  window.addEventListener('blur', pause, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }, options);
  document.addEventListener('keydown', event => {
    if (mode === 'paused') {
      if (overlay !== 'inventory' || event.repeat) return;
      if (event.code === 'KeyI' || event.code === 'KeyE') {
        event.preventDefault();
        resume();
      } else if (event.code === 'Escape') {
        event.preventDefault();
        overlay = null;
        callbacks.pause();
      }
      return;
    }
    if (event.code === 'F3' && !event.repeat) {
      event.preventDefault();
      callbacks.debug(!settings.debug);
    } else if (movement.has(event.code)) {
      event.preventDefault();
      if (event.repeat) return;
      if (settings.toggleSprint && event.code.startsWith('Control') && !keys.has('ControlLeft') && !keys.has('ControlRight')) {
        sprinting = !sprinting;
      }
      if (event.code === 'KeyW') {
        // A second press of W soon after the first sprints, where Ctrl+W would close the window.
        const now = event.timeStamp / 1000;
        tapSprint = now - lastForwardTap < DOUBLE_TAP;
        lastForwardTap = now;
      }
      keys.add(event.code);
      if (event.code === 'Space') jump = true;
    } else if (/^(Digit|Numpad)[1-9]$/.test(event.code)) {
      event.preventDefault();
      inventory.select(Number(event.code.at(-1)) - 1);
      saver.mark();
      showSelection();
    } else if (event.code === 'KeyQ') {
      // Holding Q keeps dropping one at a time, at the key repeat rate.
      event.preventDefault();
      drop(event.ctrlKey);
    } else if ((event.code === 'KeyE' || event.code === 'KeyI') && !event.repeat) {
      event.preventDefault();
      openInventory();
    } else if (event.code === 'KeyR' && !event.repeat) {
      event.preventDefault();
      pickMaterial();
    } else if (event.code === 'Escape') {
      event.preventDefault();
      pause();
    }
  }, options);
  document.addEventListener('keyup', event => {
    keys.delete(event.code);
    if (event.code === 'KeyW') tapSprint = false;
  }, options);
  document.addEventListener('mousemove', event => {
    if (mode === 'locked') look(event.movementX, event.movementY);
  }, options);
  document.addEventListener('mousedown', event => {
    if (mode !== 'locked' || document.pointerLockElement !== canvas) return;
    event.preventDefault();
    if (event.button === 0) edit(Block.AIR);
    if (event.button === 1) pickMaterial();
    if (event.button === 2) use();
  }, options);
  document.addEventListener('mouseup', event => {
    if (event.button === 0) breaking = false;
  }, options);
  canvas.addEventListener('wheel', event => {
    if (mode === 'paused' || event.ctrlKey) return;
    event.preventDefault();
    if (event.deltaY) {
      inventory.cycle(event.deltaY);
      saver.mark();
      showSelection();
    }
  }, { ...options, passive: false });
  canvas.addEventListener('contextmenu', event => {
    if (mode !== 'paused') event.preventDefault();
  }, options);
  canvas.addEventListener('pointerdown', event => {
    if (mode !== 'drag' || !event.isPrimary) return;
    event.preventDefault();
    if (event.button === 1) pickMaterial();
    if (event.button === 2) use();
    if (event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
    // In Survival, holding still mines and dragging looks around.
    if (survival) breaking = true;
    canvas.setPointerCapture(event.pointerId);
  }, options);
  canvas.addEventListener('pointermove', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.dragged && Math.hypot(dx, dy) < 4) return;
    breaking = false;
    look(dx, dy);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: true };
  }, options);
  canvas.addEventListener('pointerup', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!pointer.dragged && event.button === 0 && !survival) edit(Block.AIR);
    breaking = false;
    pointer = null;
  }, options);
  canvas.addEventListener('auxclick', event => {
    if (mode !== 'paused') event.preventDefault();
  }, options);
  canvas.addEventListener('lostpointercapture', () => {
    pointer = null;
    breaking = false;
  }, options);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lostContext = true;
    spawnReady = false;
    cancelAnimationFrame(animation);
    renderer.dispose();
    pause();
    callbacks.pause();
    callbacks.message('Graphics were interrupted. WildStrata is waiting for recovery.');
  }, options);
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      renderer = new Renderer(canvas);
    } catch {
      callbacks.message('Graphics could not be restored. Save and restart WildStrata to continue.');
      return;
    }
    for (const key of world.chunks.keys()) world.dirtyMeshes.add(key);
    lostContext = false;
    lastTime = nextDraw = performance.now();
    callbacks.message('');
    animation = requestAnimationFrame(frame);
  }, options);
  window.addEventListener('resize', () => { redraw = true; }, options);

  /** @param {boolean} manual */
  async function save(manual = false) {
    lastAttempt = performance.now();
    savesPending++;
    saveStatus = 'Saving';
    try {
      await saver.save(manual);
      saveStatus = 'Saved';
      if (manual) callbacks.message('World saved.');
      else callbacks.message('');
    } catch (error) {
      saveStatus = 'Save failed';
      callbacks.message('Save failed. ' + (error instanceof Error ? error.message : 'Please try again.'));
      throw error;
    } finally {
      savesPending--;
    }
  }

  /** Return a broken furnace's contents to the inventory. What does not fit falls to the ground.
   * @param {import('./inventory.js').Stack[]} stacks @param {import('./world.js').Vec3} cell */
  function spill(stacks, cell) {
    for (const stack of stacks) {
      const lost = inventory.insert(stack);
      if (!lost) continue;
      drops.spill({ ...stack, count: lost }, center(cell));
      callbacks.message('Inventory full. ' + countName(stack.id, lost) + ' from the furnace fell to the ground.');
    }
  }

  /** The middle of a block cell, lifted a little. @param {import('./world.js').Vec3} cell
   * @returns {import('./world.js').Vec3} */
  function center([x, y, z]) {
    return [x + 0.5, y + 0.3, z + 0.5];
  }

  /** Drop one of the held item, or its whole stack, ahead of the player. @param {boolean} whole */
  function drop(whole) {
    if (!survival) return;
    const stack = inventory.dropSelected(whole);
    if (!stack) return;
    drops.toss(world, stack, player.eye, player.direction);
    audio.play('place');
    saver.mark();
    showSelection();
  }

  /** Pick up dropped items the player walks over. */
  function gather() {
    if (!survival) return;
    const collected = drops.collect(player.feet, inventory);
    if (!collected.length) return;
    audio.play('pickup');
    saver.mark();
    showSelection();
  }

  /** Advance Survival mining while the break control is held. A creature in front of the block is struck
   * instead, at most once per cooldown. @param {number} dt */
  function mine(dt) {
    attackCooldown = Math.max(0, attackCooldown - dt);
    const creature = breaking ? targetCreature() : null;
    if (creature) {
      mining.reset();
      digSound = 0;
      if (attackCooldown <= 0) {
        attackCooldown = 0.45;
        strike(creature);
      }
      return;
    }
    const hit = breaking ? pickBlock(world, player.eye, player.direction) : null;
    if (hit && Number.isFinite(blocks[hit.material].hardness)) {
      digSound += dt;
      if (digSound >= 0.25) {
        digSound = 0;
        audio.play('dig');
      }
    } else digSound = 0;
    const held = inventory.selected;
    const broken = mining.update(hit, dt, held);
    if (!broken) return;
    const result = harvest(world, broken, inventory);
    if (!result) return;
    if (broken.material === Block.FURNACE) spill(furnaces.release(broken.cell), broken.cell);
    if (result.lost) drops.spill({ id: result.drop, count: result.lost }, center(broken.cell));
    const post = fallenPost(world, broken.cell);
    if (post !== Block.AIR) drops.spill({ id: post, count: 1 }, center([broken.cell[0], broken.cell[1] + 1, broken.cell[2]]));
    if (result.bonusLost) drops.spill({ id: result.bonus, count: 1 }, center(broken.cell));
    saver.mark();
    vitals.exert(survivalDefaults.mineExhaustion);
    audio.play('break');
    if (result.drop !== Block.AIR && !result.lost) audio.play('pickup');
    if (result.lost || result.bonusLost) callbacks.message('Inventory full. It fell to the ground.');
    else if (result.bonus !== Block.AIR) {
      audio.play('pickup');
      callbacks.message('Found ' + itemName(result.bonus).toLowerCase() + '.');
    } else if (result.unsuited) {
      const block = blocks[broken.material];
      callbacks.message(block.name + (block.tier > 1 ? ' needs a stone pick or better' : ' needs a pick') + ' to collect.');
    }
    if (result.broke) {
      callbacks.message('Your ' + itemName(held).toLowerCase() + ' broke.');
    }
    showSelection();
  }

  /** Diagnostics line naming the nearest creature and where it is. */
  function nearestCreature() {
    let best = null;
    let distance = Infinity;
    for (const creature of fauna.creatures) {
      const away = Math.hypot(creature.feet[0] - player.feet[0], creature.feet[2] - player.feet[2]);
      if (away < distance) {
        best = creature;
        distance = away;
      }
    }
    if (!best) return 'Nearest creature —';
    return 'Nearest ' + best.species.name + ' ' + best.feet.map(value => value.toFixed(1)).join(' / ') +
      ' · ' + distance.toFixed(1) + ' blocks · ' + best.health + ' health';
  }

  /** @param {number} time */
  function frame(time) {
    if (lostContext) return;
    animation = requestAnimationFrame(frame);
    const interval = settings.fps ? 1000 / settings.fps : 0;
    if (time + 0.75 < nextDraw) return;
    const frameMs = Math.max(0, time - lastTime);
    lastTime = time;
    nextDraw = interval ? Math.max(nextDraw + interval, time - interval + 1) : time;
    const playing = mode !== 'paused';
    const streaming = playing || !spawnReady || redraw;
    if (streaming) {
      world.stream(player.feet[0], player.feet[2]);
      renderer.sync(world);
    }
    if (!spawnReady && nearbyMeshesReady()) {
      if (player.recoverPosition(world)) {
        saver.mark();
        callbacks.message('Moved the player clear of solid terrain.');
      }
      spawnReady = true;
      callbacks.ready();
    }
    if (playing && spawnReady) {
      frames++;
      slowest = Math.max(slowest, frameMs);
      worldTime = advanceClock(worldTime, Math.min(frameMs, 250) / 1000, snapshot.dayMinutes);
      saver.mark();
      accumulator += Math.min(frameMs / 1000, MAX_FRAME_TIME);
      while (accumulator >= FIXED_STEP) {
        const lookX = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
        const lookY = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'));
        if (lookX || lookY) look(lookX * 6, lookY * 6);
        const crouch = keys.has('ShiftLeft') || keys.has('ShiftRight');
        const sprint = (tapSprint || (settings.toggleSprint ? sprinting : keys.has('ControlLeft') || keys.has('ControlRight'))) &&
          keys.has('KeyW') && !crouch && !player.crouching && (!survival || vitals.canSprint);
        const [oldX, , oldZ] = player.feet;
        const wasGrounded = player.grounded;
        if (jump && wasGrounded) audio.play('jump');
        player.step(world, keys, FIXED_STEP, jump, sprint, crouch);
        if (survival) {
          const {
            walkExhaustion, sprintExhaustion, jumpExhaustion, sprintJumpExhaustion,
          } = survivalDefaults;
          vitals.exert(Math.hypot(player.feet[0] - oldX, player.feet[2] - oldZ) * (sprint ? sprintExhaustion : walkExhaustion));
          if (jump && wasGrounded) vitals.exert(sprint ? sprintJumpExhaustion : jumpExhaustion);
          const harm = vitals.step(player, world, FIXED_STEP);
          if (harm) {
            audio.play('hurt');
            hurt.classList.remove('flash');
            void hurt.offsetWidth;
            hurt.classList.add('flash');
          }
          if (vitals.dead) {
            die(harm?.cause === 'drowning' ? 'You ran out of air.' : 'You fell too far.');
            return;
          }
        }
        if (player.respawnOutOfBounds()) {
          vitals.peak = null;
          pause();
          spawnReady = false;
          callbacks.message('Returned to the world spawn.');
          return;
        }
        if (player.grounded) {
          if (!wasGrounded) audio.play('land');
          stepDistance += Math.hypot(player.feet[0] - oldX, player.feet[2] - oldZ);
          if (stepDistance >= (sprint ? 1.55 : 1.3)) {
            stepDistance = 0;
            audio.play('step');
          }
        }
        jump = false;
        accumulator -= FIXED_STEP;
      }
      if (survival) mine(Math.min(frameMs, 250) / 1000);
      const struck = fauna.update(world, player.feet, Math.min(frameMs, 250) / 1000,
        { hostiles: survival, daylight: daylight(worldTime) });
      if (struck && survival) {
        vitals.damage(inventory.protect(struck));
        for (const id of inventory.wearArmor()) callbacks.message('Your ' + itemName(id).toLowerCase() + ' broke.');
        audio.play('hurt');
        hurt.classList.remove('flash');
        void hurt.offsetWidth;
        hurt.classList.add('flash');
        if (player.grounded) player.velocityY = 4;
        saver.mark();
        showVitals();
        if (vitals.dead) {
          die('A gloamer caught you.');
          return;
        }
      }
      drops.update(world, Math.min(frameMs, 250) / 1000);
      gather();
    }
    // Furnaces work during play and while the inventory or a furnace screen is open.
    if (spawnReady && (playing || overlay === 'inventory')) {
      if (furnaces.step(Math.min(frameMs, 250) / 1000)) saver.mark();
      if (overlay === 'inventory') renderFurnace();
    }
    if (!savesPending && saver.dirty && autosaveDue(time, lastAttempt, settings.autosave)) void save().catch(() => {});
    if (!streaming) return;
    redraw = false;
    const [x, y, z] = player.feet;
    const position = player.feet.map(value => Math.floor(value + 0.00002)).join(' / ');
    if (coordinates.textContent !== position) coordinates.textContent = position;
    const eye = player.eye;
    const underwater = world.get(Math.floor(x), Math.floor(eye[1]), Math.floor(z)) === Block.WATER;
    const wading = world.get(Math.floor(x), Math.floor(y + 0.15), Math.floor(z)) === Block.WATER;
    if (playing && wading !== priorWater) audio.play('water');
    priorWater = wading;
    const target = playing ? pickBlock(world, eye, player.direction)?.cell ?? null : null;
    showVitals();
    const light = atmosphere(worldTime);
    if (time - lastSkyUpdate > 200) {
      sky.style.backgroundImage = skyGradient(light);
      lastSkyUpdate = time;
    }
    renderer.render(player, target, settings.radius, underwater, settings.resolution, settings.fov, light,
      playing ? mining.stage : -1, {
        ...buildCreatureMeshes(fauna.creatures, eye, settings.radius * CHUNK_SIZE, lightAt),
        items: buildDropMeshes(drops.items, eye, settings.radius * CHUNK_SIZE, lightAt),
      });
    if (!playing) {
      sampleStart = time;
      frames = 0;
      slowest = 0;
      return;
    }
    if (time - sampleStart < 500) return;
    const mean = (time - sampleStart) / frames;
    fps.textContent = Math.round(1000 / mean) + ' FPS';
    if (settings.debug) {
      debug.textContent = [
        'WildStrata v' + __APP_VERSION__ + ' · ' + snapshot.info.name,
        fps.textContent + ' · ' + mean.toFixed(1) + ' ms avg · ' + slowest.toFixed(1) + ' ms max',
        'XYZ ' + x.toFixed(2) + ' / ' + y.toFixed(2) + ' / ' + z.toFixed(2) + ' · Facing ' +
          player.yaw.toFixed(2) + ' / ' + player.pitch.toFixed(2),
        'Chunk ' + chunkCoord(x) + ' / ' + chunkCoord(z) + ' · ' + world.terrain.column(Math.floor(x), Math.floor(z)).biome,
        'Seed ' + snapshot.info.seed + ' · Terrain v' + snapshot.terrainVersion + ' · Radius ' + settings.radius +
          ' · Time ' + worldTime.toFixed(4),
        'Loaded ' + world.chunks.size + ' · Generation ' + world.pendingGeneration + ' · Mesh ' + world.dirtyMeshes.size +
          ' · Creatures ' + fauna.creatures.length + ' (' + fauna.creatures.filter(c => c.species.hostile).length + ' hostile)',
        'Light ' + (() => {
          const light = world.lightAt(Math.floor(x), Math.floor(y + 0.5), Math.floor(z));
          return light === null ? '—' : 'sky ' + (light >> 4) + ' · block ' + (light & 15);
        })() + ' · Daylight ' + daylight(worldTime).toFixed(2) + ' · Armor ' + inventory.armorPoints,
        nearestCreature(),
        'Drawn triangles ' + renderer.triangles.toLocaleString(),
        saveStatus + (saver.dirty ? ' · Unsaved progress' : '') + ' · Last save ' +
          (saver.lastSaved ? new Date(saver.lastSaved).toLocaleTimeString() : snapshot.info.lastPlayedAt ?? '—'),
      ].join('\n');
    }
    frames = 0;
    slowest = 0;
    sampleStart = time;
  }

  showSelection();
  showVitals();
  animation = requestAnimationFrame(frame);
  return {
    resume, pause, save,
    /** @param {Preferences} value */
    apply(value) {
      settings = value;
      sprinting = false;
      nextDraw = performance.now();
      world.setRenderDistance(value.radius);
      redraw = true;
    },
    dispose() {
      pause();
      listeners.abort();
      clearTimeout(selectionTimer);
      cancelAnimationFrame(animation);
      renderer.dispose();
      fauna.clear();
      world.chunks.clear();
      world.dirtyMeshes.clear();
      world.modifications.clear();
      slots.replaceChildren();
      storageGrid.replaceChildren();
      hotbarGrid.replaceChildren();
      recipeList.replaceChildren();
      furnaces.clear();
      drops.clear();
      for (const view of Object.values(furnaceCells)) view.button.remove();
      furnaceView.hidden = true;
      inventoryTitle.textContent = 'Inventory';
      hearts.replaceChildren();
      airView.replaceChildren();
      foodView.replaceChildren();
      armorView.replaceChildren();
      armorGrid.replaceChildren();
      vitalsView.hidden = true;
      debug.textContent = '';
    },
  };
}

element('version').textContent = 'v' + __APP_VERSION__;
runApp(startSession);
