// Somebody who plays, for trailers: the eyes go first, the body follows them, one key at a time, and always on the run. Everything is plain data:
//
//   new Actor(player, world, [ step, step, ... ])
//     { to: [x, y, z] }                      run there (y = height of the feet there: the eyes need it)
//     { to, leap: true }                     run towards it and jump off at the last moment before the roof ends; over when the feet are down again
//     { to, jump: true }                     press jump right now, then go there
//     { to, slide: true }                    hold slide until there
//     { to, hop: true, sway: 14 }            keep the jump key held; sway = degrees to swing from side to side, which gains speed as in Counter-Strike
//     { to, throw: [x, y, z], let: 9 }       look at a point, throw the tether, let go 9 m before it (or by until), and fly on towards `to`
//     { to, climb: y }                       up a wall in leaps until the feet are higher than y
//     { keys: { mz: 1 }, for: 0.5 }          these keys and nothing else
//
//     { to, lean: 0 }                        on the glass of a surf run: lean into whichever pane is there, and in the channel towards the side where it goes on (1 = always right, -1 = left)
//
// A step ends when `to` is passed, after `for` seconds, or by until: 'land' | 'air' | 'wall' | 'climb' | 'free' | 'surf' | { above: y } | { below: y } | { x: [lo, hi], z: [lo, hi] }.
// look: [x, y, z] or [yaw, pitch] in degrees puts the eyes somewhere else. pace: 0..1. wrist: how fast the eyes follow, 1/s (7). timeout: seconds before it counts as failed (5).
// far: how many metres ahead the eyes look along the way (0.6 s, at least 6 m); on the glass that is also the line one takes. down: how far down they may look, in degrees (26).
// aim: how exactly the glove has to point before it throws, in radians (0.07; 0.01 for a thin beam). pull: seconds on the rope at most. rise: let go as soon as the way goes up this steeply, in degrees.
// roll: true taps the slide key just before the feet touch down, so that a hard landing becomes a roll. soft: how slowly the head turns in the film, in seconds (see take.mjs).
import { clamp, wrapPi } from '../src/core/m.js';

const DEG = Math.PI / 180;
const UNTIL = {
  land: (p) => p.grounded,
  air: (p) => !p.grounded,
  wall: (p) => p.state === 'wallrun',
  climb: (p) => p.state === 'climb',
  free: (p) => !p.tether.on,
  surf: (p) => p.surfing !== 0,
};
const true_ = (u, p) =>
  typeof u === 'string'
    ? UNTIL[u](p)
    : (u.above == null || p.pos.y > u.above) &&
      (u.below == null || p.pos.y < u.below) &&
      (u.x == null || (p.pos.x > u.x[0] && p.pos.x < u.x[1])) &&
      (u.z == null || (p.pos.z > u.z[0] && p.pos.z < u.z[1])) &&
      (u.grounded == null || p.grounded === u.grounded);

