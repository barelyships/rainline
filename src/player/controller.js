// The player's body: first-person parkour, simulated at a fixed 120 Hz.
//
// One state runs at a time: ground, air, slide, wallrun, climb, mantle, vault or zip. The tether is not a state but a force on top of `air`.
// Every step does the same things in the same order:
//   1. read the input into a wish: where do the feet want to go
//   2. let springs and updrafts take the body, let the glove throw its tether
//   3. run the current state, which moves the body and decides what comes next
//   4. bookkeeping for everyone else: water, eye height, footsteps, flow, aim
//
// The simulation is deterministic and self-contained. The same state and input always give the same result, and save() / load() capture
// everything, which is what lets the autopilot play by trying out futures on the real thing.

import { clamp, DEG, qRot } from '../core/m.js';
import { F } from '../world/kit.js';
import { Contacts, WALKABLE } from '../world/collision.js';

/**
 * Every number that shapes how moving feels: metres, seconds, m/s, m/s2.
 * docs/ARCHITECTURE.md (section 3) promises the results to level designers and tests/movement.test.mjs measures them, so tune with both open.
 */
export const MOVE = {
  // body
  radius: 0.35,
  height: 1.8,
  lowHeight: 0.95,
  eye: 1.66,
  lowEye: 0.76,
  tuckEye: 1.3,
  eyeSpring: 19,
  eyeSlack: 0.55, // how far the eye may lag behind the feet on steps

  // running
  run: 8.8,
  flowRun: 10.5, // top speed, and top speed after six seconds of unbroken flow
  sprint: 1.9,
  sprintUp: 7, // what holding the sprint key adds to both, and how fast it gets there
  strafe: 0.8,
  backpedal: 0.62,
  crawl: 3,
  stumbleRun: 5,
  startAccel: 32,
  buildUp: 4.5, // strong first steps, then an exponential approach to the top speed
  brake: 48,
  stop: 22,
  turnRate: 14,
  maxTurn: 11, // the velocity swings round to the wish instead of drifting there: no ice
  cornering: 2.6, // speed lost per second in sharp turns
  glide: 1.1, // how fast speed above the top speed fades (1/s); low, so that chained moves pay off
  stepUp: 0.43,
  snapDown: 0.43,
  lip: 0.24, // how far the centre of the body may hang over an edge
  cornerSlip: 0.3, // a body that clips a corner by less than this slides round it and keeps its speed

  // jumping and falling
  gravity: 19.07,
  jump: 7.436, // 1.45 m high, 0.78 s long
  jumpCut: 1.7, // extra gravity while rising with the jump key released
  coyote: 0.12,
  jumpBuffer: 0.15,
  airAccel: 24,
  airBrake: 15,
  airRun: 7.5,
  airStep: 0.3, // feet that clip an edge by less than this are lifted over it
  terminal: 40,
  topSpeed: 44,
  hardLanding: 11.2,
  stumble: 0.35,
  rollWindow: 0.3,
  rollTime: 0.42,

  // vaulting
  vaultSpeed: 4.2,
  vaultMax: 1.38,
  vaultDepth: 1.55,
  vaultJump: 7.1,
  vaultTopSpeed: 15,
  vaultGravity: 8,
  catchRise: 0.95,
  catchFall: 9, // falling short of a roof by less than this, and no faster, is still a vault; otherwise it costs a pull-up

  // ledges and walls
  reach: 0.8,
  ledgeMin: 0.3,
  ledgeMax: 2.4,
  ledgeFall: 17,
  mantleExit: 6,
  cornice: 1.2, // a lip that sticks out up to this far past the body can still be grabbed from below
  climbRise: 1.72,
  climbGravity: 12,
  climbSpeed: 2.5,
  easyLedge: 1.7,
  // the run carries a body up the first 1.72 m of a wall; from there the glove holds on. grip: seconds of climbing between two rests, about 15 m
  grip: 5,
  gripUp: 3.1,
  gripSide: 2.6,
  gripDown: 4.4,
  gripSprint: 1.35,
  gripHang: 0.3,
  gripCatch: 16,
  gripLeap: 8.4,
  gripSlip: 3.4,
  armPull: 0.8, // how far one pull of an arm carries
  squarely: 0.82, // cosine of the widest angle at which hitting a wall counts as running straight at it
  wallReach: 0.55,
  wallGap: 0.06,
  wallrunSpeed: 8.8,
  wallrunMin: 4.5,
  wallrunTime: 1.36,
  wallrunRise: 2.2,
  wallrunGravity: 4,
  roundWall: 2,
  wallJump: 6.9,
  wallJumpAngle: 45 * DEG,
  wallTiring: 0.93,
  wallJumpHold: 0.8,

  // hopping: as long as the jump key is held the feet only kiss the ground, and nothing is lost. Strafing without running forward, while the view turns
  // into it, gains speed: the push stops at a small speed in the wished direction, and turning keeps that direction fresh
  hopCap: 0.9,
  hopPush: 46,
  hopTop: 23,
  hopFade: 6,

  // surfing on steep glass (F.SURF): no friction. Gravity pulls down the slope, leaning into it holds you up there; swing and grip are in 1/s
  surfHold: 0.2,
  surfCling: 26,
  surfSwing: 5,
  surfGrip: 2.7,
  surfOut: 11,
  surfEase: 0.5,
  surfPush: 3.2,
  surfCruise: 17,
  surfDrag: 0.006,
  surfKeep: 0.85,
  surfEdge: 1,
  surfPop: 4.8,
  surfPopUp: 5.4,
  surfLock: 0.3,

  // sliding
  slideMin: 3.4,
  slideBoost: 1.4,
  slideBoostCap: 12.5,
  slideRest: 1,
  slideFriction: 2.6,
  slideDrag: 0.1,
  slideWater: 0.7, // on a flooded roof a slide carries further
  slideTurn: 2,
  slipperyPush: 5,
  slideJump: 1.3,
  slideJumpCap: 11.8, // leaving a slide with a jump turns it into a long jump

  // tether
  pull: 36,
  pullGravity: 0.35,
  pullCap: 27,
  tetherTime: 2.4,
  arrive: 2.2,
  chest: 1.3,
  arriveMax: 11.5, // m/s over the ground after arriving at a hook; letting go early has no such limit
  passing: 9, // flying past a hook at up to this distance also counts as arriving
  arriveSpeed: 8.5,
  arriveSlope: 1.9, // near the point the top speed drops to 8.5 + 1.9 per metre: hold on to arrive in control, let go early to keep it all
  edgeAbove: 4,
  edgeClear: 0.3, // a grip up to this far below a roof edge pulls the feet to just above that edge
  rideTime: 14,
  dangle: 2.4, // on a train or a drone you may hang on for this long, at this distance below the grip
  sideDrag: 0.9,
  tetherSteer: 14,
  releaseBoost: 2.5,
  boostAfter: 0.25,
  tetherBuffer: 0.18,
  minThrow: 3,

  // things in the world
  hang: 2.05,
  zipGrab: 1.3,
  zipMin: 12,
  zipMax: 20,
  zipLock: 0.5,
  zipSwing: 9,
  zipLegs: 0.7,
  zipEnd: 8,
  springGravity: 16, // a little less gravity under a spring launch: 12 m/s throws you 4.5 m up
  floatGravity: 0.45,
  floatTime: 1.1,
  waterline: -0.6,
  drownTime: 1,
  shove: 7, // how hard a train pushes aside whoever stands in its way
  boarding: 9, // landing on a train roof you slide no faster than this, however badly the jump was timed
};

const STATES = ['ground', 'air', 'slide', 'wallrun', 'climb', 'mantle', 'vault', 'zip'];
const KINDS = ['none', 'over', 'onto', 'ledge'];
const UP = [0, 1, 0];
const HOP = 0.16; // longest distance moved between two collision checks: less than half a body radius
const FEELERS = [0.32, 0.435, 0.8, 1.2]; // heights at which to feel for something to vault; the first one only in the air
const NEAR_MISS = nearMissPattern();
const STILL = [0, 0, 0];

const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
const tick = (t, dt) => (t > dt ? t - dt : 0);
const length2 = (x, z) => Math.sqrt(x * x + z * z);
const length3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
/** Cubic from a to b that starts with slope va and ends with slope vb, u = 0..1. */
const hermite = (a, b, va, vb, u) => {
  const v = u - 1;
  return a * (1 + 2 * u) * v * v + va * u * v * v + b * u * u * (3 - 2 * u) + vb * u * u * v;
};

export class Player {
  constructor(world, kit, bus) {
    this.world = world;
    this.kit = kit;
    this.bus = bus;
    this.muted = false; // rollouts switch the events off

    // What the rest of the game reads; see docs/ARCHITECTURE.md, section 6.
    this.yaw = 0;
    this.pitch = 0;
    this.pos = vec();
    this.prev = vec();
    this.vel = vec();
    this.speed = 0;
    this.eyeH = MOVE.eye;
    this.state = 'air';
    this.stateT = 0;
    this.move = { t: 0, kind: 'none', height: 0, side: 1 };
    this.grounded = false;
    this.surf = 'concrete';
    this.wall = null;
    this.stride = 0;
    this.flow = 0;
    this.tether = { on: false, x: 0, y: 0, z: 0, t: 0, len: 0, node: null };
    this.charges = 1;
    this.maxCharges = 1;
    this.range = 45;
    this.aim = { ok: false, x: 0, y: 0, z: 0, dist: 0, node: null, surf: '' };
    this.drowning = 0; // 0..1 while the water closes overhead
    this._climbing = { grip: 1, holding: false, pulls: 0, nx: 0, nz: 0 };
    this.autoHop = false; // true: holding the jump key is enough to keep hopping; otherwise it has to be pressed in time. The game sets it from the settings
    this.movers = null; // solid things that move, from game/traffic.js: [{p, h, v, spin, car: {dir}}], updated in place

    // Private simulation state. Only numbers, and all of it in one place, so that save() cannot forget anything.
    this._s = {
      // timers that count down
      jumpBuffer: 0,
      tetherBuffer: 0,
      coyote: 0,
      vaultCoyote: 0,
      wallCoyote: 0,
      stumble: 0,
      roll: 0,
      float: 0,
      steerLock: 0,
      slideRest: 0,
      zipLock: 0,
      springLock: 0,
      slideAge: 9, // seconds since slide was last held
      pushing: 0, // seconds spent leaning on something without getting anywhere
      low: 0, // 1 while the body is folded: sliding, rolling, or no headroom
      hopping: 0,
      cut: 0,
      sprung: 0, // rising from a jump; its key was let go; rising from a springboard
      ground: -1,
      gx: 0,
      gy: 1,
      gz: 0, // collider underfoot and its normal
      climbFrom: 0,
      fresh: 0, // height the climb allowance counts from; fresh = the tether or an updraft has earned a new one
      wallJumps: 0, // wall jumps since the feet last touched ground: each one gives a little less
      lockId: -1,
      lockX: 0,
      lockZ: 0,
      lockD: 0, // the wall that cannot be used again yet
      wallX: 0,
      wallZ: 0,
      wallSide: 0,
      wallId: -1,
      wallStride: 0, // the wall in use: normal, side, collider
      grip: MOVE.grip,
      gripping: 0,
      slip: 0, // seconds of climbing left; past the run-up; how long the hands have been sliding off
      faceX: 0,
      faceZ: 0, // steep face that the body slid along in the last step
      stance: MOVE.eye,
      stanceV: 0,
      eyeShift: 0,
      eyeV: 0,
      climbV: 0,
      bodyV: 0,
      footY: 0,
      foot: 1,
      // scripted moves (vault, mantle): a path along (dx, dz) from (sx, sy, sz)
      t: 0,
      riseT: 0,
      crestT: 0,
      goT: 0,
      endT: 0,
      sx: 0,
      sy: 0,
      sz: 0,
      dx: 0,
      dz: 0,
      dist: 0,
      v0: 0,
      v1: 0,
      up0: 0,
      up1: 0,
      top: 0,
      hop: 0,
      entry: 0, // speed carried into a wall, so that a mantle can give some of it back
      node: -1,
      aimNode: -1,
      aimId: -1,
      aimRay: 0,
      ropeX: 0,
      ropeY: 0,
      ropeZ: 0,
      snagged: 0, // what the rope is bent around, and for how long
      lift: 0, // how far above the grabbed point the pull is aimed
      zip: -1,
      zipLast: -1,
      zipAt: 0,
      zipV: 0,
      offX: 0,
      offY: 0,
      offZ: 0,
      offVX: 0,
      offVY: 0,
      offVZ: 0, // place on the cable, and the swing in under it
      hops: 0,
      hopKey: 0, // landings in a row that turned into jumps; is the jump key still held since the last one
      surfT: 0,
      surfX: 0,
      surfY: 1,
      surfZ: 0,
      surfPX: 0,
      surfPY: 1,
      surfPZ: 0,
      surfRim: 9,
      surfSide: 0,
      surfOn: 0,
      surfLock: 0, // the glass touched last: how long that still counts, its normal, which side it is on
      draft: -1,
      mover: -1, // the updraft and the train roof in use
      safeX: 0,
      safeY: 0,
      safeZ: 0,
      safeYaw: 0,
      safeT: 0,
      toldCharges: 1,
      toldMax: 1,
      tick: 0,
    };

    this._input = null;
    this._wish = { x: 0, z: 0, mag: 0, ahead: 0, fx: 0, fz: -1 }; // desired direction, and where the body faces
    this._look = vec(0, 0, -1);
    this._bump = { into: 0, nx: 0, ny: 0, nz: 0, tilt: 0, id: -1 }; // hardest contact of this step; tilt = how far the face leans back
    this._squeezed = false; // a ceiling is in the way
    this._ledge = { x: 0, y: 0, z: 0, dx: 0, dz: 0, dist: 0, id: -1 };
    this._obstacle = { dist: 0, top: 0, depth: 0 };
    this._vaultIn = Infinity; // seconds until the vault ahead starts
    this._floor = { y: 0, nx: 0, ny: 1, nz: 0, id: -1, firm: true };
    this._touch = new Contacts();
    this._near = new Contacts();
    this._room = new Contacts();
    this._hit = {};
    this._wallView = { side: 1, nx: 0, nz: 0, surf: 'concrete' };
    this._zips = kit.ziplines.map(measureZipline);
    this._saved = [this.pos, this.prev, this.vel, this.move, this.tether, this.aim, this._s].map((part) => ({ part, keys: numericKeys(part) }));

    const spawn = kit.spawns[0];
    this.teleport(...(spawn?.p ?? [0, 60, 0]), spawn?.yaw ?? 0);
  }

