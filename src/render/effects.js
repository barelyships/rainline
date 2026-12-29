// Everything that glows, drifts or splashes: the tether, the lanterns and their beams, steam, spray, notes, and the light they throw around.
//
// Two groups go into the frame. `world` holds solid things, drawn with the city and again in the puddles. `air` holds light and water in the
// air, blended over the finished scene. Every effect is one instanced draw call that moves in its vertex shader; JS writes a few numbers when
// something happens, into buffers that are allocated once.
import * as THREE from 'three';
import { G, U, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_LAMPS } from './common.js';
import { facadeUniform } from './facades.js';
import { Contacts } from '../world/collision.js';
import { MAT, F } from '../world/kit.js';
import { rng } from '../core/rng.js';
import { clamp, damp, lerp, lin, smoothstep, TAU } from '../core/m.js';
import { objectMaterial } from './object-material.js';
import { Mould, Swift } from './swift.js';
import { Finale } from './finale.js';
import { Guide } from '../game/guide.js';

const uNow = U(0); // this module's own clock, so that births and shaders always agree
const uCamVel = U(new THREE.Vector3()); // streaks are blurred by how things move past the eye, not by how they move
const HOT = [1.0, 0.66, 0.32],
  GOLD = [1.0, 0.44, 0.13],
  EMBER = [1.0, 0.24, 0.05]; // a filament at about 2700, 2100 and 1700 K, linear

// ---- shared shader code ---------------------------------------------------------------------------------------------------

const VERT = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow; in vec3 position;
${GLSL_WORLD}${GLSL_LAMPS}
const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);
vec4 project(vec3 w) { return projectionMatrix * viewMatrix * vec4(w, 1.0); }
/** Width of one pixel at distance d. Nothing is drawn thinner than that; it gets fainter instead, or it would flicker. */
float pixel(float d) { return d * 2.0 / (projectionMatrix[1][1] * uRes.y); }
/** How much of the light leaving p gets through haze and rain. */
float clearTo(vec3 p) { vec3 v = p - uCam; float d = length(v); return exp(-fogDepth(uCam, v / d, d)); }
/** Light in the middle of a wisp of mist. */
/** Light in steam: it is thick and bounces about inside, but next to a lamp it must not look like fire. */
vec3 soften(vec3 c) { return c / (1.0 + 2.2 * max(c.r, max(c.g, c.b))); }
vec3 mistLight(vec3 p) { vec4 b = bakedLight(p); return ambient(vec3(0.0, 1.0, 0.0)) * mix(0.35, 1.0, b.a) + b.rgb + lampsAir(p, power(p)) * 0.7 + waveLight(p) * 0.6 + uSunCol * 0.4; }
/** Light a drop of water sends to the eye. It is a small lens: it shows what is behind it, and blazes in front of a lamp. */
vec3 dropLight(vec3 p, vec3 vd) {
  vec3 to = textureLod(uVolD, volUV(p), 0.0).rgb * 2.0 - 1.0; float through = pow(saturate(dot(vd, to / max(length(to), 1e-3))), 4.0);
  return textureLod(uEnv, vd, 3.0).rgb * 0.7 + textureLod(uEnv, normalize(vec3(vd.x, abs(vd.y) + 0.5, vd.z)), 5.0).rgb * 0.4
    + (bakedLight(p).rgb + lampsAir(p, power(p))) * (0.35 + 2.2 * through) + waveLight(p) * 0.6 + uSunCol * (0.25 + 4.0 * pow(saturate(dot(vd, uSunDir)), 8.0));
}
`;
const FRAG = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform float uNow; out vec4 fragColor;
`;

/** Colours are premultiplied: alpha 0 adds light, alpha 1 covers what is behind, and one draw call can hold both. */
function airMesh(geometry, vert, frag, uniforms = {}, order = 75, o = {}) {
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G, uNow, ...uniforms },
    vertexShader: VERT + vert,
    fragmentShader: FRAG + frag,
    defines: { LAMPS: 0 },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    side: THREE.DoubleSide,
    ...o,
  });
  const x = new THREE.Mesh(geometry, m);
  x.frustumCulled = false;
  x.matrixAutoUpdate = false;
  x.renderOrder = order;
  return x;
}

/** n copies of a quad with `floats` numbers each, named by `layout`: {attribute: size}. */
function quads(n, layout, usage = THREE.DynamicDrawUsage) {
  const g = new THREE.InstancedBufferGeometry(),
    stride = Object.values(layout).reduce((a, b) => a + b, 0),
    data = new THREE.InstancedInterleavedBuffer(new Float32Array(n * stride), stride);
  data.setUsage(usage);
  let at = 0;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, size] of Object.entries(layout)) {
    g.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, at));
    at += size;
  }
  g.instanceCount = n;
  g.userData.data = data;
  return g;
}

// ---- motes: drops, embers, mist and rings on the water ----------------------------------------------------------------------

const DROP = 0,
  SPARK = 1,
  MIST = 2,
  RING = 3;

/** A ring buffer of small things. Each is written once, when it is born; the vertex shader solves its flight from then on. */
class Motes {
  constructor(max = 1400) {
    this.max = max;
    this.at = 0;
    this.from = max;
    this.to = 0;
    this.busy = 0;
    const g = quads(max, { aP: 4, aV: 4, aK: 4, aC: 4 });
    this.buf = g.userData.data;
    this.f = this.buf.array;
    for (let i = 0; i < max; i++) this.f[i * 16 + 3] = -1e6;
    this.mesh = airMesh(
      g,
      /* glsl */ `
in vec4 aP; in vec4 aV; in vec4 aK; in vec4 aC; // place, birth | velocity, life | size, drag, gravity, look + seed | colour, opacity
uniform vec3 uCamVel; out vec2 vP; out vec3 vW; flat out vec4 vC; flat out vec4 vK;
void main() {
  float t = uNow - aP.w, life = aV.w, f = t / life; if (t < 0.0 || f > 1.0) { gl_Position = GONE; return; }
  int look = int(aK.w); float seed = fract(aK.w), k = max(aK.y, 0.01), e = exp(-k * t);
  // linear drag has a closed solution: everything ends up falling at g/k in the wind
  vec3 v0 = aV.y < -90.0 ? vec3(0.0) : aV.xyz, end = vec3(uWind.x, 0.0, uWind.y) * (look == 2 ? 0.8 : 0.25) * min(k, 1.0) - vec3(0.0, aK.z / k, 0.0), p = aP.xyz + end * t + (v0 - end) * (1.0 - e) / k, v = end + (v0 - end) * e;
  if (look == 3) { p = aP.xyz; v = vec3(0.0); }
  vec3 toC = uCam - p; float d = length(toC), px = pixel(d); vec3 vd = -toC / d, w; vec4 c;
  if (look == 0) {
    if (topHeight(p.xz) > p.y + 0.02 && aV.y > -90.0) { gl_Position = GONE; return; }
    vec3 rel = v - uCamVel; float s = aK.x, wide = max(s, px * 0.6); vec3 dir = normalize(rel + vec3(1e-4)), side = normalize(cross(dir, toC));
    w = p + dir * position.y * (wide + length(rel) * 0.0085) + side * position.x * wide;
    c = vec4((min(dropLight(p, vd), vec3(1.6)) * 1.5 + 0.02) * aC.rgb, aC.a * min(1.0, s * 2.0 / wide) * smoothstep(1.0, 0.8, f));
  } else if (look == 1) {
    float flick = 0.72 + 0.28 * sin(uNow * (21.0 + 31.0 * seed) + seed * 60.0), cool = (1.0 - f) * (1.0 - f), s = aK.x * (0.45 + 0.55 * cool) * 3.0, wide = max(s, px * 1.5);
    vec3 rel = v - uCamVel * 0.7, dir = normalize(rel + vec3(1e-4)), side = normalize(cross(dir, toC)); float lng = wide + length(rel) * 0.006;
    w = p + dir * position.y * lng + side * position.x * wide;
    c = vec4(mix(vec3(1.0, 0.16, 0.02), aC.rgb, saturate(cool * 1.6)) * aC.a * flick * cool * min(1.0, s * s / (wide * wide) * 2.0), 0.0);
  } else if (look == 2) {
    float r = aK.x * (0.6 + 2.2 * sqrt(f)), a = seed * 6.28 + t * (seed - 0.5); vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); w = p + (right * q.x + up * q.y) * r;
    c = vec4(mistLight(p) * aC.rgb, aC.a * smoothstep(0.0, 0.12, f) * (1.0 - f) * smoothstep(0.3, 1.4, d));
  } else {
    float r = aK.x * (0.15 + 0.85 * sqrt(f)); w = p + vec3(position.x, 0.0, position.y) * r;
    c = vec4(1.0, 1.0, 1.0, aC.a * (1.0 - f) * smoothstep(0.0, 0.1, f));
  }
  c *= vec4(vec3(1.0), 1.0) * vec4(vec3(clearTo(p)), clearTo(p)); if (look != 1) c.rgb *= c.a; // premultiplied
  vC = c; vP = position.xy; vW = w; vK = vec4(float(look), seed, f, 0.0); gl_Position = max(c.a, max(c.r, c.g)) > 0.002 ? project(w) : GONE;
}`,
      /* glsl */ `
in vec2 vP; in vec3 vW; flat in vec4 vC; flat in vec4 vK;
void main() {
  float r2 = dot(vP, vP); if (r2 > 1.0) discard; float a;
  if (vK.x > 2.5) { // rings on a puddle: a small swell that bends the mirror image, nothing more
    float r = sqrt(r2), x = (r - 0.80) * 16.0, swell = cos(x * 1.7) * exp(-x * x * 0.22); vec2 dir = vP / max(r, 1e-3); vec3 V = normalize(vW - uCam), N = normalize(vec3(dir.x * swell * 0.30, 1.0, dir.y * swell * 0.30)), R = reflect(V, N);
    vec4 q = uReflM * vec4(vW + R * uReflK.w, 1.0); vec2 uv = clamp(q.xy / max(q.w, 1e-4) * 0.5 + 0.5, 0.01, 0.99); float F = 0.03 + 0.97 * pow(1.0 - saturate(dot(N, -V)), 5.0);
    a = vC.a * smoothstep(1.0, 0.94, r) * saturate(abs(swell) * 1.6); fragColor = sane(vec4(textureLod(uRefl, uv, 0.7).rgb * F * 1.25 * a, a * 0.85)); return;
  }
  if (vK.x < 0.5) { float b = vP.x - 0.25; a = (1.0 - vP.y * vP.y) * (0.45 * (1.0 - vP.x * vP.x) + 0.75 * exp(-b * b * 22.0)); }  // a drop in motion: a dim body, a bright line
  else if (vK.x < 1.5) a = exp(-r2 * 18.0) + 0.035 * (1.0 - r2) * (1.0 - r2);                 // an ember and its glow
  else { float n = texture(uNoise, vP * 0.16 + vK.y * 7.0 + vK.z * 0.05).g; a = saturate((1.0 - r2) * 1.5 - (1.0 - n) * (0.7 + 0.9 * vK.z)); } // torn mist
  fragColor = sane(vC * a);
}`,
      { uCamVel },
      78,
    );
  }
  /** look, delay before it appears, life, place, velocity, size, drag, gravity, colour, opacity (or brightness for sparks). */
  add(look, now, life, x, y, z, vx, vy, vz, size, drag, gravity, r, g, b, a, seed) {
    const i = this.at,
      f = this.f,
      o = i * 16;
    f[o] = x;
    f[o + 1] = y;
    f[o + 2] = z;
    f[o + 3] = now;
    f[o + 4] = vx;
    f[o + 5] = vy;
    f[o + 6] = vz;
    f[o + 7] = life;
    f[o + 8] = size;
    f[o + 9] = drag;
    f[o + 10] = gravity;
    f[o + 11] = look + seed * 0.999;
    f[o + 12] = r;
    f[o + 13] = g;
    f[o + 14] = b;
    f[o + 15] = a;
    this.from = Math.min(this.from, i);
    this.to = Math.max(this.to, i + 1);
    this.at = (i + 1) % this.max;
    this.busy = Math.max(this.busy, now + life);
  }
  flush(now) {
    this.mesh.visible = now < this.busy;
    if (this.to <= this.from) return;
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(this.from * 16, (this.to - this.from) * 16);
    this.buf.needsUpdate = true;
    this.from = this.max;
    this.to = 0;
  }
}

// ---- glows: a few soft lights, written every frame --------------------------------------------------------------------------

const SOFT = 0,
  HOOP = 1,
  FAR = 2; // light in wet air | a thin ring | a light that must be findable from the other end of the city

