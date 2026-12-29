// The city shader. Every wall, roof, pipe and lamp is an instance of a simple shape drawn with this one program.
// Surfaces come from the material forge's texture arrays; windows, puddles, rain rings and hail are computed per pixel.
import { GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_LAMPS, GLSL_SHADOW, GLSL_RIPPLE, GLSL_IGN } from './common.js';

/** Instance layout: aI0 = position, seed | aI1 = quaternion | aI2 = scale, emissive | aI3 = colour, needs power | aI4 = material, a, b, animation */
export const INSTANCE_VERTEX = /* glsl */ `
in vec3 position; in vec4 normal; // normal.w = shape kind: 0 box, 1 round, 2 leaves, 3 anything else
in vec4 aI0; in vec4 aI1; in vec4 aI2; in vec4 aI3; in vec4 aI4;
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 spin(vec3 p, int axis, float a) {
  float c = cos(a), s = sin(a);
  return axis == 1 ? vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z) : vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
}
/** Animates a local point (already scaled to metres) according to the instance's animation id. */
void animate(inout vec3 l, inout vec3 n, int an, float seed, vec3 k) {
  float t = uTime + seed * 40.0;
  if (an == 1) { l = spin(l, 1, t * 7.0); n = spin(n, 1, t * 7.0); }
  else if (an == 2) { l = spin(l, 2, t * 5.0); n = spin(n, 2, t * 5.0); }
  else if (an == 6) { l = spin(l, 1, t * 0.7); n = spin(n, 1, t * 0.7); }
  else if (an == 3) { float h = 0.5 - l.y / k.y; l.xz += uWind * 0.012 * h * (1.0 + sin(t * 1.7)) * k.y; }
  else if (an == 4) { float h = 0.5 - l.y / k.y; l.z += (sin(l.x * 2.1 + t * 3.1) * 0.10 + sin(l.y * 2.7 - t * 2.3) * 0.06) * h * (0.5 + length(uWind) * 0.12); }
  else if (an == 5) { l.y += sin(t * 0.9) * 0.18; }
}
`;

