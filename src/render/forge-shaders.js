// GLSL for the material forge: the noise bank, the finishing pass, and one short function per material.
// Units: p is in metres, heights are in millimetres, colours are linear. Everything repeats after one tile, so noise is only ever
// sampled at whole-number frequencies and cells wrap with mod().

export const VERT = /* glsl */ `precision highp float;
in vec3 position; out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const HASH = /* glsl */ `precision highp float; precision highp int; precision highp sampler2D;
#define sat(x) clamp(x, 0.0, 1.0)
#define TAU 6.2831853
float h1(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h2(vec2 p) { vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec4 h4(vec2 p) {
  vec4 q = fract(p.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
`;

/** Smooth gradient noise that repeats after `per` cells. About -0.5..0.5. Only the bank evaluates it. */
const SMOOTH = /* glsl */ `vec2 dir(vec2 i) { float a = h1(i) * TAU; return vec2(cos(a), sin(a)); }
float gn(vec2 p, vec2 per) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), a = vec2(1.0, 0.0), s = per * 1.7;
  return mix(mix(dot(dir(mod(i, per) + s), f), dot(dir(mod(i + a, per) + s), f - a), u.x),
             mix(dot(dir(mod(i + a.yx, per) + s), f - a.yx), dot(dir(mod(i + 1.0, per) + s), f - 1.0), u.x), u.y);
}
float gn(vec2 p, float per) { return gn(p, vec2(per)); }
`;

/**
 * The noise bank. Target 0: r = broad cloudy noise, g = grainy noise without big blobs, b = streaks along v,
 * a = fine sand; all centred on 0.
 * Target 1: irregular cells. r = distance to the centre, g = distance to the border, b and a = two random numbers per cell.
 * Target 2: four smooth noises with 2, 3, 5 and 8 bumps per repeat, for swells and slow changes.
 */
export const BANK = /* glsl */ `${HASH}${SMOOTH}uniform float uSize;
in vec2 vUv; layout(location = 0) out vec4 oNoise; layout(location = 1) out vec4 oCell; layout(location = 2) out vec4 oSoft;
float fbm(vec2 p, float per, float gain, int oct) {
  float s = 0.0, a = 1.0, e = 0.0;
  for (int i = 0; i < oct; i++) { s += a * gn(p, per); e += a * a; p = p * 2.0 + 7.31; per *= 2.0; a *= gain; }
  return s / sqrt(e);
}
/** Noise pulled out along v: many cells across, few along. Rain runs, wood fibre, drag marks and bedding are all made of this. */
float streaks(vec2 uv) {
  float s = 0.0, a = 1.0, e = 0.0; vec2 per = vec2(12.0, 2.0); uv.x += 0.010 * gn(uv * vec2(3.0, 4.0), vec2(3.0, 4.0));
  for (int i = 0; i < 5; i++) { s += a * gn(uv * per + float(i) * 3.7, per); e += a * a; per = vec2(per.x * 2.0, per.y + 1.0); a *= 0.74; }
  return s / sqrt(e);
}
vec4 cells(vec2 x, float per) {
  vec2 n = floor(x), f = x - n, mg = vec2(0.0), mr = vec2(0.0); float md = 9.0, bd = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(i, j), r = g + h2(mod(n + g, per)) - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(i, j), r = g + h2(mod(n + g, per)) - f, d = r - mr;
    if (dot(d, d) > 1e-5) bd = min(bd, dot(0.5 * (mr + r), normalize(d)));
  }
  return vec4(sqrt(md), bd, h2(mod(n + mg, per) + 57.0));
}
void main() {
  vec2 w = vec2(gn(vUv * 3.0, 3.0), gn(vUv * 3.0 + 1.2, 3.0));
  // sand: white noise minus a little of its own neighbourhood, so grains clump less than pure chance would have it
  vec2 t = floor(gl_FragCoord.xy * 0.5), a = vec2(1.0, 0.0); float m = uSize * 0.5;
  float sand = h1(t) - 0.5 - 0.11 * (h1(mod(t + a, m)) + h1(mod(t - a, m)) + h1(mod(t + a.yx, m)) + h1(mod(t - a.yx, m)) - 2.0);
  oNoise = vec4(fbm(vUv * 4.0 + w * 0.5, 4.0, 0.56, 7) * 1.35, fbm(vUv * 10.0 + w * 0.3, 10.0, 0.8, 6) * 1.35, streaks(vUv) * 1.35, sand);
  oCell = cells(vUv * 20.0 + w * 0.7, 20.0);
  oSoft = vec4(gn(vUv * 2.0 + 0.3, 2.0), gn(vUv * 3.0 + 0.7, 3.0), gn(vUv * 5.0 + 0.1, 5.0), gn(vUv * 8.0 + 0.6, 8.0));
}`;

/** Turns a draft (colour, roughness, 16-bit height, holes) into the final maps at half its resolution. */
export const FINISH = /* glsl */ `precision highp float; precision highp int; precision highp sampler2D;
#define sat(x) clamp(x, 0.0, 1.0)
uniform sampler2D uCol, uAux; uniform float uPx, uEven; uniform vec2 uRelief, uAge;   // uPx: millimetres per draft pixel
layout(location = 0) out vec4 oAlbedo; layout(location = 1) out vec4 oSurface;
float H(ivec2 q) { vec2 t = texelFetch(uAux, q & (textureSize(uAux, 0) - 1), 0).rg; return (t.x * 65280.0 + t.y * 255.0) / 65535.0; }
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy) * 2; float range = uRelief.y - uRelief.x, h = 0.0, rough = 0.0, open = 0.0; vec3 col = vec3(0.0), n = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    ivec2 q = o + ivec2(i & 1, i >> 1); vec4 c = texelFetch(uCol, q, 0);
    vec2 s = vec2(H(q + ivec2(1, 0)) - H(q - ivec2(1, 0)), H(q + ivec2(0, 1)) - H(q - ivec2(0, 1))) * range / (2.0 * uPx);
    n += normalize(vec3(-s, 1.0)); col += pow(c.rgb, vec3(2.2)); rough += c.a; h += H(q); open += texelFetch(uAux, q, 0).b;
  }
  n *= 0.25; col *= 0.25; rough *= 0.25; h *= 0.25; open *= 0.25;
  // a wall repeats this tile dozens of times: anything lighter or darker than the rest of the tile would show up as a grid from afar
  vec2 uv = gl_FragCoord.xy * 2.0 / vec2(textureSize(uCol, 0)); float top = log2(float(textureSize(uCol, 0).x));
  const vec3 Y = vec3(0.21, 0.72, 0.07);
  col *= mix(1.0, pow(dot(textureLod(uCol, uv, top).rgb, Y) / max(dot(textureLod(uCol, uv, top - uEven).rgb, Y), 0.05), 2.2), 0.94);
  // occlusion: how high the horizon stands in eight directions
  float ao = 0.0, mean = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = (float(i) + 0.5) * 0.7853982, up = 0.0, r = 2.0; vec2 d = vec2(cos(a), sin(a));
    for (int j = 0; j < 4; j++) { float g = H(o + ivec2(floor(d * r + 0.5))); mean += g; up = max(up, (g - h) * range / (r * uPx)); r *= 2.2; }
    ao += 0.125 / (1.0 + up * up);
  }
  float edge = (h - mean / 32.0) * range;                                       // above its surroundings: rubbed; below: dirty
  col *= mix(vec3(1.0), vec3(0.32, 0.28, 0.23), uAge.x * sat(1.0 - ao)) * (1.0 + uAge.y * sat(edge * 0.8));
  float len = length(n); rough = sqrt(rough * rough + 0.5 * (1.0 - len));       // bumps smaller than a texel become roughness
  oAlbedo = vec4(pow(clamp(col, 0.03, 0.85), vec3(1.0 / 2.2)), rough);
  oSurface = vec4(n.xy / len * 0.5 + 0.5, h, ao * open);
}`;

const HEAD = /* glsl */ `${HASH}#define sq(x) ((x) * (x))
uniform sampler2D uBank, uCell, uSoft, uInk; uniform int uLayer; uniform float uTile, uUv; uniform vec2 uRelief;
in vec2 vUv; layout(location = 0) out vec4 oCol; layout(location = 1) out vec4 oAux;
// what a material fills in: colour, roughness, height in millimetres, and 0 where one can see through
vec3 C = vec3(0.5); float R = 0.8, H = 0.0, K = 1.0;
/**
 * Noise and cells from the bank, about k repeats per tile. The lookup is turned by a whole-number matrix: that still tiles, but the repeats
 * inside one tile no longer line up in rows. The mip level is known in advance, so jumps in uv leave no seams.
 */
vec2 turn(vec2 uv, float k) { return vec2(k * uv.x + uv.y, k * uv.y - uv.x); }
vec4 N(vec2 uv, float k) { return textureLod(uBank, turn(uv, k), log2(k)); }
vec4 V(vec2 uv, float k) { return textureLod(uCell, turn(uv, k), log2(k)); }
/** Smooth noise, about -0.5..0.5, with 2, 3, 5 and 8 bumps per repeat in x, y, z, w. Scale uv by whole numbers for more. */
vec4 soft(vec2 uv) { return textureLod(uSoft, uv, 0.0); }
/** Streaks along v, k = 1, 2, 3... times finer. For streaks along u pass uv.yx. The lean keeps neighbouring streaks from starting in a row. */
float streak(vec2 uv, float k) { return textureLod(uBank, vec2(uv.x * k, uv.y + 3.0 * uv.x), log2(k)).z; }
/** Grains of sand, one per texel of the final map. About -0.6..0.6. */
float sand(vec2 uv) { return textureLod(uBank, uv, 0.0).w; }
vec3 ink(vec2 uv) { return textureLod(uInk, uv, 0.0).rgb; }
/** Antialiased step for a distance in metres. */
float S(float d) { return sat(d / (uTile * uUv) + 0.5); }
/** smoothstep that may also run downhill (a > b), which GLSL leaves undefined. */
float ss(float a, float b, float x) { x = sat((x - a) / (b - a)); return x * x * (3.0 - 2.0 * x); }
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
/** Dirt that rain has washed down a wall: long thin runs of uneven strength, 0..1. */
float runs(vec2 uv, float k) { return ss(0.0, 0.85, streak(uv, k) + 0.45 * streak(uv + 0.37, k * 2.0 + 1.0)); }
`;

const MASONRY = /* glsl */ `
/** A brick, block or tile: position relative to its middle, half size, signed distance to its edge (negative inside), four random numbers. */
struct Unit { vec2 q; vec2 b; float d; vec4 id; float head; };
Unit grid(vec2 p, vec2 size, float gap) {
  Unit u; vec2 i = floor(p / size); u.id = h4(mod(i, floor(uTile / size + 0.5)) + 3.1); u.q = p - (i + 0.5) * size; u.b = (size - gap) * 0.5;
  u.head = 0.0; u.d = box(u.q, u.b, 0.0); return u;
}
/** Knocks along an edge: mostly none, then a few together. The odd offsets keep them off the lattice the joints sit on. */
float knocks(vec2 uv, float k) { return max(0.0, N(uv + 0.137, k).y - 0.22) * ss(0.05, 0.45, N(uv + 0.713, 4.0).x); }

