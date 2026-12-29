// What the arms are made of: a yellow raincoat, a knitted glove with bare fingertips, worn leather, brass and a glowing lens.
// Shapes are coarse, surfaces are not: stitches, knots, leather grain, nails and raindrops are computed per pixel from coordinates that
// stick to the cloth. Everything starts from the shared object material, so the arms are lit by the same lamps as the roofs.
import * as THREE from 'three';
import { objectMaterial } from '../render/object-material.js';
import { FOREARM, BENDS } from './hand-sleeve.js';

const f = (x) => {
  const s = String(+x.toFixed(6));
  return s.includes('.') ? s : s + '.0';
};

/** Shared by all four materials. Lengths are metres on the surface. */
const COMMON = /* glsl */ `
in vec3 vP; in vec3 vM; uniform mat4 uViewToWorld; uniform vec4 uLamp; uniform vec3 uLampOut; uniform vec3 uLampCol;
/** Bends the view-space normal by the slope of a height map drawn in surface coordinates. */
vec3 bump(vec3 n, vec2 uv, vec2 slope) {
  vec3 dx = dFdx(vP), dy = dFdy(vP), a = cross(dy, n), b = cross(n, dx); float det = dot(dx, a);
  vec3 g = (a * dot(slope, dFdx(uv)) + b * dot(slope, dFdy(uv))) / (abs(det) < 1e-12 ? 1e-12 : det); float l = length(g);
  return normalize(n - g * min(1.0, 1.6 / max(l, 1e-5)));
}
vec4 grain(vec2 uv, float size) { return texture(uNoise, uv / size); }
/** Slope of a noise channel mix, for wrinkles: size = metres per repeat, k = metres of height. */
vec2 rough2(vec2 uv, float size, vec4 mixer, float k) { float e = size / 160.0, c = dot(grain(uv, size), mixer); return vec2(dot(grain(uv + vec2(e, 0.0), size), mixer) - c, dot(grain(uv + vec2(0.0, e), size), mixer) - c) * k / e; }
/** Beads of rain, at most one per cell: slope of the drop, how much of a drop this is, and the light it gathers at its lower edge. */
vec4 beads(vec2 uv, float cell, float amount, vec2 down) {
  vec2 q = uv / cell, i = floor(q), h = hash22(i + cell * 9e3); float w = hash12(i * 1.7 + 3.1), life = fract(uTime * (0.03 + 0.05 * w) + h.x * 7.0);
  float r = mix(0.10, 0.40, w * w * w) * smoothstep(0.0, 0.3, life) * (1.0 - smoothstep(0.93, 1.0, life)) * step(h.y, amount);
  vec2 c = 0.5 + (hash22(i + 31.7) - 0.5) * (1.0 - 2.0 * r) * 0.9, d = q - i - c; d -= down * dot(d, down) * 0.18; float l = length(d) / max(r, 1e-3);
  if (r < 0.04 || l >= 1.0) return vec4(0.0);
  return vec4(-d / r * (0.35 + 0.75 * l), smoothstep(1.0, 0.75, l), smoothstep(-0.3, 1.0, dot(d / r, down)));
}
/** A sewn line: across = distance from it, along = position on it. x: bump slope across, y: thread here 0..1. */
vec2 stitch(float across, float along, float step_) { float t = abs(fract(along / step_) - 0.5), a = across / 0.00055; return vec2(-a * exp(-a * a) * 0.9 * smoothstep(0.40, 0.30, t), smoothstep(1.0, 0.6, abs(a)) * smoothstep(0.40, 0.32, t)); }
/** World-down in surface coordinates, so that water knows where to go. */
vec2 downhill(vec3 n, vec2 uv) {
  vec3 g = -vec3(uViewToWorld[0].y, uViewToWorld[1].y, uViewToWorld[2].y), dx = dFdx(vP), dy = dFdy(vP), a = cross(dy, n), b = cross(n, dx); float det = dot(dx, a); a /= det; b /= det;
  vec2 d = vec2(dot(a * dFdx(uv).x + b * dFdy(uv).x, g), dot(a * dFdx(uv).y + b * dFdy(uv).y, g)); return d / max(length(d), 1e-3);
}
/** Light from the lens on the glove: warm, close, and only on what faces it. */
vec3 gloveLight(vec3 n) { vec3 L = uLamp.xyz - vP; float d2 = dot(L, L); L /= sqrt(d2); return uLampCol * uLamp.w * saturate(dot(n, L)) * (0.25 + 0.75 * saturate(dot(-L, uLampOut) * 2.0 + 0.4)) / (d2 + 0.0009); }
`;
const VERT_OUT = 'out vec3 vP; out vec3 vM;',
  TO_VIEW = 'vP = (modelMatrix * vec4(p, 1.0)).xyz; vM = mat3(modelMatrix) * n;';