const VERT = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform mat4 viewMatrix, projectionMatrix;
invariant gl_Position;
${INSTANCE_VERTEX}
out vec3 vW; out vec3 vL; out vec3 vN; out vec3 vNo;
flat out vec3 vK; flat out vec4 vCol; flat out vec4 vMat; flat out vec2 vES; flat out vec4 vQ; flat out float vKind;
void main() {
  vec3 l = position * aI2.xyz, n = normalize(normal.xyz / max(aI2.xyz, vec3(1e-4)));
  int an = int(aI4.w * 255.0 + 0.5);
  vL = l; vNo = normal.xyz; vKind = normal.w;
  if (an > 0) animate(l, n, an, aI0.w, aI2.xyz);
  vec3 w = qrot(aI1, l) + aI0.xyz;
  vW = w; vN = qrot(aI1, n); vK = aI2.xyz; vQ = aI1;
  vCol = vec4(pow(aI3.rgb, vec3(2.2)), aI3.a);
  vMat = vec4(aI4.xyz * 255.0, an == 7 ? 1.0 : 0.0);
  vES = vec2(aI2.w, aI0.w);
#ifdef PIXEL
  // strips and bulbs of light are never smaller than a pixel, or they break up into dots that crawl when the camera moves; they get dimmer by the same factor instead
  if (int(aI4.x * 255.0 + 0.5) == 34) {
    float px = max(distance(w, uCam) * PIXEL / (projectionMatrix[1][1] * uRes.y), 1e-4);
    vec3 part = min(aI2.xyz / px, vec3(1.0));
    w += qrot(aI1, position * (max(aI2.xyz, vec3(px)) - aI2.xyz));
    vES.x *= part.x * part.y * part.z / max(min(part.x, min(part.y, part.z)), 1e-6); // the two longer sides are the ones that are seen
  }
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const SURFACE = /* glsl */ `
struct Surf { vec3 alb; float rough; float metal; vec3 emi; vec3 N; float puddle; float glass; float porous; float spec; float ao; float height; bool hole; };
/** Where we are on this face: metres along it, its size, tangent frame, view direction in that frame, screen derivatives. */
struct Face { vec2 uv; vec2 size; vec3 T; vec3 B; vec3 N; vec3 V; vec2 dx; vec2 dy; float dist; bool up; };

float aaBox(vec2 f, vec2 lo, vec2 hi, vec2 w) {
  vec2 a = smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f));
  return a.x * a.y;
}
/** Thin line every 1 unit of x, w = half width, fw = pixel size: antialiased, and faded once it is thinner than a pixel. */
float gridLine(float x, float w, float fw) {
  float d = abs(fract(x - 0.5) - 0.5), l = 1.0 - smoothstep(w - fw, w + fw, d);
  return mix(l, saturate(w * 2.0), saturate(fw * 1.6 - 0.35));
}

/** Samples a forged material into the surface. flags bit 0 turns the texture by 90 degrees. */
void forged(inout Surf s, Face f, int layer, vec3 tint, float seed, bool turn) {
  vec4 mt = table(layer, 2); float k = 1.0 / mt.x;
  vec2 uv = f.uv * k, dx = f.dx * k, dy = f.dy * k; vec3 T = f.T, B = f.B;
  if (turn) { uv = vec2(uv.y, -uv.x); dx = vec2(dx.y, -dx.x); dy = vec2(dy.y, -dy.x); vec3 t = T; T = B; B = -t; }
  uv += floor(vec2(fract(seed * 17.3), fract(seed * 5.7)) * 8.0) / 8.0;
  vec4 a = textureGrad(uMatAlb, vec3(uv, float(layer)), dx, dy), m = textureGrad(uMatSrf, vec3(uv, float(layer)), dx, dy);
  // the same texture again, much larger, breaks up repetition
  float broad = textureGrad(uNoise, f.uv * 0.031 + seed * 3.0, f.dx * 0.031, f.dy * 0.031).r;
  s.alb = pow(a.rgb, vec3(2.2)) * tint * (0.78 + 0.44 * broad);
  float fade = smoothstep(25.0, 90.0, f.dist); vec2 n = (m.rg * 2.0 - 1.0) * (1.0 - fade);
  s.rough = saturate(a.a + (broad - 0.5) * 0.12); s.rough = sqrt(s.rough * s.rough + mt.w * fade); // relief too far away to see turns into roughness
  s.N = normalize(f.N * sqrt(max(0.05, 1.0 - dot(n, n))) + T * n.x + B * n.y);
  s.height = m.b; s.ao = mix(1.0, m.a, 0.85);
  s.metal = mt.y; s.porous = mt.z;
}

/** Colour of the light in a room: mostly warm bulbs at home, neutral tubes in offices, the odd television. */
vec3 roomLight(float h, bool office) {
  if (office) h = 0.55 + h * 0.42;
  if (h < 0.46) return vec3(1.0, 0.60, 0.29);
  if (h < 0.76) return vec3(1.0, 0.70, 0.41);
  if (h < 0.89) return vec3(1.0, 0.83, 0.62);
  if (h < 0.965) return vec3(0.84, 0.93, 1.0);
  return vec3(0.30, 0.46, 1.0) * 0.6;
}

/**
 * Turns a plain wall into one with windows. Openings are really set back into the wall (the view ray is followed to the recessed plane,
 * so jambs and sills appear as you move) and lit rooms are boxes traced behind the glass.
 */
void facade(inout Surf s, Face f, int style, float lit, float seed, float pw) {
  int row = 64 + style * 4; vec4 A = table(row, 2), R = table(row + 1, 2), C = table(row + 2, 2), E = table(row + 3, 2);
  vec2 bay = vec2(f.size.x / max(1.0, floor(f.size.x / A.x + 0.5)), A.y);
  float down = f.size.y * 0.5 - f.uv.y, top = 1.25;
  vec2 q = vec2(f.uv.x + f.size.x * 0.5, down - top) / bay, c = floor(q), g = q - c;
  vec2 fw = max(vec2(abs(f.dx.x) + abs(f.dy.x), abs(f.dx.y) + abs(f.dy.y)) / bay, vec2(1e-5));
  float far = smoothstep(0.30, 0.80, max(fw.x, fw.y));
  float h = hash12(c + seed * 613.0), h2 = hash12(c.yx * 1.7 + seed * 197.0), h3 = hash12(c + seed * 71.0 + 9.1), h4 = hash12(c * 1.3 + seed * 401.0 + 3.7);
  float wall = step(0.0, down - top) * step(A.w, h3), office = step(1.5, E.w);
  bool isOffice = office > 0.5, arched = E.w > 0.5 && E.w < 1.5;

  float area = (R.z - R.x) * (R.w - R.y) * (1.0 - A.w) * step(0.0, down - top);
  float want = lit * mix(0.16, 1.0, pw);
  float on = step(1.0 - want, h);
  if (isOffice) { float fl = hash12(vec2(c.y * 3.1, seed * 91.0)); on = max(step(1.0 - want * 0.55, h), step(1.0 - want * 0.30, fl) * step(0.12, h4)); }
  float bright = exp2(mix(-2.6, 0.75, h4)) * E.z;
  vec3 lamp = roomLight(h2, isOffice);
  if (h2 > 0.965 && !isOffice) bright *= 0.7 + 0.5 * hash12(vec2(floor(uTime * 5.0), seed + h));

  // stone sills and lintels, and the dirt that runs down from them
  float sillY = R.w + 0.02, sx = aaBox(g, vec2(R.x - 0.035, 0.0), vec2(R.z + 0.035, 1.0), fw * 0.7);
  float sill = sx * smoothstep(sillY - 0.022 - fw.y, sillY - 0.022, g.y) * (1.0 - smoothstep(sillY + 0.022, sillY + 0.022 + fw.y, g.y)) * wall * E.x;
  float lint = sx * smoothstep(R.y - 0.075 - fw.y, R.y - 0.075, g.y) * (1.0 - smoothstep(R.y - 0.005, R.y - 0.005 + fw.y, g.y)) * wall * E.x * (arched ? 0.0 : 1.0);
  float run = texture(uNoise, vec2(f.uv.x * 1.1, f.uv.y * 0.05 + seed)).g * (1.0 - smoothstep(0.0, 0.5, g.y - sillY)) * step(sillY, g.y) * sx * wall;
  s.alb *= 1.0 - 0.55 * run * (1.0 - far);
  s.alb = mix(s.alb, vec3(0.42, 0.40, 0.37), max(sill, lint * 0.8) * (1.0 - far));
  s.N = normalize(mix(s.N, f.N, max(sill, lint) * 0.8));

  vec3 glassCol = vec3(0.010, 0.013, 0.016), emi = vec3(0.0);
  float glassMask = 0.0;
  if (far < 0.995) {
    vec2 lo = R.xy, hi = R.zw;
    float open = aaBox(g, lo, hi, fw * 0.6) * wall;
    float bow = 1.0;
    if (arched) { vec2 k = vec2((g.x - (lo.x + hi.x) * 0.5) * bay.x, (g.y - lo.y) * bay.y); float r = (hi.x - lo.x) * 0.5 * bay.x; bow = 1.0 - smoothstep(-fw.x * bay.x, fw.x * bay.x, max(length(k - vec2(0.0, r)) - r, -(k.y - r) - 1e3 * step(r, k.y))); if (k.y > r) bow = 1.0; open *= bow; }
    if (open > 0.01) {
      // follow the ray to the glass plane
      vec2 slip = -f.V.xy / max(f.V.z, 0.08) * A.z; vec2 r2 = g + vec2(slip.x, -slip.y) / bay;
      vec2 over = max(lo - r2, vec2(0.0)) + max(r2 - hi, vec2(0.0));
      if (over.x + over.y > 0.0) {
        // jamb, sill or head: the wall turning inwards
        bool side = over.x * bay.x > over.y * bay.y; float t = side ? over.x * bay.x : over.y * bay.y;
        vec3 n = side ? f.T * (r2.x < lo.x ? 1.0 : -1.0) : f.B * (r2.y > hi.y ? 1.0 : -1.0);
        s.N = normalize(mix(s.N, n + f.N * 0.15, open)); s.alb = mix(s.alb, s.alb * 0.75, open); s.ao *= mix(1.0, 0.55, open); s.puddle = 0.0;
      } else {
        vec2 w = (r2 - lo) / (hi - lo), sizeW = (hi - lo) * bay, fg = fw / (hi - lo);
        vec2 pane = w * C.xy, pf = abs(fract(pane + 0.5) - 0.5) * sizeW / C.xy, edge = min(w, 1.0 - w) * sizeW, px = fw * bay;
        float bar = 1.0 - smoothstep(C.z * 0.5, C.z * 0.5 + px.x * 1.2, C.x > 1.5 ? pf.x : 9.0); bar = max(bar, 1.0 - smoothstep(C.z * 0.5, C.z * 0.5 + px.y * 1.2, C.y > 1.5 ? pf.y : 9.0));
        bar = max(bar, 1.0 - smoothstep(C.z, C.z + max(px.x, px.y), min(edge.x, edge.y)));
        bar *= 1.0 - far;
        vec3 room = vec3(0.0);
        // what hangs in the window: a blind lowered some way, curtains pulled from both sides, or nothing
        float kind = hash12(c + seed * 33.0), has = step(1.0 - E.y, kind), drop = floor(hash12(c * 2.1 + seed) * 5.0) / 4.0;
        float cover, folds;
        if (h3 * 7.0 - floor(h3 * 7.0) < 0.55) { cover = step(w.y, drop); folds = 0.86 + 0.14 * sin(w.y * sizeW.y * 95.0) * (1.0 - smoothstep(0.2, 0.7, px.y * 15.0)); }
        else { float pull = 0.14 + 0.36 * drop; cover = max(step(w.x, pull), step(1.0 - pull, w.x)); folds = 0.72 + 0.28 * sin(r2.x * bay.x * 34.0 + 2.0 * sin(w.y * 3.0)); }
        cover *= has;
#ifndef REFL
        if (on > 0.5 && f.dist < 120.0 && cover < 0.5) {
          vec3 dim = vec3(bay, 3.4 + 2.4 * h3), ro = vec3(r2.x * bay.x, (1.0 - r2.y) * bay.y, 0.0), rd = vec3(-f.V.x, -f.V.y, max(f.V.z, 0.06));
          vec3 t3 = (vec3(rd.x > 0.0 ? dim.x : 0.0, rd.y > 0.0 ? dim.y : 0.0, dim.z) - ro) / (rd + vec3(1e-5));
          float t = min(t3.x, min(t3.y, t3.z)); vec3 hp = ro + rd * t;
          vec3 lp = vec3(dim.x * (0.3 + 0.4 * h), dim.y - (isOffice ? 0.1 : 0.75), dim.z * (0.3 + 0.35 * h4));
          float fall = 1.9 / (0.7 + dot(hp - lp, hp - lp) * 0.55);
          vec3 paintc = mix(vec3(0.72, 0.64, 0.54), 0.35 + 0.35 * vec3(h2, h3, h), 0.4);
          if (t3.y <= t3.x && t3.y <= t3.z) paintc = rd.y > 0.0 ? vec3(0.8) : vec3(0.20, 0.13, 0.08);
          else if (t3.z < t3.x) { // back wall: a doorway, a picture
            vec2 b = hp.xy / dim.xy; float dw = aaBox(b, vec2(0.12 + h3 * 0.5, 0.0), vec2(0.30 + h3 * 0.5, 0.64), vec2(0.01)), pic = aaBox(b, vec2(0.55 - h * 0.3, 0.42), vec2(0.78 - h * 0.3, 0.68), vec2(0.008));
            paintc *= 1.0 - 0.75 * dw - 0.4 * pic;
          }
          room = lamp * paintc * fall * bright;
          vec3 oc = ro - lp; float b0 = dot(oc, rd), rr = isOffice ? 0.02 : 0.13, disc = b0 * b0 - dot(rd, rd) * (dot(oc, oc) - rr * rr); // the shade of the lamp itself
          if (disc > 0.0) room = lamp * (2.5 + bright * 2.5);
          // furniture near the glass and, now and then, somebody looking out
          float tz = (0.6 + h3 * 1.3) / rd.z; vec3 fp = ro + rd * tz;
          float seat = step(fp.y, 0.45 + 0.6 * step(0.55, hash12(vec2(floor(fp.x * 1.7 + h * 9.0), seed + c.y))));
          vec2 pp = vec2(fp.x - dim.x * (0.3 + 0.4 * h2), fp.y);
          float body = step(0.965, h3) * max(step(length((pp - vec2(0.0, 0.95)) * vec2(1.0, 0.36)), 0.24), step(length(pp - vec2(0.0, 1.60)), 0.115));
          room *= 1.0 - 0.9 * step(tz, t) * saturate(seat + body);
        } else
#endif
        if (on > 0.5) {
          // light through cloth: brightest around the lamp behind it
          vec2 lp = vec2(0.3 + 0.4 * h, 0.42); float glow = exp(-dot((w - lp) * vec2(1.1, 1.3), (w - lp) * vec2(1.1, 1.3)) * 2.6);
          room = lamp * bright * (cover > 0.5 ? (0.10 + 0.55 * glow) * folds : 0.42 + 0.3 * glow);
        }
        vec3 cloth = mix(vec3(0.42, 0.38, 0.32), vec3(0.30, 0.31, 0.33), h2) * folds;
        vec3 inside = mix(glassCol, cloth * 0.35, cover * 0.7);
        vec3 barCol = mix(vec3(0.035, 0.032, 0.030), vec3(0.52, 0.50, 0.46), C.w);
        s.alb = mix(s.alb, mix(inside, barCol, bar), open);
        emi = room * (1.0 - bar) * open;
        glassMask = open * (1.0 - bar);
        s.N = normalize(mix(s.N, f.N, open)); s.rough = mix(s.rough, mix(0.05, 0.4, bar), open); s.metal *= 1.0 - open; s.ao = mix(s.ao, 1.0, open);
      }
      // balcony railing in the plane of the wall
      if (A.z > 0.8) {
        float hgt = (1.0 - g.y) * bay.y, rail = max(gridLine(f.uv.x / 0.12, 0.09, fw.x * bay.x / 0.12) * step(hgt, 1.08), step(abs(hgt - 1.08), 0.03 + fw.y));
        rail *= step(hgt, 1.12) * open; s.alb = mix(s.alb, vec3(0.05), rail); emi *= 1.0 - rail; glassMask *= 1.0 - rail; s.N = normalize(mix(s.N, f.N, rail));
      }
    }
  }
  float keep = 1.0 - far;
  s.emi += emi * keep;
  s.emi += roomLight(0.3 + 0.4 * office, isOffice) * area * want * E.z * 0.30 * far;
  s.alb = mix(s.alb, mix(s.alb, glassCol, area), far);
  s.glass = max(glassMask * keep, far * area * 0.8);
  s.rough = mix(s.rough, 0.10, far * area);
  s.porous *= 1.0 - max(glassMask, far * area);
}

/** Fills the surface description for the material this instance uses. */
void material(inout Surf s, Face f, int id, vec3 No, float pw) {
  float seed = vES.y; int a = int(vMat.y + 0.5), b = int(vMat.z + 0.5);
  if (id < 32) {
    forged(s, f, id, vCol.rgb, seed, (a & 1) == 1);
    if (id == 22) s.hole = s.ao < 0.45 && max(length(f.dx), length(f.dy)) < 0.012; // you can look down through a grating
    s.puddle = f.up ? float(b >> 4) / 15.0 : 0.0;
    if (!f.up) { // dirt: in the joints, down from the top edge, up from the bottom
      float g = float(b & 15) / 15.0, streak = textureGrad(uNoise, vec2(f.uv.x * 0.42 + seed * 5.0, f.uv.y * 0.021), vec2(f.dx.x * 0.42, 0.0), vec2(f.dy.x * 0.42, 0.0)).r;
      float t = f.size.y * 0.5 - f.uv.y, soot = smoothstep(0.38, 0.75, streak) * (0.35 + 0.65 * exp(-t * 0.5)) + 0.5 * exp(-(f.size.y - t) * 1.6);
      s.alb *= mix(vec3(1.0), vec3(0.42, 0.40, 0.38), saturate(soot * g * 1.1)) * mix(1.0, 0.6 + 0.4 * s.ao, g);
    }
  } else if (id == 32) {
    if (abs(No.y) < 0.5) {
      forged(s, f, int(vES.x + 0.5), vCol.rgb, floor(seed * 64.0) / 64.0, false);
      float streak = textureGrad(uNoise, vec2(f.uv.x * 0.19 + seed * 5.0, f.uv.y * 0.012), vec2(f.dx.x * 0.19, 0.0), vec2(f.dy.x * 0.19, 0.0)).r, t = f.size.y * 0.5 - f.uv.y;
      s.alb *= mix(vec3(1.0), vec3(0.45, 0.43, 0.41), saturate(smoothstep(0.42, 0.78, streak) * (0.45 + 0.55 * exp(-t * 0.10)) + 0.35 * exp(-t * 1.1)));
      if (a == 3) { s.alb = mix(s.alb, vec3(0.010, 0.013, 0.015), 0.92); s.rough = 0.08; s.glass = 0.8; s.N = f.N; s.porous = 0.0; }
      facade(s, f, a, float(b) / 255.0, floor(seed * 4096.0) / 4096.0 + dot(floor(No + 0.5), vec3(0.13, 0.0, 0.37)), pw);
    }
  } else if (id == 33) {                           // dark glass
    s.alb = vec3(0.010, 0.013, 0.015) + vCol.rgb * 0.02; s.rough = 0.05; s.glass = 1.0; s.porous = 0.0;
  } else if (id == 34) {                           // light
    s.alb = vCol.rgb * 0.35; s.rough = 0.3; s.porous = 0.0;
    float on = vCol.a > 0.5 ? pw : 1.0;
    if (vMat.w > 0.5) on *= smoothstep(0.42, 0.5, abs(fract(uTime * 0.45 + seed) - 0.5) * 2.0 - 0.1);
    s.emi += vCol.rgb * vES.x * (0.02 + 0.98 * on);
  } else if (id == 35) {                           // still water
    s.alb = vCol.rgb * 0.10; s.rough = 0.02; s.puddle = 2.0; s.porous = 0.0;
  } else if (id == 36) {                           // leaves
    s.alb = vCol.rgb * (0.5 + 0.9 * texture(uNoise, vW.xz * 0.9 + vW.y * 0.7).g); s.rough = 0.42; s.porous = 0.3; s.spec = 0.05;
  } else if (id == 37) {                           // sign, billboard or screen
    s.alb = vec3(0.02); s.rough = 0.45; s.porous = 0.2; vec4 info = table(a, 1);
    if (abs(No.z) > 0.5) {
      vec2 u = f.uv / f.size + 0.5; u.y = 1.0 - u.y; vec4 r = table(a, 0); vec2 k = r.zw / f.size * vec2(1.0, -1.0), dx = f.dx * k, dy = f.dy * k;
      float clock = uTime / 4.2 + seed * 9.0, fr = floor(mod(clock, info.x)), wipe = info.x > 1.5 ? smoothstep(0.0, 0.10, fract(clock) - 0.0) : 1.0;
      if (info.x > 1.5 && u.x > wipe * 1.02) fr = mod(fr + info.x - 1.0, info.x); // pictures wipe across the screen
      vec4 t = textureGrad(uSigns, r.xy + u * r.zw + vec2(fr * r.z, 0.0), dx, dy);
      if (info.y > 0.5 && max(max(t.r, t.g), max(t.b, t.a)) < 0.035) discard;
      vec3 col = pow(t.rgb, vec3(2.2)); float on = vCol.a > 0.5 ? pw : 1.0;
      if (info.z > 0.5) { // light-emitting diodes up close, a flat bright picture from afar
        vec2 led = f.uv / 0.045, w2 = max((abs(f.dx) + abs(f.dy)) / 0.045, vec2(1e-4)); float dots = 1.0 - max(gridLine(led.x, 0.15, w2.x), gridLine(led.y, 0.15, w2.y)); col *= 0.40 + 0.85 * dots; s.glass = 0.35; s.rough = 0.2;
      }
      float buzz = seed > 0.9 && info.z < 0.5 ? step(0.10, fract(sin(floor(uTime * 13.0) + seed * 77.0) * 43758.5)) : 1.0;
      s.alb = col * (1.0 - t.a) * vCol.rgb; s.emi += col * t.a * vES.x * (0.03 + 0.97 * on) * buzz;
    } else if (info.y > 0.5) discard;
  } else if (id == 38) {                           // the red that marks a line
    forged(s, f, 13, vCol.rgb, seed, false);
    s.puddle = 0.0; s.emi += vCol.rgb * (0.012 + uHint * (0.8 + 0.4 * sin(uTime * 4.0 - f.dist * 0.25)));
  } else if (id == 39) {                           // cloth
    forged(s, f, 20, vCol.rgb, seed, false);
  }
}
`;

const FRAG = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 vW; in vec3 vL; in vec3 vN; in vec3 vNo;
flat in vec3 vK; flat in vec4 vCol; flat in vec4 vMat; flat in vec2 vES; flat in vec4 vQ; flat in float vKind;
out vec4 fragColor;
${GLSL_WORLD}${GLSL_LAMPS}${GLSL_SHADOW}${GLSL_IGN}${GLSL_RIPPLE}
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${SURFACE}

/** Mirror image of the city from the reflection pass; falls back to the sky where the picture ends. */
vec3 planar(vec3 p, vec3 R, float lod) {
  vec4 q = uReflM * vec4(p + R * uReflK.w, 1.0);
  vec2 uv = q.xy / max(q.w, 1e-4) * 0.5 + 0.5;
  vec2 e = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
  float ok = e.x * e.y * step(0.0, q.w) * uReflK.x;
  vec3 s = sky(R, lod);
  return ok > 0.001 ? mix(s, textureLod(uRefl, uv, lod).rgb, ok) : s;
}
#ifndef REFL
/**
 * What a flooded street mirrors. The reflected ray walks through the height map until it stands behind a wall, and that wall gets the light that
 * falls there and the windows such a wall would have. Swell and ripples hide the rest. It works from any height above the water.
 */
vec3 canyon(vec3 p, vec3 R, float pw) {
  float t = 0.6, was = 0.0; bool wall = false;
  for (int i = 0; i < 30; i++) {
    vec3 q = p + R * t; if (q.y > 130.0) break;
    if (topHeight(q.xz) > q.y) { wall = true; break; }
    was = t; t += 1.0 + t * 0.085;
  }
  if (!wall) return sky(R, 0.0);
  for (int i = 0; i < 5; i++) { float m = (was + t) * 0.5; vec3 q = p + R * m; if (topHeight(q.xz) > q.y) t = m; else was = m; }
  vec3 q = p + R * t, o = p + R * max(was - 0.5, 0.0);
  bool alongZ = topHeight(vec2(q.x, o.z)) > q.y; float u = alongZ ? q.z : q.x, plot = floor((alongZ ? q.x : q.z) * 0.09);
  vec2 g = vec2(u / 2.3, q.y / 3.3), cell = floor(g);
  vec3 c = 0.17 * (bakedLight(o).rgb + ambient(vec3(-R.x, 0.0, -R.z)) * 0.6);
  // rain has beaten the mirror soft: every lit window is a streak, much taller than wide
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 w = cell + vec2(i, j); float id = hash12(w + plot * 17.3), id2 = fract(id * 57.31); if (id < mix(0.90, 0.78, pw)) continue;
    vec2 d = (g - w - 0.5) / vec2(0.27, 0.85); c += exp(-dot(d, d)) * mix(vec3(1.0, 0.66, 0.34), vec3(0.72, 0.84, 1.0), step(0.86, id2)) * (0.35 + 0.75 * id2);
  }
  return mix(c, fogColor(R), 1.0 - exp(-fogDepth(p, R, t)));
}
#endif
/** Reflections on walls, glass and distant water: the city captured around the player, blurred by roughness. */
vec3 roughWorld(vec3 p, vec3 R, float rough, float open) {
#ifdef REFL
  vec3 c = sky(vec3(R.x, abs(R.y) * 0.9 + 0.02, R.z), 1.0 + rough * 5.0) * mix(0.25, 1.0, open);
#else
  vec3 c = textureLod(uEnv, vec3(R.x, R.y, R.z), rough * 6.0).rgb;
#endif
  vec4 l1 = bakedLight(p + R * 6.0);
  return c * mix(0.5, 1.0, open) + l1.rgb * 0.25 * rough;
}

