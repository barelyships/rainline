// The swift: Wren's clockwork bird. Folded brass, pricked with pinholes like a tin lantern, paper wings on brass ribs, a warm light in its chest.
// game/guide.js decides where it flies; this file is its body and how that body moves.
import * as THREE from 'three';
import { U } from './common.js';
import { objectMaterial } from './object-material.js';
import { rng } from '../core/rng.js';
import { clamp, damp, lerp, smoothstep, wrapPi, TAU } from '../core/m.js';

/** Gathers simple solids into one geometry, so that a whole object is one draw call. */
export class Mould {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.k = [];
    this.b = [];
    this.i = [];
  }
  /**
   * g: a three.js geometry. at, turn (euler angles x, y, z), scale: where it goes. color: 0xRRGGBB or linear [r, g, b]. flat: facets instead of smooth.
   * look: four numbers for the shader (attribute `look`), or a function of the position that returns them. bone: which bone moves it.
   * shade(p, n, c): optional, may change a vertex colour in place.
   */
  add(g, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1], color = 0xffffff, look = [0, 0, 0, 0], bone = 0, flat = false, shade = null } = {}) {
    if (flat) {
      g = g.index ? g.toNonIndexed() : g;
      g.computeVertexNormals();
    }
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...at),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'YXZ')),
      new THREE.Vector3(...(typeof scale === 'number' ? [scale, scale, scale] : scale)),
    );
    const nm = new THREE.Matrix3().getNormalMatrix(m),
      P = g.attributes.position,
      N = g.attributes.normal,
      base = this.p.length / 3,
      v = new THREE.Vector3(),
      w = new THREE.Vector3(),
      c = new THREE.Color(),
      lin = Array.isArray(color) ? color : c.setHex(color).toArray(),
      flip = m.determinant() < 0;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      w.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      const q = [...lin];
      shade?.(v, w, q);
      this.p.push(v.x, v.y, v.z);
      this.n.push(w.x, w.y, w.z);
      this.c.push(...q);
      this.k.push(...(typeof look === 'function' ? look(v) : look));
      this.b.push(bone);
    }
    const idx = g.index ? g.index.array : [...Array(P.count).keys()];
    for (let i = 0; i < idx.length; i += 3) this.i.push(base + idx[i], base + idx[i + (flip ? 2 : 1)], base + idx[i + (flip ? 1 : 2)]);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry(),
      set = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    set('position', this.p, 3);
    set('normal', this.n, 3);
    set('color', this.c, 3);
    set('look', this.k, 4);
    if (this.b.some((b) => b > 0)) {
      set(
        'skinIndex',
        this.b.flatMap((b) => [b, 0, 0, 0]),
        4,
      );
      set(
        'skinWeight',
        this.b.flatMap(() => [1, 0, 0, 0]),
        4,
      );
    }
    g.setIndex(this.i);
    return g;
  }
}

