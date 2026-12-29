// Picks a quality level nobody has to think about, then keeps the picture smooth: first by adjusting the resolution, only then by dropping effects.
// It remembers what was too much, so that it settles instead of swinging back and forth, and it goes up again when there is room.
import { clamp } from '../core/m.js';

const LEVELS = ['low', 'medium', 'high', 'ultra'],
  BEST = LEVELS.indexOf('high'); // ultra is for those who ask for it
const GOOD = 1000 / 57,
  SLOW = 1000 / 54, // ms per frame. Whatever lies between is left alone
  SMALLEST = 0.6;
const EASY = { low: 1.6e6, medium: 2.4e6, high: 4e6, ultra: 9e6 }; // pixels to begin with: a sharper picture has to be earned
/** The graphics card's name, as far as the browser tells. */
const chip = (gl) => {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
};
const FAST = /Apple (M\d|GPU)|RTX|RX [5-9]\d{3}|Radeon Pro|GTX 1[06-9]|GTX 9[78]0|R9 2|Arc/i, // Safari only says "Apple GPU"; Firefox rounds to "GeForce GTX 980, or similar" or "Radeon R9 200 Series, or similar"
  SHARED = /Intel|HD Graphics|Iris|Mali|Adreno|PowerVR|Vega|Radeon(\(TM\))? Graphics/i; // built into the processor: not even worth trying more than medium

/** A first guess from the name of the graphics chip; measuring does the rest. */
export function guessQuality(gl) {
  const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;
  if (phone) return 'low';
  const name = chip(gl);
  if (/SwiftShader|llvmpipe|Basic Render|Software/i.test(name)) return 'low';
  return FAST.test(name) ? 'high' : 'medium';
}

export class AutoQuality {
  constructor(renderer) {
    this.r = renderer;
    this.on = true;
    const gl = renderer.gl?.getContext?.(),
      name = gl ? chip(gl) : '';
    this.best = SHARED.test(name) && !FAST.test(name) ? LEVELS.indexOf('medium') : BEST;
    this.reset();
  }
  /** Begins again: after a change in the settings, or when the window has a new size. */
  reset() {
    this.sum = this.n = this.bad = this.good = this.long = this.odd = this.doubt = 0;
    this.wait = 2;
    this.limit = 1.01; // the size that was too much a moment ago
    this.top = this.best; // the highest level that has not failed yet
    this.patience = 60; // smooth seconds before something that failed is tried again
    this.pace = 0; // ms per frame that nothing here can change: a cap of the browser or the screen, a busy processor
    this.trial = null; // the state before the last cut, until it is clear whether the cut helped
    this.risen = false; // a better level has just been tried
  }
  /** The size to begin with on a very large screen. */
  start() {
    const r = this.r,
      s = Math.min(r.dpr, r.q.dpr),
      scale = clamp(Math.sqrt(EASY[r.qualityName] / (r.w * r.h * s * s)), SMALLEST, 1);
    if (scale < r.scale - 0.02) this._to(r.qualityName, scale);
  }

  /** Call once per rendered frame with the real time since the last one. Works in windows of about a second. */
  frame(dt) {
    if (!this.on) return;
    if (dt > 0.25) {
      if (++this.long < 4) return; // one long gap is a hidden tab or a breakpoint; four in a row are a slow computer
    } else this.long = 0;
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    this.sum += dt * 1000;
    this.n++;
    if (this.sum < 900) return;
    const ms = this.sum / this.n;
    this.sum = this.n = 0;
    this._judge(ms);
  }

  _judge(ms) {
    const r = this.r,
      t = this.trial;
    if (t && (t.level !== r.qualityName || r.scale < t.scale * 0.85)) {
      this.trial = null;
      if (ms > t.ms * 0.94) {
        // a much smaller picture, or a simpler one, was no faster: give it back
        const level = LEVELS.indexOf(t.level);
        if (t.level === r.qualityName && level > 0) {
          this.trial = { ...t, ms }; // it is not the pixels; perhaps it is the number of things
          this._to(LEVELS[level - 1], t.scale);
        } else {
          this.pace = ms;
          this.limit = 1.01;
          this._to(t.level, t.scale);
        }
        return;
      }
      if (t.level !== r.qualityName) this.top = LEVELS.indexOf(r.qualityName); // it did help, so stay here
    }
    if (this.pace) {
      if (Math.abs(ms - this.pace) < this.pace * 0.15) this.odd = 0;
      else if (++this.odd > 2) this.pace = this.odd = 0;
      if (this.pace) return;
    }
    // a little too slow for one second says nothing: a few hiccups of the processor look the same
    if (ms > SLOW && ms < 21 && ++this.doubt < 3) return;
    this.doubt = 0;
    if (ms > SLOW) {
      this.good = 0;
      if (this.risen) {
        // too much for this computer: a sharp picture with fewer effects beats a blurred one with all of them
        this.risen = false;
        this.best = this.top = LEVELS.indexOf(r.qualityName) - 1;
        this._to(LEVELS[this.top], 1);
        return;
      }
      this.trial ??= { ms, level: r.qualityName, scale: r.scale };
      this.limit = r.scale - 0.03; // nor anything close to it
      if (r.scale > SMALLEST + 0.03) this._to(r.qualityName, Math.max(SMALLEST, r.scale * clamp(Math.sqrt(16 / ms), 0.6, 0.95)));
      else if (++this.bad > 1) this._lower();
      return;
    }
    this.bad = 0;
    this.trial = null;
    if (ms > GOOD) return;
    const level = LEVELS.indexOf(r.qualityName);
    if (++this.good > 5) this.risen = false;
    if (this.good > 5 && r.scale < 1 && r.scale + 0.05 < this.limit) this._to(r.qualityName, Math.min(1, r.scale + 0.05));
    else if (this.good > 8 && r.scale > 0.99 && level < this.top) {
      this._to(LEVELS[level + 1], 0.85);
      this.risen = true;
    } else if (this.good > this.patience) {
      // smooth for a long time: dare to try again what failed before, and be slower to try it a third time
      this.good = 6;
      this.limit = 1.01;
      this.top = Math.min(this.best, this.top + 1);
      this.patience *= 2;
    }
  }

  /** One level down, for good unless a quiet minute says otherwise. */
  _lower() {
    const level = LEVELS.indexOf(this.r.qualityName);
    this.bad = 0;
    if (level === 0) return;
    this.top = level - 1;
    this.limit = 1.01;
    this.trial = null;
    this._to(LEVELS[level - 1], 0.7);
  }
  _to(level, scale) {
    const r = this.r,
      same = level === r.qualityName;
    r.scale = scale;
    if (same) r.resize(r.w, r.h, r.dpr);
    else r.setQuality(level);
    this.good = 0;
    this.wait = same ? 0.6 : 1.5;
  }
}
