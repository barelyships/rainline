// The runner's head. Turns the simulated body into a view: where the eyes are, how they tilt, how wide they open.
//
// Everything that is not the plain position of the eyes is an offset on top of it, and every offset scales with settings.motion (0 = rock
// steady). Three kinds of offsets add up:
//   poses     where the head leans while something lasts: a wall, a slide, a turn, the pull of the tether. Eased by springs.
//   kicks     what an impact does to the neck: landings, rolls, the push off a ledge. Springs again, hit once and left alone.
//   rhythms   steps, breathing, wind. Functions of time or stride, faded in and out.
// Springs are solved exactly instead of being integrated, so 30 and 240 frames per second feel the same.
// Pure JS: no three.js, no DOM.

import { clamp, lerp, damp, smoothstep, wrapPi, DEG, TAU, qEuler, qRot } from '../core/m.js';
import { noise1 } from '../core/rng.js';

/** A damped spring towards a target. hz: how fast it answers, ratio: 1 = no overshoot, below 1 = a little life. */
export class Spring {
  constructor(hz, ratio = 1, x = 0) {
    this.w = hz * TAU;
    this.z = Math.min(ratio, 1);
    this.x = x;
    this.v = 0;
  }
  /** hurry: answer this many times faster for now. */
  to(target, dt, hurry = 1) {
    const w = this.w * hurry,
      { z } = this,
      d = this.x - target,
      e = Math.exp(-z * w * dt);
    if (z > 0.999) {
      const c = this.v + w * d;
      this.x = target + (d + c * dt) * e;
      this.v = (this.v - w * c * dt) * e;
      return this.x;
    }
    const q = w * Math.sqrt(1 - z * z),
      s = Math.sin(q * dt),
      c = Math.cos(q * dt),
      b = (this.v + z * w * d) / q;
    this.x = target + (d * c + b * s) * e;
    this.v = (this.v * c - ((z * w * this.v + w * w * d) / q) * s) * e;
    return this.x;
  }
  /** A push that would move the spring `far` from rest at its furthest. */
  kick(far) {
    this.v += far * this.w * PEAK(this.z);
  }
  set(x = 0) {
    this.x = x;
    this.v = 0;
  }
}
/** 1 / (how far a unit push carries a unit spring), for damping ratio z. */
const PEAK = (z) => {
  if (z > 0.999) return Math.E;
  const q = Math.sqrt(1 - z * z);
  return Math.exp((z / q) * Math.atan2(q, z));
};

const FAR = 3; // metres in one frame that cannot be movement: a respawn or a teleport

/**
 * Footsteps as a rhythm, shared with the arms. foot: the foot that touched down last (-1 left, 1 right), at: 0..1 on the way to the next
 * step, amount: 0..1 how much running is going on. The step events keep it honest; between them it follows the player's stride.
 */
class Gait {
  constructor(bus) {
    this.foot = 1;
    this.at = 0;
    this.amount = 0;
    this.cadence = 2.6;
    this.fresh = false;
    bus?.on('step', (e) => this._down(e.foot));
    bus?.on('wallstep', (e) => this._down(e.foot));
  }
  _down(foot) {
    this.foot = foot;
    this.at = 0;
    this.fresh = true;
  }
  update(p, dt, alpha) {
    const wall = p.state === 'wallrun',
      going = wall || p.state === 'ground',
      v = Math.max(p.speed, 0.01);
    this.cadence = v / (0.75 + 0.128 * v); // steps per second
    if (wall) this.at = Math.min(1, this.at + (this.fresh ? 0 : this.cadence * dt));
    else if (going) this.at = p.stride * 2 - Math.floor(p.stride * 2) - (this.cadence * (1 - alpha)) / 120; // a little below 0 is still the end of the last step
    this.fresh = false;
    this.amount = damp(this.amount, going ? smoothstep(0.4, 3.2, p.speed) : 0, going ? 9 : 5, dt);
  }
  /** 1 when the left foot is down and the right arm is in front, -1 the other way round. */
  get swing() {
    return -this.foot * Math.cos(Math.PI * this.at);
  }
}