/** American common bond: five courses of stretchers, then one of headers. 215 x 65 mm bricks, 10 mm joints. */
Unit bond(vec2 uv, vec2 p) {
  Unit u; float row = floor(p.y / 0.075); u.head = step(4.5, mod(row, 6.0));
  float w = u.head > 0.5 ? 0.1125 : 0.225, sh = u.head > 0.5 ? 0.05625 : 0.1125 * mod(row, 2.0), col = floor((p.x + sh) / w);
  u.id = h4(vec2(mod(col, floor(uTile / w + 0.5)), mod(row, 24.0) + u.head * 40.0));
  u.q = p - vec2((col + 0.5) * w - sh, (row + 0.5) * 0.075) - (u.id.xy - 0.5) * vec2(0.004, 0.0025);
  u.q += vec2(-u.q.y, u.q.x) * (u.id.z - 0.5) * 0.02;
  u.b = vec2(w, 0.075) * 0.5 - 0.005 + (u.id.wx - 0.6) * vec2(0.003, 0.002);
  // hand-made edges: never straight, corners knocked off
  vec4 n = N(uv + u.id.xy, 9.0), m = N(uv + u.id.zw, 5.0);
  u.d = box(u.q + n.xy * 0.0022, u.b, 0.006) + max(0.0, m.y - 0.25) * 0.016;
  return u;
}
vec3 fired(float t) { // under-fired orange, common red, hard-fired brown, clinker
  vec3 a = vec3(0.290, 0.126, 0.080), b = vec3(0.208, 0.084, 0.056), c = vec3(0.128, 0.061, 0.046), d = vec3(0.060, 0.041, 0.039);
  return t < 0.4 ? mix(a, b, t / 0.4) : t < 0.8 ? mix(b, c, (t - 0.4) / 0.4) : mix(c, d, (t - 0.8) / 0.2);
}
/** The bare wall: fills colour, roughness and height, and tells the paint above where the bricks are. */
Unit brickwork(vec2 uv, vec2 p) {
  float grit = sand(uv); Unit u = bond(uv, p); vec2 own = uv + u.id.yw;                                // every brick gets its own piece of noise
  vec4 a = N(own, 3.0), g = N(own, 13.0); float damp = N(uv, 3.0).x, fine = N(uv, 9.0).y;
  float t = sat(0.10 + u.id.x * 0.78 + u.head * 0.22 * u.id.y + a.x * 0.22 + max(0.0, abs(u.q.x) / u.b.x - 0.6) * (u.id.w - 0.4) * 0.8);
  float pits = ss(0.38, 0.62, g.y), folds = ss(0.35, 0.75, streak(own.yx, 2.0));
  vec3 body = fired(t) * (0.92 + 0.30 * g.y + 0.35 * grit) * (1.0 - 0.45 * pits);
  body = mix(body, vec3(0.40, 0.32, 0.25), ss(0.66, 0.72, N(own + 0.3, 17.0).y) * 0.6);   // lime and grit in the clay
  float top = (u.id.z - 0.5) * 2.4 + dot(u.q, u.id.xw - 0.5) * 46.0 + a.x * 0.9 + g.y * 0.45 - pits * 1.1 - folds * 0.7;
  top -= 3.2 * ss(-0.007, 0.0, u.d);
  // lime mortar, struck a little hollow, sandy, washed out here and there
  float worn = ss(0.0, 0.7, damp + 0.5 * a.y);
  vec3 bed = vec3(0.29, 0.265, 0.225) * (0.80 + 0.30 * fine + 0.5 * grit) * mix(1.0, 0.55, worn);
  float low = -4.2 - 1.5 * ss(0.0, 0.004, u.d) - 1.9 * worn + 0.8 * N(uv, 15.0).y + 0.9 * grit, face = S(-u.d);
  C = mix(bed, body, face); H = mix(low, top, face);
  R = mix(0.95, mix(0.9, 0.58, ss(0.7, 0.95, t)) - 0.08 * a.y, face);
  // soot, and salts that the wet wall sweats out around the joints
  C *= 1.0 - ss(-0.25, 0.8, damp + 0.45 * N(uv, 6.0).x) * 0.36 - runs(uv, 1.0) * 0.16;
  float salt = ss(0.35, 0.85, N(uv + 0.6, 4.0).x + 0.35 * fine + 0.25 * ss(-0.02, 0.0, u.d)) * 0.30;
  C = mix(C, vec3(0.47, 0.45, 0.42), salt * (0.65 + 0.7 * grit)); R = mix(R, 0.96, salt);
  return u;
}
void brick(vec2 uv, vec2 p) { brickwork(uv, p); }

/** The same wall under two coats of old paint. The film bridges the joints, lifts at its edges and comes off in angular flakes. */
void brickpaint(vec2 uv, vec2 p) {
  Unit u = brickwork(uv, p); vec4 n = N(uv, 6.0), g = N(uv, 15.0), c = V(uv + n.xy * 0.004, 3.0);
  float damage = N(uv + 0.21, 2.0).x * 0.44 + n.x * 0.42 + g.y * 0.14 + (c.z - 0.5) * 0.28      // flakes: whole cells let go
    + (u.id.w - 0.5) * 0.50 * S(-u.d) + 0.14 * ss(-0.010, -0.001, u.d) * ss(0.004, 0.0, u.d) - 0.50;
  float film = ss(0.015, -0.015, damage), old = ss(0.085, 0.055, damage);       // top coat, and the older coat showing around the flakes
  float lift = ss(-0.09, 0.0, damage) * film, crackle = ss(0.05, 0.0, c.y) * ss(-0.35, -0.05, damage) * film;
  vec3 coat = vec3(0.80, 0.775, 0.72) * (0.97 + 0.07 * n.x + 0.05 * g.y); coat *= 1.0 - 0.30 * runs(uv + 0.5, 1.0) - 0.45 * crackle - 0.14 * lift;
  coat = mix(coat, coat * vec3(0.62, 0.57, 0.49), 0.55 * ss(-0.05, 0.75, N(uv + 0.33, 4.0).x + 0.3 * n.y) + 0.35 * ss(-0.004, 0.003, u.d));
  vec3 under = vec3(0.40, 0.43, 0.36) * (0.9 + 0.2 * g.y);
  float smoothTop = mix(-2.6, (u.id.z - 0.5) * 2.0 + dot(u.q, u.id.xw - 0.5) * 40.0, ss(0.004, -0.007, u.d)) + 0.25 * g.y + 0.5;
  C = mix(C, vec3(0.44, 0.415, 0.365), 0.30 + 0.25 * g.y);                       // old limewash stays in the pores of the brick
  C = mix(C, mix(under, coat, film), max(film, old * 0.85)); R = mix(R, mix(0.78, 0.46 + 0.12 * n.y + 0.25 * lift, film), max(film, old));
  H = mix(H, smoothTop + 1.1 * lift - 0.5 * crackle, max(film, old * 0.5));
}

/** Limestone ashlar: 600 mm courses, long blocks, 5 mm joints. Bedding, shells and pits run with the stone, soot stays out of the rain. */
void stone(vec2 uv, vec2 p) {
  float grit = sand(uv), course = floor(p.y / 0.6), row = mod(course, 4.0); vec4 r = h4(vec2(row, 3.0));
  float x = mod(p.x + row * 0.62, 2.4), cut = 1.2 + (r.y - 0.5) * 0.44, i = step(cut, x), w = i > 0.5 ? 2.4 - cut : cut;
  vec2 q = vec2(x - (i > 0.5 ? cut + w * 0.5 : w * 0.5), p.y - (course + 0.5) * 0.6), b = vec2(w, 0.6) * 0.5 - 0.0028;
  vec4 id = h4(vec2(row, i + 11.0)); vec2 own = uv + id.xy; vec4 n = N(own, 6.0), g = N(own, 14.0), c = V(own + g.xy * 0.003, 3.0);
  float bed = streak(own.yx, 1.0) + 0.5 * streak(own.yx + 0.3, 3.0);
  float d = box(q + n.xy * 0.0012, b, 0.004) + knocks(uv, 7.0) * 0.05, face = S(-d);
  // pits sit in seams of softer stone, and come in every size
  float weak = ss(0.0, 0.9, n.x + bed * 0.8), shell = ss(0.52, 0.66, streak((own + 0.7).yx + g.xy * 0.004, 5.0)) * (1.0 - weak);
  float pit = max(ss(0.34, 0.60, g.y - 0.45 + 0.75 * weak), S((c.w * c.w * 0.17 - c.x) * 0.04) * step(0.62, c.z + 0.3 * weak));
  vec3 block = mix(vec3(0.80, 0.735, 0.63), vec3(0.71, 0.68, 0.62), id.x) * (0.88 + 0.18 * id.z);
  block *= (1.0 + 0.09 * bed + 0.07 * n.x + 0.05 * g.y + 0.10 * grit) * (1.0 - 0.32 * pit); block = mix(block, vec3(0.84, 0.81, 0.74), shell * 0.45);
  float soot = ss(-0.1, 0.8, N(uv, 3.0).x + 0.5 * n.x) * 0.30 + runs(uv, 2.0) * 0.28 + 0.30 * exp(min(q.y - b.y, 0.0) / 0.05) * ss(-0.4, 0.5, n.x);
  C = mix(vec3(0.46, 0.43, 0.38) * (0.85 + 0.4 * grit), block, face) * mix(vec3(1.0), vec3(0.34, 0.33, 0.32), soot);
  H = mix(-4.5 + 0.6 * grit, (id.w - 0.5) * 1.8 + 0.6 * n.x + 0.3 * g.y + 0.2 * grit - 2.2 * pit - 2.0 * ss(-0.006, 0.0, d), face);
  R = mix(0.95, 0.80 + 0.10 * pit - 0.10 * n.y - 0.12 * soot, face);
}

