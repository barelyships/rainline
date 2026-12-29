// On-screen controls for phones and tablets. The left half is a stick that appears under the thumb, the right half turns the view, and
// three drops at the lower right jump, slide and throw the tether. Every finger is followed separately, and any finger that started on
// the right can also turn the view, so you can aim while holding the tether.

import { h, flip } from './dom.js';
import { icon } from './icons.js';

const RADIUS = 58; // full tilt, in pixels
const SLOP = 5; // a tap on a button may wobble this much without turning the view
const BUTTONS = [
  ['jump', 'Jump'],
  ['slide', 'Slide'],
  ['tether', 'Tether'],
  ['hint', 'Show the way'],
];

export class TouchControls {
  constructor(bus, actions) {
    this.bus = bus;
    this.fingers = new Map(); // pointerId -> {role, x, y, travel}
    this.buttons = Object.fromEntries(
      BUTTONS.map(([act, label]) => [
        act,
        h(`button.drop.${act}`, { type: 'button', tabIndex: -1, 'aria-label': label, 'data-act': act }, icon('drop'), icon(act)),
      ]),
    );
    this.knob = h('i.knob');
    this.stick = h('div.stick', null, this.knob);
    this.stop = h('button.stop', { type: 'button', tabIndex: -1, 'aria-label': 'Pause', onclick: () => actions.pause() }, icon('pause'));
    this.turn = h('p.turn', null, icon('phone'), 'Turn your phone for a wider view');
    this.pad = h('div.pad', null, this.stick, ...Object.values(this.buttons));
    this.el = h('div.touch', null, this.pad, this.stop, this.turn);
    this.on = false;

    const { pad } = this;
    pad.addEventListener('pointerdown', (e) => this._down(e));
    pad.addEventListener('pointermove', (e) => this._move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, (e) => this._up(e));
    // Without this, iOS zooms on a double tap and long presses select things.
    for (const type of ['touchstart', 'touchmove']) pad.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    for (const type of ['gesturestart', 'contextmenu']) pad.addEventListener(type, (e) => e.preventDefault());
  }

  /** buttons: false in photo mode, where only moving and looking make sense. */
  show(on, buttons = true) {
    flip(this.el, 'camera', !buttons);
    if (on === this.on) return;
    if (!on) this.release();
    this.on = on;
    flip(this.el, 'on', on);
  }

  /** The tether drop doubles as the gauge for its charges. */
  charge(n, max) {
    const level = max ? n / max : 1;
    if (level === this.level) return;
    this.level = level;
    this.buttons.tether.style.setProperty('--level', level);
  }

  release() {
    this.fingers.clear();
    flip(this.stick, 'held', false);
    for (const b of Object.values(this.buttons)) flip(b, 'down', false);
    this.bus.emit('touch', { stick: { x: 0, y: 0 }, jump: false, slide: false, tether: false, hint: false });
  }

  _down(e) {
    if (!this.on || e.button > 0) return;
    e.preventDefault();
    this.pad.setPointerCapture(e.pointerId);
    const act = e.target.closest('[data-act]')?.dataset.act;
    const steering = [...this.fingers.values()].some((f) => f.role === 'stick');
    const role = act ?? (e.clientX < innerWidth * 0.45 && !steering ? 'stick' : 'look');
    const finger = { role, x: e.clientX, y: e.clientY, travel: 0 };
    this.fingers.set(e.pointerId, finger);
    if (act) {
      flip(this.buttons[act], 'down', true);
      navigator.vibrate?.(8);
      this.bus.emit('touch', { [act]: true });
    }
    if (role === 'stick') {
      this.ox = e.clientX;
      this.oy = e.clientY;
      flip(this.stick, 'held', true);
      this._tilt(finger);
    }
  }

  _move(e) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x,
      dy = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    if (f.role === 'stick') {
      this._tilt(f);
      return;
    }
    f.travel += Math.hypot(dx, dy);
    if (f.role === 'look' || f.travel > SLOP) this.bus.emit('touch', { look: { x: dx, y: dy } });
  }

  _up(e) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.role === 'stick') {
      flip(this.stick, 'held', false);
      this.bus.emit('touch', { stick: { x: 0, y: 0 } });
    } else if (f.role !== 'look') {
      flip(this.buttons[f.role], 'down', false);
      this.bus.emit('touch', { [f.role]: false });
    }
  }

  /** The stick follows a thumb that wanders off, so turning around never needs a long way back. */
  _tilt(f) {
    let dx = f.x - this.ox,
      dy = f.y - this.oy;
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) {
      this.ox += dx * (1 - RADIUS / d);
      this.oy += dy * (1 - RADIUS / d);
      dx *= RADIUS / d;
      dy *= RADIUS / d;
    }
    this.stick.style.transform = `translate(${this.ox}px, ${this.oy}px)`;
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const m = Math.min(d, RADIUS) / RADIUS;
    const k = m < 0.14 ? 0 : Math.min(1, (m - 0.14) / 0.72) / m; // full speed a little before the rim
    this.bus.emit('touch', { stick: { x: (dx / RADIUS) * k, y: (-dy / RADIUS) * k } });
  }
}