class Glows {
  constructor(max = 64) {
    this.max = max;
    this.n = 0;
    const g = quads(max, { aP: 4, aC: 4 });
    this.buf = g.userData.data;
    this.f = this.buf.array;
    this.mesh = airMesh(
      g,
      /* glsl */ `
in vec4 aP; in vec4 aC; out vec2 vP; flat out vec4 vC; flat out float vW;
void main() {
  vec4 v = viewMatrix * vec4(aP.xyz, 1.0); float d = length(v.xyz), px = pixel(d), r = max(aP.w, px * (aC.w > 1.5 ? 7.0 : 2.5)), thin = aC.w > 1.5 ? 1.0 : (aP.w * aP.w) / (r * r);
  float near = clamp(1.0 - aP.w * 0.9 / d, 0.25, 1.0); v.xyz *= near; r *= near; // towards the eye, so that the wall or roof behind it does not cut it in half
  v.xy += position.xy * r; vP = position.xy; vC = vec4(aC.rgb * thin * mix(clearTo(aP.xyz), 1.0, aC.w > 1.5 ? 0.35 : 0.0) * smoothstep(0.25, 0.9, d), aC.w); vW = max(0.02, px / r * 0.8);
  gl_Position = projectionMatrix * v;
}`,
      /* glsl */ `
in vec2 vP; flat in vec4 vC; flat in float vW;
void main() {
  float r = length(vP), a; if (r > 1.0) discard;
  if (vC.w > 0.5 && vC.w < 1.5) { float q = (r - 0.8) / vW; a = exp(-q * q) + 0.10 * exp(-abs(r - 0.8) * 9.0) * smoothstep(1.0, 0.85, r); }
  else a = (exp(-r * r * 7.0) * 0.10 + 0.012 / (r * r * 8.0 + 0.04)) * smoothstep(1.0, 0.4, r);
  fragColor = vec4(vC.rgb * a, 0.0);
}`,
      {},
      76,
    );
  }
  add(x, y, z, radius, r, g, b, k = 1, kind = SOFT) {
    if (this.n === this.max || k <= 0.001) return;
    const o = this.n++ * 8,
      f = this.f;
    f[o] = x;
    f[o + 1] = y;
    f[o + 2] = z;
    f[o + 3] = radius;
    f[o + 4] = r * k;
    f[o + 5] = g * k;
    f[o + 6] = b * k;
    f[o + 7] = kind;
  }
  flush() {
    this.mesh.visible = this.n > 0;
    this.mesh.geometry.instanceCount = this.n;
    if (this.n) {
      this.buf.clearUpdateRanges();
      this.buf.addUpdateRange(0, this.n * 8);
      this.buf.needsUpdate = true;
    }
    this.n = 0;
  }
}

// ---- spill: moving lights falling on the city -------------------------------------------------------------------------------

const GAIN = 6; // the same unit as kit.light(): 1 = a good wall lamp

/** A 24-sided prism that the vertex shader squares off when it stands for a box. The city's cylinders have the same 24 sides. */
function prism() {
  const p = [],
    idx = [],
    n = 24;
  for (const y of [-1, 1]) for (let i = 0; i < n; i++) p.push(Math.cos((i / n) * TAU), y, Math.sin((i / n) * TAU));
  p.push(0, -1, 0, 0, 1, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(i, i + n, j, j, i + n, j + n, 2 * n, i, j, 2 * n + 1, j + n, i + n);
  }
  return [p, idx];
}

/** What each collider looks like: the visible instance it was made with, or the thin skin lying on a roof. null = nothing to see. */
function skins(kit) {
  const same = new Map(kit.inst.map((i) => [i.p, i])),
    lids = new Map(),
    place = (p) => p[0] + ',' + p[2]; // kit.js hands the very same position array to both
  for (const i of kit.inst) if (i.s === 'box' && i.k[1] < 0.06 && i.k[0] * i.k[2] > 9) lids.set(place(i.p), i);
  const painted = (i) => (i && (i.s === 'box' || i.s === 'cyl') && (i.m < 33 || i.m === MAT.runner || i.m === MAT.cloth) ? i : null);
  return kit.colliders.map((c) => {
    const i = same.get(c.p);
    if (i) return painted(i);
    const lid = lids.get(place(c.p));
    return lid && Math.abs(lid.p[1] - c.p[1]) < 0.3 ? painted(lid) : null;
  });
}

/**
 * Lamps are baked into the city, so a light that moves cannot join them. Instead the few walls and roofs it reaches are drawn once more, in
 * place, showing nothing but what this light adds: the same bricks, the same relief, dark window panes.
 */
class Spill {
  constructor(kit, world, lights = 16, max = 160) {
    Object.assign(this, { world, max, n: 0, touch: new Contacts(24), skin: skins(kit) });
    const four = () => U(Array.from({ length: lights }, () => new THREE.Vector4()));
    this.uL = four();
    this.uC = four();
    this.uD = four();
    const [p, idx] = prism(),
      g = quads(max, { aP: 4, aQ: 4, aK: 4, aM: 4 });
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(idx);
    this.buf = g.userData.data;
    this.f = this.buf.array;
    this.mesh = airMesh(
      g,
      /* glsl */ `
in vec4 aP; in vec4 aQ; in vec4 aK; in vec4 aM; // centre, seed | turn | half size, light + 32 if round | tint, material
out vec3 vW; out vec3 vL; flat out float vSeed; flat out vec4 vQ; flat out vec4 vK; flat out vec4 vM;
void main() {
  vec3 l = position; if (aK.w < 31.5) l.xz /= max(abs(l.x), abs(l.z)); l *= aK.xyz;
  vL = l; vW = aP.xyz + l + 2.0 * cross(aQ.xyz, cross(aQ.xyz, l) + aQ.w * l); vSeed = aP.w; vQ = aQ; vK = aK; vM = aM; gl_Position = project(vW);
}`,
      /* glsl */ `${GLSL_WORLD}
in vec3 vW; in vec3 vL; flat in float vSeed; flat in vec4 vQ; flat in vec4 vK; flat in vec4 vM;
uniform vec4 uL[${lights}], uC[${lights}], uD[${lights}], uFac[64]; // place, reach | colour | direction, spread (0 = shines all around) | window layouts
float inside(vec2 p, vec2 lo, vec2 hi, vec2 w) { vec2 a = smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p)); return a.x * a.y; }
void main() {
  // which face, and where on it: the rules of the city shader, so that the texture lands on the same bricks
  vec3 No = normalize(cross(dFdx(vL), dFdy(vL))), an = abs(No), T, B = vec3(0.0, 1.0, 0.0); vec2 uv, size; bool round_ = vK.w > 31.5;
  if (an.y > 0.6) { uv = vL.xz; size = vK.xz * 2.0; T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 0.0, 1.0); }
  else if (round_) { uv = vec2(atan(vL.z, vL.x) * vK.x, vL.y); size = vec2(vK.x * 2.0 * PI, vK.y * 2.0); T = normalize(vec3(-vL.z, 0.0, vL.x)); No = normalize(vec3(vL.x, 0.0, vL.z)); }
  else if (an.x > an.z) { uv = vec2(-vL.z * sign(No.x), vL.y); size = vK.zy * 2.0; T = vec3(0.0, 0.0, -sign(No.x)); }
  else { uv = vec2(vL.x * sign(No.z), vL.y); size = vK.xy * 2.0; T = vec3(sign(No.z), 0.0, 0.0); }
  vec2 dx = dFdx(uv), dy = dFdy(uv); if (round_) { if (abs(dx.x) > vK.x) dx.x = 0.0; if (abs(dy.x) > vK.x) dy.x = 0.0; }

  int i = int(vK.w) & 31, code = int(vM.w), layer = code & 31, style = (code >> 6) - 1; vec3 to = uL[i].xyz - vW, L; float f;
  if (uD[i].w > 0.0) { // a beam: soft-edged, and as wide as it has become by now
    float z = dot(-to, uD[i].xyz), R = 0.6 + z * uD[i].w; if (z < 1.0) discard; float q = length(to + uD[i].xyz * z) / R; if (q > 1.7) discard;
    L = -uD[i].xyz; f = exp(-2.2 * q * q) * smoothstep(uL[i].w, uL[i].w * 0.5, z);
  } else { float d = length(to), q = d / uL[i].w; if (q > 1.0) discard; L = to / d; q *= q; f = (1.0 - q * q) * (1.0 - q * q) / (d * d + 0.12); }

  float k = 1.0 / uTile[layer]; vec2 t = uv * k, gx = dx * k, gy = dy * k; vec3 U = T, V = B;
  if ((code & 32) > 0) { t = vec2(t.y, -t.x); gx = vec2(gx.y, -gx.x); gy = vec2(gy.y, -gy.x); U = B; V = -T; }
  float seed = style >= 0 ? floor(vSeed * 64.0) / 64.0 : vSeed; t += floor(vec2(fract(seed * 17.3), fract(seed * 5.7)) * 8.0) / 8.0;
  vec4 a = textureGrad(uMatAlb, vec3(t, float(layer)), gx, gy), m = textureGrad(uMatSrf, vec3(t, float(layer)), gx, gy);
  vec3 alb = pow(a.rgb, vec3(2.2)) * vM.rgb; float metal = uProps[layer].x, rough = a.a * mix(1.0, No.y > 0.7 ? 0.35 : 0.6, uWet); vec2 n = m.rg * 2.0 - 1.0; alb *= mix(1.0, 0.55, uWet * uProps[layer].y);
  if (style >= 0 && an.y < 0.6) { // panes stay dark and send back a hard glint
    vec4 A = uFac[style * 4], R = uFac[style * 4 + 1]; vec2 bay = vec2(size.x / max(1.0, floor(size.x / A.x + 0.5)), A.y), q = vec2(uv.x + size.x * 0.5, size.y * 0.5 - uv.y - 1.25) / bay, c = floor(q), fw = (abs(dx) + abs(dy)) / bay;
    float open = inside(q - c, R.xy, R.zw, fw * 0.6) * step(0.0, q.y) * step(A.w, hash12(c + (floor(vSeed * 4096.0) / 4096.0 + dot(floor(No + 0.5), vec3(0.13, 0.0, 0.37))) * 71.0 + 9.1));
    alb *= 1.0 - 0.93 * open; n *= 1.0 - open; rough = mix(rough, 0.12, open);
  }
  vec3 N = normalize(No + U * n.x + V * n.y); N += 2.0 * cross(vQ.xyz, cross(vQ.xyz, N) + vQ.w * N);
  vec3 toC = uCam - vW; float d = length(toC), nl = saturate(dot(N, L)), e = clamp(2.0 / pow(rough, 4.0), 4.0, 240.0); if (nl * f < 0.0004) discard;
  vec3 spec = mix(vec3(0.04), alb, metal) * pow(saturate(dot(N, normalize(toC / d + L))), e) * (e + 8.0) * 0.04;
  fragColor = vec4(sane(uC[i].rgb * f * nl * (alb * (1.0 - metal * 0.85) + spec) * mix(1.0, m.a, 0.8) * exp(-fogDepth(uCam, -toC / d, d))), 0.0);
}`,
      { uL: this.uL, uC: this.uC, uD: this.uD, uFac: U(facadeUniform()) },
      55,
      { side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 },
    );
  }
  /** Light i shines all around from (x, y, z), reaches r metres and is k good wall lamps bright. */
  point(i, x, y, z, r, [cr, cg, cb], k = 1) {
    if (k < 0.004) return;
    k *= GAIN;
    this.uL.value[i].set(x, y, z, r);
    this.uC.value[i].set(cr * k, cg * k, cb * k, 0);
    this.uD.value[i].set(0, 0, 0, 0);
    this.world.capsule(x, y - 1.6, z, 1.6, 3.2, this.touch);
    for (let j = 0; j < this.touch.n; j++) this.on(this.touch.id[j], i);
  }
  /** Light i is a beam along (dx, dy, dz) that widens by `spread` metres per metre. The caller says what it falls on. */
  beam(i, x, y, z, dx, dy, dz, spread, reach, [cr, cg, cb], k = 1) {
    k *= GAIN;
    this.uL.value[i].set(x, y, z, reach);
    this.uC.value[i].set(cr * k, cg * k, cb * k, 0);
    this.uD.value[i].set(dx, dy, dz, spread);
  }
  /** Light i falls on collider number id. */
  on(id, light) {
    const s = this.skin[id];
    if (!s || this.n === this.max) return;
    const o = this.n++ * 16,
      f = this.f,
      wall = s.m === MAT.facade,
      layer = wall ? s.e : s.m === MAT.runner ? MAT.paint : s.m === MAT.cloth ? MAT.canvas : s.m;
    f[o] = s.p[0];
    f[o + 1] = s.p[1];
    f[o + 2] = s.p[2];
    f[o + 3] = s.sd;
    f[o + 4] = s.q[0];
    f[o + 5] = s.q[1];
    f[o + 6] = s.q[2];
    f[o + 7] = s.q[3];
    f[o + 8] = s.k[0] / 2;
    f[o + 9] = s.k[1] / 2;
    f[o + 10] = s.k[2] / 2;
    f[o + 11] = light + (s.s === 'cyl' ? 32 : 0);
    f[o + 12] = s.c[0] ** 2.2;
    f[o + 13] = s.c[1] ** 2.2;
    f[o + 14] = s.c[2] ** 2.2;
    f[o + 15] = layer + (!wall && s.a & 1 ? 32 : 0) + (wall ? (s.a + 1) * 64 : 0);
  }
  flush() {
    this.mesh.visible = this.n > 0;
    this.mesh.geometry.instanceCount = this.n;
    if (this.n) {
      this.buf.clearUpdateRanges();
      this.buf.addUpdateRange(0, this.n * 16);
      this.buf.needsUpdate = true;
    }
    this.n = 0;
  }
}

// ---- the tether --------------------------------------------------------------------------------------------------------------

const REACH_TIME = 0.09,
  FADE_TIME = 0.75,
  LINES = 2; // two lines, so that a quick second throw does not cut off the first one's ending