/** Precast concrete: 1.5 x 3 m panels, sealed joints, acid-etched face. Dirt gathers where the panels drip. */
void panel(vec2 uv, vec2 p) {
  float grit = sand(uv); Unit u = grid(p, vec2(1.5, 3.0), 0.014); vec2 own = uv + u.id.xy;
  vec4 n = N(own, 4.0), m = N(own, 9.0), g = N(own, 16.0), c = V(own, 4.0);
  float d = u.d + knocks(uv, 4.0) * 0.07, face = S(-d), hole = S((c.w * c.w * 0.15 - c.x) * 0.0375) * step(0.88 - 0.10 * n.x, c.z);
  float below = u.b.y - u.q.y, side = u.b.x - abs(u.q.x), wash = runs(uv, 2.0);                  // metres below the joint, and from the side
  vec3 body = vec3(0.785, 0.77, 0.735) * (0.92 + 0.14 * u.id.z) * (1.0 + 0.055 * n.x + 0.05 * m.x + 0.04 * g.y + 0.16 * grit) * (1.0 - 0.5 * hole);
  float dirt = wash * (0.16 + 0.55 * exp(-below / 0.45)) + 0.35 * exp(-side / 0.035) * ss(-0.5, 0.6, n.x)
    + 0.38 * exp(-(2.0 * u.b.y - below) / 0.12) * ss(-0.6, 0.5, m.x) + 0.10 * ss(0.1, 0.16, n.x);
  vec2 plug = vec2(abs(u.q.x) - 0.42, u.q.y - 1.05); float cap = length(plug) - 0.034;             // mortar over the lifting anchors
  body *= mix(1.0, 0.86 + 0.12 * u.id.w, S(-cap)); body *= 1.0 - 0.25 * ss(0.004, 0.0, abs(cap));
  body *= mix(vec3(1.0), vec3(0.36, 0.35, 0.33), sat(dirt));
  C = mix(vec3(0.10, 0.098, 0.093) * (0.9 + 0.2 * n.y), body, face); R = mix(0.55, 0.80 + 0.08 * n.y - 0.10 * dirt, face);
  H = mix(-7.5 - 2.0 * ss(0.0, 0.006, d), (u.id.w - 0.5) * 2.0 + dot(u.q, u.id.xy - 0.5) * 2.0 + 0.3 * m.x + 0.2 * g.y + 0.3 * grit - 2.0 * hole
    - 3.0 * ss(-0.007, 0.0, d) - 0.4 * S(-cap), face);
}

/** 600 mm concrete pavers on pads: open joints full of shadow, dirt and moss, no two quite level. */
void paver(vec2 uv, vec2 p) {
  float grit = sand(uv); Unit u = grid(p + N(uv, 5.0).xy * 0.0012, vec2(0.6), 0.008); vec2 own = uv + u.id.xy;
  vec4 n = N(own, 4.0), g = N(own, 14.0), c = V(own, 5.0), m = N(uv + 0.137, 7.0);
  vec2 e = u.b - abs(u.q); float corner = length(max(vec2(0.05) - e, 0.0)) / 0.05;
  float d = max(-e.x, -e.y) + knocks(uv, 8.0) * 0.09 + max(0.0, corner - 0.75 - 0.5 * u.id.w) * 0.05, face = S(-d);
  float stoneBit = ss(0.34, 0.22, c.x) * step(0.45, c.z), hole = S((c.w * 0.16 - c.x) * 0.018) * step(c.z, 0.16), rim = exp(min(d, 0.0) / 0.035);
  vec3 body = mix(vec3(0.72, 0.70, 0.66), vec3(0.75, 0.70, 0.61), u.id.z) * (0.74 + 0.36 * u.id.x) * (1.0 + 0.06 * n.x + 0.10 * g.y + 0.22 * grit);
  body *= mix(1.0, 0.62 + 0.75 * c.w, stoneBit * 0.40) * (1.0 - 0.5 * hole) * (1.0 - 0.42 * rim * ss(-0.6, 0.4, m.x))
    * (1.0 - 0.10 * ss(0.10, 0.16, n.x) - 0.22 * ss(0.0, 0.7, n.x + 0.4 * m.x));
  float moss = ss(0.10, 0.45, m.x * 0.6 + N(uv, 3.0).x * 0.5 + 0.55 * rim * step(d, 0.0) + 0.55 * ss(0.0, 0.001, d) - 0.34 + 0.25 * g.y);
  vec3 green = mix(vec3(0.034, 0.039, 0.018), vec3(0.082, 0.090, 0.034), sat(0.5 + 0.8 * g.y + grit));
  C = mix(mix(vec3(0.075, 0.066, 0.054) * (0.8 + 0.8 * grit), body, face), green, moss); R = mix(mix(0.95, 0.84 - 0.10 * n.y, face), 0.96, moss);
  H = mix(-21.0 + 5.0 * g.y, 1.0 + (u.id.w - 0.5) * 5.0 + dot(u.q, u.id.zy - 0.5) * 16.0 + 0.4 * n.x + 0.18 * g.y + 0.34 * grit + 0.22 * stoneBit
    - 1.3 * hole - 2.5 * ss(-0.007, 0.0, d), face);
  H = mix(H, max(H, -4.0) + 2.2 + 2.0 * g.y, moss);
}

/** 50 mm glazed tiles. Each was pushed into the mortar by hand, so each mirrors a slightly different bit of the night. */
void walltile(vec2 uv, vec2 p) {
  float grit = sand(uv); Unit u = grid(p, vec2(0.05), 0.0042); vec2 cell = floor(p / 0.05); vec4 n = N(uv, 4.0), g = N(uv, 12.0);
  // keep the odd ones quiet: they come back every 1.2 m
  float repair = step(0.88, h1(mod(floor(cell / vec2(3.0, 2.0)), vec2(8.0, 12.0)) + 5.0)), gone = step(0.9925, u.id.x), odd = step(0.97, u.id.y);
  vec2 q = u.q + (u.id.zw - 0.5) * 0.0010;
  float d = box(q, u.b, 0.0025) + max(0.0, N(uv + u.id.xy, 9.0).y - 0.52) * 0.02, face = S(-d) * (1.0 - gone);
  vec3 glaze = vec3(0.85, 0.835, 0.785) * (0.90 + 0.13 * u.id.z); glaze = mix(glaze, vec3(0.75, 0.785, 0.77), repair * 0.7);
  glaze = mix(glaze, vec3(0.63, 0.65, 0.62), odd * 0.8);
  float film = runs(uv, 2.0) * 0.55 + ss(0.0, 0.8, n.x) * 0.35 + 0.35 * exp(min(d, 0.0) / 0.0035),
    craze = ss(0.05, 0.0, V(uv + u.id.xy, 7.0).y) * step(0.8, u.id.w);
  glaze *= mix(vec3(1.0), vec3(0.50, 0.465, 0.41), film * 0.6) * (1.0 - 0.30 * craze);
  vec3 grout = mix(vec3(0.42, 0.40, 0.36), vec3(0.11, 0.10, 0.09), ss(-0.5, 0.5, n.x + 0.5 * g.y)) * (0.85 + 0.5 * grit),
    bed = vec3(0.60, 0.575, 0.525) * (0.88 + 0.3 * g.y + 0.25 * grit);
  float comb = sin((q.x * 0.8 + q.y) * 760.0);                                                    // ridges the trowel left behind a missing tile
  C = mix(mix(grout, bed, gone * S(-d)), glaze, face); R = mix(0.93, 0.10 + 0.12 * u.id.w + 0.32 * film + 0.03 * g.y, face);
  H = mix(mix(-1.7 + 0.5 * grit, -4.6 + 0.9 * comb + 0.6 * g.y, gone * S(-d)), dot(q, u.id.yz - 0.5) * 50.0 + (u.id.w - 0.5) * 0.7
    - 1.3 * ss(-0.0045, 0.0, d) + 0.05 * n.x, face);
}
`;

const PLASTER = /* glsl */ `
/** Cast against 150 mm boards: their joints, their grain, the air they trapped, and the holes of the ties that held them together. */
void concrete(vec2 uv, vec2 p) {
  float grit = sand(uv), row = floor(p.y / 0.15);
  vec4 id = h4(vec2(mod(row, 16.0), 5.0)), n = N(uv, 4.0), m = N(uv, 9.0), g = N(uv, 16.0), c = V(uv, 2.0), f = V(uv + 0.3, 6.0);
  float grain = streak((uv + id.xy).yx, 2.0);
  float e = 0.075 - abs(p.y - (row + 0.5) * 0.15) + m.x * 0.0012, butt = abs(mod(p.x - id.z * 2.4 + m.y * 0.002, 2.4) - 1.2), seam = min(e, butt);
  float fin = ss(0.0030, 0.0, seam) * ss(0.0, 0.5, N(uv + 0.137, 6.0).y + 0.3 * n.x), line = ss(0.0035, 0.0, seam) * (1.0 - fin);
  float hole = max(S(sq(c.w) * 0.0068 - c.x * 0.06) * step(0.66, c.z), S(0.0006 + 0.0024 * f.w - f.x * 0.02) * step(0.70, f.z) * ss(-0.3, 0.2, n.x));
  vec2 ti = floor(p / 1.2), t = p - (ti + vec2(0.5, 0.42)) * 1.2; vec4 tid = h4(mod(ti, 2.0) + 20.0);
  float td = length(t + m.xy * 0.0008) - 0.0135, plug = step(tid.x, 0.4);
  float cone = S(-td), weep = exp(-sq(t.x + m.x * 0.004) / sq(0.005 + 0.012 * sat(-t.y / 0.5))) * step(t.y, 0.0) * exp(t.y / 0.22) * (1.0 - plug);
  float crack = ink(uv).r, wash = runs(uv, 2.0);
  vec3 body = vec3(0.78, 0.765, 0.725) * (1.0 + (id.w - 0.5) * 0.10 + 0.07 * n.x + 0.045 * m.x + 0.05 * g.y + 0.13 * grit + 0.05 * grain);
  // tide marks, joints, voids, cracks
  body *= 1.0 - 0.06 * ss(0.10, 0.14, n.x + 0.3 * m.x) - 0.10 * line + 0.05 * fin - 0.55 * hole - 0.35 * crack;
  body = mix(body, mix(vec3(0.20, 0.19, 0.175), vec3(0.84, 0.82, 0.77) * (0.92 + 0.1 * g.y), plug), cone);
  body *= mix(vec3(1.0), vec3(0.44, 0.41, 0.37), sat(0.42 * wash * ss(-0.5, 0.5, n.x) + 0.12 * ss(0.0, 0.8, N(uv + 0.5, 3.0).x)));
  C = mix(body, vec3(0.36, 0.20, 0.10), 0.45 * weep * (0.6 + 0.4 * m.y)); R = 0.84 + 0.10 * hole - 0.09 * n.y - 0.05 * fin - 0.06 * wash;
  H = (id.z - 0.5) * 1.1 + 0.28 * grain + 0.4 * n.x + 0.18 * g.y + 0.32 * grit + 0.9 * fin - 0.7 * line - hole * (1.4 + 2.4 * c.w * step(0.66, c.z))
    - 0.8 * crack - cone * mix(8.0 * sat(-td / 0.006), 0.3, plug);
}

