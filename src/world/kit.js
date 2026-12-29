// The world-authoring kit. District files call these methods; the kit records plain data:
//   instances  -> drawn by render/city.js
//   colliders  -> used by world/collision.js (player, tether, bots)
//   lights     -> baked into the light volume and drawn as glows
//   markers    -> anchors, ziplines, updrafts, notes, lanterns ... used by game/
// Pure JS on purpose: levels can be built, measured and play-tested in Node with no renderer.
//
// Conventions: metres, Y up, water level y = 0. North is -Z, east is +X.
// Positions given to primitives are the centre of the BOTTOM face, because things sit on other things.

import { qYaw, qMul, qRot, qEuler, qFromTo, qLook, vadd, vsub, vlen, vnorm, vlerp, hex, QID } from '../core/m.js';
import { rng, strHash } from '../core/rng.js';

/**
 * Materials. The first block are painted by the material forge (render/forge.js): real textures with normals, roughness and height.
 * Their ids are the layer numbers of the forge's texture arrays, so the order here and there must match.
 * The second block is drawn procedurally by the city shader.
 */
const LAYERED = [
  'concrete',
  'panel',
  'brick',
  'brickpaint',
  'stucco',
  'stone',
  'walltile',
  'tar',
  'gravel',
  'membrane',
  'paver',
  'corrugated',
  'galv',
  'paint',
  'rust',
  'wood',
  'stave',
  'shingle',
  'copper',
  'rubber',
  'canvas',
  'ply',
  'grate',
  'louvre',
];
export const MAT = {
  ...Object.fromEntries(LAYERED.map((n, i) => [n, i])),
  facade: 32, // a wall with windows; made by building(), see FACADE
  glass: 33, // opaque dark glass that reflects the city
  emit: 34, // a light source you can look at, brightness `e`
  water: 35, // still water: pools and tanks, the best mirror in the game
  leaf: 36,
  sign: 37, // a sign, billboard or screen from world/signs.js; a = sign id
  runner: 38, // the red paint that marks a good line; lights up with the hint key
  cloth: 39, // thin canvas that moves in the wind (use with ANIM.flutter)
  metal: 12,
  tile: 6, // short names for galv and walltile
};
export const SHAPES = ['box', 'cyl', 'cone', 'sphere', 'wedge', 'quad', 'ring', 'bush', 'grass'];

/** Surface types, used for footsteps, rain sounds and splashes. */
export const SURF = ['concrete', 'membrane', 'metal', 'glass', 'wood', 'water', 'gravel', 'cloth', 'foliage', 'grate', 'tile'];
const MAT_SURF = {
  concrete: 'concrete',
  panel: 'concrete',
  brick: 'concrete',
  brickpaint: 'concrete',
  stucco: 'concrete',
  stone: 'concrete',
  walltile: 'tile',
  tile: 'tile',
  tar: 'membrane',
  gravel: 'gravel',
  membrane: 'membrane',
  paver: 'concrete',
  corrugated: 'metal',
  galv: 'metal',
  metal: 'metal',
  paint: 'metal',
  rust: 'metal',
  wood: 'wood',
  stave: 'wood',
  shingle: 'wood',
  copper: 'metal',
  rubber: 'membrane',
  canvas: 'cloth',
  ply: 'wood',
  grate: 'grate',
  louvre: 'metal',
  facade: 'concrete',
  glass: 'glass',
  emit: 'glass',
  water: 'water',
  leaf: 'foliage',
  sign: 'metal',
  runner: 'metal',
  cloth: 'cloth',
};

/** Collider flags. */
export const F = {
  NOWALLRUN: 1, // cannot wallrun or climb here
  NOTETHER: 2, // the tether slides off
  SOFT: 4, // breaks falls (no landing penalty): awnings, nets, planters
  SLIDE: 8, // always slippery: standing here turns into a slide
  THIN: 16, // railings and wires: ignored by the camera and by cover tests
  NOGRAB: 32, // ledge cannot be grabbed
  SURF: 64, // steep wet glass, 50 to 58 degrees: too steep to stand on, too smooth to slow you down. See player/controller.js
  CLIMB: 128, // ladders, pipes, lattices: climbing them costs no grip
  SMOOTH: 256, // the glove finds nothing to hold: only a run-up, no climbing
};