void main() {
#ifdef REFL
  if (vW.y < uReflK.y + 0.01) discard;
#endif
  vec3 toCam = uCam - vW; float dist = length(toCam); vec3 V = toCam / max(dist, 1e-4);
  vec3 Ng = normalize(vN);
  bool isBox = vKind < 0.5, isRound = vKind > 0.5 && vKind < 1.5, isLeaf = vKind > 1.5 && vKind < 2.5;
  vec3 an = abs(vNo), No = vNo, T, B = vec3(0.0, 1.0, 0.0); Face f;
  if (an.y > 0.6) { f.uv = vL.xz; f.size = vK.xz; T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 0.0, 1.0); }
  else if (an.x > an.z) { f.uv = vec2(-vL.z * sign(No.x), vL.y); f.size = vK.zy; T = vec3(0.0, 0.0, -sign(No.x)); }
  else { f.uv = vec2(vL.x * sign(No.z), vL.y); f.size = vK.xy; T = vec3(sign(No.z), 0.0, 0.0); }
  if (isRound && an.y < 0.6) { f.uv = vec2(atan(vL.z, vL.x) * vK.x * 0.5, vL.y); f.size = vec2(vK.x * PI, vK.y); T = normalize(vec3(-vL.z, 0.0, vL.x) + vec3(1e-5)); }
  f.T = qrot(vQ, T); f.B = qrot(vQ, B); f.N = Ng; f.V = vec3(dot(V, f.T), dot(V, f.B), dot(V, Ng)); f.dist = dist; f.up = Ng.y > 0.7;
  f.dx = dFdx(f.uv); f.dy = dFdy(f.uv);
  // the seam where a cylinder's angle wraps would pick the smallest mip level
  if (isRound) { if (abs(f.dx.x) > vK.x) f.dx.x = 0.0; if (abs(f.dy.x) > vK.x) f.dy.x = 0.0; }
  float px = abs(f.dx.x) + abs(f.dy.x) + abs(f.dx.y) + abs(f.dy.y);

  Surf s; s.hole = false;
  s.alb = vCol.rgb; s.rough = 0.7; s.metal = 0.0; s.emi = vec3(0.0); s.N = Ng; s.puddle = 0.0; s.glass = 0.0; s.porous = 1.0; s.spec = 0.04; s.ao = 1.0; s.height = 0.5;
  float pw = gPower = power(vW);
  int id = int(vMat.x + 0.5);
  material(s, f, id, No, pw);