const START = 'vec3 n = normalize(vM); if (!gl_FrontFacing) n = -n; float damp_ = wet; wet = 0.0;';
const DONE = 'N = normalize(mat3(uViewToWorld) * n);';
/** The lens lights what is near it, eyes used to the dark make out a little more of their own hands than of the city, and a lamp at arm's length must not burn them out. */
const GLOW =
  'col += alb * ((1.0 - metal * 0.6) * gloveLight(n) * lit + ambient(N) * 0.7 * (1.0 - metal)); float hot = max(col.r, max(col.g, col.b)); col /= 1.0 + 0.30 * max(hot - 0.5, 0.0);';

const arms = (o, shared) => objectMaterial({ space: 'view', wet: 1, fog: false, ...o, uniforms: { ...shared, ...(o.uniforms || {}) } });

/** Rubberised cotton. The vertex shader bends the elbow, turns the cuff with the hand and lets the wind into the folds. */
export function raincoat(shared, uniforms) {
  return arms(
    {
      color: 0xffffff,
      rough: 0.55,
      sheen: 0.35,
      uniforms,
      vertHead: /* glsl */ `in vec3 positionB; in vec3 normalB; in vec4 cloth; in vec2 crease; uniform vec4 uArm; uniform vec4 uGust; out vec4 vCloth; out float vCrease; ${VERT_OUT}
void main_bend(inout vec3 p, inout vec3 n) {
  // uArm: elbow angle, turn of the cuff, blend between the two drapes | uGust: strength, phase, direction across the arm
  float a = cloth.z, h = smoothstep(${f(FOREARM - 0.075)}, ${f(FOREARM)}, a), t = smoothstep(${f(FOREARM)}, ${f(FOREARM + 0.075)}, a), w = uArm.y * (1.0 - smoothstep(0.0, ${f(FOREARM)}, a)); h -= t;
  p = mix(position, positionB, uArm.z); n = mix(normal, normalB, uArm.z);
  float free = smoothstep(0.012, 0.09, a) * step(cloth.w, 0.5), k = a * 62.0 - uGust.y, s = sin(k) + 0.55 * sin(k * 1.9 + cloth.x * 21.0 + 1.3);
  p += n * s * uGust.x * free; n = normalize(n - vec3(0.0, 0.0, cos(k) * 62.0 + 1.045 * cos(k * 1.9 + cloth.x * 21.0 + 1.3) * 62.0) * uGust.x * free * 0.8);
  mat2 R = mat2(cos(w), -sin(w), sin(w), cos(w)); p.xy = R * p.xy; n.xy = R * n.xy;
  float c = 1.0 - h - t + h * cos(uArm.x * 0.5) + t * cos(uArm.x), q = h * sin(uArm.x * 0.5) + t * sin(uArm.x);
  mat2 E = mat2(c, -q, q, c); p.z -= ${f(FOREARM)}; p.yz = E * p.yz; p.z += ${f(FOREARM)}; n.yz = E * n.yz;
}`,
      vert: `main_bend(p, n); vCloth = cloth; vCrease = mix(crease.x, crease.y, clamp(uArm.z, 0.0, 1.0)); ${TO_VIEW}`,
      fragHead: `in vec4 vCloth; in float vCrease; ${COMMON}`,
      frag: /* glsl */ `${START}
  vec2 uv = vCloth.xy; float part = floor(vCloth.w + 0.5), lit = 1.0, ridge = saturate(vCrease), valley = saturate(-vCrease * 1.4);
  if (part > 2.5) { alb = vec3(0.55, 0.54, 0.50); metal = 1.0; rough = 0.28; }
  else if (part > 0.5 && part < 1.5 && uv.y > 0.001) { alb = vec3(0.16, 0.135, 0.095) * (0.8 + 0.4 * grain(uv, 0.02).g) * exp(-uv.y * 60.0); rough = 0.9; damp_ *= 0.2; lit = exp(-uv.y * 60.0); }
  else {
    vec4 big = grain(uv, 0.21), fine = grain(uv + 0.37, 0.034);
    alb = vec3(0.720, 0.318, 0.014) * (0.90 + 0.20 * big.r);                                                   // deep yellow
    alb = mix(alb, vec3(0.74, 0.44, 0.10), ridge * 0.50 * smoothstep(0.40, 0.80, fine.r * 0.7 + big.g * 0.4)); // rubbed pale on the ridges
    float soot = smoothstep(0.55, 0.95, fine.g * 0.5 + big.g * 0.6); alb = mix(alb, vec3(0.20, 0.115, 0.030), saturate(valley * 0.42 + soot * 0.16 + (0.18 + soot) * 0.5 * exp(-uv.y / 0.006) * step(part, 0.5)));    // dirt settles in the valleys and at the hem
    vec2 sl = rough2(uv, 0.120, vec4(0.8, 0.2, 0.0, 0.0), 0.0022) + rough2(uv.yx + 0.2, 0.016, vec4(0.0, 1.0, 0.0, 0.0), 0.00010);
    if (part < 0.5) { // seams: twice around the cuff, twice along the arm where the sleeve is closed
      float seam = min(uv.x, 0.34558 - uv.x) * sign(0.17279 - uv.x); vec2 a = stitch(uv.y - 0.0275, uv.x, 0.0034), b = stitch(seam - 0.0035, uv.y, 0.0034), c = stitch(seam + 0.0035, uv.y, 0.0034);
      float fold = exp(-pow(abs(seam) / 0.0016, 2.0)); sl.y += a.x; sl.x += b.x + c.x - seam / 0.0016 * fold * 0.5; alb = mix(alb, vec3(0.62, 0.42, 0.10), max(a.y, max(b.y, c.y)) * 0.8);
      alb *= 1.0 - 0.45 * exp(-pow((uv.y - 0.0245) / 0.0009, 2.0));
    } else if (part > 1.5) { vec2 a = stitch(uv.y - 0.0092, uv.x, 0.0030), b = stitch(uv.y + 0.0092, uv.x, 0.0030); sl.y += a.x + b.x; alb = mix(alb, vec3(0.62, 0.42, 0.10), max(a.y, b.y) * 0.8); alb *= 0.94; }
    n = bump(n, uv, sl); rough = mix(0.52, 0.66, ridge) - 0.08 * fine.g; alb *= 1.0 - 0.30 * valley;
  }
  // rain: a thin film, and beads that sit on it
  rough = mix(rough, rough * 0.55, damp_); alb *= mix(1.0, 0.80, damp_ * (1.0 - metal));
  if (part < 0.5 || part > 1.5) {
    vec2 dn = downhill(n, uv); vec4 b1 = beads(uv, 0.0064, 0.50 * damp_ * (0.35 + 0.65 * uRain), dn), b2 = beads(uv + 0.011, 0.0029, 0.60 * damp_, dn), bd = b1.z > b2.z ? b1 : b2; float far = smoothstep(0.0022, 0.0009, length(fwidth(uv)));
    n = bump(n, uv, bd.xy * bd.z * far); rough = mix(rough, 0.07, bd.z * far); alb *= mix(1.0, 0.74 + 0.50 * bd.w, bd.z * far);
  }
  ${DONE}`,
      final: GLOW,
    },
    shared,
  );
}