/** Animation ids evaluated in the vertex shader. pa/pb are free for shapes that animate and use a plain material. */
export const ANIM = { none: 0, spinY: 1, spinZ: 2, sway: 3, flutter: 4, bob: 5, spinYSlow: 6, blink: 7 };

/**
 * Colours. Materials with a colour of their own (brick, wood, rust, tar...) are tinted, so keep their tints pale.
 * Lamps are real light sources: pick a colour temperature, not a hue. Saturated light belongs to signs.
 */
export const PAL = {
  // walls and paint
  white: 0xdedcd6,
  bone: 0xcfc8ba,
  pale: 0xb9bdbf,
  grey: 0x8b8f92,
  slate: 0x555b61,
  dark: 0x30343a,
  black: 0x17191c,
  cream: 0xd6c7a4,
  sand: 0xb8a27e,
  ochre: 0xb08443,
  olive: 0x6c7050,
  sage: 0x8b9a86,
  teal: 0x3f6f70,
  navy: 0x2e3f58,
  oxblood: 0x6d2f2a,
  terracotta: 0xa55a3f,
  // tints for materials that already have a colour
  none: 0xffffff,
  warmTint: 0xf3e4d2,
  coolTint: 0xdfe6ec,
  darkTint: 0x9a9a9a,
  sootTint: 0x6f6d6b,
  roof: 0xb9b9b9,
  // accents
  red: 0xc4281c,
  vermilion: 0xd8391f,
  amber: 0xe0912a,
  yellow: 0xe3b01f,
  green: 0x3b7d57,
  cyan: 0x4aa7bd,
  blue: 0x2c5f9e,
  violet: 0x6a5a9c,
  magenta: 0xc23a6b,
  pink: 0xd77a94,
  leaf: 0x55794a,
  leafDark: 0x33523a,
  leafWarm: 0x8c9350,
  woodDark: 0x8a7a6a,
  rust: 0xffffff,
  // light: roughly 2000 K, 2700 K, 3200 K, 4000 K, 5500 K, old fluorescent tube
  sodium: 0xffae62,
  lampWarm: 0xffc48c,
  lampSoft: 0xffd2a6,
  lampNeutral: 0xffe5c8,
  lampCool: 0xdfeaff,
  tube: 0xe2f2e0,
};

export class Kit {
  constructor(seed = 'rainline') {
    this.seed = strHash(seed);
    this.rand = rng(seed);
    this.inst = []; // {s, p, q, k, c, e, pw, m, a, b, an, sd, lod}
    this.glass = []; // transparent boxes: {p, q, k, c, o}
    this.colliders = []; // {k:'box', p, q, h, f, s} | {k:'cyl', p, q, r, hh, f, s}
    this.lights = []; // {p, c, i, r, pw, halo}
    this.roofs = []; // {x, z, w, d, yaw, top, name, district}
    this.anchors = []; // {p, kind}
    this.ziplines = []; // {a, b, sag}
    this.updrafts = []; // {p, r, h, v}
    this.springs = []; // {p, r, v, dir}
    this.steam = []; // {p, r, h, i}
    this.notes = []; // {id, p}
    this.lanterns = []; // {id, p, color, radius}
    this.crowns = []; // {name, p}: the switches on top of the skyscrapers
    this.surfs = []; // {name, pts, length}: the glass gutters of catchers.js, from top to bottom
    this.spawns = []; // {id, p, yaw}
    this.paths = {}; // named waypoint lists for bots and the trailer camera
    this.marks = {}; // named points of interest (views, set pieces)
    this.district = 'none';
    this.accent = PAL.red;
    this._p = [0, 0, 0];
    this._q = QID;
    this._lod = null;
  }

  // ---- local frames ---------------------------------------------------------------------------------------------

