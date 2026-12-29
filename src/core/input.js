// Turns keyboard, mouse, gamepad and touch into one stream of intent.
//
//   begin()    play starts: ask the browser for the mouse. Call it from a click.
//   frame(dt)  once per rendered frame, in every mode: how far to turn. Also polls the gamepad, which drives the menus too.
//   tick(out)  once per fixed simulation step: movement, held buttons and one-shot presses.
//   end()      a menu opens: let go of everything.
//
// Keys are read by position (event.code), so WASD is in the same place on every keyboard layout.
// Ctrl slides, as in most games, although Ctrl+W closes a browser tab and no page can prevent that. Two things catch it: in fullscreen the browser hands us
// the whole keyboard (see lockKeys), and in a window it asks before it closes the tab.

import { clamp } from './m.js';

const KEYS = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'jump',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  ControlLeft: 'slide',
  ControlRight: 'slide',
  KeyC: 'slide',
  KeyE: 'tether',
  KeyF: 'tether',
  KeyQ: 'hint',
  Tab: 'hint',
  KeyR: 'respawn',
  KeyP: 'photo',
  KeyM: 'mute',
  Escape: 'pause',
};
/** These are sent as 'key' events instead of being held. */
const ONE_SHOT = new Set(['respawn', 'photo', 'mute', 'pause']);

/** Standard gamepad mapping. bit: position of the button in the pressed-buttons mask. */
const PAD = ['jump', 'slide', 'slide', 'hint', 'slide', 'tether', 'tether', 'tether', 'respawn', 'pause', 'sprint'].map((action, i) => ({
  action,
  bit: 1 << i,
  source: `pad:${i}`,
}));
const PAD_NAV = [
  [0, 'ok'],
  [1, 'back'],
  [9, 'back'],
];
const PAD_CROSS = [
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
];

const MOUSE_RATE = 0.0019; // radians per count at sensitivity 1
const DRAG_RATE = 0.0042; // dragging covers less ground than a free mouse
const TOUCH_RATE = 0.0052;
const PAD_YAW = 3.5,
  PAD_PITCH = 2.2; // radians per second at full tilt
const LOCK_COOLDOWN = 1500; // Chrome refuses to lock the pointer again for a while after Escape

/** What a gamepad lets you feel: event -> [strength 0..1, milliseconds]. */
const RUMBLE = {
  land: ({ hard, impact }) => (hard ? [0.9, 190] : [Math.min(0.35, impact / 30), 60]),
  'tether-on': () => [0.3, 70],
  'tether-empty': () => [0.15, 60],
  splash: () => [0.8, 280],
  lantern: () => [0.5, 600],
};

export class Input {
  constructor(canvas, settings, bus) {
    Object.assign(this, { canvas, settings, bus });
    /** What the player is holding: device 'mouse' | 'touch' | 'pad', drag: no pointer lock, pad: 'xbox' | 'playstation'. */
    this.how = { device: guessDevice(), drag: false, pad: 'xbox' };
    this.active = false; // between begin() and end()
    this.free = false; // begin({ lock: false }): photo mode, where the cursor stays usable
    this.locked = false;
    this.blocked = false; // the browser will not give us the pointer here, a sandboxed frame for example
    this._down = new Map(); // physical source -> action, so that two keys for one action do not fight
    this._count = { forward: 0, back: 0, left: 0, right: 0, jump: 0, sprint: 0, slide: 0, tether: 0, hint: 0 };
    this._hits = { jump: 0, slide: 0, tether: 0 };
    this._keyX = 0;
    this._keyZ = 0;
    this._touchX = 0;
    this._touchZ = 0;
    this._padX = 0;
    this._padZ = 0;
    this._sliding = false; // for "toggle" instead of "hold"
    this._rolling = 0; // steps for which the last turn of the mouse wheel still counts as a held jump key
    this._turnX = 0;
    this._turnY = 0;
    this._look = { lookX: 0, lookY: 0 };
    this._dragging = false;
    this._usual = 0;
    this._movedAt = 0;
    this._skipped = false;
    this._unlockedAt = -Infinity;
    this._pausedAt = -Infinity;
    this._asking = null; // the lock request that is still waiting for an answer
    this._leaving = false; // we gave the pointer back ourselves and the browser has not confirmed it yet
    this._pads = 0;
    this._fullTilt = 0;
    this._padDown = 0;
    this._navDir = '';
    this._navWait = 0;
    this._listen();
  }

