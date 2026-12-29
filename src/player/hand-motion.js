// What the arms do. No clips, no keyframes: every state of the body has a pose, poses move with the stride and the fall, and hands that hold
// on to something are pinned to that spot in the world, so they stay put while the body goes past.
//
// Both arms are written as right arms in view space (metres; x right, y up, -z ahead) and the left one is mirrored at the very end.
// When an arm changes its mind, the difference between where it is and where it should be fades out like a spring (with the speed it had),
// so the new movement is never delayed and never starts with a jump.
// Pure JS: no three.js, no DOM.

import {
  clamp,
  lerp,
  damp,
  smoothstep,
  wrapPi,
  DEG,
  TAU,
  qMul,
  qRot,
  qConj,
  qAxis,
  qNorm,
  vadd,
  vsub,
  vmul,
  vlen,
  vnorm,
  vcross,
  vdot,
} from '../core/m.js';
import { noise1 } from '../core/rng.js';
import { Spring } from './camera.js';
import { SHAPES, aim } from './hand-pose.js';

const HALF_FOV = Math.tan(29 * DEG); // the arms have their own lens: 58 degrees
const REACH = 0.6; // how far from the eyes a hand can be
const SHOULDER = [0.185, -0.235, 0.03],
  POLE = [0.45, -1, 0.35];
const S = Object.fromEntries(Object.entries(SHAPES).map(([n, v]) => [n, v.flat()]));

// ---- poses ----------------------------------------------------------------------------------------------------------

/** p: wrist, q: palm, f: fingers (20 angles, see hand-pose.js), pin: 1 = belongs to the world, not to the body; pole: where the elbow wants to be. */
const pose = (p, fingers, back, f, more) => ({ p, q: aim(fingers, back), f, pin: 0, pole: POLE, ...more });
const mixF = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const mixQ = (a, b, t) => {
  const k = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qNorm(a.map((v, i) => v + (b[i] * k - v) * t));
};
/** Always a new object, so that callers may add to it. */
const mix = (a, b, t) =>
  t <= 0
    ? { ...a }
    : t >= 1
      ? { ...b }
      : {
          p: a.p.map((v, i) => lerp(v, b.p[i], t)),
          q: mixQ(a.q, b.q, t),
          f: mixF(a.f, b.f, t),
          pin: lerp(a.pin, b.pin, t),
          pole: a.pole.map((v, i) => lerp(v, b.pole[i], t)),
        };

const REST = pose([0.195, -0.232, -0.345], [-0.12, 0.1, -1], [0.62, 0.78, 0.05], S.easy);
const RUN = {
  front: pose([0.158, -0.152, -0.415], [-0.3, 0.6, -0.75], [0.72, 0.62, 0.32], mixF(S.easy, S.fist, 0.72)),
  back: pose([0.225, -0.318, -0.215], [-0.05, -0.05, -1], [0.9, 0.42, 0.05], mixF(S.easy, S.fist, 0.35)),
};
const AIR = {
  lead: pose([0.225, -0.118, -0.43], [0.02, 0.52, -0.86], [0.12, 0.88, 0.46], mixF(S.spread, S.easy, 0.3)),
  trail: pose([0.285, -0.165, -0.375], [0.22, 0.35, -0.9], [0.22, 0.92, 0.32], mixF(S.spread, S.easy, 0.45)),
  fall: pose([0.33, -0.06, -0.385], [0.42, 0.42, -0.8], [0.02, 0.9, 0.44], S.spread),
};
const BRACE = {
  down: pose([0.085, -0.185, -0.43], [-0.22, -0.2, -0.95], [0.1, 0.96, -0.22], S.claw),
  out: pose([0.3, -0.13, -0.385], [0.42, 0.25, -0.86], [0.05, 0.94, 0.33], S.spread),
};
const TUCK = pose([0.07, -0.165, -0.3], [-0.55, 0.72, -0.42], [0.55, 0.2, 0.8], mixF(S.easy, S.fist, 0.6));
const SLIDE = {
  floor: pose([0.262, -0.192, -0.4], [0.48, 0.02, -0.88], [0.18, 0.98, 0.1], S.flat),
  up: pose([0.215, -0.118, -0.425], [-0.05, 0.46, -0.88], [0.2, 0.86, 0.46], mixF(S.spread, S.easy, 0.4)),
};
const GLANCE = pose([0.072, -0.138, -0.322], [-0.62, 0.66, -0.42], [0.3, 0.1, 0.95], mixF(S.easy, S.flat, 0.45), { pole: [0.8, -1, 0.1] });

