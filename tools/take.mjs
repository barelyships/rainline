// One uninterrupted piece of play, for trailers: bots do the legs, and an operator who knows what comes next holds the head.
//
// A take is a list of legs that follow each other without a cut:
//   { play: [step, step, ...], wrist }                    somebody who plays: the eyes go first and the body follows them (see actor.mjs)
//   { wait: seconds }                                    stand and look
//   { go: [[x, y, z], ...], style, seed }                find a way through these places (player/autopilot.js)
//   { run: [[x, z, pace], ...], near }                   simply run from place to place, without thinking
//   { lift: [x, z], top, out: [x, z] }                   ride a column of warm air up to y = top, then step off it towards `out`
//                                                        rim: y, over: [x, z]: once higher than that, on towards `over`
//   { surf: name, swing, beat }                          down a surf run
//   { glide: [x, z], to: speed }                         slide on towards a place until slower than that
//   { sweep: [[x, z], ...], to: speed }                  one long slide along a curve through these places. The key is held before the feet touch the water, so nothing is lost
// Each may say where the eyes go: look: [x, y, z] for the whole leg, or glance: [{ after, for, at: [x, y, z], k: 0..1 }]. soft: how slowly the head turns, in seconds.
//
// The bots steer by their own eyes, and nobody looks around like that. So the whole take is rehearsed once, and the picture is filmed with a head that
// turns early and softly towards where the body will be in a moment: what makers of game films call smoothing a demo.
import { clamp, smoothstep, wrapPi } from '../src/core/m.js';
import { noise1 } from '../src/core/rng.js';
import { SurfBot } from './surf-bot.mjs';
import { Actor } from './actor.mjs';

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
    if (leg.play) this.actor = new Actor(this.p, this.world, leg.play, leg);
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
    if (leg.play) {
      const q = { ...this.actor.step(dt) };
      if (this.actor.failed) {
        this.failed = true;
        this.why ??= `leg ${this.i}, ${this.actor.why}`;
      }
      if (this.actor.done || this.actor.failed) this._next();
      return q;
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
        const [ox, oz] = leg.over && p.pos.y > leg.rim ? leg.over : leg.out,
          wx = (ox - p.pos.x) * 0.8 - p.vel.x * 0.12, // slows down before it gets there
          wz = (oz - p.pos.z) * 0.8 - p.vel.z * 0.12;
        return this._towards(rest(), p.pos.x + wx, p.pos.z + wz, clamp(Math.hypot(wx, wz)));
      }
      return this._towards(rest(), x, z, p.pos.y > leg.top - 30 && d < 0.5 ? 0 : clamp(d * 1.2));
    }
    if (leg.surf) {
      const q = this.surfer.step(dt);
      if (this.surfer.done && (p.grounded || this.legs[this.i + 1]?.sweep)) this._next();
      return { ...q };
    }
    if (leg.sweep) {
      // steers for a point some way ahead on the curve
      const curve = leg.sweep;
      let best = Infinity,
        near = 0;
      for (let k = 0; k <= 200; k++) {
        const [x, z] = along(curve, k / 200),
          d = Math.hypot(x - p.pos.x, z - p.pos.z);
        if (d < best) [best, near] = [d, k / 200];
      }
      const long = curve.reduce((l, c, i) => l + (i ? Math.hypot(c[0] - curve[i - 1][0], c[1] - curve[i - 1][1]) : 0), 0),
        q = this._towards(rest(), ...along(curve, Math.min(1, near + (2 + p.speed * 0.28) / long)));
      q.slide = true;
      q.slideHit = this.t <= dt * 1.5;
      if (p.grounded && this.t > 0.5 && (p.speed < (leg.to ?? 1) || near > 0.995)) this._next();
      return q;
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

/** A place on a smooth curve through the given ones, u from 0 to 1 (Catmull-Rom). */
function along(curve, u) {
  const n = curve.length - 1,
    i = Math.min(n - 1, Math.floor(u * n)),
    t = u * n - i,
    [a, b, c, d] = [-1, 0, 1, 2].map((k) => curve[Math.min(n, Math.max(0, i + k))]);
  return [0, 1].map(
    (k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t),
  );
}

/** Puts a player where a take begins: [x, y, z, yaw], { at: [x, y, z], yaw, vel }, or on the roof of a moving train: { car, side, along, run }. */
export function begin(p, from, traffic) {
  if (Array.isArray(from)) return p.teleport(...from);
  let { at, yaw = 0, vel = [0, 0, 0] } = from;
  if (from.car != null) {
    const { p: c, h, v, car } = traffic.movers[from.car],
      [dx, , dz] = car.dir,
      { side = 0, along = 0, run = 0 } = from;
    at = [c[0] + dx * along - dz * side, c[1] + h[1], c[2] + dz * along + dx * side];
    yaw = Math.atan2(-dx, -dz) + (from.turn ?? 0);
    vel = [v[0] + dx * run, 0, v[2] + dz * run];
  }
  p.teleport(...at, yaw);
  [p.vel.x, p.vel.y, p.vel.z] = vel;
  p.flow = from.flow ?? 0; // 1 = has been moving well for six seconds: runs 1.7 m/s faster than after a standing start
}

/** Plays the take once with a player of its own and writes down where the body was at every step. */
export function rehearse(make, steps) {
  const { player: p, stunt, tick } = make(),
    log = [];
  for (let i = 0; i < steps; i++) {
    tick?.(); // the trains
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
      soft: stunt.leg?.play ? stunt.actor.now?.soft : undefined,
    });
  }
  // whoever is suddenly somewhere else has fallen into the water and woken up on a roof
  const lost = log.findIndex((q, i) => i && Math.hypot(q.x - log[i - 1].x, q.y - log[i - 1].y, q.z - log[i - 1].z) > 1);
  return { log, marks: stunt.marks, failed: !!stunt.failed, why: stunt.why, lost };
}