const ROPE = /* glsl */ `
uniform vec3 uA[${LINES}], uB[${LINES}]; uniform vec4 uAge[${LINES}]; // glove, anchor | seconds since it was thrown, bit, was let go (-1: not yet), 1 = hit something
/** The line at u, 0 in the glove and 1 at the anchor. */
vec3 rope(float u, int i) {
  vec3 A = uA[i], B = uB[i], d = B - A; float L = max(length(d), 0.01); vec3 t = d / L, s = normalize(cross(t, vec3(0.013, 1.0, 0.021))), n = cross(s, t), p = A + d * u;
  float m = u * L, pin = sin(u * PI), bit = uAge[i].y, off = uAge[i].z;
  if (off < 0.0) {
    p.y -= L * 0.010 * pin;
    float slack = exp(-max(bit, 0.0) * 34.0); p += (s * sin(m * 1.1 - uNow * 70.0) + n * cos(m * 0.8 - uNow * 55.0)) * 0.10 * pin * slack;          // it snakes while it flies
    if (bit >= 0.0) { float w = L - m - bit * 130.0; p += n * 0.20 * exp(-w * w * 0.30 - bit * 5.0) * cos(w * 1.7) * sqrt(pin); }                      // the bite sends a jolt back to the hand
    p += (s * sin(u * 9.425) * sin(uNow * 83.0) + n * sin(u * 6.283) * sin(uNow * 61.0)) * (0.004 + 0.045 * exp(-max(bit, 0.0) * 6.0));               // and then it hums
  } else { // let go: the free end runs after the anchor, sags, and winds up like a spring that has nothing left to hold
    float free = 1.0 - u, r = min(off * 1.9, 0.75) * free * sqrt(free), ph = m * 1.5 + off * 9.0;
    p = mix(p, B, free * (1.0 - exp(-off * 2.4)) * 0.55); p.y -= 5.5 * off * off * free + off * 0.9 * pin; p += (s * cos(ph) + n * sin(ph)) * r;
  }
  return p;
}
`;
const LINE_VERT = /* glsl */ `${ROPE}
out vec4 vS; flat out vec4 vT; flat out float vL;
void main() {
  int i = gl_InstanceID; float u = position.x, L = distance(uA[i], uB[i]);
  if (uAge[i].x < 0.0 || uAge[i].z > ${FADE_TIME}) { gl_Position = GONE; return; }
  u *= 1.0 - pow(1.0 - saturate(uAge[i].x / ${REACH_TIME}), 2.0);
  vec3 p = rope(u, i), t = rope(u + 0.002, i) - rope(u - 0.002, i), toC = cameraPosition - p; float d = length(toC), px = pixel(d), wide = max(WIDE, px * PIXELS);
  vS = vec4((1.0 - u) * L, position.y * wide, px, u); vT = uAge[i]; vL = L;
#ifdef MIRROR
  if (cameraPosition.y > uReflK.y) { gl_Position = GONE; return; } // the picture in the puddles only: the line itself is drawn with the air
#endif
  gl_Position = project(p + normalize(cross(t, toC)) * position.y * wide);
}`;
const LINE_FRAG = /* glsl */ `${GLSL_WORLD}
in vec4 vS; flat in vec4 vT; flat in float vL;
/** Letting go: it comes apart from the glove onwards. x: what is left here, y: the glowing edge. */
vec2 fray() { if (vT.z < 0.0) return vec2(1.0, 0.0); float n = texture(uNoise, vec2(vS.x * 0.21, 0.31)).g, k = vT.z / ${FADE_TIME} * 1.9 - vS.w * 0.55 - n * 0.55; return vec2(smoothstep(0.30, 0.0, k), exp(-k * k * 40.0)); }
void main() {
  float s = vS.x, x = vS.y, px = vS.z, slim = mix(0.55, 1.0, saturate(vL / 20.0)); vec2 left = fray(); if (left.x + left.y < 0.01) discard;
#ifdef MIRROR
  if (abs(x) > max(0.012, px * 0.9)) discard; fragColor = vec4(vec3(1.0, 0.52, 0.19) * 9.0 * slim * left.x * min(1.0, 0.014 / px), 1.0);
#else
  // one hot thread carries the light. Its heat wanders, like a filament's; two finer threads wind loosely around it and come and go
  float heat = texture(uNoise, vec2(s * 0.060 + uNow * 0.30, 0.17)).g * texture(uNoise, vec2(s * 0.017 - uNow * 0.09, 0.61)).r; heat = 0.12 + 7.0 * heat * heat;
  float w = max(0.0011, px * 0.52), lose = sqrt(0.0011 / w), sum = exp(-x * x / (w * w)) * heat;
  for (int k = 0; k < 2; k++) {
    float q = float(k), n = texture(uNoise, vec2(s * 0.045 + q * 0.37, 0.4 + q * 0.21)).g, a = s * (8.0 + 3.0 * q) + n * 9.0 + uNow * (1.4 - 2.9 * q), y = (x - (0.003 + 0.013 * n) * slim * sin(a)) / w;
    sum += exp(-y * y) * 0.55 * smoothstep(0.35, 0.70, texture(uNoise, vec2(s * 0.09 - uNow * 0.16, 0.1 + 0.7 * q)).r) * (0.65 + 0.35 * cos(a));
  }
  // embers strung along it, no two alike
  float cell = s / 0.27, id = floor(cell), h = hash12(vec2(id, 3.0)), h2 = hash12(vec2(id, 11.0)), y = (fract(cell) - 0.2 - 0.6 * h) * 0.27, r = max(0.0016 + 0.0028 * h2 * h2, px * 0.70), live = 0.5 + 0.5 * sin(uNow * (2.0 + 6.0 * h) + h * 90.0);
  float bead = exp(-(x * x + y * y) / (r * r)) * step(0.42, h2) * (0.25 + 0.75 * live) * sqrt((0.0016 + 0.0028 * h2 * h2) / r);
  // tension: light runs from the anchor to the hand
  float run = pow(0.5 + 0.5 * sin((s + uNow * 30.0) * 0.45), 14.0), flash = exp(-max(vT.y, 0.0) * 9.0) * step(0.0, vT.y), strength = slim * (1.0 + 0.9 * run + 3.0 * flash) * smoothstep(0.0, 0.03, vS.w * vL);
  float halo = exp(-abs(x) * 38.0) * 0.030 + exp(-abs(x) * 160.0) * 0.10; halo *= smoothstep(1.0, 0.5, abs(x) / max(WIDE, px * PIXELS)) * (0.5 + 0.5 * heat) * smoothstep(0.0, 0.45, vS.w * vL);
  vec3 c = (mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.64, 0.30), saturate(heat)) * sum * lose * 1.7 + vec3(1.0, 0.66, 0.33) * bead * 11.0 + vec3(1.0, 0.40, 0.11) * halo) * strength;
  c = c * left.x + vec3(1.0, 0.5, 0.16) * left.y * (sum * lose * 4.0 + halo * 2.0);
  fragColor = vec4(sane(c), 0.0);
#endif
}`;

class Tether {
  constructor(motes, glows, spill, player, hands, rand) {
    Object.assign(this, { motes, glows, spill, player, hands, rand });
    this.lines = Array.from({ length: LINES }, () => ({
      a: [0, 0, 0],
      b: [0, 0, 0],
      n: [0, 1, 0],
      thrown: -9,
      off: -9,
      held: false,
      hit: false,
      node: false,
      bitten: true,
    }));
    this.now = 0;
    this.cur = 0;
    const uniforms = {
      uA: U(Array.from({ length: LINES }, () => new THREE.Vector3())),
      uB: U(Array.from({ length: LINES }, () => new THREE.Vector3())),
      uAge: U(Array.from({ length: LINES }, () => new THREE.Vector4(-1, -1, -1, 0))),
    };
    this.u = uniforms;
    const N = 160,
      p = [],
      idx = [],
      g = new THREE.InstancedBufferGeometry(); // finer near the hand, where the line fills more of the picture
    for (let i = 0; i <= N; i++) {
      const u = (i / N) ** 1.35;
      p.push(u, -1, 0, u, 1, 0);
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(idx);
    g.instanceCount = LINES;
    this.mesh = airMesh(g, LINE_VERT, LINE_FRAG, uniforms, 75, { defines: { LAMPS: 0, WIDE: 0.09, PIXELS: '5.0' } });
    this.mirror = airMesh(g, LINE_VERT, LINE_FRAG, uniforms, 0, {
      defines: { LAMPS: 0, WIDE: 0.02, PIXELS: '1.0', MIRROR: 1 },
      transparent: false,
      depthWrite: true,
      blending: THREE.NoBlending,
    });
  }

  fire({ x, y, z, hit }) {
    const l = this.lines[(this.cur = (this.cur + 1) % LINES)];
    l.a[0] = this.hands.muzzle[0];
    l.a[1] = this.hands.muzzle[1];
    l.a[2] = this.hands.muzzle[2];
    l.b[0] = x;
    l.b[1] = y;
    l.b[2] = z;
    l.thrown = this.now;
    l.hit = hit;
    l.held = hit;
    l.off = hit ? -9 : this.now + REACH_TIME;
    l.node = false;
    l.bitten = !hit;
  }
  bite({ x, y, z, node }) {
    const l = this.lines[this.cur];
    l.b[0] = x;
    l.b[1] = y;
    l.b[2] = z;
    l.node = !!node;
  }

  /** Letting go: the line comes apart from the glove onwards, and the pieces fall. */
  drop() {
    const l = this.lines[this.cur];
    if (!l.held) return;
    l.held = false;
    l.off = this.now;
    const r = this.rand,
      { a, b } = l,
      n = Math.min(90, 26 + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 2.2);
    for (let i = 0; i < n; i++) {
      const u = r(),
        k = 0.45 * u + r() * 0.12;
      this.motes.add(
        SPARK,
        this.now + k * FADE_TIME,
        r.range(0.5, 1.15),
        lerp(a[0], b[0], u),
        lerp(a[1], b[1], u) - 2.2 * k * k * (1 - u),
        lerp(a[2], b[2], u),
        r.range(-0.7, 0.7),
        r.range(-0.6, 0.9),
        r.range(-0.7, 0.7),
        r.range(0.006, 0.012),
        0.9,
        5.2,
        ...HOT,
        r.range(1.5, 5),
        r(),
      );
    }
  }

  /** What happens where it bites: chips of light off a wall; a slow blossom around a ring that was made to be caught. */
  _impact(l) {
    const r = this.rand,
      m = this.motes,
      { a, b, n } = l,
      now = this.now;
    if (l.node) {
      for (let i = 0; i < 44; i++) {
        // embers circling the ring
        const t = r() * TAU,
          k = r.range(0.7, 1.9),
          ca = Math.cos(t),
          sa = Math.sin(t),
          [ux, uy, uz, wx, wy, wz] = this._frame(l),
          R = r.range(0.22, 0.42);
        m.add(
          SPARK,
          now + r() * 0.25,
          r.range(0.8, 1.7),
          b[0] + (ux * ca + wx * sa) * R,
          b[1] + (uy * ca + wy * sa) * R,
          b[2] + (uz * ca + wz * sa) * R,
          (wx * ca - ux * sa + ux * ca * 0.5) * k,
          (wy * ca - uy * sa + uy * ca * 0.5) * k + 0.25,
          (wz * ca - uz * sa + uz * ca * 0.5) * k,
          r.range(0.006, 0.011),
          1.7,
          -0.15,
          ...HOT,
          r.range(2, 6),
          r(),
        );
      }
      return;
    }
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1,
      dx = (b[0] - a[0]) / len,
      dy = (b[1] - a[1]) / len,
      dz = (b[2] - a[2]) / len,
      hit = this.player.world?.raycast(b[0] - dx * 0.5, b[1] - dy * 0.5, b[2] - dz * 0.5, dx, dy, dz, 1);
    if (hit) {
      n[0] = hit.nx;
      n[1] = hit.ny;
      n[2] = hit.nz;
    } else {
      n[0] = -dx;
      n[1] = -dy;
      n[2] = -dz;
    }
    const into = dx * n[0] + dy * n[1] + dz * n[2],
      ox = dx - 2 * into * n[0],
      oy = dy - 2 * into * n[1],
      oz = dz - 2 * into * n[2];
    for (let i = 0; i < 34; i++) {
      const k = r.range(0.6, 4.2) * (i < 10 ? 1.7 : 1),
        s = 1.5;
      m.add(
        SPARK,
        now + r() * 0.03,
        r.range(0.25, 1.0),
        b[0] + n[0] * 0.03,
        b[1] + n[1] * 0.03,
        b[2] + n[2] * 0.03,
        (ox * 0.5 + n[0] * 0.8 + r.range(-s, s) * 0.5) * k,
        (oy * 0.5 + n[1] * 0.8 + 0.4 + r.range(-s, s) * 0.5) * k,
        (oz * 0.5 + n[2] * 0.8 + r.range(-s, s) * 0.5) * k,
        r.range(0.005, 0.011),
        1.3,
        9,
        ...HOT,
        r.range(2, 8),
        r(),
      );
    }
    for (let i = 0; i < 7; i++)
      m.add(
        DROP,
        now + r() * 0.03,
        r.range(0.3, 0.6),
        b[0] + n[0] * 0.05,
        b[1] + n[1] * 0.05,
        b[2] + n[2] * 0.05,
        (n[0] + r.range(-1, 1)) * 1.6,
        r.range(0.4, 2.4),
        (n[2] + r.range(-1, 1)) * 1.6,
        r.range(0.003, 0.007),
        0.6,
        9.8,
        1,
        1,
        1,
        0.8,
        r(),
      );
  }
  /** Two directions across the line, for rings and spirals around the anchor. */
  _frame(l) {
    const x = l.b[0] - l.a[0],
      y = l.b[1] - l.a[1],
      z = l.b[2] - l.a[2],
      f = Math.hypot(x, z) || 1,
      L = Math.hypot(x, y, z) || 1,
      sx = -z / f,
      sz = x / f;
    return [sx, 0, sz, (-y / L) * sz, ((z * sx - x * sz) / L) * -1, (y / L) * sx];
  }

  update(dt, now) {
    this.now = now;
    const { glows, motes, rand: r, u } = this,
      mz = this.hands.muzzle;
    for (let i = 0; i < LINES; i++) {
      const l = this.lines[i],
        { a, b } = l,
        age = now - l.thrown,
        bit = age - REACH_TIME;
      if (l.held) {
        const t = this.player.tether;
        a[0] = mz[0];
        a[1] = mz[1];
        a[2] = mz[2];
        if (t.on) {
          b[0] = t.x;
          b[1] = t.y;
          b[2] = t.z;
        }
      } // trains and drones take their anchors with them
      u.uA.value[i].set(a[0], a[1], a[2]);
      u.uB.value[i].set(b[0], b[1], b[2]);
      u.uAge.value[i].set(age, l.hit ? bit : -1, l.held ? -1 : now - l.off, l.hit ? 1 : 0);
      if (age < REACH_TIME) {
        const k = 1 - (1 - age / REACH_TIME) ** 2;
        glows.add(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k), 0.75, ...HOT, 7);
      } // the spark in front
      if (l.hit && !l.bitten && bit >= 0) {
        l.bitten = true;
        this._impact(l);
      }
      const gone = l.held ? 0 : now - l.off,
        fade = l.held ? 1 : clamp(1 - gone / 0.45);
      if (age > 9 || (!l.held && gone > FADE_TIME)) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
        hum = 0.82 + 0.18 * Math.sin(now * 47) * Math.sin(now * 31.3),
        lit = l.hit && bit >= 0;
      if (l.held || gone < 0.25) glows.add(a[0], a[1], a[2], 0.1, ...GOLD, (0.35 + 2.2 * Math.exp(-age * 16)) * (l.held ? 1 : 1 - gone * 4));
      if (lit) {
        const flash = Math.exp(-bit * 8),
          n = l.n,
          x = b[0] + n[0] * 0.06,
          y = b[1] + n[1] * 0.06,
          z = b[2] + n[2] * 0.06;
        glows.add(x, y, z, 0.55 + 1.5 * flash, ...HOT, (2.2 * hum + 9 * flash) * fade);
        if (l.node)
          for (let k = 0; k < 3; k++) {
            const q = (bit * 1.15 - k * 0.24) % 1.15;
            if (bit > k * 0.24 && q >= 0)
              glows.add(b[0], b[1], b[2], 0.3 + 1.9 * (1 - (1 - q / 1.15) ** 2.4), ...HOT, 0.55 * (1 - q / 1.15) ** 2 * fade, HOOP);
          }
        this.spill.point(0, b[0] + n[0] * 0.45, b[1] + n[1] * 0.45, b[2] + n[2] * 0.45, 4.5 + 3 * flash, HOT, (0.22 * hum + 1.1 * flash) * fade);
      }
      if (l.held) {
        this.spill.point(1, a[0], a[1], a[2], 3.6, HOT, 0.14 * hum + 0.3 * Math.exp(-age * 10));
        for (this.shed = (this.shed ?? 0) + dt * (10 + len * 0.9); this.shed > 1; this.shed--) {
          const k = r();
          motes.add(
            SPARK,
            now,
            r.range(0.35, 0.95),
            lerp(a[0], b[0], k),
            lerp(a[1], b[1], k),
            lerp(a[2], b[2], k),
            r.range(-0.4, 0.4),
            r.range(-0.2, 0.5),
            r.range(-0.4, 0.4),
            r.range(0.004, 0.008),
            1.4,
            3.4,
            ...HOT,
            r.range(1.2, 4),
            r(),
          );
        }
      }
    }
  }
}

