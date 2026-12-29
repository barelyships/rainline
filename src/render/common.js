// Uniforms and GLSL shared by everything that is drawn, so rain, roofs, hands and sky agree about the light.
import * as THREE from 'three';
import { GRID, VOL } from '../world/light-layout.js';

export const U = (value) => ({ value });
/** The lamp cells of world/light-layout.js as GLSL. Never write these numbers into a shader by hand: when the world grows, every lamp moves. */
export const GRID_MIN = `vec3(${GRID.min.map((v) => v.toFixed(1)).join(', ')})`,
  GRID_N = `ivec3(${GRID.n.join(', ')})`;
export const LANTERNS = 6;
/** Lights that move: 0 and 1 follow the trains, 2 is the tether. Each is a glowing line from A to B, so a passing train lights a whole street. */
export const MOVING = 3;

/** Global uniforms. Materials reference these objects directly; the renderer updates the values once per frame. */
export const G = {
  uTime: U(0),
  uCam: U(new THREE.Vector3()),
  uRes: U(new THREE.Vector2(1, 1)),
  // weather
  uRain: U(0.6),
  uHail: U(0),
  uWet: U(1),
  uPuddle: U(0.75),
  uHailCover: U(0),
  uWind: U(new THREE.Vector2(2, 1)),
  uDrift: U(new THREE.Vector2()), // how far the wind has carried everything so far, in metres. Never multiply uWind by the time: a gust would throw the whole sky about
  uFlash: U(0),
  uFlashDir: U(new THREE.Vector3(0, 0.4, -1)),
  // light. "Sun" is whatever shines from the sky: the moon down here, the real sun above the clouds
  uSunDir: U(new THREE.Vector3(0.4, 0.6, 0.3)),
  uSunCol: U(new THREE.Vector3()),
  uZen: U(new THREE.Vector3()),
  uHor: U(new THREE.Vector3()),
  uWarm: U(new THREE.Vector3()),
  uGnd: U(new THREE.Vector3()),
  uWarmDir: U(new THREE.Vector2(-0.8, 0.6)),
  uGlow: U(0.6),
  uSkyP: U(new THREE.Vector4(0.8, 0.2, 0, 0)), // cloud cover, darkness, above the clouds 0..1, spare
  uFog: U(new THREE.Vector4(0.0016, 0.03, 30, 0.0012)), // mist density, mist falloff per metre, mist reference height, uniform haze
  uCloud: U(new THREE.Vector4(235, 285, 0.055, 0)), // cloud slab bottom, top, density
  // lanterns: xyz position, w = radius of the lit area right now
  uBeacon: U(Array.from({ length: LANTERNS }, () => new THREE.Vector4(0, -999, 0, 0))),
  uCrown: U(Array.from({ length: 6 }, () => new THREE.Vector4(9e3, 0, 9e3, 0))), // two skyscrapers in each: x, z, and 4096 added to x once the crown is lit
  uBeaconCol: U(Array.from({ length: LANTERNS }, () => new THREE.Vector3(1, 0.7, 0.4))),
  uWave: U(new Float32Array(LANTERNS)), // brightness of each expanding front
  uHint: U(0), // runner vision 0..1
  uMoveA: U(Array.from({ length: MOVING }, () => new THREE.Vector4())), // one end, reach in metres
  uMoveB: U(Array.from({ length: MOVING }, () => new THREE.Vector4())), // the other end, brightness (0 = off)
  uMoveC: U(Array.from({ length: MOVING }, () => new THREE.Vector3(1, 0.8, 0.6))),
  // textures
  // (many devices allow 16 textures per shader, and phones about 224 uniform vectors: things are packed together to stay well below)
  uNoise: U(null),
  uWater: U(null),
  uSky: U(null),
  uSigns: U(null), // uWater: layer 0 = rain rings, layer 1 = beads and hailstones
  uVol: U(null), // bounce light, three blocks stacked in y: always on, needs power, direction
  uLightData: U(null),
  uLightGrid: U(null),
  uLightShadow: U(null),
  uLightShadowH: U(1),
  uMatAlb: U(null),
  uMatSrf: U(null),
  uTableY: U(0), // tables of signs, materials and facades start at this row of uLightData
  uVolD: U(null),
  uTile: U(new Float32Array(32).fill(2)),
  uProps: U(Array.from({ length: 32 }, () => new THREE.Vector3(0, 0.6, 0.6))), // the same facts as plain uniforms, for small shaders
  uEnv: U(null),
  uVolMin: U(new THREE.Vector3(...VOL.min)),
  uVolInv: U(new THREE.Vector3(...VOL.size.map((v) => 1 / v))),
  uHeight: U(null),
  uHeightXf: U(new THREE.Vector4(0, 0, 1, 0)),
  uShadow: U(null),
  uShadowM: U(new THREE.Matrix4()),
  uShadowK: U(new THREE.Vector4(1, 0.0015, 1 / 2048, 0)), // strength, bias, texel, softness
  uRefl: U(null),
  uReflM: U(new THREE.Matrix4()),
  uReflK: U(new THREE.Vector4(1, 0, 5, 24)), // enabled, plane height, max mip, proxy distance
};