  get device() {
    return this.how.device;
  }
  /** Held: show the way. */
  get hint() {
    return this._count.hint > 0;
  }

  // ---- lifecycle ------------------------------------------------------------------------------------------------

  /**
   * Starts listening for play. Resolves with 'locked' when the mouse is captured and 'drag' when the player has to drag to look.
   * Play can start at once, there is no need to wait for the promise. lock: false keeps the cursor (photo mode).
   */
  async begin({ lock = true } = {}) {
    this.release();
    this.active = true;
    this.free = !lock;
    if (this.locked && !this._leaving) return 'locked';
    this._describe();
    if (!lock) return 'drag'; // the panel keeps the keyboard focus
    this.canvas.focus({ preventScroll: true });
    return this.device === 'touch' || this.settings.touch === 'on' ? 'drag' : this._lock(); // on-screen controls need a visible cursor
  }

  end() {
    this.active = false;
    this.free = false;
    this.release();
    this.canvas.style.cursor = '';
    if (document.pointerLockElement === this.canvas) {
      this._leaving = true;
      document.exitPointerLock();
    }
  }

  /** Lets go of everything, as if all fingers had been lifted. Presses that were not picked up yet are forgotten. */
  release() {
    this._down.clear();
    for (const a in this._count) this._count[a] = 0;
    for (const a in this._hits) this._hits[a] = 0;
    this._keyX = this._keyZ = this._touchX = this._touchZ = this._padX = this._padZ = this._turnX = this._turnY = 0;
    this._sliding = this._dragging = false;
    this._rolling = 0;
  }

  // ---- what the game reads --------------------------------------------------------------------------------------

  /** Radians to add to the player's yaw and pitch this frame: yaw += lookX, pitch += lookY. The object is reused. */
  frame(dt) {
    if (this._pads) this._pollPad(dt);
    this._look.lookX = this._turnX;
    this._look.lookY = this._turnY;
    this._turnX = this._turnY = 0;
    return this._look;
  }

  /** Fills in the input for one simulation step. A press shows up in exactly one step, however short it was. */
  tick(out) {
    const c = this._count,
      h = this._hits;
    let x = this._keyX + this._touchX + this._padX,
      z = this._keyZ + this._touchZ + this._padZ;
    const tilt = Math.hypot(x, z);
    if (tilt > 1) {
      x /= tilt;
      z /= tilt;
    }
    out.mx = x;
    out.mz = z;
    out.jumpHit = h.jump > 0;
    if (out.jumpHit) h.jump--;
    out.slideHit = h.slide > 0;
    if (out.slideHit) h.slide--;
    out.tetherHit = h.tether > 0;
    if (out.tetherHit) h.tether--;
    if (this._rolling > 0) this._rolling--;
    out.jump = c.jump > 0 || out.jumpHit || this._rolling > 0;
    out.sprint = c.sprint > 0 || (this.device === 'touch' && this._touchZ > 0.9); // a thumb has no Shift key: pushing the stick all the way is enough
    out.slide = (this.settings.holdSlide === false ? this._sliding : c.slide > 0) || out.slideHit;
    out.tether = c.tether > 0 || out.tetherHit;
    return out;
  }

  /** The name to print for an action: 'Space', 'A', 'the left mouse button'. */
  keyName(action) {
    return keyName(action, this.how);
  }

  // ---- presses --------------------------------------------------------------------------------------------------

  /** source: anything that identifies the physical key or button. */
  _press(source, action) {
    if (this._down.has(source)) return;
    this._down.set(source, action);
    this._count[action]++;
    if (this._count[action] === 1 && action in this._hits) {
      this._hits[action] = Math.min(this._hits[action] + 1, 3);
      if (action === 'slide') this._sliding = !this._sliding;
      if (action === 'jump') this._sliding = false;
    }
    if (this._count[action] === 1 && action === 'sprint') {
      this._sliding = false;
    }
    this._steer(action);
  }

  _release(source) {
    const action = this._down.get(source);
    if (!action) return;
    this._down.delete(source);
    this._count[action]--;
    this._steer(null);
  }