/** Overlapping trowel strokes on a jittered grid. xy = position within the stroke, z = distance to the next one, w = its random number. */
vec4 strokes(vec2 uv, float per) {
  vec2 x = uv * per, n = floor(x), f = x - n; float a = 9.0, b = 9.0; vec4 o = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(i, j); vec4 r = h4(mod(n + g, per) + per); vec2 d = f - g - 0.5 - (r.xy - 0.5) * 0.9;
    float t = (r.z - 0.35) * 2.6, c = cos(t), s = sin(t);
    d = vec2(c * d.x + s * d.y, c * d.y - s * d.x); d.y += d.x * d.x * 0.45; float m = length(d * vec2(0.6, 1.25));
    if (m < a) { b = a; a = m; o = vec4(d, 0.0, r.w); } else b = min(b, m);
  }
  o.z = b - a; return o;
}
/** Render put on by hand: broad sweeps of the trowel, sand that dragged, hairline cracks with damp around them, old repairs. */
void stucco(vec2 uv, vec2 p) {
  vec2 bend = vec2(soft(uv * 2.0).y, soft(uv * 2.0 + 0.41).y);
  vec4 n = N(uv, 4.0), m = N(uv, 9.0), g = N(uv, 16.0), a = strokes(uv + bend * 0.02, 6.0), b = strokes(uv + 0.43 - bend * 0.012, 10.0);
  float grit = sand(uv), drag = streak((a.xy / 6.0 + a.w).yx, 2.0), drag2 = streak((b.xy / 10.0 + b.w).yx, 2.0), lip = ss(0.05, 0.0, a.z);
  float crack = ink(uv).r * ss(0.0, 0.30, soft(uv + 0.57).y + 0.1 * n.x), halo = textureLod(uInk, uv, 4.5).r,
    patch_ = ss(-0.008, 0.008, soft(uv + 0.13).y + 0.02 * m.x - 0.20);
  vec3 body = vec3(0.80, 0.78, 0.73) * (1.0 + 0.06 * n.x + 0.045 * m.x + 0.05 * drag + 0.10 * grit + (a.w - 0.5) * 0.06);
  body *= mix(vec3(1.0), vec3(0.93, 0.945, 0.96), patch_) * (1.0 - 0.38 * crack) * (1.0 - 0.8 * halo);
  float damp = ss(0.02, 0.07, N(uv + 0.61, 3.0).x - 0.16), wash = runs(uv, 1.0);
  C = body * mix(vec3(1.0), vec3(0.46, 0.43, 0.38), sat(0.38 * wash * ss(-0.6, 0.5, n.x) + 0.18 * damp + 0.12 * lip));
  R = 0.88 - 0.06 * drag - 0.09 * patch_ + 0.05 * crack;
  H = (a.w - 0.5) * 0.9 * ss(0.0, 0.16, a.z) + a.y * (a.w - 0.3) * 1.8 * ss(0.0, 0.10, a.z) + 0.34 * drag + (b.w - 0.5) * 0.6 * ss(0.0, 0.18, b.z)
    + b.y * (b.w - 0.4) * 1.0 * ss(0.0, 0.12, b.z) + 0.20 * drag2 + 0.22 * g.y + 0.30 * grit + 0.5 * bend.x - 0.6 * crack - 0.30 * patch_;
}

/** Black rubber mat or moulded plastic: fine pebble grain, grey scuffs, a chalky bloom from the sun. */
void rubber(vec2 uv, vec2 p) {
  vec4 n = N(uv, 2.0), m = N(uv, 6.0), g = N(uv, 16.0), c = V(uv, 8.0);
  float scuff = max(ink(uv).g, ink(uv.yx + 0.37).g * 0.8), bloom = ss(-1.3, 1.6, n.x + 0.8 * m.y + 0.6 * g.y);
  C = vec3(0.038, 0.038, 0.040) * (1.0 + 0.10 * m.y + 0.25 * sand(uv)) + vec3(0.024, 0.0235, 0.0225) * bloom
    + vec3(0.085, 0.083, 0.079) * scuff * 0.6;
  R = 0.58 + 0.18 * bloom + 0.14 * scuff + 0.05 * m.y; H = 0.34 * ss(0.04, 0.26, c.y) + 0.4 * soft(uv * 2.0).x + 0.08 * g.y - 0.25 * scuff;
}

/** Heavy woven tarpaulin. The weave carries the light, slack and creases carry the shape. */
void canvas(vec2 uv, vec2 p) {
  vec4 n = N(uv, 2.0), m = N(uv, 7.0), g = N(uv, 15.0); vec2 t = uv * 128.0 + n.xy * 0.5, i = floor(t), f = t - i - 0.5;
  bool warp = mod(i.x + i.y, 2.0) > 0.5; if (!warp) { f = f.yx; i = i.yx; }     // the yarn on top: along u or along v
  float weave = (1.0 - sq(f.y * 2.0)) * (0.75 + 0.25 * cos(f.x * TAU * 0.5)), tone = h1(vec2(mod(i.y, 128.0), warp ? 3.0 : 9.0));
  // it spent years folded in a box and more years pulled tight by ropes: slack, long folds fanning out from the eyelets, worn creases
  vec4 s1 = soft(uv + 0.2), s2 = soft(uv * 2.0 + 0.7); vec2 fold = abs(fract(uv + 0.012 * s2.xy + 0.3) - 0.5);
  float slack = s1.x + 0.35 * s2.x, left = soft(vec2(3.0 * uv.x + uv.y + 0.10 * s1.z, 0.3)).x,
    right = soft(vec2(2.0 * uv.x - uv.y + 0.10 * s1.w, 0.8)).x;
  float pull = left * ss(-0.20, 0.35, s1.y) + 0.8 * right * ss(0.20, -0.35, s1.y);
  float hard = ss(0.012, 0.0, fold.x) * ss(-0.1, 0.5, n.x) + ss(0.012, 0.0, fold.y) * ss(0.1, -0.5, n.y);
  vec3 body = vec3(0.85, 0.82, 0.75) * (0.95 + 0.09 * tone + 0.06 * n.x + 0.05 * g.y) * (1.0 - 0.26 * (1.0 - weave) - 0.12 * hard);
  C = body * mix(vec3(1.0), vec3(0.42, 0.38, 0.31), sat(0.22 * runs(uv, 1.0) * ss(-0.6, 0.4, n.x) + 0.20 * ss(-0.3, 0.9, n.x) + 0.12 * hard));
  R = 0.90 - 0.08 * hard;
  H = 0.55 * weave + 13.0 * slack + 12.0 * pull + 0.7 * hard + 0.3 * m.x;
}
`;

const ROOFING = /* glsl */ `
/** Outlines of dried-out puddles: x = silt left inside, y = the tide mark, which comes and goes along its length. */
vec2 tides(vec2 uv, float seed, float level) {
  vec4 s = soft(uv + seed), t = soft(uv * 2.0 + seed * 3.0);
  float d = s.x + 0.40 * s.z + 0.10 * t.w + 0.012 * N(uv, 6.0).x - level, broken = ss(-0.25, 0.30, t.y);
  return vec2(ss(-0.01, 0.30, d), (exp(-sq(d / 0.017)) + 0.45 * exp(-sq((d - 0.06) / 0.022))) * broken);
}
/** Torch-on roofing felt: 1 m rolls, 100 mm laps, black bitumen squeezed out of the seams, a repair, blisters, silt where puddles stood. */
void tar(vec2 uv, vec2 p) {
  vec4 n = N(uv, 4.0), m = N(uv, 9.0), g = N(uv, 15.0); vec4 low = soft(uv + 0.2); float swell = low.z, grit = sand(uv), chunk = V(uv, 11.0).z;
  // x: metres right of the nearest side lap
  float roll = floor(p.x + 0.5), x = p.x - roll + 0.004 * n.x;
  // y: metres above this roll's end lap
  float self = mod(floor(p.x + 0.004 * n.x), 3.0), y = mod(p.y - h1(vec2(self, 4.0)) * 3.0 + 1.5, 3.0) - 1.5 + 0.003 * m.x;
  float side = step(0.0, x), up = step(0.0, y), wide = 0.004 + 0.030 * ss(-0.4, 0.9, N(uv + 0.137, 5.0).y + 0.5 * n.x),
    wideY = 0.004 + 0.026 * ss(-0.4, 0.9, N(uv + 0.317, 6.0).y);
  float bleed = max(S(wide + x) * (1.0 - side), S(wideY + y) * (1.0 - up)), edge = max(ss(0.010, 0.0, x) * side, ss(0.010, 0.0, y) * up);
  // a repair cut from another roll and bedded in mastic, and one lap that needed mastic again later
  vec2 a = p - vec2(0.60, 2.18), b = p - vec2(2.02, 0.95); a -= 3.0 * floor(a / 3.0 + 0.5); b -= 3.0 * floor(b / 3.0 + 0.5);
  float pd = box(vec2(a.x + 0.09 * a.y, a.y - 0.09 * a.x), vec2(0.24, 0.17), 0.012) + 0.002 * m.x, patch_ = S(-pd), lay = 0.024 * n.x + 0.016 * g.y;
  float mastic = max(S(0.006 + lay * 1.4 - pd) * (1.0 - patch_), S(-box(b, vec2(0.018, 0.26), 0.015) - lay * 0.9)), black = max(bleed, mastic),
    stroke = streak((uv + 0.02 * n.xy).yx, 3.0);
  // the mineral coat: crushed slate, a few pale chips, thinner where feet and hail have been
  float thin = ss(0.10, 0.75, N(uv + 0.4, 3.0).x + 0.35 * m.x + 0.25 * g.y), lost = ss(0.12, 0.42, grit + 0.75 * thin - 0.45) * (1.0 - 0.6 * patch_);
  vec3 slate = vec3(0.092, 0.091, 0.090) * (1.0 + 0.85 * grit) * (1.0 + 0.15 * n.x + 0.08 * m.x + (h1(vec2(self, 9.0)) - 0.5) * 0.16);
  slate = mix(slate, vec3(0.23, 0.22, 0.20), step(0.955, chunk) * step(0.0, grit));
  slate *= mix(vec3(1.0), vec3(0.86, 0.87, 0.89), patch_); vec3 pitch = vec3(0.033, 0.032, 0.032);
  vec2 tide = tides(uv, 0.7, 0.13) * (1.0 - 0.5 * patch_); float silt = sat(0.40 * tide.x * ss(-0.6, 0.6, m.y) + 0.26 * tide.y) * (1.0 - 0.5 * black);
  C = mix(mix(slate, pitch * 1.4, lost * 0.8), mix(pitch * (1.0 + 0.3 * stroke), slate, 0.55 * mastic * ss(-0.3, 0.6, g.y + 0.6 * grit)), black);
  C = mix(C, vec3(0.165, 0.145, 0.115) * (1.0 + 0.6 * grit), silt); C *= 1.0 - 0.35 * edge;
  R = mix(mix(0.92, 0.66, lost), 0.28 + 0.12 * m.y + 0.10 * stroke, black); R = mix(R, 0.95, 0.7 * silt);
  float bubble = ss(0.28, 0.50, low.w) * 2.8, lap = max(ss(0.16, 0.085, x) * side, ss(0.16, 0.085, y) * up);
  H = 1.8 * swell + 0.35 * n.x + bubble + 3.6 * lap + (0.75 * grit * (1.0 - 0.7 * lost) + 0.12 * g.y) * (1.0 - black)
    + patch_ * (3.2 - 1.0 * ss(-0.006, 0.0, pd)) + black * (1.2 + 0.7 * stroke) - 0.8 * tide.x;
}

