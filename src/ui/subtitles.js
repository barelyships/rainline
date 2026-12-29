// The line of text at the bottom of the screen. What people say comes first and is never cut short; hints use the quiet in between.

import { h, fill, flip } from './dom.js';

const SWAP = 0.26; // seconds for one text to leave before the next arrives
const toRead = (text) => 0.7 + text.length / 19; // nobody should have to read faster than this
const toEnjoy = (text) => Math.max(2.4, 1.3 + text.length / 14);

export class Subtitles {
  constructor(bus) {
    this.who = h('span.who');
    this.text = h('span');
    this.el = h('p.subtitle', { 'aria-live': 'polite' }, this.who, this.text);
    this.queue = [];
    this.now = null; // the spoken line on screen: {text, who, t, dur}
    this.wait = 0; // time until the next text may appear
    this.hint = null; // identity of the hint on screen
    this.lastWho = null;
    bus.on('say', (line) => this.say(line));
  }

  /** Somebody is speaking or about to. */
  get talking() {
    return this.now !== null || this.queue.length > 0;
  }

  say({ text, dur, who }) {
    if (text) this.queue.push({ text, who, t: 0, dur: Math.max(toRead(text), dur ?? toEnjoy(text)) });
  }

  /** hint: id of the hint to show when nobody is talking, or null. nodes(id): builds its content. */
  update(dt, hint, nodes) {
    this.wait -= dt;
    const line = this.now;
    if (line) {
      line.t += dt;
      const overdue = this.queue.length > 0 && line.t > toRead(line.text) + 0.4; // others are waiting to speak
      if (line.t > line.dur || overdue) {
        this.now = null;
        this._leave();
      }
      return;
    }
    if (this.queue.length) {
      if (this.hint) {
        this.hint = null;
        this._leave();
      }
      if (this.wait <= 0) this._speak(this.queue.shift());
      return;
    }
    if (hint === this.hint) return;
    if (this.hint) {
      this.hint = null;
      this._leave();
    }
    if (hint && this.wait <= 0) {
      this.hint = hint;
      this._enter('', nodes(hint));
      flip(this.el, 'hint', true);
    }
  }

  /** Drops everything that was said or is waiting, for example when a new game starts. */
  clear() {
    this.queue.length = 0;
    this.now = this.hint = this.lastWho = null;
    this._leave();
  }

  _speak(line) {
    this.now = line;
    const introduce = line.who && line.who !== this.lastWho; // a name is only useful the first time
    this.lastWho = line.who ?? this.lastWho;
    this._enter(introduce ? line.who[0].toUpperCase() + line.who.slice(1) : '', [line.text]);
    flip(this.el, 'hint', false);
  }
  _enter(who, content) {
    this.who.textContent = who;
    fill(this.text, ...content);
    flip(this.el, 'on', true);
  }
  _leave() {
    flip(this.el, 'on', false);
    this.wait = SWAP;
  }
}
