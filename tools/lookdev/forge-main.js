// Look-dev page for the material forge, driven by tools/forge-preview.mjs. Shows every layer the way players will meet it: on a wall, a
// floor and a round thing, at night, lit by one warm lamp at a grazing angle and a cold glow from far away, dry and in the rain.
// The wetness formulas follow the city shader's, so a material that works here works there.
import * as THREE from 'three';
import { forge, LAYERS, TILE, PROPS } from '../../src/render/forge.js';
import { VERT } from '../../src/render/forge-shaders.js';

const canvas = document.getElementById('game');
const R = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
R.outputColorSpace = THREE.LinearSRGBColorSpace;
R.autoClear = false;
const gl = R.getContext();
let maps = null;

// ---- shaders ------------------------------------------------------------------------------------------------------

const HEAD = /* glsl */ `precision highp float; precision highp int; precision highp sampler2DArray;
#define sat(x) clamp(x, 0.0, 1.0)
uniform sampler2DArray uAlb, uSrf; uniform float uLayer, uTile;
`;
const FLAT_V = `precision highp float; in vec3 position; out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
/** One map, unlit. uMode: 0 colour, 1 normal, 2 roughness, 3 height, 4 occlusion. uView: corner and size of the window in repeats. */
const FLAT_F = /* glsl */ `${HEAD}
in vec2 vUv; out vec4 o; uniform int uMode; uniform vec4 uView;
void main() {
  vec3 q = vec3(uView.xy + vUv * uView.zw, uLayer); vec4 a = texture(uAlb, q), s = texture(uSrf, q); vec2 n = s.rg * 2.0 - 1.0;
  o = vec4(vec3(uMode == 2 ? a.a : uMode == 3 ? s.b : s.a), 1.0);
  if (uMode == 0) o.rgb = a.rgb; else if (uMode == 1) o.rgb = vec3(s.rg, 0.5 + 0.5 * sqrt(max(0.0, 1.0 - dot(n, n))));
}`;
const LIT_V = /* glsl */ `precision highp float;
in vec3 position, normal, tangent; in vec2 uv; uniform mat4 viewMatrix, projectionMatrix;
out vec3 vW, vN, vT; out vec2 vUv;
void main() { vW = position; vN = normal; vT = tangent; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const LIT_F = /* glsl */ `${HEAD}
in vec3 vW, vN, vT; in vec2 vUv; out vec4 o;
uniform vec3 uCam, uLamp, uTint; uniform vec2 uProps; uniform float uWet, uBright, uPower;
float h1(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** The city at night as a reflection sees it: dirty orange haze low down, near-black above, lit windows across the street. */
vec3 env(vec3 r, float rough) {
  vec3 haze = mix(vec3(0.040, 0.029, 0.021), vec3(0.009, 0.011, 0.016), sat(r.y * 1.5));
  vec3 c = mix(vec3(0.010, 0.009, 0.008), haze, smoothstep(-0.08 - rough * 0.6, 0.04 + rough * 0.6, r.y));
  vec2 a = vec2(atan(r.x, r.z) * 16.0, r.y * 20.0), i = floor(a), f = a - i; float e = 0.06 + rough * 0.9;
  vec2 w = smoothstep(vec2(0.2 - e), vec2(0.2 + e), f) * (1.0 - smoothstep(vec2(0.8, 0.85) - e, vec2(0.8, 0.85) + e, f)); float win = w.x * w.y;
  float on = mix(step(0.62, h1(i)), 0.38, sat(rough * 2.5)), cold = mix(step(0.8, h1(i + 9.0)), 0.2, sat(rough * 2.5));
  float roof = 0.25 + 0.35 * h1(vec2(floor(a.x / 7.0), 3.0));
  float wall = smoothstep(roof + rough * 0.3, roof - rough * 0.3 - 0.01, r.y) * smoothstep(-0.02 - rough * 0.3, 0.02 + rough * 0.3, r.y);
  return c * (1.0 - wall * 0.7) + wall * mix(win, 0.36, sat(rough * 2.0)) * on * mix(vec3(1.0, 0.62, 0.30), vec3(0.8, 0.9, 1.0), cold) * 0.55;
}
/** One light of colour E from direction L: Lambert plus GGX. */
vec3 light(vec3 L, vec3 E, vec3 N, vec3 V, float rough, vec3 F0, vec3 dif) {
  float nl = dot(N, L); if (nl <= 0.0) return vec3(0.0);
  vec3 h = normalize(L + V); float nv = max(dot(N, V), 0.02), nh = sat(dot(N, h)), a = max(rough * rough, 0.004), a2 = a * a, k = a * 0.5;
  float d = nh * nh * (a2 - 1.0) + 1.0; vec3 F = F0 + (1.0 - F0) * pow(1.0 - sat(dot(V, h)), 5.0);
  return E * nl * (dif / 3.14159 + F * a2 / (3.14159 * d * d) / (4.0 * mix(nl, 1.0, k) * mix(nv, 1.0, k)));
}
void main() {
  vec3 Ng = normalize(vN), T = normalize(vT), B = cross(Ng, T), V = normalize(uCam - vW), q = vec3(vUv / uTile, uLayer);
  vec4 a = texture(uAlb, q), s = texture(uSrf, q); vec3 alb = pow(a.rgb, vec3(2.2)) * uTint;
  float rough = a.a, ao = mix(1.0, s.a, 0.85), puddle = 0.0; bool up = Ng.y > 0.7;
  vec2 n = s.rg * 2.0 - 1.0; vec3 N = normalize(T * n.x + B * n.y + Ng * sqrt(max(0.05, 1.0 - dot(n, n))));
  // rain: porous things darken, everything gets glossier, water collects in the low spots
  float wet = uWet * (up ? 1.0 : 0.6);
  if (up && uWet > 0.0) {
    float lay = 0.5 + 0.25 * sin(vW.x * 1.3 + sin(vW.z * 1.9)) + 0.25 * sin(vW.z * 1.7 + 1.3 * sin(vW.x * 0.9 + 1.0)) + (0.5 - s.b) * 0.7;
    puddle = smoothstep(0.66, 0.74, lay) * uWet; N = normalize(mix(N, Ng, max(puddle, wet * 0.35)));
  }
  alb *= mix(1.0, 0.5, wet * uProps.y) * mix(1.0, 0.55, puddle);
  rough = mix(mix(rough, rough * (up ? 0.32 : 0.52), wet * 0.9), 0.015, puddle);
  vec3 F0 = mix(vec3(0.04), alb, uProps.x), dif = alb * (1.0 - uProps.x * 0.85), c = vec3(0.0), L = uLamp - vW; float d2 = dot(L, L);
  c += light(L / sqrt(d2), vec3(1.0, 0.62, 0.32) * 5.2 * uPower / (d2 + 0.05), N, V, max(rough, 0.05), F0, dif) * mix(1.0, ao, 0.5);
  c += light(normalize(vec3(-0.75, 0.42, 0.62)), vec3(0.42, 0.58, 0.85) * 0.055, N, V, max(rough, 0.05), F0, dif);
  c += dif * ao * mix(vec3(0.016, 0.014, 0.013), vec3(0.020, 0.021, 0.025), N.y * 0.5 + 0.5);
  vec3 F = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - sat(dot(N, V)), 5.0);
  c += env(reflect(-V, N), rough) * F * (1.0 - rough * 0.7) * mix(1.0, ao, 0.7);
  c *= uBright; c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);   // filmic curve
  o = vec4(pow(sat(c), vec3(1.0 / 2.2)), 1.0);
}`;

const U = (value) => ({ value }),
  V3 = (...v) => U(new THREE.Vector3(...v));
const u = {
  uAlb: U(null),
  uSrf: U(null),
  uLayer: U(0),
  uTile: U(1),
  uMode: U(0),
  uView: U(new THREE.Vector4()),
  uCam: V3(),
  uLamp: V3(),
  uTint: V3(1, 1, 1),
  uProps: U(new THREE.Vector2()),
  uWet: U(0),
  uBright: U(1),
  uPower: U(1),
};
const mat = (vertexShader, fragmentShader, o) =>
  new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: u, ...o });
