// Turns the kit's plain data into instanced meshes, grouped into square cells so the camera only draws what it can see.
import * as THREE from 'three';
import { G, U, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_LAMPS } from './common.js';
import { CITY } from './city-shader.js';
import { MAT } from '../world/kit.js';

/** Size of the squares that are drawn or skipped as a whole, for things seen from afar, from the middle distance and from close by. */
export const CELLS = [128, 64, 48];
const COMMON = new Set(['box', 'pipe', 'rod']); // everything else is rare: larger squares, fewer draw calls
/** Small things do not need many sides or leaves: a simpler shape up to this size in metres. */
const SIMPLER = {
  sphere: [['bulb', 0.34]],
  cyl: [
    ['rod', 0.13],
    ['pipe', 0.8],
  ],
  bush: [['tuft', 1]],
  ring: [['hoop', 0.9]],
};
/** Level authors say how important a thing is; how small it is counts as well. Lights are the exception: they are seen from any distance. */
const level = (i) => {
  const big = Math.max(...i.k);
  return i.m === MAT.emit ? i.lod : big < 0.35 ? 2 : big < 1.3 ? Math.max(1, i.lod) : i.lod;
};
/** Which draw call an instance belongs to: "shape|lod|x|z". */
export function group(i, cells = CELLS) {
  const size = Math.max(i.k[0], i.s === 'ring' ? 0 : i.k[2]),
    mesh = SIMPLER[i.s]?.find(([, to]) => size < to)?.[0] ?? i.s,
    lod = level(i),
    S = cells[lod] * (Math.max(Math.abs(i.p[0]), Math.abs(i.p[2])) > 300 ? 3 : COMMON.has(mesh) ? 1 : 2); // the skyline comes in large pieces
  return `${mesh}|${lod}|${Math.floor(i.p[0] / S)}|${Math.floor(i.p[2] / S)}`;
}
/** Walls and other big boxes also live in this layer: only they are worth drawing twice, to hide what is behind them. */
export const WALLS = 3;
/** How far away middle-sized and small things are still drawn, in metres, for each quality setting. */
export const LOD = { low: [80, 30], medium: [105, 42], high: [130, 55], ultra: [180, 80] };