/** Points of the hand that touch things, in palm space. */
const PALM = [0.0, -0.016, -0.062],
  TIPS = [-0.006, -0.03, -0.158],
  GRIP = [0.0, -0.03, -0.085];

export class ArmMotion {
  constructor(player, bus, settings) {
    this.player = player;
    this.settings = settings;
    this.time = 0;
    this.zoom = 1;
    this.fresh = true;
    this.arms = [-1, 1].map((side) => ({
      side,
      mode: '',
      p: [...REST.p],
      q: [...REST.q],
      f: [...REST.f],
      pole: POLE,
      shoulder: SHOULDER,
      off: [0, 0, 0],
      offV: [0, 0, 0],
      rot: [0, 0, 0],
      rotV: [0, 0, 0],
      v: [0, 0, 0],
      w: [0, 0, 0],
      hz: 4,
      phase: '',
      goal: null,
      pin: 0,
      spot: null,
    }));
    this.left = this.arms[0];
    this.right = this.arms[1];
    this.t = { brace: 9, roll: 9, throw: 9, let: 9, look: 9, empty: 9, pulse: 9 }; // seconds since these last happened
    this.swayX = new Spring(1.5, 0.75);
    this.swayY = new Spring(1.5, 0.75);
    this.bob = new Spring(2.3, 0.5);
    this.kick = new Spring(3.0, 0.45);
    this.flick = new Spring(2.6, 0.55);
    this.level = 1;
    this.lamps = [1, 0, 0];
    this.gust = 0;
    this.gustAt = 0;
    this._yaw = player.yaw;
    this._pitch = player.pitch;
    this._listen(bus);
  }

  _listen(bus) {
    const p = this.player,
      on = (name, fn) => bus?.on(name, fn),
      now = (name) => {
        this.t[name] = 0;
      };
    on('land', (e) => {
      this.bob.kick(-0.014 - 0.004 * Math.min(e.impact, 13));
      if (e.hard) {
        now('brace');
        this.braceSide = -this.foot;
      }
    });
    on('roll', () => {
      now('roll');
      this.rollSide = -this.foot;
    });
    on('jump', (e) => {
      this.bob.kick(e.kind === 'spring' ? -0.1 : -0.03);
      this.leadSide = e.kind === 'wall' ? 1 : -this.foot;
      for (const a of this.arms) if (a.mode === 'air') this._begin(a, a.hz);
    });
    on('step', (e) => {
      this.foot = e.foot;
    });
    on('vault', (e) => this._findObstacle(e));
    on('mantle', (e) => this._findLedge(e));
    on('climb', () => {
      for (const a of this.arms) a.spot = null;
    });
    on('tether-fire', () => {
      now('throw');
    });
    on('tether-on', () => {
      this.kick.kick(0.075);
    });
    on('tether-off', () => {
      now('let');
      this.flick.kick(1);
    });
    on('tether-empty', () => {
      now('empty');
      this.kick.kick(0.03);
    });
    on('charges', (e) => {
      if (e.n > (this.charges ?? 0)) now('pulse');
      this.charges = e.n;
    });
    on('upgrade', () => now('look'));
    this.foot = 1;
    this.leadSide = 1;
    this.rollSide = 1;
    this.braceSide = 1;
    this.charges = p.charges;
  }

  // ---- where the world is -------------------------------------------------------------------------------------------

  /** World point -> view space of the arms, where the picture of the world camera and the picture of the arms line up. */
  _view(w) {
    const v = qRot(this.toView, vsub(w, this.eye));
    return [v[0] * this.zoom, v[1] * this.zoom, v[2]];
  }
  _dir(x, y, z) {
    return qRot(this.toView, [x, y, z]);
  }
  /** The same for one arm: mirrored for the left, and never further away than an arm can reach, but in the same direction. */
  _forArm(a, v) {
    const d = vlen(v),
      k = d > REACH ? REACH / d : 1;
    return [v[0] * a.side * k, v[1] * k, v[2] * k];
  }