/** Pale single-ply sheet: 1.5 m wide, hot-air welded laps, the plates that hold it down showing through, dirt that dried in puddles. */
void membrane(vec2 uv, vec2 p) {
  vec4 n = N(uv, 3.0), m = N(uv, 8.0), g = N(uv, 15.0);
  float grit = sand(uv), x = p.x - 1.5 * floor(p.x / 1.5 + 0.5) + 0.0012 * n.x, sheet = mod(floor(p.x / 1.5), 2.0); vec2 page = abs(fract(uv) - 0.5);
  float y = mod(p.y - 0.9 - 1.3 * sheet, 3.0); y = min(y, 3.0 - y) * sign(1.5 - y) + 0.0010 * m.x;
  float side = step(0.0, x), up = step(0.0, y), lapX = ss(0.13, 0.115, x) * side, lapY = ss(0.13, 0.115, y) * up,
    edge = max(ss(0.005, 0.0, abs(x)), ss(0.005, 0.0, abs(y))), weld = max(ss(0.045, 0.040, x) * side, ss(0.045, 0.040, y) * up);
  vec2 k = vec2(x - 0.165, (fract(p.y / 0.3) - 0.5) * 0.3); float plate = ss(0.036, 0.026, length(k)), screw = ss(0.007, 0.004, length(k));
  float ripple = sin(p.y * 32.0 + 3.0 * n.x) * exp(-abs(x - 0.07) / 0.05) * ss(0.0, 0.5, n.y),
    print = ink(uv).b * (1.0 - step(page.x, 0.17) * step(page.y, 0.11)), scuff = ink(uv + 0.31).g;
  vec2 t = tides(uv, 0.2, 0.14);
  float dirt = t.x * (0.24 + 0.12 * m.y) + 0.19 * t.y + 0.17 * ss(-0.45, 0.8, n.x + 0.4 * m.x) + 0.42 * edge
    + 0.20 * exp(-abs(x) / 0.02) * ss(-0.3, 0.5, m.x);
  dirt += 0.34 * print * (0.55 + g.y) + 0.12 * scuff + 0.10 * ss(0.030, 0.040, length(k)) * ss(0.055, 0.040, length(k)) + 0.10 * ss(0.45, 0.8, g.y);
  C = vec3(0.80, 0.795, 0.765) * (1.0 + 0.025 * n.x + 0.02 * g.y + 0.05 * grit) * mix(vec3(1.0), vec3(0.33, 0.29, 0.23), sat(dirt));
  R = 0.45 + 0.45 * sat(dirt) + 0.06 * n.y - 0.10 * weld;
  H = 0.9 * soft(uv * 2.0 + 0.3).x + 0.15 * m.x + 1.4 * max(lapX, lapY) + 0.35 * ripple + 1.5 * plate + 0.9 * screw + 0.10 * grit + 0.08 * g.y
    - 0.6 * edge;
}

/** Rounded ballast, three sizes deep. Every stone is an ellipsoid on a jittered grid and the highest one wins. */
void gravel(vec2 uv, vec2 p) {
  float best = -21.0, shade = 0.0; vec3 who = vec3(0.0); vec2 warp = N(uv, 6.0).xy * 0.10;
  for (int l = 0; l < 3; l++) {
    float per = l == 0 ? 30.0 : l == 1 ? 40.0 : 56.0, size = 1000.0 / per, sink = l == 0 ? 0.0 : l == 1 ? -3.5 : -9.0;
    vec2 x = uv * per + float(l) * 3.7 + warp, n = floor(x), f = x - n;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(i, j); vec4 r = h4(mod(n + g, per) + float(l) * 61.0); vec2 d = f - g - 0.5 - (r.xy - 0.5) * 0.75;
      float a = r.z * TAU, c = cos(a), s = sin(a), w = 0.40 + 0.20 * fract(r.w * 7.0);
      d = vec2(c * d.x + s * d.y, c * d.y - s * d.x) / (w * vec2(1.0, 0.66 + 0.30 * fract(r.w * 13.0)));
      float q = dot(d, d), z = sink + (r.w - 0.5) * 7.0 + size * (w * 0.62 * sqrt(max(1.0 - q, 0.0)) - 0.10);
      if (q < 1.0 && z > best) { best = z; who = r.xyw; shade = q; }
    }
  }
  float t = fract(who.x * 9.0 + who.y * 5.0), v = fract(who.z * 23.0), grit = sand(uv); vec4 g = N(uv + who.xy, 9.0), s = N(uv + who.yx, 16.0);
  vec3 c = vec3(0.230, 0.225, 0.215);                                           // mostly grey, then tan, brown, slate, red, pale, quartz
  if (t > 0.34) c = vec3(0.340, 0.285, 0.205);
  if (t > 0.52) c = vec3(0.180, 0.125, 0.085);
  if (t > 0.66) c = vec3(0.095, 0.098, 0.102);
  if (t > 0.78) c = vec3(0.265, 0.155, 0.115);
  if (t > 0.88) c = vec3(0.420, 0.395, 0.350);
  if (t > 0.96) c = vec3(0.600, 0.575, 0.520);
  c *= (0.70 + 0.55 * v) * (1.0 + 0.30 * g.y + 0.22 * grit + 0.35 * ss(0.62, 0.9, g.z) * step(0.6, v));
  float deep = ss(-6.0, -15.0, best); C = mix(c, vec3(0.055, 0.047, 0.038), deep * 0.75); C *= 1.0 - 0.35 * ss(0.55, 1.0, shade);
  R = 0.74 + 0.16 * who.x + 0.05 * s.y; H = best + 0.35 * g.y + 0.25 * grit;
}
`;

const METAL = /* glsl */ `
/** Rust by age: 0 = old dark scale, 0.5 = brown-red, 1 = fresh orange powder. */
vec3 oxide(float t) {
  vec3 a = vec3(0.042, 0.024, 0.019), b = vec3(0.150, 0.058, 0.028), c = vec3(0.330, 0.132, 0.045);
  return t < 0.5 ? mix(a, b, t * 2.0) : mix(b, c, t * 2.0 - 1.0);
}

/** Corrugated sheet: 76 mm waves, sheets ten waves wide, one end lap per tile. Rust starts at the screws and the cut edges and runs down. */
void corrugated(vec2 uv, vec2 p) {
  vec4 n = N(uv, 3.0), m = N(uv, 8.0), g = N(uv, 16.0); float grit = sand(uv), ph = uv.x * 20.0, wave = cos(ph * TAU);
  // metres right of the side lap, above the end lap
  float d = (fract((ph - 0.27) / 10.0 + 0.5) - 0.5) * 0.76, e = (fract((p.y - 0.30) / 1.52 + 0.5) - 0.5) * 1.52 + 0.0006 * m.x;
  vec2 k = vec2(floor(ph * 0.5 + 0.5), floor((e - 0.05) / 0.76 + 0.5)), q = vec2((ph * 0.5 - k.x) * 0.152, e - 0.05 - k.y * 0.76);
  vec4 id = h4(vec2(mod(k.x, 10.0), mod(k.y, 2.0)) + 7.0); float r = length(q);
  float washer = S(0.0100 - r), head = S(0.0060 - max(abs(q.x), abs(q.x) * 0.5 + abs(q.y) * 0.866)), under = step(0.0, -q.y);
  float trail = exp(-sq((q.x + 0.003 * m.x) / (0.0045 + 0.012 * sat(-q.y / 0.3)))) * under * exp(q.y / (0.05 + 0.30 * id.y * id.y))
    * (0.25 + 1.1 * id.z);
  float need = 0.75 * exp(-r / 0.012) * (0.3 + id.x) + trail + 0.85 * exp(-max(e, 0.0) / 0.014) * step(0.0, e)
    + 0.42 * exp(e / 0.07) * step(e, 0.0) * ss(-0.3, 0.6, streak(uv + 0.2, 2.0))
    + 0.45 * exp(-abs(d) / 0.006) + 0.55 * ss(0.25, 0.9, N(uv + 0.2, 2.0).x + 0.35 * m.x);
  float rust = ss(0.40, 0.66, need + 0.30 * m.x + 0.20 * g.y), stain = sat(need * 0.9) * (1.0 - rust), valley = ss(0.3, -0.9, wave);
  vec3 zinc = vec3(0.70, 0.71, 0.715) * (1.0 + 0.05 * n.x + 0.04 * m.y + 0.05 * grit + 0.06 * (V(uv, 3.0).z - 0.5));
  zinc *= mix(vec3(1.0), vec3(0.50, 0.475, 0.44), sat(0.40 * valley * ss(-0.5, 0.6, n.y) + 0.34 * runs(uv, 2.0) * ss(-0.4, 0.5, n.x)));
  zinc = mix(zinc, vec3(0.40, 0.23, 0.13), stain * 0.55);
  C = mix(zinc, oxide(sat(0.55 + 0.5 * m.x + 0.4 * g.y + 0.3 * grit)), rust);
  C = mix(C, mix(vec3(0.09), vec3(0.42), head), washer * (1.0 - 0.6 * rust));
  float lap = step(d, 0.0) * ss(-0.115, -0.100, d) + step(0.0, e) * ss(0.16, 0.14, e);
  R = mix(0.42 + 0.10 * n.x + 0.20 * stain + 0.10 * valley, 0.90, rust);
  H = 9.0 * wave + 0.9 * lap + 1.8 * washer + 3.0 * head + 0.35 * n.x + rust * (0.25 + 0.4 * g.y + 0.3 * grit);
  C *= 1.0 - 0.5 * ss(0.0035, 0.0, abs(d)) * step(0.0, d) - 0.5 * ss(0.0035, 0.0, abs(e)) * step(e, 0.0);
}

