// Everything after the scene is drawn: ambient occlusion, light scattered by wet air, bloom, the camera's lens and shutter, and the final grade.
import * as THREE from 'three';
import { G, U, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_LAMPS, GLSL_SHADOW, GLSL_IGN } from './common.js';
import { fullscreenPass, fullscreenVert } from './sky.js';
import { Cinema, HANDS } from './cinema.js';

const mat = (frag, uniforms, defines = {}) =>
  fullscreenPass(
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms,
      vertexShader: fullscreenVert(),
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
      defines,
    }),
  );
const rt = (w, h, o = {}) =>
  new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    ...o,
  });
const HEAD = `${GLSL_HEAD}in vec2 vUv; out vec4 fragColor;\n`;
const VIEWPOS = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uInvP; uniform vec2 uTexel;
vec3 vpos(vec2 uv) { float z = textureLod(tDepth, uv, 0.0).r; vec4 q = uInvP * vec4(vec3(uv, z) * 2.0 - 1.0, 1.0); return q.xyz / q.w; }
`;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.size = [1, 1];
    this.uInvP = U(new THREE.Matrix4());
    this.uInvVP = U(new THREE.Matrix4());
    this.uTexel = U(new THREE.Vector2());
    this.tDepth = U(null);
    const shared = { tDepth: this.tDepth, uInvP: this.uInvP, uTexel: this.uTexel };

    // horizon-style ambient occlusion from depth alone, half resolution
    this.ao = mat(
      `${HEAD}${VIEWPOS}${GLSL_IGN}
uniform float uProjY;
void main() {
  vec3 p = vpos(vUv); if (p.z < -140.0 || textureLod(tDepth, vUv, 0.0).r < ${HANDS}) { fragColor = vec4(1.0); return; }
  vec3 dx = vpos(vUv + vec2(uTexel.x, 0.0)) - p, dx2 = p - vpos(vUv - vec2(uTexel.x, 0.0)), dy = vpos(vUv + vec2(0.0, uTexel.y)) - p, dy2 = p - vpos(vUv - vec2(0.0, uTexel.y));
  vec3 n = normalize(cross(abs(dx.z) < abs(dx2.z) ? dx : dx2, abs(dy.z) < abs(dy2.z) ? dy : dy2));
  float R = 1.5, rad = min(R * uProjY / -p.z * 0.5, 0.22), rot = ign(gl_FragCoord.xy) * 6.2831853, occ = 0.0; const int N = 12;
  for (int i = 0; i < N; i++) {
    float k = (float(i) + 0.5) / float(N), a = rot + float(i) * 2.3999632; vec2 o = vec2(cos(a), sin(a)) * rad * k; o.x *= uTexel.x / uTexel.y;
    vec3 v = vpos(vUv + o) - p; float d2 = dot(v, v), nv = dot(n, v) / sqrt(d2 + 1e-4);
    occ += saturate(nv - 0.10) * (1.0 - smoothstep(R * R * 0.4, R * R * 2.2, d2));
  }
  fragColor = vec4(1.0 - min(1.0, max(0.0, 1.0 - pow(saturate(1.0 - occ / float(N) * 2.1), 1.25))), -p.z, 0.0, 1.0);
}`,
      { ...shared, uProjY: U(1) },
    );
    this.aoBlur = mat(
      `${HEAD}
uniform sampler2D tA; uniform vec2 uTexel;
void main() {
  vec2 c = textureLod(tA, vUv, 0.0).rg; float s = c.r, w = 1.0;
  for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) { vec2 q = textureLod(tA, vUv + (vec2(x, y) + 0.5) * uTexel * 2.0, 0.0).rg; float k = exp(-abs(q.g - c.g) * 3.0 / (1.0 + c.g * 0.06)); s += q.r * k; w += k; }
  fragColor = vec4(s / w, c.g, 0.0, 1.0);
}`,
      { tA: U(null), uTexel: this.uTexel },
    );

    // light caught by mist and rain between you and what you look at
    this.vol = mat(
      `${GLSL_HEAD}${GLSL_UNIFORMS}in vec2 vUv; out vec4 fragColor;