  /** A hand on something: `touch` (a point of the palm, see above) lies on the world point w; fingers and back are world directions. */
  _hold(a, w, touch, fingers, back, f, pole = POLE) {
    const m = (d) => {
        const v = this._dir(...d);
        return [v[0] * a.side, v[1], v[2]];
      },
      q = aim(m(fingers), m(back));
    return { p: vsub(this._forArm(a, this._view(w)), qRot(q, touch)), q, f, pin: 1, pole };
  }

  /** A hand that pushes down should be seen doing it: it does not leave the picture at the bottom, but slides along the edge. */
  _inSight(h, low) {
    const [, y, z] = h.p,
      soft = (x, k) => (x + Math.sqrt(x * x + k * k)) / 2,
      under = soft(-low - y, 0.05);
    h.p[1] = y + under;
    h.p[2] = z - soft(z + 0.32, 0.06) * clamp(under / 0.1);
  }

  _ray(x, y, z, dx, dz, far) {
    const h = this.player.world?.raycast?.(x, y, z, dx, 0, dz, far);
    return h ? h.t : null;
  }
  _heading() {
    const { vel, yaw } = this.player,
      v = Math.hypot(vel.x, vel.z);
    return v > 1 ? [vel.x / v, vel.z / v] : [-Math.sin(yaw), -Math.cos(yaw)];
  }

  /** Where the hand comes down on the thing that is being vaulted. */
  _findObstacle(e) {
    const { pos } = this.player,
      [dx, dz] = this._heading(),
      top = pos.y + e.height,
      d = (this._ray(pos.x, top - 0.12, pos.z, dx, dz, 5) ?? 0.75) + 0.15,
      s = e.side * 0.17;
    this.vault = { at: [pos.x + dx * d - dz * s, top + 0.012, pos.z + dz * d + dx * s], dir: [dx, dz] };
  }
  /** Both hands go over the edge, a shoulder's width apart. */
  _findLedge(e) {
    const { pos, yaw } = this.player,
      f = [-Math.sin(yaw), -Math.cos(yaw)],
      top = pos.y + e.height,
      d = (this._ray(pos.x, top - 0.1, pos.z, f[0], f[1], 1.6) ?? 0.42) + 0.045;
    this.ledge = { dir: f, height: e.height };
    for (const a of this.arms) a.spot = [pos.x + f[0] * d - f[1] * a.side * 0.2, top + 0.008, pos.z + f[1] * d + f[0] * a.side * 0.2];
  }

  // ---- choosing -----------------------------------------------------------------------------------------------------

  _mode(a) {
    const { player: p, t } = this,
      right = a.side > 0;
    if (p.drowning > 0) return 'sink';
    if (right && p.tether.on) return 'tether';
    if (p.state === 'vault') return a.side === p.move.side ? 'plant' : 'air';
    if (p.state === 'mantle') return 'mantle';
    if (p.state === 'climb') return 'climb';
    if (p.state === 'zip') return 'zip';
    if (p.state === 'wallrun' && p.wall) return a.side === p.wall.side ? 'trail' : 'air';
    if (right && t.throw < 0.3) return 'throw';
    if (p.surfing) return a.side === p.surfing ? 'floor' : 'balance'; // one hand trails over the glass
    if (p.state === 'slide') return right ? 'balance' : 'floor';
    if (p.state === 'air') return 'air';
    if (t.roll < 0.46) return 'roll';
    if (t.brace < 0.44) return 'brace';
    if (right && t.look < LOOK) return 'look';
    return 'run';
  }

  /** How quickly an arm gets into each mode, in Hz. */
  static HZ = {
    tether: 5.5,
    throw: 6.5,
    plant: 7,
    mantle: 8,
    climb: 6,
    zip: 4.5,
    trail: 3.2,
    roll: 4,
    brace: 5,
    floor: 3,
    balance: 2.6,
    air: 2.2,
    run: 2.0,
    look: 1.5,
    sink: 0.9,
  };