#ifndef REFL
  // rounded edges: bend the normal over the last few centimetres so every edge catches the light
  float bev = min(0.035, min(f.size.x, f.size.y) * 0.22);
  if (isBox && px < bev && id != 34) {
    vec2 ed = max((abs(f.uv) - (f.size * 0.5 - bev)) / bev, vec2(0.0)); ed *= ed * (1.0 - px / bev);
    s.N = normalize(s.N + (f.T * sign(f.uv.x) * ed.x + f.B * sign(f.uv.y) * ed.y) * 0.9);
  }
#endif

  // ---- water on things -----------------------------------------------------------------------------------------
  float up = saturate(Ng.y), open = exposure3(vW + Ng * 0.1);
  float wet = uWet * mix(0.10, 1.0, open) * (up > 0.5 ? 1.0 : 0.6);
  float puddle = 0.0;
  vec3 N = s.N;
  if (up > 0.9) {
    float lay = texture(uNoise, vW.xz * 0.043).r * 0.62 + texture(uNoise, vW.xz * 0.17 + 0.37).g * 0.24 + (1.0 - s.height) * 0.14; // water stands in the low places
    float fill = saturate(s.puddle) * uPuddle;
    puddle = s.puddle > 1.5 ? 1.0 : smoothstep(1.02 - fill * 0.75, 1.10 - fill * 0.75, lay + fill * 0.12) * wet * step(0.01, fill);
#ifndef REFL
    float near = 1.0 - smoothstep(22.0, 60.0, dist), k = max(puddle, wet * 0.22);
    N = normalize(mix(N, Ng, max(puddle, wet * 0.35)));
    if (near > 0.0 && k > 0.02) {
      vec2 rp = ripples(vW.xz, uRain * open) * near;
      vec2 sw = (texture(uNoise, vW.xz * 0.21 + 0.021 * uDrift).rg - texture(uNoise, vW.xz * 0.23 - 0.017 * uDrift.yx).gr) * 0.0045 * (1.0 + length(uWind) * 0.2);
      N = normalize(N + vec3(rp.x, 0.0, rp.y) * k * 0.95 + vec3(sw.x, 0.0, sw.y) * puddle);
    }
    // open water: slow swell draws reflections out into long broken streaks
    if (s.puddle > 1.5) { vec2 wv = textureLod(uNoise, vW.xz * 0.031 + 0.006 * uDrift, 1.0).rg + textureLod(uNoise, vW.zx * 0.083 - 0.009 * uDrift.yx, 1.0).gr - 1.0; N = normalize(N + vec3(wv.x, 0.0, wv.y) * 0.075 * smoothstep(6.0, 45.0, dist)); }
    // rough roofing scatters the mirror a little: grain breaks reflections into the long streaks of a wet street
    vec2 gr = texture(uNoise, vW.xz * 1.7).rg - 0.5;
    N = normalize(N + vec3(gr.x, 0.0, gr.y) * (1.0 - puddle) * 0.10 * (1.0 - smoothstep(10.0, 45.0, dist)));
#endif
  } else if (up < 0.5 && wet > 0.05) {
#ifndef REFL
    // rivulets creeping down the walls
    float run = texture(uNoise, vec2(f.uv.x * 0.9, f.uv.y * 0.07 + uTime * 0.05 + vES.y)).g;
    float rk = smoothstep(0.60, 0.78, run) * wet * saturate(uRain) * (1.0 - smoothstep(12.0, 40.0, dist));
    N = normalize(N + f.T * (run - 0.5) * rk * 0.8);
    s.rough = mix(s.rough, 0.12, rk * 0.7);
#endif
  }