const flatMat = mat(FLAT_V, FLAT_F, { depthTest: false }),
  litMat = mat(LIT_V, LIT_F, { side: THREE.DoubleSide });

// ---- the set ------------------------------------------------------------------------------------------------------

const flatScene = new THREE.Scene();
flatScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), flatMat));
flatScene.children[0].frustumCulled = false;

/** A strip of quads. f(i, j) -> [position, normal, tangent along +u, uv in metres] for i, j in 0..1. */
function sheet(nu, f) {
  const at = { position: [], normal: [], tangent: [], uv: [] },
    names = Object.keys(at),
    idx = [];
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= nu; i++) f(i / nu, j).forEach((v, k) => at[names[k]].push(...v));
  for (let i = 0; i < nu; i++) idx.push(i, i + 1, i + nu + 1, i + 1, i + nu + 2, i + nu + 1);
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  for (const k of names) g.setAttribute(k, new THREE.Float32BufferAttribute(at[k], k === 'uv' ? 2 : 3));
  const m = new THREE.Mesh(g, litMat);
  m.frustumCulled = false;
  return m;
}
/** Floor and back wall, W wide, H high, D deep, and a column of radius r. */
function room(W, H, D, r) {
  const s = new THREE.Scene(),
    X = [1, 0, 0];
  s.add(sheet(1, (i, j) => [[(i - 0.5) * W, 0, j * D], [0, 1, 0], X, [(i - 0.5) * W, -j * D]]));
  s.add(sheet(1, (i, j) => [[(i - 0.5) * W, j * H, 0], [0, 0, 1], X, [(i - 0.5) * W, j * H]]));
  if (r)
    s.add(
      sheet(64, (i, j) => {
        const a = i * 6.28319,
          c = Math.cos(a),
          k = Math.sin(a);
        return [
          [-1.55 + k * r, j * 2.3, 1.15 + c * r],
          [k, 0, c],
          [c, 0, -k],
          [a * r, j * 2.3],
        ];
      }),
    );
  return s;
}
const NEAR = room(9, 5, 9, 0.5),
  FAR = room(60, 26, 50, 0);