  /** Puts the body somewhere, at rest, with everything recharged. */
  teleport(x, y, z, yaw = this.yaw) {
    const s = this._s,
      { pos, vel } = this;
    this._letGo();
    pos.x = x;
    pos.y = y;
    pos.z = z;
    vel.x = vel.y = vel.z = 0;
    this.yaw = yaw;
    this.speed = 0;
    this.flow = 0;
    this.drowning = 0;
    for (const k of [
      'jumpBuffer',
      'tetherBuffer',
      'coyote',
      'vaultCoyote',
      'wallCoyote',
      'stumble',
      'roll',
      'steerLock',
      'low',
      'stanceV',
      'eyeShift',
      'eyeV',
      'climbV',
      'bodyV',
      'entry',
      'safeT',
      'fresh',
    ])
      s[k] = 0;
    s.mover = -1; // or the train that was left behind would still lend its speed
    s.climbFrom = y;
    s.safeX = x;
    s.safeY = y;
    s.safeZ = z;
    s.safeYaw = yaw;
    this._recharge();
    this._enter('air');
    if (this._support(x, y, z, MOVE.radius, MOVE.stepUp, MOVE.stepUp, MOVE.lip, this._floor)) {
      pos.y = this._floor.y;
      this._standOn(this._floor);
      this._enter('ground');
    }
    this.prev.x = pos.x;
    this.prev.y = pos.y;
    this.prev.z = pos.z;
    this.eyeH = s.stance = MOVE.eye;
    s.footY = pos.y;
  }

  /** Back to the last safe roof: after the water closed, or because the player asked. */
  respawn() {
    const s = this._s;
    this.teleport(s.safeX, s.safeY, s.safeZ, s.safeYaw);
    this.pitch = 0;
    this._emit('respawn', { x: this.pos.x, y: this.pos.y, z: this.pos.z });
  }

  /** Height of the body right now: less while it slides, rolls or crouches. */
  get height() {
    return this._s.low ? MOVE.lowHeight : MOVE.height;
  }

  get sprinting() {
    return !!this._input?.sprint && this.speed > 4;
  }

  /** The velocity of the train whose roof somebody stands on, else null: `vel` is only what the legs add to it. */
  get carried() {
    return this.movers?.[this._s.mover]?.v ?? null;
  }

  /** Holding on to a wall: null, or how much grip is left (0..1), how many pulls it has been, and the wall's normal. */
  get climbing() {
    const s = this._s,
      c = this._climbing;
    if (this.state !== 'climb') return null;
    c.grip = clamp(s.grip / MOVE.grip);
    c.holding = s.gripping > 0;
    c.pulls = s.wallStride;
    c.nx = s.wallX;
    c.nz = s.wallZ;
    return c;
  }

  /** Strength left for climbing, 0..1, whether on a wall or not. */
  get grip() {
    return clamp(this._s.grip / MOVE.grip);
  }

  /** Hops in a row, and which side the glass is on while surfing: -1 left, 1 right, 0 not surfing. */
  get hops() {
    return this._s.hops;
  }
  get surfing() {
    return this._s.surfOn ? this._s.surfSide : 0;
  }

  /** Still catching itself after a hard landing? */
  get stumbling() {
    return this._s.stumble > 0;
  }

  // ---- snapshots --------------------------------------------------------------------------------------------------

  /** The complete simulation state as a flat list of plain numbers. Pass an old snapshot to reuse its memory. */
  save(out = []) {
    let n = 0;
    out[n++] = STATES.indexOf(this.state);
    out[n++] = KINDS.indexOf(this.move.kind);
    out[n++] = this.grounded ? 1 : 0;
    out[n++] = this.yaw;
    out[n++] = this.pitch;
    out[n++] = this.speed;
    out[n++] = this.eyeH;
    out[n++] = this.stateT;
    out[n++] = this.stride;
    out[n++] = this.flow;
    out[n++] = this.drowning;
    out[n++] = this.charges;
    out[n++] = this.maxCharges;
    out[n++] = this.range;
    for (const { part, keys } of this._saved) for (let i = 0; i < keys.length; i++) out[n++] = +part[keys[i]];
    return out;
  }

