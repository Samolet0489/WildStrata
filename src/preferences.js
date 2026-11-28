import { between, record } from './save-format.js';

export const defaults = {
  radius: 4, fullscreen: false, resolution: 1, fps: 0, fov: 72, debug: false,
  sensitivity: 1, invertY: false, toggleSprint: false,
  master: 0.8, effects: 0.65, mute: false, autosave: 60,
};

/** @typedef {typeof defaults} Preferences */

/** @param {unknown} value @returns {Preferences} */
export function preferences(value) {
  try {
    const raw = record(value);
    return {
      radius: between(raw.radius, 2, 8) && Number.isInteger(raw.radius) ? raw.radius : defaults.radius,
      fullscreen: raw.fullscreen === true,
      resolution: between(raw.resolution, 0.5, 1.5) ? raw.resolution : defaults.resolution,
      fps: raw.fps === 30 || raw.fps === 60 || raw.fps === 120 ? raw.fps : defaults.fps,
      fov: between(raw.fov, 55, 100) ? raw.fov : defaults.fov,
      debug: raw.debug === true,
      sensitivity: between(raw.sensitivity, 0.25, 3) ? raw.sensitivity : defaults.sensitivity,
      invertY: raw.invertY === true,
      toggleSprint: raw.toggleSprint === true,
      master: between(raw.master, 0, 1) ? raw.master : defaults.master,
      effects: between(raw.effects, 0, 1) ? raw.effects : defaults.effects,
      mute: raw.mute === true,
      autosave: between(raw.autosave, 10, 600) && Number.isInteger(raw.autosave) ? raw.autosave : defaults.autosave,
    };
  } catch {
    return { ...defaults };
  }
}
