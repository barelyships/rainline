// Screens and how to move through them. One screen is open at a time. Arrow keys, a gamepad, the mouse and touch all drive the same
// thing: which element has focus. A short vermilion tick, a piece of the rainline, slides to whatever that is.

import { h, flip } from './dom.js';

const KEYS = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Escape: 'back',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
};
const STOPS = 'button, input[type=range], input[type=radio]:checked, textarea, a[href]';

/** Text buttons next to each other ('across') or below each other ('down'). entries: [label, action], empty ones are left out. */
export function menu(kind, entries) {
  return h(`nav.menu.${kind}`, null, ...entries.filter(Boolean).map(([label, act]) => h('button.item', { type: 'button', onclick: act }, label)));
}

export class Screens {
  /** onLeave(name): the player wants to go back from a screen that has nothing behind it. */
  constructor(tide, bus, onLeave) {
    const { deck } = tide;
    Object.assign(this, { tide, deck, bus, onLeave });
    this.all = new Map();
    this.path = []; // open screens, deepest last
    this.openedAt = 0;
    this.tick = h('i.tick');
    deck.append(this.tick);
    deck.addEventListener('focusin', (e) => this._follow(e.target));
    deck.addEventListener('pointermove', (e) => this._hover(e));
    deck.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('button')) bus.emit('ui', { kind: 'click' });
      },
      true,
    );
    addEventListener('keydown', (e) => this._key(e));
    addEventListener('resize', () => {
      if (this.current) {
        this._float();
        this._follow(document.activeElement);
      }
    });
    bus.on('nav', ({ dir }) => {
      if (this.current) this.go(dir);
    });
  }

  /** level: how high the tide stands. label: read out by screen readers. fitted: the water is exactly as deep as the content. */
  add(name, content, { level = 'menu', label, fitted = false, letters = true, onShow } = {}) {
    const el = h(`section.screen.${name}`, { 'aria-label': label, inert: true }, ...content);
    this.all.set(name, { name, el, level, fitted, letters, onShow, place: 0 });
    this.deck.append(el);
    return el;
  }

  get current() {
    return this.path[this.path.length - 1] ?? null;
  }

  /** Opens a screen as the only one, or closes everything with null. */
  show(name) {
    if (this.path.length === 1 && this.current.name === name) return;
    if (!name && !this.path.length) return;
    this._swap(name ? [this.all.get(name)] : []);
  }
  /** Opens a screen on top of the current one. */
  open(name) {
    this.bus.emit('ui', { kind: 'open' });
    this._swap([...this.path, this.all.get(name)]);
  }
  /** One step back, or out. */
  back() {
    if (this.path.length > 1) {
      this.bus.emit('ui', { kind: 'close' });
      this._swap(this.path.slice(0, -1), true);
      return;
    }
    if (this.current) this.onLeave(this.current.name);
  }

  /** returning: pick up where the player left this screen, instead of at its first entry. */
  _swap(path, returning = false) {
    const from = this.current,
      to = path[path.length - 1] ?? null;
    if (from) {
      from.place = Math.max(0, this._stops().indexOf(document.activeElement));
      this._reveal(from, false);
    }
    this.path = path;
    this.openedAt = performance.now();
    flip(this.tick, 'on', false); // the tick appears in place instead of flying in from another screen
    if (!to) {
      document.activeElement?.blur();
      return;
    }
    to.onShow?.();
    this._reveal(to, true);
    to.el.scrollTop = 0;
    this._float();
    const stops = this._stops();
    this.focus(stops[returning ? to.place : 0] ?? stops[0]);
  }
  /** Brings the water to the height the current screen wants. */
  _float() {
    const { level, fitted, el } = this.current;
    this.tide.to(level, fitted ? el.scrollHeight : 0);
  }
  _reveal(screen, on) {
    flip(screen.el, 'on', on);
    screen.el.inert = !on;
  }

  _stops() {
    return this.current ? [...this.current.el.querySelectorAll(STOPS)].filter((el) => el.offsetParent && !el.disabled) : [];
  }

  focus(el) {
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: 'nearest' });
  }

  // ---- input ----------------------------------------------------------------------------------------------------

  _key(e) {
    const screen = this.current;
    if (!screen || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = KEYS[e.code],
      letter = e.code.startsWith('Key'),
      writing = e.target.tagName === 'TEXTAREA';
    if (!dir || (letter && !screen.letters) || (writing && dir !== 'back')) return;
    if (!screen.letters && dir !== 'back' && !screen.el.contains(document.activeElement)) return; // the arrows fly the camera
    // The Escape that opened the pause menu may still be on its way here: some browsers deliver it after releasing the mouse.
    if (dir === 'back' && (e.repeat || (this.path.length === 1 && performance.now() - this.openedAt < 250))) return;
    e.preventDefault();
    this.go(dir);
  }

  /** dir: up, down, left, right, ok, back */
  go(dir) {
    const at = document.activeElement,
      stops = this._stops(),
      i = stops.indexOf(at);
    if (dir === 'back') return this.back();
    if (dir === 'ok') return i >= 0 ? at.click() : this.focus(stops[0]);
    if (i < 0) return this.focus(stops[0]);
    if ((dir === 'left' || dir === 'right') && this._adjust(at, dir === 'left' ? -1 : 1)) return undefined;
    const step = dir === 'up' || dir === 'left' ? -1 : 1,
      { el } = this.current;
    const more = step < 0 ? i === 0 && el.scrollTop > 0 : i === stops.length - 1 && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    if (more) return el.scrollBy({ top: step * el.clientHeight * 0.4, behavior: 'smooth' }); // text below the last control
    return this.focus(stops[(i + step + stops.length) % stops.length]);
  }

  /** Left and right change the value of a slider or a choice. Returns false when the element has no value. */
  _adjust(el, by) {
    if (el.type === 'range') {
      if (by > 0) el.stepUp();
      else el.stepDown();
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    if (el.type !== 'radio') return false;
    const options = [...el.closest('[role=radiogroup]').querySelectorAll('input')],
      next = options[options.indexOf(el) + by];
    if (next) {
      next.click();
      this.focus(next);
    }
    return true;
  }

  /** Pointing at a menu entry selects it, so there is only ever one highlighted entry. */
  _hover(e) {
    const item = e.pointerType === 'mouse' && e.target.closest('.item');
    if (item && item !== document.activeElement && !e.buttons) item.focus({ preventScroll: true });
  }

  /** Moves the tick to an element: under the entries of a horizontal menu, in the margin next to everything else. */
  _follow(el) {
    const { tick, deck } = this,
      mark = el?.closest?.('.item, .row'),
      visible = tick.classList.contains('on');
    if (!mark || !this.current?.el.contains(el)) {
      flip(tick, 'on', false);
      return;
    }
    const origin = deck.getBoundingClientRect(),
      { x, y, width } = tickPlace(mark, Math.min(origin.width * 0.034, 44));
    flip(tick, 'jump', !visible); // from nowhere it appears in place, otherwise it slides
    tick.style.transform = `translate(${x - origin.left}px, ${y - origin.top}px) scaleX(${width / 100})`;
    void tick.offsetWidth;
    flip(tick, 'jump', false);
    flip(tick, 'on', true);
    if (visible) this.bus.emit('ui', { kind: 'hover' });
  }
}

/** Where the tick goes for a menu entry or a settings row, in screen pixels. margin: how far it stands to the left. */
function tickPlace(mark, margin) {
  const box = mark.getBoundingClientRect();
  if (mark.closest('.menu.across')) return { x: box.left, y: box.bottom, width: box.width };
  const text = (mark.querySelector('.name') ?? mark).getBoundingClientRect(); // a row is tall, its label is not
  return { x: box.left - margin, y: (text.top + text.bottom) / 2, width: margin * 0.62 };
}