/** The left hand: a dark knitted glove that ends at the first joints, and the cold fingers that come out of it. */
export function knitAndSkin(shared, bones, ends) {
  const m = arms(
    {
      color: 0xffffff,
      rough: 0.9,
      bones: 33,
      sheen: 0.9,
      vertHead: `in vec4 place; in vec4 cloth; out vec4 vPlace; out vec4 vCloth; ${VERT_OUT}`,
      vert: `vPlace = place; vCloth = cloth; ${TO_VIEW}`,
      fragHead: /* glsl */ `in vec4 vPlace; in vec4 vCloth; ${COMMON}
const float ENDS[5] = float[5](${ends.map(f)});
/** Height of stocking stitch, 0..1: two slanted strands per column. */
float knit(vec2 p) { float x = abs(fract(p.x) * 2.0 - 1.0), a = 1.0 - (2.0 * x - 1.0) * (2.0 * x - 1.0), y = fract(p.y + 0.8 * x) * 2.0 - 1.0; return sqrt(max(a, 0.0)) * (0.30 + 0.70 * sqrt(max(1.0 - y * y, 0.0))); }`,
      frag: /* glsl */ `${START}
  vec2 uv = vCloth.xy; float j = vPlace.x, side = vPlace.y, up = vPlace.z, open_ = vPlace.w, lit = 1.0, px = length(fwidth(uv));
  int f = int(vCloth.w + 0.5); float past = vCloth.z - ENDS[f] + 0.0003 * sin(uv.x * 1745.0), skin = smoothstep(-0.0002, 0.0003, past);
  if (skin < 0.999) { // wool
    vec2 S = vec2(0.0036, 0.0030), q = uv / S; float rib = max(smoothstep(-0.0075, -0.0066, past), smoothstep(0.022, 0.012, uv.y) * step(j, 0.0)), detail = smoothstep(0.0022, 0.0009, px), e = 0.05;
    float h = knit(q), hx = knit(q + vec2(e, 0.0)), hy = knit(q + vec2(0.0, e)); vec2 sl = vec2(hx - h, hy - h) / e / S * 0.00075;
    float r = uv.y / 0.0032; if (f > 0 && past > -0.0075 || f == 0 && past > -0.0075) { h = mix(h, 0.5 + 0.5 * cos(r * 6.2832), rib); sl = mix(sl, vec2(sl.x * 0.4, -sin(r * 6.2832) * 0.95), rib); } else { float c = uv.x / 0.0052; h = mix(h, 0.5 + 0.5 * cos(c * 6.2832), rib * 0.8); sl = mix(sl, vec2(-sin(c * 6.2832) * 0.8, sl.y * 0.5), rib); }
    float roll = saturate((past + 0.0024) / 0.0024); sl.y -= roll * roll * 1.5 * (1.0 - skin);
    vec4 yarn = grain(uv, 0.045); alb = mix(vec3(0.036, 0.042, 0.050), vec3(0.078, 0.084, 0.092), yarn.g) * mix(0.42, 1.25, mix(0.6, h, detail)); // charcoal, flecked
    n = bump(n, uv, sl * detail); rough = 0.88; alb *= mix(1.0, 0.75, damp_);
    vec4 b = beads(uv, 0.0021, 0.55 * damp_, vec2(0.0, 1.0)); n = bump(n, uv, b.xy * b.z * detail * 0.8); rough = mix(rough, 0.15, b.z * detail * 0.7); // drops caught in the fuzz
  }
  if (skin > 0.001) {
    vec4 g = grain(uv, 0.050), pores = grain(uv, 0.0065); float knuckle = exp(-pow((j - 1.0) * 5.5, 2.0)) + exp(-pow((j - 2.0) * 6.0, 2.0)), tip = smoothstep(2.3, 3.1, j);
    vec3 s = mix(vec3(0.440, 0.245, 0.160), vec3(0.395, 0.180, 0.118), saturate(knuckle * 0.55 + tip * 0.65 + (g.r - 0.5) * 0.7)); s *= 0.94 + 0.12 * pores.g; // cold hands: red knuckles and tips
    vec2 sl = rough2(uv, 0.011, vec4(0.0, 1.0, 0.0, 0.0), 0.00012);
    float back = smoothstep(0.1, 0.7, up), wr = 0.0; for (float k = -2.0; k < 2.5; k += 1.0) { float d1 = (j - 1.0) * 0.026 - k * 0.0019 + (g.g - 0.5) * 0.0016, d2 = (j - 2.0) * 0.021 - k * 0.0013 + (g.g - 0.5) * 0.0010, w = 1.0 - 0.22 * abs(k); wr += w * (d1 / 0.00042 * exp(-d1 * d1 / 1.8e-7) + 0.8 * d2 / 0.00036 * exp(-d2 * d2 / 1.3e-7)); s *= 1.0 - 0.34 * w * back * (exp(-d1 * d1 / 1.6e-7) + 0.7 * exp(-d2 * d2 / 1.2e-7)); }
    sl.y += wr * back * 0.5; float ro = 0.52 - 0.08 * tip;
    // the nail: a hard glossy plate set into the skin
    vec2 nq = vec2(side * (f == 0 ? 0.0098 : f == 4 ? 0.0064 : 0.0076), (j - (f == 0 ? 2.78 : 2.80)) * (f == 0 ? 0.0196 : 0.0155)), hw = f == 0 ? vec2(0.0068, 0.0066) : f == 4 ? vec2(0.0042, 0.0046) : vec2(0.0052, 0.0056);
    vec2 bq = abs(nq) - hw + 0.0030; float nd = length(max(bq, 0.0)) + min(max(bq.x, bq.y), 0.0) - 0.0030, nail = smoothstep(0.0003, -0.0003, nd) * step(0.0, up);
    float moon = smoothstep(0.0006, -0.0006, length(vec2(nq.x, nq.y + hw.y * 1.25)) - hw.x * 0.72), edge = smoothstep(hw.y - 0.0016, hw.y - 0.0010, nq.y);
    s = mix(s * (1.0 - 0.45 * exp(-nd * nd / 1.6e-7) * step(0.0, up)), mix(mix(vec3(0.56, 0.295, 0.215), vec3(0.66, 0.46, 0.38), moon), vec3(0.66, 0.57, 0.47), edge), nail); ro = mix(ro, 0.24, nail); sl *= 1.0 - nail;
    s *= mix(0.45, 1.0, smoothstep(0.0, 0.0032, past)); // shadow under the edge of the glove
    n = bump(n, uv, sl * skin); vec4 b = beads(uv, 0.0034, 0.45 * damp_, vec2(0.0, 1.0)); n = bump(n, uv, b.xy * b.z * skin); ro = mix(mix(ro, ro * 0.72, damp_), 0.08, b.z);
    alb = mix(alb, s, skin); rough = mix(rough, ro, skin);
  }
  alb *= mix(0.35, 1.0, open_); float flesh = skin;
  ${DONE}`,
      final: /* glsl */ `${GLOW}
  col -= flesh * uSurf.w * diff * alb * pow(1.0 - nv, 3.0) * 0.8; col += flesh * alb * diff * vec3(0.16, 0.035, 0.015) * (1.0 + 2.0 * pow(1.0 - nv, 2.0)); // light travels a little way under the skin`,
    },
    shared,
  );
  m.uniforms.uBones.value = bones;
  return m;
}

