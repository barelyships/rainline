// Look-dev entry for the sign atlas, driven by tools/signs-preview.mjs: contact sheets, the whole atlas, and signs on a wall at night.
import '@fontsource-variable/archivo/wdth.css';
import * as THREE from 'three';
import { SIGNS, SIGN_LIST } from '../../src/world/signs.js';
import { paintSign, signAtlas } from '../../src/render/sign-atlas.js';

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const lin = (v) => (v / 255) ** 2.2,
  enc = (v) => Math.min(255, 255 * v ** (1 / 2.2)),
  film = (x) => (x * (2.43 * x + 0.05)) / (x * (2.38 * x + 0.62) + 0.13);

/** RGBA with emission in alpha -> something to look at. raw: colour only, glow: emission only, lit: under a lamp at night. */
function show(p, mode, lamp = 0.9, power = 5) {
  const c = canvas(p.w, p.h),
    g = c.getContext('2d'),
    d = g.createImageData(p.w, p.h);
  for (let i = 0; i < p.data.length; i += 4) {
    const a = p.data[i + 3] / 255;
    for (let k = 0; k < 3; k++) {
      const v = p.data[i + k];
      d.data[i + k] = mode === 'raw' ? v : mode === 'glow' ? a * 255 : enc(film(lin(v) * ((1 - a) * lamp + a * power)));
    }
    d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  if (mode === 'lit') {
    const b = canvas(p.w, p.h),
      q = b.getContext('2d');
    for (const [r, k] of [
      [3, 0.35],
      [12, 0.3],
      [40, 0.25],
    ]) {
      q.filter = `blur(${r}px) brightness(0.8)`;
      q.drawImage(c, 0, 0);
      g.globalAlpha = k;
      g.globalCompositeOperation = 'screen';
      g.drawImage(b, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  }
  return c;
}

/** Several signs on one sheet, in rows no wider than `width`. */
async function sheet(names, { scale = 1, mode = 'raw', width = 1400, zoom = 1, crop = null } = {}) {
  const items = [],
    times = {};
  for (const n of names) {
    const t = performance.now();
    const p = await paintSign(n, scale);
    times[n] = +(performance.now() - t).toFixed(1);
    items.push(show(p, mode));
  }
  const gap = 14,
    rows = [[]];
  let x = gap;
  for (const c of items) {
    if (x + c.width * zoom + gap > width && rows.at(-1).length) {
      rows.push([]);
      x = gap;
    }
    rows.at(-1).push(c);
    x += c.width * zoom + gap;
  }
  const hs = rows.map((r) => Math.max(...r.map((c) => c.height * zoom))),
    out = canvas(
      Math.min(4096, Math.max(...rows.map((r) => r.reduce((a, c) => a + c.width * zoom + gap, gap)))),
      hs.reduce((a, h) => a + h + gap, gap),
    ),
    g = out.getContext('2d');
  g.fillStyle = '#1b1d20';
  g.fillRect(0, 0, out.width, out.height);
  g.imageSmoothingEnabled = zoom < 1;
  g.imageSmoothingQuality = 'high';
  let y = gap;
  rows.forEach((r, i) => {
    let q = gap;
    for (const c of r) {
      g.drawImage(c, q, y, c.width * zoom, c.height * zoom);
      q += c.width * zoom + gap;
    }
    y += hs[i] + gap;
  });
  if (crop) {
    const c = canvas(crop[2], crop[3]);
    c.getContext('2d').drawImage(out, ...crop, 0, 0, crop[2], crop[3]);
    return { url: c.toDataURL(), times };
  }
  return { url: out.toDataURL(), times };
}

/** The finished atlas, scaled down, with timings. */
async function full(size, view = 2048, level = 0) {
  const t = performance.now(),
    tex = await signAtlas(size),
    ms = performance.now() - t,
    m = tex.mipmaps[level],
    c = show({ w: m.width, h: m.height, data: m.data }, 'raw'),
    o = canvas(view, view),
    g = o.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, view, view);
  return { url: o.toDataURL(), ms: Math.round(ms) };
}

// ---- a wet roof at night ------------------------------------------------------------------------------------------------

const GLSL = /* glsl */ `precision highp float; precision highp int;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
#define N 6
uniform vec4 uBox[N]; uniform vec4 uCol[N]; uniform vec3 uEye; uniform float uLamp, uWet;
/** Light from the glowing signs, as if each were a few point lamps on its face. n: normal of what is lit. */
vec3 signLight(vec3 p, vec3 n) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < N; i++) if (uCol[i].a > 0.0) for (int k = 0; k < 9; k++) {
    vec3 q = vec3(uBox[i].xy + uBox[i].zw * (vec2(k % 3, k / 3) - 1.0) * 0.33, 0.25) - p; float d2 = dot(q, q); c += uCol[i].rgb * uCol[i].a * uBox[i].z * uBox[i].w * max(dot(n, q / sqrt(d2)), 0.0) * max(q.z < 0.0 ? 1.0 : 0.35, 0.0) / (d2 + 0.3) / 9.0;
  }
  return c * 2.2;
}
vec3 film(vec3 x) { x = max(vec3(0.0), x); return (x * (2.43 * x + 0.05)) / (x * (2.38 * x + 0.62) + 0.13); }`;
const VERT = /* glsl */ `precision highp float; in vec3 position; in vec2 uv; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; out vec3 vP; out vec2 vU; void main() { vU = uv; vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`;
const mat = (frag, u) =>
  new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: GLSL + 'in vec3 vP; in vec2 vU; out vec4 o;\n' + frag,
    uniforms: u,
    side: THREE.DoubleSide,
  });
