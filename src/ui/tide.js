// The rainline: a hairline across the whole screen with dark water below it. Every menu floats in that water. It rises to pause the
// game, drains away to resume it, and the wordmark stands in it on the title screen.

import { h, flip } from './dom.js';
import { Wordmark } from './wordmark.js';

/**
 * line: height of the rainline on the screen, 0 = top edge, 1 = bottom edge; tall: the same on an upright phone, low: on one lying down.
 * dark: opacity of the water. rise: where the letters are, see Wordmark.
 */
const LEVELS = {
  opening: { line: 0.62, tall: 0.5, low: 0.6, dark: 0, rise: 1 },
  title: { line: 0.62, tall: 0.5, low: 0.6, dark: 0.36, rise: 1 },
  menu: { line: 0.13, tall: 0.1, low: 0.11, dark: 0.62, rise: 0 },
  photo: { line: 0.78, tall: 0.6, low: 0.6, dark: 0.6, rise: 0 },
  ending: { line: 0.5, tall: 0.34, low: 0.36, dark: 0.5, rise: 2 },
  gone: { line: 1.03, tall: 1.03, low: 1.03, dark: 0.3, rise: 0 },
};

export class Tide {
  constructor() {
    this.mark = new Wordmark();
    this.water = h('div.water');
    this.deck = h('div.deck'); // screens live here and move with the surface
    this.el = h('div.tide.still', null, this.water, this.mark.canvas, this.deck);
    this.name = 'opening';
    this.depth = 0;
    this.stillness = matchMedia('(prefers-reduced-motion: reduce)');
    this.idle = 0;
    addEventListener('resize', () => this.layout());
  }

  /** Measures the screen. Call once the element is in the page; after that it follows window resizes. */
  layout() {
    const width = innerWidth,
      height = innerHeight,
      tall = height > width,
      low = height <= 480 && !tall;
    const pad = parseFloat(getComputedStyle(this.deck).paddingLeft);
    Object.assign(this, { width, height, shape: tall ? 'tall' : low ? 'low' : 'line' });
    this.mark.layout(width, pad, Math.min(tall ? width - pad * 2 : width * 0.56, height * 1.35));
    this.el.style.setProperty('--cap', this.mark.cap + 'px');
    this.el.classList.add('still'); // a resize must not animate
    this._place();
    void this.el.offsetHeight; // commit the position before transitions are allowed again
    this.el.classList.remove('still');
  }

  /** Lets the water rise or fall to one of LEVELS. depth: exactly this many pixels of water instead. */
  to(name, depth = 0) {
    if (name !== this.name) this.mark.touch(this.width * 0.3);
    this.name = name;
    this.depth = depth;
    this.mark.riseTo(LEVELS[name].rise);
    this._place();
  }

  _place() {
    const level = LEVELS[this.name];
    const y = Math.round(this.depth ? this.height - this.depth : this.height * level[this.shape]);
    this.el.style.transform = `translate3d(0, ${y}px, 0)`;
    this.el.style.setProperty('--room', this.height - y + 'px');
    this.water.style.opacity = level.dark;
  }

  /** Nothing is drawn while the water is out of sight. */
  update(dt) {
    this.idle = this.name === 'gone' ? this.idle + dt : 0;
    const asleep = this.idle > 1.6;
    flip(this.el, 'asleep', asleep);
    if (asleep) return;
    this.mark.calm = this.stillness.matches;
    this.mark.draw(dt);
  }
}
