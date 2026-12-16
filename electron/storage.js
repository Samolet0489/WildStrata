import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { between, initialSnapshot, InvalidSave, IncompatibleSave, record, validateId, validateMode, validateName, validateSeed, validateSnapshot } from '../src/save-format.js';
import { preferences } from '../src/preferences.js';

/** @typedef {import('../src/save-format.js').Snapshot} Snapshot */

/** @param {unknown} error */
function missing(error) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** @param {string} path @param {boolean} directory */
async function check(path, directory = false) {
  const stat = await lstat(path);
  if (directory ? !stat.isDirectory() : !stat.isFile()) throw new InvalidSave('Unexpected file or directory in WildStrata storage.');
  if (!directory && stat.size > 64 * 1024 * 1024) throw new InvalidSave('The save file is too large.');
}

/** @param {string} path */
async function read(path) {
  await check(path);
  return JSON.parse(await readFile(path, 'utf8'));
}

/** @param {string} path @param {unknown} data */
async function atomicWrite(path, data) {
  const temp = join(dirname(path), '.write-' + randomUUID());
  const handle = await open(temp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(JSON.stringify(data));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

/** @param {unknown} error */
function recoverable(error) {
  return missing(error) || error instanceof SyntaxError || error instanceof InvalidSave;
}

export class WorldStore {
  /** @param {string} base */
  constructor(base) {
    this.base = base;
    this.worlds = join(base, 'worlds');
    this.deleted = join(base, 'deleted-worlds');
    this.settings = join(base, 'settings.json');
  }

  async prepare() {
    await mkdir(this.base, { recursive: true });
    await check(this.base, true);
    for (const path of [this.worlds, this.deleted]) {
      await mkdir(path, { recursive: true });
      await check(path, true);
    }
  }

  /** @param {unknown} value */
  async paths(value) {
    const id = validateId(value);
    await check(this.worlds, true);
    const directory = join(this.worlds, id);
    await check(directory, true);
    return { id, directory, primary: join(directory, 'world.json'), backup: join(directory, 'world.bak.json') };
  }

  /** @param {unknown} value */
  async create(value) {
    const { name, seed, dayMinutes = 20, mode = 'survival' } = record(value);
    if (!between(dayMinutes, 1, 120)) throw new InvalidSave('Day length must be 1–120 minutes.');
    const id = randomUUID();
    const snapshot = initialSnapshot({
      id, name: validateName(name), seed: validateSeed(seed), createdAt: new Date().toISOString(), lastPlayedAt: null,
    }, dayMinutes, validateMode(mode));
    await check(this.worlds, true);
    const path = join(this.worlds, id);
    await mkdir(path);
    await atomicWrite(join(path, 'world.json'), snapshot);
    return snapshot;
  }

  /** @param {unknown} value */
  async load(value) {
    const { id, primary, backup } = await this.paths(value);
    try {
      return { snapshot: validateSnapshot(await read(primary), id), recovered: false };
    } catch (error) {
      if (!recoverable(error)) throw error;
      try {
        return { snapshot: validateSnapshot(await read(backup), id), recovered: true };
      } catch (backupError) {
        if (!recoverable(backupError)) throw backupError;
        throw new InvalidSave('Neither the world save nor its backup could be read.');
      }
    }
  }

  async list() {
    await check(this.worlds, true);
    /** @type {import('../src/save-format.js').WorldListing[]} */
    const worlds = [];
    for (const directory of await readdir(this.worlds, { withFileTypes: true })) {
      if (!directory.isDirectory()) continue;
      try { validateId(directory.name); } catch { continue; }
      try {
        const { snapshot, recovered } = await this.load(directory.name);
        worlds.push({ info: snapshot.info, mode: snapshot.mode, recovered });
      } catch (error) {
        worlds.push({ id: directory.name, error: storageMessage(error) });
      }
    }
    return worlds.sort((a, b) => listingDate(b).localeCompare(listingDate(a)));
  }

  /** @param {unknown} value @param {unknown} data */
  async save(value, data) {
    const { id, primary, backup } = await this.paths(value);
    const incoming = validateSnapshot(data, id);
    const { snapshot: previous, recovered } = await this.load(id);
    const snapshot = {
      ...incoming,
      info: {
        ...previous.info,
        lastPlayedAt: new Date(Math.max(Date.now(), Date.parse(previous.info.lastPlayedAt ?? previous.info.createdAt))).toISOString(),
      },
    };
    if (incoming.info.seed !== previous.info.seed || incoming.info.createdAt !== previous.info.createdAt ||
        incoming.mode !== previous.mode) {
      throw new InvalidSave('World identity cannot change during a save.');
    }
    if (!recovered) await atomicWrite(backup, previous);
    await atomicWrite(primary, snapshot);
    return snapshot.info;
  }

  /** @param {unknown} value @param {unknown} newName */
  async rename(value, newName) {
    const name = validateName(newName);
    const { id, primary, backup } = await this.paths(value);
    const { snapshot, recovered } = await this.load(id);
    if (!recovered) await atomicWrite(backup, snapshot);
    await atomicWrite(primary, { ...snapshot, info: { ...snapshot.info, name } });
  }

  /** @param {unknown} value */
  async delete(value) {
    const { id, directory } = await this.paths(value);
    await check(this.deleted, true);
    await rename(directory, join(this.deleted, id + '-' + randomUUID()));
  }

  async readSettings() {
    try {
      return preferences(await read(this.settings));
    } catch (error) {
      if (!recoverable(error)) throw error;
      return preferences(null);
    }
  }

  /** @param {unknown} value */
  async writeSettings(value) {
    record(value);
    await check(this.base, true);
    const settings = preferences(value);
    await atomicWrite(this.settings, settings);
    return settings;
  }
}

/** @param {import('../src/save-format.js').WorldListing} entry */
export function listingDate(entry) {
  return 'info' in entry ? entry.info.lastPlayedAt ?? entry.info.createdAt : '';
}

/** @param {unknown} error */
export function storageMessage(error) {
  if (error instanceof InvalidSave || error instanceof IncompatibleSave) return error.message;
  if (missing(error)) return 'This world is no longer available.';
  return 'WildStrata could not access its local data. Check available space and permissions, then retry.';
}

