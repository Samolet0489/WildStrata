const transitions = {
  home: ['worlds', 'create', 'settings', 'shutdown'],
  worlds: ['home', 'create', 'loading', 'shutdown'],
  create: ['worlds', 'home', 'loading', 'shutdown'],
  loading: ['playing', 'paused', 'worlds', 'saving', 'shutdown'],
  playing: ['paused', 'inventory', 'dead', 'saving', 'shutdown'],
  inventory: ['playing', 'paused', 'saving', 'shutdown'],
  dead: ['playing', 'saving', 'shutdown'],
  paused: ['playing', 'settings', 'saving', 'shutdown'],
  settings: ['home', 'paused', 'saving', 'shutdown'],
  saving: ['home', 'paused', 'shutdown'],
  shutdown: ['home', 'paused'],
};

/** @typedef {keyof typeof transitions} View */

export class AppState {
  /** @type {View} */
  view = 'home';

  /** @param {View} next */
  move(next) {
    if (next === this.view) return;
    if (!transitions[this.view].includes(next)) throw Error('Invalid game view transition from ' + this.view + ' to ' + next);
    this.view = next;
  }
}