uniform sampler2D tDepth; uniform mat4 uInvVP;
#define LAMPS 0
${GLSL_WORLD}${GLSL_LAMPS}${GLSL_SHADOW}${GLSL_IGN}
void main() {
  float z = textureLod(tDepth, vUv, 0.0).r; vec4 q = uInvVP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); vec3 e = q.xyz / q.w - uCam; float L = min(length(e), 90.0); vec3 d = normalize(e);
  const int N = 14; float j = ign(gl_FragCoord.xy), tr = 1.0; vec3 acc = vec3(0.0);
  float ph = pow(saturate(dot(d, uSunDir) * 0.5 + 0.5), 6.0) * 1.7 + 0.12, sunny = step(0.05, dot(uSunCol, vec3(1.0)));
  float prev = 0.0;
  for (int i = 0; i < N; i++) {
    float u = (float(i) + j) / float(N), t = L * u * u, dt = t - prev; prev = t; vec3 p = uCam + d * t;
    float den = 0.0055 * (0.45 + uRain * 0.8 + uFog.x * 60.0) * (0.55 + 0.9 * textureLod(uNoise, p.xz * 0.012 + p.y * 0.017 + 0.004 * uDrift, 0.0).r) + uFog.x * exp(-max(p.y - uFog.z, 0.0) * uFog.y) * 0.5;
    float pw = power(p); vec3 l = bakedLight(p).rgb * 1.2 + (t < 60.0 ? lampsAir(p, pw) * 0.34 : vec3(0.0)) + waveLight(p) * 0.35;
    if (sunny > 0.5) l += uSunCol * ph * sunShadow(p, vec3(0.0), j) * 0.55;
    acc += l * den * dt * tr; tr *= exp(-den * dt);
  }
  fragColor = vec4(min(sane(acc), vec3(30.0)), 1.0);
}`,
      { ...G, tDepth: this.tDepth, uInvVP: this.uInvVP },
    );
    this.blur = mat(
      `${HEAD}uniform sampler2D tA; uniform vec2 uDir;
void main() { vec4 s = textureLod(tA, vUv, 0.0) * 0.2270; s += (textureLod(tA, vUv + uDir * 1.3846, 0.0) + textureLod(tA, vUv - uDir * 1.3846, 0.0)) * 0.3162; s += (textureLod(tA, vUv + uDir * 3.2308, 0.0) + textureLod(tA, vUv - uDir * 3.2308, 0.0)) * 0.0703; fragColor = s; }`,
      { tA: U(null), uDir: U(new THREE.Vector2()) },
    );

    this.down = mat(
      `${HEAD}uniform sampler2D tA; uniform vec2 uTexel; uniform float uFirst;
vec3 s(vec2 o) { vec3 c = sane(textureLod(tA, vUv + o * uTexel, 0.0).rgb); return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.12) : c; }
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2)), d = s(vec2(-2, 0)), e = s(vec2(0)), f = s(vec2(2, 0)), g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  fragColor = vec4(e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125, 1.0);
}`,
      { tA: U(null), uTexel: U(new THREE.Vector2()), uFirst: U(0) },
    );
    this.up = mat(
      `${HEAD}uniform sampler2D tA; uniform sampler2D tB; uniform vec2 uTexel; uniform float uMix;
void main() {
  vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += textureLod(tA, vUv + vec2(x, y) * uTexel, 0.0).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
  fragColor = vec4(mix(textureLod(tB, vUv, 0.0).rgb, c / 16.0, uMix), 1.0);
}`,
      { tA: U(null), tB: U(null), uTexel: U(new THREE.Vector2()), uMix: U(0.62) },
    );

    this.final = mat(
      `${HEAD}${GLSL_IGN}