/** The right hand: dark leather that has been out in every weather. */
export function leather(shared, bones) {
  const m = arms(
    {
      color: 0xffffff,
      rough: 0.6,
      bones: 33,
      sheen: 0.12,
      vertHead: `in vec4 place; in vec4 cloth; out vec4 vPlace; out vec4 vCloth; ${VERT_OUT}`,
      vert: `vPlace = place; vCloth = cloth; ${TO_VIEW}`,
      fragHead: `in vec4 vPlace; in vec4 vCloth; ${COMMON}`,
      frag: /* glsl */ `${START}
  vec2 uv = vCloth.xy; float j = vPlace.x, side = vPlace.y, up = vPlace.z, open_ = vPlace.w, lit = 1.0; vec4 g = grain(uv, 0.085), h = grain(uv + 0.31, 0.023);
  float back = smoothstep(0.0, 0.6, up), bone = exp(-pow(j * 4.5, 2.0)) + 0.9 * exp(-pow((j - 1.0) * 4.0, 2.0)) + 0.5 * exp(-pow((j - 2.0) * 4.5, 2.0));
  float rub = saturate((bone * back * 0.9 + smoothstep(2.6, 3.2, j)) * smoothstep(0.30, 0.70, g.g * 0.6 + h.r * 0.5) + smoothstep(0.72, 0.95, g.r) * 0.35);
  alb = mix(vec3(0.080, 0.047, 0.029), vec3(0.128, 0.076, 0.046), g.r); alb = mix(alb, vec3(0.290, 0.182, 0.108), rub * 0.8);
  float near_ = smoothstep(0.0022, 0.0008, length(fwidth(uv))); vec2 sl = rough2(uv, 0.0105, vec4(0.0, 0.25, 0.0, 0.75), 0.00008) * near_ + rough2(uv, 0.055, vec4(0.6, 0.4, 0.0, 0.0), 0.0008);
  // deep folds where the leather bends
  float cr = 0.0; for (float k = -2.0; k < 2.5; k += 1.0) { float w = (g.g - 0.5) * 0.0045, d1 = (j - 1.0) * 0.027 - k * 0.0030 + w, d2 = (j - 2.0) * 0.022 - k * 0.0024 + w * 0.7, d0 = j * 0.040 - k * 0.0042 + w * 1.3, a = 1.0 - 0.25 * abs(k); float e1 = exp(-d1 * d1 / 5e-7), e2 = exp(-d2 * d2 / 4e-7), e0 = exp(-d0 * d0 / 9e-7) * 0.6; cr += a * (d1 / 0.0007 * e1 + d2 / 0.00063 * e2 + d0 / 0.00095 * e0); alb *= 1.0 - 0.30 * a * back * (e1 + e2 + e0); }
  sl.y += cr * back * 0.42;
  // hand-sewn seams: down both sides of every finger, and three ribs on the back that point at the knuckles
  float s1 = up * 0.0085, on = smoothstep(0.35, 0.6, j) * smoothstep(3.25, 3.0, j) * step(0.4, abs(side)); vec2 st = stitch(s1 - 0.0011, uv.y, 0.0029); float lip = exp(-pow(s1 / 0.0009, 2.0)) * on;
  sl.x += (-s1 / 0.0009 * lip * 0.9 + st.x * on) * sign(side);
  float ribs = min(abs(uv.x + 0.0165), min(abs(uv.x - 0.0020), abs(uv.x - 0.0195))), r0 = abs(uv.x + 0.0165) < 0.004 ? uv.x + 0.0165 : abs(uv.x - 0.0020) < 0.004 ? uv.x - 0.0020 : uv.x - 0.0195, rm = smoothstep(0.0012, 0.0, ribs - 0.0008) * smoothstep(0.066, 0.070, uv.y) * smoothstep(0.094, 0.088, uv.y) * step(j, 0.2) * step(0.0, n.x * 0.0 + up + 0.8);
  sl.x += -r0 / 0.0008 * exp(-r0 * r0 / 6.4e-7) * rm * 0.9; float thread = max(st.y * on, smoothstep(0.0005, 0.0002, ribs) * step(0.42, fract(uv.y / 0.0030)) * rm);
  alb = mix(alb * (1.0 + 0.7 * lip), vec3(0.30, 0.215, 0.125), thread * 0.8);
  n = bump(n, uv, sl); rough = mix(0.60, 0.78, rub) + (h.r - 0.5) * 0.16;
  rough = mix(rough, rough * 0.72, damp_); alb *= mix(1.0, 0.72, damp_) * mix(0.35, 1.0, open_);
  vec4 b = beads(uv, 0.0040, 0.42 * damp_, vec2(0.0, 1.0)); float fr = smoothstep(0.0020, 0.0009, length(fwidth(uv))); n = bump(n, uv, b.xy * b.z * fr); rough = mix(rough, 0.09, b.z * fr);
  ${DONE}`,
      final: GLOW,
    },
    shared,
  );
  m.uniforms.uBones.value = bones;
  return m;
}