export const GLSL_HEAD = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler3D;
precision highp usampler3D;
precision highp sampler2DArray;
precision highp sampler2DShadow;
#define saturate(x) clamp(x, 0.0, 1.0)
#define PI 3.14159265
// Graphics cards answer pow(-1e-8, 5.0), sqrt(-1e-8) and normalize(vec3(0)) with "not a number", and one such pixel is enough: glow and reflections
// spread it into a black box. So these three cannot fail here, and sane() keeps whatever else goes wrong out of the picture. The order of the
// arguments matters: max(0, nan) is 0, max(nan, 0) is not.
vec2 unit(vec2 v) { return v * inversesqrt(max(dot(v, v), 1e-24)); }
vec3 unit(vec3 v) { return v * inversesqrt(max(dot(v, v), 1e-24)); }
vec4 unit(vec4 v) { return v * inversesqrt(max(dot(v, v), 1e-24)); }
vec3 sane(vec3 c) { return min(vec3(400.0), max(vec3(0.0), c)); }
vec4 sane(vec4 c) { return min(vec4(400.0), max(vec4(0.0), c)); }
#define normalize(v) unit(v)
#define pow(a, b) pow(max(a, 0.0), b)
#define sqrt(a) sqrt(max(a, 0.0))
`;

const DECL = {
  uTime: 'float',
  uCam: 'vec3',
  uRes: 'vec2',
  uRain: 'float',
  uHail: 'float',
  uWet: 'float',
  uPuddle: 'float',
  uHailCover: 'float',
  uWind: 'vec2',
  uDrift: 'vec2',
  uFlash: 'float',
  uFlashDir: 'vec3',
  uSunDir: 'vec3',
  uSunCol: 'vec3',
  uZen: 'vec3',
  uHor: 'vec3',
  uWarm: 'vec3',
  uGnd: 'vec3',
  uWarmDir: 'vec2',
  uGlow: 'float',
  uSkyP: 'vec4',
  uFog: 'vec4',
  uCloud: 'vec4',
  uHint: 'float',
  uNoise: 'sampler2D',
  uWater: 'sampler2DArray',
  uSky: 'sampler2D',
  uSigns: 'sampler2D',
  uVol: 'sampler3D',
  uVolD: 'sampler3D',
  uTableY: 'int',
  uLightData: 'sampler2D',
  uLightGrid: 'usampler3D',
  uLightShadow: 'sampler2D',
  uLightShadowH: 'float',
  uMatAlb: 'sampler2DArray',
  uMatSrf: 'sampler2DArray',
  uEnv: 'samplerCube',
  uVolMin: 'vec3',
  uVolInv: 'vec3',
  uHeight: 'sampler2D',
  uHeightXf: 'vec4',
  uShadow: 'sampler2DShadow',
  uShadowM: 'mat4',
  uShadowK: 'vec4',
  uRefl: 'sampler2D',
  uReflM: 'mat4',
  uReflK: 'vec4',
};
export const GLSL_UNIFORMS =
  Object.entries(DECL)
    .map(([n, t]) => `uniform ${t} ${n};`)
    .join('\n') +
  `