  /** Runs fn with a local coordinate frame placed at [x,y,z] (in the current frame) and rotated by yaw. Frames nest. */
  at(p, yaw, fn) {
    const P = this._p,
      Q = this._q;
    this._p = this.wp(p[0], p[1], p[2]);
    this._q = qMul(Q, typeof yaw === 'number' ? qYaw(yaw) : yaw);
    try {
      return fn(this);
    } finally {
      this._p = P;
      this._q = Q;
    }
  }
  /** Local point -> world point. */
  wp(x, y, z) {
    return vadd(this._p, qRot(this._q, [x, y, z]));
  }
  /** Local direction -> world direction. */
  wd(x, y, z) {
    return qRot(this._q, [x, y, z]);
  }
  /** Everything created inside fn is only drawn up close. level: 1 = mid distance (~160 m), 2 = near only (~70 m). */
  detail(level, fn) {
    const o = this._lod;
    this._lod = level;
    try {
      return fn(this);
    } finally {
      this._lod = o;
    }
  }

  // ---- primitives -----------------------------------------------------------------------------------------------
  // Options shared by all primitives:
  //   m: material name        c: colour 0xRRGGBB         e: emissive strength (HDR, 1 = paper white, 8 = neon)
  //   pw: 0 always on, 1 only lit once this part of the city has power
  //   wet: how readily puddles collect on top, 0..1       grime: dirt and streaks on the sides, 0..1 (default 0.35)
  //   turn: rotate the texture by 90 degrees              an: ANIM id             sd: seed 0..1
  //   col: collide? (default true for box, cyl, wedge)    f: collider flags       s: surface name
  //   lod: 0 always, 1 mid, 2 near                        yaw, pitch, roll: extra rotation about the centre

  _push(s, cx, cy, cz, q, sx, sy, sz, o) {
    const p = this.wp(cx, cy, cz),
      Q = qMul(this._q, q);
    o.a ??= o.turn ? 1 : 0; // forged materials: a = flags, b = puddles (4 bits) and grime (4 bits)
    o.b ??= (Math.round((o.wet ?? 0) * 15) << 4) | Math.round((o.grime ?? 0.35) * 15);
    this.inst.push({
      s,
      p,
      q: Q,
      k: [sx, sy, sz],
      c: hex(o.c ?? PAL.white),
      e: o.e ?? 0,
      pw: o.pw ?? 0,
      m: MAT[o.m ?? 'concrete'],
      a: o.a ?? 0,
      b: o.b ?? 0,
      an: o.an ?? 0,
      sd: o.sd ?? this.rand(),
      lod: o.lod ?? this._lod ?? 0,
    });
    if (MAT[o.m ?? 'concrete'] === undefined) throw new Error('unknown material ' + o.m);
    return { p, Q };
  }