/** Brass, copper, enamel and the harness. finish: roughness, metalness, glow id, edge. */
export function metalwork(shared, bones) {
  const m = arms(
    {
      color: 0xffffff,
      rough: 0.4,
      bones: 33,
      vertexColors: true,
      vertHead: `in vec4 finish; out vec4 vFinish; ${VERT_OUT}`,
      vert: `vFinish = finish; ${TO_VIEW}`,
      fragHead: `in vec4 vFinish; ${COMMON}`,
      frag: /* glsl */ `${START}
  vec2 uv = vLocal.xz + vLocal.y * 0.7; vec4 g = grain(uv, 0.031), h = grain(uv, 0.0082); float lit = 1.0; rough = vFinish.x; metal = vFinish.y;
  float tarnish = metal * smoothstep(0.42, 0.80, g.r * 0.65 + h.g * 0.35); alb = vC * mix(vec3(1.0), vec3(0.50, 0.42, 0.36), tarnish * 0.75); rough = mix(rough, 0.55, tarnish * 0.7) + (h.r - 0.5) * 0.10;
  n = bump(n, uv, rough2(uv, metal > 0.5 ? 0.020 : 0.011, vec4(0.2, 0.8, 0.0, 0.0), metal > 0.5 ? 0.00007 : 0.00016));
  if (metal < 0.5) { alb *= 0.75 + 0.5 * g.g; alb = mix(alb, alb * 1.7, vFinish.w * smoothstep(0.35, 0.7, h.r)); alb *= mix(1.0, 0.72, damp_); rough *= mix(1.0, 0.65, damp_); }
  vec4 b = beads(uv, 0.0036, 0.35 * damp_, vec2(0.0, 1.0)); n = bump(n, uv, b.xy * b.z); rough = mix(rough, 0.06, b.z);
  ${DONE}`,
      final: GLOW,
    },
    shared,
  );
  m.uniforms.uBones.value = bones;
  return m;
}

