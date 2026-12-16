import { between, initialSnapshot, record, validateId, validateMode, validateName, validateSeed, validateSnapshot } from './save-format.js';
import { preferences } from './preferences.js';
import { launcherPlatform, launcherToken } from './launcher-client.js';

/** @typedef {import('./save-format.js').Snapshot} Snapshot */
/** @typedef {import('./save-format.js').WorldListing} WorldListing */
/** @typedef {import('./preferences.js').Preferences} Preferences */
/** @typedef {{
 * list():Promise<WorldListing[]>,
 * create(value:{name:string,seed:number,dayMinutes:number,mode:import('./inventory.js').GameMode}):Promise<Snapshot>,
 * load(id:string):Promise<{snapshot:Snapshot,recovered:boolean}>,
 * save(id:string,snapshot:Snapshot):Promise<Snapshot['info']>,
 * rename(id:string,name:string):Promise<void>,
 * delete(id:string):Promise<void>,
 * readSettings():Promise<Preferences>,
 * writeSettings(value:Preferences):Promise<Preferences>,
 * fullscreen(value:boolean):Promise<void>,
 * ready():Promise<void>,
 * finishClose(success:boolean):Promise<void>,
 * onClose(listener:()=>void):void,
 * onFullscreen(listener:(value:boolean)=>void):void,
 * exit():Promise<void>,
 * guardClose?(active:()=>boolean):void,
 * }} Platform */

const host = /** @type {Window & {wildstrata?:Platform}} */ (window);
const token = host.wildstrata ? null : launcherToken();
/** True in the Electron build and the Node launcher, which both save worlds as files. */
export const isDesktop = Boolean(host.wildstrata || token);
const prefix = 'wildstrata.world.';

/** @param {string} id */
function readWorld(id) {
  const raw = localStorage.getItem(prefix + validateId(id));
  if (raw === null) throw new Error('This world is no longer available.');
  return validateSnapshot(JSON.parse(raw), id);
}

/** @type {Platform} */
const browser = {
  async list() {
    /** @type {WorldListing[]} */
    const rows = [];
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      try {
        const { info, mode } = readWorld(id);
        rows.push({ info, mode, recovered: false });
      }
      catch { rows.push({ id, error: 'This browser world could not be read.' }); }
    }
    /** @param {WorldListing} row */
    const date = row => 'info' in row ? row.info.lastPlayedAt ?? row.info.createdAt : '';
    return rows.sort((a, b) => date(b).localeCompare(date(a)));
  },
  async create(value) {
    const { name, seed, dayMinutes, mode } = record(value);
    if (!between(dayMinutes, 1, 120)) throw new Error('Day length must be 1–120 minutes.');
    const snapshot = initialSnapshot({
      id: crypto.randomUUID(), name: validateName(name), seed: validateSeed(seed),
      createdAt: new Date().toISOString(), lastPlayedAt: null,
    }, dayMinutes, validateMode(mode));
    localStorage.setItem(prefix + snapshot.info.id, JSON.stringify(snapshot));
    return snapshot;
  },
  async load(id) { return { snapshot: readWorld(id), recovered: false }; },
  async save(id, value) {
    const previous = readWorld(id);
    const timestamp = Math.max(Date.now(), Date.parse(previous.info.lastPlayedAt ?? previous.info.createdAt));
    const info = { ...previous.info, lastPlayedAt: new Date(timestamp).toISOString() };
    const incoming = validateSnapshot(value, id);
    if (incoming.info.seed !== previous.info.seed || incoming.mode !== previous.mode) {
      throw new Error('World identity cannot change during a save.');
    }
    localStorage.setItem(prefix + id, JSON.stringify({ ...incoming, info }));
    return info;
  },
  async rename(id, name) {
    const snapshot = readWorld(id);
    snapshot.info.name = validateName(name);
    localStorage.setItem(prefix + id, JSON.stringify(snapshot));
  },
  async delete(id) { localStorage.removeItem(prefix + validateId(id)); },
  async readSettings() {
    try { return preferences(JSON.parse(localStorage.getItem('wildstrata.settings') ?? 'null')); }
    catch { return preferences(null); }
  },
  async writeSettings(value) {
    const settings = preferences(value);
    localStorage.setItem('wildstrata.settings', JSON.stringify(settings));
    return settings;
  },
  async fullscreen() {},
  async ready() {},
  async finishClose() {},
  onClose() {},
  onFullscreen() {},
  async exit() {},
};

export const platform = host.wildstrata ?? (token ? launcherPlatform(token) : browser);