  /** Opposite keys: the one pressed last wins, and letting go of it hands control back to the other. */
  _steer(pressed) {
    const { left, right, forward, back } = this._count;
    if (!left || !right) this._keyX = (right ? 1 : 0) - (left ? 1 : 0);
    else if (pressed === 'left' || pressed === 'right') this._keyX = pressed === 'left' ? -1 : 1;
    if (!forward || !back) this._keyZ = (forward ? 1 : 0) - (back ? 1 : 0);
    else if (pressed === 'forward' || pressed === 'back') this._keyZ = pressed === 'back' ? -1 : 1;
  }

  _emitKey(action) {
    if (action === 'pause') {
      // Escape can reach us twice, as a key press and as the loss of the pointer lock. A toggle would cancel itself out.
      const now = performance.now();
      if (now - this._pausedAt < 300) return;
      this._pausedAt = now;
    }
    this.bus.emit('key', { action });
  }

  _use(device) {
    if (this.how.device === device || (device === 'mouse' && this.settings.touch === 'on')) return;
    this.how.device = device;
    this._describe();
  }
  /** Tells the interface which words to use on screen. */
  _describe() {
    this.how.drag = this.how.device === 'mouse' && this.active && !this.locked;
    if (this.active) this.canvas.style.cursor = this.locked ? 'none' : 'grab';
    this.bus.emit('device', { ...this.how, blocked: this.blocked });
  }

  // ---- listeners ------------------------------------------------------------------------------------------------

  _listen() {
    const on = (target, type, fn, options) => target.addEventListener(type, fn, options);
    on(window, 'keydown', (e) => this._keyDown(e));
    on(window, 'keyup', (e) => {
      this._release(e.code);
      if (e.key === 'Meta') this.release();
    }); // macOS swallows key-ups while Cmd is held
    on(window, 'blur', () => this._lostFocus());
    on(document, 'visibilitychange', () => {
      if (document.hidden) this._lostFocus();
    });
    on(document, 'pointerlockchange', () => this._lockChanged());
    on(this.canvas, 'mousedown', (e) => this._mouseDown(e));
    on(window, 'mouseup', (e) => {
      this._release(`mouse:${e.button}`);
      if (e.button === 0) this._dragging = false;
    });
    on(window, 'mousemove', (e) => this._mouseMove(e));
    on(this.canvas, 'contextmenu', (e) => e.preventDefault());
    on(
      this.canvas,
      'wheel',
      (e) => {
        // the way Counter-Strike players hop: every notch is a jump
        if (!this.active) return;
        e.preventDefault();
        if (this.locked && !this.free && e.deltaY) {
          this._hits.jump = 1;
          this._rolling = 40;
        }
      },
      { passive: false },
    );
    on(window, 'beforeunload', (e) => {
      if (this.active && this._count.slide > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    }); // Ctrl+W: ask first
    on(document, 'fullscreenchange', lockKeys);
    // pointerType is the only honest way to tell a mouse from a finger: touches are followed by imitation mouse events
    const seen = (e) => {
      if (e.pointerType) this._use(e.pointerType === 'mouse' ? 'mouse' : 'touch');
    };
    on(window, 'pointerdown', seen, true);
    on(
      window,
      'pointermove',
      (e) => {
        if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) seen(e);
      },
      true,
    );
    on(window, 'gamepadconnected', () => {
      this._pads++;
    });
    on(window, 'gamepaddisconnected', () => {
      this._pads = Math.max(0, this._pads - 1);
      this._forgetPad();
    });
    this.bus.on('touch', (state) => this.touch(state));
    for (const [event, feel] of Object.entries(RUMBLE))
      this.bus.on(event, (e) => {
        if (this.active && this.device === 'pad') rumble(...feel(e));
      });
  }

  _lostFocus() {
    this.release();
    if (this.active && !this.free) this._emitKey('pause');
  }

  // ---- keyboard -------------------------------------------------------------------------------------------------

