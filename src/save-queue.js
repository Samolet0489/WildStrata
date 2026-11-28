/**
 * Serializes writes and acknowledges only the revision captured by a successful write.
 * @template T
 */
export class SaveQueue {
  #revision = 0;
  #saved = 0;
  #tail = Promise.resolve();
  lastSaved = 0;

  /** @param {() => T} snapshot @param {(value:T) => Promise<unknown>} write */
  constructor(snapshot, write) {
    this.snapshot = snapshot;
    this.write = write;
  }

  get dirty() { return this.#revision !== this.#saved; }
  mark() { this.#revision++; }

  /** @param {boolean} force */
  save(force = false) {
    const task = this.#tail.then(async () => {
      if (!force && !this.dirty) return;
      const revision = this.#revision;
      await this.write(this.snapshot());
      this.#saved = revision;
      this.lastSaved = Date.now();
    });
    this.#tail = task.catch(() => {});
    return task;
  }
}

/** @param {number} now @param {number} lastAttempt @param {number} seconds */
export function autosaveDue(now, lastAttempt, seconds) {
  return now - lastAttempt >= seconds * 1000;
}