#ifndef REFL
  // drops standing on paint, metal and glass, as little lenses
  float smoothSkin = saturate(1.0 - s.porous * 2.2) * (1.0 - puddle) * wet * (1.0 - smoothstep(4.0, 11.0, dist));
  if (smoothSkin > 0.05 && id != 34) {
    vec2 bu = f.uv * (up > 0.5 ? 2.3 : 1.7) + vES.y; if (up < 0.5) bu.y = bu.y * 0.72 + uTime * 0.012 * step(0.6, hash12(floor(f.uv.xx * 9.0) + vES.y));
    vec4 bd = textureGrad(uWater, vec3(bu, 1.0), f.dx * 2.0, f.dy * 2.0); float drop = bd.a * (1.0 - smoothstep(0.50, 0.62, bd.b)) * smoothSkin;
    vec2 dn = bd.rg * 2.0 - 1.0; N = normalize(N + (f.T * dn.x + f.B * dn.y) * drop * 0.85); s.rough = mix(s.rough, 0.04, drop); s.alb *= 1.0 - drop * 0.35;
  }
#endif
  s.alb *= mix(1.0, 0.50, wet * s.porous);
  s.rough = mix(s.rough, up > 0.5 ? s.rough * 0.32 : s.rough * 0.52, wet * 0.9);
  s.rough = mix(s.rough, 0.015, puddle);
  s.alb = mix(s.alb, s.alb * 0.55, puddle);

  // ---- hail lying about ----------------------------------------------------------------------------------------
  float ice = 0.0;
  if (uHailCover > 0.003 && up > 0.6) {
    float patchy = texture(uNoise, vW.xz * 0.09 + 0.2).r, cover = saturate(uHailCover * 1.3 - patchy * 0.6) * open * (1.0 - puddle * 0.8);
    vec4 h1 = texture(uWater, vec3(vW.xz * 1.55, 1.0)), h2 = texture(uWater, vec3(vW.zx * 1.21 + 0.4, 1.0));
    float det = 1.0 - smoothstep(5.0, 16.0, dist), s1 = h1.a * (1.0 - smoothstep(cover * 1.05 - 0.08, cover * 1.05, h1.b)), s2 = h2.a * (1.0 - smoothstep(cover * 1.05 - 0.43, cover * 1.05 - 0.35, h2.b));
    ice = mix(cover * (0.42 + 0.2 * texture(uNoise, vW.xz * 0.6).g), max(s1, s2), det);
    vec2 dome = (s1 > s2 ? h1.rg : h2.gr) * 2.0 - 1.0;
    s.alb = mix(s.alb, vec3(0.62, 0.70, 0.78), ice); s.rough = mix(s.rough, 0.30, ice); puddle *= 1.0 - ice * det; s.metal *= 1.0 - ice;
    N = normalize(mix(N, normalize(Ng + vec3(dome.x, 0.0, dome.y) * 1.1 * det), ice * 0.8));
  }

  // ---- light ----------------------------------------------------------------------------------------------------
  vec4 baked = bakedLightOn(vW + Ng * 2.2, N);
  vec3 wave = waveLight(vW);
  vec3 diff = ambient(N) * mix(0.18, 1.0, baked.a) * mix(0.5, 1.0, max(open, 1.0 - up)) + baked.rgb + wave * (0.10 + 0.25 * up) + movingLight(vW, N);
  diff *= s.ao;
  vec3 spec = vec3(0.0);
