// Where to go next: a diamond on the goal with its distance. When the goal is out of view the diamond waits at the edge of the screen
// with an arrow, and when you stand in front of the goal it fades, because then the goal is the better marker.

import { damp, smoothstep } from '../core/m.js';
import { h, flip, say, css } from './dom.js';
import { icon } from './icons.js';

export class Marker {
  constructor() {
    this.arrow = icon('arrow');
    this.label = h('span.label');
    this.dist = h('span');
    this.el = h('div.marker', null, this.arrow, h('i.gem'), h('div.about', null, this.label, this.dist));
    this.x = 0;
    this.y = 0; // pixels from the centre of the screen
    this.away = false;
    this.drawn = { x: 0, y: 0, angle: 0, dist: -1, fade: 1, color: null }; // what the DOM shows, to write only what changed
    this.measure();
    addEventListener('resize', () => this.measure());
  }

  /** How far from the centre the diamond may go. Text needs more room above and below than beside. */
  measure() {
    const small = Math.min(innerWidth, innerHeight) < 560;
    this.w = innerWidth;
    this.h = innerHeight;
    this.maxX = this.w / 2 - (small ? 46 : 64);
    this.maxUp = this.h / 2 - (small ? 74 : 112); // leaves room for the line that says what to do
    this.maxDown = this.h / 2 - (small ? 40 : 72);
  }

  /** goal: {label, dist, x, y, behind, color} or null, see _place() for x and y. named: also show what the goal is called. */
  update(dt, goal, named) {
    flip(this.el, 'on', !!goal);
    if (!goal) return;
    this._place(dt, goal);
    flip(this.el, 'away', this.away);
    flip(this.el, 'low', this.away && this.y > this.maxDown - 40);
    flip(this.el, 'east', this.away && this.x > this.maxX - 70);
    flip(this.el, 'west', this.away && this.x < 70 - this.maxX);
    flip(this.el, 'named', named);
    if (goal.label) say(this.label, goal.label);
    this._draw(goal);
  }

  /** x and y: where the goal is on the screen, 0..1. behind: it is at our back, and x and y only say to which side we should turn. */
  _place(dt, { x, y, behind }) {
    let px = (x - 0.5) * this.w,
      py = (y - 0.5) * this.h;
    if (behind) py += this.h * 0.4 * (1 - Math.min(1, Math.hypot(px / this.w, py / this.h) * 3)); // straight behind means the bottom edge
    const fit = Math.min(this.maxX / Math.max(1, Math.abs(px)), (py < 0 ? this.maxUp : this.maxDown) / Math.max(1, Math.abs(py)));
    const away = behind || fit < 1;
    if (away) {
      px *= fit;
      py *= fit;
    }
    const glide = away && this.away; // along the edge it glides, in view it has to stick to the world
    this.x = glide ? damp(this.x, px, 14, dt) : px;
    this.y = glide ? damp(this.y, py, 14, dt) : py;
    this.away = away;
  }

  _draw({ dist, color }) {
    const { drawn, el, x, y } = this;
    if (Math.abs(x - drawn.x) + Math.abs(y - drawn.y) > 0.3) {
      drawn.x = x;
      drawn.y = y;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    const angle = this.away ? Math.round(Math.atan2(y, x) * 57.3) : drawn.angle;
    if (angle !== drawn.angle) {
      drawn.angle = angle;
      this.arrow.style.transform = `rotate(${angle}deg)`;
    }
    const metres = Math.round(dist);
    if (metres !== drawn.dist) {
      drawn.dist = metres;
      this.dist.textContent = `${metres} m`;
    }
    if (color !== drawn.color) {
      drawn.color = color;
      el.style.setProperty('--c', css(color));
    }
    const inFront = 1 - smoothstep(0.06, 0.24, Math.hypot(x, y) / this.h),
      near = 1 - smoothstep(12, 46, dist);
    const fade = Math.round(20 * (1 - inFront * near)) / 20;
    if (fade !== drawn.fade) {
      drawn.fade = fade;
      el.style.setProperty('--fade', fade);
    }
  }
}
