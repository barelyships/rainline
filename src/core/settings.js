// Settings and progress, kept in localStorage when the browser allows it (sandboxed frames may not).

const KEY = 'rainline.v1';
export const DEFAULTS = {
  sens: 1,
  fov: 74,
  invertY: false,
  motion: 1,
  speedFx: true,
  cinema: 'full',
  holdSlide: true,
  autoHop: true,
  speedo: 'fast',
  master: 0.9,
  rain: 0.9,
  music: 0.7,
  sfx: 0.8,
  quality: 'auto',
  hud: true,
  hints: true,
  touch: 'auto',
};

/** Is there anything to carry on with? */
export const hasProgress = ({ lanterns, notes, crowns, finished }) => finished || lanterns.length + notes.length + crowns.length > 0;

export class Settings {
  constructor(over = {}) {
    let saved = {};
    try {
      saved = JSON.parse(globalThis.localStorage?.getItem(KEY) || '{}') || {};
    } catch {
      /* storage blocked: play without saving */
    }
    Object.assign(this, DEFAULTS, saved.settings || {}, over);
    this.progress = { lanterns: [], notes: [], crowns: [], runs: {}, best: null, finished: false, ...(saved.progress || {}) };
    this._subs = new Set();
  }
  /** Change one setting; subscribers get (key, value). */
  set(key, value) {
    this[key] = value;
    this._subs.forEach((f) => f(key, value));
    this.save();
  }
  onChange(fn) {
    this._subs.add(fn);
    return () => this._subs.delete(fn);
  }
  save() {
    const settings = {};
    for (const k of Object.keys(DEFAULTS)) settings[k] = this[k];
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify({ settings, progress: this.progress }));
    } catch {
      /* ignore */
    }
  }
  resetProgress() {
    const { best, runs } = this.progress;
    this.progress = { lanterns: [], notes: [], crowns: [], runs, best, finished: false };
    this.save();
  }
}