// ---- lanterns ----------------------------------------------------------------------------------------------------------------

/** Seconds after a lantern is touched: a spark, a breath, light floods the glass, and at FLASH it bursts out over the roofs (the director starts the wave then). */
const BREATH = 0.42,
  FLASH = 1.25;
const TURN = TAU / 18,
  SPREAD = 0.036,
  THROW = 250; // radians per second; how much a beam widens per metre; how far it reaches
export const LENS = 0.55; // radius of the glass; the whole lamp needs 0.75 around, 1.0 below and 0.75 above its centre

/** Two bull's-eyes back to back, each with ten rings of prisms around it, in a brass yoke on a turntable. The beams leave along +Z and -Z. */
function lensGeometry() {
  const m = new Mould(),
    rings = [0, 0.15, 0.212, 0.265, 0.312, 0.354, 0.392, 0.427, 0.46, 0.491, 0.52],
    dome = (r) => 0.3 * Math.sqrt(1 - (r / 0.64) ** 2),
    BRASS = 0xc79a4b;
  for (const side of [0, Math.PI])
    for (let j = 0; j + 1 < rings.length; j++) {
      const a = rings[j],
        b = rings[j + 1],
        mid = dome((a + b) / 2),
        d = (b - a) * Math.tan(0.16 + 0.75 * b),
        at = { turn: [side, 0, 0], look: (v) => [1, j / 9, (Math.hypot(v.x, v.y) - a) / (b - a), 0] }; // glass, ring, 0 at its inner edge and 1 at its outer one
      const face = j
        ? [
            [a, mid + d / 2],
            [b, mid - d / 2],
          ]
        : [0, 0.03, 0.06, 0.09, 0.12, 0.15].map((r) => [r, dome(0) - r * r * 0.9 + 0.012]);
      const ring = (pts, o) =>
        m.add(new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-4), z)).reverse(), 56).rotateX(Math.PI / 2), o); // turned about Y, then laid along the beam
      ring(face, at);
      if (j + 2 < rings.length) {
        const c = rings[j + 2],
          next = dome((b + c) / 2) + ((c - b) * Math.tan(0.16 + 0.75 * c)) / 2;
        ring(
          [
            [b, mid - d / 2],
            [b + 0.0005, next],
          ],
          { ...at, look: [2, j / 9, 1, 0] },
        );
      }
    }
  const brass = (g, o) => m.add(g, { color: BRASS, ...o }),
    H = Math.PI / 2;
  brass(
    new THREE.LatheGeometry(
      [
        [0.522, -0.17],
        [0.545, -0.185],
        [0.557, -0.15],
        [0.557, 0.15],
        [0.545, 0.185],
        [0.522, 0.17],
      ].map((p) => new THREE.Vector2(...p)),
      56,
    ),
    { turn: [H, 0, 0] },
  );
  for (let i = 0; i < 12; i++) {
    const t = ((i + 0.5) / 12) * TAU;
    for (const z of [-0.11, 0.11]) brass(new THREE.SphereGeometry(0.011, 6, 4), { at: [Math.cos(t) * 0.557, Math.sin(t) * 0.557, z] });
  }
  brass(new THREE.TorusGeometry(0.635, 0.026, 8, 40, Math.PI), { turn: [Math.PI, 0, 0], scale: [1, 1, 1.5] }); // the yoke
  for (const s of [-1, 1]) {
    brass(new THREE.CylinderGeometry(0.045, 0.045, 0.13, 14), { at: [s * 0.6, 0, 0], turn: [0, 0, H] });
    brass(new THREE.SphereGeometry(0.05, 12, 8), { at: [s * 0.668, 0, 0], scale: [0.6, 1, 1] });
  }
  brass(
    new THREE.LatheGeometry(
      [
        [0.05, -0.6],
        [0.036, -0.68],
        [0.034, -0.8],
        [0.07, -0.88],
        [0.3, -0.9],
        [0.3, -0.935],
        [0.1, -0.945],
        [0.36, -0.96],
        [0.38, -1.0],
      ].map((p) => new THREE.Vector2(...p)),
      32,
    ),
    { flat: false },
  );
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * TAU;
    brass(new THREE.BoxGeometry(0.03, 0.03, 0.026), { at: [Math.cos(t) * 0.308, -0.917, Math.sin(t) * 0.308], turn: [0, -t, 0] });
  } // the wheel that turns it
  brass(
    new THREE.LatheGeometry(
      [
        [0.0, 0.73],
        [0.022, 0.7],
        [0.012, 0.67],
        [0.06, 0.63],
        [0.075, 0.56],
        [0.06, 0.54],
      ]
        .map((p) => new THREE.Vector2(Math.max(p[0], 1e-4), p[1]))
        .reverse(),
      20,
    ),
  );
  return m.build();
}

/** The biggest colliders within r metres of a point. */
function around(world, [x, y, z], r, most) {
  const b = world.bounds,
    found = [],
    out = (lo, v, hi) => Math.max(lo - v, 0, v - hi);
  for (let i = 0, o = 0; i < world.colliders.length; i++, o += 6)
    if (Math.hypot(out(b[o], x, b[o + 3]), out(b[o + 1], y, b[o + 4]), out(b[o + 2], z, b[o + 5])) < r)
      found.push([i, Math.hypot(b[o + 3] - b[o], b[o + 4] - b[o + 1], b[o + 5] - b[o + 2])]);
  return found
    .sort((p, q) => q[1] - p[1])
    .slice(0, most)
    .map((f) => f[0]);
}