/**
 * The lens and the three charge lamps. uCharge: brightness of the lens, then of each lamp. The lens is a deep glass with an ember behind it:
 * what is inside shifts against the rim as the hand turns, which is what makes glass look like glass.
 */
export function glass(shared, bones, uniforms, lens) {
  const m = arms(
    {
      color: 0xffffff,
      rough: 0.05,
      bones: 33,
      uniforms,
      vertHead: `in vec4 finish; out vec4 vFinish; ${VERT_OUT}`,
      vert: `vFinish = finish; ${TO_VIEW}`,
      fragHead: `in vec4 vFinish; uniform vec4 uCharge; uniform mat3 uLens; uniform vec3 uWarmth; ${COMMON}`,
      frag: /* glsl */ `${START}
  float lit = 0.2; alb = vec3(0.012, 0.011, 0.010); rough = 0.05; vec3 v = normalize(-vP) * uLens; float on;
  if (vFinish.z < 1.5) {
    vec3 q = vLocal - vec3(${lens.p.map(f)}); vec2 c = vec2(dot(q, vec3(${lens.right.map(f)})), dot(q, vec3(${lens.back.map(f)}))) / ${f(lens.r)}; on = uCharge.x;
    vec2 e = c - v.xz / max(v.y, 0.35) * 0.42, e2 = c - v.xz / max(v.y, 0.35) * 0.20; float r = length(e), r2 = length(e2), a = atan(e.y, e.x);
    float coil = exp(-pow((r - 0.30 - 0.035 * sin(a * 9.0)) * 13.0, 2.0)), core = exp(-r * r * 9.0), halo = exp(-r * r * 1.6), blades = 0.75 + 0.25 * smoothstep(0.1, 0.5, abs(fract(a * 1.1141 + r2 * 0.35) - 0.5) * 2.0);
    float ring = exp(-pow((r2 - 0.80) * 22.0, 2.0)) + 0.6 * exp(-pow((r2 - 0.62) * 30.0, 2.0));
    emi = uWarmth * on * (halo * 1.1 * blades + core * 5.0) + mix(uWarmth, vec3(1.0, 0.86, 0.62), 0.6) * on * coil * 8.0 + uWarmth * (0.02 + on * 0.6) * ring; emi *= smoothstep(1.02, 0.86, length(c)); alb += vec3(0.05, 0.028, 0.012) * ring;
  } else { on = vFinish.z < 2.5 ? uCharge.y : vFinish.z < 3.5 ? uCharge.z : uCharge.w; float k = saturate(dot(n, normalize(-vP))); emi = uWarmth * on * (0.6 + 4.0 * k * k * k); alb = vec3(0.05, 0.022, 0.010); }
  vec2 uv = vLocal.xz; vec4 b = beads(uv + 0.004, 0.0044, 0.40 * damp_, vec2(0.0, 1.0)); n = bump(n, uv, b.xy * b.z * 0.7);
  ${DONE}`,
    },
    shared,
  );
  m.uniforms.uBones.value = bones;
  return m;
}
