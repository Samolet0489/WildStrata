// Platform for the Node launcher (launcher/launch.js). The launcher serves the
// game on 127.0.0.1 and stores worlds as files through a token-protected API.

/** @typedef {import('./platform.js').Platform} Platform */

const HEARTBEAT = 20_000;
const LOST = 'WildStrata lost contact with its launcher. Close this window and start WildStrata again.';

/** Reads the token the launcher writes into the page, or null outside the launcher. */
export function launcherToken() {
  const meta = document.querySelector('meta[name="wildstrata-launcher"]');
  const token = meta?.getAttribute('content');
  return token && /^[\w-]{20,}$/.test(token) ? token : null;
}

/** @param {string} token @returns {Platform} */
export function launcherPlatform(token) {
  const page = crypto.randomUUID();
  let quitting = false;
  /** @type {(() => void) | null} */
  let closeListener = null;
  /** @type {() => boolean} */
  let guard = () => false;

  /** @param {string} name @param {unknown[]} args */
  async function call(name, args = []) {
    /** @type {{ok: boolean, value?: unknown, error?: string}} */
    let result;
    try {
      const response = await fetch('/api/' + name, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WildStrata-Token': token, 'X-WildStrata-Page': page },
        body: JSON.stringify(args),
      });
      result = await response.json();
    } catch {
      throw new Error(LOST);
    }
    if (!result.ok) throw new Error(result.error ?? LOST);
    return result.value;
  }

  const claimed = call('claim');
  claimed.catch(() => {});
  /** @param {string} name @param {...unknown} args */
  const request = (name, ...args) => claimed.then(() => call(name, args));

  addEventListener('beforeunload', event => {
    // Closing the window cannot wait for an asynchronous save, so ask first while a world is open.
    if (!quitting && guard()) event.preventDefault();
  });
  addEventListener('pagehide', () => {
    if (quitting) return;
    navigator.sendBeacon('/api/closed', new Blob([JSON.stringify({ token, page })], { type: 'text/plain' }));
  });

  return {
    list: () => /** @type {Promise<any>} */ (request('list')),
    create: value => /** @type {Promise<any>} */ (request('create', value)),
    load: id => /** @type {Promise<any>} */ (request('load', id)),
    save: (id, snapshot) => /** @type {Promise<any>} */ (request('save', id, snapshot)),
    rename: async (id, name) => { await request('rename', id, name); },
    delete: async id => { await request('delete', id); },
    readSettings: () => /** @type {Promise<any>} */ (request('readSettings')),
    writeSettings: value => /** @type {Promise<any>} */ (request('writeSettings', value)),
    async fullscreen(value) {
      if (value && !document.fullscreenElement) await document.documentElement.requestFullscreen().catch(() => {});
      else if (!value && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    },
    async ready() {
      await claimed;
      setInterval(() => { void request('heartbeat').catch(() => {}); }, HEARTBEAT);
    },
    async finishClose(success) {
      if (!success) return;
      quitting = true;
      await request('quit').catch(() => {});
      window.close();
    },
    onClose(listener) { closeListener = listener; },
    onFullscreen(listener) {
      document.addEventListener('fullscreenchange', () => listener(Boolean(document.fullscreenElement)));
    },
    guardClose(active) { guard = active; },
    async exit() {
      if (closeListener) closeListener();
      else await this.finishClose(true);
    },
  };
}
