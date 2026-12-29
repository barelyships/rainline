// One uninterrupted piece of play, for trailers: bots do the legs, and an operator who knows what comes next holds the head.
//
// A take is a list of legs that follow each other without a cut:
//   { wait: seconds }                                    stand and look
//   { go: [[x, y, z], ...], style, seed }                find a way through these places (player/autopilot.js)
//   { run: [[x, z, pace], ...], near }                   simply run from place to place, without thinking
//   { lift: [x, z], top, out: [x, z] }                   ride a column of warm air up to y = top, then step off it towards `out`
//   { surf: name, swing, beat }                          down a surf run
//   { glide: [x, z], to: speed }                         slide on towards a place until slower than that
// Each may say where the eyes go: look: [x, y, z] for the whole leg, or glance: [{ after, for, at: [x, y, z], k: 0..1 }].
//
// The bots steer by their own eyes, and nobody looks around like that. So the whole take is rehearsed once, and the picture is filmed with a head that
// turns early and softly towards where the body will be in a moment: what makers of game films call smoothing a demo.
import { clamp, smoothstep, wrapPi } from '../src/core/m.js';
import { noise1 } from '../src/core/rng.js';
import { SurfBot } from './surf-bot.mjs';

export const RATE = 120; // steps per second, as in the game
const rest = () => ({ mx: 0, mz: 0, jump: false, sprint: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false });

/** Plays the legs one after the other. Use it like any bot: step(dt) -> input. */
export class Stunt {
  constructor({ player, world, kit, legs, Autopilot }) {
    Object.assign(this, { p: player, world, kit, legs, Autopilot, i: -1, t: 0, n: 0, done: false, marks: [] });
    this._next();
  }
  _next() {
    this.i++;
    this.t = 0;
    this.risen = false;
    this.at = 0;
    const leg = (this.leg = this.legs[this.i]);
    if (!leg) {
      this.done = true;
      this.marks.push({ i: this.i, from: this.n });
      return;
    }
    this.marks.push({ i: this.i, from: this.n });
    if (leg.go) {
      this.pilot = new this.Autopilot(this.p, this.world, this.kit, { style: leg.style ?? 0.5, seed: leg.seed ?? 1, tether: leg.tether ?? true });
      this.pilot.follow(leg.go, { radius: leg.radius ?? 2.5 });
    }
    if (leg.surf)
      this.surfer = new SurfBot(this.p, this.kit.surfs.find((s) => s.name === leg.surf).pts, {
        swing: leg.swing ?? 0.35,
        beat: leg.beat ?? 2.1,
        turn: 5,
      });
  }
  /** Feet towards (x, z), whatever the eyes do. */
  _towards(q, x, z, strength = 1) {
    const { p } = this,
      a = wrapPi(Math.atan2(-(x - p.pos.x), -(z - p.pos.z)) - p.yaw);
    q.mz = Math.cos(a) * strength;
    q.mx = -Math.sin(a) * strength;
    return q;
  }
  step(dt) {
    const { p, leg } = this;
    this.n++;
    this.t += dt;
    if (!leg) return rest();
    if (leg.wait != null) {
      if (this.t >= leg.wait) this._next();
      return rest();
    }
    if (leg.go) {
      const q = this.pilot.step(dt);
      if (this.pilot.done || this.pilot.failed) {
        this.failed ||= this.pilot.failed;
        this._next();
      }
      return { ...q };
    }
    if (leg.run) {
      const [x, z, pace = 1] = leg.run[this.at];
      if (Math.hypot(x - p.pos.x, z - p.pos.z) < (leg.near ?? 1.6) && ++this.at >= leg.run.length) this._next();
      const q = this._towards(rest(), x, z, pace);
      q.jump = (leg.jump ?? []).includes(this.at) && p.grounded; // jumps on the way to these places
      q.jumpHit = q.jump && !this.jumped;
      this.jumped = q.jump;
      return q;
    }
    if (leg.lift) {
      const [x, z] = leg.lift,
        d = Math.hypot(x - p.pos.x, z - p.pos.z);
      this.risen ||= p.pos.y > leg.top;
      if (this.risen) {
        if (p.grounded && p.pos.y > leg.top - 1.5) this._next();
        return this._towards(rest(), ...leg.out);
      }
      return this._towards(rest(), x, z, p.pos.y > leg.top - 30 && d < 0.5 ? 0 : clamp(d * 1.2));
    }
    if (leg.surf) {
      const q = this.surfer.step(dt);
      if (this.surfer.done && p.grounded) this._next();
      return { ...q };
    }
    if (leg.glide) {
      const q = this._towards(rest(), ...leg.glide);
      q.slide = true;
      q.slideHit = this.t <= dt * 1.5;
      if (this.t > 0.5 && p.speed < (leg.to ?? 1)) this._next();
      return q;
    }
    return rest();
  }
}

