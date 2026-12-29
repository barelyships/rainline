// A runner that follows stage directions with the habits of an ordinary player: look where you are going, hold forward, press one key at a time.
// It proves that a line works the way it was drawn, and it performs in the trailer. (The Autopilot finds its own way; this one does as it is told.)
//
//   new Runner(player, [
//     { to: [15, 251.8] },                          run there
//     { jump: true, to: [15, 246] },                press jump, then run there
//     { slide: true, to: [15, 211] },               hold slide until there
//     { throw: [14.4, 50.6, 163.8], until: 'land' } look at a point, throw the tether, hold on until ...
//   ])
//
// Every step ends when the runner passes `to`, when `until` comes true (a function of the player, or 'land', 'arrive', 'air'), or after `for` seconds.
// look: [x, y, z] or a pitch in radians; otherwise eyes on the way ahead. pace: 0..1 how far the stick is pushed. easy: slower, calmer turns.
import { clamp, wrapPi } from '../src/core/m.js';

const EVENTS = { land: (p) => p.grounded, air: (p) => !p.grounded, arrive: (p, r) => r.thrown && !p.tether.on, wall: (p) => p.state === 'wallrun' };

export class Runner {
  constructor(player, steps, { turn = 9 } = {}) {
    Object.assign(this, { p: player, steps, turn, i: -1, t: 0, time: 0, done: false, failed: false, late: null, vy: 0, vp: 0, falls: 0, wet: false });
    this.input = { mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
    this.next();
  }
  next() {
    this.i++;
    this.t = 0;
    const s = (this.step_ = this.steps[this.i]);
    if (!s) {
      this.done = true;
      return;
    }
    this.from = [this.p.pos.x, this.p.pos.z];
    this.fresh = true;
    this.thrown = false;
  }
  /** Has the runner gone past the end of this step? */
  _over(s) {
    const { p } = this,
      u = typeof s.until === 'string' ? EVENTS[s.until] : s.until;
    if (s.for && this.t >= s.for) return true;
    if (u) return this.t > 0.12 && u(p, this);
    if (s.for || !s.to) return !s.for;
    const [x, z] = s.to,
      dx = x - this.from[0],
      dz = z - this.from[1],
      l = Math.hypot(dx, dz) || 1;
    return ((p.pos.x - x) * dx + (p.pos.z - z) * dz) / l > -0.15 || Math.hypot(p.pos.x - x, p.pos.z - z) < 0.6;
  }
  step(dt) {
    const { p, input: q } = this;
    this.time += dt;
    this.t += dt;
    q.jumpHit = q.slideHit = q.tetherHit = false;
    if (p.drowning > 0 && !this.wet) {
      this.falls++;
      this.failed = true;
      this.late = `fell into the water in step ${this.i} at ${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)}`;
    }
    this.wet = p.drowning > 0;
    while (!this.done && this._over(this.step_)) this.next();
    if (this.done || this.failed) {
      Object.assign(q, { mx: 0, mz: 0, jump: false, slide: false, tether: false });
      return q;
    }
    const s = this.step_;
    if (this.t > (s.timeout ?? 6)) {
      this.failed = true;
      this.late = `gave up in step ${this.i} at ${[p.pos.x, p.pos.y, p.pos.z].map((v) => v.toFixed(1))}, ${p.state}`;
    }

    // eyes: critically damped, never faster than a wrist
    const at = s.throw ?? (Array.isArray(s.look) ? s.look : null),
      eye = [p.pos.x, p.pos.y + p.eyeH, p.pos.z],
      w = s.easy ? this.turn * 0.5 : s.throw ? this.turn * 1.9 : this.turn;
    const dx = at ? at[0] - eye[0] : (s.to?.[0] ?? eye[0]) - eye[0],
      dz = at ? at[2] - eye[2] : (s.to?.[1] ?? eye[2]) - eye[2],
      far = Math.hypot(dx, dz);
    const yaw = far > 0.3 ? Math.atan2(-dx, -dz) : p.yaw,
      pitch = at ? Math.atan2(at[1] - eye[1], far) : typeof s.look === 'number' ? s.look : -0.05;
    this.vy += (w * w * wrapPi(yaw - p.yaw) - 2 * w * this.vy) * dt;
    this.vp += (w * w * (pitch - p.pitch) - 2 * w * this.vp) * dt;
    this.vy = clamp(this.vy, -9, 9);
    p.yaw += this.vy * dt;
    p.pitch = clamp(p.pitch + this.vp * dt, -1.5, 1.5);

    // feet: towards `to`, wherever the eyes are
    const [tx, tz] = s.to ?? [eye[0] - Math.sin(p.yaw), eye[2] - Math.cos(p.yaw)],
      a = Math.atan2(-(tx - eye[0]), -(tz - eye[2])) - p.yaw,
      pace = s.pace ?? 1;
    q.mz = Math.cos(a) * pace;
    q.mx = -Math.sin(a) * pace;

    if (this.fresh) {
      q.jumpHit = !!s.jump;
      q.slideHit = !!s.slide;
      this.fresh = false;
    }
    q.jump = !!s.jump && this.t < (typeof s.jump === 'number' ? s.jump : 0.3);
    q.slide = !!s.slide;
    if (s.throw) {
      // throws as soon as the eyes are on it
      const off = Math.hypot(wrapPi(yaw - p.yaw) * Math.cos(pitch), pitch - p.pitch);
      if (!this.thrown && off < 0.06) {
        this.thrown = true;
        q.tetherHit = true;
        this.t = 0;
      }
      q.tether = this.thrown;
    } else q.tether = !!s.hold;
    return q;
  }
}