#if LAMPS > 0
  diff += lamps(vW, N, Ng, V, max(s.rough, 0.12), pw, spec);
#endif
  float nl = saturate(dot(N, uSunDir)), sh = 1.0;
#ifndef REFL
  if (dot(uSunCol, vec3(1.0)) > 0.004 && nl > 0.0) sh = sunShadow(vW, Ng, ign(gl_FragCoord.xy));
#endif
  diff += uSunCol * nl * sh;
  if (isLeaf) diff += uSunCol * saturate(dot(-N, uSunDir)) * sh * 0.5;
  vec3 col = s.alb * (1.0 - s.metal * 0.85) * diff + s.emi;

  vec3 F0 = mix(vec3(s.glass > 0.5 ? 0.06 : s.spec), s.alb, s.metal);
  float nv = saturate(dot(N, V));
  vec3 F = F0 + (max(vec3(1.0 - s.rough), F0) - F0) * pow(1.0 - nv, 5.0);
  vec3 R = reflect(-V, N);
  float lod = s.rough * 7.0;
  vec3 env;
#ifdef REFL
  env = sky(vec3(R.x, abs(R.y), R.z), 2.0 + lod * 0.6) * mix(0.3, 1.0, baked.a);
#else
  if (up > 0.9) {
    if (R.y < 0.02) R = normalize(vec3(R.x, 0.02, R.z));
    float fit = 1.0 - smoothstep(0.0, 34.0, abs(vW.y - uReflK.y));
    env = planar(vW, R, lod);
    if (fit < 1.0) env = mix(s.puddle > 1.5 ? canyon(vW, reflect(-V, normalize(mix(N, Ng, 0.55))), pw) : roughWorld(vW, R, s.rough, baked.a), env, fit);
    env *= mix(0.25, 1.0, max(open, puddle));
  } else env = roughWorld(vW, R, s.rough, baked.a);