  _target(a) {
    const { player: p, gait: g, t } = this,
      { vel, move } = p,
      ctx = this,
      sideways = [-Math.cos(p.yaw), 0, Math.sin(p.yaw)];
    switch (a.mode) {
      case 'run': {
        const w = a.side * g.swing,
          u = clamp(0.5 + 0.5 * w),
          fast = smoothstep(2.0, 8.8, p.speed),
          swing = mix(RUN.back, RUN.front, u);
        swing.p = [swing.p[0], swing.p[1] + 0.03 * Math.sin(Math.PI * u) * (1 - 0.4 * fast), swing.p[2]]; // the hand travels on an arc
        const out = mix(REST, swing, g.amount * lerp(0.42, 1, fast)),
          b = Math.sin(this.rig.breath + a.side * 0.35);
        out.p = [out.p[0], out.p[1] + b * 0.0042 * (1 - g.amount) * (1 + this.rig.effort), out.p[2]];
        return out;
      }
      case 'air': {
        const down = smoothstep(7, 17, -vel.y),
          lead = a.side === this.leadSide,
          out = mix(lead ? AIR.lead : AIR.trail, AIR.fall, down),
          lift = clamp(-vel.y * 0.0085, -0.065, 0.075),
          wing = noise1(this.time * 2.1, a.side + 5) * down;
        out.p = [out.p[0] + 0.03 * wing, out.p[1] + lift + 0.035 * noise1(this.time * 1.7, a.side + 9) * down, out.p[2] + 0.02 * wing];
        out.q = qMul(qAxis(0, 0, 1, 12 * wing * DEG), out.q);
        return out;
      }
      case 'plant': {
        const hold = this._hold(a, this.vault.at, PALM, [this.vault.dir[0], 0.1, this.vault.dir[1]], [0, 1, 0], S.flat);
        this._inSight(hold, 0.215);
        return mix(hold, AIR.trail, smoothstep(0.6, 0.95, move.t));
      }
      case 'mantle': {
        const u = move.t,
          l = this.ledge,
          hold = this._hold(
            a,
            a.spot,
            PALM,
            [l.dir[0], lerp(0.45, 0.08, smoothstep(0.1, 0.5, u)), l.dir[1]],
            [-l.dir[0] * 0.4, 1, -l.dir[1] * 0.4],
            mixF(S.hook, S.flat, smoothstep(0.2, 0.5, u)),
          );
        this._inSight(hold, 0.2);
        return mix(hold, REST, smoothstep(0.72, 1, u));
      }
      case 'climb':
        return this._climb(a);
      case 'zip': {
        const v = Math.hypot(vel.x, vel.y, vel.z) || 1,
          d = [vel.x / v, vel.y / v, vel.z / v],
          ahead = a.side > 0 ? 0.62 : 0.47,
          [x, y, z] = this.rig.feet,
          w = vadd([x, y + 2.05, z], vmul(d, ahead)),
          out = vmul(sideways, -a.side);
        const h = this._hold(a, w, GRIP, vadd([0, 1, 0], vmul(out, -0.35)), vadd(out, vmul(d, -0.12)), S.grip, [1, -0.3, 0]);
        h.p[1] = clamp(h.p[1], 0.05, 0.178);
        h.shoulder = [0.335, -0.255, -0.235];
        return h; // arms long and a little further out than real ones: the city should fill the picture, not the coat
      }
      case 'trail': {
        // fingertips along the wall, bouncing a little with every step
        const n = p.wall,
          up = Math.sin(TAU * g.at) * 0.012,
          gap = this.gap,
          s = Math.sin(p.yaw),
          c = Math.cos(p.yaw),
          along = vnorm([-s - n.nx * (-s * n.nx - c * n.nz), 0, -c - n.nz * (-s * n.nx - c * n.nz)]);
        const w = [this.eye[0] - n.nx * gap + along[0] * 0.46, this.eye[1] - 0.085 + up, this.eye[2] - n.nz * gap + along[2] * 0.46];
        return this._hold(
          a,
          w,
          TIPS,
          vadd(vadd(vmul(along, 0.62), [0, 0.62, 0]), [-n.nx * 0.46, 0, -n.nz * 0.46]),
          vadd([n.nx * 0.86, 0.18, n.nz * 0.86], vmul(along, -0.45)),
          S.trail,
        );
      }
      case 'tether':
      case 'throw': {
        const to = a.mode === 'tether' ? [p.tether.x, p.tether.y, p.tether.z] : [p.aim.x, p.aim.y, p.aim.z],
          v = this._view(to),
          d = vnorm([v[0], v[1], Math.min(v[2], -Math.hypot(v[0], v[1]) * 0.55)]),
          pull = a.mode === 'tether' ? smoothstep(0.05, 0.35, p.tether.t) : 0;
        const side = vnorm(vcross(d, [0, 1, 0])),
          up = vcross(side, d),
          shake = pull * 0.0016,
          k = this.kick.x;
        const from = [0.15, -0.15, -0.035],
          at = vadd(vadd(from, vmul(d, 0.475 + 0.02 * pull - k)), [
            noise1(this.time * 17, 3) * shake,
            noise1(this.time * 19, 4) * shake + k * 0.35,
            0,
          ]);
        const spread = pose(
          at,
          vadd(vmul(up, 0.8), vmul(d, 0.6)),
          vadd(vadd(vmul(d, -0.74), vmul(up, 0.62)), vmul(side, 0.22)),
          mixF(S.throw, S.claw, pull * 0.75),
          { pin: 1, pole: [0.75, -1, 0.2] },
        );
        return spread;
      }
      case 'floor':
        return SLIDE.floor;
      case 'balance':
        return SLIDE.up;
      case 'roll': {
        const u = clamp(t.roll / 0.46),
          first = a.side === this.rollSide,
          out = mix(first ? BRACE.down : TUCK, mix(TUCK, REST, 0.35), smoothstep(0.15, 0.75, u));
        return out;
      }
      case 'brace':
        return a.side === this.braceSide ? BRACE.down : BRACE.out;
      case 'look': {
        const u = t.look / LOOK,
          turn = Math.sin(clamp((u - 0.12) / 0.72) * TAU) * 13 * DEG;
        return {
          ...GLANCE,
          q: qMul(qAxis(-0.55, 0.8, 0.2, turn), GLANCE.q),
          p: vadd(GLANCE.p, [0.006 * Math.sin(u * 9), 0.006 * Math.sin(u * 7), 0]),
        };
      }
      case 'sink': {
        const w = Math.sin(this.time * 1.9 + a.side);
        return pose([0.3 + 0.03 * w, -0.06 + 0.04 * w, -0.4], [0.35, 0.55, -0.75], [0.0, 0.8, 0.6], S.spread);
      }
      default:
        return REST;
    }
  }