/**
 * Holds the head for a rehearsed take: where the body will be in `ahead` seconds, plus the looks aside that the legs ask for.
 * No turn is faster than `limit` degrees a second. A large one is spread over more time instead, half of it before the body turns.
 */
export function operate({ log, marks }, legs, { ahead = 0.8, soft = 0.34, limit = 110, unrest = 1 } = {}) {
  const n = log.length,
    J = Math.round(ahead * RATE),
    yaw = new Float64Array(n),
    pitch = new Float64Array(n);
  const to = (q, [x, y, z]) => [Math.atan2(q.x - x, q.z - z), Math.atan2(y - q.y - q.eye, Math.hypot(x - q.x, z - q.z))];
  let last = [log[0].yaw, 0];
  for (let i = 0; i < n; i++) {
    const q = log[i],
      f = log[Math.min(n - 1, i + J)],
      leg = legs[q.leg] ?? legs.at(-1),
      flat = Math.hypot(f.x - q.x, f.z - q.z);
    if (leg.play)
      last = [q.yaw, q.pitch]; // these eyes know what they are doing
    else if (leg.look) last = to(q, leg.look);
    else if (flat > Math.max(1.5, 0.5 * Math.abs(f.y - q.y)))
      last = [Math.atan2(q.x - f.x, q.z - f.z), clamp(Math.atan2(f.y - q.y, Math.max(flat, 4)) * 0.6 - (leg.down ?? 0.06), -0.55, 0.6)];
    yaw[i] = i ? yaw[i - 1] + wrapPi(last[0] - yaw[i - 1]) : last[0]; // on and on, without a jump at 180°
    pitch[i] = last[1];
  }
  // glances: a look aside that comes and goes softly
  for (const { i, from } of marks)
    for (const g of legs[i]?.glance ?? []) {
      const a = from + Math.round(g.after * RATE),
        b = a + Math.round(g.for * RATE),
        ease = 0.45 * RATE;
      for (let j = Math.max(0, a); j < Math.min(n, b); j++) {
        const k = (g.k ?? 1) * smoothstep(0, ease, j - a) * smoothstep(0, ease, b - j),
          [y, p] = to(log[j], g.at);
        yaw[j] += wrapPi(y - yaw[j]) * k;
        pitch[j] += (p - pitch[j]) * k;
      }
    }
  // a soft neck: every angle is the average of what was and what will be, weighted like a bell, and the wider the bell, the slower the turn
  const width = bell(
    Float64Array.from(log, (q) => {
      const leg = legs[q.leg] ?? legs.at(-1);
      return q.soft ?? leg.soft ?? (leg.play ? 0.08 : soft);
    }),
    new Float64Array(n).fill(0.25),
  );
  let y = yaw,
    p = pitch;
  for (let pass = 0; pass < 8; pass++) {
    [y, p] = [bell(yaw, width), bell(pitch, width)];
    let most = 0;
    const need = Float64Array.from(width, (w, i) => {
      const a = Math.max(0, i - 1),
        b = Math.min(n - 1, i + 1),
        speed = ((Math.hypot((y[b] - y[a]) * Math.cos(p[i]), p[b] - p[a]) * RATE) / Math.max(1, b - a)) * (180 / Math.PI);
      most = Math.max(most, speed);
      return w * Math.max(1, speed / limit);
    });
    if (most < limit * 1.04) break;
    // whoever turns slower has to begin earlier and end later: the widest bell counts for everything it reaches
    for (let i = 0; i < n; i++)
      if (need[i] > width[i] * 1.001)
        for (let k = Math.max(0, Math.round(i - need[i] * RATE * 1.6)), e = Math.min(n - 1, i + need[i] * RATE * 1.6); k <= e; k++)
          width[k] = Math.max(width[k], need[i]);
    width.set(bell(width, new Float64Array(n).fill(0.3)));
  }
  const even = new Float64Array(n).fill(0.1);
  [y, p] = [bell(y, even), bell(p, even)];
  const unquiet = bell(
    Float64Array.from(log, (q) => 0.35 + 0.65 * clamp(q.speed / 8)),
    new Float64Array(n).fill(0.4),
  );
  for (let i = 0; i < n; i++) {
    const t = i / RATE,
      calm = unrest * unquiet[i] * (Math.PI / 180);
    y[i] += calm * (1.3 * noise1(t * 0.55, 71) + 0.3 * noise1(t * 2.1, 72));
    p[i] += calm * (0.9 * noise1(t * 0.6, 73) + 0.25 * noise1(t * 2.3, 74));
  }
  return { yaw: y, pitch: p };
}
/** Smooths `a` with a bell curve that is width[i] seconds wide at every place. */
function bell(a, width) {
  const n = a.length;
  return Float64Array.from(a, (_, i) => {
    const s = width[i] * RATE,
      w = Math.ceil(3 * s);
    let sum = 0,
      all = 0;
    for (let k = -w; k <= w; k++) {
      const g = Math.exp(-(k * k) / (2 * s * s));
      sum += a[Math.min(n - 1, Math.max(0, i + k))] * g;
      all += g;
    }
    return sum / all;
  });
}