const VIEWS = {
  room: { set: NEAR, pos: [0.35, 1.66, 4.1], look: [-0.1, 0.95, 0], lamp: [1.7, 2.6, 0.55], fov: 62, bright: 3.4 },
  close: { set: NEAR, pos: [0.9, 1.45, 1.35], look: [0.55, 1.2, 0], lamp: [1.75, 2.1, 0.3], fov: 62, bright: 2.6 },
  floor: { set: NEAR, pos: [0.4, 1.66, 5.2], look: [0.2, 0.0, 2.9], lamp: [2.0, 0.9, 2.2], fov: 66, bright: 3.4 },
  far: { set: FAR, pos: [6, 9, 30], look: [0, 9, 0], lamp: [14, 21, 7], fov: 62, bright: 4, power: 40 }, // does the repeat show as a grid?
};
/** The sort of tints level designers put on the pale, neutral layers. */
const TINT = {
  concrete: [0.42, 0.41, 0.39],
  panel: [0.45, 0.44, 0.42],
  brickpaint: [0.62, 0.6, 0.54],
  stucco: [0.55, 0.47, 0.36],
  stone: [0.62, 0.57, 0.48],
  walltile: [0.55, 0.62, 0.58],
  membrane: [0.55, 0.55, 0.54],
  paver: [0.45, 0.44, 0.42],
  corrugated: [0.55, 0.57, 0.58],
  paint: [0.16, 0.26, 0.24],
  canvas: [0.2, 0.27, 0.22],
  louvre: [0.5, 0.5, 0.48],
};