  /** The hands take turns: one holds on to its spot while the body goes past it, the other is already on its way to the next. */
  _climb(a) {
    const p = this.player,
      c = p.climbing,
      f = c ? [-c.nx, -c.nz] : [-Math.sin(p.yaw), -Math.cos(p.yaw)],
      beat = c?.holding ? c.pulls : p.stateT / 0.17,
      n = Math.floor(beat),
      mine = (n & 1) === (a.side > 0 ? 0 : 1),
      down = c?.holding && p.vel.y < -0.5,
      [first, last] = down ? [-0.24, 0.46] : [0.46, -0.24]; // height of a hold above the eyes when the hand takes it and when it lets go
    const at = (up, off) => [
      this.eye[0] + f[0] * (a.wall - off) - f[1] * a.side * 0.16,
      this.eye[1] + up,
      this.eye[2] + f[1] * (a.wall - off) + f[0] * a.side * 0.16,
    ];
    if (a.beat !== n || !a.spot) {
      a.beat = n;
      a.wall = this._ray(this.eye[0], this.eye[1], this.eye[2], f[0], f[1], 1.2) ?? 0.42;
      a.spot = at(mine ? first : last, 0);
      this._begin(a, mine ? 9 : 7);
    }
    const u = beat - n,
      off = 0.13 * Math.sin(Math.PI * u) * clamp(Math.hypot(p.vel.x, p.vel.y, p.vel.z) * 0.8), // a hand on its way lifts off the wall; one at rest lies on it
      spot = mine ? a.spot : at(lerp(last, first, smoothstep(0, 0.9, u)), off);
    const h = this._hold(a, spot, PALM, [f[0] * 0.25, 1, f[1] * 0.25], [-f[0], 0.25, -f[1]], S.claw, [0.8, -1, 0.25]);
    h.p[1] = Math.min(h.p[1], 0.1); // no higher than the arm can follow, or the end of the sleeve would show
    h.shoulder = [0.3, -0.4, 0];
    return h;
  }

