// Falling rain, what it does when it lands, and bouncing hail. Everything moves in vertex shaders: no per-drop work in JS.
//
// A raindrop is a tiny lens: it shows you, upside down, whatever is behind it. So at night rain is invisible against the dark and blazes in
// front of a lamp. dropLight() models that: the surroundings seen through the drop plus strong forward scattering from nearby lamps.
// Drops also know the height of what is above and below them, so it is dry under roofs and splashes sit on surfaces.
import * as THREE from 'three';
import { G, U, GRID_MIN, GRID_N, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_LAMPS } from './common.js';
import { rng } from '../core/rng.js';

const DROP = /* glsl */ `
uniform float uPixel;
/** Light a drop at p throws towards the eye. vd: direction from the eye to the drop. */
vec3 dropLight(vec3 p, vec3 vd, float pw) {
  vec3 c = textureLod(uEnv, vd, 3.0).rgb * 0.75 + textureLod(uEnv, normalize(vec3(vd.x, abs(vd.y) + 0.5, vd.z)), 5.0).rgb * 0.35;
  c += uSunCol * (0.15 + 2.2 * pow(saturate(dot(vd, uSunDir)), 8.0)) + uFlash * vec3(0.7, 0.8, 1.0) * 0.6 + waveLight(p) * 0.6 + movingLight(p, vec3(0.0)) * 0.7;
  ivec3 g = ivec3(floor((p - ${GRID_MIN}) / 8.0));
  if (any(lessThan(g, ivec3(0))) || any(greaterThanEqual(g, ${GRID_N}))) return c;
  uvec4 ids = texelFetch(uLightGrid, ivec3(g.x * 2, g.y, g.z), 0);
  for (int k = 0; k < 4; k++) {
    int i = int(ids[k]) - 1; if (i < 0) break;
    ivec2 t = ivec2((i & 127) * 4, i >> 7); vec4 A = texelFetch(uLightData, t, 0); vec3 L = A.xyz - p; float d2 = dot(L, L); if (d2 >= A.w * A.w) continue;
    vec4 B = texelFetch(uLightData, t + ivec2(1, 0), 0), C = texelFetch(uLightData, t + ivec2(2, 0), 0), D = texelFetch(uLightData, t + ivec2(3, 0), 0);
    float d = sqrt(d2); L /= d; float q = d2 / (A.w * A.w), f = 1.0 - q * q; f = f * f / (d2 + 0.35) * smoothstep(C.w, D.y, dot(-L, C.xyz)) * (B.w > 0.5 ? pw : 1.0);
    if (D.x >= 0.0) f *= lampShadow(D.x, -L, d / A.w);
    c += B.rgb * f * (0.16 + 2.4 * pow(saturate(dot(L, vd)), 5.0));
  }
  return c;
}
`;
const V = `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform mat4 viewMatrix, projectionMatrix; in vec3 position; in vec4 aR;
${GLSL_WORLD}${GLSL_LAMPS}${DROP}
const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);
/** A place in the world for something that is only needed near the camera: of all the points that repeat every "size" metres it is the closest one. h: 0..1. It stays put while you run past. */
vec2 around(vec2 h, float size) { vec2 p = h * size; return p + size * floor((uCam.xz - p) / size + 0.5); }`;

/** n instances of a small base mesh, each with four random numbers. */
function points(n, position, index) {
  const g = new THREE.InstancedBufferGeometry(),
    r = new Float32Array(n * 4),
    rnd = rng(9);
  for (let i = 0; i < r.length; i++) r[i] = rnd();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.setAttribute('aR', new THREE.InstancedBufferAttribute(r, 4));
  g.instanceCount = n;
  return g;
}
const quads = (n) => {
  // n quads; z tells them apart
  const p = [],
    i = [];
  for (let k = 0; k < n; k++) {
    p.push(-1, 0, k, 1, 0, k, 1, 1, k, -1, 1, k);
    i.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  }
  return [p, i];
};