/** Hot-dip galvanised sheet. Zinc freezes into crystals; each is a flat facet with ferns in it. Rain leaves matt runs and white bloom. */
void galv(vec2 uv, vec2 p) {
  vec4 n = N(uv, 2.0), m = N(uv, 6.0), g = N(uv, 16.0);
  vec2 x = uv * 46.0 + 1.4 * vec2(soft(uv * 3.0).y, soft(uv * 3.0 + 0.37).y), c = floor(x), f = x - c, rel = vec2(0.0);
  float a = 9.0, b = 9.0; vec4 id = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(i, j); vec4 r = h4(mod(c + o, 46.0) + 2.0); vec2 v = o + r.xy - f; float d = dot(v, v) - 0.35 * r.z;
    if (d < a) { b = a; a = d; id = r; rel = v; } else b = min(b, d);
  }
  float t = id.w * TAU, s = sin(t), k = cos(t); vec2 q = vec2(k * rel.x + s * rel.y, k * rel.y - s * rel.x); q.y = abs(q.y);
  float fern = sin((q.x * 0.9 + q.y * 1.4) * 21.0) * ss(0.0, 0.25, q.y) * 0.5 + 0.5, rim = ss(0.10, 0.0, b - a);
  float wash = runs(uv, 1.0) * ss(-0.5, 0.5, n.x), film = sat(0.25 + 0.65 * ss(-0.3, 0.7, n.x + 0.3 * m.x) + 0.5 * wash),
    bloom = ss(0.42, 0.75, m.x + 0.5 * g.y + 0.5 * wash);
  float facet = 0.50 + 0.26 * (id.x - 0.5) + 0.07 * (fern - 0.5) - 0.05 * rim;
  C = mix(vec3(facet) * vec3(0.98, 1.0, 1.02), vec3(0.500, 0.505, 0.505) * (1.0 + 0.10 * m.x), film * 0.62) * (1.0 + 0.05 * sand(uv));
  C *= 1.0 - 0.26 * wash - 0.28 * ink(uv).g; C = mix(C, vec3(0.70, 0.70, 0.68), bloom * 0.5);
  R = mix(0.27 + 0.20 * id.y + 0.05 * fern, 0.56 + 0.05 * m.y, film * 0.75) + 0.20 * bloom;
  H = 0.9 * soft(uv + 0.6).y + 0.06 * dot(rel, id.xy - 0.5) + 0.05 * bloom;
}

/** Painted steel plate: a thick industrial coat with runs, chipped through to red primer and rust, rust weeping from the chips. */
void paint(vec2 uv, vec2 p) {
  vec4 n = N(uv, 2.0), m = N(uv, 6.0), g = N(uv, 14.0), c = V(uv + m.xy * 0.006, 3.0), e = V(uv + 0.3 + g.xy * 0.003, 7.0); float grit = sand(uv);
  float rub = N(uv + 0.43, 4.0).x * 0.50 + N(uv + 0.43, 9.0).y * 0.24 + n.x * 0.22, scratch = max(ink(uv).g, ink(uv.yx + 0.3).g),
    chip = rub + (c.z - 0.5) * 0.42 + (e.z - 0.5) * 0.26 + 0.10 * g.y + 0.30 * scratch * ss(-0.3, 0.4, rub) - 0.60;
  float film = ss(0.010, -0.010, chip), primer = ss(0.075, 0.050, chip) * (1.0 - film), bare = 1.0 - film - primer, lip = ss(-0.05, 0.0, chip) * film;
  // runs: where the coat went on too thick it sagged, and dried with a bead at the end
  float col = uv.x * 26.0 + 0.10 * soft(uv * vec2(3.0, 1.0)).w, i = floor(col); vec4 id = h4(vec2(mod(i, 26.0), 4.0));
  float y = fract(uv.y - id.x), len = 0.05 + 0.18 * id.y, dx = (col - i - 0.5) * 0.058 / 0.0045;
  float sag = step(0.62, id.z) * exp(-dx * dx) * ss(1.0 - len - 0.004, 1.0 - len, y) * ss(1.0, 1.0 - len * 0.8, y),
    bead = step(0.62, id.z) * exp(-dx * dx * 0.7 - sq((y - 1.0 + len) * 1.5 / 0.006));
  float above = N(uv + vec2(0.0, 0.045) + 0.43, 4.0).x * 0.60 + n.x * 0.22, weep = runs(uv + 0.19, 3.0) * ss(0.24, 0.56, above),
    grime = ss(-0.2, 0.9, N(uv + 0.6, 3.0).x + 0.3 * m.y);
  vec3 coat = vec3(0.785, 0.78, 0.765) * (1.0 + 0.030 * n.x + 0.025 * m.x + 0.02 * g.y) * (1.0 - 0.16 * scratch) * (1.0 - 0.14 * lip);
  coat *= mix(vec3(1.0), vec3(0.56, 0.52, 0.46), 0.13 * grime + 0.36 * runs(uv, 2.0) * ss(-0.6, 0.5, n.x));
  coat = mix(coat, vec3(0.42, 0.21, 0.10), 0.62 * weep);
  C = coat * film + vec3(0.235, 0.088, 0.060) * (0.9 + 0.3 * g.y) * primer + oxide(sat(0.42 + 0.6 * m.y + 0.35 * grit)) * bare;
  R = (0.34 + 0.10 * m.x + 0.16 * grime + 0.10 * weep) * film + 0.72 * primer + 0.90 * bare;
  H = film * (0.35 + 0.10 * g.y + 0.35 * lip + 0.28 * sag + 0.55 * bead - 0.18 * scratch) + bare * (0.45 * g.y + 0.35 * grit - 0.25)
    + 0.56 * soft(uv + 0.5).y;
}

/** Steel given up on: scabs of black scale that crack, curl and drop off, a thinner skin below, blisters, orange powder where it is raw. */
void rust(vec2 uv, vec2 p) {
  vec4 n = N(uv, 2.0), m = N(uv, 6.0), g = N(uv, 14.0), l = N(uv + 0.3, 9.0), c = V(uv + m.xy * 0.010, 1.0), e = V(uv + 0.37 + g.xy * 0.004, 2.0),
    f = V(uv, 4.0), low = soft(uv * 2.0 + 0.3); float grit = sand(uv);
  float a = 1.15 * low.y + 0.40 * m.x + (c.z - 0.5) * 0.34 + 0.11 * g.y - 0.07,
    b = 0.8 * low.z + 0.40 * l.x + (e.z - 0.5) * 0.36 + 0.13 * g.y + 0.30 * a + 0.05;
  float plate = ss(-0.008, 0.008, a), skin = ss(-0.010, 0.010, b) * (1.0 - plate), raw = 1.0 - max(plate, skin),
    rim = exp(-max(a, 0.0) / 0.040) * plate, rim2 = exp(-max(b, 0.0) / 0.045) * skin;
  float crack = ss(0.055, 0.020, c.y + 0.02 * g.y) * step(0.45, c.w) * plate,
    dome = sqrt(max(0.0, 1.0 - sq(f.x / 0.34))) * step(0.72, f.z) * (1.0 - plate), run = runs(uv, 1.0),
    age = 0.50 + 0.30 * m.y + 0.30 * g.y + 0.40 * grit + 0.28 * n.x;
  C = oxide(sat(age + 0.12)) * raw + oxide(sat(age * 0.66)) * skin + oxide(sat(0.12 + 0.14 * l.y + 0.12 * g.y + 0.14 * grit + 0.10 * n.x))
    * vec3(1.10, 1.10, 1.16) * plate;
  C = mix(C, vec3(0.330, 0.140, 0.050) * (0.85 + 0.5 * g.y + 0.6 * grit), sat((0.62 * rim + 0.34 * rim2) * ss(-0.5, 0.4, l.y) + 0.34 * run * raw));
  C *= (1.0 - 0.55 * crack) * (1.0 - 0.28 * runs(uv + 0.6, 2.0)) * (1.0 - 0.16 * dome);
  R = 0.94 * raw + 0.86 * skin + (0.68 + 0.14 * m.x) * plate + 0.05 * grit;
  H = plate * (1.1 + 1.0 * rim + 0.7 * m.x) + skin * (-0.4 + 0.5 * rim2) - 1.2 * raw + 1.0 * dome - 1.6 * crack + 0.40 * g.y * (1.0 - 0.5 * plate)
    + 0.50 * grit * (1.0 - 0.6 * plate) + 0.3 * n.x;
}