export function shapes() {
  const strip = (g) => {
    g.deleteAttribute('uv');
    return g;
  };
  const wedge = new THREE.BufferGeometry();
  {
    // full height at -Z, zero at +Z
    const p = [],
      n = [];
    const tri = (a, b, c) => {
      const u = new THREE.Vector3().subVectors(b, a),
        v = new THREE.Vector3().subVectors(c, a),
        q = u.cross(v).normalize();
      for (const w of [a, b, c]) {
        p.push(w.x, w.y, w.z);
        n.push(q.x, q.y, q.z);
      }
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z),
      a = V(-0.5, -0.5, -0.5),
      b = V(0.5, -0.5, -0.5),
      c = V(0.5, 0.5, -0.5),
      d = V(-0.5, 0.5, -0.5),
      e = V(-0.5, -0.5, 0.5),
      f = V(0.5, -0.5, 0.5);
    tri(b, a, d);
    tri(b, d, c);
    tri(d, e, f);
    tri(d, f, c);
    tri(a, e, d);
    tri(b, c, f);
    tri(a, b, f);
    tri(a, f, e);
    wedge.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    wedge.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  }
  // leaves: small quads scattered in a ball, normals pointing outwards so the clump shades like a soft volume
  const leaves = (count, size = 1) => {
    const bush = new THREE.BufferGeometry(),
      p = [],
      n = [],
      idx = [];
    let s = 7;
    const r = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 4294967296;
    for (let i = 0; i < count; i++) {
      const u = r() * 2 - 1,
        a = r() * 6.283,
        k = Math.sqrt(1 - u * u),
        rad = 0.5 * Math.cbrt(0.35 + 0.65 * r()),
        c = new THREE.Vector3(k * Math.cos(a), u, k * Math.sin(a));
      const nn = c.clone(),
        t = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(nn).normalize(),
        b = nn
          .clone()
          .cross(t)
          .normalize()
          .lerp(nn, 0.35 * r()),
        h = (0.055 + 0.05 * r()) * size,
        o = p.length / 3;
      c.multiplyScalar(rad);
      for (const [x, y] of [
        [-1, 0],
        [0, -0.55],
        [1, 0],
        [0, 0.55],
      ]) {
        const q = c
          .clone()
          .addScaledVector(t, x * h)
          .addScaledVector(b, y * h);
        p.push(q.x, q.y, q.z);
        n.push(nn.x, nn.y, nn.z);
      }
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    bush.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    bush.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    bush.setIndex(idx);
    return bush;
  };
  // grass: single blades on a square metre, all of them lit like the ground they stand on
  const blades = (count) => {
    const g = new THREE.BufferGeometry(),
      p = [],
      n = [],
      idx = [];
    let s = 91;
    const r = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 4294967296;
    for (let i = 0; i < count; i++) {
      const x = r() - 0.5,
        z = r() - 0.5,
        a = r() * 6.283,
        w = 0.01 + 0.012 * r(),
        h = 0.45 + 0.55 * r(),
        lean = 0.06 + 0.16 * r(),
        b = r() * 6.283,
        o = p.length / 3;
      p.push(
        x - Math.cos(a) * w,
        -0.5,
        z - Math.sin(a) * w,
        x + Math.cos(a) * w,
        -0.5,
        z + Math.sin(a) * w,
        x + Math.cos(b) * lean,
        h - 0.5,
        z + Math.sin(b) * lean,
      );
      for (let j = 0; j < 3; j++) n.push(Math.cos(b) * 0.25, 0.97, Math.sin(b) * 0.25);
      idx.push(o, o + 1, o + 2);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setIndex(idx);
    const back = idx.slice();
    for (let i = 0; i < back.length; i += 3) [back[i + 1], back[i + 2]] = [back[i + 2], back[i + 1]];
    g.setIndex([...idx, ...back]);
    return g; // both sides, with the same light on them
  };
  // normals carry the shape kind in w, so one shader program can draw everything (fewer programs = much faster loading)
  const kind = (g, k) => {
    const n = g.attributes.normal,
      a = new Float32Array(n.count * 4);
    for (let i = 0; i < n.count; i++) a.set([n.getX(i), n.getY(i), n.getZ(i), k], i * 4);
    g.setAttribute('normal', new THREE.BufferAttribute(a, 4));
    return g;
  };
  return {
    box: kind(strip(new THREE.BoxGeometry(1, 1, 1)), 0),
    cyl: kind(strip(new THREE.CylinderGeometry(0.5, 0.5, 1, 24, 1)), 1),
    cone: kind(strip(new THREE.ConeGeometry(0.5, 1, 24, 1)), 1),
    sphere: kind(strip(new THREE.IcosahedronGeometry(0.5, 2)), 3),
    bulb: kind(strip(new THREE.OctahedronGeometry(0.5, 1)), 3),
    pipe: kind(strip(new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1)), 1),
    rod: kind(strip(new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1)), 1),
    wedge: kind(wedge, 3),
    quad: kind(bothSides(strip(new THREE.PlaneGeometry(1, 1))), 3),
    ring: kind(strip(new THREE.TorusGeometry(0.5, 0.04, 8, 36)), 3),
    hoop: kind(strip(new THREE.TorusGeometry(0.5, 0.04, 4, 14)), 3),
    bush: kind(bothSides(leaves(90)), 2),
    tuft: kind(bothSides(leaves(16, 2.2)), 2),
    grass: kind(blades(44), 2),
  };
}

/** Adds a flipped copy of every triangle: thin things need a back, and then back-face culling can stay on everywhere. */
function bothSides(g) {
  const p = [...g.attributes.position.array],
    n = [...g.attributes.normal.array],
    i = [...g.index.array],
    c = p.length / 3,
    o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute([...p, ...p], 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute([...n, ...n.map((v) => -v)], 3));
  const back = [];
  for (let k = 0; k < i.length; k += 3) back.push(i[k] + c, i[k + 2] + c, i[k + 1] + c);
  o.setIndex([...i, ...back]);
  return o;
}

function cityMaterial(refl, lamps) {
  const { uRefl, uEnv, ...noRefl } = G; // passes that draw reflections must not read the textures they write
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: refl ? noRefl : { ...G },
    vertexShader: CITY.vert,
    fragmentShader: CITY.frag,
    defines: { LAMPS: refl ? Math.min(lamps, 4) : lamps, ...(refl ? { REFL: 1 } : {}) },
  });
}

/** Shaders take long to compile, so they are made once; another city (tools/shot-server.mjs builds many) reuses them. */
let made = null;
function materials(lamps) {
  const depth = (vertexShader, o = {}) =>
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { uTime: G.uTime, uWind: G.uWind },
      vertexShader,
      fragmentShader: CITY.depthFrag,
      ...o,
    });
  return (made ??= {
    main: cityMaterial(false, lamps),
    mirror: cityMaterial(true, lamps),
    prepass: depth(CITY.prepassVert, { colorWrite: false }),
    depth: depth(CITY.vert),
    height: depth(CITY.heightVert, { side: THREE.DoubleSide }),
    glass: glassMaterial(),
    halo: haloMaterial(),
  });
}