class Lanterns {
  constructor(kit, world, glows, spill, rand) {
    Object.assign(this, { glows, spill, places: kit.lanterns.length ? kit.lanterns : [{ id: 'none', p: [0, -999, 0], color: 0, radius: 1 }] });
    const n = (this.max = Math.max(1, Math.min(6, this.places.length)));
    // glass, brass and flame in one draw call, solid, so that it also shows in the puddles
    const g = new THREE.InstancedBufferGeometry().copy(lensGeometry()),
      buf = (this.lens = new THREE.InstancedInterleavedBuffer(new Float32Array(n * 12), 12));
    buf.setUsage(THREE.DynamicDrawUsage);
    g.instanceCount = n;
    ['aP', 'aS', 'aC'].forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
    this.glass = airMesh(
      g,
      /* glsl */ `
in vec3 normal; in vec3 color; in vec4 look; in vec4 aP; in vec4 aS; in vec4 aC; // place, angle | flame, seconds since it was lit, ember, seed | colour
out vec3 vW; out vec3 vN; out vec3 vL; flat out vec3 vO; flat out vec4 vS; flat out vec4 vC; flat out vec4 vK; flat out vec2 vT; out float vE;
void main() {
  vO = aP.xyz; vE = look.z; float c = cos(aP.w), s = sin(aP.w); vec3 p = position, n = normal; vT = vec2(c, s); vL = p;
  if (p.y > -0.95) { p.xz = vec2(c * p.x + s * p.z, c * p.z - s * p.x); n.xz = vec2(c * n.x + s * n.z, c * n.z - s * n.x); } // the foot stands still
  vW = aP.xyz + p; vN = n; vS = aS; vC = vec4(aC.rgb, look.y); vK = vec4(color, look.x); gl_Position = project(vW);
}`,
      /* glsl */ `${GLSL_WORLD}${GLSL_LAMPS}
in vec3 vW; in vec3 vN; in vec3 vL; flat in vec3 vO; flat in vec4 vS; flat in vec4 vC; flat in vec4 vK; flat in vec2 vT; in float vE; uniform vec3 cameraPosition;
/** The flame, and the glow of the room behind the glass, at a point of the focal plane. */
vec2 flame(vec2 q) { float lit = smoothstep(0.02, 0.5, vS.x); vec2 r = mix(vec2(0.012), vec2(0.050, 0.105), lit); q /= r; float d = dot(q, q); return vec2(exp(-d) + 0.04 * exp(-d * 0.12), exp(-length(q * r) * 7.0)); }
void main() {
  if (cameraPosition.y < uReflK.y && vW.y < uReflK.y) discard; // in the mirror pass: nothing below the floor
  vec3 toC = cameraPosition - vW; float d = length(toC); vec3 V = toC / d, N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
  float nv = saturate(dot(N, V)), F = 0.04 + 0.96 * pow(1.0 - nv, 5.0); vec3 near = min(bakedLight(vO + (vW - vO) * 7.0).rgb, vec3(0.25)) + ambient(N) * 0.8, c; // measured a few metres away: the lamp in its middle is the flame, drawn below
  if (vK.w < 0.5) { // brass
    vec3 alb = vK.rgb * (0.55 + 0.6 * texture(uNoise, vL.xy * 1.7 + vL.z).g), L = vO - vW; float r2 = dot(L, L); L /= sqrt(r2); vec3 R = reflect(-V, N);
    float lit = saturate(dot(N, L)) * 0.10 / (r2 + 0.12) + pow(saturate(dot(R, L)), 14.0) * 1.1;                                       // the flame on the inner sides
    c = alb * near * 0.35 + textureLod(uEnv, R, 1.8).rgb * mix(alb, vec3(1.0), F) * 1.3 + alb * vC.rgb * vS.x * lit;
  } else {
    // a lens shows, from every direction, one point of its focal plane. The flame stands there: so from the front the whole glass blazes, and
    // from the side every prism holds its own small image of it, a ladder of bright arcs. Red bends less than blue, which colours the edges
    vec3 v = vec3(vT.x * V.x - vT.y * V.z, V.y, vT.x * V.z + vT.y * V.x); float r = length(vL.xy), ring = vC.a * 9.0, bend = v.z < 0.0 ? -1.0 : 1.0; vec2 off = v.xy / max(abs(v.z), 0.08) * 0.55, out_ = vL.xy / max(r, 0.02);
    float slant = length(off), odd = hash12(vec2(ring, 7.0)) - 0.5; vec2 q = off + vL.xy * (0.02 + slant * (2.7 + 1.1 * odd)) + out_ * (vE - 0.5) * (0.02 + 0.95 * slant) * step(0.5, ring), e = out_ * (0.004 + 0.05 * r * min(slant + 0.2, 1.0));
    vec2 fr = flame(q - e), fg = flame(q), fb = flame(q + e); float filled = smoothstep(r * 0.9, r * 0.9 + 0.35, (vS.y - ${BREATH}) / 0.8 + 0.02), riser = vK.w > 1.5 ? 0.3 : 1.0;
    float groove = ring < 0.5 ? 1.0 : smoothstep(0.0, 0.16, vE) * (1.0 - 0.6 * smoothstep(0.90, 1.0, vE)), edge = ring < 0.5 ? 0.0 : smoothstep(0.80, 0.93, vE) * (1.0 - smoothstep(0.95, 1.0, vE));
    vec3 sharp = vec3(fr.x, fg.x, fb.x) * 9.0 + vec3(fr.y, fg.y, fb.y) * 0.22 + edge * (0.07 + 0.6 * fg.y) + 0.016;
    c = mix(vC.rgb, vec3(1.0, 0.90, 0.76), saturate(fg.x * 1.4)) * sharp * vS.x * filled * riser * groove;
    c += vec3(1.0, 0.17, 0.025) * (fg.x * 9.0 + fg.y * 0.10 + edge * 0.05 * (0.3 + fg.y)) * vS.z * riser * groove;                    // the ember of a dead one
    vec3 refl = textureLod(uEnv, reflect(-V, N), 0.6).rgb, thru = textureLod(uEnv, normalize(-V + vec3(vL.xy * 0.9, 0.0).xzy * 0.4), 3.0).rgb;
    c += (refl * (F * 1.5 + edge * 0.10) + thru * vec3(0.09, 0.13, 0.12) + near * vec3(0.010, 0.015, 0.013)) * riser * mix(0.5, 1.0, groove);
  }
  fragColor = vec4(sane(applyFog(c, vW)), 1.0);
}`,
      {},
      0,
      { transparent: false, depthWrite: true, blending: THREE.NoBlending },
    );

    // beams: flat strips along the axis that face the eye. How bright a soft cone looks from the side has a closed form
    const b = quads(n * 3, { aO: 4, aD: 4, aC: 4 });
    this.beams = b.userData.data;
    this.light = airMesh(
      b,
      /* glsl */ `
in vec4 aO; in vec4 aD; in vec4 aC; // origin, width at the lens | direction, length | colour, spread
out vec3 vW; out vec2 vP; flat out vec4 vA; flat out vec4 vC; flat out float vB;
void main() {
  if (aC.r + aC.g + aC.b < 0.001) { gl_Position = GONE; return; }
  float z = (position.y * 0.5 + 0.5) * aD.w, R = aO.w + z * aC.w; vec3 rel = uCam - aO.xyz, side = cross(aD.xyz, rel); float off = length(side); side /= max(off, 1e-3);
  float along = dot(rel, aD.xyz); vB = smoothstep(0.5, 2.2, off / (aO.w + clamp(along, 0.0, aD.w) * aC.w));                          // from inside there is nothing to see of it
  vW = aO.xyz + aD.xyz * z + side * position.x * R * 1.8; vP = vec2(position.x * 1.8 * R, z); vA = vec4(aD.xyz, aO.w); vC = aC; gl_Position = project(vW);
}`,
      /* glsl */ `${GLSL_WORLD}
in vec3 vW; in vec2 vP; flat in vec4 vA; flat in vec4 vC; flat in float vB; uniform mat4 projectionMatrix;
void main() {
  vec3 v = vW - uCam; float d = length(v); v /= d; float z = vP.y, R = vA.w + z * vC.w, x = vP.x / R, across = length(cross(v, vA.xyz));
  float a = exp(-2.2 * x * x) / (R * max(across, 0.10)) * exp(-z * 0.0055) * smoothstep(0.0, 1.2, z) * (1.0 - smoothstep(0.55, 1.0, z / ${THROW}.0)) * smoothstep(0.8, 9.0, d) * vB;
  // what makes it visible: drifting veils of rain, and near you the single drops falling through it
  float veil = texture(uNoise, vW.xz * 0.010 + vW.y * 0.013 + uDrift * 0.0012).r, fall = texture(uNoise, vec2(dot(vW.xz, vec2(0.71, -0.62)) * 0.31, vW.y * 0.030 + uNow * 0.30)).g;
  float drops = pow(texture(uNoise, vec2(dot(vW.xz, vec2(-0.62, 0.71)) * 1.3, vW.y * 0.055 + uNow * 0.62)).g, 7.0) * 9.0 * smoothstep(70.0, 10.0, d) * uRain;
  a *= (0.35 + 0.75 * uRain + uFog.x * 45.0 + uHail * 0.4) * (0.35 + 1.1 * veil) * (0.7 + 0.6 * fall) + drops * 0.35;
  fragColor = vec4(sane(vC.rgb * a * exp(-fogDepth(uCam, v, d) * 0.55)), 0.0);
}`,
      {},
      65,
    );

    // golden dust that the wave leaves hanging over the roofs
    const M = 520,
      d = quads(M, { aR: 4 }, THREE.StaticDrawUsage);
    for (let i = 0; i < M * 4; i++) d.userData.data.array[i] = rand();
    this.uFront = U(new THREE.Vector4(0, 0, -1, 0));
    this.uTint = U(new THREE.Vector3());
    this.dust = airMesh(
      d,
      /* glsl */ `
in vec4 aR; uniform vec4 uFront; uniform vec3 uTint; out vec2 vP; flat out vec3 vC; // where it started, how far it has come, metres per second
void main() {
  vec3 box = vec3(76.0, 1.0, 76.0), p = aR.xyz * box; p.xz = mod(p.xz - uCam.xz + 38.0, 76.0) - 38.0 + uCam.xz; float since = (uFront.z - distance(p.xz, uFront.xy)) / max(uFront.w, 1.0), y = topHeight(p.xz);
  if (since < 0.0 || since > 7.0 || y < 1.0) { gl_Position = GONE; return; }
  float s = since; p.y = y + 0.15 + aR.y * aR.y * 9.0 + s * (0.25 + 0.4 * aR.w) ; p += vec3(sin(s * 0.9 + aR.w * 40.0), 0.0, cos(s * 0.7 + aR.x * 40.0)) * 0.35 + vec3(uWind.x, 0.0, uWind.y) * 0.12 * s;
  vec3 toC = uCam - p; float d = length(toC), px = pixel(d), r = 0.022 + 0.03 * aR.w * aR.w, wide = max(r, px * 1.3), tw = 0.5 + 0.5 * sin(uNow * (3.0 + 9.0 * aR.w) + aR.x * 90.0);
  vC = uTint * (exp(-s * 1.0) * (0.3 + 0.7 * tw) + 2.0 * exp(-s * 5.0)) * 2.6 * (r * r) / (wide * wide) * clearTo(p) * smoothstep(0.5, 2.0, d); vP = position.xy;
  vec4 v = viewMatrix * vec4(p, 1.0); v.xy += position.xy * wide; gl_Position = projectionMatrix * v;
}`,
      /* glsl */ `
in vec2 vP; flat in vec3 vC; void main() { float r = dot(vP, vP); if (r > 1.0) discard; fragColor = vec4(vC * (exp(-r * 9.0) + 0.06 * (1.0 - r)), 0.0); }`,
      { uFront: this.uFront, uTint: this.uTint },
      77,
    );

    // what each lantern shines on, looked up once: one ray every two degrees
    this.sees = this.places.map(({ p }) =>
      Int32Array.from({ length: 180 }, (_, i) => {
        const t = (i / 180) * TAU,
          x = Math.sin(t),
          z = Math.cos(t);
        return world.raycast(p[0] + x * 3.5, p[1], p[2] + z * 3.5, x, 0, z, THROW * 0.8, F.THIN)?.id ?? -1;
      }),
    );
    this.near = this.places.map(({ p }) => around(world, p, 9, 44));
    this.angle = this.places.map((_, i) => i * 1.9 + 0.4);
    this.speed = this.places.map(() => 0);
  }

  /** How bright the flame burns t seconds after the spark. */
  _flame(t) {
    if (t < 0) return 0;
    const spark = Math.exp(-t * 14) * 0.9 * (0.5 + 0.5 * Math.sin(t * 160));
    if (t < BREATH) return spark + 0.05 * smoothstep(0, 0.1, t);
    return (
      0.05 +
      0.95 * smoothstep(BREATH, FLASH - 0.05, t) ** 1.6 +
      1.6 * Math.exp(-(((t - FLASH) / 0.16) ** 2)) +
      0.02 * Math.sin(t * 7.3) * Math.sin(t * 11.9)
    );
  }

  update(dt, now, lanterns) {
    const { glows, spill, max } = this,
      f = this.lens.array,
      b = this.beams.array;
    b.fill(0);
    let front = null;
    this.beaming = 0;
    for (let i = 0; i < max; i++) {
      const place = this.places[i],
        l = lanterns.find((q) => q.id === place.id) ?? lanterns[i],
        [x, y, z] = place.p,
        t = l?.lit ? l.t : -1,
        on = this._flame(t),
        c = this.tint(l?.color ?? place.color),
        o = i * 12;
      this.speed[i] = damp(this.speed[i], t > BREATH ? TURN : 0, 0.8, dt);
      if (t > 30) this.speed[i] = TURN;
      const a = (this.angle[i] = (this.angle[i] + this.speed[i] * dt) % TAU);
      const pulse = (0.5 + 0.5 * Math.sin(now * 1.7 + i * 2.1)) ** 3,
        ember = t < 0 ? 0.35 + 0.65 * pulse : Math.max(0, 1 - t * 4);
      f[o] = x;
      f[o + 1] = y;
      f[o + 2] = z;
      f[o + 3] = a;
      f[o + 4] = on;
      f[o + 5] = t;
      f[o + 6] = ember;
      f[o + 7] = i;
      f[o + 8] = c[0];
      f[o + 9] = c[1];
      f[o + 10] = c[2];
      const cam = G.uCam.value,
        dx = cam.x - x,
        dz = cam.z - z,
        far = Math.hypot(dx, cam.y - y, dz) || 1,
        sx = Math.sin(a),
        sz = Math.cos(a);
      if (t < 0) {
        glows.add(x, y, z, 0.8, ...EMBER, (0.25 + 1.5 * pulse) * clamp(far / 12, 0.12, 1), FAR);
        continue;
      }
      const flash = Math.exp(-Math.max(0, t - FLASH) * 2.6) * smoothstep(FLASH - 0.22, FLASH, t),
        facing = Math.abs((dx * sx + dz * sz) / Math.hypot(dx, dz)),
        glare = facing > 0.98 ? Math.exp(-((1 - facing) / 0.0011)) : 0;
      const swell = smoothstep(BREATH, FLASH - 0.1, t) * Math.exp(-Math.max(0, t - FLASH) * 1.6); // until the wave has switched the lamps around it on, the flame is all there is
      glows.add(
        x,
        y,
        z,
        2.6 + 2 * swell + 5 * flash + 3.5 * glare * clamp(far / 60),
        ...c,
        on * (0.5 + 3 * swell + 3 * flash + 7 * glare) * clamp(far / 25, 0.04 + 0.13 * swell, 1),
        far > 20 ? FAR : SOFT,
      ); // whoever lit it stands right next to it: dazzle, do not blind
      if (swell > 0.01) {
        spill.point(3, x, y, z, 11, c, 1.1 * on * swell);
        for (const id of this.near[i]) spill.on(id, 3);
      }
      const reach = smoothstep(FLASH - 0.15, FLASH + 0.9, t),
        k = on * reach * (0.12 + 0.25 * flash);
      for (let s = 0; s < 2; s++) {
        const e = s ? -1 : 1;
        this._beam(b, i * 3 + s, x, y, z, sx * e, 0, sz * e, 0.5, THROW, c, SPREAD, k);
        if (reach > 0.3) this._shineOn(i, s, x, y, z, a + s * Math.PI, c, 0.42 * on * reach);
      }
      if (t < FLASH + 5)
        this._beam(
          b,
          i * 3 + 2,
          x,
          y + 0.4,
          z,
          0,
          1,
          0,
          0.42,
          210,
          c,
          0.007,
          0.5 * smoothstep(FLASH - 0.1, FLASH + 0.1, t) * Math.exp(-Math.max(0, t - FLASH) * 1.15),
        ); // a pillar up to the clouds, for a moment
      if (t > FLASH && t < 12 && (!front || t < front.t)) front = { l, i, t, x, z, c };
    }
    this.lens.needsUpdate = true;
    this.beams.needsUpdate = true;
    if (front) {
      const r = G.uBeacon.value[lanterns.indexOf(front.l)]?.w ?? 0;
      this.uFront.value.set(front.x, front.z, r, 46);
      this.uTint.value.set(...front.c);
    } else this.uFront.value.z = -1;
  }
  /** Linear colour of a lantern, kept, so that nothing is allocated while they burn. */
  tint(hex) {
    return (this.tints ??= new Map()).get(hex) ?? (this.tints.set(hex, lin(hex)), this.tints.get(hex));
  }
  _beam(b, i, x, y, z, dx, dy, dz, width, length, [r, g, bl], spread, k) {
    const o = i * 12;
    b[o] = x;
    b[o + 1] = y;
    b[o + 2] = z;
    b[o + 3] = width;
    b[o + 4] = dx;
    b[o + 5] = dy;
    b[o + 6] = dz;
    b[o + 7] = length;
    b[o + 8] = r * k;
    b[o + 9] = g * k;
    b[o + 10] = bl * k;
    b[o + 11] = spread;
  }
  /** The beam slides over the fronts of the city: light up the buildings it meets. */
  _shineOn(i, s, x, y, z, a, c, k) {
    const slot = 4 + i * 2 + s,
      sees = this.sees[i],
      mid = Math.round(((((a % TAU) + TAU) % TAU) / TAU) * 180);
    this.spill.beam(slot, x, y, z, Math.sin(a), 0, Math.cos(a), SPREAD, THROW * 0.85, c, k);
    let last = -1,
      before = -1;
    for (let j = mid - 2; j <= mid + 2; j++) {
      const id = sees[(j + 180) % 180];
      if (id >= 0 && id !== last && id !== before) {
        this.spill.on(id, slot);
        before = last;
        last = id;
      }
    }
  }
}