/** Standing-seam copper after eighty years of rain: pale verdigris, brown where water runs, bare metal where it is rubbed. */
void copper(vec2 uv, vec2 p) {
  float pan = floor(p.x / 0.6 + 0.5), x = p.x - pan * 0.6, bay = mod(floor(p.x / 0.6), 3.0);
  vec4 id = h4(vec2(bay, 6.0)), n = N(uv + id.x, 3.0), m = N(uv, 7.0), g = N(uv, 15.0); float grit = sand(uv);
  x += 0.0008 * m.x; float seam = S(0.0065 - abs(x)), foot = S(0.0125 - x) * step(0.0, x) * (1.0 - seam),
    y = (fract(uv.y - id.y + 0.5) - 0.5) * 1.8 + 0.0012 * m.x, lock_ = step(0.0, y) * ss(0.03, 0.028, y);
  float run = runs(uv + id.z, 2.0), down = exp(min(y, 0.0) / 0.35) * step(y, 0.0), near = exp(-abs(x) / 0.035);
  float brown = ss(0.06, 0.80, run * (0.42 + 0.55 * down) + 0.30 * n.x + 0.16 * g.y + 0.34 * near * ss(-0.4, 0.5, n.y) - 0.02),
    pale = ss(0.10, 0.85, 0.75 * streak(uv + id.y, 2.0) + 0.55 * g.y + 0.35 * m.y);
  float tone = sat(0.45 + 0.22 * n.x + 0.45 * streak(uv + id.w, 1.0) + 0.24 * g.y + 0.25 * grit);
  vec3 green = mix(mix(vec3(0.150, 0.305, 0.250), vec3(0.330, 0.500, 0.420), tone), vec3(0.47, 0.60, 0.53), pale * 0.5);
  vec3 dark = mix(vec3(0.070, 0.045, 0.034), vec3(0.125, 0.105, 0.075), sat(0.5 + m.y));
  float rub = seam * ss(0.0045, 0.002, abs(x)) * ss(0.0, 0.5, m.y + 0.3 * n.x);
  C = mix(green, dark, brown * (0.62 + 0.22 * n.y)); C = mix(C, vec3(0.40, 0.19, 0.115), rub * 0.75);
  C *= 1.0 - 0.45 * ss(0.004, 0.0, abs(y)) - 0.35 * foot;
  R = mix(0.78 + 0.06 * m.y, 0.46, brown); R = mix(R, 0.34, rub);
  H = 24.0 * seam * (1.0 - 0.12 * sq(x / 0.0065)) + 9.0 * foot + 0.9 * lock_ + 1.2 * soft(uv + 0.3).y + 0.20 * g.y + 0.14 * grit;
}

/** Bar grating seen as a surface. Bearing bars every 30 mm, twisted cross bars every 100 mm. K = 0 where there is only air. */
void grate(vec2 uv, vec2 p) {
  vec4 n = N(uv, 2.0), m = N(uv, 7.0), g = N(uv, 14.0);
  float x = (fract(p.x / 0.030) - 0.5) * 0.030, y = (fract(p.y / 0.100) - 0.5) * 0.100, twist = cos(p.x / 0.030 * TAU);
  float bar = S(0.0027 - abs(x)), cross_ = S(0.0030 + 0.0008 * twist - abs(y)), solid_ = max(bar, cross_), weld = exp(-(sq(x) + sq(y)) / sq(0.005)),
    rust = ss(0.45, 0.75, 0.55 * weld + 0.6 * n.x + 0.35 * m.x + 0.25 * g.y);
  C = mix(vec3(0.46, 0.465, 0.465) * (1.0 + 0.12 * n.y + 0.10 * m.x + 0.12 * sand(uv)), oxide(sat(0.55 + 0.5 * g.y)), rust);
  C *= 1.0 + 0.22 * bar * ss(0.0010, 0.0026, abs(x));
  R = mix(0.42 + 0.10 * m.x, 0.88, rust); K = solid_;
  H = mix(-25.0, max(bar * (0.2 - 90.0 * abs(x)), cross_ * (-1.2 - sq(y / 0.003) * 0.8)) + 0.6 * weld, solid_);
}

/** Drainable louvre: blades every 75 mm lean outwards at the bottom, end in a rolled lip, and leave a black slot above. */
void louvre(vec2 uv, vec2 p) {
  float s = p.y / 0.075, i = floor(s), t = s - i; vec4 id = h4(vec2(mod(i, 8.0), 12.0)), n = N(uv, 3.0), m = N(uv, 8.0), g = N(uv, 15.0);
  t += 0.010 * (id.x - 0.5) + 0.006 * soft(vec2(uv.x * 2.0, id.w)).x;
  float px = uTile * uUv / 0.075, slot = ss(0.700 - px, 0.700 + px, t), lip = ss(0.13, 0.10, t), face = sat((t - 0.12) / 0.58),
    rib = S(0.0015 - abs(fract(uv.x + 0.25) * 0.6 - 0.3));
  float drip = runs(uv, 3.0), dust = ss(0.45, 0.0, face) * ss(-0.5, 0.6, n.x) * 0.45 + 0.30 * ss(-0.1, 0.8, m.x + 0.4 * n.y),
    chip = ss(0.74, 0.80, m.x * 0.8 + 0.40 * g.y + 0.35 * n.x + 0.22 * lip);
  vec3 coat = vec3(0.775, 0.77, 0.75) * (0.97 + 0.06 * id.y + 0.03 * n.x) * mix(vec3(1.0), vec3(0.45, 0.415, 0.36), sat(dust + 0.32 * drip))
    * (1.0 - 0.5 * ss(0.55, 0.70, t));
  coat = mix(coat, vec3(0.20, 0.085, 0.045), chip); C = mix(coat, vec3(0.04 + 0.05 * rib), slot); R = mix(0.38 + 0.38 * dust + 0.10 * m.y, 0.8, slot);
  K = 1.0 - 0.82 * slot;
  H = mix(mix(-1.0 - 19.0 * face, -3.4 * sq(1.0 - t / 0.055), lip), -29.0 + 4.0 * rib, slot) + 0.10 * g.y;
}
`;

const WOOD = /* glsl */ `
/**
 * A board sawn from a log. uv: tile coordinates with x along the grain; q: metres from the middle of the board; id: its random numbers.
 * The heart of the tree lies a few centimetres below the board and wanders, and that is what draws the long arches. Returns late wood
 * (the hard dark lines), knots, splits and loose fibre.
 */
vec4 sawn(vec2 uv, vec2 q, vec4 id, float gap) {
  vec4 wander = soft(vec2(uv.x + id.z, id.x * 7.0));
  vec2 own = uv + id.zw, heart = vec2((id.w - 0.5) * 0.11 + 0.06 * wander.y, 0.012 + 0.045 * id.y + 0.085 * (wander.x + 0.45));
  vec2 k = vec2((fract(uv.x - id.y + 0.5) - 0.5) * uTile, q.y - (id.w - 0.5) * 0.07);
  float kd = length(k * vec2(0.8, 1.0)) + step(id.x, 0.62) * 9.0, bulge = exp(-sq(kd / 0.022));
  float r = length(vec2(q.y - heart.x, heart.y)) + 0.0030 * streak(own.yx, 1.0) + 0.013 * bulge, w = gap * (0.8 + 0.5 * id.y), ph = r / w,
    t = fract(ph);
  float fade = ss(0.55, 0.22, abs(q.y - heart.x) / r / w * uTile * uUv), late = mix(0.35, ss(0.15, 0.85, t) * ss(1.0, 0.90, t), fade);
  float knot = ss(0.0125, 0.0105, kd); late = mix(late, 0.5 + 0.5 * sin(kd * 2400.0), knot);
  float split = ss(0.62, 0.70, streak(own.yx + 0.31, 3.0) + 0.30 * N(own, 2.0).x);
  return vec4(late, knot, split, streak(own.yx + 0.1, 5.0));
}

/** Horizontal planks, silvered by the weather: raised grain, splits, iron nails that have wept black. */
void wood(vec2 uv, vec2 p) {
  float row = floor(p.y / 0.15); vec4 id = h4(vec2(mod(row, 8.0), 2.0)), n = N(uv, 3.0), m = N(uv, 8.0);
  float grit = sand(uv), joint = step(0.4, id.w), cut = (fract(uv.x - id.z + 0.5) - 0.5) * 1.2 + (1.0 - joint) * 9.0;
  vec2 q = vec2(p.x, p.y - (row + 0.5) * 0.15); vec4 w = sawn(vec2(joint > 0.5 ? fract(uv.x - id.z) * 0.87 : uv.x, uv.y), q, id, 0.0062);
  float e = 0.0728 - abs(q.y) + 0.0010 * m.x, d = min(e, abs(cut) - 0.0014), face = S(d);
  vec2 nail = vec2((fract(p.x / 0.6 + 0.25) - 0.5) * 0.6 + (id.x - 0.5) * 0.016, abs(q.y + 0.004 * (id.y - 0.5)) - 0.042);
  float nd = length(nail) - 0.0042, head = S(-nd);
  float weep = exp(-sq(nail.x / 0.006)) * ss(0.012, -0.03, q.y) * 0.6 + exp(-max(nd, 0.0) / 0.007);
  float grey = sat(0.62 + 0.55 * (id.w - 0.5) + 0.35 * n.x + 0.25 * m.x);
  vec3 early = mix(vec3(0.285, 0.185, 0.110), vec3(0.330, 0.305, 0.270), grey),
    lateC = mix(vec3(0.140, 0.080, 0.046), vec3(0.165, 0.148, 0.128), grey);
  vec3 body = mix(early, lateC, w.x * 0.85) * (0.80 + 0.42 * id.y) * (1.0 + 0.28 * w.w + 0.12 * grit + 0.10 * n.x);
  body = mix(body, vec3(0.085, 0.052, 0.034) * (0.7 + 0.7 * w.x), w.y * 0.85);
  body *= 1.0 - 0.72 * w.z; body *= mix(vec3(1.0), vec3(0.30, 0.30, 0.31), sat(weep * 0.75)); body *= 1.0 - 0.30 * exp(-max(d, 0.0) / 0.006);
  body = mix(body, vec3(0.105, 0.060, 0.040) * (1.0 + grit), head); C = mix(vec3(0.035, 0.030, 0.026), body, face);
  R = mix(0.95, 0.80 - 0.12 * w.x + 0.10 * w.z, face);
  H = mix(-7.5, (id.z - 0.5) * 1.8 - 14.0 * sq(q.y / 0.15) * (id.x - 0.3) + 0.55 * w.x + 0.30 * w.w - 2.2 * w.z + 0.12 * grit + 0.4 * w.y
    - 2.2 * ss(0.006, 0.0, d) + head * 0.5, face);
}