let gl, tex, texSize;

/**
 * Hangs signs on a dark brick wall over a wet roof. o: { signs: [[name, x, y (bottom), width in metres]], eye, look, fov, size, e: emission strength per kind, lamp }
 * Printed signs get two warm floodlights each from above, the rest light themselves and everything around them.
 */
async function scene(o) {
  const [W, H] = o.size ?? [1280, 720],
    E = { neon: 4, channel: 2.6, led: 1.7, print: 0, ...o.e };
  gl ??= new THREE.WebGLRenderer({ antialias: false });
  gl.setSize(W, H, false);
  gl.autoClear = false;
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  if (!tex || texSize !== (o.atlas ?? 4096)) {
    texSize = o.atlas ?? 4096;
    tex = await signAtlas(texSize);
  }
  const S = o.signs.map(([n, x, y, w]) => {
      const s = SIGNS[n],
        W2 = w ?? s.size[0];
      return { ...s, name: n, X: x, Y: y, W: W2, H: W2 / s.aspect };
    }),
    c = (h) => new THREE.Color(h);
  const u = {
    uBox: {
      value: Array.from({ length: 6 }, (_, i) => (S[i] ? new THREE.Vector4(S[i].X, S[i].Y + S[i].H / 2, S[i].W, S[i].H) : new THREE.Vector4())),
    },
    uEye: { value: new THREE.Vector3(...o.eye) },
    uLamp: { value: o.lamp ?? 1 },
    uWet: { value: 1 },
    uCol: {
      value: Array.from({ length: 6 }, (_, i) => {
        if (!S[i] || S[i].kind === 'print') return new THREE.Vector4();
        const q = c(S[i].glow[0]);
        return new THREE.Vector4(q.r, q.g, q.b, S[i].lum);
      }),
    },
    tRefl: { value: null },
    uReflM: { value: new THREE.Matrix4() },
    tSigns: { value: tex },
  };
  const sc = new THREE.Scene(),
    add = (g, m, x, y, z) => {
      const q = new THREE.Mesh(g, m);
      q.position.set(x, y, z);
      sc.add(q);
      return q;
    };
  const wall = add(
    new THREE.PlaneGeometry(90, 40),
    mat(
      /* glsl */ `void main() {
    vec2 b = vP.xy / vec2(0.225, 0.075); b.x += 0.5 * mod(floor(b.y), 2.0); vec2 f = fract(b), id = floor(b), w = fwidth(b); float m = min(smoothstep(0.02, 0.05 + w.x, min(f.x, 1.0 - f.x)), smoothstep(0.06, 0.13 + w.y, min(f.y, 1.0 - f.y)));
    m = mix(m, 0.85, clamp(max(w.x, w.y) * 1.6 - 0.3, 0.0, 1.0));
    vec3 alb = mix(vec3(0.16, 0.14, 0.12), vec3(0.24, 0.095, 0.06) * (0.6 + 0.7 * hash(id)), m) * (0.55 + 0.7 * vnoise(vP.xy * 0.7) * vnoise(vP.xy * vec2(3.0, 0.4) + 7.0)), n = normalize(vec3((hash(id) - 0.5) * 0.12, (f.y - 0.5) * 0.25 * m, 1.0));
    vec3 l = signLight(vP, n) + vec3(0.020, 0.024, 0.034) + vec3(0.10, 0.055, 0.026) * exp(-vP.y * 0.12);
    vec3 v = normalize(uEye - vP), r = reflect(-v, n); float fr = 0.04 + 0.5 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    o = vec4(alb * l * 0.75 + fr * signLight(vP + r * 1.5, r) * uWet * 0.5, 1.0); }`,
      u,
    ),
    0,
    20,
    0,
  );
  const floor = add(
    new THREE.PlaneGeometry(90, 60),
    mat(
      /* glsl */ `uniform sampler2D tRefl; uniform mat4 uReflM; void main() {
    vec3 v = normalize(uEye - vP); float d = length(uEye - vP), pud = smoothstep(0.42, 0.62, vnoise(vP.xz * 0.33) * 0.7 + vnoise(vP.xz * 1.3) * 0.3); vec2 j = (vec2(vnoise(vP.xz * 9.0), vnoise(vP.zx * 9.0 + 4.0)) - 0.5) * mix(0.05, 0.008, pud);
    vec4 q = uReflM * vec4(vP, 1.0); vec2 s = q.xy / q.w * 0.5 + 0.5; vec3 rf = vec3(0.0); for (int i = 0; i < 5; i++) rf += textureLod(tRefl, s + j + vec2(0.0, float(i - 2) * mix(0.016, 0.002, pud)), mix(3.0, 0.5, pud)).rgb; rf /= 5.0;
    float fr = 0.02 + 0.98 * pow(1.0 - max(v.y, 0.0), 5.0); o = vec4(vec3(0.022, 0.021, 0.020) * (signLight(vP, vec3(0, 1, 0)) + 0.02) + rf * fr, 1.0); }`,
      u,
    ),
    0,
    0,
    30,
  );
  floor.rotation.x = -Math.PI / 2;
  for (const s of S) {
    if (!s.cut)
      add(
        new THREE.BoxGeometry(s.W + 0.16, s.H + 0.16, 0.2),
        mat('void main() { o = vec4(vec3(0.02) * (signLight(vP, vec3(0.0, 0.0, 1.0)) * 0.2 + 0.05), 1.0); }', u),
        s.X,
        s.Y + s.H / 2,
        0.12,
      );
    const m = mat(
      /* glsl */ `uniform sampler2D tSigns; uniform vec4 uRect, uB; uniform float uE, uPrint, uCut; void main() {
      vec2 k = vec2(vU.x, 1.0 - vU.y); vec4 t = texture(tSigns, uRect.xy + k * uRect.zw); if (uCut > 0.5 && max(max(t.r, t.g), max(t.b, t.a)) < 0.035) discard;
      vec3 col = pow(t.rgb, vec3(2.2)), l = vec3(0.012, 0.015, 0.022) + signLight(vP, vec3(0, 0, 1)) * 0.5, v = normalize(uEye - vP), spec = vec3(0.0);
      float wetn = vnoise(vP.xy * vec2(26.0, 5.0)) - 0.5; vec3 n = normalize(vec3(wetn * 0.05, wetn * 0.02, 1.0));
      if (uPrint > 0.5) for (int i = 0; i < 2; i++) { vec3 L = vec3(uB.x + (float(i) - 0.5) * uB.z * 0.55, uB.y + uB.w * 0.5 + 0.35, 1.6 + uB.w * 0.10) - vP; float d2 = dot(L, L); L /= sqrt(d2); vec3 e = uLamp * vec3(1.0, 0.76, 0.52) * max(L.z, 0.0) / (d2 + 0.4) * (2.2 + uB.w * uB.w * 0.32); l += e; vec3 h = normalize(L + v); spec += e * pow(max(dot(n, h), 0.0), 180.0) * 1.2; }
      o = vec4(col * (1.0 - t.a) * l + col * t.a * uE + spec * (1.0 - t.a) * 0.5, 1.0); }`,
      {
        ...u,
        uRect: { value: new THREE.Vector4(s.x, s.y, s.w, s.h) },
        uB: { value: new THREE.Vector4(s.X, s.Y + s.H / 2, s.W, s.H) },
        uE: { value: E[s.kind] * (s.kind === 'print' ? 0 : 1) },
        uPrint: { value: s.kind === 'print' ? 1 : 0 },
        uCut: { value: s.cut ? 1 : 0 },
      },
    );
    add(new THREE.PlaneGeometry(s.W, s.H), m, s.X, s.Y + s.H / 2, 0.24);
  }
  const cam = new THREE.PerspectiveCamera(o.fov ?? 60, W / H, 0.1, 300);
  cam.position.set(...o.eye);
  cam.lookAt(...(o.look ?? [0, o.eye[1], 0]));
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const rt = (w, h, s = 0, mip = false) =>
    new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: s,
      generateMipmaps: mip,
      minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
  // the floor mirrors the scene: same camera, world turned upside down
  const ref = rt(W / 2, H / 2, 0, true),
    main = rt(W, H, 4),
    flip = new THREE.Matrix4().makeScale(1, -1, 1),
    rc = cam.clone();
  rc.matrixAutoUpdate = false;
  rc.matrixWorldAutoUpdate = false;
  rc.matrixWorldInverse.copy(cam.matrixWorldInverse).multiply(flip);
  rc.matrixWorld.copy(rc.matrixWorldInverse).invert();
  u.uReflM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  floor.visible = false;
  gl.setRenderTarget(ref);
  gl.setClearColor(0x000000, 1);
  gl.clear();
  gl.render(sc, rc);
  floor.visible = true;
  u.tRefl.value = ref.texture;
  gl.setRenderTarget(main);
  gl.setClearColor(new THREE.Color(0.012, 0.011, 0.013), 1);
  gl.clear();
  gl.render(sc, cam);
  // bloom: a stack of ever smaller copies
  const quad = (frag, un) => {
    const q = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        depthTest: false,
        uniforms: un,
        vertexShader: 'in vec3 position; out vec2 v; void main() { v = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: GLSL + 'in vec2 v; out vec4 o; uniform sampler2D tA, tB; uniform vec2 uT; uniform float uK;\n' + frag,
      }),
    );
    q.frustumCulled = false;
    const s2 = new THREE.Scene();
    s2.add(q);
    return (t) => {
      gl.setRenderTarget(t);
      gl.render(s2, cam);
    };
  };
  const chain = [];
  let src = main.texture,
    w = W,
    h = H;
  for (let i = 0; i < 6; i++) {
    const t = rt((w = w >> 1), (h = h >> 1));
    quad(
      'void main() { vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += min(texture(tA, v + vec2(x, y) * uT).rgb, vec3(30.0)) * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0); o = vec4(c / 16.0, 1.0); }',
      { tA: { value: src }, uT: { value: new THREE.Vector2(1 / w / 1.4, 1 / h / 1.4) } },
    )(t);
    chain.push(t);
    src = t.texture;
  }
  let up = chain.at(-1);
  for (let i = chain.length - 2; i >= 0; i--) {
    const t = rt(chain[i].width, chain[i].height);
    quad(
      'void main() { vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(tB, v + vec2(x, y) * uT).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0); o = vec4(mix(texture(tA, v).rgb, c / 16.0, 0.6), 1.0); }',
      { tA: { value: chain[i].texture }, tB: { value: up.texture }, uT: { value: new THREE.Vector2(1 / up.width, 1 / up.height) } },
    )(t);
    up = t;
  }
  quad('void main() { vec3 c = mix(texture(tA, v).rgb, texture(tB, v).rgb, 0.10) * uK; o = vec4(pow(film(c), vec3(1.0 / 2.2)), 1.0); }', {
    tA: { value: main.texture },
    tB: { value: up.texture },
    uK: { value: o.expo ?? 1 },
  })(null);
  const url = gl.domElement.toDataURL();
  for (const t of [ref, main, ...chain]) t.dispose();
  return url;
}

window.__signs = { SIGNS, SIGN_LIST, sheet, full, paintSign, signAtlas, scene, ready: true };