// ---- steam and rising air ------------------------------------------------------------------------------------------------------

const VENTS = 14,
  PUFFS = 14,
  DRAFTS = 5,
  STREAKS = 96;

/** Steam from vents, carried off by the wind, and columns of rising air that take the rain up with them. Only the nearest ones are drawn. */
class Vapour {
  constructor(kit, more, rand) {
    this.sources = [...kit.steam, ...more]
      .map((s) => ({ p: s.p, r: s.r, h: s.h, k: s.i, up: false }))
      .concat(kit.updrafts.map((u) => ({ p: u.p, r: u.r, h: u.h, k: u.v, up: true })));
    this.wait = 0;
    this.order = [false, true].map((up) => this.sources.filter((s) => s.up === up));
    const n = VENTS * PUFFS + DRAFTS * STREAKS,
      g = quads(n, { aR: 4 }, THREE.StaticDrawUsage);
    for (let i = 0; i < n * 4; i++) g.userData.data.array[i] = rand();
    const four = () => U(Array.from({ length: VENTS + DRAFTS }, () => new THREE.Vector4()));
    this.seats = [];
    this.uAt = four();
    this.uHow = four();
    this.mesh = airMesh(
      g,
      /* glsl */ `
in vec4 aR; uniform vec4 uAt[${VENTS + DRAFTS}], uHow[${VENTS + DRAFTS}]; // place, radius | height, strength or speed, how much of it is drawn
out vec2 vP; flat out vec4 vC; flat out vec4 vK; flat out vec2 vL;
void main() {
  int id = gl_InstanceID; bool up = id >= ${VENTS * PUFFS}; int k = up ? ${VENTS} + (id - ${VENTS * PUFFS}) / ${STREAKS} : id / ${PUFFS}; vec4 at = uAt[k], how = uHow[k]; if (how.z < 0.01) { gl_Position = GONE; return; }
  vP = position.xy; vec3 p, right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), over = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), wind = vec3(uWind.x, 0.0, uWind.y);
  vec3 to = textureLod(uVolD, volUV(at.xyz + vec3(0.0, 1.5, 0.0)), 0.0).rgb * 2.0 - 1.0;
  if (!up) {
    float T = 1.1 + how.x / 1.4, f = fract(uNow / T + (float(id % ${PUFFS}) + aR.x * 0.7) / ${PUFFS}.0), a = aR.y * 6.28 + (aR.z - 0.5) * f * 2.5, r = at.w * (0.9 + 4.2 * pow(f, 0.75)) * (0.75 + 0.5 * aR.w); mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
    p = at.xyz + vec3(0.0, how.x * (1.0 - pow(1.0 - f, 1.7)), 0.0) + wind * T * f * f * 0.42 + vec3(sin(f * 6.0 + aR.y * 40.0), 0.0, cos(f * 5.0 + aR.w * 40.0)) * at.w * f * 0.9;
    vec2 q = m * position.xy; vec3 toC = uCam - p; float d = length(toC);
    vC = vec4(soften(mistLight(p) * 2.3), how.y * how.z * smoothstep(0.0, 0.08, f) * pow(1.0 - f, 1.5) * 0.55 * smoothstep(0.4, 2.2, d)); // light bounces about inside it, so it is brighter than a wall
    vK = vec4(0.0, aR.w, f, r); vL = transpose(m) * vec2(dot(to, right), dot(to, over));
    gl_Position = project(p + (right * q.x + over * q.y) * r); vC *= vec4(vec3(clearTo(p)), clearTo(p));
  } else {
    bool wisp = aR.w > 0.82; float v = how.y * (wisp ? 0.45 : 0.6 + 0.45 * aR.z), T = how.x / v, f = fract(uNow / T + aR.x), a = aR.y * 6.28 + f * how.x * 0.20 * (0.5 + aR.z), R = at.w * sqrt(fract(aR.w * 57.3)) * (0.85 + 0.25 * f), s = sin(a), c = cos(a);
    p = at.xyz + vec3(c * R, f * how.x, s * R); vec3 dir = normalize(vec3(-s * R * 0.2, 1.0, c * R * 0.2)), toC = uCam - p; float d = length(toC), px = pixel(d), ends = smoothstep(0.0, wisp ? 0.28 : 0.06, f) * smoothstep(1.0, 0.70, f) * how.z;
    float thin = wisp ? 0.40 + 0.45 * aR.z : 0.0013 + 0.0018 * aR.z, wide = max(thin, px * 0.6), lng = wisp ? 1.3 + 1.2 * aR.y : v * 0.018;
    vC = wisp ? vec4(soften(mistLight(p) * 2.6) + 0.02, 0.17 * ends * smoothstep(0.6, 3.0, d)) : vec4(dropLight(p, -toC / d) * 2.4 + vec3(0.10, 0.12, 0.14), 0.95 * ends * min(1.0, thin * 3.0 / wide) * smoothstep(0.25, 1.0, d)); vK = vec4(wisp ? 2.0 : 1.0, aR.x, f, lng); vL = vec2(0.0);
    vC *= vec4(vec3(1.0), clearTo(p)); gl_Position = project(p + dir * position.y * lng + normalize(cross(dir, toC)) * position.x * wide);
  }
}`,
      /* glsl */ `
in vec2 vP; flat in vec4 vC; flat in vec4 vK; flat in vec2 vL;
void main() {
  float r2 = dot(vP, vP), a, shade = 1.0; if (r2 > 1.0 && vK.x != 1.0) discard;
  if (vK.x < 0.5) { // steam: torn at the edges, brighter towards the lamp
    float n = texture(uNoise, vP * 0.20 + vK.y * 5.0 + vK.z * 0.10).r * 0.45 + texture(uNoise, vP * 0.13 + vK.y * 3.0 - vK.z * 0.08).g * 0.55; a = smoothstep(0.10, 0.95, (1.0 - r2) * 1.55 - (1.0 - n) * (1.15 + 0.6 * vK.z)); shade = 0.55 + 0.5 * dot(vP, vL) + 0.7 * n;
  } else if (vK.x < 1.5) a = (1.0 - vP.x * vP.x) * smoothstep(1.0, 0.3, abs(vP.y));
  else a = (1.0 - vP.x * vP.x) * (1.0 - vP.y * vP.y) * smoothstep(0.30, 0.85, texture(uNoise, vec2(vP.x * 0.10 + vK.y * 7.0, vP.y * 0.09 + vK.z * 0.4)).g);
  a = saturate(a) * vC.a; fragColor = sane(vec4(vC.rgb * shade * a, a));
}`,
      { uAt: this.uAt, uHow: this.uHow },
      66,
    );
  }
  update(dt) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.25;
    const c = G.uCam.value;
    let any = false;
    for (const [w, list] of this.order.entries()) {
      const most = w ? DRAFTS : VENTS,
        from = w ? VENTS : 0,
        reach = w ? 150 : 95;
      for (const s of list) s.d = Math.hypot(s.p[0] - c.x, s.p[1] - c.y, s.p[2] - c.z);
      list.sort((a, b) => a.d - b.d);
      const edge = Math.min(reach, list[most]?.d ?? reach); // whatever is about to lose its place has faded out by then
      // a vent keeps its place among the uniforms for as long as it is near: the shape of its puffs belongs to the place
      const seats = (this.seats[w] ??= new Array(most).fill(null)),
        near = new Set(list.slice(0, most));
      seats.forEach((s, i) => {
        if (!near.delete(s)) seats[i] = null;
      });
      for (const s of near) seats[seats.indexOf(null)] = s;
      for (let i = 0; i < most; i++) {
        const s = seats[i],
          on = s ? 1 - smoothstep(edge * 0.75, edge, s.d) : 0;
        if (s) {
          this.uAt.value[from + i].set(s.p[0], s.p[1], s.p[2], s.r);
          this.uHow.value[from + i].set(s.h, s.k, on, 0);
        } else this.uHow.value[from + i].z = 0;
        any ||= on > 0.01;
      }
    }
    this.mesh.visible = any;
  }
}

// ---- spray: water that feet, hands and falling runners throw about ------------------------------------------------------------

/** Reads the city's noise texture, wrapped and smoothed like the GPU does. */
function noiseAt(u, v, channel) {
  const { data, width: n } = G.uNoise.value.image,
    x = (u - Math.floor(u)) * n - 0.5,
    y = (v - Math.floor(v)) * n - 0.5,
    i = Math.floor(x),
    j = Math.floor(y),
    fx = x - i,
    fy = y - j,
    at = (a, b) => data[(((b + n) % n) * n + ((a + n) % n)) * 4 + channel] / 255;
  return lerp(lerp(at(i, j), at(i + 1, j), fx), lerp(at(i, j + 1), at(i + 1, j + 1), fx), fy);
}

class Spray {
  constructor(motes, spill, player, kit, bus, rand) {
    Object.assign(this, { motes, skin: spill.skin, player, world: player.world, rand });
    this.now = 0;
    this.owed = 0;
    this.owedMist = 0;
    this.owedDrip = 0;
    this.wet = 1;
    this.rain = 0;
    this.last = { x: 0, y: 0, z: 0 };
    this._under = {};
    this._over = {};
    this.edges = this._edges(kit);
    this.off = [
      bus.on('step', (e) => this.step(e)),
      bus.on('land', (e) => this.land(e)),
      bus.on('wallstep', () => this.wall(9)),
      bus.on('slide', ({ on }) => {
        if (on) this.kick(16, 1);
      }),
      bus.on('splash', (e) => this.plunge(e)),
    ];
  }

  /** How much water stands at a spot, 0..1: the sum the city shader does, on the roof that is really there. 0 under a canopy. */
  water(x, y, z) {
    const g = this.world.ground(x, z, y + 0.3, 1, this._under);
    if (!g) return 0;
    if (g.col.s === 'water') return 1;
    const s = this.skin[g.id],
      fill = s ? ((s.b >> 4) / 15) * G.uPuddle.value : 0;
    if (fill < 0.05 || s.m > 31 || this.world.raycast(x, y + 1.9, z, 0, 1, 0, 16, 0, this._over)) return 0;
    const lay = noiseAt(x * 0.043, z * 0.043, 0) * 0.62 + noiseAt(x * 0.17 + 0.37, z * 0.17 + 0.37, 1) * 0.24 + 0.07;
    return smoothstep(1.02 - fill * 0.75, 1.1 - fill * 0.75, lay + fill * 0.12) * this.wet;
  }
  _drop(x, y, z, vx, vy, vz, size, life = 0.9, a = 0.85, delay = 0) {
    this.motes.add(DROP, this.now + delay, life, x, y, z, vx, vy, vz, size, 0.35, 9.8, 1, 1, 1, a, this.rand());
  }
  _mist(x, y, z, vx, vy, vz, size, life, a) {
    this.motes.add(MIST, this.now, life, x, y, z, vx, vy, vz, size, 2.2, 0.5, 1.6, 1.6, 1.6, a, this.rand());
  }
  _ring(x, y, z, size, life, a, delay = 0) {
    this.motes.add(RING, this.now + delay, life, x, y + 0.012, z, 0, 0, 0, size, 1, 0, 1, 1, 1, a, this.rand());
  }