uniform vec4 uBeacon[${LANTERNS}];
uniform vec4 uCrown[6];
uniform vec3 uBeaconCol[${LANTERNS}];
uniform float uWave[${LANTERNS}];
uniform float uTile[32];
uniform vec3 uProps[32];
uniform vec4 uMoveA[${MOVING}];
uniform vec4 uMoveB[${MOVING}];
uniform vec3 uMoveC[${MOVING}];
`;

/** Sky lookup, lantern power, light volume, rain cover and fog. Usable in vertex and fragment shaders. */
export const GLSL_WORLD = /* glsl */ `
vec2 skyUV(vec3 d) { return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5); }
vec3 sky(vec3 d, float lod) { return textureLod(uSky, skyUV(d), lod).rgb; }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }

/** How much of the city's power reaches this point: 0 before its lantern is lit, 1 once the wave has passed. The upper half of a skyscraper has its own switch, on the roof. */
float power(vec3 p) {
  if (p.y > 150.0) for (int i = 0; i < 6; i++) {
    vec4 q = uCrown[i]; vec2 on = step(vec2(2000.0), q.xz), x = q.xz - on * 4096.0; vec4 d = abs(p.xzxz - vec4(x.x, q.y, x.y, q.w));
    if (max(d.x, d.y) < 17.0) return on.x; if (max(d.z, d.w) < 17.0) return on.y;
  }
  float m = 0.0;
  for (int i = 0; i < ${LANTERNS}; i++) { vec4 b = uBeacon[i]; m = max(m, smoothstep(0.0, 16.0, b.w - distance(p.xz, b.xz))); }
  return m;
}
/** The bright front of a lantern's wave as it rolls over the roofs. */
vec3 waveLight(vec3 p) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${LANTERNS}; i++) if (uWave[i] > 0.001) {
    float d = distance(p.xz, uBeacon[i].xz) - uBeacon[i].w;
    c += uBeaconCol[i] * uWave[i] * (exp(-d * d * 0.02) + 0.35 * exp(-abs(d) * 0.05) * step(d, 0.0));
  }
  return c;
}
/** Light from the moving lines. n = surface normal, or vec3(0) for drops and mist, which catch it from every side. */
vec3 movingLight(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MOVING}; i++) if (uMoveB[i].w > 0.001) {
    vec3 a = uMoveA[i].xyz, ab = uMoveB[i].xyz - a, L = a + ab * saturate(dot(p - a, ab) / max(dot(ab, ab), 1e-4)) - p; float d2 = dot(L, L), r = uMoveA[i].w;
    if (d2 < r * r) { float q = d2 / (r * r), f = 1.0 - q * q; sum += uMoveC[i] * uMoveB[i].w * f * f / (d2 + 1.5) * (dot(n, n) < 0.5 ? 0.6 : saturate(dot(n, L) / sqrt(d2 + 1e-4) * 0.85 + 0.15)); }
  }
  return sum;
}
vec3 volUV(vec3 p) { return (p - uVolMin) * uVolInv; }
/** Block 0, 1 or 2 of the stacked volume; stays half a voxel away from its neighbours. */
vec3 volBlock(vec3 u, float k) { return vec3(u.x, (k + clamp(u.y, 0.0114, 0.9886)) / 3.0, u.z); }
/** Row 0: sign rectangles. 1: sign facts. 2: materials (0-31) and facades (64-127). */
vec4 table(int x, int row) { return texelFetch(uLightData, ivec2(x, uTableY + row), 0); }
/** A pass that shades one spot sets this once, so that several light lookups around it do not each loop over the lanterns again. */
float gPower = -1.0;
vec3 decodeLight(vec3 v) { return (exp2(v * 10.0) - 1.0) * 0.02; }
/** Bounced light. rgb: what lamps and windows throw around here, a: how much sky it can see. */
vec4 bakedLight(vec3 p) {
  vec3 u = volUV(p);
  vec4 a = textureLod(uVol, volBlock(u, 0.0), 0.0);
  vec3 b = textureLod(uVol, volBlock(u, 1.0), 0.0).rgb;
  return vec4(decodeLight(a.rgb) + decodeLight(b) * (gPower < 0.0 ? power(p) : gPower), a.a);
}
/** The same, for a surface: light arrives from somewhere, so faces turned away from the lamp stay dark. */
vec4 bakedLightOn(vec3 p, vec3 n) {
  vec4 l = bakedLight(p); vec3 d = textureLod(uVol, volBlock(volUV(p), 2.0), 0.0).rgb * 2.0 - 1.0;
  float k = length(d); l.rgb *= mix(1.0, saturate(dot(n, d / max(k, 1e-3)) * 0.5 + 0.5) * 1.5, saturate(k * 1.2));
  return l;
}
float topHeight(vec2 xz) { return textureLod(uHeight, (xz - uHeightXf.xy) * uHeightXf.z, 0.0).r; }
/** 1 out in the rain, 0 under a roof. */
float exposure3(vec3 p) {
  float e = 0.0;
  e += step(topHeight(p.xz + vec2(0.35, 0.1)), p.y + 0.45);
  e += step(topHeight(p.xz + vec2(-0.1, 0.35)), p.y + 0.45);
  e += step(topHeight(p.xz + vec2(-0.3, -0.25)), p.y + 0.45);
  return e / 3.0;
}
/** Light from the whole sky arriving at a surface with normal n: cloud ceiling above, the glow of the centre to one side, wet streets below. */
vec3 ambient(vec3 n) {
  vec3 side = mix(uHor, uWarm, saturate(dot(n.xz, uWarmDir) * 0.6 + 0.15) * 0.6);
  vec3 c = n.y > 0.0 ? mix(side, uZen * 1.6 + uHor * 0.75, n.y) : mix(side, uGnd, -n.y);
  float k = mix(1.0 - uSkyP.y * 0.45, 1.0, uSkyP.z);
  return c * k + uFlash * vec3(0.7, 0.82, 1.0) * (0.12 + 0.75 * saturate(dot(n, uFlashDir)));
}
/** Optical depth of haze, street mist and the cloud slab along a ray of length L. */
float fogDepth(vec3 o, vec3 d, float L) {
  float k = uFog.y, a = uFog.x * exp(-clamp((o.y - uFog.z) * k, -6.0, 40.0)), s = d.y * k;
  float mist = a * (abs(s) > 1e-4 ? (1.0 - exp(-clamp(L * s, -30.0, 30.0))) / s : L);
  float t0 = 0.0, t1 = 0.0;
  if (abs(d.y) > 1e-4) {
    float ta = (uCloud.x - o.y) / d.y, tb = (uCloud.y - o.y) / d.y;
    t0 = clamp(min(ta, tb), 0.0, L); t1 = clamp(max(ta, tb), 0.0, L);
  } else if (o.y > uCloud.x && o.y < uCloud.y) t1 = L;
  float haze = uFog.w * (1.0 - uSkyP.z * 0.85);
  return min(mist, 30.0) + haze * L + uCloud.z * (t1 - t0);
}
vec3 fogColor(vec3 d) {
  return sky(normalize(vec3(d.x, max(d.y, 0.03) + 0.02, d.z)), 3.5);
}
vec3 applyFog(vec3 c, vec3 p) {
  vec3 d = p - uCam; float L = length(d); d /= max(L, 1e-4);
  float f = 1.0 - exp(-fogDepth(uCam, d, L));
  // mist over the flooded streets glows with the light of the windows around it, in drifting patches; more so where the city has power again
  vec3 street = vec3(0.0);
  if (d.y < -0.02 && uSkyP.z < 0.99) {
    float on = gPower < 0.0 ? power(p) : gPower, patchy = textureLod(uNoise, p.xz * 0.0045 + uDrift * 0.0006, 0.0).r;
    street = (uWarm * vec3(1.2, 0.95, 0.75) * (0.05 + 0.16 * on) + bakedLight(p + vec3(0.0, 5.0, 0.0)).rgb * 0.8) * (0.35 + 1.3 * patchy) * saturate(-d.y * 1.6) * exp(-max(p.y, 0.0) * 0.022) * (1.0 - uSkyP.z);
  }
  return mix(c, fogColor(d) + street, f);
}
`;

/**
 * Direct light from nearby lamps. LAMPS = how many of the eight candidates per cell are evaluated.
 * Returns diffuse irradiance; spec collects the highlights they leave on damp surfaces.
 */
export const GLSL_LAMPS = /* glsl */ `
float lampShadow(float tile, vec3 v, float d) {
  v /= abs(v.x) + abs(v.y) + abs(v.z);
  vec2 o = v.y >= 0.0 ? v.xz : (1.0 - abs(v.zx)) * vec2(v.x >= 0.0 ? 1.0 : -1.0, v.z >= 0.0 ? 1.0 : -1.0);
  vec2 org = vec2(mod(tile, 42.0), floor(tile / 42.0)) * 48.0, m = textureLod(uLightShadow, (org + 1.0 + (o * 0.5 + 0.5) * 46.0) / vec2(2016.0, uLightShadowH), 0.0).rg;
  float dd = d - m.x - 0.012; if (dd <= 0.0) return 1.0;
  float var = max(m.y - m.x * m.x, 0.00012);
  return smoothstep(0.22, 1.0, var / (var + dd * dd));
}
#if LAMPS > 0
vec3 lamps(vec3 p, vec3 n, vec3 ng, vec3 v, float rough, float pw, out vec3 spec) {
  vec3 sum = vec3(0.0); spec = vec3(0.0);
  ivec3 c = ivec3(floor((p + ng * 0.05 - ${GRID_MIN}) / 8.0));
  if (any(lessThan(c, ivec3(0))) || any(greaterThanEqual(c, ${GRID_N}))) return sum;
  float a2 = max(rough * rough, 0.02); a2 *= a2;
  for (int s = 0; s < (LAMPS + 3) / 4; s++) {
    uvec4 ids = texelFetch(uLightGrid, ivec3(c.x * 2 + s, c.y, c.z), 0);
    for (int k = 0; k < 4; k++) {
      int i = int(ids[k]) - 1; if (i < 0) return sum;
      ivec2 t = ivec2((i & 127) * 4, i >> 7);
      vec4 A = texelFetch(uLightData, t, 0); vec3 L = A.xyz - p; float d2 = dot(L, L);
      if (d2 >= A.w * A.w) continue;
      float d = sqrt(d2); L /= d; float nl = dot(n, L); if (nl <= 0.0 || dot(ng, L) < -0.02) continue;
      vec4 B = texelFetch(uLightData, t + ivec2(1, 0), 0), C = texelFetch(uLightData, t + ivec2(2, 0), 0), D = texelFetch(uLightData, t + ivec2(3, 0), 0);
      float q = d2 / (A.w * A.w), f = 1.0 - q * q; f = f * f / (d2 + 0.10);
      f *= smoothstep(C.w, D.y, dot(-L, C.xyz)) * (B.w > 0.5 ? pw : 1.0);
      if (f < 0.0004) continue;
      if (D.x >= 0.0) f *= lampShadow(D.x, -L, d / A.w);
      sum += B.rgb * (f * nl);
      vec3 h = normalize(L + v); float nh = saturate(dot(n, h)), dd = nh * nh * (a2 - 1.0) + 1.0;
      spec += B.rgb * (f * nl * min(a2 / (PI * dd * dd), 60.0));
    }
  }
  return sum;
}
#endif
/** Lamp light at a point in the air, for rain, splashes and mist. */
vec3 lampsAir(vec3 p, float pw) {
  vec3 sum = vec3(0.0); ivec3 c = ivec3(floor((p - ${GRID_MIN}) / 8.0));
  if (any(lessThan(c, ivec3(0))) || any(greaterThanEqual(c, ${GRID_N}))) return sum;
  uvec4 ids = texelFetch(uLightGrid, ivec3(c.x * 2, c.y, c.z), 0);
  for (int k = 0; k < 4; k++) {
    int i = int(ids[k]) - 1; if (i < 0) break;
    ivec2 t = ivec2((i & 127) * 4, i >> 7); vec4 A = texelFetch(uLightData, t, 0); vec3 L = A.xyz - p; float d2 = dot(L, L); if (d2 >= A.w * A.w) continue;
    vec4 B = texelFetch(uLightData, t + ivec2(1, 0), 0), C = texelFetch(uLightData, t + ivec2(2, 0), 0), D = texelFetch(uLightData, t + ivec2(3, 0), 0);
    float d = sqrt(d2), q = d2 / (A.w * A.w), f = (1.0 - q * q); f = f * f / (d2 + 0.35) * smoothstep(C.w, D.y, dot(-L / d, C.xyz)) * (B.w > 0.5 ? pw : 1.0);
    if (D.x >= 0.0) f *= lampShadow(D.x, -L / d, d / A.w);
    sum += B.rgb * f * D.z;
  }
  return sum;
}
`;

/** Sun shadow with a small rotated disc of taps; softness grows under cloud. */
export const GLSL_SHADOW = /* glsl */ `
float sunShadow(vec3 p, vec3 n, float noise) {
  if (uShadowK.x < 0.001) return 1.0;
  vec4 q = uShadowM * vec4(p + n * 0.12, 1.0);
  vec3 s = q.xyz * 0.5 + 0.5;
  if (any(greaterThan(abs(q.xyz), vec3(0.999)))) return 1.0;
  float a = noise * 6.2831853, r = uShadowK.z * (1.0 + uShadowK.w * 6.0), sum = 0.0;
  mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  const vec2 D[6] = vec2[6](vec2(-0.33, 0.94), vec2(0.86, 0.51), vec2(-0.91, -0.2), vec2(0.2, -0.86), vec2(0.35, 0.18), vec2(-0.3, 0.1));
  for (int i = 0; i < 6; i++) sum += texture(uShadow, vec3(s.xy + m * D[i] * r, s.z - uShadowK.y));
  return mix(1.0, sum / 6.0, uShadowK.x);
}
`;

/** Rain rings on standing water, after Lagarde's "water drop" trick: four offset layers fade in with rain intensity. */
export const GLSL_RIPPLE = /* glsl */ `
vec2 rippleLayer(vec2 uv, float t, float w) {
  vec4 r = texture(uWater, vec3(uv, 0.0));
  float f = fract(r.a + t), k = f - 1.0 + r.r;
  float amp = saturate(0.2 + w * 0.8 - f) * r.r * sin(clamp(k * 9.0, 0.0, 3.0) * PI);
  return (r.gb * 2.0 - 1.0) * amp;
}
vec2 ripples(vec2 xz, float rain) {
  vec4 w = saturate(rain * 3.2 - vec4(0.0, 0.7, 1.4, 2.1));
  vec2 n = rippleLayer(xz * 0.55, uTime * 1.05, w.x) * w.x;
  n += rippleLayer(xz * 0.62 + vec2(0.31, 0.73), uTime * 0.93 + 0.21, w.y) * w.y;
  n += rippleLayer(xz.yx * 0.71 + vec2(0.57, 0.12), uTime * 1.13 + 0.47, w.z) * w.z;
  n += rippleLayer(xz.yx * 0.83 + vec2(0.11, 0.91), uTime * 0.87 + 0.77, w.w) * w.w;
  return n;
}
`;

/** Screen-stable noise for dithering and jittered sampling. */
export const GLSL_IGN = /* glsl */ `
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export function uniformsOf(extra = {}) {
  return { ...G, ...extra };
}