/** Cedar staves of a roof tank, upright. Always damp: black runs from the joints, lime where it leaks, algae that thins out upwards. */
void stave(vec2 uv, vec2 p) {
  float col = floor(p.x / 0.12); vec4 id = h4(vec2(mod(col, 20.0), 7.0)), n = N(uv, 3.0), m = N(uv, 8.0), g = N(uv, 14.0); float grit = sand(uv);
  vec2 q = vec2(p.y, p.x - (col + 0.5) * 0.12);
  vec4 w = sawn(uv.yx, q, id, 0.0085);
  float d = 0.0592 - abs(q.y) + 0.0006 * m.x, face = S(d), wash = runs(uv, 2.0),
    leak = exp(-max(d, 0.0) / 0.009) * ss(-0.1, 0.6, streak(uv + 0.4, 1.0));
  float grey = sat(0.40 + 0.5 * (id.w - 0.5) + 0.4 * n.x), low = 0.5 + 0.5 * cos(uv.y * TAU);
  vec3 early = mix(vec3(0.225, 0.130, 0.078), vec3(0.245, 0.215, 0.180), grey),
    lateC = mix(vec3(0.115, 0.060, 0.038), vec3(0.120, 0.100, 0.082), grey);
  vec3 body = mix(early, lateC, w.x * 0.8) * (0.78 + 0.46 * id.y) * (1.0 + 0.26 * w.w + 0.12 * grit);
  body = mix(body, vec3(0.06, 0.036, 0.026), w.y * 0.8) * (1.0 - 0.65 * w.z);
  body *= mix(vec3(1.0), vec3(0.24, 0.225, 0.215), sat(0.70 * wash * ss(-0.6, 0.4, n.x) + 0.75 * leak));
  float lime = ss(0.55, 0.85, leak * 0.8 + 0.5 * g.y + 0.35 * m.x) * 0.5; body = mix(body, vec3(0.40, 0.385, 0.35), lime);
  float algae = ss(0.25, 0.85, low * 0.50 + 0.60 * n.x + 0.35 * m.y + 0.25 * g.y + 0.30 * exp(-max(d, 0.0) / 0.012) - 0.12);
  body = mix(body, mix(vec3(0.040, 0.050, 0.024), vec3(0.092, 0.108, 0.045), sat(0.5 + g.y + grit)), algae * 0.62);
  C = mix(vec3(0.032, 0.028, 0.025), body, face); R = mix(0.9, 0.78 - 0.14 * wash - 0.08 * w.x + 0.10 * algae, face);
  H = mix(-6.0, (id.z - 0.5) * 1.4 + 0.45 * w.x + 0.25 * w.w - 1.8 * w.z + 0.12 * grit + 0.25 * algae * (1.0 + g.y) - 2.0 * ss(0.005, 0.0, d), face);
}

/** Where shingle i of course r begins, in shingle widths: anything from narrow to wide. */
float seamAt(float i, float r) { return i + (h1(vec2(mod(i, 9.0), r) + 0.5) - 0.5) * 0.72; }
/** Sawn cedar shingles, 150 mm to the weather, all widths, cupped and split by sixty summers. */
void shingle(vec2 uv, vec2 p) {
  float s = p.y / 0.15, row = floor(s), grit = sand(uv); vec4 n = N(uv, 3.0), m = N(uv, 8.0), g = N(uv, 15.0); vec2 q = vec2(0.0);
  vec4 id = vec4(0.0); float w = 1.0;
  // the lower edge is uneven, so a point near it may still belong to the course above
  for (int j = 0; j < 2; j++) {
    float r = mod(row + float(j), 8.0), x = uv.x * 9.0 + 0.37 * r, i = floor(x);
    if (x < seamAt(i, r)) i -= 1.0; else if (x >= seamAt(i + 1.0, r)) i += 1.0;
    float lo = seamAt(i, r), hi = seamAt(i + 1.0, r); vec4 k = h4(vec2(mod(i, 9.0), r) + 31.0);
    float y = (s - row - float(j)) * 0.15 + 0.013 * (k.x - 0.5) + 0.0016 * m.x;
    if (j == 0 || y > 0.0) { id = k; w = hi - lo; q = vec2((x - lo) / w - 0.5, y); }
  }
  float edge = (0.5 - abs(q.x)) * w * 0.1333 - 0.0016 + 0.0007 * m.y, face = S(edge), up = sat(q.y / 0.17); vec2 own = uv + id.xy;
  float f = streak(own, 4.0), b = streak(own + 0.4, 1.0), split = ss(0.52, 0.62, streak(own + 0.2, 3.0) + 0.15 * (1.0 - up)),
    grey = sat(0.55 + 0.7 * (id.z - 0.5) + 0.35 * n.x);
  vec3 body = mix(vec3(0.205, 0.128, 0.080), vec3(0.265, 0.245, 0.215), grey) * (0.66 + 0.68 * id.w) * (1.0 + 0.42 * f + 0.22 * b + 0.12 * grit);
  body *= (1.0 - 0.62 * split) * mix(0.62, 1.0, ss(0.0, 0.05, q.y)) * mix(1.0, 0.55, ss(0.10, 0.15, q.y));
  body *= 1.0 - 0.3 * ss(-0.1, 0.7, n.x + 0.4 * m.x);
  float moss = ss(0.30, 0.62, 0.45 * n.y + 0.35 * m.x + 0.40 * ss(0.006, 0.0, edge) + 0.35 * ss(0.11, 0.15, q.y) + 0.2 * g.y);
  body = mix(body, mix(vec3(0.036, 0.042, 0.020), vec3(0.090, 0.098, 0.040), sat(0.5 + g.y + grit)), moss * 0.75);
  C = mix(vec3(0.036, 0.031, 0.027), body, face); R = 0.84 - 0.06 * f + 0.08 * moss;
  float curl = (id.x - 0.35) * 26.0 * sq(q.x) * (1.0 - up);
  H = mix(-8.0 + 4.0 * (1.0 - up), 9.0 * (1.0 - up) - 2.0 + (id.y - 0.5) * 2.4 + curl + 0.55 * f + 0.3 * b - 2.2 * split * (1.0 - 0.5 * up)
    + 0.15 * grit - 1.4 * ss(0.004, 0.0, edge) - 1.2 * ss(0.004, 0.0, q.y) + 0.8 * moss * (0.6 + g.y), face);
}

/** Plywood hoarding, one 1.22 m sheet per tile: the wild figure of peeled veneer, boat-shaped repairs, screws, and the mill's stamp. */
void ply(vec2 uv, vec2 p) {
  uv = fract(uv); vec4 n = N(uv, 3.0), m = N(uv, 8.0), g = N(uv, 15.0); float grit = sand(uv); vec2 c = abs(uv - 0.5) * uTile;
  float d = 0.61 - max(c.x, c.y) - 0.0012;
  // a few plugs shaped like little boats, their grain never matching
  float plug = 9.0; vec2 slip = vec2(0.0);
  for (int i = 0; i < 3; i++) {
    vec4 r = h4(vec2(i, 21.0)); vec2 q = (uv - 0.12 - 0.76 * r.xy) * uTile; float b = length(vec2(abs(q.x) + 0.028, q.y * 0.62)) - 0.044;
    if (b < plug) { plug = b; slip = r.zw; }
  }
  float in_ = S(-plug); vec2 v = uv + slip * in_ * 0.37;
  // the sheet ends at the edge of the tile, so its figure need not repeat there
  float x = v.x * 9.0 + 2.6 * soft(vec2(v.x, v.y * 0.5) + 0.3).x + 1.7 * soft(vec2(v.x, v.y * 0.4) + 0.7).z + 0.10 * streak(v, 1.0);
  float t = fract(x * 1.6), late = ss(0.25, 0.92, t) * ss(1.0, 0.94, t), fibre = streak(v, 5.0),
    check = 0.7 * ss(0.72, 0.82, streak(v + 0.4, 5.0) + 0.2 * n.y);
  vec3 body = mix(vec3(0.465, 0.325, 0.195), vec3(0.315, 0.185, 0.095), late * 0.72) * (1.0 + 0.16 * fibre + 0.06 * n.x + 0.06 * grit);
  body *= (1.0 - 0.5 * check) * (1.0 - 0.5 * ss(0.0010, 0.0, abs(plug)));
  float damp = ss(0.0, 0.8, n.x + 0.4 * m.x) * 0.30 + 0.45 * exp(-d / 0.025) * ss(-0.5, 0.5, m.x) + 0.28 * runs(uv, 1.0);
  body *= mix(vec3(1.0), vec3(0.42, 0.37, 0.33), sat(damp)); body = mix(body, vec3(dot(body, vec3(0.33))) * 1.1, 0.30 + 0.25 * m.x);
  float stamp = ink(uv).b * step(c.x / uTile, 0.17) * step(c.y / uTile, 0.11) * ss(0.45, -0.35, g.y + 0.6 * fibre);
  body = mix(body, vec3(0.045, 0.055, 0.115), stamp * 0.80);
  vec2 s = vec2(0.61 - max(c.x, c.y) - 0.022, (fract(min(c.x, c.y) / 0.244) - 0.5) * 0.244); float sd = length(s) - 0.0045, screw = S(-sd);
  body = mix(body, vec3(0.12, 0.075, 0.05), max(screw, 0.5 * exp(-max(sd, 0.0) / 0.004)));
  C = mix(vec3(0.034, 0.030, 0.026), body, S(d)); R = mix(0.76 - 0.10 * late + 0.06 * damp - 0.12 * stamp, 0.5, screw);
  H = mix(-3.6, 0.9 * soft(uv).x + 0.22 * late + 0.16 * fibre - 0.9 * check + 0.10 * grit - 0.9 * screw - 0.5 * ss(0.0014, 0.0, abs(plug))
    - 0.8 * ss(0.003, 0.0, d), S(d));
}
`;

export const GROUPS = [
  { layers: ['brick', 'brickpaint', 'stone', 'panel', 'paver', 'walltile'], code: MASONRY },
  { layers: ['concrete', 'stucco', 'rubber', 'canvas'], code: PLASTER },
  { layers: ['tar', 'gravel', 'membrane'], code: ROOFING },
  { layers: ['corrugated', 'galv', 'paint', 'rust', 'copper', 'grate', 'louvre'], code: METAL },
  { layers: ['wood', 'stave', 'shingle', 'ply'], code: WOOD },
];

/** One program that can paint every layer of a group. */
export const generator = (group, names) => /* glsl */ `${HEAD}${group.code}
void main() {
  vec2 uv = vUv, p = uv * uTile;
  ${group.layers.map((n) => `if (uLayer == ${names.indexOf(n)}) ${n}(uv, p);`).join('\n  else ')}
  oCol = vec4(pow(sat(C), vec3(1.0 / 2.2)), sat(R));
  float h = floor(sat((H - uRelief.x) / (uRelief.y - uRelief.x)) * 65535.0 + 0.5), hi = floor(h / 256.0);
  oAux = vec4(hi / 255.0, (h - hi * 256.0) / 255.0, K, 1.0);
}`;