  /** A footfall pushes water ahead of itself and out to its own side. */
  step({ foot, speed, x, y, z }) {
    const r = this.rand,
      v = this.player.vel,
      k = clamp(speed / 9),
      l = Math.hypot(v.x, v.z) || 1,
      fx = v.x / l,
      fz = v.z / l,
      sx = -fz * foot,
      sz = fx * foot,
      px = x + sx * 0.13 + fx * 0.3,
      pz = z + sz * 0.13 + fz * 0.3,
      deep = this.water(px, y, pz),
      n = this.wet < 0.3 ? 0 : Math.round(lerp(5, 38, deep) * (0.35 + 0.65 * k));
    for (let i = 0; i < n; i++) {
      const a = r.range(0.45, 1.35) * speed,
        b = r.range(-0.5, 2.3) * (0.5 + k),
        up = r.range(0.7, 2.5) * (0.55 + 0.6 * deep);
      this._drop(px, y + 0.02, pz, fx * a + sx * b, up, fz * a + sz * b, r.range(0.0014, 0.0032) * (1 + 0.5 * deep), r.range(0.35, 0.7));
    }
    if (deep > 0.3) {
      this._ring(px, y, pz, 0.55, 0.8, 0.5 * deep);
      this._mist(px, y + 0.08, pz, fx * speed * 0.6 + sx, 0.7, fz * speed * 0.6 + sz, 0.09, 0.4, 0.1 * deep);
    }
  }
  /** Coming down: a crown all round, carried along by the way you were going. */
  land({ impact, x, y, z }) {
    const r = this.rand,
      v = this.player.vel,
      k = clamp((impact - 1.5) / 14),
      deep = this.water(x, y, z),
      n = this.wet < 0.3 ? 0 : Math.round(lerp(12, 56, k) * (0.45 + 0.9 * deep));
    for (let i = 0; i < n; i++) {
      const a = r() * TAU,
        s = r.range(0.8, 2.2 + 2.6 * k),
        c = Math.cos(a),
        q = Math.sin(a);
      this._drop(
        x + c * 0.22,
        y + 0.02,
        z + q * 0.22,
        c * s + v.x * r.range(0.5, 1.1),
        r.range(0.9, 2.0 + 2.6 * k),
        q * s + v.z * r.range(0.5, 1.1),
        r.range(0.0015, 0.0034 + 0.002 * k),
        r.range(0.4, 0.95),
      );
    }
    if (deep > 0.2) for (let i = 0; i < 2; i++) this._ring(x, y, z, 0.8 + 0.9 * k + 0.4 * i, 0.9 + 0.3 * i, 0.55 * deep, i * 0.09);
    if (k > 0.3)
      for (let i = 0; i < 6; i++) {
        const a = r() * TAU;
        this._mist(
          x,
          y + 0.12,
          z,
          Math.cos(a) * 1.8 + v.x * 0.5,
          r.range(0.4, 1.2),
          Math.sin(a) * 1.8 + v.z * 0.5,
          0.16,
          r.range(0.4, 0.7),
          0.12 * k,
        );
      }
  }
  /** Water off a wall: squeezed out by a sole, or wiped off by a hand. */
  wall(n) {
    const p = this.player,
      w = p.wall,
      r = this.rand;
    if (!w || this.wet < 0.3) return;
    const { pos, vel } = p,
      x = pos.x - w.nx * 0.33,
      z = pos.z - w.nz * 0.33;
    for (let i = 0; i < n; i++)
      this._drop(
        x + vel.x * 0.05,
        pos.y + r.range(0.05, 0.35),
        z + vel.z * 0.05,
        w.nx * r.range(0.4, 2.0) + vel.x * r.range(0.3, 0.85),
        r.range(0.2, 1.9),
        w.nz * r.range(0.4, 2.0) + vel.z * r.range(0.3, 0.85),
        r.range(0.0014, 0.0032),
        r.range(0.5, 1.0),
      );
  }
  /** Sliding: a bow wave runs ahead of the heels, sheets of water peel away to both sides, and a tail stands up behind. */
  kick(n, power) {
    const { pos, vel } = this.player,
      r = this.rand,
      v = Math.hypot(vel.x, vel.z);
    if (v < 1) return;
    const fx = vel.x / v,
      fz = vel.z / v,
      k = clamp(v / 11) * power * (0.5 + 0.5 * this.water(pos.x + fx, pos.y, pos.z + fz));
    for (let i = 0; i < n; i++) {
      const s = r.sign(),
        kind = r(),
        bow = kind < 0.42,
        tail = kind > 0.8,
        at = tail ? -0.35 : r.range(0.6, 1.0),
        side = tail ? r.range(-0.6, 0.6) : s * (bow ? r.range(0.2, 2.4) : r.range(1.4, 3.9)),
        up = tail ? r.range(1.8, 4.4) : bow ? r.range(1.0, 2.9) : r.range(0.8, 3.0),
        go = v * (tail ? r.range(0.15, 0.45) : bow ? r.range(1.02, 1.42) : r.range(0.55, 1.0));
      this._drop(
        pos.x + fx * at - fz * s * 0.16,
        pos.y + 0.03,
        pos.z + fz * at + fx * s * 0.16,
        fx * go - fz * side * k,
        up * k,
        fz * go + fx * side * k,
        r.range(0.0014, 0.003) * (1 + 1.6 * r() ** 4),
        r.range(0.4, 0.95),
        0.9,
        r() * 0.016,
      );
    }
  }
  /** Falling into the street: a crown, a column that shoots up as the hole closes, rings running away. */
  plunge({ x, z, speed }) {
    const r = this.rand,
      k = clamp(speed / 26, 0.35, 1.1);
    for (let i = 0; i < 130; i++) {
      const a = r() * TAU,
        s = r.range(1.5, 6.5) * k;
      this._drop(
        x + Math.cos(a) * 0.4,
        0.05,
        z + Math.sin(a) * 0.4,
        Math.cos(a) * s,
        r.range(3, 10) * k,
        Math.sin(a) * s,
        r.range(0.006, 0.022),
        r.range(0.9, 2.2),
        0.9,
        r() * 0.05,
      );
    }
    for (let i = 0; i < 46; i++)
      this._drop(
        x + r.range(-0.2, 0.2),
        0,
        z + r.range(-0.2, 0.2),
        r.range(-0.7, 0.7),
        r.range(5, 12.5) * k,
        r.range(-0.7, 0.7),
        r.range(0.008, 0.026),
        2.4,
        0.9,
        0.16 + r() * 0.12,
      );
    for (let i = 0; i < 12; i++) {
      const a = r() * TAU;
      this._mist(x, 0.4, z, Math.cos(a) * 3 * k, r.range(1.5, 4.5) * k, Math.sin(a) * 3 * k, r.range(0.5, 0.9), r.range(0.8, 1.5), 0.3);
    }
    for (let i = 0; i < 5; i++) this._ring(x, 0, z, 2.6 + i * 1.7, 1.4 + i * 0.35, 0.6, i * 0.17);
  }

  /** Edges that drip: canopies, hut roofs, copings; anything thin and flat with air underneath, sorted into 12 m squares. */
  _edges(kit) {
    const cells = new Map();
    for (const i of kit.inst) {
      const [w, h, d] = i.k;
      if (
        (i.s !== 'box' && i.s !== 'wedge') ||
        h > 0.3 ||
        h < 0.03 ||
        Math.min(w, d) < 0.3 ||
        w * d < 0.7 ||
        w * d > 200 ||
        i.lod > 1 ||
        Math.abs(i.q[0]) + Math.abs(i.q[2]) > 0.3
      )
        continue;
      const key = Math.floor(i.p[0] / 12) + ',' + Math.floor(i.p[2] / 12);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    }
    return cells;
  }
  /** One drop lets go of an edge near the camera. The same few spots drip again and again. */
  _drip() {
    const r = this.rand,
      c = G.uCam.value,
      list = this.edges.get(Math.floor(c.x / 12) + r.int(-1, 1) + ',' + (Math.floor(c.z / 12) + r.int(-1, 1)));
    if (!list) return;
    const { p, q, k, sd } = list[Math.floor(r() * list.length)],
      long = r() < k[0] / (k[0] + k[2]),
      len = long ? k[0] : k[2],
      spots = Math.max(1, Math.floor(len / 0.4)),
      n = r.int(0, spots - 1),
      u = ((n + 0.5 + 0.7 * (((n * 0.618 + sd) % 1) - 0.5)) / spots - 0.5) * len,
      s = r.sign() * 0.5;
    const lx = long ? u : k[0] * s,
      lz = long ? k[2] * s : u,
      sn = 2 * (q[3] * q[1] + q[0] * q[2]),
      cs = 1 - 2 * (q[0] * q[0] + q[1] * q[1]),
      x = p[0] + lx * cs + lz * sn,
      z = p[2] - lx * sn + lz * cs,
      y = p[1] - k[1] / 2; // turned about Y only
    if (Math.hypot(x - c.x, y - c.y, z - c.z) > 16) return;
    const g = this.world.ground(x, z, y - 0.06, 40, this._under),
      fall = y - (g ? g.y : 0);
    if (fall < 0.7) return;
    const t = Math.sqrt((2 * fall) / 9.8);
    this.motes.add(DROP, this.now, t, x, y, z, 0, -99, 0, 0.0026, 0.02, 9.8, 1.2, 1.2, 1.2, 0.95, r());
    if (fall < 8)
      for (let i = 0; i < 4; i++) {
        const a = r() * TAU,
          o = r.range(0.3, 0.9);
        this._drop(x, y - fall + 0.01, z, Math.cos(a) * o, r.range(0.8, 1.7), Math.sin(a) * o, r.range(0.0014, 0.0024), 0.3, 0.8, t);
      }
  }

  update(dt, now, weather) {
    this.now = now;
    this.wet = weather.wet;
    this.rain = weather.rain;
    const { player: p, last } = this,
      moved = Math.hypot(p.pos.x - last.x, p.pos.y - last.y, p.pos.z - last.z) > 1e-4;
    last.x = p.pos.x;
    last.y = p.pos.y;
    last.z = p.pos.z;
    if (moved && (p.state === 'slide' || p.surfing) && this.wet > 0.3) {
      const v = Math.hypot(p.vel.x, p.vel.z),
        r = this.rand;
      this.owed += dt * 75 * v;
      const n = Math.floor(this.owed);
      this.owed -= n;
      this.kick(n, 1);
      for (this.owedMist += dt * 4.5 * v; this.owedMist > 1; this.owedMist--) {
        const s = r.sign(),
          fx = p.vel.x / v,
          fz = p.vel.z / v,
          go = v * r.range(0.5, 1.15);
        this._mist(
          p.pos.x + fx * 0.8 - fz * s * 0.2,
          p.pos.y + 0.08,
          p.pos.z + fz * 0.8 + fx * s * 0.2,
          fx * go - fz * s * r.range(1, 3),
          r.range(0.6, 1.8),
          fz * go + fx * s * r.range(1, 3),
          0.08,
          r.range(0.25, 0.5),
          0.13,
        );
      }
    }
    if (moved && p.state === 'wallrun') {
      this.owed += dt * 34;
      const n = Math.floor(this.owed);
      this.owed -= n;
      if (n) this.wall(n);
    }
    for (this.owedDrip = Math.min(8, this.owedDrip + dt * 70 * clamp(this.wet * 0.25 + this.rain)); this.owedDrip > 1; this.owedDrip--) this._drip();
  }
}

// ---- Wren's notes --------------------------------------------------------------------------------------------------------------

const PAGE = [0.15, 0.225]; // metres
const PAPER_VERT = /* glsl */ `uniform vec4 uPaper; // folded 0..1, seconds since it was picked up, how much of it is gone, loose in the wind 0..1
out vec2 vPage;`;