export class City {
  constructor(kit, lamps = 8) {
    this.lamps = lamps;
    this.reach = LOD.high;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.cells = [];
    this.build(kit);
  }

  build(kit) {
    const geo = shapes(),
      groups = new Map();
    for (const i of kit.inst) {
      const key = group(i);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(i);
    }
    const m = materials(this.lamps);
    this.mat = m.main;
    this.reflMat = m.mirror;
    this.prepassMat = m.prepass;
    this.depthMat = m.depth;
    this.heightMat = m.height;
    this.setLamps(this.lamps);
    for (const [key, list] of groups) {
      const [s, lod] = key.split('|');
      const g = instanced(geo[s], list),
        cell = new THREE.Mesh(g, this.mat);
      cell.matrixAutoUpdate = false;
      cell.userData = {
        lod: +lod,
        c: g.boundingSphere.center,
        r: g.boundingSphere.radius,
        solid: s === 'box' || s === 'cyl' || s === 'pipe',
        top: g.boundingBox.max.y,
      };
      if (s === 'box' && +lod < 2) cell.layers.enable(WALLS);
      this.scene.add(cell);
      this.cells.push(cell);
    }
    if (kit.glass.length) this.glass = glassMesh(geo.box, kit.glass, m.glass);
    this.halos = haloMesh(
      kit.lights.filter((l) => l.halo > 0),
      m.halo,
    );
  }

  dispose() {
    for (const m of [...this.cells, this.glass, this.halos]) m?.geometry.dispose();
  }

  /** How many lamps each pixel considers; part of the quality settings. */
  setLamps(n) {
    this.lamps = n;
    for (const [m, k] of [
      [this.mat, n],
      [this.reflMat, Math.min(n, 4)],
    ])
      if (m.defines.LAMPS !== k) {
        m.defines.LAMPS = k;
        m.needsUpdate = true;
      }
  }

  /** Chooses which cells a pass draws. mode: 'main' | 'refl' | 'shadow' | 'height'. above: cells that lie entirely below this height are left out. */
  select(mode, cam, range = 1e9, above = -1e9) {
    for (const m of this.cells) {
      const d = m.userData,
        dist = Math.max(0, d.c.distanceTo(cam) - d.r);
      const far =
        mode === 'env'
          ? d.solid
            ? [1e9, 30, 0][d.lod]
            : 0
          : mode === 'refl'
            ? [1e9, 60, 0][d.lod]
            : mode === 'shadow'
              ? [1e9, 1e9, 60][d.lod]
              : mode === 'height'
                ? 1e9
                : d.lod
                  ? this.reach[d.lod - 1]
                  : 1e9;
      m.visible = dist < Math.min(far, range) && d.top > above;
      m.renderOrder = Math.min(40, Math.floor(dist / 24)); // near cells first: they hide the rest
      m.material = mode === 'refl' || mode === 'env' ? this.reflMat : this.mat;
    }
  }
}

function instanced(base, list) {
  const n = list.length,
    f = new Float32Array(n * 12),
    b = new Uint8Array(n * 8),
    g = new THREE.InstancedBufferGeometry();
  const lo = new THREE.Vector3(1e9, 1e9, 1e9),
    hi = new THREE.Vector3(-1e9, -1e9, -1e9),
    c8 = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
  list.forEach((i, k) => {
    f.set([i.p[0], i.p[1], i.p[2], i.sd, i.q[0], i.q[1], i.q[2], i.q[3], i.k[0], i.k[1], i.k[2], i.e], k * 12);
    b.set([c8(i.c[0]), c8(i.c[1]), c8(i.c[2]), i.pw ? 255 : 0, i.m, i.a, i.b, i.an], k * 8);
    const r = Math.hypot(...i.k) / 2;
    for (let a = 0; a < 3; a++) {
      lo.setComponent(a, Math.min(lo.getComponent(a), i.p[a] - r));
      hi.setComponent(a, Math.max(hi.getComponent(a), i.p[a] + r));
    }
  });
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('normal', base.attributes.normal);
  const fb = new THREE.InstancedInterleavedBuffer(f, 12),
    bb = new THREE.InstancedInterleavedBuffer(b, 8);
  g.setAttribute('aI0', new THREE.InterleavedBufferAttribute(fb, 4, 0));
  g.setAttribute('aI1', new THREE.InterleavedBufferAttribute(fb, 4, 4));
  g.setAttribute('aI2', new THREE.InterleavedBufferAttribute(fb, 4, 8));
  g.setAttribute('aI3', new THREE.InterleavedBufferAttribute(bb, 4, 0, true));
  g.setAttribute('aI4', new THREE.InterleavedBufferAttribute(bb, 4, 4, true));
  g.instanceCount = n;
  g.boundingBox = new THREE.Box3(lo, hi);
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  return g;
}

