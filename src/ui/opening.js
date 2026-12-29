// The first minute: a loading screen that is already the title, the one click every browser wants before it plays sound, and three lines
// of story while the city fades in. The rainline itself is the progress bar.

import { INTRO } from '../game/story.js';
import { clamp, damp } from '../core/m.js';
import { h, flip, say } from './dom.js';
import { hasProgress } from '../core/settings.js';

const FIRST = 1.3; // seconds from the click to the first line
const EACH = 2.75; // seconds per line, including the moment it takes to rise and sink
const HOLD = 2.15;
const END = FIRST + INTRO.length * EACH;

export class Opening {
  /** onWake: runs inside the first click or key press. onDone: the title can be shown. */
  constructor({ tide, bus, settings, onWake, onDone }) {
    Object.assign(this, { tide, bus, settings, onWake, onDone });
    this.phase = 'loading'; // then 'gate', 'intro', 'done'
    this.goal = 0.02;
    this.shown = 0;
    this.t = 0;
    this.cover = h('div.cover');
    this.label = h('p.status', { role: 'status' });
    this.button = h('button.begin', { type: 'button' }, 'Click to begin');
    this.gate = h('div.gate', null, this.label, this.button, h('p.advice', null, 'Best with headphones'));
    this.line = h('span');
    this.stage = h('p.rising', { 'aria-live': 'polite' }, this.line); // text that comes up out of the rainline
    this.skip = h('button.skip', { type: 'button', inert: true, onclick: () => this.finish() }, 'Skip');
    tide.deck.append(this.gate, this.stage, this.skip);
    tide.mark.rise = 1; // the letters are there from the first frame; their reflection arrives with the line
    tide.mark.reach = 0;
    this._press = (e) => this._pressed(e);
    addEventListener('click', this._press);
    addEventListener('keydown', this._press);
    bus.on('nav', ({ dir }) => {
      if (this.phase === 'intro' && dir === 'ok') this.finish();
    }); // a gamepad can skip, but not wake the sound
  }

  /** p: 0..1. At 1 the rainline runs to the right edge of the screen, and then the player is asked for the click. */
  progress(p, label) {
    this.goal = clamp(p);
    if (label) say(this.label, label);
  }

  touchWords(on) {
    say(this.button, on ? 'Tap to begin' : 'Click to begin');
  }

  update(dt) {
    if (this.phase === 'loading') this._load(dt);
    else if (this.phase === 'intro') this._tell(dt);
  }

  _load(dt) {
    this.shown = this.goal >= 1 ? Math.min(1, this.shown + dt * Math.max(0.5, (1 - this.shown) * 3)) : damp(this.shown, this.goal, 3, dt);
    this.tide.mark.reach = this.shown;
    if (this.shown < 1) return;
    this.phase = 'gate';
    flip(this.gate, 'open', true);
    this.button.focus({ preventScroll: true });
  }

  _pressed(e) {
    if (e.type === 'keydown' && (e.repeat || ['Escape', 'Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key))) return;
    if (this.phase === 'gate') {
      e.preventDefault();
      this._begin();
    } else if (this.phase === 'intro' && this.t > 0.6) {
      e.preventDefault();
      this.finish();
    }
  }

  _begin() {
    this.onWake();
    this.bus.emit('ui', { kind: 'click' });
    flip(this.gate, 'gone', true);
    this.phase = 'intro';
    if (hasProgress(this.settings.progress)) {
      this.finish();
      return;
    } // the story is for newcomers
    this.tide.mark.riseTo(0, 1.6);
    this.skip.inert = false;
    flip(this.skip, 'on', true);
  }

  _tell(dt) {
    this.t += dt;
    const i = Math.floor((this.t - FIRST) / EACH),
      into = this.t - FIRST - i * EACH;
    const up = i >= 0 && i < INTRO.length && into < HOLD;
    if (up) say(this.line, INTRO[i]);
    flip(this.stage, 'up', up);
    const seen = clamp((this.t - FIRST) / (END - FIRST));
    this.cover.style.opacity = 1 - seen * seen * (3 - 2 * seen);
    if (this.t >= END) this.finish();
  }

  /** Ends the intro now, whether it was told or skipped, and takes the opening off the page once it has faded. */
  finish() {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.tide.mark.reach = 1;
    const parts = [this.gate, this.stage, this.skip, this.cover];
    for (const part of parts) part.inert = true;
    flip(this.stage, 'up', false);
    flip(this.skip, 'on', false);
    flip(this.gate, 'gone', true);
    flip(this.cover, 'gone', true);
    setTimeout(() => parts.forEach((part) => part.remove()), 1600);
    removeEventListener('click', this._press);
    removeEventListener('keydown', this._press);
    this.onDone();
  }
}