/** Plays the take once with a player of its own and writes down where the body was at every step. */
export function rehearse(make, steps) {
  const { player: p, stunt } = make(),
    log = [];
  for (let i = 0; i < steps; i++) {
    p.step(1 / RATE, stunt.step(1 / RATE));
    log.push({
      x: p.pos.x,
      y: p.pos.y,
      z: p.pos.z,
      eye: p.eyeH,
      yaw: p.yaw,
      pitch: p.pitch,
      state: p.state,
      speed: p.speed,
      vy: p.vel.y,
      leg: stunt.i,
    });
  }
  return { log, marks: stunt.marks, failed: !!stunt.failed };
}

/** The operator: for every step a yaw and a pitch, turned early and softly, with the small unrest of a real neck. */
export function operate({ log, marks }, legs, { ahead = 0.8, soft = 0.34, unrest = 1 } = {}) {
  const n = log.length,
    J = Math.round(ahead * RATE),
    want = new Array(n);
  let last = [-Math.sin(log[0].yaw), 0, -Math.cos(log[0].yaw)];
  const to = (q, [x, y, z]) => {
    const v = [x - q.x, y - q.y - q.eye, z - q.z],
      l = Math.hypot(...v) || 1;
    return v.map((c) => c / l);
  };
  for (let i = 0; i < n; i++) {
    const q = log[i],
      f = log[Math.min(n - 1, i + J)],
      leg = legs[q.leg] ?? legs.at(-1),
      dx = f.x - q.x,
      dz = f.z - q.z,
      flat = Math.hypot(dx, dz);
    if (leg.look) last = to(q, leg.look);
    else if (flat > 1.5) {
      const rise = clamp(Math.atan2(f.y - q.y, Math.max(flat, 4)) * 0.6 - (leg.down ?? 0.06), -0.55, 0.6);
      last = [(dx / flat) * Math.cos(rise), Math.sin(rise), (dz / flat) * Math.cos(rise)];
    }
    want[i] = last;
  }
  // glances: a look aside that comes and goes softly
  for (const { i, from } of marks)
    for (const g of legs[i]?.glance ?? []) {
      const a = from + Math.round(g.after * RATE),
        b = a + Math.round(g.for * RATE),
        ease = 0.45 * RATE;
      for (let j = Math.max(0, a); j < Math.min(n, b); j++) {
        const k = (g.k ?? 1) * smoothstep(0, ease, j - a) * smoothstep(0, ease, b - j),
          v = to(log[j], g.at);
        want[j] = want[j].map((c, m) => c + (v[m] - c) * k);
      }
    }
  // a soft neck: every direction is the average of what was and what will be, weighted like a bell
  const S = Math.round(soft * RATE),
    W = 3 * S,
    bell = Array.from({ length: 2 * W + 1 }, (_, i) => Math.exp(-((i - W) ** 2) / (2 * S * S))),
    yaw = new Float64Array(n),
    pitch = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let x = 0,
      y = 0,
      z = 0;
    for (let k = -W; k <= W; k += 2) {
      const v = want[Math.min(n - 1, Math.max(0, i + k))],
        w = bell[k + W];
      x += v[0] * w;
      y += v[1] * w;
      z += v[2] * w;
    }
    const t = i / RATE,
      calm = unrest * (0.35 + 0.65 * clamp(log[i].speed / 8)) * (Math.PI / 180);
    yaw[i] = Math.atan2(-x, -z) + calm * (1.3 * noise1(t * 0.55, 71) + 0.3 * noise1(t * 2.1, 72));
    pitch[i] = Math.atan2(y, Math.hypot(x, z)) + calm * (0.9 * noise1(t * 0.6, 73) + 0.25 * noise1(t * 2.3, 74));
  }
  return { yaw, pitch };
}