// ---- drawing ------------------------------------------------------------------------------------------------------

function begin(w, h) {
  R.setPixelRatio(1);
  R.setSize(w, h, false);
  R.setRenderTarget(null);
  R.setScissorTest(false);
  R.setClearColor(0x000000, 1);
  R.clear();
}
function port(x, y, w, h) {
  R.setViewport(x, y, w, h);
  R.setScissor(x, y, w, h);
  R.setScissorTest(true);
}
function pick(name) {
  u.uAlb.value = maps.albedo;
  u.uSrf.value = maps.surface;
  u.uLayer.value = LAYERS.indexOf(name);
  u.uTile.value = TILE[name];
  u.uProps.value.set(PROPS[name].metal, PROPS[name].porous);
}
function shot(name, view, wet, tint, x, y, w, h) {
  const v = VIEWS[view],
    cam = new THREE.PerspectiveCamera(v.fov, w / h, 0.05, 300);
  cam.position.set(...v.pos);
  cam.lookAt(...v.look);
  cam.updateMatrixWorld();
  pick(name);
  u.uCam.value.copy(cam.position);
  u.uLamp.value.set(...v.lamp);
  u.uTint.value.set(...tint);
  u.uBright.value = v.bright;
  u.uPower.value = v.power ?? 1;
  u.uWet.value = wet;
  port(x, y, w, h);
  R.clear();
  R.render(v.set, cam);
}
/** The pixels of one mip level of one layer. */
function pixels(tex, layer, level, size) {
  const m = size >> level,
    d = new Uint8Array(m * m * 4),
    fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, R.properties.get(tex).__webglTexture, level, layer);
  gl.readPixels(0, 0, m, m, gl.RGBA, gl.UNSIGNED_BYTE, d);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
  R.resetState();
  return d;
}
/** Waits until the GPU has really finished. */
function finish() {
  R.setRenderTarget(null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
}

window.__forge = {
  LAYERS,

  make(size, only) {
    maps?.dispose();
    const t0 = performance.now();
    maps = forge(R, size, { only });
    const t1 = performance.now();
    finish();
    return { submit: Math.round(t1 - t0), total: Math.round(performance.now() - t0), glError: gl.getError() };
  },
  /** Milliseconds per layer. "setup" is everything before the first one, and the first layer of a group also pays for its program. */
  profile(size, only) {
    maps?.dispose();
    let t = performance.now();
    const out = {};
    const lap = (k) => {
      finish();
      const n = performance.now();
      out[k] = Math.round(n - t);
      t = n;
    };
    maps = forge(R, size, { only, start: () => lap('setup'), each: lap });
    lap('mips');
    return out;
  },
  /** Does it tile? Paint everything again half a repeat further on and compare with the first set rolled by half a repeat: the same, if it does. */
  tiles(size, only) {
    const names = only ?? LAYERS,
      h = size / 2,
      both = (m, n) => [m.albedo, m.surface].map((t) => pixels(t, LAYERS.indexOf(n), 0, size));
    const a = forge(R, size, { only: names }),
      first = names.map((n) => both(a, n));
    a.dispose();
    const b = forge(R, size, { only: names, vert: VERT.replace('* 0.5 + 0.5;', '* 0.5 + 1.0;') });
    const out = names.map((name, i) => {
      const now = both(b, name);
      let sum = 0,
        bad = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const p = (y * size + x) * 4,
            q = (((y + h) % size) * size + ((x + h) % size)) * 4;
          let d = 0;
          for (let k = 0; k < 2; k++) for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(now[k][p + c] - first[i][k][q + c]));
          sum += d;
          if (d > 12) bad++;
        }
      return [name, sum / size / size, (bad / size / size) * 100];
    });
    b.dispose();
    return out;
  },
  /** A fingerprint per layer: compare before and after to prove that a clean-up changed nothing. */
  prints(size) {
    const m = forge(R, size),
      out = {};
    LAYERS.forEach((name, i) => {
      let h = 2166136261;
      for (const t of [m.albedo, m.surface]) for (const v of pixels(t, i, 0, size)) h = Math.imul(h ^ v, 16777619);
      out[name] = (h >>> 0).toString(16);
    });
    m.dispose();
    return out;
  },
  /**
   * Numbers to argue with. lum, rough, ao, height: 1st, 50th and 99th percentile. bump: variance of the normals. clipped: share of
   * heights that hit the end of the relief range. blotch: unevenness between sixteenths of the tile, which shows as a grid from afar.
   */
  stats(name) {
    const layer = LAYERS.indexOf(name),
      n = maps.albedo.image.width,
      lin = (v) => (v / 255) ** 2.2,
      r3 = (x) => Math.round(x * 1000) / 1000;
    const every = (d, f) => Array.from({ length: d.length / 4 }, (_, i) => f(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]));
    const mean = (v) => v.reduce((x, y) => x + y, 0) / v.length,
      lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const range = (v) => {
      v.sort((x, y) => x - y);
      return [0.01, 0.5, 0.99].map((k) => r3(v[Math.floor(k * (v.length - 1))]));
    };
    const a = pixels(maps.albedo, layer, 0, n),
      s = pixels(maps.surface, layer, 0, n),
      height = every(s, (x, y, h) => h / 255);
    const blocks = every(pixels(maps.albedo, layer, Math.log2(n) - 2, n), lum),
      mid = mean(blocks);
    return {
      mean: [0, 1, 2].map((c) => r3(mean(every(a, (...v) => lin(v[c]))))),
      lum: range(every(a, lum)),
      rough: range(every(a, (r, g, b, q) => q / 255)),
      bump: r3(mean(every(s, (x, y) => ((x / 127.5 - 1) ** 2 + (y / 127.5 - 1) ** 2) / 2))),
      ao: range(every(s, (x, y, h, o) => o / 255)),
      clipped: r3(mean(height.map((v) => +(v === 0 || v === 1)))),
      height: range(height),
      blotch: r3(Math.sqrt(mean(blocks.map((v) => (v - mid) ** 2))) / mid),
    };
  },

  /** Colour repeated 2 x 2 at full size, then normal, roughness, height and occlusion of one repeat, and a close-up of the normals. */
  flat(name) {
    const cam = new THREE.Camera(),
      one = [0, 0, 1, 1];
    pick(name);
    begin(1536, 1024);
    for (const [mode, view, x, y, s] of [
      [0, [0, 0, 2, 2], 0, 0, 1024],
      [1, one, 1024, 512, 512],
      [2, one, 1024, 256, 256],
      [3, one, 1280, 256, 256],
      [4, one, 1024, 0, 256],
      [1, [0.25, 0.25, 0.25, 0.25], 1280, 0, 256],
    ]) {
      u.uMode.value = mode;
      u.uView.value.set(...view);
      port(x, y, s, s);
      R.render(flatScene, cam);
    }
    return canvas.toDataURL('image/png');
  },
  /** Dry on the left, wet on the right. */
  lit(name, view, tint = [1, 1, 1], w = 800, h = 720) {
    begin(w * 2, h);
    for (const wet of [0, 1]) shot(name, view, wet, tint, wet * w, 0, w, h);
    return canvas.toDataURL('image/png');
  },
  /** Many layers in one picture, tinted the way the game tints them. */
  sheet(names, view, wet, cols, w, h) {
    const rows = Math.ceil(names.length / cols);
    begin(cols * w, rows * h);
    names.forEach((n, i) => shot(n, view, wet, TINT[n] ?? [1, 1, 1], (i % cols) * w, (rows - 1 - Math.floor(i / cols)) * h, w, h));
    return canvas.toDataURL('image/png');
  },
  ready: true,
};