uniform sampler2D tScene, tBloom, tVol, tAO, tDepth, tDisc, tLine, tLook; uniform mat4 uReproj; uniform vec4 uCine; uniform vec2 uTexel; uniform vec3 uTint; uniform vec4 uGrade; uniform vec4 uFx; uniform vec4 uFade; uniform float uTime, uAO, uLens;
// uGrade: exposure, saturation, contrast, bloom | uFx: rush, underwater, vignette, grain | uCine: shutter (frames), focus, lines, bars
vec3 film(vec3 x) { x = max(vec3(0.0), x); return (x * (2.43 * x + 0.05)) / (x * (2.38 * x + 0.62) + 0.13); }
vec3 scene(vec2 uv) {
  vec3 c = sane(textureLod(tScene, uv, 0.0).rgb);
  vec2 a = textureLod(tAO, uv, 0.0).rg; c *= mix(1.0, saturate(a.r), uAO * exp(-a.g * 0.022));
  if (uCine.y > 0.0) { vec4 q = textureLod(tDisc, uv, 0.0); c = mix(c, q.rgb, q.a); }
  return c;
}
/** 1 inside r, 0 outside, soft over the outer part of the radius. */
float disc(float d, float r, float soft) { return r < 1e-4 ? 0.0 : 1.0 - smoothstep(r * (1.0 - soft), r, d); }
vec3 rnd3(vec2 c) { return fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9)))) * 43758.5453); }
/** Raindrops on the lens. xy: how they bend the picture, z: how much of a drop is here. */
vec3 lensDrops(vec2 uv, float t, float k) {
  float asp = uTexel.y / uTexel.x; vec2 p = vec2(uv.x * asp, uv.y); vec3 o = vec3(0.0);
  for (int L = 0; L < 2; L++) { // beads that land, sit for a while and dry
    vec2 g = p * (L == 0 ? 8.0 : 15.0) + float(L) * 7.3, q = fract(g) - 0.5; vec3 h = rnd3(floor(g));
    float age = fract(t * (0.05 + 0.07 * h.z) + h.x), r = (0.09 + 0.17 * h.y) * smoothstep(0.0, 0.03, age) * (1.0 - smoothstep(0.55, 1.0, age)) * step(h.z, k * 0.5);
    vec2 v = (q - (h.xy - 0.5) * 0.45) * vec2(1.0, 0.86); float m = disc(length(v), r, 0.5); o += vec3(v / max(r, 1e-3) * m, m);
  }
  // a few heavy ones run down, stopping and starting, each drawing a thinning track behind it
  float n = 6.0, col = floor(p.x * n); vec3 h = rnd3(vec2(col, 3.7)); float run = t * (0.09 + 0.12 * h.x) + h.y * 9.0, y = 1.15 - fract(run + 0.045 * sin(run * 23.0)) * 1.35;
  float wob = (h.x - 0.5) * 0.45 + 0.10 * sin(uv.y * 19.0 + h.y * 40.0), on = step(h.z, k * 0.55), r = 0.012 + 0.007 * h.x; vec2 v = vec2((fract(p.x * n) - 0.5 - wob) / n, uv.y - y);
  float head = disc(length(v * vec2(1.0, 0.72)), r, 0.5) * on, tail = disc(abs(v.x), r * 0.5, 0.9) * (1.0 - smoothstep(0.0, 0.34, v.y)) * step(0.0, v.y) * on * 0.6;
  return o + vec3(v / r * head, head) + vec3(v.x / r * tail, 0.0, tail * 0.4);
}
void main() {
  vec2 uv = vUv, c = uv - 0.5; float r2 = dot(c, c); vec3 lens = vec3(0.0);
  if (uLens > 0.01) { lens = lensDrops(vUv, uTime, uLens); uv -= lens.xy * 0.026; }
  if (uFx.y > 0.001) uv += vec2(sin(uv.y * 22.0 + uTime * 2.6), cos(uv.x * 17.0 + uTime * 2.1)) * 0.006 * uFx.y;
  // The shutter stays open while the head turns: every point is drawn along the way it came, found by asking where it was on the last frame.
  // Speed adds a pull towards the middle. The hands move with the camera and stay sharp.
  vec3 col; vec2 way = c * uFx.x * smoothstep(0.03, 0.35, r2) * 0.075, asp = vec2(uTexel.y / uTexel.x, 1.0); float z = textureLod(tDepth, vUv, 0.0).r;
  if (uCine.x > 0.0) { vec4 q = uReproj * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); vec2 v = (vUv - (q.xy / q.w * 0.5 + 0.5)) * uCine.x; way += v * min(1.0, 0.05 / max(length(v * asp), 1e-5)); }
  float crisp = 1.0;
  if (z >= ${HANDS} && length(way / uTexel) > 0.9) {
    crisp = 0.0;
    col = vec3(0.0); float j = ign(gl_FragCoord.xy + fract(uTime * 7.0) * 37.0), tot = 0.0;
    for (int i = 0; i < 9; i++) { vec2 q = uv - way * ((float(i) + j) / 9.0 - 0.5); float k = textureLod(tDepth, q, 0.0).r < ${HANDS} ? 0.0 : 1.0; col += scene(q) * k; tot += k; }
    col = tot > 0.0 ? col / tot : scene(uv);
  } else col = scene(uv);
  // colours part a little towards the corners, but only where the picture is sharp: a fringe that does not move with the blur looks like a ghost
  if (crisp > 0.5 && r2 > 0.02) { vec2 ca = c * r2 * 0.0032; col.r = mix(col.r, scene(uv - ca).r, 0.6); col.b = mix(col.b, scene(uv + ca).b, 0.6); }
  col += textureLod(tVol, uv, 0.0).rgb;
  if (lens.z > 0.0) col = mix(col, textureLod(tBloom, uv, 0.0).rgb * 1.1, saturate(lens.z) * 0.82) * (1.0 + lens.z * 0.30 * (0.35 - lens.y)); // a drop on the lens is never in focus: it holds a soft picture of everything behind it
  vec3 glow = textureLod(tBloom, uv, 0.0).rgb; col = mix(col, glow, uGrade.w);
  col += max(glow - 0.35, vec3(0.0)) * vec3(1.0, 0.24, 0.07) * 0.045; // halation: bright light goes through the film and comes back red
  if (uCine.z > 0.0) col += textureLod(tLine, uv, 0.0).rgb * vec3(0.62, 0.78, 1.0) * uCine.z;
  if (uFx.y > 0.001) col = mix(col, col * vec3(0.25, 0.62, 0.72) + vec3(0.004, 0.022, 0.030), uFx.y);
  col *= uGrade.x * uTint * exp2(texelFetch(tLook, ivec2(0), 0).g);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = max(mix(vec3(l), col, uGrade.y), vec3(0.0));
  // like film: bright colours drift towards white instead of clipping in one channel
  float mx = max(col.r, max(col.g, col.b)); col = mix(col, vec3(mx), smoothstep(1.2, 9.0, mx) * 0.55);
  col = film(col * 0.92);
  col = mix(col, col * col * (3.0 - 2.0 * col), uGrade.z);
  // cool, slightly lifted shadows against warm highlights
  float tone = dot(col, vec3(0.333)); col *= mix(vec3(0.90, 0.99, 1.10), vec3(1.03, 1.0, 0.95), smoothstep(0.02, 0.55, tone));
  col = col * 0.988 + vec3(0.0030, 0.0050, 0.0075);
  col *= 1.0 - uFx.z * smoothstep(0.12, 0.62, r2);
  col = pow(saturate(col), vec3(1.0 / 2.2));
  float g = ign(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5; col += g * (uFx.w + 1.0 / 255.0) * (1.2 - min(l, 1.0)); // l is the light before the film: without a limit the grain would turn round in bright lamps
  col = mix(col, uFade.rgb, uFade.a);
  if (uCine.w > 0.0) { float bar = max(0.0, 0.5 - 0.5 * asp.x / 2.39) * uCine.w; col *= smoothstep(bar - uTexel.y, bar + uTexel.y, 0.5 - abs(vUv.y - 0.5)); } // 2.39 : 1
  fragColor = vec4(col, 1.0);
}`,
      {
        tScene: U(null),
        tBloom: U(null),
        tVol: U(null),
        tAO: U(null),
        tDepth: this.tDepth,
        tDisc: U(null),
        tLine: U(null),
        tLook: U(null),
        uReproj: U(new THREE.Matrix4()),
        uCine: U(new THREE.Vector4()),
        uTexel: this.uTexel,
        uTint: U(new THREE.Vector3(1, 1, 1)),
        uGrade: U(new THREE.Vector4(1, 1, 0.1, 0.1)),
        uFx: U(new THREE.Vector4(0, 0, 0.42, 0.012)),
        uFade: U(new THREE.Vector4(0, 0, 0, 0)),
        uTime: G.uTime,
        uAO: U(1),
        uLens: U(0),
      },
    );
    this.cinema = new Cinema(mat, rt, shared);
    this.vp = new THREE.Matrix4();
    this.vpWas = null;
    this.camWas = new THREE.Vector3();
    this.white = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
    this.white.needsUpdate = true;
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.black.needsUpdate = true;
  }

  resize(w, h, q) {
    this.dispose();
    this.q = q;
    this.size = [w, h];
    this.uTexel.value.set(1 / w, 1 / h);
    this.aoA = rt(w / 2, h / 2);
    this.aoB = rt(w / 2, h / 2);
    this.volA = rt(w / 4, h / 4);
    this.volB = rt(w / 4, h / 4);
    this.mips = [];
    for (let i = 0, a = w / 2, b = h / 2; i < 6 && Math.min(a, b) > 6; i++, a /= 2, b /= 2) this.mips.push([rt(a, b), rt(a, b)]);
    this.cinema.resize(w, h, q);
    this.vpWas = null;
  }
  dispose() {
    for (const t of [this.aoA, this.aoB, this.volA, this.volB, ...(this.mips || []).flat()]) t?.dispose();
  }

  render(src, cam, w, fx, out = null) {
    const r = this.r,
      q = this.q;
    this.tDepth.value = src.depthTexture;
    this.uInvP.value.copy(cam.projectionMatrixInverse);
    this.uInvVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    const f = this.final.uniforms;
    if (q.ao) {
      this.ao.uniforms.uProjY.value = cam.projectionMatrix.elements[5];
      this.ao.render(r, this.aoA);
      this.aoBlur.uniforms.tA.value = this.aoA.texture;
      this.aoBlur.render(r, this.aoB);
      f.tAO.value = this.aoB.texture;
    } else f.tAO.value = this.white;
    if (q.volume) {
      this.vol.render(r, this.volA);
      const b = this.blur.uniforms,
        [W, H] = [this.volA.width, this.volA.height];
      b.tA.value = this.volA.texture;
      b.uDir.value.set(1 / W, 0);
      this.blur.render(r, this.volB);
      b.tA.value = this.volB.texture;
      b.uDir.value.set(0, 1 / H);
      this.blur.render(r, this.volA);
      f.tVol.value = this.volA.texture;
    } else f.tVol.value = this.black;
    let prev = src.texture,
      pw = src.width,
      ph = src.height;
    this.mips.forEach(([a], i) => {
      const u = this.down.uniforms;
      u.tA.value = prev;
      u.uTexel.value.set(1 / pw, 1 / ph);
      u.uFirst.value = i === 0 ? 1 : 0;
      this.down.render(r, a);
      prev = a.texture;
      pw = a.width;
      ph = a.height;
    });
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const u = this.up.uniforms,
        last = i === this.mips.length - 2 ? this.mips[i + 1][0] : this.mips[i + 1][1];
      u.tA.value = last.texture;
      u.tB.value = this.mips[i][0].texture;
      u.uTexel.value.set(1 / last.width, 1 / last.height);
      this.up.render(r, this.mips[i][1]);
    }
    this._camera(src, cam, fx, f);
    f.tScene.value = src.texture;
    f.tBloom.value = this.mips[0][1].texture;
    f.uTint.value.set(...w.tint);
    f.uGrade.value.set(w.expo * (fx.exposure ?? 3.55 - 2.15 * G.uSkyP.value.z), w.sat * 1.04, 0.12 * w.con, 0.07 + 0.035 * Math.min(1, w.rain));
    f.uFx.value.set(fx.rush ?? 0, fx.under ?? 0, 0.42, 0.012);
    f.uFade.value.set(...(fx.fade ?? [0, 0, 0, 0]));
    f.uAO.value = 0.9;
    f.uLens.value = fx.lens ?? 0;
    this.final.render(r, out);
  }
  /** Lens and shutter. fx.cine: { dt, shutter: 0..1, focus: 0..1, aperture, lines: 0..1, bars: 0..1 } or nothing for a plain picture. */
  _camera(src, cam, fx, f) {
    const o = fx.cine ?? {},
      dt = o.dt || 0,
      c = this.cinema;
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (!this.vpWas || cam.position.distanceTo(this.camWas) > 4 + 60 * dt) {
      this.vpWas = this.vp.clone();
      c.cut();
    } // a cut, not a movement
    f.uReproj.value.multiplyMatrices(this.vpWas, this.vp.clone().invert());
    this.vpWas.copy(this.vp);
    this.camWas.copy(cam.position);
    c.render(this.r, src, this.mips.at(-1)[0].texture, this.mips[Math.min(2, this.mips.length - 1)][0], src.width / src.height, {
      dt,
      focus: o.focus ?? 0,
      aperture: o.aperture,
      lines: o.lines ?? 0,
    });
    f.tLook.value = c.lookA.texture;
    f.tDisc.value = c.on ? c.disc.texture : this.black;
    f.tLine.value = c.lines ? c.lineA.texture : this.black;
    // open for a sixtieth of a second, whatever the frame rate: the blur belongs to the movement, not to the computer
    f.uCine.value.set(dt > 0 ? (o.shutter ?? 0) * Math.min(2.5, 1 / 60 / dt) : 0, c.on ? 1 : 0, c.lines ? 0.55 * o.lines : 0, o.bars ?? 0);
  }
}