  _keyDown(e) {
    // defaultPrevented: a menu already used this key, for example Escape to resume. It must not pause again a moment later.
    if (e.defaultPrevented || e.metaKey || e.altKey || e.isComposing) return;
    learnLabel(e);
    const action = KEYS[e.code] ?? (e.key?.toLowerCase() === 'm' ? 'mute' : undefined); // on a French keyboard the M sits elsewhere
    if (e.ctrlKey && !this.active) return; // in the menus the browser keeps its shortcuts; while playing, Ctrl is a key like any other
    if (!action || e.target.closest?.('textarea, input[type=text]')) return;
    if (action === 'mute') {
      if (!e.repeat) this._emitKey(action);
      return;
    }
    if (!this.active) return;
    if (this.free && (ONE_SHOT.has(action) || panelWants(e))) return;
    e.preventDefault();
    this._use('mouse');
    if (ONE_SHOT.has(action)) {
      if (!e.repeat) this._emitKey(action);
      return;
    }
    // Repeats matter for walking only: a direction that is still held after a pause carries on.
    if (!e.repeat || !(action in this._hits)) this._press(e.code, action);
  }

  // ---- mouse ----------------------------------------------------------------------------------------------------

  _mouseDown(e) {
    if (!this.active) return;
    e.preventDefault();
    this.canvas.focus({ preventScroll: true }); // preventDefault above also cancels the focus change
    if (this.locked) {
      if (e.button === 0 || e.button === 2) this._press(`mouse:${e.button}`, 'tether');
      return;
    }
    // Without pointer lock the left button drags the view, and the right one still throws the tether.
    if (e.button === 0) this._dragging = true;
    else if (e.button === 2) this._press('mouse:2', 'tether');
    if (!this.free && !this.blocked) this._lock();
  }

  _mouseMove(e) {
    if (!this.active || !(this.locked || this._dragging) || this._isGlitch(e)) return;
    this._turn(e.movementX, e.movementY, this.locked ? MOUSE_RATE : DRAG_RATE);
  }

  _turn(dx, dy, rate) {
    const k = rate * this.settings.sens;
    this._turnX -= dx * k;
    this._turnY -= dy * k * (this.settings.invertY ? -1 : 1);
  }

  /**
   * Some browsers report one absurd movement right after locking the pointer, or when the system warps the cursor back to the middle.
   * A real flick builds up over several events. A glitch is a single event far outside the recent range, so only the first one is dropped.
   */
  _isGlitch(e) {
    const size = Math.max(Math.abs(e.movementX), Math.abs(e.movementY)),
      now = performance.now();
    const usual = this._usual * Math.exp((this._movedAt - now) / 120);
    const odd = !this._skipped && size > 180 && size > usual * 8 + 40;
    this._skipped = odd;
    if (!odd) this._usual = Math.max(usual, size);
    this._movedAt = now;
    return odd;
  }

  _lock() {
    this._asking ??= this._askForPointer().finally(() => {
      this._asking = null;
    });
    return this._asking;
  }

