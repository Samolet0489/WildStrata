import { AppState } from './app-state.js';
import { isDesktop, platform } from './platform.js';
import { defaults, preferences } from './preferences.js';
import { validateSeed } from './save-format.js';
import { audio } from './audio.js';

/** @typedef {import('./app-state.js').View} View */
/** @typedef {import('./main.js').Callbacks} Callbacks */
/** @typedef {import('./save-format.js').Snapshot} Snapshot */
/** @typedef {import('./preferences.js').Preferences} Preferences */
/** @typedef {{resume:()=>void,pause:()=>void,save:(manual?:boolean)=>Promise<void>,apply:(value:Preferences)=>void,dispose:()=>void}} Session */

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @param {{new(...args:any[]):T}} [type]
 * @returns {T}
 */
export function element(id, type) {
  const node = document.getElementById(id);
  if (!node || (type && !(node instanceof type))) throw new Error('Missing game UI element: ' + id);
  return /** @type {T} */ (node);
}

/** @param {(snapshot:Snapshot,settings:Preferences,callbacks:Callbacks)=>Session} startSession */
export function runApp(startSession) {
  const state = new AppState();
  const game = element('game');
  const panels = document.querySelectorAll('section[data-panel]');
  const hud = document.querySelector('.hud');
  const canvas = element('field', HTMLCanvasElement);
  const status = element('status');
  const debug = element('debug');
  const worldLabel = element('world-label');
  const list = element('world-list');
  const creation = element('create-form', HTMLFormElement);
  const settingsForm = element('settings-form', HTMLFormElement);
  const quality = element('quality', HTMLSelectElement);
  const enter = element('enter', HTMLButtonElement);
  const dialog = element('world-dialog', HTMLDialogElement);
  const dialogForm = element('world-dialog-form', HTMLFormElement);
  const renameInput = dialogForm.querySelector('input');
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const presets = {
    low: { radius: 2, resolution: 0.65, fps: 30 },
    balanced: { radius: 4, resolution: 1, fps: 0 },
    high: { radius: 6, resolution: 1.25, fps: 0 },
  };
  let settings = { ...defaults };
  /** @type {Session|null} */
  let session = null;
  /** @type {'home'|'paused'} */
  let settingsBack = 'home';
  /** @type {'home'|'worlds'} */
  let createBack = 'home';
  /** @type {{ id:string, remove:boolean }|null} */
  let confirmation = null;
  /** @type {Promise<void>|null} */
  let pending = null;
  let closing = false;
  let noticeTimer = 0;

  /** @param {View} next */
  function show(next) {
    state.move(next);
    game.dataset.view = next;
    panels.forEach(panel => {
      if (panel instanceof HTMLElement) panel.hidden = panel.dataset.panel !== next;
    });
    if (hud instanceof HTMLElement) hud.hidden = next !== 'playing';
    debug.hidden = next !== 'playing' || !settings.debug;
    const focus = document.querySelector('[data-panel="' + next + '"] button:not(:disabled)');
    if (focus instanceof HTMLButtonElement) focus.focus();
  }

  /** @param {string} text @param {boolean} transient */
  function message(text, transient = false) {
    clearTimeout(noticeTimer);
    status.textContent = text;
    status.hidden = !text;
    if (transient) noticeTimer = window.setTimeout(() => { status.hidden = true; }, 3000);
  }

  /** @param {unknown} error */
  function errorMessage(error) {
    message(error instanceof Error ? error.message : 'WildStrata could not complete that action. Please retry.');
  }

  /** @param {() => Promise<void>} operation */
  function perform(operation) {
    if (pending || closing) return;
    pending = operation().catch(errorMessage).finally(() => { pending = null; });
  }

  /** @param {Snapshot} snapshot */
  function open(snapshot) {
    element('load-progress').textContent = 'Generating and meshing the nearby chunks…';
    enter.disabled = true;
    canvas.hidden = false;
    worldLabel.textContent = snapshot.info.name + ' · Seed ' + snapshot.info.seed;
    worldLabel.hidden = false;
    try {
      session = startSession(snapshot, settings, {
        ready() {
          enter.disabled = false;
          element('load-progress').textContent = 'Nearby terrain is ready.';
          enter.focus();
        },
        play() { show('playing'); },
        pause() {
          if (state.view === 'playing' || state.view === 'loading' || state.view === 'inventory') show('paused');
        },
        inventory() { show('inventory'); },
        died(cause) {
          element('death-cause').textContent = cause + ' You will return to the world spawn with your inventory.';
          show('dead');
        },
        message(text) { message(text, text === 'World saved.'); },
        debug(visible) { void updateSettings({ ...settings, debug: visible }).catch(errorMessage); },
      });
    } catch (error) {
      console.error(error);
      canvas.hidden = true;
      worldLabel.hidden = true;
      const detail = error instanceof Error && error.message ? ' Reason: ' + error.message : '';
      throw new Error('The world could not start.' + detail);
    }
  }

  /** @param {string} id @param {string} label @param {()=>void} clicked */
  function button(id, label, clicked) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.id = id;
    item.addEventListener('click', clicked);
    return item;
  }

  /** @param {string} id */
  async function load(id) {
    message('');
    element('load-progress').textContent = 'Reading world data…';
    enter.disabled = true;
    show('loading');
    try {
      const result = await platform.load(id);
      open(result.snapshot);
      if (result.recovered) message('Recovered the previous complete save. The most recent changes may be missing.');
    } catch (error) {
      show('worlds');
      throw error;
    }
  }

  async function worlds() {
    show('worlds');
    list.textContent = 'Reading worlds…';
    try {
      const rows = await platform.list();
      list.replaceChildren();
      if (!rows.length) list.textContent = 'No worlds yet. Create one to begin exploring.';
      for (const [index, row] of rows.entries()) {
        const card = document.createElement('article');
        card.className = 'world';
        const title = document.createElement('h3');
        const details = document.createElement('p');
        const actions = document.createElement('div');
        actions.className = 'row';
        if ('info' in row) {
          const { id, name, seed, createdAt, lastPlayedAt } = row.info;
          title.textContent = name;
          details.textContent = (row.mode === 'creative' ? 'Creative' : 'Survival') + ' · Seed ' + seed + ' · Created ' + date.format(new Date(createdAt)) +
            ' · Last played ' + (lastPlayedAt ? date.format(new Date(lastPlayedAt)) : '—') +
            (row.recovered ? ' · Backup available' : '');
          const play = button('play-world-' + index, 'Play', () => perform(() => load(id)));
          play.className = 'primary';
          actions.append(play, button('rename-world-' + index, 'Rename', () => confirm(id, name, false)));
          actions.append(button('delete-world-' + index, 'Delete', () => confirm(id, name, true)));
        } else {
          title.textContent = 'Unavailable world';
          details.textContent = row.error;
          actions.append(button('delete-world-' + index, 'Delete', () => confirm(row.id, 'this unavailable world', true)));
        }
        card.append(title, details, actions);
        list.append(card);
      }
    } catch (error) {
      list.textContent = 'The world list could not be read.';
      throw error;
    }
  }

  /** @param {string} id @param {string} name @param {boolean} remove */
  function confirm(id, name, remove) {
    if (pending || !renameInput) return;
    confirmation = { id, remove };
    element('dialog-title').textContent = remove ? 'Delete world?' : 'Rename world';
    element('dialog-description').textContent = remove
      ? 'Remove “' + name + '” from your world list?' + (isDesktop ? ' Its files will move to deleted-worlds.' : '')
      : '';
    element('rename-label').hidden = remove;
    renameInput.required = !remove;
    renameInput.value = remove ? '' : name;
    element('dialog-confirm').textContent = remove ? 'Delete World' : 'Rename World';
    dialog.showModal();
    if (remove) element('dialog-cancel').focus();
    else renameInput.select();
  }

  /** @param {Preferences} value */
  function syncSettingsForm(value) {
    for (const [key, setting] of Object.entries(value)) {
      const input = settingsForm.elements.namedItem(key);
      if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = Boolean(setting);
      else if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement) input.value = String(setting);
    }
    quality.value = Object.entries(presets).find(([, preset]) =>
      preset.radius === value.radius && preset.resolution === value.resolution && preset.fps === value.fps)?.[0] ?? '';
  }

  let pendingSettings = Promise.resolve();
  /** @param {Preferences} value @param {boolean} [changeWindow] */
  function updateSettings(value, changeWindow = true) {
    const fullscreenChanged = value.fullscreen !== settings.fullscreen;
    settings = preferences(value);
    audio.apply(settings);
    const updated = settings;
    debug.hidden = state.view !== 'playing' || !settings.debug;
    session?.apply(settings);
    if (state.view === 'settings') syncSettingsForm(settings);
    const task = pendingSettings.catch(() => {}).then(async () => {
      await platform.writeSettings(updated);
      if (changeWindow && fullscreenChanged) await platform.fullscreen(updated.fullscreen);
    });
    pendingSettings = task;
    return task;
  }

  /** @param {boolean} quit */
  async function save(quit) {
    if (!session) return;
    message('');
    show('saving');
    try {
      await session.save(true);
      if (quit) {
        session.dispose();
        session = null;
        canvas.hidden = true;
        worldLabel.hidden = true;
        show('home');
      } else show('paused');
    } catch {
      show('paused');
    }
  }

  async function closeGame() {
    if (closing) return;
    closing = true;
    if (dialog.open) dialog.close();
    await pending;
    session?.pause();
    try {
      if (session) {
        show('saving');
        await session.save(true);
      }
      // The settings form already reports its write errors. A failed settings write
      // must not prevent a later quit after the world itself was saved successfully.
      await pendingSettings.catch(() => {});
      show('shutdown');
      await platform.finishClose(true);
    } catch (error) {
      show(session ? 'paused' : 'home');
      errorMessage(error);
      closing = false;
      await platform.finishClose(false);
    }
  }

  /** @param {string} id @param {() => void} clicked */
  function on(id, clicked) {
    element(id, HTMLButtonElement).addEventListener('click', clicked);
  }
  on('play', () => perform(worlds));
  on('create', () => { createBack = 'home'; show('create'); });
  on('create-from-worlds', () => { createBack = 'worlds'; show('create'); });
  on('worlds-back', () => { if (!pending) show('home'); });
  on('create-back', () => show(createBack));
  on('settings', () => { settingsBack = 'home'; syncSettingsForm(settings); show('settings'); });
  on('pause-settings', () => { settingsBack = 'paused'; syncSettingsForm(settings); show('settings'); });
  on('settings-back', () => {
    if (settingsForm.reportValidity()) void updateSettings(settings).catch(errorMessage).finally(() => {
      if (state.view === 'settings' && !closing) show(settingsBack);
    });
  });
  on('settings-reset', () => { void updateSettings(defaults).catch(errorMessage); });
  on('enter', () => session?.resume());
  on('resume', () => session?.resume());
  on('save', () => perform(() => save(false)));
  on('save-quit', () => perform(() => save(true)));
  on('dead-save-quit', () => perform(() => save(true)));
  on('respawn', () => session?.resume());
  on('inventory-done', () => session?.resume());
  on('pause-exit', () => { void platform.exit().catch(errorMessage); });
  on('exit', () => { void platform.exit().catch(errorMessage); });
  on('dialog-cancel', () => dialog.close());

  creation.addEventListener('submit', event => {
    event.preventDefault();
    const form = new FormData(creation);
    perform(async () => {
      message('');
      enter.disabled = true;
      element('load-progress').textContent = 'Creating world…';
      show('loading');
      try {
        const seed = String(form.get('seed') ?? '');
        const random = new Int32Array(1);
        const snapshot = await platform.create({
          name: String(form.get('name')), seed: seed ? validateSeed(Number(seed)) : crypto.getRandomValues(random)[0],
          dayMinutes: Number(form.get('day')),
          mode: form.get('mode') === 'creative' ? 'creative' : 'survival',
        });
        open(snapshot);
      } catch (error) {
        show('worlds');
        await worlds().catch(() => {});
        throw error;
      }
    });
  });
  dialogForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!confirmation) return;
    const { id, remove } = confirmation;
    const name = renameInput?.value ?? '';
    dialog.close();
    perform(async () => {
      if (remove) await platform.delete(id);
      else await platform.rename(id, name);
      await worlds();
    });
  });
  creation.addEventListener('change', () => {
    element('mode-description').textContent = new FormData(creation).get('mode') === 'creative'
      ? 'Build with unlimited materials. Blocks break instantly and nothing can harm you.'
      : 'Gather materials by mining, and watch your health, food and air.';
  });
  settingsForm.addEventListener('submit', event => event.preventDefault());
  settingsForm.addEventListener('change', event => {
    const input = event.target;
    if (input === quality) {
      const preset = presets[/** @type {keyof typeof presets} */ (quality.value)];
      if (preset) void updateSettings({ ...settings, ...preset }).catch(errorMessage);
      return;
    }
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement) || !input.checkValidity()) return;
    const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : Number(input.value);
    void updateSettings(preferences({ ...settings, [input.name]: value })).catch(errorMessage);
  });

  if (!isDesktop) {
    for (const id of ['exit', 'pause-exit', 'fullscreen-setting', 'fullscreen-control']) element(id).hidden = true;
  }
  window.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('button')) {
      audio.unlock();
      audio.play('menu');
    }
  }, { capture: true });
  const query = new URLSearchParams(location.search);
  const initialSeed = creation.elements.namedItem('seed');
  if (initialSeed instanceof HTMLInputElement && query.has('seed')) initialSeed.value = query.get('seed') ?? '';
  platform.onFullscreen(value => {
    if (value !== settings.fullscreen) void updateSettings({ ...settings, fullscreen: value }, false).catch(errorMessage);
  });
  platform.onClose(() => { void closeGame().catch(errorMessage); });
  platform.guardClose?.(() => Boolean(session) && !closing);
  void platform.readSettings().then(async saved => {
    const radius = query.has('radius') ? Number(query.get('radius')) : saved.radius;
    settings = preferences({ ...saved, radius });
    audio.apply(settings);
    session?.apply(settings);
    syncSettingsForm(settings);
    await platform.fullscreen(settings.fullscreen);
  }).catch(errorMessage).finally(() => { void platform.ready().catch(errorMessage); });
}
