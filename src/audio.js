const effects = {
  menu: { frequency: 440, end: 580, noise: 0.06, time: 0.08, gain: 0.11, interval: 0.05 },
  step: { frequency: 125, end: 85, noise: 0.57, time: 0.095, gain: 0.11, interval: 0.19 },
  jump: { frequency: 145, end: 232, noise: 0.23, time: 0.10, gain: 0.09, interval: 0.20 },
  land: { frequency: 140, end: 60, noise: 0.45, time: 0.14, gain: 0.18, interval: 0.19 },
  break: { frequency: 380, end: 78, noise: 0.72, time: 0.16, gain: 0.17, interval: 0.065 },
  place: { frequency: 205, end: 68, noise: 0.34, time: 0.11, gain: 0.17, interval: 0.065 },
  water: { frequency: 540, end: 109, noise: 0.38, time: 0.19, gain: 0.12, interval: 0.24 },
  dig: { frequency: 260, end: 120, noise: 0.8, time: 0.07, gain: 0.09, interval: 0.22 },
  hurt: { frequency: 310, end: 140, noise: 0.25, time: 0.22, gain: 0.2, interval: 0.3 },
  pickup: { frequency: 620, end: 900, noise: 0.05, time: 0.07, gain: 0.08, interval: 0.06 },
  strike: { frequency: 210, end: 96, noise: 0.52, time: 0.09, gain: 0.16, interval: 0.1 },
  eat: { frequency: 330, end: 170, noise: 0.66, time: 0.13, gain: 0.12, interval: 0.12 },
};

/** @typedef {keyof typeof effects} Effect */
/** @typedef {Pick<import('./preferences.js').Preferences,'master'|'effects'|'mute'>} Levels */

export class GameAudio {
  /** @type {AudioContext|null} */
  context = null;
  /** @type {GainNode|null} */
  output = null;
  /** @type {AudioBuffer|null} */
  noise = null;
  /** @type {Map<Effect,number>} */
  last = new Map();
  /** @type {Map<OscillatorNode,{noise:AudioBufferSourceNode,kind:Effect}>} */
  playing = new Map();
  levels = { master: 0.8, effects: 0.65, mute: false };

  unlock() {
    try {
      if (!this.context) {
        const audio = new AudioContext();
        this.context = audio;
        this.output = audio.createGain();
        this.output.connect(audio.destination);
        this.noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.33), audio.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        this.apply(this.levels);
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    } catch {
      // Audio hardware is optional for gameplay.
    }
  }

  /** @param {Levels} value */
  apply(value) {
    this.levels = value;
    if (this.context && this.output) {
      this.output.gain.setTargetAtTime(value.mute ? 0 : value.master * value.effects, this.context.currentTime, 0.025);
    }
  }

  /** @param {Effect} kind */
  play(kind) {
    const { context, output, noise } = this;
    if (!context || !output || !noise || context.state !== 'running' || this.levels.mute || this.playing.size >= 7) return;
    const effect = effects[kind];
    const t = context.currentTime;
    if (t - (this.last.get(kind) ?? -Infinity) < effect.interval) return;
    this.last.set(kind, t);
    const pitch = 0.88 + Math.random() * 0.24;
    const end = t + effect.time;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.001, t);
    envelope.gain.linearRampToValueAtTime(effect.gain, t + 0.009);
    envelope.gain.exponentialRampToValueAtTime(0.001, end);
    envelope.connect(output);

    const tone = context.createOscillator();
    tone.frequency.setValueAtTime(effect.frequency * pitch, t);
    tone.frequency.exponentialRampToValueAtTime(effect.end * pitch, end);
    tone.connect(envelope);
    const dust = context.createBufferSource();
    dust.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = kind === 'water' ? 410 : 730;
    const grain = context.createGain();
    grain.gain.value = effect.noise;
    dust.connect(filter).connect(grain).connect(envelope);
    this.playing.set(tone, { noise: dust, kind });
    tone.onended = () => {
      this.playing.delete(tone);
      envelope.disconnect();
      tone.disconnect();
      dust.disconnect();
      filter.disconnect();
      grain.disconnect();
    };
    tone.start(t);
    dust.start(t, Math.random() * 0.11);
    tone.stop(end);
    dust.stop(end);
  }

  stopGameplay() {
    for (const [tone, { noise, kind }] of this.playing) {
      if (kind === 'menu') continue;
      tone.stop();
      noise.stop();
    }
  }
}

export const audio = new GameAudio();