/** Greenhouses, canopies and railings: tinted panes with a wet highlight, blended over the scene. */
const glassMaterial = () =>
  new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    defines: { LAMPS: 0 },
    vertexShader: CITY.vert,
    fragmentShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 vW; in vec3 vL; in vec3 vN; in vec3 vNo; flat in vec3 vK; flat in vec4 vCol; flat in vec4 vMat; flat in vec2 vES; flat in vec4 vQ; flat in float vKind;
out vec4 fragColor;
${GLSL_WORLD}${GLSL_LAMPS}
void main() {
  vec3 V = normalize(uCam - vW), N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
  vec2 u = abs(vNo.y) > 0.5 ? vW.xz : vec2(dot(vW.xz, vec2(-N.z, N.x)), vW.y);
  float beads = texture(uNoise, u * 1.9 + vec2(0.0, uTime * 0.02)).a, run = texture(uNoise, vec2(u.x * 1.3, u.y * 0.09 + uTime * 0.06)).g;
  float wet = (1.0 - smoothstep(0.12, 0.30, beads)) * 0.5 + smoothstep(0.66, 0.78, run);
  N = normalize(N + vec3(beads - 0.5, run - 0.5, beads - 0.4) * 0.12 * uWet);
  float F = 0.05 + 0.95 * pow(1.0 - saturate(dot(N, V)), 5.0);
  vec3 R = reflect(-V, N); vec4 bl = bakedLight(vW); vec3 near = bl.rgb + lampsAir(vW, power(vW));
  vec3 c = textureLod(uEnv, R, 1.0).rgb * (F + wet * 0.12) + near * (0.03 + wet * 0.14) + ambient(N) * vCol.rgb * vES.x * 0.4;
  float a = saturate(vES.x + F * 0.6 + wet * 0.12);
  fragColor = vec4(sane(applyFog(c / max(a, 0.05), vW)), saturate(a));
}`,
  });
function glassMesh(base, list, material) {
  const g = instanced(
    base,
    list.map((p) => ({ p: p.p, q: p.q, k: p.k, sd: 0, e: p.o, c: p.c, pw: 0, m: 0, a: 0, b: 0, an: 0 })),
  );
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 60;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Soft glow around lamps: light scattered by wet air. */
const haloMaterial = () =>
  new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform mat4 viewMatrix, projectionMatrix; in vec3 position; in vec4 aP; in vec4 aC; out vec2 vP; flat out vec3 vC;
${GLSL_WORLD}
void main() {
  vec4 v = viewMatrix * vec4(aP.xyz, 1.0); float d = length(v.xyz);
  v.xyz *= max(0.2, 1.0 - 0.6 / d); v.xy += position.xy * aP.w;
  float on = aC.w > 0.5 ? 0.03 + 0.97 * power(aP.xyz) : 1.0, haze = 0.35 + 0.65 * saturate(uRain + uFog.x * 120.0);
  vC = aC.rgb * on * haze * exp(-fogDepth(uCam, (aP.xyz - uCam) / d, d) * 0.9) * smoothstep(0.6, 3.0, d);
  vP = position.xy; gl_Position = projectionMatrix * v;
}`,
    fragmentShader: /* glsl */ `${GLSL_HEAD}
in vec2 vP; flat in vec3 vC; out vec4 fragColor;
void main() { float r = length(vP); float g = exp(-r * r * 6.0) * 0.10 + 0.012 / (r * r * 8.0 + 0.05); fragColor = vec4(sane(vC * g * (1.0 - smoothstep(0.5, 1.0, r))), 1.0); }`,
  });
function haloMesh(lights, material) {
  if (!lights.length) return null;
  const g = new THREE.InstancedBufferGeometry(),
    n = lights.length,
    a = new Float32Array(n * 8);
  lights.forEach((l, i) =>
    a.set([...l.p, l.halo, l.c[0] ** 2.2 * Math.min(l.i, 4), l.c[1] ** 2.2 * Math.min(l.i, 4), l.c[2] ** 2.2 * Math.min(l.i, 4), l.pw], i * 8),
  );
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const b = new THREE.InstancedInterleavedBuffer(a, 8);
  g.setAttribute('aP', new THREE.InterleavedBufferAttribute(b, 4, 0));
  g.setAttribute('aC', new THREE.InterleavedBufferAttribute(b, 4, 4));
  g.instanceCount = n;
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 70;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