  /** Asks for the pointer, first without mouse acceleration, then in whatever way the browser supports. */
  async _askForPointer() {
    const { canvas } = this,
      clicked = navigator.userActivation?.isActive ?? true;
    while (canvas.requestPointerLock && this.active && !this.free) {
      if ((await requestLock(canvas, { unadjustedMovement: true })) || (await requestLock(canvas))) return 'locked';
      // Right after Escape every request is refused. Keep asking until the browser has calmed down.
      if (performance.now() - this._unlockedAt > LOCK_COOLDOWN) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (this.active && !this.free) {
      this.blocked = clicked && (navigator.userActivation?.isActive ?? true); // refused in spite of a click is final; otherwise (Escape does not count as one) the next click will do
      this._describe();
    }
    return 'drag';
  }

  _lockChanged() {
    const locked = document.pointerLockElement === this.canvas,
      expected = this._leaving;
    this._leaving = false;
    if (locked && !this.active) {
      this.end();
      return;
    } // a menu opened while the browser was still deciding
    if (locked === this.locked) return;
    this.locked = locked;
    this._dragging = false;
    if (locked) {
      this.blocked = false;
      this._usual = 0;
      this._skipped = false;
      this._use('mouse');
    } else {
      this._unlockedAt = performance.now();
      if (!expected) this._lostFocus();
      else if (this.active && !this.free) this._lock(); // play resumed before the pointer was fully released
    }
    this._describe();
  }

  // ---- touch ----------------------------------------------------------------------------------------------------

  /**
   * State of the on-screen controls. Leave out what did not change.
   * stick {x, y}: -1..1, y up. look {x, y}: movement in CSS pixels since the last call. jump, slide, tether, hint: held or not.
   */
  touch({ stick, look, jump, slide, tether, hint }) {
    if (!this.active) return;
    this._use('touch');
    if (stick) {
      this._touchX = clamp(stick.x, -1, 1);
      this._touchZ = clamp(stick.y, -1, 1);
    }
    if (look) this._turn(look.x, look.y, TOUCH_RATE);
    this._touchButton('jump', jump);
    this._touchButton('slide', slide);
    this._touchButton('tether', tether);
    this._touchButton('hint', hint);
  }
  _touchButton(action, on) {
    if (on === undefined) return;
    if (on) this._press(`touch:${action}`, action);
    else this._release(`touch:${action}`);
  }

  // ---- gamepad --------------------------------------------------------------------------------------------------

  _pollPad(dt) {
    const pad = firstPad();
    if (!pad) return;
    const [lx, ly] = shape(pad.axes[0], pad.axes[1], 0.16, 1.25);
    const [rx, ry] = shape(pad.axes[2], pad.axes[3], 0.12, 2.1);
    let down = 0;
    pad.buttons.forEach((b, i) => {
      if (b.value > (this._padDown & (1 << i) ? 0.2 : 0.35) || b.pressed) down |= 1 << i;
    });
    const fresh = down & ~this._padDown;
    if (this.device !== 'pad' && (fresh || lx || ly || rx || ry)) {
      this.how.pad = /054c|playstation|dualshock|dualsense/i.test(pad.id) ? 'playstation' : 'xbox';
      this._use('pad');
    }
    const playing = this.active;
    if (!playing || this.free) this._navigate(down, fresh, playing ? 0 : lx, playing ? 0 : ly, dt);
    if (playing && this.active) {
      // not in the frame in which a menu was confirmed, or "Resume" would also jump
      this._padX = lx;
      this._padZ = -ly;
      // Holding the stick against the rim speeds up the turn, so small corrections stay small and a half turn is still quick.
      this._fullTilt = Math.hypot(rx, ry) > 0.92 ? Math.min(1, this._fullTilt + dt * 2.5) : 0;
      const k = dt * this.settings.sens * (1 + 0.4 * this._fullTilt);
      this._turnX -= rx * PAD_YAW * k;
      this._turnY -= ry * PAD_PITCH * k * (this.settings.invertY ? -1 : 1);
      if (!this.free) this._padButtons(down, fresh);
    }
    this._padDown = down;
  }

  _padButtons(down, fresh) {
    for (const { action, bit, source } of PAD) {
      if (ONE_SHOT.has(action)) {
        if (fresh & bit) this._emitKey(action);
      } else if (fresh & bit) this._press(source, action);
      else if (!(down & bit)) this._release(source);
    }
  }

  /** Menus: D-pad or left stick to move, with a pause before it repeats. */
  _navigate(down, fresh, x, y, dt) {
    for (const [i, dir] of PAD_NAV) if (fresh & (1 << i)) this.bus.emit('nav', { dir });
    let dir = '';
    for (const [i, d] of PAD_CROSS) if (down & (1 << i)) dir = d;
    if (!dir && Math.hypot(x, y) > 0.5) dir = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
    this._navWait -= dt;
    if (dir && (dir !== this._navDir || this._navWait <= 0)) {
      this._navWait = dir === this._navDir ? 0.11 : 0.4;
      this.bus.emit('nav', { dir });
    }
    this._navDir = dir;
  }

  _forgetPad() {
    for (const { source } of PAD) this._release(source);
    this._padX = this._padZ = this._padDown = 0;
  }
}

// ---- helpers ------------------------------------------------------------------------------------------------------

/** The most likely device before anything has been touched. */
export const guessDevice = () => (matchMedia('(hover: none) and (pointer: coarse)').matches ? 'touch' : 'mouse');

/** Only pads with the standard layout count: other devices show up here too, and some of them report a stick that never rests. */
function firstPad() {
  const pads = navigator.getGamepads();
  for (let i = 0; i < pads.length; i++) if (pads[i]?.connected && pads[i].mapping === 'standard') return pads[i];
  return null;
}

function rumble(strength, duration) {
  const played = firstPad()?.vibrationActuator?.playEffect?.('dual-rumble', { duration, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
  played?.catch(() => {}); // a pad without motors
}

/** Radial dead zone and response curve for a stick. */
function shape(x, y, dead, power) {
  const m = Math.hypot(x, y);
  if (m < dead) return [0, 0];
  const k = Math.pow(Math.min(1, (m - dead) / (0.96 - dead)), power) / m;
  return [x * k, y * k];
}

/** Resolves with true or false. Newer browsers answer with a promise, older ones only with events. */
function requestLock(canvas, options) {
  return new Promise((resolve) => {
    const settle = () => {
      clearTimeout(timer);
      for (const type of ['pointerlockchange', 'pointerlockerror']) document.removeEventListener(type, settle);
      resolve(document.pointerLockElement === canvas);
    };
    const timer = setTimeout(settle, 1200);
    for (const type of ['pointerlockchange', 'pointerlockerror']) document.addEventListener(type, settle);
    try {
      canvas.requestPointerLock(options)?.then(settle, settle);
    } catch {
      settle();
    }
  });
}

/** In photo mode letters and Shift always fly the camera. The other keys belong to the panel while one of its controls has focus. */
function panelWants(e) {
  if (e.code === 'Tab') return true;
  return !!e.target.closest?.('button, input') && !/^(Key|Shift|Control)/.test(e.code);
}

/** In fullscreen Chrome and Edge can leave every key to the page, Ctrl+W included. Elsewhere this does nothing. Not Tab: a locked key is gone for Alt+Tab as well. */
function lockKeys() {
  if (document.fullscreenElement) navigator.keyboard?.lock?.(Object.keys(KEYS).filter((code) => code !== 'Escape' && code !== 'Tab')).catch(() => {});
  else navigator.keyboard?.unlock?.();
}

// ---- names --------------------------------------------------------------------------------------------------------

/** What is printed on the keys of this keyboard: code -> label. Filled from the browser where possible and from use everywhere. */
const labels = new Map();
navigator.keyboard?.getLayoutMap?.().then(
  (map) => map.forEach((v, k) => labels.set(k, v)),
  () => {},
);

function learnLabel(e) {
  if (e.code.startsWith('Key') && e.key.length === 1) labels.set(e.code, e.key);
}

const PLAIN = { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', Escape: 'Esc', Tab: 'Tab' };
/** The label of a physical key: keyLabel('KeyW') is 'W' on most keyboards and 'Z' on a French one. */
export function keyLabel(code) {
  if (PLAIN[code]) return PLAIN[code];
  // Firefox and Safari do not tell what is printed on a key before it has been pressed. Whoever runs with Z Q S D has a French keyboard, and there A sits where Q would be
  if (code === 'KeyQ' && !labels.has(code) && labels.get('KeyA')?.toLowerCase() === 'q') return 'A';
  return (labels.get(code) ?? code.replace('Key', '')).toUpperCase();
}

const PAD_NAMES = {
  xbox: { jump: 'A', sprint: 'the left stick', slide: 'B', tether: 'RT', hint: 'Y', respawn: 'View', pause: 'Menu' },
  playstation: { jump: 'Cross', sprint: 'L3', slide: 'Circle', tether: 'R2', hint: 'Triangle', respawn: 'Create', pause: 'Options' },
};
const TOUCH_NAMES = {
  move: 'the left side of the screen',
  look: 'the right side of the screen',
  jump: 'the upper drop',
  sprint: 'the stick, all the way',
  slide: 'the lower drop',
  tether: 'the big drop',
  hint: 'the eye',
};
const MOUSE_CODES = {
  jump: 'Space',
  sprint: 'ShiftLeft',
  slide: 'ControlLeft',
  hint: 'KeyQ',
  respawn: 'KeyR',
  photo: 'KeyP',
  mute: 'KeyM',
  pause: 'Escape',
};

/** The on-screen name of an action for the device in use. `how` is the payload of the last 'device' event. */
export function keyName(action, how = { device: guessDevice() }) {
  if (how.device === 'touch') return TOUCH_NAMES[action] ?? action;
  if (action === 'move') return how.device === 'pad' ? 'the left stick' : ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(keyLabel).join(' ');
  if (action === 'look') return how.device === 'pad' ? 'the right stick' : 'the mouse';
  if (how.device === 'pad') return PAD_NAMES[how.pad ?? 'xbox'][action] ?? action;
  if (action === 'tether') return how.drag ? keyLabel('KeyE') : 'the left mouse button';
  return MOUSE_CODES[action] ? keyLabel(MOUSE_CODES[action]) : action;
}
