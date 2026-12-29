// What is on screen while playing. Almost nothing, most of the time: every part shows up when it has something to say and fades again.
// update() runs every frame and touches the DOM only when something has changed.

import { LANTERNS } from '../game/story.js';
import { h, fill, flip, say, css } from './dom.js';
import { Marker } from './marker.js';
import { Reticle } from './reticle.js';
import { WEATHER_WORDS } from './format.js';
import { lampRow } from './screens.js';

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

export class Hud {
  constructor(bus) {
    this.reticle = new Reticle(bus);
    this.marker = new Marker();
    this.chapter = new Chapter();
    this.row = h('div.lamps');
    this.lamps = [];
    this.goal = h('p.goal');
    this.corner = h('p.corner');
    this.ask = h('p.prompt');
    this.pace = h('p.pace', null, h('b'), h('span', null, 'm/s'));
    this.paceLeft = 0;
    this.paceShown = -1;
    const top = h('div.top', null, this.row, this.goal);
    this.el = h('div.hud', { 'aria-hidden': 'true' }, this.reticle.el, this.marker.el, top, this.corner, this.ask, this.pace, this.chapter.el);
    this.left = { goal: 0, lamps: 0, corner: 0 }; // seconds until these fade

    bus.on('weather', ({ name }) => this.whisper(WEATHER_WORDS[name] ?? name));
    bus.on('place', ({ title }) => this.whisper(title, true));
    bus.on('run', ({ name, time, best, record, first }) => {
      this.whisper(`${name}: ${time.toFixed(1)} s${first ? '' : record ? ', your best' : `, best ${best.toFixed(1)} s`}`);
      this.left.corner = 8;
    });
    bus.on('objective', ({ text }) => {
      say(this.goal, text ?? '');
      if (text) this.greet();
    });
    bus.on('crown', ({ name, count, total }) =>
      this.chapter.open(name, `${COUNT[count] ?? count} of ${(COUNT[total] ?? String(total)).toLowerCase()} crowns`, css(0xffd2a6)),
    );
    bus.on('lantern', ({ id, count, color }) => {
      this.left.lamps = 9;
      this.chapter.open(LANTERNS[id]?.name ?? 'The Spire', `${COUNT[count] ?? count} of five lanterns`, css(color));
    });
  }

  /** A word at the lower left that fades by itself. */
  whisper(text, place = false) {
    flip(this.corner, 'place', place);
    say(this.corner, text);
    this.left.corner = 5;
  }

  /** An instruction right under the reticle, for the rare case that the player cannot do anything without it. */
  prompt(on, text) {
    if (on) say(this.ask, text);
    flip(this.ask, 'on', on);
  }

  /** Shows where to go and how far along you are, once, so that the player knows it is there. */
  greet() {
    this.left.goal = this.left.lamps = 7;
  }

  update(dt, s) {
    const { left } = this,
      asked = !!s.hint;
    for (const part in left) left[part] = Math.max(0, left[part] - dt);
    this.reticle.update(dt, s);
    this.marker.update(dt, s.objective, (left.goal > 0 || asked) && s.objective?.label !== this.goal.textContent); // once is enough
    this._drawLamps(s.lanterns);
    flip(this.row, 'on', left.lamps > 0 || asked);
    flip(this.goal, 'on', !!s.objective && (left.goal > 0 || asked));
    flip(this.corner, 'on', left.corner > 0);
    this.chapter.update(dt);
    this._drawPace(dt, s);
  }

  /** How fast you are, for the people who hop and surf for exactly that. Everybody else never sees it. */
  _drawPace(dt, s) {
    const mode = s.speedo ?? 'fast',
      p = s.player,
      fast = mode === 'on' || (mode === 'fast' && !!p && (p.hops > 1 || p.surfing !== 0));
    this.paceLeft = fast ? 1.4 : Math.max(0, this.paceLeft - dt);
    flip(this.pace, 'on', this.paceLeft > 0);
    if (this.paceLeft <= 0 || !p) return;
    const v = Math.round(Math.hypot(p.vel.x, p.surfing ? p.vel.y : 0, p.vel.z) * 10);
    if (v !== this.paceShown) {
      this.paceShown = v;
      this.pace.firstChild.textContent = (v / 10).toFixed(1);
    }
  }

  _drawLamps(list) {
    if (!list) return;
    if (list.length !== this.lamps.length) {
      this.lamps = lampRow(list);
      fill(this.row, ...this.lamps);
    }
    for (let i = 0; i < list.length; i++) flip(this.lamps[i], 'lit', !!list[i].lit);
  }
}

/** A district comes back to life: its name rises out of a line of its own light, like a chapter title. */
class Chapter {
  constructor() {
    this.name = h('span');
    this.count = h('span');
    this.el = h('div.chapter', null, h('p.rising', null, this.name), h('i.stroke'), h('p.falling', null, this.count));
    this.left = 0;
  }

  open(name, count, color) {
    say(this.name, name);
    say(this.count, count);
    this.el.style.setProperty('--c', color);
    this.left = 5.2;
  }

  update(dt) {
    this.left = Math.max(0, this.left - dt);
    flip(this.el, 'up', this.left > 0);
  }
}