/** Tileable field of thin streaks for the rain further away, where single drops no longer matter. */
function sheetTexture(n = 512) {
  const d = new Uint8Array(n * n),
    r = rng(31);
  for (let k = 0; k < 900; k++) {
    const x = Math.floor(r() * n),
      y = Math.floor(r() * n),
      len = r.range(28, 96),
      a = 60 + 195 * r() ** 2,
      w = r.chance(0.25) ? 2 : 1;
    for (let i = 0; i < len; i++) {
      const v = a * Math.sin((i / len) * Math.PI) ** 0.7;
      for (let j = 0; j < w; j++) {
        const o = ((y + i) % n) * n + ((x + j) % n);
        d[o] = Math.min(255, Math.max(d[o], v));
      }
    }
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const SPLASH = 0.17,
  HAIL = 0.22; // of the number of drops

/** A hailstone: 80 triangles that share their 42 corners, instead of 240 corners that each have to be worked out. */
function ball() {
  const all = new THREE.IcosahedronGeometry(1, 1).attributes.position,
    seen = new Map(),
    points = [],
    index = [];
  for (let i = 0; i < all.count; i++) {
    const p = [all.getX(i), all.getY(i), all.getZ(i)],
      key = p.map((v) => v.toFixed(4)).join();
    if (!seen.has(key)) {
      seen.set(key, points.length / 3);
      points.push(...p);
    }
    index.push(seen.get(key));
  }
  return { points, index };
}

export class Rain {
  constructor(count = 14000) {
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.uCamVel = U(new THREE.Vector3()); // streaks lean into your run
    this.uPixel = U(0.002); // angular size of one pixel
    const mesh = (g, vert, frag, uniforms = {}) => {
      const m = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...G, uPixel: this.uPixel, uCamVel: this.uCamVel, ...uniforms },
        vertexShader: vert,
        fragmentShader: `${GLSL_HEAD}${frag}`,
        transparent: true,
        depthWrite: false,
        defines: { LAMPS: 0 },
        side: THREE.DoubleSide,
      });
      const x = new THREE.Mesh(g, m);
      x.frustumCulled = false;
      x.matrixAutoUpdate = false;
      x.renderOrder = 80;
      this.group.add(x);
      return x;
    };

    // ---- single drops, in three nested boxes around the camera: many close by, fewer and coarser further out
    this.streaks = mesh(
      points(count, ...quads(1)),
      /* glsl */ `${V}
uniform vec3 uCamVel; out vec2 vP; flat out vec4 vC; flat out vec2 vB;
void main() {
  float ring = aR.w; bool near = ring < 0.38, mid = ring < 0.78; vec3 box = near ? vec3(7.0, 7.0, 7.0) : mid ? vec3(20.0, 16.0, 20.0) : vec3(52.0, 30.0, 52.0);
  float big = fract(aR.w * 31.7), speed = 7.0 + 3.6 * big; vec3 vel = vec3(uWind.x, -speed, uWind.y);
  vec3 p = aR.xyz * box + vec3(uDrift.x, -speed * uTime, uDrift.y); p = mod(p - uCam + box * 0.5, box) - box * 0.5 + uCam;
  if (step(fract(aR.w * 913.7), saturate(uRain * 0.95 + 0.02)) * step(topHeight(p.xz), p.y + 0.15) < 0.5) { gl_Position = GONE; return; }
  vec3 rel = vel - uCamVel, dir = normalize(rel), toC = uCam - p; float d = length(toC); vec3 vd = -toC / d, side = normalize(cross(dir, toC));
  float len = length(rel) * (0.012 + 0.008 * big) * (near ? 1.0 : mid ? 1.4 : 2.2);
  // never thinner than a pixel, or streaks break up into dashes: widen them and fade by the same factor instead
  float real = 0.00075 + 0.0010 * big, pix = d * uPixel * 0.60, wid = max(real, pix), thin = min(1.0, real * 2.2 / pix);
  vC = vec4(dropLight(p, vd, power(p)), thin * (near ? 0.62 : mid ? 0.80 : 1.0) * smoothstep(0.22, 0.9, d) * exp(-fogDepth(uCam, vd, d))); vP = position.xy; vB = vec2(len * 55.0, aR.x * 6.28);
  gl_Position = projectionMatrix * viewMatrix * vec4(p + dir * (position.y - 0.5) * len + side * position.x * wid, 1.0);
}`,
      /* glsl */ `
in vec2 vP; flat in vec4 vC; flat in vec2 vB; out vec4 fragColor;
void main() {
  // a falling drop wobbles, so its streak is beaded; the middle is bright, the rim dark
  float x = 1.0 - vP.x * vP.x, along = smoothstep(0.0, 0.25, vP.y) * (1.0 - smoothstep(0.62, 1.0, vP.y)), bead = 0.78 + 0.22 * sin(vP.y * vB.x + vB.y);
  float a = x * along * bead * vC.a; fragColor = vec4(sane(vC.rgb * 1.5), saturate(a * 0.55));
}`,
    );

    // ---- veils of rain further away: three cylinders of streaks around the camera
    const cyl = new THREE.CylinderGeometry(1, 1, 5, 48, 6, true);
    cyl.deleteAttribute('normal');
    cyl.deleteAttribute('uv');
    const veil = new THREE.InstancedBufferGeometry();
    veil.setAttribute('position', cyl.attributes.position);
    veil.setIndex(cyl.index);
    veil.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array([10, 0.13, 0.55, 0, 21, 0.41, 0.8, 0, 42, 0.77, 1, 0]), 4));
    veil.instanceCount = 3;
    this.veils = mesh(
      veil,
      /* glsl */ `${V}
out vec3 vW; out vec3 vC; out vec2 vUv; out float vA;
void main() {
  float R = aR.x; vec3 w = uCam + position * R; vec3 vd = normalize(position), tan_ = normalize(vec3(-position.z, 0.0, position.x));
  float ang = atan(position.z, position.x) * 0.15915494, h = position.y * R, lean = dot(vec3(uWind.x, 0.0, uWind.y), tan_) / 8.6;
  vUv = vec2(ang * R * 0.62 + aR.y - h * lean * 0.10, (h + uTime * 8.6) * 0.11 / aR.z + aR.y * 7.0);
  vW = w; vC = dropLight(w, vd, power(w)); vA = exp(-fogDepth(uCam, vd, R) * 1.2) * (1.0 - smoothstep(0.55, 1.0, abs(vd.y)));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
      /* glsl */ `${GLSL_UNIFORMS}
in vec3 vW; in vec3 vC; in vec2 vUv; in float vA; out vec4 fragColor; uniform sampler2D tSheet;
void main() {
  float open = step(textureLod(uHeight, (vW.xz - uHeightXf.xy) * uHeightXf.z, 0.0).r, vW.y + 0.2), s = texture(tSheet, vUv).r; if (open * s < 0.02) discard;
  fragColor = vec4(sane(vC * 1.25), saturate(s * vA * uRain * 0.26));
}`,
      { tSheet: U(sheetTexture()) },
    );

    // ---- splashes: a little crown and six droplets thrown out on real parabolas
    this.splashes = mesh(
      points(Math.round(count * SPLASH), ...quads(7)),
      /* glsl */ `${V}
out vec2 vP; flat out vec4 vC; flat out float vCrown;
void main() {
  float life = 0.24 + 0.12 * aR.z, t = uTime / life + aR.w * 91.0, n = floor(t), f = t - n; vec2 h = hash22(vec2(n * 0.731 + aR.x * 517.0, aR.y * 311.0 + n * 0.17));
  float R = mix(3.2, 11.0, step(0.42, aR.z)); vec2 xz = around(h, 3.0 * R); float y = topHeight(xz); vec3 p = vec3(xz.x, y + 0.006, xz.y), toC = uCam - p; float d = length(toC);
  if (aR.w > saturate(uRain * 0.95) || y > uCam.y + 1.0 || y < 1.0 || d > 24.0) { gl_Position = GONE; return; }
  float big = 0.55 + 0.75 * fract(aR.x * 7.7), i = position.z; vec3 w, side = normalize(cross(vec3(0.0, 1.0, 0.0), toC)); float size, a;
  if (i < 0.5) { // crown
    float open = 0.35 + 0.65 * f, hgt = 0.020 * big * sin(min(f * 1.8, 1.0) * PI); size = 0.013 * big * open; w = p + side * position.x * size + vec3(0.0, position.y * hgt, 0.0); a = (1.0 - f) * 0.5 * step(f, 0.58); vCrown = 1.0;
  } else {
    float an = (i + h.x) * 1.0472 + aR.y * 6.28, vo = (0.35 + 0.55 * fract(i * 0.37 + aR.x)) * big, vu = (0.75 + 0.75 * fract(i * 0.71 + aR.y)) * big, s = f * life;
    vec3 v = vec3(cos(an) * vo, vu - 9.8 * s, sin(an) * vo); vec3 q = p + vec3(cos(an) * vo * s, vu * s - 4.9 * s * s, sin(an) * vo * s); if (q.y < p.y) { gl_Position = GONE; return; }
    float r = (0.0011 + 0.0011 * fract(i * 0.53 + aR.z)) * big, pix = d * uPixel * 0.6; size = max(r, pix); a = min(1.0, r * 2.0 / pix) * 0.95;
    vec3 dir = normalize(v), sd = normalize(cross(dir, toC)); w = q + dir * (position.y - 0.5) * (size * 2.0 + length(v) * 0.0055) + sd * position.x * size; vCrown = 0.0;
  }
  vC = vec4(dropLight(p + vec3(0.0, 0.05, 0.0), -toC / d, power(p)), a * exp(-d * 0.05)); vP = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
      /* glsl */ `
in vec2 vP; flat in vec4 vC; flat in float vCrown; out vec4 fragColor;
void main() {
  float a = vCrown > 0.5 ? exp(-pow((abs(vP.x) - 0.72) * 5.0, 2.0)) * (1.0 - vP.y) + 0.35 * (1.0 - vP.x * vP.x) * exp(-vP.y * 5.0) : saturate(1.35 - dot(vP * vec2(1.0, 2.0) - vec2(0.0, 1.0), vP * vec2(1.0, 2.0) - vec2(0.0, 1.0)) * 1.35);
  fragColor = vec4(sane(vC.rgb * 1.6), saturate(vC.a * saturate(a)));
}`,
    );

    // ---- hail: falls, takes two shrinking bounces, lies still, melts
    const ico = ball();
    this.hail = mesh(
      points(Math.round(count * HAIL), ico.points, ico.index),
      /* glsl */ `${V}
out vec3 vN; flat out vec4 vC;
void main() {
  float life = 1.5 + aR.z, t = uTime / life + aR.w * 57.0, n = floor(t), f = (t - n) * life; vec2 h = hash22(vec2(n * 0.37 + aR.x * 131.0, aR.y * 77.0 + n * 0.71));
  float R = mix(4.0, 15.0, step(0.5, aR.z)); vec2 xz = around(h, 3.0 * R); float tf = 0.62, vy = 17.0, y0 = topHeight(xz), b1 = 0.24, b2 = 0.13; vec3 p, v = vec3(uWind.x, -vy, uWind.y); vec2 g = (hash22(h * 91.0) - 0.5) * 1.6;
  if (f < tf) p = vec3(xz - uWind * (tf - f), y0 + vy * (tf - f)).xzy;
  else { float k = f - tf, y = k < b1 ? 14.4 * k * (b1 - k) : k < b1 + b2 ? 14.4 * (k - b1) * (b1 + b2 - k) : 0.0; vec2 q = xz + g * min(k, b1 + b2) * 1.4; p = vec3(q.x, y0 + 0.006 + y, q.y); }
  vec3 toC = uCam - p; float d = length(toC), s = (0.0045 + 0.0045 * aR.x) * (1.0 - smoothstep(life - 0.3, life, f)) * (1.0 + d * 0.035);
  if (aR.w > saturate(uHail) || y0 < 1.0 || d > 36.0 || topHeight(p.xz) > p.y + 0.3) { gl_Position = GONE; return; }
  vec3 k = position * s; if (f < tf) { vec3 dv = normalize(v); k += dv * dot(position, dv) * (0.055 + s); } // blurred while falling
  vC = vec4(dropLight(p, -toC / d, power(p)) * 0.8 + ambient(vec3(0.0, 1.0, 0.0)) * 1.6, (f < tf ? 0.55 : 0.95) * exp(-d * 0.03)); vN = position; gl_Position = projectionMatrix * viewMatrix * vec4(p + k, 1.0);
}`,
      /* glsl */ `
in vec3 vN; flat in vec4 vC; out vec4 fragColor;
void main() { vec3 n = normalize(vN); fragColor = vec4(vC.rgb * (0.7 + 0.5 * n.y) * vec3(0.93, 0.98, 1.04), vC.a); }`,
    );
  }

  /** How many drops are drawn, as part of the quality settings; the rest wait. */
  setDrops(n) {
    const some = (m, share) => {
      m.geometry.instanceCount = Math.min(m.geometry.attributes.aR.count, Math.round(n * share));
    };
    some(this.streaks, 1);
    some(this.splashes, SPLASH);
    some(this.hail, HAIL);
  }

  update(weather, vel, pixel) {
    this.uPixel.value = pixel;
    this.uCamVel.value.set(vel.x, vel.y, vel.z);
    const wet = weather.rain > 0.02;
    this.streaks.visible = this.splashes.visible = this.veils.visible = wet;
    this.hail.visible = weather.hail > 0.02;
  }
}