  // ---- blending -----------------------------------------------------------------------------------------------------

  /**
   * From now on follow a new target. The step where that happens simply carries on as before; from the next one on, when it is known how fast
   * the new target itself moves, the gap closes like a spring.
   */
  _begin(a, hz) {
    a.hz = hz;
    a.phase = 'leap';
  }

  _blend(a, target, dt) {
    if (this.fresh) {
      a.phase = '';
      a.off = [0, 0, 0];
      a.offV = [0, 0, 0];
      a.rot = [0, 0, 0];
      a.rotV = [0, 0, 0];
      a.f = [...target.f];
      a.v = [0, 0, 0];
      a.w = [0, 0, 0];
      a.p = target.p;
      a.q = target.q;
    }
    if (dt > 0) {
      if (a.phase === 'leap') {
        a.off = vsub(vadd(a.p, vmul(a.v, Math.min(dt, 0.025))), target.p); // on slow computers a whole picture of the old swing would be far too much
        a.rot = rotationVector(qMul(qMul(turned(vmul(a.w, dt)), a.q), qConj(target.q)));
        a.phase = 'land';
      } else {
        if (a.phase === 'land') {
          a.offV = vsub(a.v, vmul(vsub(target.p, a.goal.p), 1 / dt));
          a.rotV = vsub(a.w, vmul(rotationVector(qMul(target.q, qConj(a.goal.q))), 1 / dt));
          a.phase = '';
        }
        const w = a.hz * TAU,
          e = Math.exp(-w * dt),
          settle = (x, v) => {
            for (let i = 0; i < 3; i++) {
              const c = v[i] + w * x[i];
              x[i] = (x[i] + c * dt) * e;
              v[i] = (v[i] - w * c * dt) * e;
            }
          };
        settle(a.off, a.offV);
        settle(a.rot, a.rotV);
      }
      const p = vadd(target.p, a.off),
        q = qNorm(qMul(turned(a.rot), target.q));
      a.v = vmul(vsub(p, a.p), 1 / dt);
      a.w = vmul(rotationVector(qMul(q, qConj(a.q))), 1 / dt);
      a.p = p;
      a.q = q;
    }
    a.goal = target;
    a.pole = a.pole.map((v, i) => damp(v, target.pole[i], 9, dt));
    for (let i = 0; i < 20; i++) a.f[i] = damp(a.f[i], target.f[i], (a.hz * 4 + 7) * (1.1 - 0.09 * (i >> 2)), dt); // fingers follow one after another
  }

  /** What the body does to an arm that is not holding on to anything: the look leaves it behind, landings shake it. */
  _carry(a, out, loose) {
    if (loose <= 0) return out;
    const k = loose * (0.35 + 0.65 * (this.settings.motion ?? 1)),
      dip = this.player.pitch * -0.3 * loose,
      c = Math.cos(dip),
      s = Math.sin(dip),
      [x, y, z] = out.p;
    const f = this.flick.x * (a.side > 0 ? 1 : 0),
      turn = qMul(qAxis(1, 0, 0, dip + (f * 0.55 - this.bob.x * 1.6) * k), qAxis(0, 0, 1, -this.swayX.x * 1.6 * a.side * k));
    return {
      ...out,
      p: [x + this.swayX.x * a.side * k + 0.03 * f, y * c - z * s + (this.bob.x + this.swayY.x) * k + 0.035 * f, y * s + z * c + 0.02 * f],
      q: qMul(turn, out.q),
    };
  }