export class CameraRig {
  constructor(player, bus, settings) {
    this.player = player;
    this.settings = settings;
    this.pos = [0, 0, 0];
    this.quat = [0, 0, 0, 1];
    this.fov = settings.fov;
    this.rush = 0;
    this.feet = [0, 0, 0]; // the player's feet at the drawn moment, between two simulation steps
    this.cuts = 0; // counts jumps of the view, so that the arms know when to forget what they were doing
    this.gait = new Gait(bus);
    this.time = 0;
    this.breath = 0;
    this.effort = 0;
    /** Offsets in head space: x right, y up, z back (metres), tilt (roll, positive = top of the head to the left), nod (pitch), all before settings.motion. */
    this.s = {
      lean: new Spring(1.5),
      wall: new Spring(1.7),
      turn: new Spring(1.3),
      nod: new Spring(1.8),
      side: new Spring(1.7),
      lag: new Spring(1.5, 0.8),
      dip: new Spring(2.5, 0.62),
      jolt: new Spring(3.1, 0.55),
      tuck: new Spring(1.35, 0.9),
      twist: new Spring(1.9, 0.75),
      wide: new Spring(0.75),
      pull: new Spring(1.6),
    };
    this._listen(bus);
    this.snap();
  }

  /** Forget everything that was going on: after a respawn the world must simply be there. */
  snap() {
    const p = this.player;
    this.cuts++;
    for (const s of Object.values(this.s)) s.set(0);
    this._yaw = p.yaw;
    this._turning = 0;
    this._eye = p.eyeH;
    this._eyeV = 0;
    this._seen = null;
    this._tilt = 0;
    this._up = 0;
    this.gait.amount = 0;
    this.rush = 0;
    this.fov = this.settings.fov;
    this.wind = this.slide = this.climb = this.hang = this.under = 0;
    this._beat = this._swing = 0;
  }

  _listen(bus) {
    const s = this.s,
      on = (name, fn) => bus?.on(name, fn);
    on('respawn', () => this.snap());
    on('land', (e) => {
      if (e.rolled) return; // the roll has its own movement
      const hit = clamp((e.impact - 2) / 18); // 7.4 m/s is a normal jump
      s.dip.kick(-0.028 * smoothstep(0, 0.2, hit) - 0.2 * hit ** 1.5);
      s.jolt.kick(-(0.6 + 7.5 * hit) * DEG * smoothstep(0, 0.15, hit));
      if (e.hard) s.twist.kick(2.6 * DEG * this.gait.foot);
    });
    on('roll', () => {
      s.tuck.kick(-21 * DEG);
      s.twist.kick(5.5 * DEG * this.gait.foot);
      s.dip.kick(-0.05);
    });
    on('jump', (e) => {
      s.jolt.kick((e.kind === 'spring' ? 3.2 : 1.1) * DEG);
      s.dip.kick(e.kind === 'spring' ? -0.1 : -0.022);
      if (e.kind === 'wall') s.twist.kick(3 * DEG * Math.sign(s.wall.x || 1));
    });
    on('vault', (e) => {
      s.jolt.kick(-2.4 * DEG);
    });
    on('mantle', () => {
      s.jolt.kick(1.4 * DEG);
      s.dip.kick(-0.03);
    });
    on('climb', () => {
      s.dip.kick(-0.05);
      s.jolt.kick(2 * DEG);
    });
    on('tether-on', () => {
      s.lag.kick(0.07);
      s.jolt.kick(1.3 * DEG);
      s.twist.kick(-1.6 * DEG);
      s.wide.kick(1.6);
    });
    on('tether-off', (e) => {
      s.lag.kick(-0.03);
      s.wide.kick(e.reason === 'release' ? 1.4 : 0.4);
    });
    on('slide', (e) => {
      if (e.on) {
        s.dip.kick(-0.03);
        s.jolt.kick(1.6 * DEG);
      }
    });
    on('zip', (e) => {
      s.dip.kick(e.on ? -0.07 : -0.02);
      if (e.on) s.twist.kick(2 * DEG);
    });
    on('splash', () => {
      s.dip.kick(-0.1);
      s.jolt.kick(4 * DEG);
    });
  }