#endif
  if (s.puddle > 1.5) F = max(F, vec3(0.24)); // the flooded avenues mirror their windows even when seen from high above
  col += env * F * (1.0 - s.rough * 0.7) * (1.0 - ice * 0.7) * mix(1.0, s.ao, 0.7);
  col += spec * F * (1.0 - puddle) * 0.5;
  // glint of the moon
  vec3 H = normalize(V + uSunDir); float a2 = max(s.rough * s.rough, 0.0025), nh = saturate(dot(N, H)), dd = nh * nh * (a2 * a2 - 1.0) + 1.0;
  col += uSunCol * F * nl * sh * min(a2 * a2 / (PI * dd * dd), 40.0) * 0.25;
  col += wave * puddle * 0.25;
#ifndef REFL
  // fine spray hanging a hand's breadth over the roof in heavy rain
  if (up > 0.9) col += (diff * 0.055 + env * 0.05) * open * saturate(uRain - 0.25) * pow(1.0 - saturate(dot(Ng, V)), 5.0) * smoothstep(3.0, 14.0, dist);
#endif

  if (s.hole) discard;
  col = applyFog(col, vW);
  fragColor = vec4(sane(col), 1.0);
}`;

/** Depth-only and height-only variants share the vertex transform. */
const DEPTH_FRAG = /* glsl */ `${GLSL_HEAD}
in vec3 vW; out vec4 fragColor;
void main() { fragColor = vec4(vW.y, 0.0, 0.0, 1.0); }`;
/** Things that may discard pixels (gratings, cut-out letters) cannot take part in the depth pass. */
const PREPASS_VERT = VERT.replace(
  'gl_Position =',
  'int id = int(aI4.x * 255.0 + 0.5); if (id == 22 || id == 37) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }\n  gl_Position =',
);
const HEIGHT_VERT = VERT.replace(
  'gl_Position =',
  'if (min(aI2.x, aI2.z) < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }\n  gl_Position =',
);

export const CITY = { vert: VERT, frag: FRAG, depthFrag: DEPTH_FRAG, heightVert: HEIGHT_VERT, prepassVert: PREPASS_VERT };