/** Skin stretched over cross-sections, each a list of [x, y, z] with the same number of points. closed: the last point joins the first. */
export function loft(rows, closed = true) {
  const n = rows[0].length,
    p = rows.flat(2),
    idx = [],
    g = new THREE.BufferGeometry(),
    last = closed ? n : n - 1;
  for (let r = 0; r + 1 < rows.length; r++)
    for (let i = 0; i < last; i++) {
      const a = r * n + i,
        b = r * n + ((i + 1) % n);
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Round wire through points, radius r (a number, or one per point). */
export function wire(pts, r, sides = 5) {
  const V = (a) => new THREE.Vector3(...a),
    up = new THREE.Vector3(0.31, 0.9, 0.23).normalize();
  return loft(
    pts.map((q, i) => {
      const t = V(pts[Math.min(i + 1, pts.length - 1)])
          .sub(V(pts[Math.max(i - 1, 0)]))
          .normalize(),
        s = new THREE.Vector3().crossVectors(t, up).normalize(),
        u = new THREE.Vector3().crossVectors(s, t),
        R = Array.isArray(r) ? r[i] : r;
      return Array.from({ length: sides }, (_, k) => {
        const a = (-k / sides) * TAU;
        return V(q)
          .addScaledVector(s, Math.cos(a) * R)
          .addScaledVector(u, Math.sin(a) * R)
          .toArray();
      });
    }),
  );
}

// ---- the body, in metres: +Z is forward, +Y up, +X the bird's left ------------------------------------------------------------

const BRASS = 0xcf9f4e,
  OLD = 0x7d5a2c,
  PAPER = 0xeadcbc,
  TEA = 0xb08d5c,
  IVORY = 0xe6dcc6;
const METAL = 0,
  SHEET = 1,
  LIGHT = 2,
  EYE = 3; // look.x
const PRIMARIES = 8,
  INNER = 4,
  ARM = 0.036,
  HAND = [0.004, 0.0, 0.006]; // feathers on the hand and on the arm; arm length; where the hand's feathers fan out from
const BONE = { body: 0, head: 1, key: 2, gearL: 3, gearR: 4, tailL: 5, tailR: 6, legL: 7, legR: 8, heart: 9, wing: 10 },
  PER_WING = 1 + PRIMARIES + INNER,
  BONES = BONE.wing + PER_WING * 2;
const NECK = [0, 0.004, 0.034],
  SHOULDER = [0.0145, 0.0075, 0.016],
  HIP = [0.0065, -0.0125, -0.006],
  KEY = [0, 0.0145, -0.006],
  HEART = [0, -0.015, 0.0244],
  CHEST = 0.95; // the window in its breast looks down and ahead

/** One pleat of a wing: a paper blade folded along a brass rib, lying along +X, its trailing edge towards -Z. */
function feather(m, len, front, rear, bend, bone, side, lift, r) {
  const n = 7,
    at = (t) => -bend * len * t * t,
    w = (t) => Math.sin(Math.PI * (0.13 + 0.8 * t)) ** 0.62 * (1 - t ** 7 * 0.8),
    rows = [],
    rib = [],
    rr = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      x = len * t,
      z = at(t),
      k = w(t);
    rows.push([
      [side * x, lift - 0.0004, z + front * k],
      [side * x, lift + 0.0013 * (1 - 0.6 * t), z],
      [side * x, lift - 0.0007, z - rear * k * (1 + 0.1 * (r() - 0.5))],
    ]);
    rib.push([side * x, lift + 0.0016 * (1 - 0.6 * t), z]);
    rr.push(lerp(0.00075, 0.0002, t));
  }
  const tone = 0.9 + 0.16 * r();
  m.add(loft(rows, false), {
    flat: true,
    bone,
    color: PAPER,
    look: (v) => [SHEET, Math.abs(v.x) / len, r(), 0],
    shade: (v, _, c) => {
      const t = clamp(Math.abs(v.x) / 0.14),
        a = new THREE.Color(TEA);
      c[0] = lerp(c[0], a.r, t * t * 0.7) * tone;
      c[1] = lerp(c[1], a.g, t * t * 0.7) * tone;
      c[2] = lerp(c[2], a.b, t * t * 0.7) * tone;
    },
  });
  m.add(wire(rib, rr, 4), { bone, color: BRASS, look: [METAL, 0, 0, 0] });
}

function birdGeometry() {
  const m = new Mould(),
    r = rng('folded brass'),
    brass = (g, o) => m.add(g, { color: BRASS, look: [METAL, 0, 0, 0], ...o }),
    glow = (g, o) => m.add(g, { color: 0xffffff, look: [LIGHT, 1, 0, 0], ...o });
  // cross-sections of the hull from neck to tail: z, half width, top, bottom
  const S = [
      [0.036, 0.0098, 0.0098, -0.0088],
      [0.026, 0.0148, 0.0132, -0.0134],
      [0.012, 0.0182, 0.015, -0.0172],
      [-0.004, 0.0184, 0.0148, -0.0174],
      [-0.02, 0.0156, 0.0126, -0.0142],
      [-0.036, 0.0112, 0.0096, -0.0096],
      [-0.052, 0.0066, 0.0062, -0.005],
      [-0.064, 0.0036, 0.0036, -0.002],
    ],
    sides = 12;
  const ring = ([z, w, t, b], k = 1, dz = 0) =>
    Array.from({ length: sides }, (_, i) => {
      const a = (-(i + 0.5) / sides) * TAU,
        c = Math.cos(a),
        s = Math.sin(a);
      return [c * w * k, (s > 0 ? s * t : -s * b) * k, z + dz];
    });
  // plates overlap like roof tiles, each flaring a little over the next
  for (let i = 0; i + 1 < S.length; i++) {
    const tone = () => 0.72 + 0.5 * r();
    let t = tone(),
      seen = 0;
    m.add(loft([ring(S[i], 0.985), ring(S[i + 1], 1.075, -0.0022)]), {
      flat: true,
      color: BRASS,
      look: [METAL, 0, 0, 0],
      shade: (v, _, c) => {
        if (seen++ % 6 === 0) t = tone();
        for (let a = 0; a < 3; a++) c[a] *= t * (v.y < -0.004 ? 0.85 : 1);
      },
    });
    if (i < 6)
      for (let k = 0; k < sides; k++) {
        // pinholes along every edge
        const q = ring(S[i + 1], 1.085, -0.0022),
          p0 = ring(S[i], 1.0),
          a = q[k],
          b = p0[k],
          u = i % 2 ? 0.4 : 0.62;
        if (k % 2 === i % 2 && i > 0) continue;
        glow(new THREE.OctahedronGeometry(0.00095 - i * 0.00007), {
          at: [lerp(a[0], b[0], u) * 1.012, lerp(a[1], b[1], u) * 1.012, lerp(a[2], b[2], u)],
          look: [LIGHT, 1.0, 0, 0],
        });
      }
  }
  glow(loft(S.slice(1, 7).map((s) => ring(s, 0.97))), { look: [LIGHT, 0.55, 0, 0] }); // what shines out from between them
  brass(new THREE.TorusGeometry(0.0084, 0.0013, 6, 20), { at: [0, -0.0118, 0.0225], turn: [CHEST, 0, 0] });
  glow(new THREE.SphereGeometry(0.008, 14, 10), { at: [0, -0.0112, 0.0216], turn: [CHEST, 0, 0], scale: [1, 1, 0.5], look: [LIGHT, 1.5, 1, 0] });
  const dark = { color: 0x1a0f06, bone: BONE.heart };
  brass(new THREE.TorusGeometry(0.0043, 0.0006, 4, 18), dark);
  brass(new THREE.CylinderGeometry(0.0012, 0.0012, 0.0012, 8), { ...dark, turn: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    brass(new THREE.BoxGeometry(0.0013, 0.0013, 0.0009), { ...dark, at: [Math.cos(a) * 0.005, Math.sin(a) * 0.005, 0], turn: [0, 0, a] });
    if (i % 5 < 2 && i % 2 === 0) brass(new THREE.BoxGeometry(0.0084, 0.0007, 0.0007), { ...dark, turn: [0, 0, a] });
  } // a gear turning in front of the light
  // head: a folded cap, a pale throat, a short beak, two glass beads
  const H = { bone: BONE.head };
  brass(new THREE.IcosahedronGeometry(0.0118, 1), {
    ...H,
    flat: true,
    at: [0, 0.001, 0.0085],
    scale: [1, 0.92, 1.18],
    shade: (v, _, c) => {
      const pale = v.y < -0.0015 && v.z > 0.004,
        k = 0.7 + 0.45 * r();
      const q = pale ? new THREE.Color(IVORY) : null;
      for (let a = 0; a < 3; a++) c[a] = (q ? [q.r, q.g, q.b][a] * 0.8 : c[a]) * k;
    },
  });
  brass(new THREE.ConeGeometry(0.0034, 0.0115, 6), { ...H, color: OLD, at: [0, -0.0008, 0.0262], turn: [Math.PI / 2, 0, 0], scale: [1.25, 1, 0.75] });
  brass(
    wire(
      [
        [-0.0108, 0.0062, 0.013],
        [0, 0.0083, 0.0205],
        [0.0108, 0.0062, 0.013],
      ],
      0.0008,
    ),
    H,
  );
  for (const s of [-1, 1]) {
    brass(new THREE.TorusGeometry(0.003, 0.0007, 5, 12), { ...H, at: [s * 0.0098, 0.003, 0.0142], turn: [0, s * 1.15, 0] });
    m.add(new THREE.SphereGeometry(0.0027, 10, 8), { ...H, at: [s * 0.0098, 0.003, 0.0142], color: 0x0a0806, look: [EYE, 0, 0, 0] });
  }
  brass(new THREE.TorusGeometry(0.0102, 0.0011, 5, 16), { at: [0, 0.0006, 0.0365] });
  // the key in its back
  brass(new THREE.CylinderGeometry(0.0013, 0.0016, 0.012, 8), { bone: BONE.key, at: [0, 0.004, 0] });
  for (const s of [-1, 1]) brass(new THREE.TorusGeometry(0.0046, 0.0011, 6, 16), { bone: BONE.key, at: [s * 0.005, 0.0128, 0], scale: [1, 1.12, 1] });
  brass(new THREE.CylinderGeometry(0.0036, 0.0044, 0.0016, 10), { at: [KEY[0], KEY[1] + 0.0004, KEY[2]] });
  // a gear on each shoulder, turned by the wing under it
  for (const [s, bone] of [
    [1, BONE.gearL],
    [-1, BONE.gearR],
  ]) {
    brass(new THREE.CylinderGeometry(0.0054, 0.0054, 0.0013, 18), { bone, color: 0xb98a45 });
    brass(new THREE.CylinderGeometry(0.0016, 0.0016, 0.0032, 8), { bone, color: OLD });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      brass(new THREE.BoxGeometry(0.0015, 0.0013, 0.0017), {
        bone,
        color: 0xb98a45,
        at: [Math.cos(a) * 0.0059, 0, Math.sin(a) * 0.0059],
        turn: [0, -a, 0],
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      glow(new THREE.OctahedronGeometry(0.0008), { bone, at: [Math.cos(a) * 0.0035 * s, 0.0007, Math.sin(a) * 0.0035] });
    }
  }
  // legs of wire, three toes forward and one back
  for (const [s, bone] of [
    [1, BONE.legL],
    [-1, BONE.legR],
  ]) {
    const w = (pts, q) => brass(wire(pts, q, 4), { bone, color: OLD });
    w(
      [
        [0, 0.003, 0],
        [0, -0.006, -0.002],
        [0, -0.0145, 0.0015],
      ],
      0.0008,
    );
    for (const a of [-0.5, 0, 0.5, Math.PI])
      w(
        [
          [0, -0.0145, 0.0015],
          [Math.sin(a) * 0.0045, -0.015, 0.0015 + Math.cos(a) * 0.0045],
          [Math.sin(a) * 0.0078, -0.0162, 0.0015 + Math.cos(a) * 0.0078],
        ],
        [0.0007, 0.0006, 0.0003],
      );
  }
  // a forked tail: three pleats a side, pointing back
  for (const [s, bone] of [
    [1, BONE.tailL],
    [-1, BONE.tailR],
  ])
    [
      [0.062, 0.05],
      [0.05, 0.2],
      [0.04, 0.36],
    ].forEach(([len, a], i) => {
      const t = new Mould();
      feather(t, len, 0.0045, 0.0052, 0.1, bone, 1, -0.0003 * i, r);
      graft(m, t.build().rotateY(Math.PI / 2 - s * a));
    });
  // wings: an arm of brass, four short pleats on it, and eight long ones on the hand
  for (const [w, s] of [
    [0, 1],
    [1, -1],
  ]) {
    const b0 = BONE.wing + w * PER_WING;
    brass(
      wire(
        [
          [0, 0, 0],
          [s * ARM * 0.5, 0.0012, 0.0022],
          [s * ARM, 0, 0],
        ],
        [0.0021, 0.0017, 0.0015],
        6,
      ),
      { bone: b0 },
    );
    brass(new THREE.SphereGeometry(0.0024, 8, 6), { bone: b0, at: [s * ARM, 0, 0] });
    for (let i = 0; i < PRIMARIES; i++)
      feather(m, [0.142, 0.136, 0.122, 0.105, 0.088, 0.073, 0.061, 0.053][i], 0.005, 0.0086, 0.17 + 0.02 * i, b0 + 1 + i, s, -0.0006 * i, r);
    for (let i = 0; i < INNER; i++) feather(m, 0.056 - 0.002 * i, 0.0058, 0.007, 0.04, b0 + 1 + PRIMARIES + i, s, -0.0006 * (PRIMARIES + i), r);
  }
  return m.build();
}
/** Adds a finished geometry with all its attributes to a mould. */
function graft(m, g) {
  const base = m.p.length / 3,
    { position, normal, color, look, skinIndex } = g.attributes;
  m.p.push(...position.array);
  m.n.push(...normal.array);
  m.c.push(...color.array);
  m.k.push(...look.array);
  for (let i = 0; i < position.count; i++) m.b.push(skinIndex ? skinIndex.getX(i) : 0);
  for (const i of g.index.array) m.i.push(base + i);
}

// ---- the bird, alive ----------------------------------------------------------------------------------------------------------

const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0),
  Z = new THREE.Vector3(0, 0, 1);

export class Swift {
  constructor() {
    this.rand = rng('swift body');
    this.glow = U(1);
    this.chest = U(new THREE.Vector3());
    this.mat = objectMaterial({
      vertexColors: true,
      bones: BONES,
      rough: 0.34,
      metal: 1,
      wet: 0.5,
      side: THREE.DoubleSide,
      uniforms: { uGlowK: this.glow, uChest: this.chest },
      vertHead: 'in vec4 look; out vec4 vLook;',
      vert: 'vLook = look;',
      fragHead: 'in vec4 vLook; uniform float uGlowK; uniform vec3 uChest;',
      frag: /* glsl */ `
  float kind = vLook.x, paper = 0.0; vec3 inner = vec3(1.0, 0.50, 0.15) * uGlowK, L = uChest - vW; float near = dot(L, L);
  if (kind < 0.5) { float worn = texture(uNoise, vLocal.xz * 9.0 + vLocal.y * 7.0).g; alb *= 0.75 + 0.5 * worn; metal = 0.82; rough = 0.24 + 0.30 * worn; emi += alb * inner * (0.0008 / (near + 0.0012) * saturate(dot(N, normalize(L)) * 0.7 + 0.3) + 0.015); }
  else if (kind < 1.5) { // paper: fibres, and the light in the chest shining along and through it
    paper = 1.0; metal = 0.0; rough = 0.85; alb *= 0.82 + 0.30 * texture(uNoise, vLook.yz * vec2(1.3, 0.4) + vLocal.xz * 5.0).g; emi += alb * inner * (0.0016 / (near + 0.0016) + 0.035);
  } else if (kind < 2.5) { alb = vec3(0.5, 0.28, 0.10); metal = 0.0; float face = vLook.z > 0.5 ? 0.45 + 0.75 * pow(saturate(dot(N, V)), 2.0) : 1.0; emi += inner * vLook.y * 0.95 * face; wet = 0.0; }
  else { alb = vec3(0.004); metal = 0.0; rough = 0.05; emi += vec3(1.0, 0.92, 0.8) * 0.9 * smoothstep(0.950, 0.985, dot(N, normalize(V + vec3(0.25, 0.8, 0.1)))); } // a wet black eye with a window in it`,
      final: 'col += paper * alb * (ambient(-N) * 0.8 + baked.rgb * 0.7 + uSunCol * saturate(dot(-N, uSunDir)) * 0.7);', // thin: what falls on the other side comes through
    });
    this.world = new THREE.Mesh(birdGeometry(), this.mat);
    this.world.frustumCulled = false;
    this.world.scale.setScalar(1.12);
    this.bones = this.mat.uniforms.uBones.value;
    this.q = new THREE.Quaternion();
    this.t = new THREE.Vector3();
    this.f = new THREE.Vector3(0, 0, -1);
    this.u = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.m = new THREE.Matrix4();
    this.a = new THREE.Matrix4();
    this.b = new THREE.Matrix4();
    this.inv = new THREE.Quaternion();
    Object.assign(this, {
      spread: 1,
      phase: 0,
      beat: 0,
      bank: 0,
      heading: 0,
      pitch: 0,
      legs: 0,
      tail: 0.2,
      key: 0,
      headYaw: 0,
      headPitch: 0,
      wantYaw: 0,
      wantPitch: 0,
      stare: 0,
      cock: 0.1,
      hop: -1,
      hopYaw: 0,
      hopFrom: 0,
      nextHop: 2,
      landed: 9,
      shake: 0,
      sway: 0,
      talk: 9,
    });
  }

  /** Bone b = parent, moved to p, then turned about Z, Y and X. */
  _set(b, parent, p, z = 0, y = 0, x = 0) {
    const m = this.bones[b],
      { a } = this;
    m.makeTranslation(p[0], p[1], p[2]);
    if (z) m.multiply(a.makeRotationAxis(Z, z));
    if (y) m.multiply(a.makeRotationAxis(Y, y));
    if (x) m.multiply(a.makeRotationAxis(X, x));
    if (parent) m.premultiply(parent);
    return m;
  }

  /** g: guide.out. now: seconds. */
  update(dt, now, g) {
    const { rand: r } = this,
      perched = g.state === 'perch',
      speed = Math.hypot(...g.v),
      slow = 1 - smoothstep(1.5, 6, speed),
      flap = perched ? 0 : g.flap;
    this.talk = g.chirp;

    // where the body points: along its flight, into the turn; upright and facing you when it sits
    const want = perched || speed < 0.8 ? Math.atan2(g.face[0], g.face[2]) + this.hopYaw : Math.atan2(g.v[0], g.v[2]),
      turned = wrapPi(want - this.heading),
      step = turned * (1 - Math.exp(-(perched ? 14 : 9) * dt));
    this.heading += step;
    const lean = dt > 0 && !perched ? clamp(-Math.atan((speed * step) / dt / 9.8) * 1.15, -1.25, 1.25) : 0;
    this.bank = damp(this.bank, lean, 8, dt);
    const rise = perched ? 0.4 : lerp(clamp(Math.atan2(g.v[1], Math.max(3, Math.hypot(g.v[0], g.v[2]))), -0.9, 0.8), 0.85, slow);
    this.pitch = damp(this.pitch, rise, perched ? 10 : 7, dt);

    // on its perch: it shakes the rain off, looks about, hops
    this.landed = perched ? this.landed + dt : 0;
    const sk = this.landed - 0.75,
      shaking = perched && sk > 0 && sk < 0.62 ? Math.sin((Math.PI * sk) / 0.62) : 0;
    this.shake = shaking;
    if (perched) {
      this.nextHop -= dt;
      if (this.nextHop < 0 && this.hop < 0) {
        this.hop = 0;
        this.hopFrom = this.hopYaw;
        this.hopTo = r.range(-0.55, 0.55);
        this.nextHop = r.range(2.2, 6);
      }
    } else {
      this.hopYaw = 0;
      this.hop = -1;
      this.nextHop = 2.4;
    }
    let up = 0;
    if (this.hop >= 0) {
      this.hop += dt / 0.24;
      const h = Math.min(1, this.hop);
      up = 0.032 * 4 * h * (1 - h);
      this.hopYaw = lerp(this.hopFrom, this.hopTo, h);
      if (h >= 1) this.hop = -1;
    }

    // wings
    this.spread = damp(this.spread, perched ? 0.42 * shaking + (this.hop >= 0 ? 0.25 : 0) : 1, perched ? 8 : 16, dt);
    this.beat = damp(this.beat, flap, 12, dt);
    this.phase += dt * TAU * lerp(5.5, 8.6, this.beat) * (this.beat > 0.02 || shaking ? 1 : 0);
    this.legs = damp(this.legs, perched || (slow > 0.6 && g.look && speed < 3) ? 1 : 0, 10, dt);
    this.tail = damp(this.tail, perched ? 0.05 : 0.15 + 0.7 * slow + 0.35 * Math.abs(this.bank), 7, dt);
    this.key += dt * (perched ? 0.5 : 2.6 + 3 * this.beat);

    const { q, t } = this,
      bob = this.beat * -0.01 * Math.sin(this.phase + 0.4),
      roll = this.bank + shaking * 0.42 * Math.sin(now * 82);
    q.setFromAxisAngle(Y, this.heading);
    this.world.quaternion.copy(q).multiply(this.inv.setFromAxisAngle(X, -this.pitch)).multiply(this.inv.setFromAxisAngle(Z, roll));
    const foot = perched ? 0.033 : 0;
    t.set(0, foot, perched ? -0.004 : 0).applyQuaternion(q);
    this.world.position.set(g.p[0] + t.x, g.p[1] + t.y + bob + up, g.p[2] + t.z);

    // head: eyes on what matters, in small quick jerks like a real bird
    this.stare -= dt;
    this.inv.copy(this.world.quaternion).invert();
    t.set(g.look[0], g.look[1], g.look[2]).sub(this.world.position).applyQuaternion(this.inv);
    const yaw = clamp(Math.atan2(t.x, t.z), -1.35, 1.35),
      pit = clamp(Math.atan2(t.y, Math.hypot(t.x, t.z)), -0.8, 0.7);
    if (this.stare < 0 || Math.abs(yaw - this.wantYaw) > 0.45) {
      this.wantYaw = yaw + (perched ? r.range(-0.22, 0.22) : 0);
      this.wantPitch = pit + (perched ? r.range(-0.12, 0.12) : 0);
      this.stare = perched ? r.range(0.25, 1.5) : 0.1;
      this.tilt = perched ? r.range(-0.35, 0.35) : 0;
    }
    this.headYaw = damp(this.headYaw, this.wantYaw, 20, dt);
    this.headPitch = damp(this.headPitch, this.wantPitch, 20, dt);
    this.sway = damp(this.sway, this.tilt ?? 0, 14, dt);
    const peep = this.talk < 0.5 ? Math.abs(Math.sin(this.talk * TAU * 3)) * (1 - this.talk * 2) : 0;

    // ---- bones
    this.bones[BONE.body].identity();
    this._set(BONE.head, null, NECK, this.sway - roll * 0.5 * (perched ? 0 : 1), this.headYaw, -this.headPitch - 0.22 * peep);
    this._set(BONE.key, null, KEY, 0, this.key);
    const heart = this.bones[BONE.heart].makeTranslation(...HEART);
    heart.multiply(this.a.makeRotationAxis(X, CHEST)).multiply(this.a.makeRotationAxis(Z, now * 0.9 + this.phase * 0.12));
    this._set(BONE.gearL, null, [0.0098, 0.0152, 0.013], -0.35, this.phase * 0.5 + now * 0.4);
    this._set(BONE.gearR, null, [-0.0098, 0.0152, 0.013], 0.35, -this.phase * 0.5 - now * 0.4);
    this.cock = damp(this.cock, perched ? 0.36 : 0.08, 9, dt);
    this._set(BONE.tailL, null, [0.0012, 0.001, -0.058], 0, -this.tail * 0.55, this.cock);
    this._set(BONE.tailR, null, [-0.0012, 0.001, -0.058], 0, this.tail * 0.55, this.cock);
    for (const [b, s] of [
      [BONE.legL, 1],
      [BONE.legR, -1],
    ])
      this._set(b, null, [s * HIP[0], HIP[1], HIP[2]], 0, 0, lerp(1.9, this.pitch * 0.9, this.legs));
    this._wing(0, 1, speed, slow, shaking, now);
    this._wing(1, -1, speed, slow, shaking, now);
    this.world.updateMatrixWorld(true);
    this.chest.value.set(0, -0.004, 0.012).applyMatrix4(this.world.matrixWorld);
    this.glow.value = 1 + 0.9 * peep + 0.05 * Math.sin(now * 3.1);
  }

  /** Poses one wing. s: 1 left, -1 right. Everything is worked out for the left one and mirrored by the signs. */
  _wing(w, s, speed, slow, shaking, now) {
    const b0 = BONE.wing + w * PER_WING,
      S = this.spread,
      A = lerp(0.03, lerp(0.88, 1.12, slow), this.beat) + shaking * 0.5,
      ph = this.phase + 0.35 * Math.sin(this.phase),
      swept = 0.42 * smoothstep(9, 24, speed) * (1 - this.beat * 0.6);
    const lift = 0.1 * (1 - this.beat) + A * Math.sin(ph) + 0.03 * Math.sin(now * 1.9 + w),
      up = lerp(-0.5, lift, S),
      back = lerp(1.34, 0.1 + swept + 0.22 * this.beat * Math.max(0, -Math.cos(ph)), S),
      twist = lerp(0.1, 0.34 * A * Math.cos(ph) * (0.6 + 0.4 * slow), S);
    const arm = this._set(b0, null, [s * lerp(0.0138, SHOULDER[0], S), lerp(0.0118, SHOULDER[1], S), SHOULDER[2]], s * up, s * back, twist),
      at0 = arm.elements,
      wrist = lerp(-0.1, 0.5 * A * Math.sin(ph - 1.0), S); // the hand lags behind the arm
    if (S < 0.98) {
      const [px, py, pz] = [at0[12], at0[13], at0[14]];
      arm.premultiply(this.b.makeRotationAxis(X, 0.3 * (1 - S)));
      at0[12] = px;
      at0[13] = py;
      at0[14] = pz;
    } // folded wings are carried a little above the tail
    for (let i = 0; i < PRIMARIES; i++) {
      const open = 0.02 + swept * 0.7 + 0.066 * i + 0.0125 * i * i,
        shut = 0.44 + 0.012 * i;
      this._set(b0 + 1 + i, arm, [s * ARM, 0, 0], s * wrist, s * lerp(shut, open, S));
    }
    for (let i = 0; i < INNER; i++) {
      const at = 1 - (i + 0.6) / INNER,
        open = 1.16 + 0.11 * i,
        shut = 0.36 + 0.02 * i;
      this._set(b0 + 1 + PRIMARIES + i, arm, [s * ARM * at, 0, 0], 0, s * lerp(shut, open - swept * 0.5, S));
    }
  }
}