/** A letter folded in three, pinned under a small warm bulb. Picked up, it opens, comes to your eyes, and goes up in sparks. */
class Notes {
  constructor(kit, motes, glows, player, bus, rand) {
    Object.assign(this, { motes, glows, player, rand, taken: new Set(), open: null });
    const g = new THREE.PlaneGeometry(PAGE[0], PAGE[1], 6, 18).translate(0, -PAGE[1] / 2, 0),
      material = () =>
        objectMaterial({
          color: 0xe9dfc6,
          rough: 0.85,
          wet: 0.25,
          side: THREE.DoubleSide,
          uniforms: { uPaper: U(new THREE.Vector4(1, 0, 0, 1)) },
          vertHead: PAPER_VERT,
          fragHead: 'in vec2 vPage; uniform vec4 uPaper;',
          vert: /* glsl */ `
  // three panels hinged on each other. Each keeps the length it has: only the angles move
  float panel = ${PAGE[1] / 3}, y = -p.y, t = uTime * 2.3 + modelMatrix[3].x * 3.1, gust = uPaper.w * (0.4 + 0.10 * length(uWind));
  float a0 = 0.16 * gust * sin(t) + 0.10 * gust * sin(t * 2.7), a1 = a0 + uPaper.x * 2.35 + 0.22 * gust * sin(t * 1.3 + 1.0), a2 = a1 - uPaper.x * 2.15 + 0.30 * gust * sin(t * 1.9 + 2.0);
  float y0 = min(y, panel), y1 = clamp(y - panel, 0.0, panel), y2 = max(y - 2.0 * panel, 0.0), a = y < panel ? a0 : y < 2.0 * panel ? a1 : a2; vPage = vec2(p.x, y);
  float curl = sin(p.x * 14.0 + t * 1.7) * 0.004 * gust; p = vec3(p.x, -(cos(a0) * y0 + cos(a1) * y1 + cos(a2) * y2), sin(a0) * y0 + sin(a1) * y1 + sin(a2) * y2 + curl); n = vec3(-cos(p.x * 14.0 + t * 1.7) * 0.05 * gust, sin(a), cos(a));`,
          frag: /* glsl */ `
  float gone = uPaper.z, n1 = texture(uNoise, vPage * 1.4 + 0.2).r; if (gone > 0.0 && n1 < gone * 1.3 - 0.15) discard;
  // her hand: quick, small, slanted; words, not letters
  float row = vPage.y / 0.0150, line = floor(row), x = vPage.x + vPage.y * 0.10 + (row - line) * 0.0035, word = hash12(vec2(floor((x + 0.004 * hash12(vec2(line, 5.0))) / 0.0165), line));
  vec2 j = texture(uNoise, vec2(x * 5.5, line * 0.173)).rg - 0.5, h = texture(uNoise, vec2(x * 1.9 + 0.3, line * 0.311)).rg - 0.5; float swing = sin(x * 1500.0 + j.x * 26.0), stroke = 0.56 + (0.10 + 0.34 * abs(h.x)) * swing + 0.35 * h.y - 0.26 * smoothstep(0.82, 1.0, swing) * step(0.10, j.y);
  float gap = smoothstep(0.0, 0.10, fract((x + 0.004 * hash12(vec2(line, 5.0))) / 0.0165)) , ink = smoothstep(0.16, 0.05, abs(fract(row) - stroke)) * step(0.16, word) * gap * step(1.5, line) * step(line, 11.5) * step(abs(vPage.x + 0.002 * hash12(vec2(line, 9.0))), 0.058 - 0.040 * step(10.5, line));
  alb = mix(alb * (0.86 + 0.22 * texture(uNoise, vPage * 3.0).g), vec3(0.05, 0.07, 0.13), ink * 0.85); alb *= 1.0 - 0.22 * exp(-pow((mod(vPage.y, ${PAGE[1] / 3}) - 0.0005) * 700.0, 2.0));
  emi += alb * vec3(1.0, 0.62, 0.32) * (0.018 / (vPage.y * vPage.y * 60.0 + 0.16) + 0.07 * smoothstep(0.0, 0.5, uPaper.y)) + vec3(1.0, 0.42, 0.10) * 5.0 * gone * smoothstep(gone * 1.3 - 0.03, gone * 1.3 - 0.15, n1);`,
          final: 'col += alb * (ambient(-N) + baked.rgb) * 0.25;', // thin enough for light to come through
        });
    this.idle = material();
    this.held = material();
    this.world = new THREE.Group();
    this.sheets = kit.notes.map(({ id, p }, i) => {
      const m = new THREE.Mesh(g, this.idle);
      m.position.set(...p);
      m.rotation.y = i * 2.4;
      m.userData = { id, p, turn: i * 2.4 };
      m.frustumCulled = true;
      this.world.add(m);
      return m;
    });
    this.off = [bus.on('note', ({ id }) => this.take(id))];
  }
  /** Back to their places, all but the ones that have been found. */
  reset(found = []) {
    this.taken = new Set(found);
    this.open = null;
    for (const m of this.sheets) {
      m.material = this.idle;
      m.position.set(...m.userData.p);
      m.rotation.set(0, m.userData.turn, 0);
    }
  }
  take(id) {
    const m = this.sheets.find((s) => s.userData.id === id);
    if (!m) return;
    if (this.open) this.open.mesh.visible = false;
    m.material = this.held;
    this.open = { mesh: m, t: 0, burst: false };
    this.taken.add(id);
  }

  update(dt, now) {
    const c = G.uCam.value,
      o = this.open;
    for (const m of this.sheets) {
      if (o?.mesh === m) continue;
      const { p, id } = m.userData,
        d = Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z),
        there = !this.taken.has(id);
      m.visible = there && d < 45;
      if (!there || d > 90) continue;
      const k = 0.4 + 0.08 * Math.sin(now * 2.1 + p[0]);
      this.glows.add(p[0], p[1] + 0.012, p[2], 0.45, ...HOT, k);
      this.glows.add(p[0], p[1] + 0.012, p[2], 0.035, ...HOT, 9 * k);
    }
    if (!o) return;
    o.t += dt;
    const m = o.mesh,
      t = o.t,
      k = smoothstep(0, 0.75, t),
      { p } = m.userData,
      l = this.player,
      yaw = l.yaw ?? 0,
      x = lerp(p[0], c.x - Math.sin(yaw) * 0.62 - Math.cos(yaw) * 0.1, k),
      y = lerp(p[1], c.y + 0.02, k) + 0.25 * Math.sin(Math.PI * k),
      z = lerp(p[2], c.z - Math.cos(yaw) * 0.62 + Math.sin(yaw) * 0.1, k),
      gone = smoothstep(1.5, 2.3, t);
    m.visible = t < 2.3;
    m.position.set(x, y, z);
    m.rotation.set(-0.1 * k, lerp(m.rotation.y, yaw + 0.12, 1 - Math.exp(-7 * dt)), 0.05 * Math.sin(t * 1.4));
    this.held.uniforms.uPaper.value.set(1 - smoothstep(0.15, 0.85, t), t, gone, 1 - 0.8 * k);
    if (gone > 0 && gone < 1)
      for (let i = 0; i < 2; i++) {
        const r = this.rand;
        this.motes.add(
          SPARK,
          now,
          r.range(0.6, 1.4),
          x + r.range(-0.07, 0.07),
          y - r() * PAGE[1],
          z,
          r.range(-0.15, 0.15),
          r.range(0.1, 0.5),
          r.range(-0.15, 0.15),
          r.range(0.0015, 0.003),
          1.5,
          -0.5,
          ...HOT,
          r.range(1.5, 4),
          r(),
        );
      }
    if (t > 2.4) this.open = null;
  }
}

// ---- a thread of light behind the swift ------------------------------------------------------------------------------------------

const KNOTS = 28;

/** Where the swift has just been: a hair of gold in the air, so that the eye finds the bird again. */
class Trail {
  constructor() {
    this.u = U(new Float32Array(KNOTS * 4));
    this.n = 0;
    this.wait = 0;
    const p = [],
      idx = [];
    for (let i = 0; i < KNOTS; i++) {
      p.push(i, -1, 0, i, 1, 0);
      if (i + 1 < KNOTS) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(idx);
    this.mesh = airMesh(
      g,
      /* glsl */ `
uniform vec4 uKnot[${KNOTS}]; out vec2 vP; out float vA; // place, speed when it was there
void main() {
  int i = int(position.x); vec3 p = uKnot[i].xyz, d = uKnot[min(i + 1, ${KNOTS - 1})].xyz - uKnot[max(i - 1, 0)].xyz, toC = uCam - p; float far = length(toC), u = position.x / ${KNOTS - 1}.0, px = pixel(far), wide = max(0.011 * (1.0 - 0.7 * u), px * 1.1);
  vP = vec2(u, position.y); vA = pow(1.0 - u, 1.6) * smoothstep(0.0, 0.08, u) * smoothstep(3.0, 9.0, uKnot[i].w) * min(1.0, 0.006 / px + 0.25) * smoothstep(0.6, 2.5, far) * clearTo(p);
  gl_Position = length(d) < 1e-4 ? GONE : project(p + normalize(cross(d, toC)) * position.y * wide);
}`,
      /* glsl */ `
in vec2 vP; in float vA; void main() { float x = 1.0 - vP.y * vP.y; fragColor = vec4(vec3(1.0, 0.46, 0.15) * x * x * vA * (0.6 + 0.8 * texture(uNoise, vec2(vP.x * 0.9 - uNow * 0.7, 0.3)).g) * 0.75, 0.0); }`,
      { uKnot: this.u },
      74,
    );
  }
  update(dt, [x, y, z], speed) {
    const k = this.u.value;
    this.wait += dt;
    if (this.n === 0) {
      for (let i = 0; i < KNOTS; i++) k.set([x, y, z, 0], i * 4);
      this.n = 1;
    }
    if (this.wait > 1 / 45) {
      k.copyWithin(4, 0, (KNOTS - 1) * 4);
      this.wait = 0;
    }
    k[0] = x;
    k[1] = y;
    k[2] = z;
    k[3] = speed;
    this.mesh.visible = k[7] > 3 || k[KNOTS * 2 + 3] > 3 || speed > 3;
  }
}

// ---- all of it ---------------------------------------------------------------------------------------------------------------

/** Wren's place at the top: where the level says (`k.view('wren', table, towards the sun)`), else the middle of the highest floor. */
function terrace(kit, world) {
  const m = kit.marks?.wren;
  if (m) return new Finale(m.p, m.look ? Math.atan2(m.look[0] - m.p[0], m.look[2] - m.p[2]) : null);
  const g = world.ground(0, 0, 420, 130);
  return g ? new Finale([0, g.y, 0]) : null;
}

export class Effects {
  constructor(kit, player, bus, hands) {
    this.world = new THREE.Group();
    this.air = new THREE.Group();
    const rand = rng('effects');
    this.motes = new Motes();
    this.glows = new Glows();
    this.spill = new Spill(kit, player.world);
    this.tether = new Tether(this.motes, this.glows, this.spill, player, hands, rand);
    this.lanterns = new Lanterns(kit, player.world, this.glows, this.spill, rand);
    this.finale = terrace(kit, player.world);
    this.vapour = new Vapour(kit, this.finale?.steam ?? [], rand);
    this.spray = new Spray(this.motes, this.spill, player, kit, bus, rand);
    this.notes = new Notes(kit, this.motes, this.glows, player, bus, rand);
    this.guide = new Guide(kit, player.world, bus);
    this.swift = new Swift();
    this.trail = new Trail();
    this.player = player;
    this.rand = rand;
    this.world.add(this.tether.mirror, this.lanterns.glass, this.notes.world, this.swift.world);
    this.air.add(
      this.motes.mesh,
      this.glows.mesh,
      this.spill.mesh,
      this.tether.mesh,
      this.lanterns.light,
      this.lanterns.dust,
      this.vapour.mesh,
      this.trail.mesh,
    );
    if (this.finale) {
      this.world.add(this.finale.world);
      this.air.add(this.finale.air);
    }
    this._off = [
      bus.on('tether-fire', (e) => this.tether.fire(e)),
      bus.on('tether-on', (e) => this.tether.bite(e)),
      bus.on('tether-off', () => this.tether.drop()),
      ...this.spray.off,
      ...this.notes.off,
    ];
  }
  /** The swift: where the guide has flown it, the light in its chest, the drops it shakes off. */
  _bird(dt, time, goal) {
    const { guide, swift: b, rand: r, finale: f, player } = this,
      home = f && this.above > 0.6 && Math.hypot(player.pos.x - f.p[0], player.pos.y - f.p[1], player.pos.z - f.p[2]) < 30; // at the very end it has a chair of its own
    guide.target((goal?.lead && player.pos.y < goal.lead[1] + 3 ? goal.lead : goal?.p) ?? null);
    if (home !== this.home) {
      this.home = home;
      guide.sit(home ? f.perch.p : null, home ? f.perch.face : null);
    }
    const g = guide.update(dt, this.player);
    b.update(dt, time, g);
    const [x, y, z] = g.p,
      c = G.uCam.value,
      d = Math.hypot(x - c.x, y - c.y, z - c.z),
      k = b.glow.value;
    this.glows.add(x, y, z, 0.24, ...HOT, 0.55 * k * clamp(d / 3, 0.15, 1), d > 7 ? FAR : SOFT);
    this.trail.update(dt, g.p, Math.hypot(...g.v));
    if (d < 25) this.spill.point(2, x, y + 0.05, z, 1.3, HOT, 0.012 * k);
    if (b.shake > 0.2)
      for (let i = 0; i < 3; i++) {
        const a = r() * TAU,
          v = r.range(0.6, 1.8);
        this.motes.add(
          DROP,
          time,
          r.range(0.25, 0.5),
          x + Math.cos(a) * 0.03,
          y + 0.045,
          z + Math.sin(a) * 0.03,
          Math.cos(a) * v,
          r.range(0.2, 1.4),
          Math.sin(a) * v,
          r.range(0.0006, 0.0013),
          1.5,
          9.8,
          1.3,
          1.3,
          1.3,
          0.9,
          r(),
        );
      }
  }
  /** s = { weather, lanterns: [{id, p, color, lit, t}], above 0..1, hint 0..1, goal: {p} | null } */
  update(dt, time, s) {
    uNow.value = time;
    const c = G.uCam.value,
      v = uCamVel.value,
      was = (this.eye ??= c.clone()); // the camera as of the last frame, and how fast it moves
    if (dt > 1e-4) {
      v.subVectors(c, was).divideScalar(dt);
      if (v.lengthSq() > 3600) v.set(0, 0, 0);
      was.copy(c);
    }
    this.tether.update(dt, time);
    this.lanterns.update(dt, time, s.lanterns);
    this.vapour.update(dt);
    this.spray.update(dt, time, s.weather);
    this.notes.update(dt, time);
    this.above = s.above;
    this.finale?.update(dt, time, { eye: c, above: s.above });
    this._bird(dt, time, s.goal);
    this.motes.flush(time);
    this.glows.flush();
    this.spill.flush();
  }
  dispose() {
    this._off.forEach((f) => f());
  }
}