  load(saved) {
    let n = 0;
    this.state = STATES[saved[n++]];
    this.move.kind = KINDS[saved[n++]];
    this.grounded = saved[n++] === 1;
    this.yaw = saved[n++];
    this.pitch = saved[n++];
    this.speed = saved[n++];
    this.eyeH = saved[n++];
    this.stateT = saved[n++];
    this.stride = saved[n++];
    this.flow = saved[n++];
    this.drowning = saved[n++];
    this.charges = saved[n++];
    this.maxCharges = saved[n++];
    this.range = saved[n++];
    for (const { part, keys } of this._saved) {
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i],
          v = saved[n++];
        part[k] = typeof part[k] === 'boolean' ? v === 1 : v;
      }
    }
    // names and references are views of the numbers above
    const s = this._s;
    this.surf = this._surfaceOf(s.ground);
    this.tether.node = this.kit.anchors[s.node] ?? null;
    this._nameAim();
    this._showWall();
  }

  // ---- one step ---------------------------------------------------------------------------------------------------

  step(dt, input) {
    const { pos, prev } = this;
    prev.x = pos.x;
    prev.y = pos.y;
    prev.z = pos.z;
    this.stateT += dt;
    if (this.drowning > 0) {
      this._sink(dt);
      return;
    }
    this._input = input;
    this._countDown(dt, input);
    this._readWish(input);
    if (this.movers) this._carry(dt);
    this._meetSprings();
    this._meetUpdrafts();
    this._useTether(input);
    this._run(dt);
    if (this.movers) this._stepAside();
    this._tellSurf();
    this._finish(dt);
  }

  _run(dt) {
    switch (this.state) {
      case 'ground':
        this._ground(dt);
        break;
      case 'air':
        this._air(dt);
        break;
      case 'slide':
        this._slide(dt);
        break;
      case 'wallrun':
        this._wallrun(dt);
        break;
      case 'climb':
        this._climb(dt);
        break;
      case 'vault':
        this._vault(dt);
        break;
      case 'mantle':
        this._mantle(dt);
        break;
      default:
        this._ride(dt);
    }
  }

  _enter(state) {
    this.state = state;
    this.stateT = 0;
    this.grounded = state === 'ground' || state === 'slide';
  }

  _emit(name, payload) {
    if (!this.muted) this.bus?.emit(name, payload);
  }

  _countDown(dt, input) {
    const s = this._s,
      scripted = this.state === 'vault' || this.state === 'mantle';
    s.jumpBuffer = input.jumpHit ? MOVE.jumpBuffer : tick(s.jumpBuffer, dt);
    if (!scripted) s.tetherBuffer = tick(s.tetherBuffer, dt); // a throw asked for in the middle of a vault happens right after it
    s.coyote = tick(s.coyote, dt);
    s.vaultCoyote = tick(s.vaultCoyote, dt);
    s.wallCoyote = tick(s.wallCoyote, dt);
    s.stumble = tick(s.stumble, dt);
    s.roll = tick(s.roll, dt);
    s.float = tick(s.float, dt);
    s.steerLock = tick(s.steerLock, dt);
    s.slideRest = tick(s.slideRest, dt);
    s.zipLock = tick(s.zipLock, dt);
    s.springLock = tick(s.springLock, dt);
    s.slideAge = input.slide || input.slideHit ? 0 : s.slideAge + dt;
    s.surfT = tick(s.surfT, dt);
    s.surfLock = tick(s.surfLock, dt);
    if (!input.jump) s.hopKey = 0;
  }

  _readWish(input) {
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw),
      flat = Math.cos(this.pitch),
      w = this._wish,
      l = this._look;
    const x = cos * input.mx - sin * input.mz,
      z = -sin * input.mx - cos * input.mz,
      len = length2(x, z);
    w.mag = Math.min(1, len);
    w.x = len > 1e-4 ? x / len : 0;
    w.z = len > 1e-4 ? z / len : 0;
    w.ahead = input.mz;
    w.fx = -sin;
    w.fz = -cos;
    l.x = -sin * flat;
    l.y = Math.sin(this.pitch);
    l.z = -cos * flat;
  }

  // ---- ground -----------------------------------------------------------------------------------------------------

  _ground(dt) {
    const s = this._s;
    if (this.stateT > 0.12) s.hops = 0;
    if (this._slippery() || (this._input.slide && s.roll <= 0)) {
      this._startSlide();
      this._slide(dt);
      return;
    }
    if (this._tryVault()) {
      this._vault(dt);
      return;
    }
    // a jump pressed just short of an obstacle waits for the vault and leaves from the top of it
    if (s.jumpBuffer > 0 && this._vaultIn < MOVE.jumpBuffer) s.jumpBuffer = MOVE.jumpBuffer;
    if (s.roll <= 0 || s.jumpBuffer > 0) this._standUp();
    if (s.jumpBuffer > 0 && !s.low && this._vaultIn >= MOVE.jumpBuffer) {
      this._jump('ground', MOVE.jump);
      this._air(dt);
      return;
    }
    this._steerOnGround(dt, this._runSpeed());
    this._walk(dt);
    if (this.state === 'ground') this._leanOnWall(dt);
  }

  /** Top speed on foot in the wished direction. */
  _runSpeed() {
    const s = this._s,
      w = this._wish;
    if (s.low && s.roll <= 0) return MOVE.crawl;
    if (s.stumble > 0) return MOVE.stumbleRun;
    const facing = w.x * w.fx + w.z * w.fz,
      { strafe, backpedal } = MOVE;
    const direction = facing >= 0 ? strafe + (1 - strafe) * Math.min(1, facing * 1.5) : strafe + (strafe - backpedal) * facing;
    const climb = clamp(s.climbV / Math.max(this.speed, 1), -1, 1); // stairs and slopes alike: legs keep their pace, so the ground covered shrinks
    return (
      ((MOVE.run + (MOVE.flowRun - MOVE.run) * this.flow + (this._input.sprint && w.ahead > 0.3 ? MOVE.sprint : 0)) * direction) /
      Math.sqrt(1 + climb * climb * (climb > 0 ? 1 : 0.2))
    );
  }

  /** Turns the velocity towards the wish and works on its length separately, so that turning never feels like drifting. */
  _steerOnGround(dt, top) {
    const { vel } = this,
      w = this._wish,
      want = top * w.mag;
    let v = length2(vel.x, vel.z);
    if (want < 0.05) {
      this._setPlanar(vel.x, vel.z, Math.max(0, v - (MOVE.stop + v * 1.6) * dt));
      return;
    }
    if (v < 0.4) {
      this._setPlanar(w.x, w.z, Math.min(want, v + MOVE.startAccel * dt));
      return;
    }

    const dx = vel.x / v,
      dz = vel.z / v,
      cos = dx * w.x + dz * w.z;
    if (cos < -0.35) {
      this._setPlanar(dx, dz, Math.max(0, v - MOVE.brake * dt));
      return;
    } // about-turn: plant the feet first
    const angle = Math.atan2(dx * w.z - dz * w.x, cos),
      most = (MOVE.maxTurn + 18 / v) * dt;
    const turn = clamp(angle * MOVE.turnRate * dt, -most, most),
      c = Math.cos(turn),
      n = Math.sin(turn);
    v -= v * MOVE.cornering * Math.max(0, 0.7 - cos) * dt;
    if (v < want)
      v = Math.min(
        want,
        v + Math.min(MOVE.startAccel, (want - v) * (this._input.sprint ? MOVE.sprintUp : MOVE.buildUp) + 0.5) * Math.max(0.2, cos) * dt,
      );
    else v = want + (v - want) * Math.exp(-(w.mag > 0.9 ? MOVE.glide * Math.max(1, v / 12) : 8) * dt);
    this._setPlanar(dx * c - dz * n, dx * n + dz * c, v);
  }

  /** Sets the horizontal velocity to `speed` along (dx, dz), which need not be a unit vector. */
  _setPlanar(dx, dz, speed) {
    const l = length2(dx, dz),
      k = l > 1e-9 ? speed / l : 0;
    this.vel.x = dx * k;
    this.vel.z = dz * k;
  }

  /** Moves a body that is on its feet or on its back: walls push it sideways, the floor carries it up and down. */
  _walk(dt) {
    const { pos, vel, world } = this,
      floor = this._floor,
      hops = Math.max(1, Math.ceil((length2(vel.x, vel.z) * dt) / HOP)),
      h = dt / hops;
    for (let i = 0; i < hops; i++) {
      const x = pos.x,
        z = pos.z;
      pos.x += vel.x * h;
      pos.z += vel.z * h;
      this._collide(true);
      const held = this._support(pos.x, pos.y, pos.z, MOVE.radius, MOVE.stepUp, MOVE.snapDown, MOVE.lip, floor);
      if (this._squeezed || (held && floor.y > pos.y + 1e-4 && !this._fits(pos.x, floor.y, pos.z, this.height))) {
        // No headroom there. But whoever is in such a place already, by whatever accident, may move on as long as it does not get any tighter
        const was = this._tight(x, pos.y, z);
        if (was < 0.002 || this._tight(pos.x, held ? Math.max(pos.y, floor.y) : pos.y, pos.z) > was + 0.0005) {
          pos.x = x;
          pos.z = z;
          this._setPlanar(0, 0, 0);
          return;
        }
      }
      if (held) {
        pos.y = floor.y;
        this._standOn(floor);
      } else if (!this._wedged()) {
        this._leaveGround();
        return;
      }
    }
  }

  _standOn(floor) {
    const s = this._s,
      { vel } = this;
    s.ground = floor.id;
    s.gx = floor.nx;
    s.gy = floor.ny;
    s.gz = floor.nz;
    s.climbFrom = this.pos.y;
    s.fresh = 0;
    this.surf = this._surfaceOf(floor.id);
    vel.y = -(s.gx * vel.x + s.gz * vel.z) / s.gy;
  }

  /** Between two edges that are too close to fall through, the body rests on both of them. */
  _wedged() {
    const c = this._room,
      s = this._s,
      { pos } = this;
    this.world.capsule(pos.x, pos.y - 0.02, pos.z, MOVE.radius, MOVE.lowHeight, c);
    for (let i = 0; i < c.n; i++) {
      for (let j = i + 1; j < c.n; j++) {
        if (c.ny[i] < 0.15 || c.ny[j] < 0.15 || c.nx[i] * c.nx[j] + c.nz[i] * c.nz[j] > -0.05) continue;
        s.ground = c.id[i];
        s.gx = 0;
        s.gy = 1;
        s.gz = 0;
        s.climbFrom = pos.y;
        s.fresh = 0;
        this.vel.y = 0;
        return true;
      }
    }
    return false;
  }

  _leaveGround() {
    this._s.coyote = MOVE.coyote;
    this._enter('air');
  }

  _jump(kind, up) {
    const s = this._s,
      { vel } = this;
    vel.y = up + (kind === 'ground' ? Math.max(0, vel.y) * 0.5 : 0); // running uphill helps a little
    s.jumpBuffer = 0;
    s.coyote = 0;
    s.vaultCoyote = 0;
    s.wallCoyote = 0;
    s.float = 0;
    s.cut = 0;
    s.sprung = 0;
    s.hopping = 1;
    s.hopKey = 1;
    this._enter('air');
    this._emit('jump', { kind, speed: length2(vel.x, vel.z) });
  }

  /** Bunny hopping: a landing that is already the next jump. */
  _hopOn() {
    const s = this._s,
      wants = s.jumpBuffer > 0 || (this.autoHop && s.hopKey && this._input.jump);
    if (!wants || s.low || s.stumble > 0 || this._slippery()) return;
    if (s.gy > 0.98 && !(this.world.flags[s.ground] & F.SLIDE)) this._markSafe();
    s.hops++;
    this._jump('hop', MOVE.jump);
  }

  /** Running into something tall turns into a run up the wall. Leaning on something low for a moment steps onto it. */
  _leanOnWall(dt) {
    const b = this._bump,
      w = this._wish,
      s = this._s,
      facing = -(w.x * b.nx + w.z * b.nz);
    if (b.into <= 0 || w.mag < 0.3 || facing < 0.7) {
      s.pushing = 0;
      return;
    }
    if (b.into > MOVE.climbSpeed && facing > MOVE.squarely) {
      if (b.tilt > 0.2) {
        this._runUpSlope(b);
        return;
      }
      if (this._findLedge(-b.nx, -b.nz, MOVE.stepUp, MOVE.easyLedge)) {
        this._startMantle();
        return;
      }
      if (this._startClimb(b)) return;
    }
    s.pushing = this.speed < 2 ? s.pushing + dt : 0;
    if (s.pushing > 0.16 && this._findLedge(-b.nx, -b.nz, MOVE.stepUp, MOVE.vaultMax) && this._floorBeyondLedge()) {
      this._startMantle();
      return;
    }
    if (s.pushing > (this.world.flags[b.id] & F.CLIMB ? 0.04 : 0.25) && facing > MOVE.squarely && this._startClimb(b)) s.pushing = 0; // no run-up needed: leaning on it is enough
  }

  /** A slope too steep to walk on still carries a run upwards for as long as the momentum lasts. */
  _runUpSlope(bump) {
    const { vel } = this,
      speed = Math.min(length2(vel.x, vel.z) + bump.into, Math.sqrt(2 * MOVE.gravity * MOVE.climbRise)); // no higher than the run up a wall
    vel.x -= bump.nx * bump.tilt * speed;
    vel.y = Math.sqrt(1 - bump.tilt * bump.tilt) * speed;
    vel.z -= bump.nz * bump.tilt * speed;
    this._leaveGround();
  }

  /** Leaning on a parapet must not tip anyone off the roof: only step up when there is something to stand on. */
  _floorBeyondLedge() {
    const l = this._ledge;
    return this.world.ground(l.x + l.dx * 0.9, l.z + l.dz * 0.9, l.y + 0.1, l.y - this.pos.y + 1.5, this._hit) !== null;
  }

  // ---- slide ------------------------------------------------------------------------------------------------------

  _slippery() {
    const g = this._s.ground;
    return g >= 0 && (this.world.flags[g] & F.SLIDE) !== 0;
  }

  _startSlide() {
    const s = this._s,
      { vel } = this,
      v = length2(vel.x, vel.z);
    if (s.slideRest <= 0 && v > MOVE.slideMin && v < MOVE.slideBoostCap) this._setPlanar(vel.x, vel.z, v + MOVE.slideBoost);
    s.slideRest = MOVE.slideRest;
    s.low = 1;
    this._enter('slide');
    this._emit('slide', { on: true, surf: this.surf });
  }

  _slide(dt) {
    const s = this._s;
    if (s.jumpBuffer > 0 && this._standUp()) {
      const { vel } = this,
        v = length2(vel.x, vel.z);
      this._setPlanar(vel.x, vel.z, Math.max(v, Math.min(v + MOVE.slideJump, MOVE.slideJumpCap)));
      this._endSlide();
      this._jump('ground', MOVE.jump);
      this._air(dt);
      return;
    }
    if (!this._input.slide && !this._slippery() && this._standUp()) {
      this._endSlide();
      this._enter('ground');
      this._ground(dt);
      return;
    }
    if (this._tryVault()) {
      this._vault(dt);
      return;
    }
    this._steerSlide(dt);
    this._walk(dt);
    const b = this._bump,
      w = this._wish;
    if (
      this.state === 'slide' &&
      b.into > 0 &&
      b.tilt > 0.2 &&
      this.world.flags[b.id] & F.SURF &&
      (b.into > 1.2 || -(w.x * b.nx + w.z * b.nz) * w.mag > 0.25)
    )
      this._mountGlass(b);
    if (this.state !== 'slide') this._endSlide();
  }

  _endSlide() {
    this._emit('slide', { on: false, surf: this.surf });
  }

  _steerSlide(dt) {
    const s = this._s,
      { vel } = this,
      w = this._wish,
      slippery = this._slippery(),
      slick = slippery || this.surf === 'metal' || this.surf === 'glass';
    vel.x += MOVE.gravity * s.gy * s.gx * dt; // the slope pulls downhill
    vel.z += MOVE.gravity * s.gy * s.gz * dt;
    const before = length2(vel.x, vel.z),
      grip = slick ? 0.35 : this.surf === 'water' ? MOVE.slideWater : 1,
      v = Math.max(0, before - (MOVE.slideFriction * grip + MOVE.slideDrag * before) * dt);
    if (v < MOVE.crawl && !slippery) {
      this._setPlanar(vel.x, vel.z, v);
      this._steerOnGround(dt, MOVE.crawl);
      return;
    }
    if (v < MOVE.crawl) {
      vel.x += w.x * w.mag * MOVE.slipperyPush * dt;
      vel.z += w.z * w.mag * MOVE.slipperyPush * dt;
      return;
    } // enough to get off a level one, not up a steep one
    const angle = w.mag > 0.1 ? Math.atan2(vel.x * w.z - vel.z * w.x, vel.x * w.x + vel.z * w.z) : 0; // lean into turns
    const turn = clamp(angle, -MOVE.slideTurn * dt, MOVE.slideTurn * dt),
      c = Math.cos(turn),
      n = Math.sin(turn);
    this._setPlanar(vel.x * c - vel.z * n, vel.x * n + vel.z * c, v);
  }

  /** Unfolds the body when there is room for it. True when it stands. */
  _standUp() {
    const s = this._s,
      { pos } = this;
    if (s.low && this._fits(pos.x, pos.y, pos.z, MOVE.height)) s.low = 0;
    return s.low === 0;
  }

  // ---- air --------------------------------------------------------------------------------------------------------

  _air(dt) {
    const s = this._s;
    if (s.low) this._standUp();
    if (s.jumpBuffer > 0) this._lateJump();
    if (this._grabZipline()) {
      this._ride(dt);
      return;
    }
    if (this.tether.on) this._pullTether(dt);
    else if (s.surfT > 0) this._carve(dt);
    else this._steerInAir(dt);
    const g = this._fallRate(dt);
    if (s.surfT <= 0) {
      if (this._tryVault()) {
        this._vault(dt);
        return;
      }
      if (this._useWall()) {
        this._run(dt);
        return;
      }
    }
    this._fly(dt, g);
    if (this.state !== 'air') return;
    const b = this._bump,
      steep = b.into > 0 && b.ny > 0.05,
      flat = length2(b.nx, b.nz);
    s.faceX = steep ? b.nx / flat : 0;
    s.faceZ = steep ? b.nz / flat : 0;
    if (this.tether.on) this._bendRope(dt);
    else if (b.into > 0) this._climbFromAir();
  }

  /** A jump pressed a moment after the feet left something still counts. */
  _lateJump() {
    const s = this._s;
    if (s.vaultCoyote > 0) this._jump('vault', MOVE.vaultJump);
    else if (s.coyote > 0) this._jump('ground', MOVE.jump);
    else if (s.wallCoyote > 0) this._wallJump();
    else if (s.surfT > 0) this._popOff();
  }

  /** Strafing and looking turn the flight path. They can build up a walking jump but never make a fast one faster. */
  _steerInAir(dt) {
    const { vel } = this,
      w = this._wish,
      s = this._s,
      { mx, mz } = this._input;
    if (w.mag < 0.05) return;
    if (s.hops > 0 && Math.abs(mx) > 0.5 && Math.abs(mz) < 0.3) {
      this._airStrafe(dt);
      return;
    } // only for people who are hopping already: everybody else wants to steer
    const before = length2(vel.x, vel.z),
      against = vel.x * w.x + vel.z * w.z < 0,
      grip = 1 - 0.9 * (s.steerLock / MOVE.wallJumpHold); // a wall jump keeps its direction at first
    const a = (against ? MOVE.airBrake : MOVE.airAccel) * w.mag * grip * dt;
    const into = Math.min(0, w.x * s.faceX + w.z * s.faceZ); // leaning into a steep face must not push the body up it
    vel.x += (w.x - s.faceX * into) * a;
    vel.z += (w.z - s.faceZ * into) * a;
    const after = length2(vel.x, vel.z),
      most = Math.max(before, MOVE.airRun * w.mag);
    if (after > most) {
      vel.x *= most / after;
      vel.z *= most / after;
    }
  }

  /** Air acceleration the way Quake and Counter-Strike do it. Above hopTop there is nothing more to gain. */
  _airStrafe(dt) {
    const { vel } = this,
      w = this._wish,
      room = MOVE.hopCap - (vel.x * w.x + vel.z * w.z);
    if (room <= 0) return;
    const before = length2(vel.x, vel.z),
      push = Math.min(room, MOVE.hopPush * dt);
    vel.x += w.x * push;
    vel.z += w.z * push;
    const gain = length2(vel.x, vel.z) - before;
    if (gain > 0) this._setPlanar(vel.x, vel.z, before + gain * clamp((MOVE.hopTop - before) / MOVE.hopFade));
  }

  /**
   * Glass gutters are made of many panes. Where two of them meet at a slight angle, a few centimetres of edge stick out, and a body at twenty metres per second
   * would be thrown off by them. So this glass has two faces and nothing else.
   */
  _isEdgeOfGlass(id, nx, ny, nz) {
    const { half, axes } = this.world,
      o = id * 3;
    let k = 0;
    for (let j = 1; j < 3; j++) if (half[o + j] < half[o + k]) k = j;
    const a = id * 9 + k * 3;
    return Math.abs(nx * axes[a] + ny * axes[a + 1] + nz * axes[a + 2]) < 0.97;
  }

  /** Remembers the glass that has just been touched: its normal, the direction towards its upper edge, and how far away that is. */
  _feelGlass(id, nx, ny, nz) {
    const s = this._s,
      { pos, world } = this,
      { centre, half, axes } = world,
      o = id * 3;
    let best = -1,
      k = 0;
    for (let j = 0; j < 3; j++) {
      const a = id * 9 + j * 3,
        facing = Math.abs(axes[a] * nx + axes[a + 1] * ny + axes[a + 2] * nz);
      if (facing < 0.7 && Math.abs(axes[a + 1]) > best) {
        best = Math.abs(axes[a + 1]);
        k = j;
      }
    } // not the normal, and the steeper one of the other two
    const a = id * 9 + k * 3,
      up = axes[a + 1] < 0 ? -1 : 1,
      px = axes[a] * up,
      py = axes[a + 1] * up,
      pz = axes[a + 2] * up;
    s.surfT = MOVE.surfHold;
    s.surfX = nx;
    s.surfY = ny;
    s.surfZ = nz;
    s.surfPX = px;
    s.surfPY = py;
    s.surfPZ = pz;
    s.surfRim = half[o + k] - ((pos.x - centre[o]) * px + (pos.y - centre[o + 1]) * py + (pos.z - centre[o + 2]) * pz);
  }

  // ---- surfing ----------------------------------------------------------------------------------------------------

  /**
   * On steep glass you go where you look. Collisions already take away whatever points into the slope and gravity pulls down it, so all that is
   * left is to swing the velocity round, which costs no speed: height turns into speed and back. Leaning into the glass, by strafing or by
   * steering, gives the grip for it; the slower you are, the less it holds. Without leaning you slip off the lower edge, though not at once.
   */
  _carve(dt) {
    const { vel } = this,
      s = this._s,
      w = this._wish,
      flat = length2(s.surfX, s.surfZ),
      hx = s.surfX / flat,
      hz = s.surfZ / flat;
    const lean = -(w.x * hx + w.z * hz) * w.mag; // 1 = straight into the glass, -1 = straight off it
    const drag = Math.max(0, 1 - MOVE.surfDrag * length3(vel.x, vel.y, vel.z) * dt);
    vel.x *= drag;
    vel.y *= drag;
    vel.z *= drag; // the wind: steeper runs are faster, but not without end
    if (lean < -0.25) {
      vel.x += hx * MOVE.surfOut * -lean * dt;
      vel.z += hz * MOVE.surfOut * -lean * dt;
      return;
    }
    // in the plane of the glass: p towards its upper edge, a along it, the way we go
    const px = s.surfPX,
      py = s.surfPY,
      pz = s.surfPZ;
    let ax = py * s.surfZ - pz * s.surfY,
      ay = pz * s.surfX - px * s.surfZ,
      az = px * s.surfY - py * s.surfX;
    if (vel.x * ax + vel.y * ay + vel.z * az < 0) {
      ax = -ax;
      ay = -ay;
      az = -az;
    }
    const weight = MOVE.gravity * py,
      rim = s.surfRim - MOVE.surfEdge;
    let along = vel.x * ax + vel.y * ay + vel.z * az,
      up = vel.x * px + vel.y * py + vel.z * pz;
    // near the upper edge the way up bends round into the way along it, the later the harder. Nobody slides over it by accident; whoever wants to, jumps
    const brake = up > 0 ? (up * up) / (2 * Math.max(rim, 0.05)) - weight : 0;
    if (brake > 0) {
      const left = Math.max(0, up - brake * dt),
        on = Math.sqrt(along * along + up * up - left * left),
        da = on - along,
        dp = left - up;
      vel.x += ax * da + px * dp;
      vel.y += ay * da + py * dp;
      vel.z += az * da + pz * dp;
      along = on;
      up = left;
    }
    const speed = Math.max(length2(along, up), 1);
    let da = 0,
      dp = 0;
    if (lean > 0.2) {
      const det = ax * pz - az * px,
        ahead = (w.fx * pz - w.fz * px) / det,
        over = (ax * w.fz - az * w.fx) / det; // the direction on the glass that lies under the way we look
      const now = Math.atan2(up, along),
        to = clamp(Math.atan2(over, Math.max(ahead, 0.05)), -1, Math.min(0.9, rim * 0.45));
      const turn = clamp((to - now) * MOVE.surfSwing + (weight * Math.cos(now)) / speed, -MOVE.surfGrip, MOVE.surfGrip) * dt;
      da = -up * turn;
      dp = along * turn;
    } else dp = weight * MOVE.surfEase * dt;
    if (w.mag > 0.3 && along < MOVE.surfCruise) da += MOVE.surfPush * dt;
    const cling = MOVE.surfCling * dt; // where the glass bends away, follow it
    vel.x += ax * da + px * dp - s.surfX * cling;
    vel.y += ay * da + py * dp - s.surfY * cling;
    vel.z += az * da + pz * dp - s.surfZ * cling;
  }

  /** From the gutter onto the glass beside it: what pushes against the slope now pushes up it. */
  _mountGlass(b) {
    const s = this._s,
      { pos, vel } = this,
      flat = Math.sqrt(1 - b.tilt * b.tilt),
      push = Math.max(b.into, 2.6);
    vel.x -= b.nx * b.tilt * push;
    vel.z -= b.nz * b.tilt * push;
    vel.y = Math.max(vel.y, 0) + flat * push;
    pos.y += 0.03;
    s.surfLock = 0;
    this._feelGlass(b.id, b.nx * flat, b.tilt, b.nz * flat);
    this._enter('air');
  }

  /** A jump on the glass pushes off it, across to whatever is on the other side. */
  _popOff() {
    const s = this._s,
      { vel } = this,
      flat = length2(s.surfX, s.surfZ);
    vel.x += (s.surfX / flat) * MOVE.surfPop;
    vel.z += (s.surfZ / flat) * MOVE.surfPop;
    s.surfT = 0;
    s.surfLock = MOVE.surfLock;
    this._jump('surf', Math.max(vel.y * 0.5, 0) + MOVE.surfPopUp);
  }

  /** Tells everybody when the ride begins and ends, and gives back what solid ground would. */
  _tellSurf() {
    const s = this._s,
      on = this.state === 'air' && s.surfT > 0 && !this.tether.on ? 1 : 0;
    if (on) s.surfSide = Math.cos(this.yaw) * s.surfX - Math.sin(this.yaw) * s.surfZ < 0 ? 1 : -1;
    if (on === s.surfOn) return;
    s.surfOn = on;
    if (on) {
      this._recharge();
      s.fresh = 1;
      s.hops = Math.max(1, s.hops);
    }
    this._emit('surf', { on: !!on, side: s.surfSide, speed: length3(this.vel.x, this.vel.y, this.vel.z) });
  }

  /** Downward acceleration right now. */
  _fallRate(dt) {
    const s = this._s,
      { vel } = this;
    if (s.draft >= 0) {
      this._rideUpdraft(dt);
      return 0;
    }
    if (vel.y <= 0) {
      s.hopping = 0;
      s.cut = 0;
      s.sprung = 0;
    } else if (s.hopping && !this._input.jump) s.cut = 1;
    let g = MOVE.gravity;
    if (this.tether.on) g = this._ropeGravity();
    else if (s.float > 0) g *= MOVE.floatGravity;
    else if (s.sprung) g = MOVE.springGravity;
    else if (s.cut) g *= MOVE.jumpCut;
    const fast = -vel.y - 26; // air resistance, felt only in very long falls
    return fast > 0 ? g * Math.max(0, 1 - fast / (MOVE.terminal - 26)) : g;
  }

  /** Moves the body through the air in hops too short to skip over anything thin. */
  _fly(dt, g) {
    const { pos, vel } = this;
    let dy = vel.y * dt - 0.5 * g * dt * dt; // exact for constant gravity, so jump heights do not depend on the step
    vel.y -= g * dt;
    const hops = Math.max(1, Math.ceil(length3(vel.x * dt, dy, vel.z * dt) / HOP)),
      h = dt / hops;
    dy /= hops;
    for (let i = 0; i < hops; i++) {
      pos.x += vel.x * h;
      pos.y += dy;
      pos.z += vel.z * h;
      const fall = vel.y;
      this._collide(false);
      if (vel.y !== fall) dy = vel.y * h;
      if (this._touchDown(fall)) {
        this._finishStep(dt - (i + 1) * h);
        return;
      }
    }
  }

  /** Looks for something to stand on under the feet. True when the body has landed. */
  _touchDown(fall) {
    const { pos, vel, world } = this,
      floor = this._floor;
    if (!this._support(pos.x, pos.y, pos.z, MOVE.radius, MOVE.airStep, 0, MOVE.lip, floor)) {
      if (fall > -1 || vel.y < fall * 0.5 || !this._wedged()) return false;
      floor.id = this._s.ground;
      floor.y = pos.y;
      floor.nx = 0;
      floor.ny = 1;
      floor.nz = 0;
      vel.y = fall;
    } else if (!floor.firm && !this._leansOver(floor.id)) return false;
    const away = vel.x * floor.nx + vel.y * floor.ny + vel.z * floor.nz;
    pos.y = floor.y;
    if (floor.firm && away <= 0.1 && !this.tether.on) {
      this._land(floor, Math.max(0, -away));
      return true;
    }
    if (vel.y < 0) vel.y = 0; // only brushing over it: lifted across an edge, rising along a slope, or dragged by the rope
    return false;
  }

  _land(floor, impact) {
    const s = this._s,
      { pos, vel } = this,
      airborne = this.stateT,
      soft = (this.world.flags[floor.id] & F.SOFT) !== 0;
    if (s.surfT > 0 && impact > 0.5) {
      const f = length2(s.surfX, s.surfZ),
        k = Math.min(impact, 9) * MOVE.surfKeep;
      vel.x += (s.surfX / f) * k;
      vel.z += (s.surfZ / f) * k;
    } // off the glass into the channel: the swing goes on across it
    // who comes in flat over a flooded roof skims across it like a stone, as at the end of the surf runs
    const skims = length2(vel.x, vel.z) > impact && this._surfaceOf(floor.id) === 'water',
      heavy = impact > MOVE.hardLanding && !soft && !skims && s.surfT <= 0,
      rolled = heavy && s.slideAge < MOVE.rollWindow,
      hard = heavy && !rolled;
    this._standOn(floor);
    s.climbV = vel.y;
    this._recharge();
    this._enter('ground');
    if (hard) {
      this._setPlanar(vel.x, vel.z, length2(vel.x, vel.z) * clamp(0.9 - impact * 0.03, 0.25, 0.6));
      s.stumble = MOVE.stumble;
      this.flow *= 0.5;
    }
    if (rolled) {
      s.roll = MOVE.rollTime;
      s.low = 1;
    }
    if (airborne > 0.08 || impact > 2) this._emit('land', { impact, hard, rolled, surf: this.surf, x: pos.x, y: pos.y, z: pos.z });
    if (rolled) this._emit('roll', { speed: length2(vel.x, vel.z) });
    if (!hard && !rolled) this._hopOn();
  }

  /** Solid ground, a zipline or an updraft refills the glove and makes every wall usable again. */
  _recharge() {
    const s = this._s;
    this.charges = this.maxCharges;
    s.grip = MOVE.grip;
    s.lockId = -1;
    s.zipLast = -1;
    s.wallJumps = 0;
    s.float = 0;
    s.hopping = 0;
    s.cut = 0;
    s.sprung = 0;
  }

  // ---- contact ----------------------------------------------------------------------------------------------------

  /**
   * Pushes the body out of everything it overlaps and removes the velocity that points into it. On foot, pushes are sideways only.
   * Floors and low steps are left alone: support() takes care of those.
   */
  _collide(onFoot) {
    const { pos, world } = this,
      c = this._touch,
      height = this.height;
    this._bump.into = 0;
    this._squeezed = false;
    for (let pass = 0; pass < 4; pass++) {
      const x = pos.x,
        y = pos.y,
        z = pos.z;
      world.capsule(x, y, z, MOVE.radius, height, c);
      for (let i = 0; i < c.n; i++) {
        // earlier pushes of this pass have already shortened the overlap: that keeps walls made of several boxes smooth
        const depth = c.depth[i] - (pos.x - x) * c.nx[i] - (pos.y - y) * c.ny[i] - (pos.z - z) * c.nz[i];
        if (depth < 1e-7 || c.ny[i] >= WALKABLE || this._isStep(i, onFoot)) continue;
        if (c.corner[i] && pass < 2 && this._slipPastCorner(i)) continue;
        this._pushOut(i, depth, onFoot);
      }
      if (pos.x === x && pos.y === y && pos.z === z) return;
    }
  }

  _pushOut(i, depth, onFoot) {
    const { pos, vel } = this,
      c = this._touch,
      b = this._bump;
    let nx = c.nx[i],
      ny = c.ny[i],
      nz = c.nz[i];
    if (this.world.flags[c.id[i]] & F.SURF && this._isEdgeOfGlass(c.id[i], nx, ny, nz)) return;
    if (onFoot) {
      const flat = length2(nx, nz);
      if (flat < 0.3) {
        this._squeezed = true;
        return;
      }
      nx /= flat;
      ny = 0;
      nz /= flat;
      depth /= flat;
    }
    pos.x += nx * depth;
    pos.y += ny * depth;
    pos.z += nz * depth;
    const glass = !onFoot && this.world.flags[c.id[i]] & F.SURF && ny > 0.1;
    if (glass && this._s.surfLock <= 0) this._feelGlass(c.id[i], nx, ny, nz);
    const into = -(vel.x * nx + vel.y * ny + vel.z * nz);
    if (into <= 0) return;
    const was = glass ? length3(vel.x, vel.y, vel.z) : 0;
    vel.x += nx * into;
    vel.y += ny * into;
    vel.z += nz * into;
    if (glass) {
      const now = length3(vel.x, vel.y, vel.z);
      if (now > was * 0.25) {
        const k = 1 + (was / now - 1) * MOVE.surfKeep;
        vel.x *= k;
        vel.y *= k;
        vel.z *= k;
      }
    } // glass turns you, as a curved wall would, instead of stopping you
    if (into > b.into) {
      b.into = into;
      b.nx = nx;
      b.ny = ny;
      b.nz = nz;
      b.tilt = c.ny[i];
      b.id = c.id[i];
    }
  }

  /** Is contact i something low that the feet will be lifted onto? In the air only when moving towards it: otherwise the body slides off the edge. */
  _isStep(i, onFoot) {
    const { pos, world } = this,
      c = this._touch;
    if (c.py[i] > pos.y + MOVE.stepUp || !(onFoot || this._movesInto(i))) return false;
    return world.isStep(c.id[i], pos.x, pos.y, pos.z, MOVE.radius, onFoot ? MOVE.stepUp : MOVE.airStep, MOVE.lip);
  }

  _movesInto(i) {
    const c = this._touch,
      { vel } = this,
      w = this._wish;
    return -(vel.x * c.nx[i] + vel.z * c.nz[i]) > 0.2 || -(w.x * c.nx[i] + w.z * c.nz[i]) * w.mag > 0.2;
  }

  _leansOver(id) {
    const c = this._touch;
    for (let i = 0; i < c.n; i++) if (c.id[i] === id) return this._movesInto(i);
    return false;
  }

  /** A corner or a post that only catches part of the body must not stop a run: shift the body sideways round it and keep the velocity. */
  _slipPastCorner(i) {
    const { pos, vel } = this,
      c = this._touch,
      r = MOVE.radius,
      v = length2(vel.x, vel.z);
    if (v < 1) return false;
    const dx = vel.x / v,
      dz = vel.z / v,
      ex = c.px[i] - pos.x,
      ez = c.pz[i] - pos.z;
    const ahead = ex * dx + ez * dz,
      right = dx * ez - dz * ex,
      beside = Math.abs(right);
    if (ahead <= 0 || beside < r - MOVE.cornerSlip) return false;
    const shift = clamp(Math.sqrt(Math.max(0, r * r - ahead * ahead)) - beside, 0, 0.035),
      k = right > 0 ? -shift : shift;
    const wait = Math.max(0, Math.sqrt(Math.max(0, r * r - (beside + shift) ** 2)) - ahead); // what the shift does not clear yet
    pos.x -= dz * k + dx * wait;
    pos.z += dx * k - dz * wait;
    return true;
  }

  /** Does a body of height h fit with its feet at (x, y, z)? Touching a wall or standing on a floor is fine. */
  _fits(x, y, z, h) {
    const c = this._room;
    this.world.capsule(x, y, z, MOVE.radius, h, c);
    for (let i = 0; i < c.n; i++) if (c.depth[i] > (c.ny[i] >= WALKABLE ? 0.12 : 0.03)) return false;
    return true;
  }

  /** How far the ceiling reaches into a body with its feet at (x, y, z). */
  _tight(x, y, z) {
    const c = this._room;
    let deep = 0;
    this.world.capsule(x, y, z, MOVE.radius, this.height, c);
    for (let i = 0; i < c.n; i++) if (c.ny[i] < -0.3) deep = Math.max(deep, c.depth[i]);
    return deep;
  }

  _surfaceOf(id) {
    return id < -1 ? 'metal' : (this.world.colliders[id]?.s ?? this.surf);
  }

  // ---- vault ------------------------------------------------------------------------------------------------------

  /**
   * Looks ahead for something low enough to get over. Starts the vault once the body is close enough for a smooth arc,
   * and until then leaves the remaining seconds in _vaultIn.
   */
  _tryVault() {
    const { pos, vel } = this,
      w = this._wish,
      speed = length2(vel.x, vel.z);
    this._vaultIn = Infinity;
    if (speed < MOVE.vaultSpeed) return false;
    const dx = vel.x / speed,
      dz = vel.z / speed;
    if (!this.tether.on && (dx * w.x + dz * w.z) * w.mag < 0.3) return false; // only when the player wants to go there
    if (!this._feelObstacle(dx, dz, speed)) return false;

    const o = this._obstacle,
      exit = clamp(speed * 1.04, 6.5, Math.max(MOVE.vaultTopSpeed, speed * 0.8)),
      low = MOVE.lowHeight,
      y = o.top + 0.05;
    const past = o.dist + o.depth + MOVE.radius + 0.07;
    const over = o.depth <= MOVE.vaultDepth && this._fits(pos.x + dx * past, y, pos.z + dz * past, low);
    if (!over && o.depth < 0.35) return false;
    const on = o.dist + Math.min(0.4, o.depth / 2);
    if (!this._fits(pos.x + dx * on, y, pos.z + dz * on, low) || this._walled(pos.x + dx * (o.dist + 0.1), o.top, pos.z + dz * (o.dist + 0.1)))
      return false;

    const rise = o.top - pos.y,
      cross = (over ? past - o.dist : 0.35) / exit;
    const total = 0.28 + 0.1 * clamp((rise - 0.45) * 0.55 + (over ? o.depth * 0.35 : 0));
    const climb = this.state === 'air' ? clamp(rise * 0.17, 0.08, 0.3) : Math.max(0.17, total - cross);
    const pace = (speed + exit) / 2;
    if (o.dist > pace * climb) {
      this._vaultIn = (o.dist - pace * climb) / speed;
      return false;
    }
    this._startVault(dx, dz, over, speed, exit, Math.max(climb * 0.65, o.dist / pace), cross);
    return true;
  }

  /** Measures the next obstacle in direction (dx, dz): how far, how high, how deep. False when there is nothing to vault. */
  _feelObstacle(dx, dz, speed) {
    const { pos, vel, world } = this,
      hit = this._hit,
      o = this._obstacle,
      inAir = this.state === 'air',
      look = MOVE.radius + 0.3 + speed * 0.3;
    const tallest = MOVE.vaultMax + (inAir ? clamp(vel.y * 0.15, 0, 1.1) : 0); // a body that is flying upwards anyway gets over more
    o.dist = Infinity;
    const first = inAir ? 0 : 1,
      last = this.state === 'slide' ? 2 : 3; // a slide goes under what the highest feeler touches
    for (let k = first; k <= last; k++) {
      if (world.raycast(pos.x, pos.y + FEELERS[k], pos.z, dx, 0, dz, look, F.SURF, hit) && hit.t < o.dist && hit.nx * dx + hit.nz * dz < -0.5)
        o.dist = hit.t;
    }
    if (o.dist === Infinity) return false;
    const eaves = pos.y + tallest + 0.12; // plumb lines are dropped from here
    if (world.raycast(pos.x, eaves, pos.z, dx, 0, dz, o.dist + 0.25, 0, hit)) return false; // the wall goes on up there

    const foot = this._plumb(dx, dz, o.dist - 0.1, eaves),
      face = this._plumb(dx, dz, o.dist + 0.02, eaves);
    if (face - foot <= MOVE.stepUp) return false; // stairs
    o.top = face;
    o.depth = MOVE.vaultDepth + 1;
    for (let d = 0.16; d < MOVE.vaultDepth + 0.2; d += 0.14) {
      const y = this._plumb(dx, dz, o.dist + d, eaves);
      if (y < o.top - 0.3) {
        o.depth = d;
        break;
      }
      o.top = Math.max(o.top, y);
    }
    const rise = o.top - pos.y;
    if (rise > tallest || rise < (inAir ? MOVE.airStep : MOVE.stepUp)) return false;
    if (!inAir) return true;
    if (vel.y < -MOVE.catchFall || (rise > MOVE.catchRise && vel.y < -2 && speed < 13)) return false;
    const t = Math.max(0, o.dist - MOVE.radius) / speed; // in the air, only if the jump would not clear it anyway
    return pos.y + vel.y * t - 0.5 * MOVE.gravity * t * t < o.top + 0.02;
  }

  /** Height of the first surface under `from`, d metres ahead. */
  _plumb(dx, dz, d, from) {
    const { pos } = this;
    return this.world.ground(pos.x + dx * d, pos.z + dz * d, from, 3.2, this._hit) ? this._hit.y : -Infinity;
  }

  _startVault(dx, dz, over, speed, exit, climb, cross) {
    const s = this._s,
      { pos, vel, move } = this,
      rise = this._obstacle.top - pos.y;
    s.t = 0;
    s.crestT = climb;
    s.endT = climb + cross;
    s.sx = pos.x;
    s.sy = pos.y;
    s.sz = pos.z;
    s.dx = dx;
    s.dz = dz;
    s.dist = this._obstacle.dist;
    s.v0 = speed;
    s.v1 = exit;
    s.up0 = clamp(vel.y, -4, 9);
    s.up1 = over ? 1.7 : 0.2;
    s.top = this._obstacle.top + (over ? 0.04 : 0);
    s.hop = 0;
    s.hopping = 0;
    s.cut = 0;
    s.sprung = 0;
    move.kind = over ? 'over' : 'onto';
    move.height = rise;
    move.side = s.foot;
    move.t = 0;
    if (this.tether.on && this._ropeLength() < 7) this._releaseTether('arrive');
    if (this.state === 'slide') this._endSlide();
    this._enter('vault');
    this._emit('vault', { kind: move.kind, height: rise, side: move.side });
  }

  /** Up onto the obstacle along a cubic, then across it in a shallow arc. A jump pressed at any point leaves from the top. */
  _vault(dt) {
    const s = this._s,
      over = this.move.kind === 'over',
      k = s.crestT;
    s.t += dt;
    if (s.jumpBuffer > 0) s.hop = 1;
    const t = Math.min(s.t, s.endT),
      after = Math.max(0, t - k);
    const along = t < k ? hermite(0, s.dist, s.v0 * k, s.v1 * k, t / k) : s.dist + s.v1 * after;
    const y =
      t < k ? hermite(s.sy, s.top, s.up0 * k, s.up1 * k, t / k) : over ? s.top + s.up1 * after - 0.5 * MOVE.vaultGravity * after * after : s.top;
    this._moveTo(s.sx + s.dx * along, y, s.sz + s.dz * along, dt);
    this.move.t = t / s.endT;
    if ((t < k || !s.hop) && t < s.endT) return;

    this._setPlanar(s.dx, s.dz, s.v1);
    this.vel.y = over ? s.up1 - MOVE.vaultGravity * after : 0;
    s.climbFrom = s.top;
    s.fresh = 0;
    if (s.hop) this._jump('vault', MOVE.vaultJump);
    else if (over) {
      s.vaultCoyote = MOVE.jumpBuffer;
      this._enter('air');
    } else this._arriveOnTop();
    this._finishStep(s.t - t);
  }

  /** Vaults end and feet land in the middle of a time step. The next state gets the rest of it, otherwise each of them would be a tiny hitch. */
  _finishStep(rest) {
    if (rest > 1e-5) this._run(rest);
  }

  /** Moves the body along a script and derives the velocity from it, so that speed and camera stay continuous. */
  _moveTo(x, y, z, dt) {
    const { pos, vel } = this;
    vel.x = (x - pos.x) / dt;
    vel.y = (y - pos.y) / dt;
    vel.z = (z - pos.z) / dt;
    pos.x = x;
    pos.y = y;
    pos.z = z;
  }

  /** End of a scripted move: stand on whatever is there. */
  _arriveOnTop() {
    const s = this._s,
      { pos, world } = this,
      floor = this._floor;
    if (!this._fits(pos.x, pos.y + 0.02, pos.z, MOVE.height)) s.low = 1;
    if (this.tether.on || !this._support(pos.x, pos.y, pos.z, MOVE.radius, MOVE.stepUp, 0.25, MOVE.lip, floor)) {
      s.vaultCoyote = MOVE.jumpBuffer;
      this._enter('air');
      return;
    }
    pos.y = floor.y;
    this._standOn(floor);
    this._recharge();
    this._enter('ground');
  }

  // ---- ledges -----------------------------------------------------------------------------------------------------

  /**
   * Looks for an edge to pull up on: a walkable top between `lowest` and `highest` above the feet, within arm's reach towards (dx, dz),
   * with room for the body in front of it and on it. The highest one wins, because a parapet hides the roof behind it.
   */
  _findLedge(dx, dz, lowest, highest) {
    const { pos, world } = this,
      c = this._near,
      l = this._ledge,
      reach = MOVE.reach,
      before = MOVE.radius + 0.03;
    world.capsule(pos.x, pos.y + lowest - reach, pos.z, reach, highest - lowest + 2 * reach, c);
    l.id = -1;
    for (let i = 0; i < c.n; i++) {
      const id = c.id[i],
        ex = c.px[i] - pos.x,
        ez = c.pz[i] - pos.z,
        dist = length2(ex, ez);
      if (ex * dx + ez * dz < 0.6 * dist || world.flags[id] & F.NOGRAB || !world.hasWalkableTop(id)) continue;
      const y = world.topNear(id, pos.x, pos.z),
        up = y - pos.y,
        ix = dist > 0.05 ? ex / dist : dx,
        iz = dist > 0.05 ? ez / dist : dz; // straight overhead: go by the wish
      if (up < lowest || up > highest || (l.id >= 0 && y <= l.y)) continue;
      if (
        up > MOVE.lowHeight &&
        world.raycast(pos.x - ix * 0.15, pos.y + MOVE.lowHeight, pos.z - iz * 0.15, 0, 1, 0, up - MOVE.lowHeight, 0, this._hit)
      )
        continue; // a ceiling is in the way up
      if (this._walled(c.px[i] + ix * 0.1, y, c.pz[i] + iz * 0.1)) continue;
      if (!this._fits(c.px[i] - ix * before, y + 0.04, c.pz[i] - iz * before, MOVE.lowHeight)) continue;
      if (!this._fits(c.px[i] + ix * 0.42, y + 0.04, c.pz[i] + iz * 0.42, MOVE.lowHeight)) continue;
      l.id = id;
      l.x = c.px[i];
      l.y = y;
      l.z = c.pz[i];
      l.dx = ix;
      l.dz = iz;
      l.dist = dist;
    }
    return l.id >= 0;
  }

  /** Does something stand on this edge that a body cannot pass, a pane of glass for example? Railings do not count. */
  _walled(x, y, z) {
    const c = this._room;
    this.world.capsule(x, y + 0.25, z, 0.15, 0.7, c);
    for (let i = 0; i < c.n; i++) if (Math.abs(c.ny[i]) < 0.5 && !(this.world.flags[c.id[i]] & F.THIN)) return true;
    return false;
  }

  /**
   * Under a cornice or a lid, the edge to grab is behind the back. Finds what is above the head, looks at it from outside, and describes
   * its edge as a ledge at a negative distance: the mantle then swings out first and pulls up after.
   */
  _findCornice(nx, nz) {
    const { pos, world } = this,
      l = this._ledge,
      hit = this._hit,
      head = MOVE.height - 0.2,
      out = MOVE.cornice,
      before = MOVE.radius + 0.03;
    if (!world.raycast(pos.x, pos.y + head, pos.z, 0, 1, 0, MOVE.ledgeMax - head, 0, hit)) return false;
    const id = hit.id,
      y = world.topNear(id, pos.x, pos.z);
    if (y - pos.y > MOVE.ledgeMax || world.flags[id] & F.NOGRAB || !world.hasWalkableTop(id)) return false;
    if (!world.raycast(pos.x + nx * out, y - 0.04, pos.z + nz * out, -nx, 0, -nz, out, 0, hit)) return false;
    if (Math.abs(world.topNear(hit.id, hit.x, hit.z) - y) > 0.1) return false; // some lids consist of several slabs
    if (
      !this._fits(hit.x + nx * before, pos.y, hit.z + nz * before, MOVE.height) ||
      !this._fits(hit.x + nx * before, y + 0.04, hit.z + nz * before, MOVE.lowHeight)
    )
      return false;
    if (!this._fits(hit.x - nx * 0.42, y + 0.04, hit.z - nz * 0.42, MOVE.lowHeight)) return false;
    l.id = id;
    l.x = hit.x;
    l.y = y;
    l.z = hit.z;
    l.dx = -nx;
    l.dz = -nz;
    l.dist = hit.t - out;
    return true;
  }

  _startMantle() {
    const s = this._s,
      l = this._ledge,
      { pos, vel, move } = this,
      up = l.y - pos.y;
    s.t = 0;
    s.hop = 0;
    s.hopping = 0;
    s.cut = 0;
    s.sprung = 0;
    s.sx = pos.x;
    s.sy = pos.y;
    s.sz = pos.z;
    s.dx = l.dx;
    s.dz = l.dz;
    s.dist = l.dist - MOVE.radius - 0.03; // what is left to close before the chest meets the wall
    s.v1 = clamp(s.entry * 0.75, MOVE.mantleExit, 9);
    s.up0 = l.dist < 0 ? 0 : clamp(vel.y, -6, 7);
    s.up1 = 1.2;
    s.top = l.y + 0.02;
    s.riseT = l.dist < 0 ? 0.2 : 0; // swing out from under a cornice before pulling up
    s.crestT = s.riseT + 0.15 + 0.115 * up; // a low ledge is a quick hop, a high one a real pull
    s.goT = s.riseT + (s.crestT - s.riseT) * 0.72;
    s.endT = Math.max(s.crestT, s.goT + (2 * (MOVE.radius + 0.45)) / s.v1); // constant acceleration from rest to the exit speed
    move.kind = 'ledge';
    move.height = up;
    move.side = s.foot;
    move.t = 0;
    if (this.tether.on && this._ropeLength() < 7) this._releaseTether('arrive');
    if (this.state === 'wallrun') this._endWallrun();
    this._enter('mantle');
    this._emit('mantle', { height: up });
  }

  _mantle(dt) {
    const s = this._s,
      r = MOVE.radius,
      wall = s.dist + r + 0.03;
    s.t += dt;
    if (s.jumpBuffer > 0) s.hop = 1;
    const t = Math.min(s.t, s.endT),
      c = clamp(t / (s.riseT || s.crestT * 0.5)),
      go = Math.max(0, t - s.goT),
      pull = s.crestT - s.riseT;
    const along = s.dist * c * c * (3 - 2 * c) + (0.5 * s.v1 * go * go) / (s.endT - s.goT);
    let y = t < s.riseT ? s.sy : t < s.crestT ? hermite(s.sy, s.top, s.up0 * pull, s.up1 * pull, (t - s.riseT) / pull) : s.top;
    const gap = wall - along;
    if (go > 0 && gap < r) y = Math.max(y, s.top - r + Math.sqrt(r * r - Math.max(0, gap) ** 2)); // roll over the edge, not through it
    this._moveTo(s.sx + s.dx * along, y, s.sz + s.dz * along, dt);
    this.move.t = t / s.endT;
    if (t < s.endT) return;

    this._setPlanar(s.dx, s.dz, this._wish.mag > 0.2 || this.tether.on ? s.v1 : 1.5);
    this.vel.y = 0;
    s.climbFrom = s.top;
    s.fresh = 0;
    s.lockId = -1;
    this._arriveOnTop();
    if (s.hop && !s.low) this._jump('vault', MOVE.jump);
    this._finishStep(s.t - t);
  }

  // ---- walls ------------------------------------------------------------------------------------------------------

  /** In the air: a wall within arm's length is something to pull up on or to run along. True when a new state has begun. */
  _useWall() {
    const { vel, tether } = this,
      w = this._wish;
    let dx = w.x,
      dz = w.z,
      mag = w.mag;
    if (tether.on) {
      dx = tether.x - this.pos.x;
      dz = tether.z - this.pos.z;
      mag = length2(dx, dz);
      dx /= mag || 1;
      dz /= mag || 1;
    } // the rope knows where to
    if (mag < 0.3) return false;
    if (vel.y < 2.2 && vel.y > -MOVE.ledgeFall && this._findLedge(dx, dz, MOVE.ledgeMin, MOVE.ledgeMax)) {
      this._startMantle();
      return true;
    }
    return !tether.on && this._startWallrun();
  }

  /** Does the wall behind normal (nx, nz) reach from knee to head height here? */
  _isWall(nx, nz, dist) {
    const { pos, world } = this,
      hit = this._hit,
      max = dist + 0.3;
    for (let k = 0; k < 2; k++) {
      if (!world.raycast(pos.x, pos.y + (k ? 1.45 : 0.2), pos.z, -nx, 0, -nz, max, 0, hit) || hit.nx * nx + hit.nz * nz < 0.9) return false;
    }
    return true;
  }

  _lockWall(nx, nz, id) {
    const s = this._s;
    s.lockId = id;
    s.lockX = nx;
    s.lockZ = nz;
    s.lockD = nx * this.pos.x + nz * this.pos.z;
  }

  /** The same face cannot be used twice in a row. Faces are compared by plane, because one wall may be many boxes; a round tank is one face. */
  _isLocked(nx, nz, id) {
    const s = this._s;
    if (s.lockId < 0) return false;
    if (id === s.lockId && this.world.colliders[id].k === 'cyl') return true;
    return nx * s.lockX + nz * s.lockZ > 0.94 && Math.abs(nx * this.pos.x + nz * this.pos.z - s.lockD) < 1.6;
  }

  _startWallrun() {
    const { pos, vel, world } = this,
      s = this._s,
      w = this._wish,
      c = this._near,
      reach = MOVE.radius + MOVE.wallReach,
      speed = length2(vel.x, vel.z);
    if (w.ahead < 0.3 || speed < MOVE.wallrunMin || vel.y < -10 || this.stateT < 0.05) return false;
    world.capsule(pos.x, pos.y, pos.z, reach, 2 * reach, c);
    let best = -1,
      bestDist = Infinity;
    for (let i = 0; i < c.n; i++) {
      const id = c.id[i],
        dist = reach - c.depth[i],
        flat = length2(c.nx[i], c.nz[i]);
      if (dist >= bestDist || Math.abs(c.ny[i]) > 0.2 || world.flags[id] & F.NOWALLRUN) continue;
      if (world.colliders[id].k === 'cyl' ? world.colliders[id].r < MOVE.roundWall : c.corner[i]) continue;
      const nx = c.nx[i] / flat,
        nz = c.nz[i] / flat,
        out = vel.x * nx + vel.z * nz;
      if (out > 1.5 || out < -0.78 * speed) continue; // leaving it, or running into it too squarely
      const tx = vel.x - out * nx,
        tz = vel.z - out * nz,
        along = length2(tx, tz);
      if ((tx * w.x + tz * w.z) / along < 0.4 || (tx * w.fx + tz * w.fz) / along < 0.2) continue;
      if (this._isLocked(nx, nz, id) || !this._isWall(nx, nz, dist)) continue;
      best = i;
      bestDist = dist;
    }
    if (best < 0) return false;

    const flat = length2(c.nx[best], c.nz[best]),
      nx = c.nx[best] / flat,
      nz = c.nz[best] / flat,
      out = vel.x * nx + vel.z * nz;
    s.wallX = nx;
    s.wallZ = nz;
    s.wallId = c.id[best];
    s.wallStride = 0;
    s.wallSide = vel.x * nz - vel.z * nx < 0 ? 1 : -1;
    this._setPlanar(vel.x - out * nx, vel.z - out * nz, Math.max(speed, 1));
    this._lockWall(nx, nz, s.wallId);
    this.charges = this.maxCharges;
    this._enter('wallrun');
    this._showWall();
    this._emit('wallrun', { side: s.wallSide, surf: this.wall.surf });
    return true;
  }

  /** Publishes the wall in use, or null. */
  _showWall() {
    const s = this._s,
      v = this._wallView;
    if (this.state !== 'wallrun') {
      this.wall = null;
      return;
    }
    v.side = s.wallSide;
    v.nx = s.wallX;
    v.nz = s.wallZ;
    v.surf = this._surfaceOf(s.wallId);
    this.wall = v;
  }

  _wallrun(dt) {
    const { pos, vel, world } = this,
      s = this._s,
      hit = this._hit,
      t = this.stateT;
    if (s.jumpBuffer > 0) {
      this._endWallrun();
      this._wallJump();
      this._air(dt);
      return;
    }
    const found = world.raycast(pos.x, pos.y + 0.9, pos.z, -s.wallX, 0, -s.wallZ, MOVE.radius + MOVE.wallReach + 0.2, 0, hit);
    const gap = found ? hit.t * -(hit.nx * -s.wallX + hit.nz * -s.wallZ) - MOVE.radius : 0;
    if (
      !found ||
      Math.abs(hit.ny) > 0.25 ||
      world.flags[hit.id] & F.NOWALLRUN ||
      hit.nx * s.wallX + hit.nz * s.wallZ < 0.8 ||
      t > MOVE.wallrunTime ||
      this._wish.ahead < 0.2 ||
      this._input.slideHit
    ) {
      this._endWallrun();
      if (t > MOVE.wallrunTime) {
        vel.x += s.wallX * 1.2;
        vel.z += s.wallZ * 1.2;
      } // out of grip: step off the wall
      this._enter('air');
      this._air(dt);
      return;
    }
    const flat = length2(hit.nx, hit.nz),
      nx = hit.nx / flat,
      nz = hit.nz / flat;
    s.wallX = nx;
    s.wallZ = nz;
    s.wallId = hit.id;
    this._lockWall(nx, nz, hit.id);
    this._showWall();

    // along the wall: bring it up to running speed, let anything faster fade slowly
    const out = vel.x * nx + vel.z * nz,
      tx = vel.x - out * nx,
      tz = vel.z - out * nz,
      v = length2(tx, tz);
    const along =
      v < MOVE.wallrunSpeed ? Math.min(MOVE.wallrunSpeed, v + 14 * dt) : MOVE.wallrunSpeed + (v - MOVE.wallrunSpeed) * Math.exp(-0.25 * dt);
    this._setPlanar(tx, tz, along);
    // up the wall: a jump keeps its own arc until it meets the run's gentle one
    const rise = MOVE.wallrunRise - MOVE.wallrunGravity * t;
    vel.y = vel.y > rise ? Math.max(rise, vel.y - MOVE.gravity * dt) : Math.min(rise, vel.y + 34 * dt);
    if (vel.y > 0 && !world.raycast(pos.x, pos.y + 1.3, pos.z, -nx, 0, -nz, gap + MOVE.radius + 0.4, 0, hit)) vel.y = 0; // stay below the top edge
    const pull = clamp((gap - MOVE.wallGap) * 14, -3, 4);
    vel.x -= nx * pull;
    vel.z -= nz * pull;

    const keep = vel.y;
    this._fly(dt, 0);
    if (this.state !== 'wallrun') {
      this._endWallrun();
      return;
    } // ran down onto a roof
    vel.x += nx * pull;
    vel.z += nz * pull;
    if (length2(vel.x, vel.z) < along * 0.6 || vel.y < keep - 2) {
      this._endWallrun();
      this._enter('air');
      return;
    } // something is in the way
    this._wallSteps(dt, along);
  }

  _wallSteps(dt, speed) {
    const s = this._s,
      before = s.wallStride;
    s.wallStride += (speed * dt) / strideLength(speed);
    if (Math.floor(before) !== Math.floor(s.wallStride) || before === 0) {
      s.foot = -s.foot;
      this._emit('wallstep', { side: s.wallSide, foot: s.foot, surf: this.wall.surf });
    }
  }

  _endWallrun() {
    this._s.wallCoyote = MOVE.jumpBuffer;
    this.wall = null;
    this._emit('wallend', {});
  }

  /** Off the wall, towards where the player looks but always clear of it. */
  _wallJump() {
    const s = this._s,
      w = this._wish,
      nx = s.wallX,
      nz = s.wallZ,
      away = w.fx * nx + w.fz * nz;
    const sx = w.fx - away * nx,
      sz = w.fz - away * nz,
      side = length2(sx, sz);
    const angle = Math.max(Math.asin(clamp(away, -1, 1)), MOVE.wallJumpAngle),
      k = side > 0.3 ? Math.cos(angle) / side : 0;
    const speed = Math.max(this.speed, side > 0.3 || away > 0 ? MOVE.wallrunSpeed : 5.5) + 0.4;
    this._setPlanar(sx * k + nx * Math.sin(angle), sz * k + nz * Math.sin(angle), speed);
    this._lockWall(nx, nz, s.wallId);
    this._jump('wall', MOVE.wallJump * MOVE.wallTiring ** s.wallJumps);
    s.steerLock = MOVE.wallJumpHold;
    s.wallJumps++;
    s.climbFrom = this.pos.y;
    s.fresh = 0;
  }

  _climbFromAir() {
    const b = this._bump,
      w = this._wish;
    if (Math.abs(b.ny) < 0.3 && w.mag > 0.3 && -(w.x * b.nx + w.z * b.nz) > MOVE.squarely && -(w.fx * b.nx + w.fz * b.nz) > 0.5) this._startClimb(b);
  }

  /** Runs up the wall that was just hit, or catches it on the way down. How far the run carries counts from where the feet last stood; after that the glove holds. */
  _startClimb(bump) {
    const { pos, vel, world } = this,
      s = this._s,
      l = length2(bump.nx, bump.nz),
      nx = bump.nx / l,
      nz = bump.nz / l,
      flags = world.flags[bump.id],
      rungs = (flags & F.CLIMB) !== 0;
    if ((flags & F.NOWALLRUN && !rungs) || vel.y < -MOVE.gripCatch) return false;
    const rise = s.fresh ? MOVE.climbRise : Math.min(MOVE.climbRise, s.climbFrom + MOVE.climbRise - pos.y),
      again = this._isLocked(nx, nz, bump.id);
    const run = rise > 0.1 && !again && vel.y > -9 ? Math.sqrt(2 * MOVE.climbGravity * rise) : 0,
      holds = rungs || (s.grip > 0.4 && !(flags & F.SMOOTH));
    if ((run === 0 && !holds) || vel.y > Math.max(run, MOVE.gripLeap)) return false;
    if (!world.raycast(pos.x, pos.y + MOVE.vaultMax + 0.1, pos.z, -nx, 0, -nz, MOVE.radius + 0.3, 0, this._hit)) return false;
    const resumed = s.wallCoyote > 0 && bump.id === s.wallId; // lost touch for a moment at the edge of a ladder: nothing new has begun
    s.wallX = nx;
    s.wallZ = nz;
    s.wallId = bump.id;
    s.wallStride = 0;
    s.slip = 0;
    s.gripping = run > MOVE.gripUp ? 0 : 1;
    if (again && !resumed) s.grip -= 0.4; // letting go and catching the same wall again is no way to rest
    this._lockWall(nx, nz, bump.id);
    vel.x = 0;
    vel.y = vel.y < -4 ? vel.y * 0.45 : Math.max(run, MOVE.gripUp);
    vel.z = 0;
    this._enter('climb');
    if (!resumed) this._emit('climb', { surf: this._surfaceOf(bump.id) });
    return true;
  }

  _climb(dt) {
    const { pos, vel, world } = this,
      s = this._s,
      w = this._wish,
      hit = this._hit;
    let nx = s.wallX,
      nz = s.wallZ;
    const facing = -(w.fx * nx + w.fz * nz); // 1 = looking straight at the wall
    if (s.jumpBuffer > 0) {
      if (!(facing > 0.5 && w.ahead > 0.3 && s.grip > 1 && !this.tether.on)) {
        this._wallJump();
        this._air(dt);
        return;
      }
      s.jumpBuffer = 0;
      s.gripping = 0;
      s.grip -= 0.8;
      vel.y = MOVE.gripLeap;
      this._emit('climb', { surf: this._surfaceOf(s.wallId) }); // a leap further up
    }
    if (this._input.slideHit) {
      this._letGoOfWall(1.6);
      this._air(dt);
      return;
    }
    const ledge = this._findLedge(-nx, -nz, MOVE.ledgeMin, MOVE.ledgeMax),
      into = this.tether.on ? 1 : -(w.x * nx + w.z * nz) * w.mag,
      rising = into > 0.3;
    if (
      rising &&
      ((ledge && (this._ledge.y - pos.y < MOVE.easyLedge || vel.y < 1.6 || s.gripping)) ||
        (!ledge && (vel.y < 1.6 || s.gripping) && this._findCornice(nx, nz)))
    ) {
      this._startMantle();
      this._mantle(dt);
      return;
    }
    const reach = MOVE.radius + 0.4,
      low = world.raycast(pos.x, pos.y + 0.5, pos.z, -nx, 0, -nz, reach, 0, hit);
    if (!low && !world.raycast(pos.x, pos.y + 1.2, pos.z, -nx, 0, -nz, reach, 0, hit)) {
      this._letGoOfWall(0);
      this._air(dt);
      return;
    }
    const flags = world.flags[hit.id],
      rungs = (flags & F.CLIMB) !== 0;
    if (Math.abs(hit.ny) < 0.2) {
      const l = length2(hit.nx, hit.nz);
      if ((hit.nx * nx + hit.nz * nz) / l > 0.5) {
        nx = s.wallX = hit.nx / l;
        nz = s.wallZ = hit.nz / l;
      }
    } // round a tank or a soft corner
    s.wallId = hit.id;
    if (!s.gripping) {
      // still carried by the run
      if (!rising) {
        this._letGoOfWall(0);
        this._air(dt);
        return;
      }
      if (vel.y > MOVE.gripUp) {
        vel.x = -nx;
        vel.z = -nz;
        this._fly(dt, MOVE.climbGravity);
        return;
      } // keep the hands on it
      if (!rungs && (flags & F.SMOOTH || s.grip <= 0)) {
        if (vel.y < 0.3) {
          this._letGoOfWall(0);
          this._air(dt);
          return;
        }
        vel.x = -nx;
        vel.z = -nz;
        this._fly(dt, MOVE.climbGravity);
        return;
      }
      s.gripping = 1;
    }
    // hand over hand: up and down along the wall, sideways along it, or hanging there to look around
    const away = facing < -0.2,
      up = away ? 0 : into,
      side = away ? 0 : (w.x * nz - w.z * nx) * w.mag,
      moving = Math.abs(up) > 0.25 || Math.abs(side) > 0.25,
      fast = this._input.sprint ? MOVE.gripSprint : 1;
    if (!rungs) s.grip = tick(s.grip, dt * (moving ? fast * fast : MOVE.gripHang));
    if (s.grip <= 0 && !rungs) {
      // no strength left: the hands slide, and then they let go
      s.slip += dt;
      if (s.slip > 0.7) {
        this._letGoOfWall(0.8);
        this._air(dt);
        return;
      }
      vel.x = -nx;
      vel.z = -nz;
      vel.y = Math.max(vel.y - 9 * dt, -MOVE.gripSlip);
      this._fly(dt, 0);
      return;
    }
    const want = (up > 0 ? MOVE.gripUp : MOVE.gripDown) * (Math.abs(up) > 0.25 ? up : 0) * fast,
      along = (Math.abs(side) > 0.25 ? side : 0) * MOVE.gripSide * fast;
    const pace = 0.62 + 0.6 * Math.abs(Math.sin(Math.PI * s.wallStride)),
      before = Math.floor(s.wallStride); // every pull has a start and an end
    let tx = nz * along,
      tz = -nx * along;
    if (
      along &&
      !world.raycast(pos.x + Math.sign(along) * nz * 0.45, pos.y + 0.9, pos.z - Math.sign(along) * nx * 0.45, -nx, 0, -nz, reach + 0.5, 0, hit)
    )
      tx = tz = 0; // the wall ends there
    if (rungs && !along) {
      // a ladder may lean to one side: stay in the middle of it
      const { p, q } = world.colliders[hit.id],
        axis = qRot(q, UP),
        t = (pos.y + 0.9 - p[1]) / axis[1],
        off = clamp(((p[0] + axis[0] * t - pos.x) * nz - (p[2] + axis[2] * t - pos.z) * nx) * 5, -1.6, 1.6);
      tx = nz * off;
      tz = -nx * off;
    }
    vel.y += (want * pace - vel.y) * (1 - Math.exp(-14 * dt));
    vel.x = -nx + tx * pace;
    vel.z = -nz + tz * pace;
    s.wallStride += (length2(vel.y, tx || tz ? along * pace : 0) * dt) / MOVE.armPull;
    if (moving && Math.floor(s.wallStride) !== before) {
      s.foot = -s.foot;
      this._emit('wallstep', { side: s.foot, foot: s.foot, surf: this._surfaceOf(s.wallId) });
    }
    this._fly(dt, 0);
  }

  /** Back into the air, still able to jump off for a moment. push: metres per second away from the wall. */
  _letGoOfWall(push) {
    const s = this._s,
      { vel } = this;
    vel.x = s.wallX * push;
    vel.z = s.wallZ * push;
    s.wallCoyote = MOVE.jumpBuffer;
    s.gripping = 0;
    this._enter('air');
  }

  // ---- trains -----------------------------------------------------------------------------------------------------

  /** What is underfoot: the city, or the roof of a passing train. Trains have ids below -1: mover i is -2 - i. */
  _support(x, y, z, r, up, down, lip, out) {
    let found = this.world.support(x, y, z, r, up, down, lip, out);
    if (!this.movers) return found;
    for (let i = 0; i < this.movers.length; i++) {
      const { p, h, car } = this.movers[i],
        dx = x - p[0],
        dz = z - p[2],
        top = p[1] + h[1];
      if (top > y + up || top < y - down || (found && top <= out.y) || dx * dx + dz * dz > 400) continue;
      if (Math.abs(dx * car.dir[0] + dz * car.dir[2]) > h[2] + 0.1 || Math.abs(dx * car.dir[2] - dz * car.dir[0]) > h[0] + 0.1) continue;
      found = true;
      out.y = top;
      out.nx = 0;
      out.ny = 1;
      out.nz = 0;
      out.id = -2 - i;
      out.firm = true;
    }
    return found;
  }

  /** On a train roof everything happens relative to the train. It takes the body along, round bends too, and stepping on or off changes the frame. */
  _carry(dt) {
    const s = this._s,
      { pos, vel, movers } = this,
      on = this.grounded && s.ground < -1 ? -2 - s.ground : -1;
    if (on !== s.mover) {
      const from = movers[s.mover]?.v ?? STILL,
        to = movers[on]?.v ?? STILL;
      vel.x += from[0] - to[0];
      vel.z += from[2] - to[2];
      s.mover = on;
      if (on >= 0) this._setPlanar(vel.x, vel.z, Math.min(length2(vel.x, vel.z), MOVE.boarding)); // the glove takes the worst out of it
    }
    if (on < 0) return;
    const { p, h, v, spin } = movers[on],
      rx = pos.x - p[0],
      rz = pos.z - p[2];
    pos.x += (v[0] + spin * rz) * dt;
    pos.z += (v[2] - spin * rx) * dt;
    pos.y = p[1] + h[1];
    this.yaw += spin * dt;
  }

  /** Whoever stands in the way of a train is shoved off to the side, never run over. */
  _stepAside() {
    const { pos, vel, movers } = this,
      r = MOVE.radius;
    for (let i = 0; i < movers.length; i++) {
      const { p, h, v, car } = movers[i],
        dx = pos.x - p[0],
        dz = pos.z - p[2];
      if (dx * dx + dz * dz > 400 || pos.y > p[1] + h[1] - 0.05 || pos.y + this.height < p[1] - h[1]) continue;
      const along = dx * car.dir[0] + dz * car.dir[2],
        side = dx * car.dir[2] - dz * car.dir[0],
        deep = h[0] + r - Math.abs(side);
      if (deep <= 0 || Math.abs(along) > h[2] + r) continue;
      const out = side < 0 ? -1 : 1,
        nx = car.dir[2] * out,
        nz = -car.dir[0] * out,
        away = vel.x * nx + vel.z * nz;
      pos.x += nx * deep;
      pos.z += nz * deep;
      const push = (this.tether.on ? 0 : Math.min(MOVE.shove, length2(v[0], v[2]))) - away; // a train that stands is simply a wall
      if (push > 0) {
        vel.x += nx * push;
        vel.z += nz * push;
      }
    }
  }

  // ---- tether -----------------------------------------------------------------------------------------------------

  _useTether(input) {
    const s = this._s,
      a = this.aim;
    if (this.tether.on) {
      if (!input.tether) this._releaseTether('release');
      return;
    }
    if (input.tetherHit) s.tetherBuffer = MOVE.tetherBuffer;
    else if (s.tetherBuffer <= 0 || !input.tether) return;
    if (this.state === 'vault' || this.state === 'mantle') return;
    if (this.charges <= 0) {
      if (input.tetherHit) this._emit('tether-empty', {});
      return;
    }
    this._takeAim();
    if (a.ok || input.tetherHit) this._emit('tether-fire', { x: a.x, y: a.y, z: a.z, hit: a.ok });
    if (a.ok) this._attach();
  }

  _attach() {
    const s = this._s,
      t = this.tether,
      a = this.aim,
      { vel } = this;
    if (this.grounded) vel.y = Math.max(vel.y, 3.4); // hop, so that the pull does not start by scraping over the roof
    this._letGo();
    this._enter('air');
    t.on = true;
    t.x = a.x;
    t.y = a.y;
    t.z = a.z;
    t.t = 0;
    t.node = a.node;
    s.node = s.aimNode;
    s.lift = a.node ? 0 : this._edgeAbove(a.x, a.y, a.z);
    t.len = this._ropeLength();
    s.tetherBuffer = 0;
    s.ropeX = 0;
    s.ropeY = 0;
    s.ropeZ = 0;
    s.snagged = 0;
    s.lockId = -1;
    s.zipLast = -1;
    s.wallJumps = 0;
    s.fresh = 1;
    s.hopping = 0;
    s.cut = 0;
    s.sprung = 0;
    s.float = 0;
    s.coyote = 0;
    s.wallCoyote = 0;
    this.charges--;
    a.ok = false;
    this._emit('tether-on', { x: t.x, y: t.y, z: t.z, surf: a.surf, node: t.node });
  }

  /** Grabbing a wall just below a roof edge means "up there". Returns how far to raise the pull so that the feet arrive above the edge, or 0. */
  _edgeAbove(x, y, z) {
    const { pos, world } = this,
      dx = x - pos.x,
      dz = z - pos.z,
      d = length2(dx, dz),
      hit = this._hit;
    if (d < 1) return 0;
    const ix = (dx / d) * 0.15,
      iz = (dz / d) * 0.15; // a little way behind the face that was hit
    if (!world.ground(x + ix, z + iz, y + MOVE.edgeAbove, MOVE.edgeAbove + 0.1, hit)) return 0;
    const edge = hit.y;
    return this._fits(x + ix, edge + 0.1, z + iz, MOVE.lowHeight) ? edge + MOVE.edgeClear + MOVE.chest - y : 0;
  }

  /** Distance from the chest to where the rope pulls it. */
  _ropeLength() {
    const t = this.tether,
      { pos } = this;
    return length3(t.x - pos.x, t.y + this._s.lift - pos.y - MOVE.chest, t.z - pos.z);
  }

  /**
   * A steady pull towards the point. Not a pendulum: the rope only ever gets shorter, so passing the point swings the body around it.
   * A node may ride on something that moves: the game updates its `p` and may give it a velocity `v`, and the body is dragged along.
   */
  _pullTether(dt) {
    const t = this.tether,
      s = this._s,
      { pos, vel } = this,
      [nx, ny, nz] = t.node?.v ?? STILL;
    if (t.node) [t.x, t.y, t.z] = t.node.p;
    const far = this._ropeLength(),
      riding = !!t.node?.moving;
    t.t += dt;
    if (far < MOVE.arrive && !riding) {
      this._releaseTether('arrive');
      return;
    }
    if (t.t > (riding ? MOVE.rideTime : MOVE.tetherTime)) {
      this._releaseTether('timeout');
      return;
    }
    t.len = Math.min(t.len, far);
    const dx = (t.x - pos.x) / far,
      dy = (t.y + s.lift - pos.y - MOVE.chest) / far,
      dz = (t.z - pos.z) / far;
    let along = (vel.x - nx) * dx + (vel.y - ny) * dy + (vel.z - nz) * dz;
    // past a hook or a lamp: let go and fly on. Nobody wants to circle a balloon until the glove gives up
    if (along < 0 && t.node && !riding && far < MOVE.passing) {
      this._releaseTether('arrive');
      return;
    }
    if (along < 0) {
      vel.x -= dx * along;
      vel.y -= dy * along;
      vel.z -= dz * along;
      along = 0;
    }

    // sideways: fade a little so the body goes where it was sent, and steer with the look and the strafe keys
    const w = this._wish,
      l = this._look,
      fade = 1 - Math.exp(-MOVE.sideDrag * dt),
      ahead = clamp(w.ahead),
      a = MOVE.tetherSteer * dt;
    vel.x -= (vel.x - nx - dx * along) * fade;
    vel.y -= (vel.y - ny - dy * along) * fade;
    vel.z -= (vel.z - nz - dz * along) * fade;
    const ux = l.x * ahead - w.fz * this._input.mx,
      uy = l.y * ahead,
      uz = l.z * ahead + w.fx * this._input.mx,
      u = ux * dx + uy * dy + uz * dz;
    vel.x += (ux - dx * u) * a;
    vel.y += (uy - dy * u) * a;
    vel.z += (uz - dz * u) * a;

    // a ride ends in hanging below the grip, not in letting go of it
    const cap = riding ? clamp((far - MOVE.dangle) * 2.2, 0, MOVE.pullCap) : Math.min(MOVE.pullCap, MOVE.arriveSpeed + MOVE.arriveSlope * far);
    const pull = along > cap ? (cap - along) * (1 - Math.exp(-12 * dt)) : MOVE.pull * Math.min(1, (cap - along) / 5) * dt; // eases into the top speed
    this._pullAlong(dx, dy, dz, pull);
  }

  /** Applies the pull. When something is in the way the rope bends around it, so it drags along that surface, and upwards when nothing else is left. */
  _pullAlong(dx, dy, dz, pull) {
    const s = this._s,
      { vel } = this,
      into = dx * s.ropeX + dy * s.ropeY + dz * s.ropeZ;
    if (into < 0 && pull > 0) {
      dx -= into * s.ropeX;
      dy -= into * s.ropeY;
      dz -= into * s.ropeZ;
      if (Math.abs(s.ropeY) < 0.5) dy = Math.max(dy, 0.35);
      const k = 1 / Math.max(0.2, length3(dx, dy, dz));
      dx *= k;
      dy *= k;
      dz *= k;
    }
    vel.x += dx * pull;
    vel.y += dy * pull;
    vel.z += dz * pull;
  }

  /** The faster the pull, the straighter the line: gravity on the rope fades with speed, otherwise long level throws would end far below their point. */
  _ropeGravity() {
    const { vel } = this;
    return MOVE.gravity * MOVE.pullGravity * (1 - 0.8 * clamp(length3(vel.x, vel.y, vel.z) / MOVE.pullCap));
  }

  /** After moving on the rope: remember what blocks the way. If the body arrives at a wall instead of the point, carry on up the wall. */
  _bendRope(dt) {
    const s = this._s,
      b = this._bump,
      t = this.tether;
    const blocked = b.into > 0.05 && (t.x - this.pos.x) * b.nx + (t.y + s.lift - this.pos.y - MOVE.chest) * b.ny + (t.z - this.pos.z) * b.nz < 0;
    s.ropeX = blocked ? b.nx : 0;
    s.ropeY = blocked ? b.ny : 0;
    s.ropeZ = blocked ? b.nz : 0;
    s.snagged = blocked ? s.snagged + dt : tick(s.snagged, dt);
    if (!blocked) return;
    const { vel } = this,
      near = this._ropeLength() < 4.5,
      stuck = s.snagged > 0.3 && length3(vel.x, vel.y, vel.z) < 3;
    if (!near && !stuck) return;
    this._releaseTether('arrive');
    if (Math.abs(b.ny) < 0.3) this._startClimb(b);
  }

  _releaseTether(reason) {
    const t = this.tether,
      s = this._s,
      { vel } = this,
      l = this._look;
    if (reason === 'arrive' && t.node) {
      const v = length2(vel.x, vel.z);
      if (v > MOVE.arriveMax) {
        vel.x *= MOVE.arriveMax / v;
        vel.z *= MOVE.arriveMax / v;
      }
    } // whoever holds on until the end wants to land, not to fly
    t.on = false;
    t.node = null;
    s.node = -1;
    s.snagged = 0;
    if (reason === 'arrive')
      vel.y = Math.max(vel.y, clamp(vel.y + 3, 3.5, 7)); // a small pop, enough to clear the edge that was grabbed
    else if (t.t > MOVE.boostAfter && this.state === 'air') {
      const k = MOVE.releaseBoost;
      vel.x += l.x * k;
      vel.y += l.y * k;
      vel.z += l.z * k;
    }
    this._emit('tether-off', { reason, speed: length3(vel.x, vel.y, vel.z) });
  }

  /** Works out what the tether would hit: a node near the crosshair, whatever is straight ahead, or a near miss. */
  _takeAim() {
    const a = this.aim,
      s = this._s,
      l = this._look,
      w = this._wish;
    a.ok = false;
    s.aimNode = -1;
    s.aimId = -1;
    if (!this._aimAtNode() && !this._aimAlong(l.x, l.y, l.z)) {
      // roof edges are thin from below: feel around the crosshair, starting with the direction that worked last time so that the aim holds still
      const rx = -w.fz,
        rz = w.fx,
        ux = -l.y * w.fx,
        uy = Math.cos(this.pitch),
        uz = -l.y * w.fz;
      for (let i = 0; i < NEAR_MISS.length && !a.ok; i++) {
        const k = (s.aimRay + i) % NEAR_MISS.length,
          [h, v] = NEAR_MISS[k],
          x = l.x + rx * h + ux * v,
          y = l.y + uy * v,
          z = l.z + rz * h + uz * v,
          n = 1 / length3(x, y, z);
        if (this._aimAlong(x * n, y * n, z * n)) s.aimRay = k;
      }
    }
    if (!a.ok) {
      const { pos } = this;
      a.dist = this.range;
      a.x = pos.x + l.x * a.dist;
      a.y = pos.y + this.eyeH + l.y * a.dist;
      a.z = pos.z + l.z * a.dist;
    }
    this._nameAim();
  }

  _nameAim() {
    const s = this._s,
      a = this.aim;
    a.node = this.kit.anchors[s.aimNode] ?? null;
    a.surf = a.node ? 'metal' : (this.world.colliders[s.aimId]?.s ?? '');
  }

  _aimAlong(dx, dy, dz) {
    const { pos, world } = this,
      a = this.aim,
      hit = this._hit;
    if (!world.raycast(pos.x, pos.y + this.eyeH, pos.z, dx, dy, dz, this.range, 0, hit) || hit.t < MOVE.minThrow || world.flags[hit.id] & F.NOTETHER)
      return false;
    a.ok = true;
    a.x = hit.x;
    a.y = hit.y;
    a.z = hit.z;
    a.dist = hit.t;
    this._s.aimId = hit.id;
    return true;
  }

  /** Nodes pull the aim in from about 7 degrees away, and from a little further when they are close. */
  _aimAtNode() {
    const { pos, world, range } = this,
      l = this._look,
      a = this.aim,
      nodes = this.kit.anchors,
      ey = pos.y + this.eyeH;
    let best = -1,
      bestOff = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i].p,
        x = p[0] - pos.x,
        y = p[1] - ey,
        z = p[2] - pos.z,
        d = length3(x, y, z);
      if (d > range || d < MOVE.minThrow) continue;
      const cos = (x * l.x + y * l.y + z * l.z) / d,
        off = 1 - cos,
        wide = (7 + 5 * (1 - d / range)) * DEG;
      if (off < bestOff && off < 0.5 * wide * wide && !world.raycast(pos.x, ey, pos.z, x / d, y / d, z / d, d - 0.5, 0, this._hit)) {
        best = i;
        bestOff = off;
      }
    }
    if (best < 0) return false;
    const p = nodes[best].p;
    a.ok = true;
    a.x = p[0];
    a.y = p[1];
    a.z = p[2];
    a.dist = length3(p[0] - pos.x, p[1] - ey, p[2] - pos.z);
    this._s.aimNode = best;
    return true;
  }

  // ---- ziplines, updrafts, springs --------------------------------------------------------------------------------

  /** Catches a cable that passes within reach of the raised hands. */
  _grabZipline() {
    const s = this._s,
      { pos, vel } = this;
    if (s.zipLock > 0 || this.tether.on) return false;
    for (let i = 0; i < this._zips.length; i++) {
      if (i === s.zipLast) continue; // whoever let go of a cable wants to be rid of it until they have touched something else
      const z = this._zips[i],
        hx = pos.x - z.ax,
        hy = pos.y + MOVE.hang - 0.1 - z.ay,
        hz = pos.z - z.az;
      const at = clamp(hx * z.dx + hy * z.dy + hz * z.dz, 0, z.len),
        ox = hx - z.dx * at,
        oy = hy - z.dy * at + cableSag(z, at),
        oz = hz - z.dz * at;
      const along = vel.x * z.dx + vel.y * z.dy + vel.z * z.dz;
      if (at > z.len - 3 || along < -4 || ox * ox + oy * oy + oz * oz > MOVE.zipGrab * MOVE.zipGrab) continue; // too late, wrong way, out of reach
      s.zip = i;
      s.zipAt = at;
      s.zipV = Math.max(5, along);
      s.offX = ox;
      s.offY = oy + 0.1;
      s.offZ = oz;
      s.offVX = vel.x - z.dx * s.zipV;
      s.offVY = vel.y - z.dy * s.zipV;
      s.offVZ = vel.z - z.dz * s.zipV;
      this._recharge();
      s.fresh = 1;
      s.zipLast = i;
      this._enter('zip');
      this._emit('zip', { on: true, speed: s.zipV });
      return true;
    }
    return false;
  }

  _ride(dt) {
    const s = this._s,
      z = this._zips[s.zip],
      { pos } = this;
    if (s.jumpBuffer > 0) {
      this._leaveZipline(5.5);
      s.jumpBuffer = 0;
      this._air(dt);
      return;
    }
    const want = clamp(MOVE.zipMin + 24 * Math.max(0, -z.dy), MOVE.zipMin, MOVE.zipMax);
    s.zipV += clamp(want - s.zipV, -2 * dt, 10 * dt);
    s.zipV = Math.min(s.zipV, Math.max(MOVE.zipEnd + (z.len - s.zipAt) * 1.3, 0)); // the trolley brakes towards the end, so that you arrive on the roof and not behind it
    s.zipAt += s.zipV * dt;
    if (s.zipAt > z.len - 1) {
      this._leaveZipline(4);
      this._air(dt);
      return;
    }
    const k = MOVE.zipSwing; // a damped spring swings the body in under the cable from whatever speed it arrived with
    s.offVX -= (k * k * s.offX + 2 * k * s.offVX) * dt;
    s.offX += s.offVX * dt;
    s.offVY -= (k * k * s.offY + 2 * k * s.offVY) * dt;
    s.offY += s.offVY * dt;
    s.offVZ -= (k * k * s.offZ + 2 * k * s.offVZ) * dt;
    s.offZ += s.offVZ * dt;
    this._moveTo(
      z.ax + z.dx * s.zipAt + s.offX,
      z.ay + z.dy * s.zipAt - cableSag(z, s.zipAt) - MOVE.hang + s.offY,
      z.az + z.dz * s.zipAt + s.offZ,
      dt,
    );
    if (this.stateT < MOVE.zipLegs && this._support(pos.x, pos.y, pos.z, MOVE.radius, 0.9, 0.05, MOVE.lip, this._floor)) {
      // legs tucked up while the cable still passes over the roof it starts from
      const lift = this._floor.y + 0.12 - pos.y;
      if (lift > 0) {
        pos.y += lift;
        s.offY += lift;
        s.offVY = Math.max(0, s.offVY);
      }
    }
    const x = pos.x,
      y = pos.y,
      v = pos.z;
    this._collide(false);
    if (length3(pos.x - x, pos.y - y, pos.z - v) > 0.02 || this._support(pos.x, pos.y, pos.z, MOVE.radius, 0.1, 0, MOVE.lip, this._floor))
      this._leaveZipline(0.5);
  }

  _leaveZipline(up) {
    const s = this._s,
      z = this._zips[s.zip],
      flat = length2(z.dx, z.dz) || 1;
    this._setPlanar(z.dx, z.dz, s.zipV * Math.max(0.85, flat));
    this.vel.y = up;
    s.zip = -1;
    s.zipLock = MOVE.zipLock;
    s.climbFrom = this.pos.y;
    this._enter('air');
    this._emit('zip', { on: false, speed: s.zipV });
  }

  /** Notices when the body enters or leaves a column of rising air. */
  _meetUpdrafts() {
    const s = this._s,
      { pos, vel } = this,
      drafts = this.kit.updrafts;
    let inside = -1;
    if (!this.tether.on && this.state !== 'zip') {
      for (let i = 0; i < drafts.length && inside < 0; i++) {
        const u = drafts[i],
          x = pos.x - u.p[0],
          z = pos.z - u.p[2];
        if (x * x + z * z < u.r * u.r && pos.y > u.p[1] - 0.6 && pos.y < u.p[1] + u.h) inside = i;
      }
    }
    const fresh = inside !== s.draft;
    if (inside >= 0 && (this.grounded || (fresh && this.state === 'climb'))) {
      // it takes along everybody who stands in it, also those who were in it before they stood: they pulled themselves up onto the fan
      this._letGo();
      this._enter('air');
      vel.y = Math.max(vel.y, 2);
    }
    if (!fresh) return;
    if (inside < 0) {
      s.float = MOVE.floatTime;
      this._emit('updraft', { on: false, v: vel.y });
    } else {
      this._recharge();
      s.fresh = 1;
      this._emit('updraft', { on: true, v: drafts[inside].v });
    }
    s.draft = inside;
  }

  _rideUpdraft(dt) {
    const u = this.kit.updrafts[this._s.draft],
      { pos, vel } = this,
      left = u.p[1] + u.h - pos.y,
      free = 1 - 0.7 * this._wish.mag;
    const want = Math.min(u.v, Math.sqrt(16 + 24 * left)); // brakes towards the top, so that it sets the body down in the air instead of shooting it out
    vel.y += (want - vel.y) * (1 - Math.exp(-(vel.y > want ? 14 : 4) * dt));
    vel.x += ((u.p[0] - pos.x) * 5 * free - vel.x * 1.6) * dt; // gather the body towards the middle, less so while it steers
    vel.z += ((u.p[2] - pos.z) * 5 * free - vel.z * 1.6) * dt;
  }

  _meetSprings() {
    const s = this._s,
      { pos, vel } = this,
      springs = this.kit.springs;
    if (s.springLock > 0 || vel.y > 3 || this.state === 'zip' || this.state === 'vault' || this.state === 'mantle') return;
    for (let i = 0; i < springs.length; i++) {
      const k = springs[i],
        x = pos.x - k.p[0],
        z = pos.z - k.p[2],
        y = pos.y - k.p[1];
      if (x * x + z * z > k.r * k.r || y < -0.6 || y > 0.6) continue;
      this._letGo();
      this._recharge();
      if (k.dir && length2(k.dir[0], k.dir[2]) > 0.1) this._setPlanar(k.dir[0], k.dir[2], Math.max(length2(vel.x, vel.z), 7));
      vel.y = k.v;
      s.sprung = 1;
      s.springLock = 0.4;
      s.fresh = 1;
      s.coyote = 0;
      this._enter('air');
      this._emit('jump', { kind: 'spring', speed: length2(vel.x, vel.z) });
      return;
    }
  }

  /** Ends whatever the body is holding on to, with the events that belong to it. */
  _letGo() {
    const s = this._s;
    if (this.tether.on) this._releaseTether('release');
    if (this.state === 'wallrun') this._endWallrun();
    if (this.state === 'slide') this._endSlide();
    if (this.state === 'zip') {
      this._emit('zip', { on: false, speed: s.zipV });
      s.zip = -1;
      s.zipLock = MOVE.zipLock;
    }
    this.wall = null;
  }

  // ---- water ------------------------------------------------------------------------------------------------------

  _splash() {
    const { pos, vel } = this;
    this._letGo();
    this._enter('air');
    this.drowning = 1e-3;
    this._emit('splash', { x: pos.x, z: pos.z, speed: length3(vel.x, vel.y, vel.z) });
  }

  /** A slow second under water, then back to the last safe roof. */
  _sink(dt) {
    const { pos, vel } = this,
      k = Math.exp(-5 * dt);
    vel.x *= k;
    vel.z *= k;
    vel.y = -0.7 + (vel.y + 0.7) * k * k;
    pos.x += vel.x * dt;
    pos.y += vel.y * dt;
    pos.z += vel.z * dt;
    this._collide(false);
    this.speed = length2(vel.x, vel.z);
    this.drowning = Math.min(1, this.drowning + dt / MOVE.drownTime);
    if (this.drowning === 1) this.respawn();
  }

  /** Remembers this spot as a place to come back to, if it is wide, level and clear of edges. */
  _rememberSafeSpot(dt) {
    const s = this._s;
    s.safeT += dt;
    if (s.safeT < 0.2) return;
    s.safeT = 0;
    if (this.state === 'ground' && this.stateT >= 0.15 && !s.low && s.gy >= 0.94) this._markSafe();
  }

  /** Stores this spot, unless an edge is near. */
  _markSafe() {
    const s = this._s,
      { pos, vel, world } = this;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      if (!world.ground(pos.x + Math.cos(a) * 1.2, pos.z + Math.sin(a) * 1.2, pos.y + 0.5, 1, this._hit)) return;
    }
    s.safeX = pos.x;
    s.safeY = pos.y;
    s.safeZ = pos.z;
    s.safeYaw = this.speed > 2 ? Math.atan2(-vel.x, -vel.z) : this.yaw;
  }

  // ---- bookkeeping ------------------------------------------------------------------------------------------------

  _finish(dt) {
    const { vel } = this,
      s = this._s,
      v = length3(vel.x, vel.y, vel.z);
    if (v > MOVE.topSpeed) {
      const k = MOVE.topSpeed / v;
      vel.x *= k;
      vel.y *= k;
      vel.z *= k;
    }
    this.speed = length2(vel.x, vel.z);
    s.entry = Math.max(this.speed, s.entry - 5 * dt);
    if (this.pos.y < MOVE.waterline) {
      this._splash();
      return;
    }
    this._moveEye(dt);
    this._keepFlow(dt);
    this._footsteps(dt);
    this._rememberSafeSpot(dt);
    this._announceCharges();
    if (!this.muted && (s.tick = (s.tick + 1) % 2) === 0 && !this.tether.on) this._takeAim();
  }

  /**
   * The eye follows the feet through a critically damped spring, so that no kerb, stair, vault or landing ever kinks the view.
   * It does not trail behind either: on foot it knows the average rate of climb, and what acts on the whole body (gravity, the rope)
   * moves the eye directly. Only jolts, which act on the feet, go through the spring. The dip after a landing comes out of this by itself.
   * prev.y is chosen so that lerp(prev.y, pos.y, alpha) + eyeH runs exactly along the smoothed path.
   */
  _moveEye(dt) {
    const s = this._s,
      w = MOVE.eyeSpring,
      last = s.footY + this.eyeH,
      feetV = (this.pos.y - s.footY) / dt;
    const stance = s.low ? MOVE.lowEye : this.state === 'vault' ? MOVE.tuckEye : MOVE.eye;
    s.stanceV += (w * w * (stance - s.stance) - 2 * w * s.stanceV) * dt;
    s.stance += s.stanceV * dt;

    const scripted = this.state === 'vault' || this.state === 'mantle';
    if (this.grounded || scripted) s.climbV += (feetV - s.climbV) * (1 - Math.exp(-(scripted ? 30 : 14) * dt));
    else {
      const change = this.vel.y - s.bodyV;
      if (Math.abs(change) < 0.8) s.eyeV += change;
      s.climbV = this.vel.y;
    }
    s.bodyV = this.vel.y;
    s.eyeV += (-w * w * s.eyeShift - 2 * w * (s.eyeV - s.climbV)) * dt;
    s.eyeShift = clamp(s.eyeShift + (s.eyeV - feetV) * dt, -MOVE.eyeSlack, MOVE.eyeSlack);
    this.eyeH = s.stance + s.eyeShift;
    s.footY = this.pos.y;
    this.prev.y = last - this.eyeH;
  }

  /** Flow: how long the player has kept moving well. */
  _keepFlow(dt) {
    const { state, speed } = this;
    const good = this.tether.on || state === 'wallrun' || state === 'vault' || state === 'zip' || (speed > 7 && this._s.stumble <= 0);
    const change = good ? dt / 6 : speed < 4 ? -dt / 2 : -dt / 8;
    this.flow = clamp(this.flow + (state === 'air' && good && !this.tether.on ? change * 0.6 : change));
  }

  _footsteps(dt) {
    const s = this._s,
      { pos, speed } = this;
    if (this.state !== 'ground' || speed < 0.6 || s.roll > 0) return;
    const before = Math.floor(this.stride * 2);
    this.stride += (speed * dt) / strideLength(speed) / 2;
    if (Math.floor(this.stride * 2) === before) return;
    s.foot = -s.foot;
    this._emit('step', { foot: s.foot, surf: this.surf, speed, x: pos.x, y: pos.y, z: pos.z });
  }

  /** The game may change charges and maxCharges at any time; whoever did it, everyone hears about it once. */
  _announceCharges() {
    const s = this._s;
    if (this.charges === s.toldCharges && this.maxCharges === s.toldMax) return;
    s.toldCharges = this.charges;
    s.toldMax = this.maxCharges;
    this._emit('charges', { n: this.charges, max: this.maxCharges });
  }
}