  update(dt, alpha = 1) {
    const p = this.player,
      k = this.settings.motion ?? 1;
    dt = clamp(dt, 0, 0.1);
    this.time += dt;
    this._feel(dt, alpha); // the part that only reads the player
    const o = this._offsets(dt),
      feet = [0, 1, 2].map((i) => lerp(p.prev['xyz'[i]], p.pos['xyz'[i]], alpha)),
      eye = this._eyeHeight(dt, alpha);
    if (this._seen && Math.hypot(feet[0] - this._seen[0], feet[1] - this._seen[1], feet[2] - this._seen[2]) > FAR + 60 * dt) {
      this.snap();
      o.fill(0);
    }
    this._seen = this.feet = feet;
    const [x, y, z, tilt, nod, turn] = o.map((v) => v * k),
      q = (this.quat = qEuler(p.yaw + turn, clamp(p.pitch + nod, -1.55, 1.55), tilt));
    // the neck moves with the body, not with the look: offsets are upright, turned only by the yaw
    const s = Math.sin(p.yaw),
      c = Math.cos(p.yaw),
      fwd = -z;
    this.pos = [feet[0] + c * x - s * fwd, feet[1] + eye + y, feet[2] - s * x - c * fwd];
    this.tilt = tilt;
    this.nod = nod;
    this.forward = qRot(q, [0, 0, -1]);
    this._speedEffects(dt, k);
  }

  /** Eye height at the drawn moment. The simulation runs in steps, so what happened since the last one is estimated from the speed of the change. */
  _eyeHeight(dt, alpha) {
    const h = this.player.eyeH,
      change = h - this._eye;
    this._eye = h;
    if (Math.abs(change) > 0.12) this._eyeV = 0;
    else if (dt > 0) this._eyeV = lerp(this._eyeV, clamp(change / dt, -7, 7), 0.6); // big jumps are stairs, which the feet already make up for
    return h - (this._eyeV * (1 - alpha)) / 120;
  }

  /** Reads the state of the body into slow, smooth amounts. */
  _feel(dt, alpha) {
    const p = this.player,
      { vel, state } = p,
      v3 = Math.hypot(vel.x, vel.y, vel.z),
      s = Math.sin(p.yaw),
      c = Math.cos(p.yaw);
    this.gait.update(p, dt, alpha);
    this.v3 = v3;
    this.right = c * vel.x - s * vel.z;
    this.ahead = -s * vel.x - c * vel.z; // speed to the right and forwards
    const turned = wrapPi(p.yaw - this._yaw);
    this._yaw = p.yaw;
    this._turning = damp(this._turning, dt > 0 ? clamp(turned / dt, -6, 6) : 0, 7, dt);
    const flying = state === 'air' || state === 'zip';
    this.wind = damp(this.wind, flying ? smoothstep(11, 32, v3) : smoothstep(16, 34, v3) * 0.5, 3, dt);
    this.slide = damp(this.slide, state === 'slide' ? 1 : p.surfing ? 0.5 : 0, 8, dt);
    this.climb = damp(this.climb, state === 'climb' ? 1 : 0, 9, dt);
    this.hang = damp(this.hang, state === 'zip' ? 1 : 0, 5, dt);
    this.under = damp(this.under, p.drowning > 0 ? 1 : 0, 3, dt);
    this.effort = damp(this.effort, smoothstep(5, 10, v3), v3 > 5 ? 0.25 : 0.12, dt); // out of breath, and slowly getting it back
    this.breath += dt * lerp(0.24, 0.52, this.effort) * TAU;
  }