export class Actor {
  constructor(player, world, steps, { wrist = 7, limit = 210 } = {}) {
    Object.assign(this, { p: player, world, steps, wrist, limit: limit * DEG, i: -1, vy: 0, vp: 0, done: false, failed: false, why: '' });
    this.q = { mx: 0, mz: 0, jump: false, sprint: true, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
    this._next();
  }
  _next() {
    this.i++;
    this.t = 0;
    this.now = this.steps[this.i];
    this.from = [this.p.pos.x, this.p.pos.z];
    this.went = [this.p.vel.x, this.p.vel.z];
    this.jumped = this.thrown = this.flown = this.pressed = false;
    this.since = 0; // since the throw, or the last leap up a wall
    this.done = !this.now;
  }
  /** A place on the way, d metres on from here (3D). It runs through the coming steps, and straight on after the last one. */
  _ahead(d, far = Infinity) {
    const { p } = this;
    let a = [p.pos.x, p.pos.y, p.pos.z],
      dir = [-Math.sin(p.yaw), 0, -Math.cos(p.yaw)],
      over = far;
    for (let k = this.i; k < this.steps.length; k++) {
      const b = this.steps[k].to;
      if (!b) continue;
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (l > 0.05) dir = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
      const go = k === this.i ? l : Math.min(l, over);
      if (go >= d) return a.map((v, i) => v + dir[i] * d);
      d -= go;
      if (k > this.i) over -= go;
      a = a.map((v, i) => v + dir[i] * go);
      if (over <= 0) return a;
    }
    return [a[0] + dir[0] * d, a[1], a[2] + dir[2] * d];
  }
  _over() {
    const { p, now: s } = this;
    if (s.for) return this.t >= s.for;
    if (s.leap || s.jump) {
      if (this.jumped && !p.grounded) this.flown = true;
      if (!s.until && this.flown && (p.grounded || p.state === 'wallrun' || p.state === 'climb')) return true;
      if (!s.until && !this.flown) return false;
    }
    if (s.until) return this.t > 0.08 && true_(s.until, p);
    if (s.throw) return this.thrown && this.t > 0.1 && !p.tether.on;
    if (s.climb != null) return p.pos.y > s.climb;
    if (!s.to) return false;
    const dx = s.to[0] - this.from[0],
      dz = s.to[2] - this.from[1],
      l = Math.hypot(dx, dz) || 1;
    if (l < 4 && this.went[0] * dx + this.went[1] * dz < -2 * l) return true; // it already lay behind when its turn came: nobody turns round for that
    return ((p.pos.x - s.to[0]) * dx + (p.pos.z - s.to[2]) * dz) / l > -0.2 || Math.hypot(p.pos.x - s.to[0], p.pos.z - s.to[2]) < 0.7;
  }
  step(dt) {
    const { p, q } = this;
    q.jumpHit = q.slideHit = q.tetherHit = false;
    this.t += dt;
    this.since += dt;
    while (!this.done && this._over()) this._next();
    if (this.done || this.failed) return Object.assign(q, { mx: 0, mz: 0, jump: false, slide: false, tether: false });
    const s = this.now;
    if (this.t > (s.timeout ?? 5) || p.drowning > 0) {
      this.failed = true;
      this.why = `${p.drowning > 0 ? 'fell into the water' : 'stuck'} in step ${this.i} at ${[p.pos.x, p.pos.y, p.pos.z].map((v) => v.toFixed(1)).join(' ')}, ${p.state}`;
    }
    this._eyes(dt, s);
    this._feet(dt, s);
    return q;
  }
  _eyes(dt, s) {
    const { p } = this,
      eye = [p.pos.x, p.pos.y + p.eyeH, p.pos.z],
      hangs = p.state === 'climb' || p.state === 'mantle';
    let wrist = s.wrist ?? this.wrist,
      yaw,
      pitch;
    const face = (at) => {
      const x = at[0] - eye[0],
        z = at[2] - eye[2];
      yaw = Math.atan2(-x, -z);
      pitch = Math.atan2(at[1] - eye[1], Math.max(1, Math.hypot(x, z)));
    };
    const way = this._ahead(s.far ?? Math.max(6, p.speed * 0.6));
    way[1] += 1.15;
    face(way);
    pitch = clamp(pitch, -(s.down ?? 26) * DEG, 32 * DEG);
    if (p.state === 'wallrun' && p.wall) {
      // along the wall, a little away from it
      face([way[0] + p.wall.nx * 1.8, way[1], way[2] + p.wall.nz * 1.8]);
      pitch = clamp(pitch, -8 * DEG, 14 * DEG);
    } else if (hangs && (s.climb != null || p.state === 'climb')) {
      // up the wall, and already round to where it goes on
      const c = p.climbing,
        wall = c ? Math.atan2(c.nx, c.nz) : yaw;
      yaw = wall + clamp(wrapPi(yaw - wall), -28 * DEG, 28 * DEG);
      pitch = 44 * DEG;
    }
    if (s.look) {
      if (s.look.length === 3) face(s.look);
      else [yaw, pitch] = [s.look[0] * DEG, s.look[1] * DEG];
    }
    if (s.throw && (!this.thrown || p.tether.on)) {
      const k = this.thrown ? clamp((this.since - 0.2) / 0.5) : 0,
        [y0, p0] = [yaw, pitch];
      face(s.throw);
      yaw += wrapPi(y0 - yaw) * k * k * (3 - 2 * k);
      pitch += (p0 - pitch) * k * k * (3 - 2 * k);
      if (!this.thrown) wrist *= 1.8;
      this.off = Math.hypot(wrapPi(yaw - p.yaw) * Math.cos(pitch), pitch - p.pitch);
      if (s.aim && !this.thrown) {
        // eyes that follow something are always a little late. Whoever aims exactly looks from where the head will be by then
        const late = 2 / wrist;
        eye[0] += p.vel.x * late;
        eye[1] += p.vel.y * late;
        eye[2] += p.vel.z * late;
        face(s.throw);
      }
    }
    if (s.sway && s.hop) yaw += (this.side ?? 1) * s.sway * DEG;
    const max = this.limit * (s.throw && !this.thrown ? 1.7 : 1);
    this.vy = clamp(this.vy + (wrist * wrist * wrapPi(yaw - p.yaw) - 2 * wrist * this.vy) * dt, -max, max);
    this.vp = clamp(this.vp + (wrist * wrist * (pitch - p.pitch) - 2 * wrist * this.vp) * dt, -max, max);
    p.yaw += this.vy * dt;
    p.pitch = clamp(p.pitch + this.vp * dt, -1.5, 1.5);
  }
  _feet(dt, s) {
    const { p, q } = this;
    q.sprint = s.sprint ?? true;
    if (s.keys) {
      Object.assign(q, { mx: 0, mz: 0, jump: false, slide: false, tether: false }, s.keys);
      for (const k of ['jump', 'slide', 'tether']) q[k + 'Hit'] = !!q[k] && !this.pressed;
      this.pressed = true;
      return;
    }
    const at = this._ahead(Math.max(1.5, p.speed * 0.2), 1.6);
    let dx = at[0] - p.pos.x,
      dz = at[2] - p.pos.z;
    if (p.state === 'climb' && p.climbing) [dx, dz] = [-p.climbing.nx, -p.climbing.nz];
    else if (p.state === 'wallrun' && p.wall) [dx, dz] = [p.vel.x / (p.speed || 1) - p.wall.nx * 0.4, p.vel.z / (p.speed || 1) - p.wall.nz * 0.4];
    const l = Math.hypot(dx, dz) || 1,
      a = Math.atan2(-dx, -dz) - p.yaw,
      pace = s.pace ?? 1;
    q.mz = Math.cos(a) * pace;
    q.mx = -Math.sin(a) * pace;
    if (s.lean != null) [q.mz, q.mx] = [1, s.lean || p.surfing || Math.sign(p.vel.x * dz - p.vel.z * dx)]; // into the glass, or across the channel to where the way goes on
    q.slide = !!s.slide;
    q.tether = false;
    q.jump = false;
    if (s.slide && !this.pressed) {
      q.slideHit = true;
      this.pressed = true;
    }
    if (s.jump || s.leap) {
      if (!this.jumped) {
        const reach = p.speed * 0.06 + 0.3;
        if (s.jump || (p.grounded && !this.world.ground(p.pos.x + (dx / l) * reach, p.pos.z + (dz / l) * reach, p.pos.y + 0.6, 1.4))) {
          q.jumpHit = this.jumped = true;
          this.since = 0;
        }
      }
      q.jump = this.jumped && this.since < (s.hold ?? 0.42);
    }
    if (s.hop) {
      q.jump = true;
      if (!this.pressed) q.jumpHit = this.pressed = true;
      if (s.sway) {
        // left with a turn to the left, right with a turn to the right, one side to a hop
        if (p.grounded && !this.stood) this.side = -(this.side ?? -1);
        this.stood = p.grounded;
        if (!p.grounded) [q.mz, q.mx] = [0, -(this.side ?? 1)];
      }
    }
    if (s.throw) {
      if (!this.thrown && this.off < (s.aim ?? 0.07) && this.t > (s.wait ?? 0)) {
        q.tetherHit = this.thrown = true;
        this.since = 0;
        this.t = 0;
      }
      const d = Math.hypot(p.pos.x - s.throw[0], p.pos.y + 1 - s.throw[1], p.pos.z - s.throw[2]);
      const up = Math.atan2(p.vel.y, Math.hypot(p.vel.x, p.vel.z)) / DEG;
      q.tether = this.thrown && d > (s.let ?? 6) && !(this.since > s.pull) && !(this.since > 0.15 && up > s.rise);
    }
    if (s.roll && !p.grounded && p.vel.y < -4) {
      // a tap on the slide key just before the feet touch down turns a hard landing into a roll
      const g = this.world.ground(p.pos.x + p.vel.x * 0.15, p.pos.z + p.vel.z * 0.15, p.pos.y + 0.3, 8),
        t = g ? (p.pos.y - g.y) / -p.vel.y : 9;
      q.slide = t < 0.2 && t > 0.05;
      q.slideHit = q.slide && !this.tapped;
      this.tapped = q.slide;
    }
    if (s.climb != null && p.state === 'climb' && this.since > (s.beat ?? 0.42)) {
      q.jump = q.jumpHit = true;
      this.since = 0;
    }
  }
}