  /** Box. (x, y, z) is the centre of the bottom face; w = X size, h = Y size, d = Z size. */
  box(x, y, z, w, h, d, o = {}) {
    const q = o.q ?? (o.yaw || o.pitch || o.roll ? qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0) : QID);
    const { p, Q } = this._push('box', x, y + h / 2, z, q, w, h, d, o);
    if (o.col !== false) this.colliders.push({ k: 'box', p, q: Q, h: [w / 2, h / 2, d / 2], f: o.f ?? 0, s: o.s ?? MAT_SURF[o.m ?? 'concrete'] });
    return this;
  }
  /** Invisible collider box, same placement rules as box(). */
  solid(x, y, z, w, h, d, o = {}) {
    const q = o.q ?? qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0);
    this.colliders.push({ k: 'box', p: this.wp(x, y + h / 2, z), q: qMul(this._q, q), h: [w / 2, h / 2, d / 2], f: o.f ?? 0, s: o.s ?? 'concrete' });
    return this;
  }
  /** Upright cylinder of radius r; optional o.r2 gives an elliptical z radius. */
  cyl(x, y, z, r, h, o = {}) {
    const q = o.q ?? (o.yaw || o.pitch || o.roll ? qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0) : QID);
    const { p, Q } = this._push('cyl', x, y + h / 2, z, q, r * 2, h, (o.r2 ?? r) * 2, o);
    if (o.col !== false) this.colliders.push({ k: 'cyl', p, q: Q, r, hh: h / 2, f: o.f ?? 0, s: o.s ?? MAT_SURF[o.m ?? 'concrete'] });
    return this;
  }
  /** Cone (point up). No collider by default. */
  cone(x, y, z, r, h, o = {}) {
    const q = o.q ?? qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0);
    const { p, Q } = this._push('cone', x, y + h / 2, z, q, r * 2, h, r * 2, o);
    if (o.col) this.colliders.push({ k: 'cyl', p, q: Q, r: r * 0.7, hh: h / 2, f: o.f ?? F.NOWALLRUN, s: o.s ?? MAT_SURF[o.m ?? 'concrete'] });
    return this;
  }
  /** Ellipsoid; (x,y,z) is its CENTRE. No collider by default. */
  sphere(x, y, z, r, o = {}) {
    const ry = o.ry ?? r,
      rz = o.rz ?? r;
    const { p, Q } = this._push('sphere', x, y, z, o.q ?? QID, r * 2, ry * 2, rz * 2, o);
    if (o.col) this.colliders.push({ k: 'box', p, q: Q, h: [r * 0.8, ry * 0.8, rz * 0.8], f: o.f ?? 0, s: o.s ?? 'metal' });
    return this;
  }
  /** Right-angle wedge (ramp): full height at local -Z, down to nothing at local +Z. Collides as a tilted slab. */
  wedge(x, y, z, w, h, d, o = {}) {
    const q = o.q ?? qYaw(o.yaw || 0);
    this._push('wedge', x, y + h / 2, z, q, w, h, d, o);
    if (o.col !== false) {
      const len = Math.hypot(h, d),
        ang = Math.atan2(h, d),
        t = Math.min(0.5, h * 0.6);
      const n = [0, Math.cos(ang), Math.sin(ang)]; // slope normal in wedge space
      const c = qRot(q, [(-n[0] * t) / 2, h / 2 - (n[1] * t) / 2, (-n[2] * t) / 2]);
      this.colliders.push({
        k: 'box',
        p: this.wp(x + c[0], y + c[1], z + c[2]),
        q: qMul(this._q, qMul(q, [Math.sin(ang / 2), 0, 0, Math.cos(ang / 2)])),
        h: [w / 2, t / 2, len / 2],
        f: o.f ?? 0,
        s: o.s ?? MAT_SURF[o.m ?? 'concrete'],
      });
      this.colliders.push({
        k: 'box',
        p: this.wp(...vadd([x, y + h * 0.45, z], qRot(q, [0, 0, -d / 2 + 0.05]))),
        q: qMul(this._q, q),
        h: [w / 2, h * 0.45, 0.05],
        f: o.f ?? 0,
        s: o.s ?? 'concrete',
      });
    }
    return this;
  }
  /** Flat two-sided panel, w wide and h tall, facing local +Z; (x,y,z) is the bottom centre. No collider. */
  quad(x, y, z, w, h, o = {}) {
    const q = o.q ?? qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0);
    this._push('quad', x, y + h / 2, z, q, w, h, 1, o);
    return this;
  }
  /** Torus standing in the local XY plane; (x,y,z) is its centre, r the ring radius, t the tube radius (as a fraction use o.t). */
  ring(x, y, z, r, o = {}) {
    const q = o.q ?? qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0);
    this._push('ring', x, y, z, q, r * 2, r * 2, (o.t ?? 0.08) * 12.5, o); // base torus has tube radius 0.08 at scale 1
    return this;
  }
  /** Clump of leaves; (x,y,z) is the centre. */
  bush(x, y, z, r, o = {}) {
    this._push('bush', x, y, z, o.q ?? qYaw(this.rand() * 6.28), r * 2, (o.ry ?? r) * 2, r * 2, { m: 'leaf', c: PAL.leaf, ...o });
    return this;
  }

  /** A patch of long grass, w x w metres, h high; (x, y, z) is the middle of its foot. Only drawn up close. */
  grass(x, y, z, w = 1.3, h = 0.4, o = {}) {
    this._push('grass', x, y + h / 2, z, qYaw(this.rand() * 6.28), w, h, w, { m: 'leaf', c: PAL.leaf, lod: 2, ...o });
    return this;
  }

  /** Box stretched between two points a and b (struts, cables, railings). tw/th: thickness. */
  beam(a, b, tw = 0.1, th = tw, o = {}) {
    const d = vsub(b, a),
      L = vlen(d),
      c = vlerp(a, b, 0.5),
      q = qLook(d);
    const { p, Q } = this._push('box', c[0], c[1], c[2], q, tw, th, L, { m: 'metal', c: PAL.slate, ...o });
    if (o.col) this.colliders.push({ k: 'box', p, q: Q, h: [tw / 2, th / 2, L / 2], f: o.f ?? 0, s: o.s ?? MAT_SURF[o.m ?? 'metal'] });
    return this;
  }
  /** Cylinder between two points. Collides by default (pipes are for sliding under and vaulting over). */
  pipe(a, b, r = 0.15, o = {}) {
    const d = vsub(b, a),
      L = vlen(d),
      c = vlerp(a, b, 0.5),
      q = qFromTo([0, 1, 0], vnorm(d));
    const { p, Q } = this._push('cyl', c[0], c[1], c[2], q, r * 2, L, r * 2, { m: 'paint', c: PAL.white, ...o });
    if (o.col !== false) this.colliders.push({ k: 'cyl', p, q: Q, r, hh: L / 2, f: o.f ?? 0, s: o.s ?? 'metal' });
    return this;
  }
  /** Sloped walkable slab from point a to point b (ramps, collapsed panels, gangways). */
  ramp(a, b, w = 2, t = 0.2, o = {}) {
    const d = vsub(b, a),
      L = vlen(d),
      q = qLook(d),
      up = qRot(q, [0, 1, 0]);
    const c = vsub(vlerp(a, b, 0.5), [(up[0] * t) / 2, (up[1] * t) / 2, (up[2] * t) / 2]);
    const { p, Q } = this._push('box', c[0], c[1], c[2], q, w, t, L, o);
    if (o.col !== false) this.colliders.push({ k: 'box', p, q: Q, h: [w / 2, t / 2, L / 2], f: o.f ?? 0, s: o.s ?? MAT_SURF[o.m ?? 'concrete'] });
    return this;
  }
  /** Hanging line between two points with sag in metres. onPoint(pt, t) lets you hang lanterns, flags, bulbs from it. */
  cable(a, b, sag = 1, o = {}, onPoint = null) {
    const n = o.n ?? Math.max(4, Math.round(vlen(vsub(b, a)) / 2.5)),
      t = o.t ?? 0.035;
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const u = i / n,
        p = vlerp(a, b, u);
      p[1] -= sag * 4 * u * (1 - u);
      this.beam(prev, p, t, t, { m: 'paint', c: PAL.black, col: false, lod: 1, ...o });
      if (onPoint && i < n) onPoint(p, u);
      prev = p;
    }
    return this;
  }
  /** See-through glass box (greenhouses, canopies, railings). o.o = opacity 0..1. Collides unless col:false. */
  pane(x, y, z, w, h, d, o = {}) {
    const q = o.q ?? qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0),
      p = this.wp(x, y + h / 2, z),
      Q = qMul(this._q, q);
    this.glass.push({ p, q: Q, k: [w, h, d], c: hex(o.c ?? 0xbfe3e6), o: o.o ?? 0.16 });
    if (o.col !== false) this.colliders.push({ k: 'box', p, q: Q, h: [w / 2, h / 2, d / 2], f: o.f ?? 0, s: 'glass' });
    return this;
  }

  // ---- light and gameplay markers ------------------------------------------------------------------------------

  /**
   * A light source with inverse-square falloff and baked shadows. c: PAL.sodium, lampWarm ... (a colour temperature) or a sign's colour.
   * i: 1 = a good wall lamp, 0.15 = a bulb on a string, 4 = a floodlight. r: where it has faded out, in metres; keep it as small as looks right.
   * o.dir + o.cone: spotlight direction and full cone angle in degrees. o.halo: size of the glow in wet air, metres (0 = none).
   * o.pw: 1 = only burns once this part of the city has power. o.shadow: false for tiny decorative lights. o.air: how much of its beam shows in mist and rain.
   */
  light(x, y, z, c = PAL.lampWarm, i = 1, r = 12, o = {}) {
    this.lights.push({
      p: this.wp(x, y, z),
      c: hex(c),
      i,
      r,
      pw: o.pw ?? 0,
      halo: o.halo ?? 0,
      dir: o.dir ? vnorm(this.wd(...o.dir)) : null,
      cone: o.cone ?? 120,
      shadow: o.shadow !== false,
      air: o.air ?? 1,
    });
    return this;
  }
  /** Tether node: the aim assist snaps to these. kind: 'buoy' (floating light), 'hook' (a fixed ring on a structure). */
  anchor(x, y, z, kind = 'hook', o = {}) {
    this.anchors.push({ p: this.wp(x, y, z), kind, gate: o.gate ?? null });
    return this;
  }
  /** Zipline from high point a to low point b (local coordinates). Cable and end posts are drawn by props.zipline(). */
  zip(a, b, sag = 0.6) {
    this.ziplines.push({ a: this.wp(...a), b: this.wp(...b), sag });
    return this;
  }
  /**
   * Column of rising air. r radius, h height, v lift speed in m/s.
   * o.gate: 'spire' = dead until all five lanterns burn (the director opens it); the same option works for anchors.
   */
  updraft(x, y, z, r = 2, h = 14, v = 15, o = {}) {
    this.updrafts.push({ p: this.wp(x, y, z), r, h, v, gate: o.gate ?? null });
    return this;
  }
  /** Springboard trigger. v: launch speed up. Its look comes from props.springboard(). */
  spring(x, y, z, r = 1, v = 12, dir = null) {
    this.springs.push({ p: this.wp(x, y, z), r, v, dir: dir ? this.wd(...dir) : null });
    return this;
  }
  steamVent(x, y, z, r = 0.5, h = 5, i = 1) {
    this.steam.push({ p: this.wp(x, y, z), r, h, i });
    return this;
  }
  /** One of Wren's notes. Text lives in game/story.js under this id. */
  note(id, x, y, z) {
    this.notes.push({ id, p: this.wp(x, y, z) });
    return this;
  }
  lantern(id, x, y, z, color, radius = 130) {
    this.lanterns.push({ id, p: this.wp(x, y, z), color, radius });
    return this;
  }
  crown(name, x, y, z) {
    this.crowns.push({ name, p: this.wp(x, y, z) });
    return this;
  }
  spawn(id, x, y, z, yaw = 0) {
    this.spawns.push({ id, p: this.wp(x, y, z), yaw });
    return this;
  }
  /** Named waypoint route for bots: a list of [x, y, z] in the current frame. */
  path(name, pts) {
    this.paths[name] = pts.map((p) => this.wp(...p));
    return this;
  }
  /** Named point of interest: position plus a look-at target, for screenshots, the title camera and the trailer. */
  view(name, p, look) {
    this.marks[name] = { p: this.wp(...p), look: this.wp(...look) };
    return this;
  }

  // ---- buildings ------------------------------------------------------------------------------------------------

  /**
   * A plain building with a walkable roof: walls, roof skin and parapet. architecture.js dresses it up.
   * x, z: centre. w, d: footprint. top: roof height. wall: wall material, color: its tint. style: window layout (see FACADE), lit: share of windows with a light on.
   * roof: roof material, wet: how readily puddles collect. parapet: height of the edge wall (0 = none, 0.9 = vaultable).
   * gaps: openings in the parapet, [{side:'n'|'s'|'e'|'w', at: offset along the side, w: width}].
   * Returns a handle; handle.on(fn) runs fn in roof space: origin at the roof centre, y = 0 on the roof surface.
   */
  building(o) {
    const { x, z, w, d, top, yaw = 0, base = -6 } = o,
      h = top - base;
    const style = FACADE[o.style ?? 'sash'],
      wall = MAT[o.wall ?? 'brick'];
    if (style === undefined) throw new Error('unknown facade style ' + o.style);
    if (wall === undefined || wall > 31) throw new Error('unknown wall material ' + o.wall);
    const color = o.color ?? PAL.none,
      trim = o.trim ?? PAL.pale,
      pt = 0.32,
      ph = o.parapet ?? 0.9,
      wet = o.wet ?? 0.55;
    const name = o.name ?? `${this.district}-${this.roofs.length}`;
    this.at([x, 0, z], yaw, () => {
      this.box(0, base, 0, w, h - 0.02, d, {
        m: 'facade',
        c: color,
        a: style,
        b: Math.round((o.lit ?? 0.3) * 255),
        e: wall,
        sd: o.sd,
        s: o.style === 'curtain' ? 'glass' : 'concrete',
        lod: 0,
      });
      // walkable roof skin, thin so that it covers the wall box's top face
      this.box(0, top - 0.02, 0, w - 0.02, 0.04, d - 0.02, { m: o.roof ?? 'tar', c: o.roofColor ?? PAL.roof, wet, col: false, lod: 0 });
      this.solid(0, top - 0.3, 0, w - 0.02, 0.3, d - 0.02, { s: MAT_SURF[o.roof ?? 'tar'] }); // so that footsteps know what they land on
      if (ph > 0) {
        const sides = {
          n: [w, 0, -d / 2 + pt / 2, 0],
          s: [w, 0, d / 2 - pt / 2, 0],
          e: [d - pt * 2, w / 2 - pt / 2, 0, 1],
          w: [d - pt * 2, -w / 2 + pt / 2, 0, 1],
        };
        for (const [side, [len, px, pz, turned]] of Object.entries(sides)) {
          const cuts = (o.gaps ?? [])
            .filter((g) => g.side === side)
            .map((g) => [g.at - g.w / 2, g.at + g.w / 2])
            .sort((p, q) => p[0] - q[0]);
          let from = -len / 2;
          const run = (a, b) => {
            if (b - a < 0.15) return;
            const c = (a + b) / 2,
              l = b - a;
            const X = turned ? px : c,
              Z = turned ? c : pz,
              sx = turned ? pt : l,
              sz = turned ? l : pt;
            this.box(X, top, Z, sx, ph, sz, { m: o.parapetWall ?? o.wall ?? 'brick', c: o.parapetColor ?? color, lod: 0, grime: 0.6 });
            this.box(X, top + ph, Z, sx + (turned ? 0.12 : 0), 0.07, sz + (turned ? 0 : 0.12), {
              m: o.coping ?? 'stone',
              c: trim,
              col: false,
              lod: 1,
            });
          };
          for (const [a, b] of cuts) {
            run(from, a);
            from = b;
          }
          run(from, len / 2);
        }
      }
    });
    this.roofs.push({ x, z, w, d, yaw, top, name, district: this.district });
    const kit = this;
    return {
      x,
      z,
      w,
      d,
      yaw,
      top,
      name,
      on(fn) {
        return kit.at([x, top, z], yaw, fn);
      },
      /** Roof-space point -> world point. */
      p(lx, ly, lz) {
        return vadd([x, top, z], qRot(qYaw(yaw), [lx, ly, lz]));
      },
    };
  }

  stats() {
    const by = {};
    for (const i of this.inst) by[i.s] = (by[i.s] || 0) + 1;
    return {
      instances: this.inst.length,
      by,
      glass: this.glass.length,
      colliders: this.colliders.length,
      lights: this.lights.length,
      roofs: this.roofs.length,
      anchors: this.anchors.length,
    };
  }
}

/** Window layouts. Proportions live in render/facades.js. */
export const FACADE = {
  sash: 0, // old New York: single double-hung windows with sills
  pair: 1, // the same in pairs, wider bays
  ribbon: 2, // post-war office: long horizontal bands
  curtain: 3, // full glass skin with thin mullions
  punch: 4, // modern flats: large square openings
  loft: 5, // factory: big steel windows with many small panes
  slot: 6, // tall narrow vertical strips
  balcony: 7, // deep recesses, warm light
  blank: 8, // party wall: almost no windows
  shaft: 9, // louvres and one lit stairwell strip
  office: 10, // seventies grid
  arch: 11, // old warehouse with arched heads
  block: 12, // glass-block stairwell, evenly lit
  hotel: 13, // regular rooms, most of them in use
};