/** Metres per footfall: short steps when slow, about 1.9 m at full speed. */
const strideLength = (speed) => 0.75 + 0.128 * speed;

/** Keys of a state object that belong into a snapshot. */
function numericKeys(part) {
  return Object.keys(part).filter((k) => typeof part[k] === 'number' || typeof part[k] === 'boolean');
}

function measureZipline({ a, b, sag }) {
  const [hi, lo] = a[1] >= b[1] ? [a, b] : [b, a],
    d = [lo[0] - hi[0], lo[1] - hi[1], lo[2] - hi[2]],
    len = Math.hypot(...d);
  return { ax: hi[0], ay: hi[1], az: hi[2], dx: d[0] / len, dy: d[1] / len, dz: d[2] / len, len, sag: sag ?? 0 };
}

const cableSag = (z, at) => {
  const u = at / z.len;
  return z.sag * 4 * u * (1 - u);
};

/** Offsets around the crosshair to try when the straight throw misses, as tangents: rings of 1.2, 2.4 and 3.5 degrees, downwards first. */
function nearMissPattern() {
  const rays = [];
  for (const [deg, n] of [
    [1.2, 4],
    [2.4, 6],
    [3.5, 6],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      rays.push([Math.tan(deg * DEG) * Math.cos(a), Math.tan(deg * DEG) * Math.sin(a)]);
    }
  }
  return rays;
}
