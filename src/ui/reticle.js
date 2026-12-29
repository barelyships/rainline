// The point in the middle of the screen. A dot that opens into a ring when the tether can reach what you look at, two arcs that close
// around a tether node like a hand, and up to three raindrops below it: the throws you have left before you need to touch something.

import { clamp } from '../core/m.js';
import { h, fill, flip } from './dom.js';
import { icon } from './icons.js';

const PULL = 2.4; // seconds the tether pulls, see the movement metrics

const SHAKE = [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` }));
const SPLASH = [
  { opacity: 0, transform: 'translateY(3px)' },
  { opacity: 1, offset: 0.35 },
  { opacity: 0, transform: 'translateY(-3px)' },
];

export class Reticle {
  constructor(bus) {
    this.mark = h('div.reticle', null, icon('ring'), icon('snap'), h('i.dot'));
    this.time = this.mark.querySelector('.time');
    this.row = h('div.charges');
    this.el = h('div.aim', null, this.mark, this.row);
    this.drops = [];
    this.filled = 0;
    this.left = 100; // percent of the pull that remains, as drawn
    this.linger = 0; // seconds the drops stay after they changed
    bus.on('tether-empty', () => this._refuse());
    bus.on('upgrade', () => {
      this.linger = 6;
    });
  }

  update(dt, s) {
    this.linger = Math.max(0, this.linger - dt);
    this._drawMark(s.player?.tether, s.aim, s.charges, s.player?.climbing);
    this._drawDrops(s.charges, s.maxCharges, s.hint);
  }

  _drawMark(tether, aim, charges, wall) {
    const grip = !tether?.on && wall?.holding && wall.grip < 0.97,
      held = !!tether?.on || grip, // the same ring shows how long you can hold on to a wall
      reach = !held && !!aim?.ok && charges > 0;
    flip(this.mark, 'held', held);
    flip(this.mark, 'reach', reach);
    flip(this.mark, 'node', reach && !!aim.node);
    const left = grip ? Math.round(100 * wall.grip) : held ? Math.round(100 * clamp(1 - tether.t / PULL)) : 100;
    if (left !== this.left) {
      this.left = left;
      this.time.style.strokeDashoffset = 100 - left;
    }
  }

  _drawDrops(n, max, asked) {
    if (this.drops.length !== max) {
      this.drops = Array.from({ length: max }, () => icon('charge'));
      fill(this.row, ...this.drops);
      this.filled = 0;
    }
    if (n !== this.filled) {
      for (let i = 0; i < max; i++) {
        flip(this.drops[i], 'full', i < n);
        if (i >= this.filled && i < n) this.drops[i].querySelector('.splash').animate(SPLASH, { duration: 420, delay: 90 });
      }
      this.filled = n;
      this.linger = Math.max(this.linger, 1.5);
    }
    flip(this.row, 'on', this.linger > 0 || n < max || !!asked);
  }

  /** Nothing left to throw: the reticle shakes its head. */
  _refuse() {
    this.linger = Math.max(this.linger, 1.6);
    this.el.animate(SHAKE, { duration: 380, easing: 'ease-out' });
    this.row.animate([{ color: '#f0432a' }, { color: '#f0432a', offset: 0.7 }, {}], { duration: 600 });
  }
}