  /** All offsets added up: x, y, z, tilt, nod, turn. */
  _offsets(dt) {
    const p = this.player,
      S = this.s,
      { state, move } = p,
      g = this.gait,
      t = this.time,
      run = clamp(p.speed / 10),
      rope = p.tether.on;
    // ---- poses
    const wall = state === 'wallrun' && p.wall ? p.wall.side : 0,
      glass = p.surfing; // on the glass the head tilts with the slope
    S.wall.to((wall * 11 + glass * 9) * DEG, dt);
    S.side.to(-(wall + glass) * 0.05, dt);
    S.lean.to(state === 'ground' ? clamp(this.right / 9, -1, 1) * -1.5 * DEG : 0, dt);
    S.turn.to(clamp(this._turning * p.speed * 0.0022, -3.2 * DEG, 3.2 * DEG) * (state === 'ground' || state === 'slide' ? 1 : 0.5), dt); // lean into a turn like a cyclist
    let nod = 0,
      tilt = 0,
      up = 0;
    if (state === 'vault') {
      // lean over the supporting arm, look at the obstacle, rise off it
      const u = move.t,
        over = Math.sin(Math.PI * clamp(u * 1.05)) ** 1.3;
      tilt = -move.side * 6.5 * DEG * over;
      nod = (-5.5 * Math.sin(Math.PI * clamp(u * 1.5)) + 2.5 * smoothstep(0.55, 0.9, u)) * DEG;
      up = 0.05 * Math.sin(Math.PI * smoothstep(0.3, 1, u));
    } else if (state === 'mantle') {
      // look up at the edge, heave, then the head comes over it first
      const u = move.t,
        h = clamp(move.height / 2);
      tilt = move.side * (4 * Math.sin(TAU * clamp(u * 1.1)) * h) * DEG;
      nod = (5 * Math.sin(Math.PI * clamp(u * 2.2)) - 9 * Math.sin(Math.PI * smoothstep(0.35, 1, u))) * h * DEG;
      up = -0.05 * h * Math.sin(Math.PI * clamp(u * 2.4)) + 0.04 * Math.sin(Math.PI * smoothstep(0.45, 1, u));
    } else if (state === 'slide') {
      nod = 2.2 * DEG;
      tilt = 3.4 * DEG;
    } else if (state === 'climb') nod = 4 * DEG;
    let px = 0,
      pz = 0;
    if (rope) {
      // the body hangs from the right hand and follows it
      const dx = p.tether.x - p.pos.x,
        dy = p.tether.y - p.pos.y - 1.3,
        dz = p.tether.z - p.pos.z,
        d = Math.hypot(dx, dy, dz) || 1,
        s = Math.sin(p.yaw),
        c = Math.cos(p.yaw),
        side = (c * dx - s * dz) / d;
      tilt -= clamp(side, -0.9, 0.9) * 7 * DEG + 1.2 * DEG;
      px = side * 0.05;
      pz = 0.045;
      up += (dy / d) * 0.03;
    }
    const scripted = state === 'vault' || state === 'mantle';
    S.nod.to(nod, dt, scripted ? 2.4 : 1);
    S.pull.to(px, dt);
    S.lag.to(pz, dt);
    this._tilt = damp(this._tilt, tilt, scripted ? 20 : 7, dt);
    this._up = damp(this._up, up, 16, dt);
    // ---- kicks run out by themselves
    for (const q of ['dip', 'jolt', 'tuck', 'twist']) S[q].to(0, dt);
    // ---- rhythms: a figure of eight for every pair of steps, softer once the runner is fast
    const amp = g.amount * (state === 'wallrun' ? 0.7 : 1) * lerp(1, 0.62, smoothstep(5, 10.5, p.speed)),
      a = g.at,
      bounce = -Math.sin(TAU * a) - 0.22 * Math.sin(2 * TAU * a),
      sway = g.foot * Math.sin(Math.PI * a);
    let x = sway * 0.013 * amp,
      y = bounce * 0.021 * amp,
      z = 0,
      roll = -sway * 0.45 * DEG * amp,
      pitch = Math.cos(TAU * a) * 0.22 * DEG * amp,
      yaw = g.swing * 0.3 * DEG * amp;
    const calm = 1 - g.amount,
      b = Math.sin(this.breath),
      deep = lerp(1, 2.6, this.effort) * calm * (1 - this.wind);
    y += b * 0.0028 * deep;
    pitch += Math.sin(this.breath - 0.7) * 0.13 * DEG * deep;
    x += noise1(t * 0.31, 4) * 0.004 * calm;
    yaw += noise1(t * 0.23, 5) * 0.12 * DEG * calm;
    if (this.wind > 0.004) {
      // falling and flying: slow sway, and a flutter that you feel more than see
      const w = this.wind;
      x += noise1(t * 1.1, 21) * 0.022 * w;
      y += noise1(t * 1.3, 22) * 0.016 * w;
      roll += (noise1(t * 0.9, 23) * 1.1 + noise1(t * 11, 24) * 0.1 * w) * DEG * w;
      pitch += (noise1(t * 1.0, 25) * 0.55 + noise1(t * 13, 26) * 0.09 * w) * DEG * w;
    }
    if (this.slide > 0.004) {
      const w = this.slide * clamp(p.speed / 9) * (GRIP[p.surf] ?? 1);
      y += noise1(t * 19, 31) * 0.0036 * w;
      roll += noise1(t * 17, 32) * 0.16 * DEG * w;
      pitch += noise1(t * 21, 33) * 0.1 * DEG * w;
    }
    if (this.climb > 0.004) {
      // The body swings from arm to arm. The run-up has a clock of its own, so the changes are added up: reading the clock itself would tip the head whenever the hands take over
      const beat = p.climbing?.holding ? p.climbing.pulls : p.stateT * 4.2,
        step = beat - this._beat;
      this._beat = beat;
      if (Math.abs(step) < 12 * dt) this._swing += step;
      const reach = Math.sin(Math.PI * this._swing);
      roll += reach * 1.7 * DEG * this.climb;
      x += reach * 0.02 * this.climb;
    }
    if (this.hang > 0.004) {
      roll += Math.sin(t * 2.9) * 1.5 * DEG * this.hang;
      x += Math.sin(t * 2.9 - 0.5) * 0.022 * this.hang;
      y += noise1(t * 15, 41) * 0.0028 * this.hang * run;
    }
    if (this.under > 0.004) {
      roll += Math.sin(t * 1.1) * 3.5 * DEG * this.under;
      pitch += (9 + 2 * Math.sin(t * 0.8)) * DEG * this.under;
    }
    x += S.side.x + S.pull.x;
    y += S.dip.x + this._up;
    z += S.lag.x;
    return [x, y, z, roll + S.wall.x + S.lean.x + S.turn.x + S.twist.x + this._tilt, pitch + S.nod.x + S.jolt.x + S.tuck.x, yaw];
  }

  /** Speed opens the eyes a little. rush drives the streaks and the blur at the edge of the picture. */
  _speedEffects(dt, k) {
    const v = this.v3,
      fx = this.settings.speedFx === false ? 0 : Math.min(1, k);
    this.fov = this.settings.fov + clamp(this.s.wide.to(10 * clamp((v - 4) / 21) ** 1.2, dt), -4, 12) * k;
    this.rush = damp(this.rush, clamp((v - 11) / 13) * fx, v > 11 ? 5 : 8, dt);
  }
}
/** How much a surface shakes whoever slides over it. */
const GRIP = {
  gravel: 1.9,
  concrete: 1.15,
  membrane: 1,
  grate: 1.7,
  tile: 0.8,
  wood: 1,
  metal: 0.55,
  glass: 0.4,
  water: 0.6,
  cloth: 0.6,
  foliage: 1.2,
};