  update(dt, rig, weather) {
    const p = this.player,
      { vel } = p;
    this.time += dt;
    for (const k in this.t) this.t[k] += dt;
    if (rig.cuts !== this.cuts) {
      this.cuts = rig.cuts;
      this.fresh = true;
    }
    this.rig = rig;
    this.gait = rig.gait;
    this.eye = rig.pos;
    this.toView = qConj(rig.quat);
    this.zoom = HALF_FOV / Math.tan((rig.fov * DEG) / 2);
    const yaw = wrapPi(p.yaw - this._yaw),
      pitch = p.pitch - this._pitch;
    this._yaw = p.yaw;
    this._pitch = p.pitch;
    this.swayX.to(dt > 0 ? clamp((yaw / dt) * 0.0085, -0.045, 0.045) : 0, dt);
    this.swayY.to(dt > 0 ? clamp((pitch / dt) * -0.007, -0.035, 0.035) : 0, dt);
    for (const s of [this.bob, this.kick, this.flick]) s.to(0, dt);
    if (p.state === 'wallrun' && p.wall) {
      const { nx, nz } = p.wall;
      this.gap = damp(this.gap ?? 0.42, clamp(this._ray(this.eye[0], this.eye[1] - 0.1, this.eye[2], -nx, -nz, 1) ?? 0.42, 0.25, 0.7), 20, dt);
    }
    for (const a of this.arms) {
      const mode = this._mode(a);
      if (mode !== a.mode) {
        a.mode = mode;
        this._begin(a, ArmMotion.HZ[mode]);
      }
      const target = this._target(a);
      this._blend(a, target, dt);
      a.pin = this.fresh ? target.pin : damp(a.pin, target.pin, 12, dt);
      const out = this._carry(a, a, 1 - a.pin);
      a.shoulder = a.shoulder.map((v, i) => damp(v, (target.shoulder ?? SHOULDER)[i], 9, dt));
      a.out = {
        p: out.p,
        q: out.q,
        f: a.f,
        pole: a.pole,
        shoulder: [
          a.shoulder[0],
          a.shoulder[1] + this.bob.x * 0.5,
          a.shoulder[2] - (a.mode === 'run' ? 0.03 * a.side * this.gait.swing * this.gait.amount : 0),
        ],
      };
    }
    this.fresh = false;
    this._glow(dt);
    this._cloth(dt, Math.hypot(vel.x, vel.y, vel.z), weather);
  }

  /** The lens: warm when there is a charge, bright while it pulls, an ember when it is empty. */
  _glow(dt) {
    const { player: p, t } = this,
      pull = p.tether.on,
      flutter = pull ? 0.16 * noise1(this.time * 23, 2) : 0,
      fail = t.empty < 0.4 ? (Math.sin(t.empty * 60) > 0 ? 0.5 : 0) : 0;
    const want = pull ? 2.1 : p.charges > 0 ? 1 : 0.07;
    this.level = damp(this.level, want, want > this.level ? 16 : 5, dt);
    this.glow = Math.max(0, this.level + flutter + fail + 1.5 * Math.exp(-t.pulse * 5) * (t.pulse < 2 ? 1 : 0));
    for (let i = 0; i < 3; i++) {
      const shown = t.look < LOOK ? (t.look > 0.55 + i * 0.36 && p.maxCharges > i ? 1 : 0) : p.charges > i ? 1 : 0,
        just = t.look < LOOK ? 1.8 * Math.exp(-Math.max(0, t.look - 0.55 - i * 0.36) * 7) * shown : 0;
      this.lamps[i] = damp(this.lamps[i], (shown + just) * (p.maxCharges > i ? 1 : 0), 14, dt);
    }
  }

  /** Wind in the sleeves: amplitude in metres and how far the wave has run. */
  _cloth(dt, speed, weather) {
    const p = this.player,
      blow = Math.hypot(weather?.wx ?? 0, weather?.wz ?? 0),
      flying = p.state === 'air' || p.state === 'zip',
      v = flying ? speed : speed * 0.55,
      want = 0.0003 * smoothstep(1, 9, blow) + 0.0024 * smoothstep(8, 30, v);
    this.gust = damp(this.gust, want, 4, dt);
    this.gustAt = (this.gustAt + dt * (14 + 2.2 * Math.min(v, 28))) % (TAU * 100);
  }
}
const LOOK = 2.7;

/** Rotation vectors: axis times angle. */
const turned = (r) => {
  const l = vlen(r);
  return l > 1e-9 ? qAxis(r[0] / l, r[1] / l, r[2] / l, l) : [0, 0, 0, 1];
};
const rotationVector = (q) => {
  const w = q[3] < 0 ? -1 : 1,
    s = Math.hypot(q[0], q[1], q[2]),
    a = 2 * Math.atan2(s, q[3] * w);
  return s < 1e-9 ? [0, 0, 0] : [0, 1, 2].map((i) => (q[i] * w * a) / s);
};
