// Paints every sign, billboard and screen of the city into one texture while the game loads. No image files: lettering, bottles,
// boots, birds and rust are all drawn here. What exists and where it sits is decided in world/signs.js.
//
// Texels are plain sRGB colour plus emission in alpha (0 = painted surface that needs a lamp, 1 = gives off its own light). A canvas
// would multiply colour by alpha and lose it, so colour and emission are painted on two opaque canvases and merged by hand.
import * as THREE from 'three';
import { SIGNS, SIGN_LIST, SIGN_BLEED } from '../world/signs.js';
import { rng, strHash } from '../core/rng.js';
import { clamp, lerp, smoothstep, TAU, hex, srgbToLinear } from '../core/m.js';

// ---- canvases ----------------------------------------------------------------------------------------------------------

let S = 1; // texels per design unit of the sign that is being painted; everything below is drawn in design units

const pool = [];
/** A cleared scratch canvas of w x h design units at `k` times the atlas resolution. fn gets its context; the canvas is recycled after `use`. */
function scratch(w, h, k, fn, use) {
  const g = pool.pop() ?? document.createElement('canvas').getContext('2d', { willReadFrequently: true }),
    c = g.canvas;
  c.width = Math.max(1, Math.ceil(w * S * k));
  c.height = Math.max(1, Math.ceil(h * S * k)); // also resets all state
  g.setTransform(S * k, 0, 0, S * k, 0, 0);
  fn(g);
  const r = use(c, c.width / (S * k), c.height / (S * k));
  pool.push(g);
  return r;
}
/** Runs fn with saved canvas state. */
const keep = (g, fn) => {
  g.save();
  fn(g);
  g.restore();
};

// ---- colour ------------------------------------------------------------------------------------------------------------

const col = (c) => (typeof c === 'number' ? hex(c).map((v) => v * 255) : c);
/** Any colour (0xRRGGBB or [r, g, b] in 0..255) as CSS, optionally transparent. */
const css = (c, a = 1) => {
  const [r, g, b] = col(c);
  return `rgba(${r | 0},${g | 0},${b | 0},${a})`;
};
const mix = (a, b, t) => {
  a = col(a);
  b = col(b);
  return [0, 1, 2].map((i) => lerp(a[i], b[i], t));
};
/** Linear gradient from (x0, y0) to (x1, y1); stops are [offset, colour, alpha]. */
function grad(g, x0, y0, x1, y1, ...stops) {
  const q = g.createLinearGradient(x0, y0, x1, y1);
  for (const [t, c, a] of stops) q.addColorStop(t, css(c, a));
  return q;
}
function radial(g, x, y, r0, r1, ...stops) {
  const q = g.createRadialGradient(x, y, r0, x, y, r1);
  for (const [t, c, a] of stops) q.addColorStop(t, css(c, a));
  return q;
}
const box = (g, x, y, w, h, c) => {
  if (c != null) g.fillStyle = typeof c === 'number' || Array.isArray(c) ? css(c) : c;
  g.fillRect(x, y, w, h);
};
const disc = (g, x, y, r, c, ry = r) => {
  if (c != null) g.fillStyle = typeof c === 'number' || Array.isArray(c) ? css(c) : c;
  g.beginPath();
  g.ellipse(x, y, r, ry, 0, 0, TAU);
  g.fill();
};

// ---- drawn shapes ------------------------------------------------------------------------------------------------------

const known = new Map();
/**
 * Path data -> polylines [x, y, x, y, ...]. M L H V C S Q Z as in SVG (absolute only), and "O cx cy rx ry a0 a1" for an arc in degrees.
 * Parsed here rather than by Path2D because neon has to know where a tube starts, bends and ends.
 */
function lines(d) {
  if (known.has(d)) return known.get(d);
  const out = [],
    t = d.match(/[A-Z]|-?\d*\.?\d+/g) ?? [],
    n = () => +t[i++],
    N = 14;
  let i = 0,
    cmd = '',
    p = null,
    x = 0,
    y = 0,
    hx = 0,
    hy = 0,
    pen = false; // hx, hy: last curve handle, for S
  const to = (a, b) => {
    if (!p) out.push((p = pen ? [x, y] : []));
    p.push(a, b);
    x = a;
    y = b;
    pen = true;
  };
  while (i < t.length) {
    if (t[i] >= 'A') cmd = t[i++];
    if (cmd === 'M') {
      x = n();
      y = n();
      p = null;
      pen = true;
      cmd = 'L';
    } else if (cmd === 'L') to(n(), n());
    else if (cmd === 'H') to(n(), y);
    else if (cmd === 'V') to(x, n());
    else if (cmd === 'Z') {
      to(p[0], p[1]);
      p = null;
    } else if (cmd === 'Q') {
      const X = x,
        Y = y,
        a = n(),
        b = n(),
        c = n(),
        e = n();
      for (let j = 1; j <= N; j++) {
        const u = j / N,
          v = 1 - u;
        to(v * v * X + 2 * v * u * a + u * u * c, v * v * Y + 2 * v * u * b + u * u * e);
      }
    } else if (cmd === 'C' || cmd === 'S') {
      const X = x,
        Y = y,
        a = cmd === 'S' ? 2 * x - hx : n(),
        b = cmd === 'S' ? 2 * y - hy : n(),
        c = n(),
        e = n(),
        f = n(),
        h = n();
      for (let j = 1; j <= N; j++) {
        const u = j / N,
          v = 1 - u,
          q0 = v * v * v,
          q1 = 3 * v * v * u,
          q2 = 3 * v * u * u,
          q3 = u * u * u;
        to(q0 * X + q1 * a + q2 * c + q3 * f, q0 * Y + q1 * b + q2 * e + q3 * h);
      }
      hx = c;
      hy = e;
    } else if (cmd === 'O') {
      const cx = n(),
        cy = n(),
        rx = n(),
        ry = n(),
        a0 = (n() / 180) * Math.PI,
        a1 = (n() / 180) * Math.PI,
        k = Math.max(3, Math.ceil(Math.abs(a1 - a0) * 7.5));
      for (let j = 0; j <= k; j++) {
        const a = lerp(a0, a1, j / k);
        to(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
      }
    } else throw new Error('path command ' + cmd);
  }
  known.set(d, out);
  return out;
}
/** Polylines through a point function, e.g. to place, slant or bend them. */
const warp = (polys, f) =>
  polys.map((p) => {
    const q = new Array(p.length);
    for (let i = 0; i < p.length; i += 2) [q[i], q[i + 1]] = f(p[i], p[i + 1]);
    return q;
  });
const place = (polys, x, y, s = 1, sy = s) => warp(polys, (a, b) => [x + a * s, y + b * sy]);
/** Polylines -> Path2D. */
function path(polys) {
  const p = new Path2D();
  for (const q of polys) {
    p.moveTo(q[0], q[1]);
    for (let i = 2; i < q.length; i += 2) p.lineTo(q[i], q[i + 1]);
    if (closed(q)) p.closePath();
  }
  return p;
}
/** Box around polylines: [x, y, w, h]. */
function extent(polys) {
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1e9,
    y1 = -1e9;
  for (const q of polys)
    for (let i = 0; i < q.length; i += 2) {
      x0 = Math.min(x0, q[i]);
      x1 = Math.max(x1, q[i]);
      y0 = Math.min(y0, q[i + 1]);
      y1 = Math.max(y1, q[i + 1]);
    }
  return [x0, y0, x1 - x0, y1 - y0];
}
const closed = (q) => q.length > 6 && Math.hypot(q[0] - q[q.length - 2], q[1] - q[q.length - 1]) < 0.01;

// ---- lettering ---------------------------------------------------------------------------------------------------------
// One typeface is loaded (Archivo, for its range of widths). The rest of the city's lettering is drawn from the skeletons below:
// a geometric alphabet for tubes and deco signs, a high-contrast roman made by dragging a wide flat pen along the strokes, and a script.

/** Geometric capitals, 100 units high: [advance, strokes]. */
const MONO = {
  A: [72, 'M6 100L36 0L66 100M17 66H55'],
  B: [64, 'M8 100V0H32O32 24 22 24 -90 90H8M32 48O32 74 25 26 -90 90H8'],
  C: [76, 'O42 50 35 50 -48 -312'],
  D: [74, 'M8 0V100H28O28 50 38 50 90 -90H8'],
  E: [58, 'M52 0H8V100H52M8 49H46'],
  F: [54, 'M51 0H8V100M8 49H44'],
  G: [82, 'O42 50 35 50 -50 -360H50'],
  H: [72, 'M8 0V100M64 0V100M8 49H64'],
  I: [18, 'M9 0V100'],
  J: [50, 'M42 0V72O24 72 18 28 0 150'],
  K: [66, 'M8 0V100M58 0L8 60M26 38L62 100'],
  L: [52, 'M8 0V100H48'],
  M: [88, 'M8 100V0L44 72L80 0V100'],
  N: [74, 'M8 100V0L66 100V0'],
  O: [84, 'O42 50 36 50 90 450'],
  P: [60, 'M8 100V0H32O32 28 22 28 -90 90H8'],
  Q: [84, 'O42 50 36 50 90 450M52 72L78 106'],
  R: [66, 'M8 100V0H32O32 28 22 28 -90 90H8M30 56L58 100'],
  S: [62, 'M53 20C49 6 41 0 31 0C17 0 9 10 9 24C9 40 20 45 31 50C44 56 54 62 54 77C54 92 44 100 31 100C18 100 9 93 7 79'],
  T: [60, 'M2 0H58M30 0V100'],
  U: [72, 'M8 0V64O36 64 28 36 180 0V0'],
  V: [68, 'M4 0L34 100L64 0'],
  W: [98, 'M4 0L27 100L49 14L71 100L94 0'],
  X: [66, 'M6 0L60 100M60 0L6 100'],
  Y: [66, 'M4 0L33 50L62 0M33 50V100'],
  Z: [62, 'M6 0H55L6 100H57'],
  0: [68, 'O34 50 27 50 90 450'],
  1: [38, 'M8 18L25 0V100'],
  2: [60, 'M8 27C8 8 18 0 30 0C44 0 52 10 52 26C52 48 8 70 6 100H55'],
  3: [60, 'M8 17C12 4 20 0 30 0C42 0 50 8 50 24C50 40 40 48 27 48C42 48 54 56 54 75C54 92 43 100 30 100C17 100 8 94 5 82'],
  4: [68, 'M47 100V0L4 71H63'],
  5: [60, 'M50 0H14L10 46C16 40 22 38 30 38C45 38 54 50 54 68C54 88 43 100 29 100C16 100 8 94 5 82'],
  6: [64, 'M48 2C26 14 9 40 9 68O32 68 23 32 180 -180'],
  7: [56, 'M5 0H52L20 100'],
  8: [62, 'O31 24 20 24 90 450O31 74 24 26 -90 270'],
  9: [64, 'M16 98C38 86 55 60 55 32O32 32 23 32 0 360'],
  ' ': [34, ''],
  '.': [20, 'M10 97V100'],
  '-': [44, 'M8 50H36'],
  "'": [18, 'M9 0V20'],
  '/': [44, 'M4 104L40 -4'],
  '!': [20, 'M10 0V66M10 95V100'],
  ':': [20, 'M10 34V38M10 92V96'],
};

/** Roman capitals: [advance, thick strokes, hairlines, serifs]. A serif is x + side; capitals T/B sit on a thick stem, t/b on a hairline. */
const ROMAN = {
  A: [78, 'M38 0L64 100', 'M38 0L12 100M21 65H55', '12b 64B'],
  B: [68, 'M18 0V100M18 0H34C47 0 50 11 50 24S47 48 34 48H18M34 48C50 48 54 60 54 74S50 100 34 100H18', '', '18T 18B'],
  C: [74, 'M62 27C58 10 51 0 39 0C22 0 14 21 14 50S22 100 39 100C52 100 60 90 64 73', 'M64 1V31', ''],
  D: [78, 'M18 0V100M18 0H34C55 0 62 20 62 50S55 100 34 100H18', '', '18T 18B'],
  E: [66, 'M18 0V100', 'M18 0H57V25M18 49H44M44 37V61M18 100H60V73', '18T 18B'],
  F: [60, 'M18 0V100', 'M18 0H55V25M18 49H43M43 37V61', '18T 18B'],
  G: [80, 'M62 27C58 10 51 0 39 0C22 0 14 21 14 50S22 100 39 100C51 100 60 93 62 84M63 58V96', 'M64 1V31M50 58H76', ''],
  H: [84, 'M18 0V100M66 0V100', 'M18 49H66', '18T 18B 66T 66B'],
  I: [36, 'M18 0V100', '', '18T 18B'],
  J: [50, 'M34 0V76C34 92 28 100 18 100C10 100 6 95 6 86', '', '34T'],
  K: [80, 'M18 0V100M35 43L65 100', 'M62 0L18 62', '18T 18B 62t 65B'],
  L: [64, 'M18 0V100', 'M18 100H58V69', '18T 18B'],
  M: [98, 'M16 0L48 100M82 0V100', 'M16 0V100M48 100L82 0', '16t 16b 82T 82B'],
  N: [86, 'M16 0L70 100', 'M16 0V100M70 0V100', '16t 16b 70t'],
  O: [82, 'O41 50 27 50 90 450', '', ''],
  P: [66, 'M18 0V100M18 0H34C49 0 52 12 52 27S49 54 34 54H18', '', '18T 18B'],
  Q: [82, 'O41 50 27 50 90 450M36 82C46 76 50 112 70 104', '', ''],
  R: [76, 'M18 0V100M18 0H34C48 0 51 11 51 25S48 50 34 50H18M34 50C52 50 48 66 50 82C51 95 57 101 68 97', '', '18T 18B'],
  S: [62, 'M48 26C46 9 39 0 29 0C17 0 11 10 11 22C11 38 23 42 31 47C43 54 51 60 51 76C51 92 41 100 29 100C17 100 10 90 9 72', 'M51 1V30M7 70V99', ''],
  T: [72, 'M36 0V100', 'M8 27V0H64V27', '36B'],
  U: [84, 'M18 0V66C18 90 28 100 42 100', 'M40 100C58 100 66 90 66 66V0', '18T 66t'],
  V: [78, 'M15 0L41 100', 'M41 100L65 0', '15T 65t'],
  W: [112, 'M15 0L39 100M53 0L77 100', 'M39 100L60 14M77 100L99 0', '15T 53T 99t'],
  X: [78, 'M17 0L61 100', 'M59 0L16 100', '17T 61B 59t 16b'],
  Y: [76, 'M15 0L39 52V100', 'M63 0L39 52', '15T 63t 39B'],
  Z: [68, 'M55 0L13 100', 'M11 27V0H55M13 100H58V73', ''],
  ' ': [34, '', '', ''],
  '&': [88, 'M78 99L27 27C20 12 30 1 40 1C52 1 56 12 51 23C45 38 14 46 14 72C14 90 26 99 40 99C58 99 68 80 73 55', '', '73t'],
  '.': [22, 'M11 94V100', '', ''],
  1: [44, 'M24 0V100', 'M24 0L8 14', '24B'],
  3: [60, 'M10 18C14 6 20 0 29 0C40 0 46 9 46 23C46 40 38 48 26 48C42 48 50 58 50 74C50 92 41 100 28 100C17 100 9 94 7 80', '', ''],
};

/**
 * Script lower case, x-height 100, baseline at 0, y down. Every letter starts and ends on the joining line 30 above the baseline and is drawn
 * without lifting the pen wherever a glass bender would not have to either.
 */
const SCRIPT = {
  a: [
    104,
    'M0 -30C14 -48 30 -80 48 -92C60 -100 76 -94 84 -78C76 -92 62 -100 48 -98C26 -94 12 -66 14 -38C16 -12 30 0 44 -4C62 -10 76 -44 84 -96C78 -60 72 -34 74 -18C77 4 92 0 104 -30',
  ],
  d: [
    108,
    'M0 -30C14 -48 30 -80 48 -92C60 -100 76 -94 84 -78C76 -92 62 -100 48 -98C26 -94 12 -66 14 -38C16 -12 30 0 44 -4C62 -10 78 -60 92 -190C82 -110 74 -44 76 -20C79 4 94 0 108 -30',
  ],
  e: [84, 'M0 -30C24 -36 62 -54 60 -82C59 -100 40 -102 28 -86C10 -62 10 -26 24 -10C40 8 66 -4 84 -30'],
  l: [68, 'M0 -30C28 -74 56 -142 50 -182C44 -204 28 -182 24 -142C18 -82 12 -34 20 -14C28 6 50 -4 68 -30'],
  n: [
    116,
    'M0 -30C12 -50 20 -76 26 -92C34 -108 40 -92 36 -74L22 0C30 -44 48 -92 68 -96C84 -98 80 -72 76 -48C72 -22 74 -2 88 -2C100 -2 108 -14 116 -30',
  ],
  o: [
    98,
    'M0 -30C10 -50 28 -92 50 -98C28 -98 12 -66 14 -36C16 -10 30 0 44 -2C66 -6 78 -40 74 -70C72 -88 64 -98 52 -98C48 -80 62 -66 78 -66C90 -66 94 -46 98 -30',
  ],
  p: [
    104,
    'M0 -30C12 -52 20 -80 28 -100L-4 90L20 -46C30 -76 48 -98 64 -98C80 -96 84 -72 78 -44C72 -18 56 0 40 -2C28 -4 20 -14 20 -26C20 -14 28 -4 42 -2C68 6 88 -8 104 -30',
  ],
  r: [82, 'M0 -30C12 -52 22 -84 30 -108C32 -94 46 -92 62 -94C54 -62 46 -34 48 -16C51 4 68 -4 82 -30'],
  u: [112, 'M0 -30C10 -52 16 -78 22 -96C16 -62 12 -40 14 -22C18 6 38 2 52 -20C64 -40 72 -70 78 -96C72 -62 68 -40 70 -20C74 6 98 0 112 -30'],
  y: [
    108,
    'M0 -30C10 -52 16 -78 22 -96C16 -62 12 -40 14 -22C18 6 38 2 52 -20C64 -40 72 -70 78 -96C70 -40 62 20 48 58C36 90 8 94 6 70C6 40 64 20 108 -30',
  ],
  z: [92, 'M0 -30C10 -56 24 -96 42 -98C62 -98 66 -78 50 -54C40 -38 28 -20 18 -4C40 -20 58 0 54 34C50 68 24 90 10 78C-2 64 30 30 92 -30'],
};

const STRETCH = { 62: 'extra-condensed', 75: 'condensed', 88: 'semi-condensed', 100: 'normal', 112: 'semi-expanded', 125: 'expanded' };
const FACE = "Archivo, 'Archivo Variable', 'Helvetica Neue', Arial, sans-serif";
let meter = null;
const widths = new Map();

/**
 * Sets a line of Archivo. (x, y) is the anchor on the baseline, cap the height of a capital: designs are laid out by what you see.
 * o: { w weight, st width 62..125, tr tracking in em/1000, al 0 left .5 centre 1 right, fit exact width, max largest width, skew }.
 * Returns the width of the line; without a context (g = null) that is all it does. The font is always set at 100 px and scaled, and weights are
 * rounded to four, because every new cut costs the browser a few milliseconds.
 */
function type(g, s, x, y, cap, o = {}) {
  const { w = 700, st = 100, tr = 0, al = 0, fit = 0, max = 0, skew = 0 } = o,
    cut = w < 450 ? 400 : w < 650 ? 540 : w < 850 ? 760 : 900,
    font = `${cut} ${STRETCH[st === 125 && cut < 900 ? 112 : st === 62 && cut < 900 ? 75 : st]} 100px ${FACE}`;
  meter ??= document.createElement('canvas').getContext('2d');
  const wide = (q) => {
    const k = font + q;
    let v = widths.get(k);
    if (v == null) {
      meter.font = font;
      const m = meter.measureText(q);
      v = q === 'H' ? m.actualBoundingBoxAscent || 70 : m.width;
      widths.set(k, v);
    }
    return v;
  };
  const z = cap / wide('H'),
    t = tr / 10,
    natural = ((s === 'H' ? wide('H ') - wide(' ') : wide(s)) + t * (s.length - 1)) * z,
    k = fit ? fit / natural : max && natural > max ? max / natural : 1;
  if (!g) return natural * k; // only measuring
  g.save();
  g.translate(x - natural * k * al, y);
  g.transform(k * z, 0, -skew * z, z, 0, 0);
  g.font = font;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  if (t && 'letterSpacing' in g) {
    g.letterSpacing = t + 'px';
    g.fillText(s, 0, 0);
  } else if (t)
    for (let i = 0; i < s.length; i++) g.fillText(s[i], wide(s.slice(0, i)) + t * i, 0); // widths of prefixes keep the kerning
  else g.fillText(s, 0, 0);
  g.restore();
  return natural * k;
}
/** Several lines of Archivo, `lead` apart. */
const block = (g, rows, x, y, cap, lead, o) => rows.forEach((s, i) => type(g, s, x, y + i * lead, cap, o));

/** A word in one of the drawn alphabets -> { p: strokes per layer, w: width }. o: { tr, al, fit } with tracking in units of cap / 100. */
function word(font, s, x, y, cap, o = {}) {
  const k = cap / 100,
    G = [...s].map((ch) => font[ch] ?? font[' ']),
    sum = G.reduce((a, q) => a + q[0], 0) * k;
  const tr = o.fit ? (o.fit - sum) / Math.max(1, G.length - 1) : (o.tr ?? 0) * k,
    W = sum + tr * (G.length - 1);
  let at = x - W * (o.al ?? 0);
  const out = { p: [[], [], []], w: W, x: at };
  for (const q of G) {
    for (const i of [1, 2]) if (q[i]) out.p[i - 1].push(...place(lines(q[i]), at, y - cap, k));
    if (q[3]) for (const f of q[3].split(' ')) out.p[2].push([at + parseFloat(f) * k, /b$/i.test(f) ? y : y - cap, /[TB]$/.test(f) ? 1 : 0]);
    at += q[0] * k + tr;
  }
  return out;
}
/** Outline of a stroke drawn with a flat pen: a wide where the stroke runs up and down, b wide where it runs across. Adds to path p. */
function ribbon(p, q, a, b) {
  const n = q.length / 2,
    L = [],
    R = [],
    add = (s, back) => {
      for (let i = 0; i < n; i++) {
        const k = (back ? n - 1 - i : i) * 2;
        if (i || !back) p[i ? 'lineTo' : 'moveTo'](s[k], s[k + 1]);
        else p.lineTo(s[k], s[k + 1]);
      }
    };
  if (closed(q)) {
    // a bowl: two ellipses, the inner one running backwards to cut the counter out
    const [x0, y0, w, h] = extent([q]),
      cx = x0 + w / 2,
      cy = y0 + h / 2;
    for (let i = 0; i < n; i++) {
      const u = (q[i * 2] - cx) / w,
        v = (q[i * 2 + 1] - cy) / h;
      L.push(cx + u * (w + a), cy + v * (h + b));
      R.push(cx + u * (w - a), cy + v * (h - b));
    }
    add(L, false);
    p.closePath();
    p.moveTo(R[n * 2 - 2], R[n * 2 - 1]);
    add(R, true);
    p.closePath();
    return;
  }
  for (let i = 0; i < n; i++) {
    const h = Math.max(0, i - 1),
      j = Math.min(n - 1, i + 1),
      x = q[i * 2],
      y = q[i * 2 + 1];
    let ax = x - q[h * 2],
      ay = y - q[h * 2 + 1],
      bx = q[j * 2] - x,
      by = q[j * 2 + 1] - y;
    const la = Math.sqrt(ax * ax + ay * ay),
      lb = Math.sqrt(bx * bx + by * by);
    if (la) {
      ax /= la;
      ay /= la;
    }
    if (lb) {
      bx /= lb;
      by /= lb;
    }
    if (!la) {
      ax = bx;
      ay = by;
    }
    if (!lb) {
      bx = ax;
      by = ay;
    }
    const tx = ax + bx,
      ty = ay + by,
      l = Math.sqrt(tx * tx + ty * ty) || 1,
      miter = 1 / Math.max(0.5, (tx * ax + ty * ay) / l),
      nx = ((ty / l) * miter * a) / 2,
      ny = ((-tx / l) * miter * b) / 2;
    L.push(x + nx, y + ny);
    R.push(x - nx, y - ny);
  }
  add(L, false);
  add(R, true);
  p.closePath();
}
/** Roman capitals as one path. nib: thickness of the stems, hair: of the fine strokes, serif: how far the feet reach, all in units of cap / 100. */
function romanPath(s, x, y, cap, o = {}) {
  const { nib = 15, hair = 2.4, serif = 9, slab = hair } = o,
    k = cap / 100,
    q = word(ROMAN, s, x, y, cap, o),
    p = new Path2D();
  for (const r of q.p[0]) ribbon(p, r, nib * k, hair * k);
  for (const r of q.p[1]) ribbon(p, r, hair * k, hair * k);
  for (const [sx, sy, thick] of q.p[2]) {
    const r = ((thick ? nib / 2 : hair / 2) + serif) * k;
    p.rect(sx - r, sy < y - cap / 2 ? sy : sy - slab * k, r * 2, slab * k);
  }
  return p;
}
const roman = (g, ...line) => g.fill(romanPath(...line));
/** Geometric capitals with an even stroke of `pen` hundredths of the letter height. Ends are cut level with the line, as on real lettering. */
function mono(g, s, x, y, cap, o = {}) {
  const q = word(MONO, s, x, y, cap, o),
    pen = ((o.pen ?? 12) * cap) / 100,
    onLine = (v) => Math.abs(v - y) < 0.5 || Math.abs(v - y + cap) < 0.5;
  // strokes that end on a line are drawn too long and then clipped, so that slanted ones end flat too
  const grow = (r, i, j) => {
    const dx = r[i] - r[j],
      dy = r[i + 1] - r[j + 1],
      k = (pen * 1.5) / Math.hypot(dx, dy);
    if (onLine(r[i + 1]) && Math.abs(dy) * k > pen * 0.45) {
      r[i] += dx * k;
      r[i + 1] += dy * k;
    }
  };
  for (const r of q.p[0])
    if (!closed(r)) {
      grow(r, 0, 2);
      grow(r, r.length - 2, r.length - 4);
    }
  g.save();
  g.beginPath();
  g.rect(q.x - cap, y - cap - pen / 2, q.w + cap * 2, cap + pen);
  g.clip();
  g.lineWidth = pen;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.miterLimit = 8;
  g.stroke(path(q.p[0]));
  g.restore();
  return q.w;
}
/** Joins strokes that start where the last one ended: one long tube instead of many. */
function join(polys) {
  const out = [];
  for (const q of polys) {
    const p = out.at(-1);
    if (p && Math.hypot(p.at(-2) - q[0], p.at(-1) - q[1]) < 1) p.push(...q.slice(2));
    else out.push([...q]);
  }
  return out;
}
/** A joined-up word -> polylines. xh: x-height; the slant is part of the hand. */
function script(s, x, y, xh, slant = 0.22) {
  const k = xh / 100,
    out = [];
  let at = 0;
  for (const ch of s) {
    const [w, d] = SCRIPT[ch];
    out.push(...warp(lines(d), (a, b) => [x + (at + a - b * slant) * k, y + b * k]));
    at += w;
  }
  return join(out);
}

/** Calls fn(x, y, angle) every `step` along the polylines, starting half a step in, so bulbs and posts sit evenly on every stroke. */
function along(polys, step, fn) {
  for (const q of polys) {
    let len = 0;
    for (let i = 2; i < q.length; i += 2) len += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]);
    const n = Math.max(1, Math.round(len / step)),
      d = len / n;
    let next = d / 2,
      at = 0;
    for (let i = 2; i < q.length; i += 2) {
      const dx = q[i] - q[i - 2],
        dy = q[i + 1] - q[i - 1],
        l = Math.hypot(dx, dy);
      while (next <= at + l + 1e-6 && next < len) {
        const u = (next - at) / l;
        fn(q[i - 2] + dx * u, q[i - 1] + dy * u, Math.atan2(dy, dx));
        next += d;
      }
      at += l;
    }
  }
}

// ---- soft light and shade ----------------------------------------------------------------------------------------------

/**
 * The blurred shape of whatever fn draws, in colour c, without the shape itself: a canvas shadow whose owner stands far off the sheet.
 * That is the one blur every browser has and does quickly. r: blur radius, op: blend mode.
 */
function soft(g, r, c, alpha, fn, op) {
  const m = g.getTransform(),
    far = 9000;
  g.save();
  if (op) g.globalCompositeOperation = op;
  g.shadowColor = css(c, alpha);
  g.shadowBlur = r * 1.4 * Math.hypot(m.a, m.b);
  g.shadowOffsetX = far;
  g.setTransform(m.a, m.b, m.c, m.d, m.e - far, m.f);
  g.fillStyle = g.strokeStyle = '#000';
  fn(g);
  g.restore();
}

/** Spreads a W x H field of four floats per cell along rows and columns with an exponential fall-off of r cells: a sharp peak with long tails. */
function spread(p, W, H, r) {
  const k = Math.exp(-1 / r),
    n = (1 - k) / (1 + k),
    w = W * 4,
    q = p.slice(),
    end = p.length;
  for (let o = 0; o < end; o += w) {
    for (let i = o + 4; i < o + w; i++) p[i] += k * p[i - 4];
    for (let i = o + w - 5; i >= o; i--) {
      q[i] += k * q[i + 4];
      p[i] += k * q[i + 4];
    }
  }
  for (let i = 0; i < end; i++) q[i] = p[i] *= n;
  for (let i = w; i < end; i++) p[i] += k * p[i - w];
  for (let i = end - w - 1; i >= 0; i--) {
    q[i] += k * q[i + w];
    p[i] += k * q[i + w];
  }
  for (let i = 0; i < end; i++) p[i] *= n;
}
/**
 * Light that glowing shapes throw on whatever is behind them. draw(q) paints the sources in their own colours.
 * layers: [radius, gain in colour, gain in emission], narrow to wide. Worked out at a quarter of the size with plain arrays: stacks of
 * wide canvas blurs would take ten times as long.
 */
function shine(a, draw, ...layers) {
  const { g, e, w, h } = a;
  scratch(w, h, 0.25, draw, (c, cw, ch) => {
    // p: light so far, spread wider with every layer
    const W = c.width,
      H = c.height,
      q = c.getContext('2d'),
      img = q.getImageData(0, 0, W, H),
      d = img.data,
      p = new Float32Array(d.length),
      sum = new Float32Array(d.length);
    for (let i = 0; i < d.length; i += 4)
      if (d[i + 3]) {
        const v = d[i + 3] / 255;
        p[i] = d[i] * v;
        p[i + 1] = d[i + 1] * v;
        p[i + 2] = d[i + 2] * v;
        p[i + 3] = d[i + 3];
      }
    for (const [r, col, em] of layers) {
      spread(p, W, H, r * S * 0.2);
      for (let i = 0; i < p.length; i += 4) {
        sum[i] += p[i] * col;
        sum[i + 1] += p[i + 1] * col;
        sum[i + 2] += p[i + 2] * col;
        sum[i + 3] += p[i + 3] * em;
      }
    }
    for (const [ctx, own] of [
      [g, true],
      [e, false],
    ]) {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = own ? sum[i] : sum[i + 3];
        d[i + 1] = own ? sum[i + 1] : sum[i + 3];
        d[i + 2] = own ? sum[i + 2] : sum[i + 3];
        d[i + 3] = 255;
      }
      q.resetTransform();
      q.globalCompositeOperation = 'copy';
      q.putImageData(img, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(c, 0, 0, cw, ch);
      ctx.restore();
    }
  });
}

/**
 * Shades a w x h patch pixel by pixel, for things that need real form: porcelain, glass, rubber, toast.
 * fn(u, v, out) gets design units inside the patch and writes r, g, b (0..255) and a (0..1). res < 1 saves time on soft subjects.
 */
function render(g, x, y, w, h, fn, res = 1) {
  scratch(
    w,
    h,
    res,
    (q) => {
      const c = q.canvas,
        d = q.createImageData(c.width, c.height),
        p = d.data,
        o = [0, 0, 0, 1],
        s = 1 / (S * res);
      for (let j = 0, i = 0; j < c.height; j++)
        for (let k = 0; k < c.width; k++, i += 4) {
          o[3] = 1;
          fn((k + 0.5) * s, (j + 0.5) * s, o);
          p[i] = o[0];
          p[i + 1] = o[1];
          p[i + 2] = o[2];
          p[i + 3] = o[3] * 255;
        }
      q.putImageData(d, 0, 0);
    },
    (c, cw, ch) => g.drawImage(c, x, y, cw, ch),
  );
}

/** Tileable value noise, 256 x 256 bytes: `cells` lattice cells across, `oct` octaves. */
function noise(cells, oct, seed) {
  const n = 256,
    f = new Float32Array(n * n);
  let amp = 1;
  for (let o = 0, p = cells; o < oct; o++, p *= 2, amp *= 0.5) {
    const r = rng(seed + o),
      rows = new Float32Array(p * n),
      ease = (t) => t * t * (3 - 2 * t);
    for (let j = 0; j < p; j++) {
      const lat = Float32Array.from({ length: p }, () => r() - 0.5);
      for (let x = 0; x < n; x++) {
        const t = (x / n) * p,
          i = t | 0;
        rows[j * n + x] = lat[i] + (lat[(i + 1) % p] - lat[i]) * ease(t - i);
      }
    }
    for (let y = 0; y < n; y++) {
      const t = (y / n) * p,
        j = t | 0,
        v = ease(t - j),
        a = j * n,
        b = ((j + 1) % p) * n,
        q = y * n;
      for (let x = 0; x < n; x++) f[q + x] += amp * (rows[a + x] + (rows[b + x] - rows[a + x]) * v);
    }
  }
  let lo = 1e9,
    hi = -1e9;
  for (let i = 0; i < f.length; i++) {
    const v = f[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const out = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = ((f[i] - lo) / (hi - lo)) * 255;
  return out;
}
let CLOUD, CRUST, GRAIN; // broad, broken, and per-pixel noise
/** Smooth lookup into one of the noise tiles, 0..1. */
function sample(N, x, y) {
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    u = x - x0,
    v = y - y0,
    a = (y0 & 255) << 8,
    b = ((y0 + 1) & 255) << 8,
    i = x0 & 255,
    j = (x0 + 1) & 255;
  return ((N[a | i] * (1 - u) + N[a | j] * u) * (1 - v) + (N[b | i] * (1 - u) + N[b | j] * u) * v) / 255;
}

// ---- neon --------------------------------------------------------------------------------------------------------------

/** Glass edge, lit gas, hot core. Clear glass with neon burns red; the others are argon in coated tubes. */
const GAS = {
  red: [0xb00c04, 0xff2c0c, 0xffc498],
  orange: [0xc4450a, 0xff7a22, 0xffe6c0],
  gold: [0xb87a12, 0xffbe4a, 0xfff2cc],
  white: [0xc08a58, 0xffdcae, 0xfffaf0],
  blue: [0x1c4cae, 0x5a98f4, 0xe6f2ff],
  ice: [0x2a86a4, 0x82d6e6, 0xf0fdff],
  green: [0x0d8a48, 0x3fe084, 0xeafff0],
  pink: [0xb8365a, 0xff7898, 0xffeaf0],
  dead: [0x4a4442, 0x7d7470, 0x9b928c],
};
/** Opens closed loops at the bottom: a tube has two ends, and a gap of a few millimetres where they meet. */
function openLoop(q, gap) {
  if (!closed(q)) return q;
  const n = q.length / 2 - 1;
  let k = 0;
  for (let i = 0; i < n; i++) if (q[i * 2 + 1] > q[k * 2 + 1]) k = i;
  const r = [];
  for (let i = 0; i <= n; i++) {
    const j = (k + i) % n;
    r.push(q[j * 2], q[j * 2 + 1]);
  }
  const trim = (i, j) => {
    const dx = r[j] - r[i],
      dy = r[j + 1] - r[i + 1],
      l = Math.hypot(dx, dy),
      t = Math.min(0.9, gap / l);
    r[i] += dx * t;
    r[i + 1] += dy * t;
  };
  trim(0, 2);
  trim(r.length - 2, r.length - 4);
  return r;
}
/**
 * Lights a set of tubes: [{ p: polylines, c: GAS name, w: tube width, gap: draw the outline of a stroke this wide instead, on: 0..1,
 * caps: false hides the ends }].
 * The order is that of a real sign seen from the front: shadow on the backing, light spilled on it, glass posts, tubes, black end caps.
 */
function neon(a, tubes, o = {}) {
  const { g, e, w, h } = a,
    deep = o.deep ?? 9,
    spill = o.spill ?? 1,
    kinds = new Map(),
    level = (v) => [255 * v, 255 * v, 255 * v];
  for (const t of tubes) {
    const k = [t.c, t.w, t.gap, t.on, t.caps].join(),
      p = t.gap ? t.p : t.p.map((q) => openLoop(q, t.w * 0.9));
    if (kinds.has(k)) kinds.get(k).p.push(...p);
    else kinds.set(k, { on: 1, ...t, p: [...p] });
  }
  const T = [...kinds.values()].map((t) => ({ ...t, d: path(t.p), k: GAS[t.c] }));
  const line = (q, t, lw, c, op) => {
    q.lineCap = q.lineJoin = 'round';
    q.lineWidth = lw;
    if (c != null) q.strokeStyle = css(c);
    if (op) q.globalCompositeOperation = op;
    q.stroke(t.d);
    q.globalCompositeOperation = 'source-over';
  };
  scratch(
    w,
    h,
    0.25,
    (q) => {
      q.translate(deep * 0.35, deep * 0.9);
      T.forEach((t) => line(q, t, (t.gap ?? 0) + t.w * 1.2, 0));
    },
    (c, cw, ch) => {
      g.globalAlpha = 0.5;
      g.drawImage(c, 0, 0, cw, ch);
      g.globalAlpha = 1;
    },
  );
  shine(
    a,
    (q) => {
      for (const t of T) {
        q.globalAlpha = t.on * (t.gap ? 0.5 : 1) * (t.c === 'white' ? 0.72 : 1);
        line(q, t, (t.gap ?? 0) + t.w * 1.7, t.k[1], 'lighter');
      }
    },
    [deep, 0.75 * spill, 0.52 * spill],
    [deep * 4, 0.95 * spill, 0.66 * spill],
  );
  for (const t of T)
    if (!t.gap && t.caps !== false)
      along(t.p, 70, (x, y, r) =>
        keep(g, () => {
          g.translate(x, y);
          g.rotate(r);
          box(g, -1.6, -t.w * 0.95, 3.2, t.w * 1.9, css(0xcfd8d8, 0.3));
          box(g, -0.6, -t.w * 0.95, 1.2, t.w * 1.9, css(0x101010, 0.5));
        }),
      );
  for (const t of T) {
    const k = t.on >= 1 ? t.k : t.k.map((c, i) => mix(GAS.dead[i], c, t.on)),
      W = t.w;
    if (t.gap) {
      // double stroke: a fat line with its inside taken out leaves two parallel tubes that bend around every end
      const m = t.gap / 2 + W + 2,
        B = extent(t.p),
        x0 = Math.floor((B[0] - m) / 2) * 2,
        y0 = Math.floor((B[1] - m) / 2) * 2,
        bw = B[2] + m * 2 + 2,
        bh = B[3] + m * 2 + 2;
      const ring = (q, lw, c) =>
        scratch(
          bw,
          bh,
          1,
          (s) => {
            s.translate(-x0, -y0);
            line(s, t, t.gap + lw, c);
            line(s, t, t.gap - lw, 0, 'destination-out');
          },
          (c2, cw, ch) => q.drawImage(c2, x0, y0, cw, ch),
        );
      ring(g, W, k[0]);
      ring(g, W * 0.7, k[1]);
      ring(g, W * 0.3, k[2]);
      ring(e, W * 1.1, level(t.on));
      continue;
    }
    line(g, t, W, k[0]);
    line(g, t, W * 0.72, k[1]);
    line(g, t, W * 0.32, k[2]);
    line(e, t, W * 1.1, level(t.on));
    if (t.caps === false) continue;
    for (const q of t.p)
      for (const [i, j] of [
        [0, 2],
        [q.length - 2, q.length - 4],
      ]) {
        // electrodes in rubber boots
        const dx = q[j] - q[i],
          dy = q[j + 1] - q[i + 1],
          l = Math.hypot(dx, dy) || 1,
          X = (dx / l) * W,
          Y = (dy / l) * W,
          B = 1.25;
        for (const [s, c] of [
          [g, 0x14110f],
          [e, 0],
        ]) {
          s.lineCap = 'butt';
          s.lineWidth = W * B;
          s.strokeStyle = css(c);
          s.beginPath();
          s.moveTo(q[i] - X * 0.55, q[i + 1] - Y * 0.55);
          s.lineTo(q[i] + X * 0.85, q[i + 1] + Y * 0.85);
          s.stroke();
        }
        g.lineWidth = W * 0.22;
        g.strokeStyle = css(0x6a625c);
        g.beginPath();
        g.moveTo(q[i] - X * 0.3 - Y * 0.3, q[i + 1] - Y * 0.3 + X * 0.3);
        g.lineTo(q[i] + X * 0.65 - Y * 0.3, q[i + 1] + Y * 0.65 + X * 0.3);
        g.stroke();
      }
  }
}

// ---- finishing: weather, brick, merging ----------------------------------------------------------------------------------

/** How surfaces age. stain: broad tone changes, crust: blotches, grain, cockle: paper that has been wet, edge: dirt along the borders, fade: sun. */
const AGE = {
  paper: { stain: 0.15, crust: 0.1, grain: 0.07, cockle: 0.14, edge: 0.42, fade: 0.05 },
  vinyl: { stain: 0.08, crust: 0.05, grain: 0.06, cockle: 0.05, edge: 0.3, fade: 0 },
  steel: { stain: 0.18, crust: 0.2, grain: 0.05, cockle: 0, edge: 0.3, fade: 0 },
  plastic: { stain: 0.24, crust: 0.13, grain: 0.04, cockle: 0, edge: 0.3, fade: 0 },
  rough: { stain: 0.26, crust: 0.22, grain: 0.07, cockle: 0.22, edge: 0.4, fade: 0.04 },
  clean: { stain: 0.08, crust: 0.05, grain: 0.04, cockle: 0, edge: 0, fade: 0 },
};
/** The weather of a surface boiled down to two 256 x 256 tables in 1/256ths, because it is applied to every texel of the atlas. */
function tables(s) {
  if (s.broad) return s;
  const n = 65536,
    broad = new Int16Array(n),
    fine = new Int16Array(n),
    a = s.stain * 2,
    b = s.cockle * 14,
    c = s.crust * 2,
    d = s.grain * 2;
  for (let i = 0; i < n; i++) {
    broad[i] = (CLOUD[i] - 128) * a + (CLOUD[i] - CLOUD[(i + 256) & 65535]) * b + 256;
    fine[i] = (CRUST[i] - 128) * c + (GRAIN[i] - 128) * d;
  }
  return Object.assign(s, { broad, fine });
}

/**
 * Merges colour and emission of one sign into the atlas and lets eleven years of weather have a go at it. Light sources stay clean.
 * E is null for signs that do not glow. o: { on: surface, sheets: { nx, ny, at: [[dx, dy]] } pasted a hair out of line }
 */
function finish(out, size, X, Y, W, H, C, E, seed, { on = 'steel', sheets: paste } = {}) {
  const { broad, fine, edge, fade } = tables(AGE[on]),
    k = 1 / S,
    c = new Uint32Array(C.buffer),
    cx = new Uint8Array(W),
    ex = new Int16Array(W),
    from = new Int32Array(W);
  // faded blacks go warm grey
  const rim = (i, n) => {
      const d = Math.min(i, n - 1 - i) * k;
      return d < 40 ? (1 - d / 40) ** 2 * edge * 150 : 0;
    },
    keep = ((1 - fade) * 256) | 0,
    t0 = (160 * fade) | 0,
    t1 = (152 * fade) | 0,
    t2 = (136 * fade) | 0;
  for (let x = 0; x < W; x++) {
    cx[x] = x * k * 0.19 + seed * 37;
    ex[x] = rim(x, W);
    from[x] = x;
  }
  for (let y = 0, sheet = -1; y < H; y++) {
    if (paste && Math.floor((y / H) * paste.ny) !== sheet) {
      sheet = Math.floor((y / H) * paste.ny);
      for (let x = 0; x < W; x++) {
        const [dx, dy] = paste.at[sheet * paste.nx + Math.floor((x / W) * paste.nx)],
          y1 = Math.round(dy * S);
        from[x] = clamp(x + Math.round(dx * S), 0, W - 1) + ((sheet ? y1 < 0 : y1 > 0) && paste.ny > 1 ? y1 : 0) * W;
      }
    }
    const row = [
      out,
      (Y + y) * size + X,
      c,
      y * W,
      W,
      from,
      broad,
      ((y * k * 0.11) & 255) << 8,
      cx,
      fine,
      (y & 255) << 8,
      ex,
      rim(y, H) | 0,
      keep,
      t0,
      t1,
      t2,
    ];
    if (E) weatherLit(...row, E);
    else weather(...row);
  }
}
/** One row of a sign that does not glow. */
function weather(out, q, c, i, W, from, broad, b0, cx, fine, f0, ex, ey, keep, t0, t1, t2) {
  for (let x = 0; x < W; x++) {
    const p = c[i + from[x]] | 0,
      d = ex[x] > ey ? ex[x] : ey;
    let m = broad[b0 | cx[x]] + fine[f0 | (x & 255)] - d;
    m = m < 0 ? 0 : (m * keep) >> 8;
    let r = (((p & 255) * m) >> 8) + t0,
      g = ((((p >> 8) & 255) * m) >> 8) + t1,
      b = ((((p >> 16) & 255) * m) >> 8) + t2;
    if (r > 255) r = 255;
    if (g > 255) g = 255;
    if (b > 255) b = 255;
    out[q + x] = r | (g << 8) | (b << 16);
  }
}
/** The same with emission: the brighter a texel shines, the less of the dirt it shows. */
function weatherLit(out, q, c, i, W, from, broad, b0, cx, fine, f0, ex, ey, keep, t0, t1, t2, E) {
  for (let x = 0; x < W; x++) {
    const p = c[i + from[x]] | 0,
      em = E[(i + x) << 2] | 0;
    if (em > 250) {
      out[q + x] = (p & 0xffffff) | (em << 24);
      continue;
    }
    const d = ex[x] > ey ? ex[x] : ey;
    let m = broad[b0 | cx[x]] + fine[f0 | (x & 255)] - d;
    if (em > 90) m = 256 + (((m - 256) * (250 - em)) >> 7);
    m = m < 0 ? 0 : (m * keep) >> 8;
    let r = (((p & 255) * m) >> 8) + t0,
      g = ((((p >> 8) & 255) * m) >> 8) + t1,
      b = ((((p >> 16) & 255) * m) >> 8) + t2;
    if (r > 255) r = 255;
    if (g > 255) g = 255;
    if (b > 255) b = 255;
    out[q + x] = r | (g << 8) | (b << 16) | (em << 24);
  }
}

/** Painted walls. Here the second canvas holds where there is paint; old bricks show through wherever it has flaked off. */
function wall(out, size, X, Y, W, H, C, E, o) {
  const { ppm, wear = 0.5, lean = 0, seed = 3 } = o,
    course = 0.075 * ppm,
    brick = 0.225 * ppm,
    joint = 0.0105 * ppm,
    c = new Uint32Array(C.buffer),
    k = 1 / S;
  const line = (d, len) => clamp(joint / 2 - Math.min(d, len - d) + 0.5, 0, 1),
    id = [new Int32Array(W), new Int32Array(W)],
    jx = [new Float32Array(W), new Float32Array(W)];
  // running bond
  for (const r of [0, 1])
    for (let x = 0; x < W; x++) {
      const u = x + (r * brick) / 2,
        i = Math.floor(u / brick);
      id[r][x] = i;
      jx[r][x] = line(u - i * brick, brick);
    }
  const lookup = (f, d) => Uint8Array.from({ length: W }, (_, x) => x * k * f + d),
    xs = [lookup(0.17, seed * 20), lookup(0.31, 0), lookup(0.9, 0), lookup(0.06, seed * 31)];
  // what one brick looks like: tone, hue, and how badly it holds paint
  const N = Math.ceil(W / brick) + 2,
    rows = Math.ceil(H / course) + 1,
    kind = new Float32Array(N * rows * 3);
  for (let i = 0; i < N * rows; i++) {
    const h = Math.sin((i % N) * 127.1 + Math.floor(i / N) * 311.7 + seed) * 43758.5453,
      f = h - Math.floor(h);
    kind[i * 3] = 0.62 + 0.42 * f + (f > 0.93 ? -0.26 : 0);
    kind[i * 3 + 1] = (f * 7) % 1;
    kind[i * 3 + 2] = f > 0.955 ? 0.7 : ((f * 3) % 1) * 0.16;
  }
  for (let y = 0; y < H; y++) {
    const cr = Math.floor(y / course),
      r = cr & 1,
      fy = y - cr * course,
      v = y * k;
    wallRow(
      out,
      (Y + y) * size + X,
      c,
      E,
      y * W,
      W,
      id[r],
      jx[r],
      line(fy, course),
      1 + (0.5 - fy / course) * 0.22,
      kind,
      cr * N,
      xs,
      ((v * 0.23 + 40) & 255) << 8,
      ((v * 0.9) & 255) << 8,
      ((v * 0.06 + seed * 50) & 255) << 8,
      wear + (y / H - 0.5) * 0.12,
      lean / W,
    );
  }
}
function wallRow(out, q, c, E, i, W, id, jx, jy, relief, kind, first, [xa, xb, xc, xd], n0, n1, n2, wear, lean) {
  for (let x = 0; x < W; x++, i++) {
    const b = (first + id[x]) * 3,
      m = jx[x] > jy ? jx[x] : jy,
      grit = CRUST[n1 | xc[x]] * 0.0039,
      soot = 0.7 + CLOUD[n2 | xd[x]] * 0.0015,
      t = kind[b] * (0.84 + 0.32 * grit) * soot * relief * (1 - m),
      M = (0.8 + 0.3 * grit) * soot * m,
      hue = kind[b + 1];
    let R = (98 + hue * 20) * t + 94 * M,
      G = (57 + hue * 11) * t + 86 * M,
      B = (45 + hue * 6) * t + 76 * M;
    const em = E[i << 2];
    if (em > 0) {
      // paint lets go where water sits: at the joints, on soft bricks, in broad patches
      const n = CLOUD[n0 | xa[x]] * 0.00243 + CRUST[n0 | xb[x]] * 0.00102 + grit * 0.22,
        age = wear + lean * (x - W * 0.5) + m * 0.1 + kind[b + 2] * 0.55;
      let on = (n - age + 0.17) * 6.5;
      if (on > 0) {
        on = (on > 1 ? 1 : on) * em * 0.00353 * (0.82 + 0.18 * grit);
        const p = c[i],
          l = (0.78 + 0.26 * grit) * (0.9 + 0.12 * kind[b]) * (0.2 + 0.8 * relief) * (1 - m * 0.28);
        R += ((p & 255) * l - R) * on;
        G += (((p >> 8) & 255) * l - G) * on;
        B += (((p >> 16) & 255) * l - B) * on;
      }
    }
    out[q + x] = R | (G << 8) | (B << 16);
  }
}

/** Repeats the border of a sign outwards. */
function bleed(out, size, x, y, w, h, n) {
  for (let j = y; j < y + h; j++) {
    out.fill(out[j * size + x], j * size + x - n, j * size + x);
    out.fill(out[j * size + x + w - 1], j * size + x + w, j * size + x + w + n);
  }
  for (let j = 1; j <= n; j++) {
    out.copyWithin((y - j) * size + x - n, y * size + x - n, y * size + x + w + n);
    out.copyWithin((y + h - 1 + j) * size + x - n, (y + h - 1) * size + x - n, (y + h - 1) * size + x + w + n);
  }
}

const TO_LIN = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));
const TO_SRGB = Uint8Array.from({ length: 4097 }, (_, i) => {
  const v = i / 4096;
  return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
});
/**
 * Half-size copy of a level. Averaged in linear light, and emission is weighted by brightness: a thin bright tube on a dark panel must still
 * shine when the whole sign is ten pixels tall. The mipmaps a GPU makes would average the two apart and switch distant neon off.
 */
async function halve(src, n, pause) {
  const m = n >> 1,
    out = new Uint32Array(m * m);
  for (let y = 0; y < m; y++) {
    halveRow(src, y * 2 * n, n, out, y * m, m);
    if (y % 256 === 255) await pause();
  }
  return out;
}
function halveRow(src, i, n, out, o, m) {
  for (const end = o + m; o < end; o++, i += 2) {
    const a = src[i] | 0,
      b = src[i + 1] | 0,
      c = src[i + n] | 0,
      d = src[i + n + 1] | 0;
    if (a === b && a === c && a === d) {
      out[o] = a;
      continue;
    }
    if ((a | b | c | d) >>> 24 === 0) {
      out[o] =
        ((((a & 0xff00ff) + (b & 0xff00ff) + (c & 0xff00ff) + (d & 0xff00ff) + 0x20002) >>> 2) & 0xff00ff) |
        ((((a & 0xff00) + (b & 0xff00) + (c & 0xff00) + (d & 0xff00) + 0x200) >>> 2) & 0xff00);
      continue;
    }
    const ra = TO_LIN[a & 255],
      rb = TO_LIN[b & 255],
      rc = TO_LIN[c & 255],
      rd = TO_LIN[d & 255],
      ga = TO_LIN[(a >> 8) & 255],
      gb = TO_LIN[(b >> 8) & 255],
      gc = TO_LIN[(c >> 8) & 255],
      gd = TO_LIN[(d >> 8) & 255];
    const ba = TO_LIN[(a >> 16) & 255],
      bb = TO_LIN[(b >> 16) & 255],
      bc = TO_LIN[(c >> 16) & 255],
      bd = TO_LIN[(d >> 16) & 255];
    const la = ra * 0.3 + ga * 0.6 + ba * 0.1 + 1e-4,
      lb = rb * 0.3 + gb * 0.6 + bb * 0.1 + 1e-4,
      lc = rc * 0.3 + gc * 0.6 + bc * 0.1 + 1e-4,
      ld = rd * 0.3 + gd * 0.6 + bd * 0.1 + 1e-4;
    const A = ((a >>> 24) * la + (b >>> 24) * lb + (c >>> 24) * lc + (d >>> 24) * ld) / (la + lb + lc + ld);
    out[o] =
      TO_SRGB[((ra + rb + rc + rd) * 1024) | 0] |
      (TO_SRGB[((ga + gb + gc + gd) * 1024) | 0] << 8) |
      (TO_SRGB[((ba + bb + bc + bd) * 1024) | 0] << 16) |
      ((A + 0.5) << 24);
  }
}

const pair = []; // the two canvases every sign is painted on: colour and emission
/** Paints one frame of a sign into an RGBA pixel array at (X, Y). W, H: its size there. */
function paint(name, frame, out, size, X, Y, W, H) {
  const s = SIGNS[name],
    [w, h] = s.design,
    two = s.kind !== 'print' || s.wall;
  S = W / w;
  if (!pair.length)
    for (let i = 0; i < 2; i++) pair.push(document.createElement('canvas').getContext('2d', { willReadFrequently: true, alpha: false }));
  for (const g of two ? pair : [pair[0]]) {
    g.canvas.width = W;
    g.canvas.height = H;
    g.setTransform(S, 0, 0, H / h, 0, 0);
  } // H / h can differ from S by a hair
  const [g, e] = pair,
    o = PAINT[name]({ g, e, w, h, r: rng(strHash(name) + frame) }, frame),
    C = g.getImageData(0, 0, W, H).data,
    E = two ? e.getImageData(0, 0, W, H).data : null;
  if (s.wall) wall(out, size, X, Y, W, H, C, E, { ppm: W / s.size[0], seed: s.id, ...o });
  else finish(out, size, X, Y, W, H, C, E, s.id, o);
}
function prepare() {
  CLOUD ??= noise(4, 4, 11);
  CRUST ??= noise(16, 4, 77);
  if (!GRAIN) {
    const r = rng(5);
    GRAIN = new Uint8Array(65536);
    for (let i = 0; i < 65536; i++) GRAIN[i] = (r() + r() + r()) * 85;
  }
  // one variable font file holds every weight
  return Promise.race([document.fonts?.load(`900 40px ${FACE}`, 'Aa').catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
}

/** One sign on its own, for the preview tool: { w, h, data } with emission in alpha. */
export async function paintSign(name, scale = 1) {
  await prepare();
  const s = SIGNS[name],
    n = s.frames ?? 1,
    W = Math.round(s.w * 4096 * scale),
    H = Math.round(s.h * 4096 * scale),
    size = W * n,
    out = new Uint32Array(size * H);
  for (let k = 0; k < n; k++) paint(name, k, out, size, W * k, 0, W, H);
  return { w: size, h: H, data: new Uint8ClampedArray(out.buffer) };
}

/**
 * The atlas as a texture: sRGB colour, emission in alpha, its own mipmaps. 4096 for computers, 2048 for phones.
 * Works in slices of a few milliseconds so that the loading screen keeps moving.
 */
export async function signAtlas(size = 4096) {
  await prepare();
  const out = new Uint32Array(size * size);
  let t = performance.now();
  for (const name of SIGN_LIST) {
    const s = SIGNS[name],
      x = Math.round(s.x * size),
      y = Math.round(s.y * size),
      w = Math.round(s.w * size),
      h = Math.round(s.h * size),
      n = s.frames ?? 1;
    for (let k = 0; k < n; k++) paint(name, k, out, size, x + w * k, y, w, h);
    bleed(out, size, x, y, w * n, h, (SIGN_BLEED * size) / 4096);
    if (performance.now() - t > 24) {
      await breathe();
      t = performance.now();
    }
  }
  pool.length = pair.length = 0;
  return signTexture(out, size, breathe);
}
/** Finished texels (one 32-bit word each) -> texture with its own mipmaps. */
export async function signTexture(texels, size, pause = async () => {}) {
  const mipmaps = [];
  for (let p = texels, n = size; ; p = await halve(p, n, pause), n >>= 1) {
    mipmaps.push({ data: new Uint8Array(p.buffer, p.byteOffset, p.byteLength), width: n, height: n });
    if (n === 1) break;
  }
  const tex = new THREE.DataTexture(mipmaps[0].data, size, size);
  tex.mipmaps = mipmaps;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  // call after the first frame to give back 85 MB
  tex.userData.release = () => {
    tex.mipmaps = [];
    tex.image = { width: size, height: size, data: null };
  };
  return tex;
}
const breathe = () =>
  new Promise((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      r();
    };
    c.port2.postMessage(0);
  });

// ---- the signs ---------------------------------------------------------------------------------------------------------

const PAINT = {};

/** Old sheet metal behind neon: seams, a rolled edge, bolts and what has run out of them. */
function panel(a, c, o = {}) {
  const { g, w, h, r } = a,
    { frame = 7, rust = 0.5, bolt = 74, tint = mix(c, 0x000000, 0.35), seams = 0 } = o;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, mix(c, 0xffffff, 0.05)], [0.5, c], [1, mix(c, 0, 0.25)]));
  for (let i = 1; i <= seams; i++) {
    const x = w > h ? (w * i) / (seams + 1) : 0,
      y = w > h ? 0 : (h * i) / (seams + 1),
      W = w > h ? 1.6 : w,
      H = w > h ? h : 1.6;
    box(g, x, y, W, H, css(0, 0.5));
    box(g, x + (w > h ? 1.6 : 0), y + (w > h ? 0 : 1.6), w > h ? 1 : w, w > h ? h : 1, css(0xffffff, 0.08));
  }
  if (frame) {
    g.lineWidth = frame;
    g.strokeStyle = css(tint);
    g.strokeRect(frame / 2, frame / 2, w - frame, h - frame);
    g.lineWidth = 1.2;
    g.strokeStyle = css(0xffffff, 0.12);
    g.strokeRect(frame, frame, w - frame * 2, h - frame * 2);
    g.strokeStyle = css(0, 0.55);
    g.strokeRect(frame + 1.4, frame + 1.4, w - frame * 2 - 2.8, h - frame * 2 - 2.8);
  }
  const m = frame + 9,
    nx = Math.max(1, Math.round((w - m * 2) / bolt)),
    ny = Math.max(1, Math.round((h - m * 2) / bolt)),
    at = [];
  for (let i = 0; i <= nx; i++) at.push([m + ((w - m * 2) * i) / nx, m], [m + ((w - m * 2) * i) / nx, h - m]);
  for (let i = 1; i < ny; i++) at.push([m, m + ((h - m * 2) * i) / ny], [w - m, m + ((h - m * 2) * i) / ny]);
  for (const [x, y] of at) {
    if (r() < rust) {
      const L = r.range(18, 90),
        W = r.range(2, 6);
      box(g, x - W / 2, y, W, L, grad(g, 0, y, 0, y + L, [0, 0x7a4022, 0.5], [0.3, 0x6a3a22, 0.3], [1, 0x5a3422, 0]));
    }
    disc(g, x + 0.6, y + 1, 2.6, css(0, 0.5));
    disc(g, x, y, 2.2, mix(c, 0xc8c0b4, 0.35));
    disc(g, x - 0.6, y - 0.7, 0.8, css(0xffffff, 0.35));
  }
}

// ---- neon signs --------------------------------------------------------------------------------------------------------

/** Boards that are not rectangles: whatever is outside stays pure black, which means a hole (see `cut` in world/signs.js). */
const clipTo = ({ g, e }, p) => {
  g.clip(p);
  e.clip(p);
};
/** Rounded rectangle as path data, starting at the bottom left where the tube ends hide. */
const frame = (x, y, w, h, r) =>
  `M${x + r} ${y + h}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r + 6}`;
const letters = (s, x, y, cap, o) => word(MONO, s, x, y, cap, o).p[0];
/** Chinese characters in a 100 x 100 box, stroke by stroke. */
const HAN = {
  tea: 'M8 15H92M33 3V27M67 3V27M50 25C42 42 26 54 7 62M50 25C58 42 74 54 93 62M27 60H73M50 44V92C50 98 44 98 38 94M34 68C30 78 24 85 16 90M66 68C70 78 76 85 84 90',
  umbrella:
    'M50 3C40 22 24 34 4 42M50 3C60 22 76 34 96 42M32 34C30 41 26 46 20 50M32 38L43 49M68 34C66 41 62 46 56 50M68 38L79 49M32 53C30 60 26 65 20 69M32 57L43 68M68 53C66 60 62 65 56 69M68 57L79 68M8 76H92M50 27V99',
};

PAINT.nHotel = (a) => {
  const { w, h } = a;
  panel(a, 0x23262a, { seams: 2 });
  neon(a, [
    ...[...'HOTEL'].map((ch, i) => ({ p: letters(ch, w / 2, 182 + i * 143, 112, { al: 0.5 }), c: 'red', w: 6.5, gap: 19, on: i === 3 ? 0.14 : 1 })),
    { p: lines(frame(22, 22, w - 44, h - 44, 14)), c: 'white', w: 6 },
  ]);
};
PAINT.nNoodles = (a) => {
  const { g, w } = a;
  panel(a, 0x3a1a16, { seams: 1 });
  const wavy = (x, y0, y1, d) =>
    `M${x} ${y0}C${x - d} ${y0 - (y0 - y1) * 0.25} ${x + d} ${y0 - (y0 - y1) * 0.42} ${x} ${y0 - (y0 - y1) * 0.6}S${x + d * 0.6} ${y1 + (y0 - y1) * 0.12} ${x + d * 0.3} ${y1}`;
  neon(a, [
    { p: lines('M206 356C150 350 102 306 100 232H380C378 306 330 350 274 356M196 374H284'), c: 'red', w: 8 },
    { p: lines('M136 276C156 262 172 262 190 276S228 290 246 276S284 262 302 276S332 288 346 278'), c: 'gold', w: 6 },
    { p: lines([178, 200, 222, 244].map((x, i) => wavy(x, 222 - (i % 2) * 4, 100 - i * 6, 13)).join('')), c: 'white', w: 6.5, caps: false },
    { p: lines('M118 118L404 44M126 88L396 26'), c: 'gold', w: 6.5 },
    { p: lines(wavy(306, 210, 116, 17) + wavy(342, 206, 100, -17)), c: 'ice', w: 5.5, on: 0.85 },
    { p: letters('NOODLES', w / 2, 440, 42, { al: 0.5, fit: 320 }), c: 'white', w: 6, caps: false },
  ]);
  g.fillStyle = css(0xe8d8b8, 0.7);
  type(g, 'SINCE THE 1ST FLOOR', w / 2, 463, 9, { w: 600, st: 112, tr: 180, al: 0.5 });
};
PAINT.nRepair = (a) => {
  const { g, w } = a;
  panel(a, 0x1f2c38, { seams: 1, rust: 0.7 });
  g.fillStyle = css(0xd8cfb8, 0.8);
  type(g, 'WHILE YOU WAIT', w / 2, 446, 12, { w: 700, st: 112, tr: 160, al: 0.5 });
  neon(a, [
    { p: place(lines(HAN.umbrella), 58, 42, 2.52), c: 'blue', w: 7.5, caps: false },
    { p: letters('UMBRELLAS', w / 2, 366, 36, { al: 0.5, fit: 276 }), c: 'white', w: 5.5, caps: false },
    { p: letters('MENDED', w / 2, 420, 36, { al: 0.5, fit: 206 }), c: 'white', w: 5.5, caps: false },
  ]);
};
PAINT.nOpen = (a) => {
  const { w, h } = a;
  panel(a, 0x191b1f, { rust: 0.2 });
  neon(
    a,
    [
      { p: lines(`O${w / 2} ${h / 2} 176 106 95 445`), c: 'blue', w: 6 },
      { p: lines(`O${w / 2} ${h / 2} 162 93 95 445`), c: 'blue', w: 5, on: 0.7 },
      { p: script('open', 78, 152, 60), c: 'red', w: 7.5 },
    ],
    { deep: 7 },
  );
};
PAINT.nBar = (a) => {
  const { w, h } = a;
  panel(a, 0x1d2a26, { seams: 2 });
  neon(a, [
    ...[...'BAR'].map((ch, i) => ({ p: letters(ch, 44 + [0, 110, 226][i], 206, 128), c: 'orange', w: 7, gap: 22 })),
    { p: lines('M422 214V134L362 58H482L422 134M386 218H458'), c: 'green', w: 7 },
    { p: lines('O436 84 11 11 90 450M398 50L434 82'), c: 'red', w: 5, caps: false },
    { p: lines('M380 80C396 74 408 86 424 80'), c: 'ice', w: 4.5, caps: false },
    { p: lines(`M34 ${h - 30}H${w - 34}`), c: 'white', w: 6, on: 0.9 },
    { p: lines(`M34 28H336`), c: 'white', w: 6, on: 0.1 },
  ]);
};
PAINT.nTea = (a) => {
  const { w, h } = a;
  panel(a, 0x26302a, { rust: 0.6 });
  neon(
    a,
    [
      { p: lines(`O${w / 2} ${h / 2} 140 140 95 445`), c: 'white', w: 6 },
      { p: place(lines(HAN.tea), 82, 74, 1.72, 1.8), c: 'green', w: 8, caps: false },
    ],
    { deep: 8 },
  );
};
PAINT.nFish = (a) => {
  const { g, w } = a;
  panel(a, 0x1c2a38, { seams: 2 });
  g.fillStyle = css(0xe6dcc2, 0.8);
  type(g, 'E. KOWALCZYK & DAUGHTERS, FISHMONGERS', w / 2, 260, 9, { w: 600, st: 112, tr: 140, al: 0.5 });
  neon(a, [
    {
      p: lines(
        'M58 130C120 50 262 34 372 104C392 118 408 120 424 104C446 82 470 66 500 58C486 92 482 120 484 140C486 164 492 188 504 206C472 200 446 182 424 158C408 142 392 144 372 156C262 224 120 212 58 130',
      ),
      c: 'orange',
      w: 8,
    },
    { p: lines('M150 76C176 106 176 156 150 186'), c: 'orange', w: 6.5, caps: false },
    { p: lines('M226 50C244 30 276 26 304 32C294 44 290 52 292 62'), c: 'orange', w: 6.5, caps: false },
    { p: lines('O108 116 10 10 90 450'), c: 'white', w: 5, caps: false },
    { p: letters('VERY LOCAL', 192, 144, 30, { fit: 192 }), c: 'white', w: 5, caps: false },
    {
      p: lines(
        'M60 232C80 218 98 218 118 232S156 246 176 232S214 218 234 232S272 246 292 232S330 218 350 232S388 246 408 232S446 218 466 232S492 242 506 236',
      ),
      c: 'blue',
      w: 6,
    },
  ]);
};
PAINT.nMoon = (a) => {
  const { w } = a;
  panel(a, 0x20242e, { rust: 0.4 });
  const star = (x, y, r) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}`;
  neon(a, [
    {
      p: lines('M196 40C120 44 72 98 76 160C80 224 134 266 196 262C226 260 248 250 262 236C206 240 160 206 156 152C152 104 168 64 196 40'),
      c: 'gold',
      w: 8,
    },
    { p: lines('M96 150C102 159 114 160 122 153'), c: 'gold', w: 5, caps: false },
    { p: lines(star(252, 86, 24) + star(304, 150, 15) + star(222, 150, 11)), c: 'ice', w: 5, caps: false },
    { p: letters('NIGHT KITCHEN', w / 2, 326, 34, { al: 0.5, fit: 292 }), c: 'white', w: 5, caps: false },
  ]);
};
PAINT.nArrow = (a) => {
  const { g, w, h } = a,
    A = 'M184 14L356 226H282V474H86V226H12Z',
    P = path(lines(A));
  keep(g, () => {
    g.fillStyle = grad(g, 0, 0, 0, h, [0, 0x9c2418], [1, 0x6d160f]);
    g.fill(P);
    g.clip(P);
    g.lineJoin = 'round';
    g.lineWidth = 46;
    g.strokeStyle = css(0xc9a05c);
    g.stroke(P);
    g.lineWidth = 6;
    g.strokeStyle = css(0x4a1510);
    g.stroke(P);
  });
  clipTo(a, P);
  neon(
    a,
    [
      { p: letters('U', w / 2 - 34, 396, 104, { al: 0.5 }), c: 'white', w: 7, gap: 18 },
      { p: letters('P', w / 2 + 39, 396, 104, { al: 0.5 }), c: 'white', w: 7, gap: 18 },
      { p: lines('M124 172L184 98L244 172M184 98V252'), c: 'white', w: 7 },
    ],
    { spill: 0.8 },
  );
  // a chain of small bulbs along the border, a few of them long gone
  const at = [];
  along([lines('M184 33L333 216H271V463H97V216H35Z')[0]], 25, (x, y) => at.push([x, y]));
  bulbs(a, at, 7);
};
PAINT.nLaundry = (a) => {
  const { g } = a;
  panel(a, 0x2b3a44, { seams: 2 });
  g.fillStyle = css(0xe8e0cc, 0.75);
  type(g, 'WASH. DRY. REPEAT.', 96, 211, 10, { w: 600, st: 112, tr: 160 });
  const L = lines(
    'M96 76C116 72 150 54 152 32C152 18 132 18 124 36C112 62 116 104 92 132C80 146 60 142 60 132C62 120 84 122 100 130C124 143 150 150 180 139.4',
  );
  neon(a, [
    { p: join([...L, ...script('aundry', 180, 158, 62)]), c: 'ice', w: 7.5 },
    { p: [...lines('O566 72 20 20 90 450'), ...lines('O604 46 13 13 90 450'), ...lines('O604 96 9 9 90 450')], c: 'white', w: 5, caps: false },
    { p: lines('M96 188C200 178 380 180 436 186'), c: 'red', w: 6 },
  ]);
};
PAINT.nPharmacy = (a) => {
  const { g, w } = a,
    X = (m) => {
      const n = w - m,
        p = 80 + m,
        q = w - p;
      return `M${p} ${n}V${q}H${m}V${p}H${p}V${m}H${q}V${p}H${n}V${q}H${q}V${n}Z`;
    };
  g.fillStyle = grad(g, 0, 0, 0, w, [0, 0x25352f], [1, 0x18231f]);
  g.fill(path(lines(X(6))));
  g.lineWidth = 6;
  g.lineJoin = 'round';
  g.strokeStyle = css(0x5a665f);
  g.stroke(path(lines(X(9))));
  clipTo(a, path(lines(X(6))));
  neon(
    a,
    [
      { p: lines(X(26)), c: 'green', w: 7 },
      { p: lines(X(42)), c: 'green', w: 6.5 },
      { p: lines(X(57)), c: 'green', w: 6, on: 0.5 },
    ],
    { spill: 0.8 },
  );
};
PAINT.nJazz = (a) => {
  const { g, w } = a;
  panel(a, 0x2c1c20, { seams: 1 });
  g.fillStyle = css(0xe6d8bc, 0.8);
  type(g, 'FORMERLY THE BASEMENT', w / 2, 508, 9.5, { w: 600, st: 112, tr: 150, al: 0.5 });
  const J = lines('M118 58C100 52 84 56 78 64C84 56 100 52 118 58C104 110 96 142 82 164C66 186 40 176 48 158C60 136 104 134 130 113');
  neon(a, [
    { p: join([...J, ...script('azz', 130, 130, 57)]), c: 'pink', w: 7.5 },
    {
      p: lines(
        'M92 236C98 214 122 208 142 216C160 224 164 240 168 262L196 408C204 452 246 452 250 412L262 330C264 314 276 306 296 300L332 312C318 316 304 326 302 344L292 414C284 494 184 498 168 418L142 270L168 262',
      ),
      c: 'gold',
      w: 7,
    },
    { p: [...lines('O186 312 7 7 90 450'), ...lines('O193 346 7 7 90 450'), ...lines('O200 380 7 7 90 450')], c: 'white', w: 4.5, caps: false },
    { p: lines('M52 300V244L84 236V292'), c: 'ice', w: 5.5, caps: false },
    { p: [...lines('O44 302 9 7 0 340'), ...lines('O76 294 9 7 0 340')], c: 'ice', w: 5, caps: false },
  ]);
};
PAINT.n24h = (a) => {
  const { w, h } = a;
  panel(a, 0x1b1c1f, { rust: 0.3 });
  neon(a, [
    { p: lines(`O${w / 2} ${h / 2} 112 112 95 445`), c: 'red', w: 7 },
    { p: letters('24', w / 2 - 16, 174, 78, { al: 0.5, tr: 6 }), c: 'red', w: 8, caps: false },
    { p: lines('M200 126V174M200 154C204 142 224 142 224 156V174'), c: 'white', w: 6, caps: false },
  ]);
};
PAINT.nSwift = (a) => {
  panel(a, 0x1d2733, { seams: 1, rust: 0.4 });
  // seen from above, banking to the right: a swift is mostly wing
  const c = Math.cos(-0.5),
    s = Math.sin(-0.5),
    bird = warp(
      lines(
        'M72 0C64 -10 54 -13 44 -13C24 -78 -28 -140 -96 -164C-60 -118 -30 -62 -14 -15C-34 -12 -48 -9 -60 -6L-104 -20L-78 0L-104 20L-60 6C-48 9 -34 12 -14 15C-30 62 -60 118 -96 164C-28 140 24 78 44 13C54 13 64 10 72 0',
      ),
      (x, y) => [206 + (x * c - y * s * 0.92) * 0.98, 108 + (x * s + y * c * 0.92) * 0.66],
    );
  neon(a, [
    { p: bird, c: 'blue', w: 7 },
    { p: letters('THE SWIFT', 292, 206, 26, { fit: 128 }), c: 'white', w: 4.5, caps: false },
  ]);
};

/** Small incandescent bulbs in sockets, a few of them burnt out. */
function bulbs(a, at, r, lost = 0.06) {
  const { g, e } = a,
    dead = at.map((_, i) => (i * 7 + 3) % Math.round(1 / lost) === 0); // spread out, or a letter could lose its whole arm
  const each = (q, R, c) => {
    q.fillStyle = css(c);
    q.beginPath();
    at.forEach(([x, y], i) => {
      if (!dead[i]) {
        q.moveTo(x + R, y);
        q.arc(x, y, R, 0, TAU);
      }
    });
    q.fill();
  };
  shine(a, (q) => each(q, r * 1.4, 0xff9a3c), [r * 1.4, 0.85, 0.65], [r * 5, 0.5, 0.35]);
  at.forEach(([x, y], i) => {
    disc(g, x, y, r * 1.12, css(0x2a1a10, 0.8));
    if (dead[i]) {
      disc(g, x, y, r, 0x4a4038);
      disc(g, x - r * 0.3, y - r * 0.35, r * 0.3, css(0xffffff, 0.4));
    }
  });
  each(g, r, 0xffb45c);
  each(e, r, 0xffffff);
  each(g, r * 0.62, 0xffe9c4);
}

// ---- channel letters and lightboxes --------------------------------------------------------------------------------------

/**
 * Channel letters: sheet-metal cans with a lit acrylic face. draw(q) fills the letters in the current fillStyle.
 * o: { face, hot: colour in the middle of a stroke, can: colour of the sides, dx, dy: which way the sides show, on 0..1,
 * r: how soft the light inside is, halo: light on the backing }
 */
function cans(a, x, y, w, h, draw, o) {
  const { g, e } = a,
    { face, hot = 0xffffff, can = 0x2a2725, dx = 3, dy = 6, on = 1, r = 6, halo = 0.5 } = o,
    n = Math.ceil(Math.hypot(dx, dy) / 2);
  if (halo)
    shine(
      a,
      (q) => {
        q.fillStyle = css(face);
        draw(q);
      },
      [24, halo * on * 0.9, halo * on * 0.7],
    );
  for (let i = n; i > 0; i--)
    for (const [q, c] of [
      [g, mix(can, 0, (i / n) * 0.45)],
      [e, 0],
    ])
      keep(q, () => {
        q.translate((dx * i) / n, (dy * i) / n);
        q.fillStyle = css(c);
        draw(q);
      });
  for (const [q, edge, mid] of [
    [g, face, hot],
    [e, [165 * on, 165 * on, 165 * on], [255 * on, 255 * on, 255 * on]],
  ]) {
    scratch(
      w,
      h,
      1,
      (s) => {
        s.translate(-x, -y);
        s.fillStyle = css(edge);
        draw(s);
        soft(s, r, mid, 0.85, draw, 'source-atop');
      },
      (c, cw, ch) => q.drawImage(c, x, y, cw, ch),
    );
  }
}
/** Steel lattice that carries letters on a roof. Everything between the bars stays black, which means a hole. */
function truss(a, step = 58) {
  const { g, w, h, r } = a,
    bar = (x0, y0, x1, y1, t, c) => {
      g.lineCap = 'butt';
      g.lineWidth = t;
      g.strokeStyle = css(c);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    };
  const n = Math.round(w / step),
    c = () => mix(0x3a332e, 0x5a4234, r());
  for (let i = 0; i < n; i++) {
    const x = (i * w) / n,
      X = x + w / n;
    bar(x, h * 0.9, X, h * 0.16, 2.6, c());
    bar(x, h * 0.16, X, h * 0.9, 2.2, c());
  }
  for (let i = 0; i <= n; i++) {
    const x = clamp((i * w) / n, 2.5, w - 2.5);
    bar(x, h * 0.04, x, h, 5, c());
    bar(x - 1.6, h * 0.04, x - 1.6, h, 1, mix(c(), 0xffffff, 0.15));
  }
  for (const y of [0.16, 0.54, 0.9]) {
    bar(0, h * y, w, h * y, 6, c());
    bar(0, h * y - 2.4, w, h * y - 2.4, 1.2, 0x7a6a5c);
    bar(0, h * y + 2.6, w, h * y + 2.6, 1.4, 0x1c1816);
  }
}
/** Light inside a plastic box: fluorescent tubes across it, dim at their ends, some of them tired. n rows along the long side. */
function tubes(a, x, y, w, h, o = {}) {
  const { e, r } = a,
    { across = w > h, len = 200, rows = 2, low = 0.55, tired = [] } = o,
    L = across ? w : h,
    D = across ? h : w,
    n = Math.max(1, Math.round(L / len));
  const v = (k) => {
    const q = 255 * k;
    return [q, q, q];
  };
  box(e, x, y, w, h, v(low * 0.9));
  keep(e, () => {
    e.beginPath();
    e.rect(x, y, w, h);
    e.clip();
    e.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const p = tired.includes(i) ? 0.22 : r.range(0.88, 1),
        q0 = (i * L) / n,
        q1 = q0 + L / n;
      for (let j = 0; j < rows; j++) {
        const c = ((j + 0.5) / rows) * D,
          s = (D / rows) * 0.62,
          k = (1 - low) * p;
        e.globalAlpha = 1;
        e.fillStyle = across
          ? grad(e, 0, y + c - s, 0, y + c + s, [0, 0xffffff, 0], [0.5, 0xffffff, k], [1, 0xffffff, 0])
          : grad(e, x + c - s, 0, x + c + s, 0, [0, 0xffffff, 0], [0.5, 0xffffff, k], [1, 0xffffff, 0]);
        if (across) e.fillRect(x + q0 + 5, y + c - s, q1 - q0 - 10, s * 2);
        else e.fillRect(x + c - s, y + q0 + 5, s * 2, q1 - q0 - 10);
      }
      if (tired.includes(i)) {
        e.globalCompositeOperation = 'source-over';
        box(e, across ? x + q0 : x, across ? y : y + q0, across ? L / n : w, across ? h : L / n, css(0, 0.35));
        e.globalCompositeOperation = 'lighter';
      }
    }
  });
}
/** Letters cut from black film keep the light in; coloured film lets some of it out. */
const film = (a, c, through, fn) => {
  a.g.fillStyle = a.g.strokeStyle = css(c);
  fn(a.g);
  keep(a.e, () => {
    a.e.fillStyle = a.e.strokeStyle = css(0, 1 - through);
    fn(a.e);
  });
};
/** Dirt that has collected inside the bottom of a lightbox, with the usual flies. */
function flies(a, x, y, w, h, n = 40) {
  const { g, r } = a;
  box(g, x, y + h - 16, w, 16, grad(g, 0, y + h - 16, 0, y + h, [0, 0x3a2a10, 0], [1, 0x3a2a10, 0.55]));
  for (let i = 0; i < n; i++) {
    g.fillStyle = css(0x1a1208, r.range(0.3, 0.8));
    g.beginPath();
    g.ellipse(x + r() * w, y + h - r() * r() * 16 - 2, r.range(0.8, 2.2), r.range(0.6, 1.2), r() * 3, 0, TAU);
    g.fill();
  }
}
/** The metal box around a lightbox face. */
function casing(a, c, m) {
  const { g, e, w, h } = a;
  g.lineWidth = m;
  g.strokeStyle = grad(g, 0, 0, 0, h, [0, mix(c, 0xffffff, 0.18)], [0.15, c], [1, mix(c, 0, 0.4)]);
  g.strokeRect(m / 2, m / 2, w - m, h - m);
  g.lineWidth = 1.5;
  g.strokeStyle = css(0, 0.6);
  g.strokeRect(m, m, w - m * 2, h - m * 2);
  g.strokeStyle = css(0xffffff, 0.14);
  g.strokeRect(1, 1, w - 2, h - 2);
  e.lineWidth = m;
  e.strokeStyle = '#000';
  e.strokeRect(m / 2, m / 2, w - m, h - m);
}

PAINT.roofHalcyon = (a) => {
  const { w, h } = a;
  truss(a);
  const p = romanPath('HOTEL HALCYON', w / 2, 146, 122, { nib: 21, hair: 6.5, serif: 9, slab: 7, al: 0.5, fit: w - 60 });
  cans(a, 0, 0, w, h, (q) => q.fill(p), { face: 0xf02a10, hot: 0xff6030, can: 0x4a1a12, dy: 7, dx: 2, r: 5, halo: 0 });
  return { on: 'clean' };
};
PAINT.roofTidewater = (a) => {
  const { g, w, h } = a,
    L = 'TIDEWATER MUTUAL',
    o = { w: 800, st: 125, tr: 40 };
  truss(a);
  const k = (w - 50) / type(null, L, 0, 0, 92, o),
    at = [...L].map((_, i) => 25 + (i ? type(null, L.slice(0, i) + '|', 0, 0, 92, o) - type(null, '|', 0, 0, 92, o) : 0) * k);
  // the second E has been waiting for an electrician, the T after it is thinking about it
  for (const [on, set] of [
    [1, (i) => i !== 7 && i !== 12],
    [0.1, (i) => i === 7],
    [0.55, (i) => i === 12],
  ])
    cans(
      a,
      0,
      14,
      w,
      h - 20,
      (q) => {
        for (let i = 0; i < L.length; i++) if (set(i)) type(q, L[i], at[i], 124, 92 * k, o);
      },
      { face: 0x9fc0f0, hot: 0xffffff, can: 0x3a4250, dy: 7, dx: 2, r: 5, halo: 0, on },
    );
  return { on: 'clean' };
};
PAINT.roofSaltmarket = (a) => {
  const { g, w } = a,
    L = 'SALTMARKET',
    o = { al: 0.5, fit: w - 90 };
  truss(a);
  for (const [dy, pen, c] of [
    [9, 33, 0x34100a],
    [6, 33, 0x48150c],
    [3, 33, 0x5c1b10],
    [0, 33, 0xd9c9a4],
    [0, 27, 0xa82a17],
    [0, 21, 0x861d11],
  ]) {
    g.strokeStyle = css(c);
    mono(g, L, w / 2 + dy * 0.3, 140 + dy, 106, { ...o, pen });
  }
  const at = [];
  along(word(MONO, L, w / 2, 140, 106, o).p[0], 15.5, (x, y) => {
    if (!at.some(([X, Y]) => Math.hypot(X - x, Y - y) < 10)) at.push([x, y]);
  });
  bulbs(a, at, 5, 0.03);
  return { on: 'clean' };
};
PAINT.park = (a) => {
  const { g, w, h } = a;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0xf6c83a], [0.7, 0xf2bd30], [1, 0xe0a426]));
  tubes(a, 0, 0, w, h, { len: 260, rows: 2, tired: [2] });
  film(a, 0x17130e, 0.04, (q) => {
    [...'PARK'].forEach((ch, i) => type(q, ch, w / 2, 160 + i * 130, 104, { w: 900, st: 112, al: 0.5 }));
  });
  film(a, 0xb3200f, 0.7, (q) => {
    q.beginPath();
    for (const [x, y] of [
      [34, 668],
      [92, 612],
      [92, 644],
      [168, 644],
      [168, 692],
      [92, 692],
      [92, 724],
    ])
      q.lineTo(x, y);
    q.fill();
  });
  // the correction, screwed on after the flood
  for (const q of [a.g, a.e])
    keep(q, () => {
      q.translate(w / 2, 598);
      q.rotate(-0.045);
      if (q === a.e) {
        box(q, -78, -30, 156, 56, 0);
        return;
      }
      box(q, -74, -24, 156, 56, css(0, 0.45));
      box(q, -78, -30, 156, 56, 0xe9e4d6);
      q.fillStyle = css(0x1d3f66);
      type(q, 'BOATS ONLY', 0, 7, 19, { w: 800, st: 75, al: 0.5, max: 134 });
      for (const [x, y] of [
        [-71, -23],
        [71, -23],
        [-71, 19],
        [71, 19],
      ])
        disc(q, x, y, 2.4, 0x5a5650);
    });
  flies(a, 12, 12, w - 24, h - 24, 30);
  casing(a, 0x3a3632, 13);
  return { on: 'plastic' };
};
PAINT.marquee = (a) => {
  const { g, e, w, h, r } = a;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0x8a1d14], [0.3, 0x74160f], [1, 0x4e0d09]));
  // crown with the name, then the lit panel with its changeable letters
  for (let i = 0; i < 26; i++) box(g, (i * w) / 26, 0, w / 52, 108, css(0x000000, 0.14));
  const bx = 34,
    by = 118,
    bw = w - 68,
    bh = 240;
  box(g, bx, by, bw, bh, 0xfff3da);
  tubes(a, bx, by, bw, bh, { len: 230, rows: 3, low: 0.62, tired: [3] });
  for (let i = 0; i <= 3; i++) {
    const y = by + (i * bh) / 3;
    film(a, 0x8a8070, 0.5, (q) => q.fillRect(bx, y - 1.5, bw, 3));
  }
  const rows = ['THE DRY SEASON', 'LAST WEEK AGAIN', 'NO WADING IN THE AISLES'];
  rows.forEach((s, i) => {
    const cap = [56, 56, 40][i],
      o = { w: 700, st: [88, 88, 75][i] },
      y = by + ((i + 0.5) * bh) / 3 + cap / 2,
      W = type(null, s, 0, 0, cap, o) + (s.length - 1) * 5;
    let x = w / 2 - W / 2;
    // loose letters on rails: none of them quite straight, one borrowed from another set
    [...s].forEach((ch, k) => {
      const cw = type(null, ch, 0, 0, cap, o),
        red = i === 1 && k > 9,
        t = r.range(-0.016, 0.016),
        dy = r.range(-1.2, 1.2);
      if (ch !== ' ')
        film(a, red ? 0xb01e12 : 0x16110e, red ? 0.4 : 0.03, (q) =>
          keep(q, () => {
            q.translate(x, y + dy);
            q.rotate(t);
            type(q, ch === 'E' && i === 1 && k === 6 ? '3' : ch, 0, 0, cap, o);
          }),
        );
      x += cw + 5;
    });
  });
  flies(a, bx, by, bw, bh, 60);
  const p = romanPath('ORPHEON', w / 2, 84, 62, { nib: 15, hair: 4, serif: 7, slab: 4.4, al: 0.5, tr: 34 });
  cans(a, 0, 0, w, 112, (q) => q.fill(p), { face: 0xff5a30, hot: 0xffd0a0, can: 0x3a0f0a, r: 4, dy: 4, dx: 1, halo: 0.9 });
  const at = [];
  along([lines(`M20 106H${w - 20}V${h - 14}H20Z`)[0]], 21, (x, y) => at.push([x, y]));
  along([lines(`M20 14H${w - 20}`)[0]], 21, (x, y) => at.push([x, y]));
  bulbs(a, at, 5.4);
  return { on: 'plastic' };
};
PAINT.grocer = (a) => {
  const { g, w, h } = a;
  box(g, 0, 0, w, h, 0xf3efc4);
  box(g, 0, h * 0.72, w, h * 0.28, 0xc2281a);
  tubes(a, 0, 0, w, h, { len: 200, rows: 2, tired: [0], low: 0.6 });
  keep(a.e, () => box(a.e, 0, h * 0.72, w, h, css(0, 0.35)));
  film(a, 0x12633a, 0.45, (q) => type(q, 'NIGHT GROCER', 182, 96, 58, { w: 900, st: 100, fit: 586 }));
  film(a, 0xfff6e2, 1, (q) => type(q, 'FRUIT   BATTERIES   CANDLES   BAIT', 184, 149, 17, { w: 700, st: 112, tr: 60, fit: 582 }));
  // an orange, drawn by somebody's nephew
  film(a, 0xf08a1c, 0.75, (q) => disc(q, 96, 62, 44));
  film(a, 0xf9b04a, 0.9, (q) => disc(q, 82, 46, 13));
  film(a, 0x2c7a3c, 0.5, (q) => {
    q.beginPath();
    q.moveTo(98, 20);
    q.quadraticCurveTo(118, -2, 146, 12);
    q.quadraticCurveTo(124, 34, 98, 20);
    q.fill();
  });
  flies(a, 9, 9, w - 18, h - 18, 90);
  casing(a, 0x4a4a46, 9);
  return { on: 'plastic' };
};
PAINT.bank = (a) => {
  const { g, e, w, h } = a;
  box(g, 0, 0, w, h, grad(g, 0, 0, w, h, [0, 0x16302a], [0.5, 0x1c3a32], [1, 0x122822]));
  // green marble: a few veins, then brass letters standing off it with the light behind them
  for (let i = 0; i < 22; i++) {
    g.strokeStyle = css(0xa8c4b0, a.r.range(0.04, 0.16));
    g.lineWidth = a.r.range(0.6, 2);
    g.beginPath();
    let x = a.r() * w,
      y = -5;
    g.moveTo(x, y);
    while (y < h) {
      x += a.r.range(-26, 34);
      y += a.r.range(8, 26);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const p = romanPath('THE OTHER BANK', w / 2, 108, 62, { nib: 14, hair: 3.4, serif: 7, slab: 3.6, al: 0.5, fit: w - 110 }),
    draw = (q) => q.fill(p);
  shine(
    a,
    (q) => {
      q.fillStyle = css(0xffe9c4);
      draw(q);
    },
    [4, 1.9, 1.9],
    [17, 1.5, 1.5],
  );
  for (const [q, c] of [
    [g, 0x3a2a14],
    [e, 0],
  ])
    keep(q, () => {
      q.translate(0.8, 1.6);
      q.fillStyle = css(c);
      draw(q);
    });
  g.fillStyle = grad(g, 0, 46, 0, 108, [0, 0xc9a45c], [0.45, 0x8a6a34], [0.55, 0x6a4e24], [1, 0xa8823f]);
  draw(g);
  e.fillStyle = '#000';
  draw(e);
  g.fillStyle = css(0xd8c698, 0.75);
  type(g, 'EST. ON THE LEFT ONE', w / 2, 138, 9, { w: 500, st: 125, tr: 260, al: 0.5 });
  return { on: 'vinyl' };
};
PAINT.baths = (a) => {
  const { g, w, h } = a;
  box(g, 0, 0, w, h, 0xe9f4ee);
  box(g, 0, 0, w, 196, 0x1f7d78);
  box(g, 0, h - 118, w, 118, 0xc22a1a);
  tubes(a, 0, 0, w, h, { len: 200, rows: 2, low: 0.62 });
  keep(a.e, () => {
    box(a.e, 0, 0, w, 196, css(0, 0.4));
    box(a.e, 0, h - 118, w, 118, css(0, 0.35));
  });
  film(a, 0xf4fbf6, 1, (q) => {
    q.lineCap = 'round';
    q.lineWidth = 13;
    q.beginPath();
    q.ellipse(w / 2, 124, 56, 36, 0, Math.PI * 0.98, Math.PI * 0.02, true);
    q.stroke();
    q.lineWidth = 11;
    for (const x of [-27, 0, 27]) {
      q.beginPath();
      q.moveTo(w / 2 + x, 124);
      q.bezierCurveTo(w / 2 + x - 17, 100, w / 2 + x + 17, 82, w / 2 + x, x ? 54 : 40);
      q.stroke();
    }
  });
  film(a, 0x12403e, 0.12, (q) => [...'BATHS'].forEach((ch, i) => type(q, ch, w / 2, 250 + i * 58, 42, { w: 800, st: 112, al: 0.5 })));
  film(a, 0xfff2de, 1, (q) => {
    type(q, 'HOT', w / 2, h - 58, 36, { w: 900, st: 125, al: 0.5 });
    type(q, 'FLOOR 12', w / 2, h - 30, 12, { w: 700, st: 112, tr: 60, al: 0.5 });
  });
  flies(a, 9, 9, w - 18, h - 18, 24);
  casing(a, 0x55605e, 10);
  return { on: 'plastic' };
};
PAINT.dentist = (a) => {
  const { g, e, w, h } = a;
  box(g, 0, 0, w, h, 0x22262a);
  const R = 104,
    p = new Path2D();
  p.arc(w / 2, h / 2, R, 0, TAU);
  keep(g, () => {
    g.clip(p);
    box(g, 0, 0, w, h, 0xeaf3ff);
  });
  keep(e, () => {
    e.clip(p);
    box(e, 0, 0, w, h, radial(e, w / 2, h / 2, 10, R, [0, 0xffffff], [0.7, 0xd0d0d0], [1, 0x808080]));
  });
  film(a, 0x2a62a8, 0.35, (q) => {
    q.lineWidth = 9;
    q.lineJoin = 'round';
    q.stroke(
      path(
        place(
          lines(
            'M50 22C38 8 14 8 10 32C7 50 20 58 22 78C24 96 30 102 35 96C40 88 40 68 50 68C60 68 60 88 65 96C70 102 76 96 78 78C80 58 93 50 90 32C86 8 62 8 50 22Z',
          ),
          74,
          34,
          0.94,
        ),
      ),
    );
    type(q, 'DENTIST', w / 2, 172, 21, { w: 800, st: 100, al: 0.5 });
    type(q, 'YES, STILL', w / 2, 194, 11, { w: 600, st: 100, al: 0.5 });
  });
  g.lineWidth = 11;
  g.strokeStyle = grad(g, 0, 10, 0, h, [0, 0xb8c0c6], [0.5, 0x6d757c], [1, 0x3a4046]);
  g.stroke(p);
  e.lineWidth = 11;
  e.strokeStyle = '#000';
  e.stroke(p);
  g.lineWidth = 1.4;
  g.strokeStyle = css(0, 0.6);
  g.beginPath();
  g.arc(w / 2, h / 2, R - 6, 0, TAU);
  g.stroke();
};
PAINT.pier = (a) => {
  const { g, w, h } = a;
  box(g, 0, 0, w, h, 0x173f74);
  box(g, w - 150, 0, 150, h, 0xf0b92c);
  tubes(a, 0, 0, w, h, { len: 210, rows: 2, low: 0.66 });
  keep(a.e, () => box(a.e, 0, 0, w - 150, h, css(0, 0.45)));
  film(a, 0xf6f8fa, 1, (q) => {
    q.fill(path(place(lines('M4 52H96L82 80H20ZM22 48V32H70L78 48ZM34 28V16H52V28Z'), 22, 28, 1.06)));
    q.lineWidth = 6;
    q.lineCap = 'round';
    q.stroke(path(place(lines('M2 92C10 84 18 84 26 92S42 100 50 92S66 84 74 92S90 100 98 92'), 22, 32, 1.06)));
    type(q, 'FERRY', 146, 104, 62, { w: 800, st: 100, max: 306 });
    type(q, 'Mind the step. There is no step.', 148, 144, 15, { w: 500, st: 100 });
  });
  film(a, 0x14181c, 0.04, (q) => {
    q.lineWidth = 17;
    q.lineCap = 'butt';
    q.lineJoin = 'miter';
    q.beginPath();
    q.moveTo(w - 118, h / 2 - 16);
    q.lineTo(w - 38, h / 2 - 16);
    q.moveTo(w - 72, h / 2 - 52);
    q.lineTo(w - 36, h / 2 - 16);
    q.lineTo(w - 72, h / 2 + 20);
    q.stroke();
    type(q, 'ROOF 4', w - 75, 152, 19, { w: 800, st: 88, al: 0.5 });
  });
  flies(a, 9, 9, w - 18, h - 18, 30);
  casing(a, 0x3c4248, 9);
  return { on: 'plastic' };
};

PAINT.loopName = (a) => {
  // the maglev is new, so its signs are too
  const { g, w, h } = a,
    teal = 0x35c3b6;
  box(g, 0, 0, w, h, 0x15191c);
  box(a.e, 0, 0, w, h, 0x101010);
  film(a, teal, 1, (q) => {
    q.fillRect(0, h - 9, w, 9);
    q.lineWidth = 11;
    q.beginPath();
    q.arc(74, 66, 38, 0, TAU);
    q.stroke();
  });
  film(a, 0x15191c, 0.06, (q) => q.fillRect(28, 57, 24, 18));
  film(a, 0xf6f8fa, 1, (q) => {
    q.beginPath();
    q.roundRect(24, 60, 24, 12, 6);
    q.fill();
    type(q, 'Cisterns', 138, 88, 45, { w: 700, st: 100 });
    type(q, 'THE LOOP', w - 28, 62, 15, { w: 800, st: 112, tr: 80, al: 1 });
    type(q, 'All roofs, both ways round.', w - 28, 90, 12.5, { w: 500, st: 100, al: 1 });
  });
  return { on: 'clean' };
};
PAINT.waterTaxi = (a) => {
  const { g, w, h } = a;
  box(g, 0, 0, w, h, 0xffeeb8);
  tubes(a, 0, 0, w, h, { len: 300, rows: 1, low: 0.7 });
  film(a, 0x15120c, 0.04, (q) => {
    type(q, 'TAXI', w / 2, 68, 44, { w: 900, st: 100, al: 0.5, tr: 30 });
    for (let i = 0; i < 24; i++) q.fillRect(i * 12, h - 26 + (i % 2) * 12, 12, 12);
  });
  flies(a, 7, 7, w - 14, h - 14, 14);
  casing(a, 0xd8a418, 7);
  return { on: 'plastic' };
};

// ---- billboards: what weather and paste do to them ------------------------------------------------------------------------

/** Pasted paper: sheets meet in visible seams, each a shade off its neighbour and some a hair out of line. Returns the offsets for finish(). */
function sheets(a, nx, ny, amt = 1) {
  const { g, w, h, r } = a,
    W = w / nx,
    H = h / ny,
    at = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      at.push(r() < 0.45 * amt ? [r.range(-2, 2), r.range(-1.6, 1.6)] : [0, 0]);
      box(g, i * W, j * H, W, H, r() < 0.6 ? css(0x1a1408, r() * 0.09 * amt) : css(0xfff6e0, r() * 0.07 * amt));
    }
  for (let i = 1; i < nx; i++) {
    box(g, i * W - 1, 0, 1.6, h, css(0x1a1408, 0.24 * amt));
    box(g, i * W + 0.6, 0, 1.1, h, css(0xfffaf0, 0.22 * amt));
    box(g, i * W - 9, 0, 9, h, grad(g, i * W - 9, 0, i * W, 0, [0, 0, 0], [1, 0x1a1408, 0.1 * amt]));
  }
  for (let j = 1; j < ny; j++) {
    box(g, 0, j * H - 1, w, 1.4, css(0x1a1408, 0.22 * amt));
    box(g, 0, j * H + 0.4, w, 1, css(0xfffaf0, 0.2 * amt));
  }
  return { nx, ny, at };
}
/** Water that came over the top edge and brought some of the roof along. */
function drips(a, n, len = 0.6, alpha = 0.16, c = 0x1c1710) {
  const { g, w, h, r } = a;
  for (let i = 0; i < n; i++) {
    const x = r() * w,
      W = r.range(2, 5) * (1 + r() * 3),
      L = h * r.range(0.1, len);
    box(g, x - W / 2, 0, W, L, grad(g, 0, 0, 0, L, [0, c, alpha * r.range(0.4, 1)], [0.7, c, alpha * 0.3], [1, c, 0]));
  }
}
/** A corner that has come unstuck and hangs forward. sx, sy: which corner (0 or 1), s: how much of it, under: colour of what is behind. */
function peel(a, sx, sy, s, under = 0x6a5a46, back = 0xd8d2c4) {
  const { g, w, h } = a;
  keep(g, () => {
    g.translate(sx * w, sy * h);
    g.scale(sx ? -1 : 1, sy ? -1 : 1); // work in the top left corner
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(s, 0);
    g.quadraticCurveTo(s * 0.62, s * 0.3, s * 0.5, s * 0.52);
    g.quadraticCurveTo(s * 0.3, s * 0.72, 0, s * 1.05);
    g.closePath();
    g.fillStyle = grad(g, 0, 0, s * 0.7, s * 0.7, [0, under], [1, mix(under, 0, 0.55)]);
    g.fill();
    for (let i = 0; i < 9; i++) box(g, a.r() * s * 0.5, a.r() * s * 0.5, a.r() * s * 0.3, 1.4, css(0xe0d6c0, 0.25));
    soft(g, s * 0.07, 0, 0.5, (q) => {
      q.beginPath();
      q.moveTo(s * 1.02, 0);
      q.lineTo(s * 1.0, s * 0.74);
      q.lineTo(s * 0.62, s * 1.06);
      q.lineTo(0, s * 1.1);
      q.lineTo(s * 0.5, s * 0.52);
      q.fill();
    });
    g.beginPath();
    g.moveTo(s, 0);
    g.quadraticCurveTo(s * 0.62, s * 0.3, s * 0.5, s * 0.52);
    g.quadraticCurveTo(s * 0.3, s * 0.72, 0, s * 1.05);
    g.quadraticCurveTo(s * 0.5, s * 1.0, s * 0.74, s * 0.8);
    g.quadraticCurveTo(s * 0.98, s * 0.5, s, 0);
    g.closePath();
    g.fillStyle = grad(
      g,
      s * 0.42,
      s * 0.42,
      s * 0.84,
      s * 0.84,
      [0, mix(back, 0, 0.45)],
      [0.35, back],
      [0.7, mix(back, 0xffffff, 0.3)],
      [1, mix(back, 0, 0.35)],
    );
    g.fill();
  });
}
/** Screen dots whose size follows fn(x, y) 0..1: the way tone was printed on big posters. */
function halftone(g, x, y, w, h, pitch, angle, c, fn) {
  const co = Math.cos(angle),
    si = Math.sin(angle),
    R = Math.hypot(w, h) / 2,
    cx = x + w / 2,
    cy = y + h / 2,
    n = Math.ceil(R / pitch);
  g.fillStyle = css(c);
  g.beginPath();
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const u = cx + (i * co - j * si) * pitch,
        v = cy + (i * si + j * co) * pitch;
      if (u < x - pitch || v < y - pitch || u > x + w + pitch || v > y + h + pitch) continue;
      const r = Math.sqrt(clamp(fn(u, v), 0, 1) / Math.PI) * pitch * 1.12;
      if (r > 0.25) {
        g.moveTo(u + r, v);
        g.arc(u, v, r, 0, TAU);
      }
    }
  g.fill();
}
/** Water seen at a flat angle: lens-shaped glints that get wider and further apart towards the viewer. */
function glints(g, x, y, w, h, c, n, r, alpha = 0.5) {
  for (let i = 0; i < n; i++) {
    const t = r() ** 1.6,
      Y = y + t * h,
      L = (0.03 + t * 0.12) * w * r.range(0.4, 1.2),
      H = 0.5 + t * 2.4;
    g.fillStyle = css(c, alpha * r.range(0.3, 1));
    g.beginPath();
    const X = x + r() * w;
    g.moveTo(X - L, Y);
    g.quadraticCurveTo(X, Y - H, X + L, Y);
    g.quadraticCurveTo(X, Y + H, X - L, Y);
    g.fill();
  }
}
const blob = (q, pts) => {
  q.beginPath();
  q.fill(path(lines(pts)));
};

// ---- billboards ------------------------------------------------------------------------------------------------------------

/** A rubber boot, 200 x 320, toe to the left, airbrushed. */
function boot(g, x, y, k, base, dim = 0) {
  const body = path(
      lines(
        'M78 6C96 1 148 1 168 6C171 60 169 120 163 176C160 202 166 220 173 240C178 256 178 276 176 292H8C2 284 0 268 6 256C14 238 40 230 60 216C78 203 85 190 85 170C84 110 80 60 78 6',
      ),
    ),
    dark = mix(base, 0, 0.62),
    light = mix(base, 0xffffff, 0.42);
  keep(g, () => {
    g.translate(x, y);
    g.scale(k, k);
    g.fillStyle = css(0x0c0d0c);
    g.fill(path(lines('M4 284H178V312H128L124 302H84L78 308H16C6 306 3 296 4 284Z')));
    g.fillStyle = css(0xc9b48a);
    g.fill(path(lines('M3 286H178V296H3Z')));
    for (let i = 0; i < 12; i++) box(g, 14 + i * 14, 302, 7, 9, css(0x2a2a26));
    g.fillStyle = css(base);
    g.fill(body);
    keep(g, () => {
      g.clip(body);
      box(
        g,
        60,
        0,
        120,
        230,
        grad(g, 78, 0, 172, 0, [0, dark, 0.75], [0.2, base, 0], [0.62, base, 0], [0.9, dark, 0.95], [1, mix(base, 0xffffff, 0.12), 0.8]),
      );
      soft(g, 16, dark, 0.85, (q) => blob(q, 'M170 170C140 220 150 262 90 262C50 262 20 272 0 300H190V170Z'));
      soft(g, 7, light, 0.7, (q) => blob(q, 'M22 252C44 240 70 236 92 206C90 232 60 250 30 262Z'));
      soft(g, 5, light, 0.8, (q) => blob(q, 'M98 14C106 12 112 12 116 14C118 80 116 140 112 186C108 196 102 196 100 186C102 130 100 70 98 14Z'));
      soft(g, 1.6, 0xffffff, 0.85, (q) => blob(q, 'M103 22H110C112 80 111 130 108 168C106 172 104 172 104 166C105 120 104 70 103 22Z'));
      soft(g, 1.6, 0xffffff, 0.7, (q) => blob(q, 'M24 256C40 246 58 242 74 230C70 242 50 252 30 259Z'));
      g.lineWidth = 2;
      g.strokeStyle = css(dark, 0.9);
      g.stroke(path(lines('M4 272C40 262 100 268 178 266M60 216C84 224 120 226 166 214M44 226C52 236 54 250 52 266')));
      g.lineWidth = 1.2;
      g.strokeStyle = css(light, 0.5);
      g.stroke(path(lines('M4 274C40 264 100 270 178 268')));
      box(g, 70, 30, 110, 17, css(dark, 0.85));
      box(g, 70, 30, 110, 2, css(light, 0.5));
    });
    g.strokeStyle = css(0xd8c48c);
    g.lineWidth = 4;
    g.strokeRect(139, 27, 17, 23);
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(139, 38);
    g.lineTo(158, 38);
    g.stroke();
    g.fillStyle = css(0x0a0f0c);
    g.beginPath();
    g.ellipse(123, 7, 45, 6.5, 0, 0, TAU);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = css(light);
    g.stroke();
    if (dim) {
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = css(dim, 0.45);
      g.fill(body);
    }
  });
}
PAINT.boots = (a) => {
  const { g, w, h, r } = a,
    sea = 262,
    Y = 0xe3a634;
  box(g, 0, 0, w, h, radial(g, 860, 150, 40, 900, [0, 0xf0ba4a], [0.45, Y], [1, 0xb87a1c]));
  box(g, 0, sea, w, h - sea, grad(g, 0, sea, 0, h, [0, 0xb27a1e], [0.25, 0x8a5a14], [1, 0x4c2f0a]));
  const back = (q) => boot(q, 168, 0, 1, 0x1f5a3c, 0x7a5010),
    front = (q) => boot(q, 0, 8, 1, 0x1f5a3c);
  scratch(400, 330, 1, back, (far, fw, fh) =>
    scratch(400, 330, 1, front, (near, nw, nh) => {
      // the reflection first, upside down and pulled about by the ripples; then rings; then the pair itself
      const px = far.height / fh;
      for (let y = 318; y < h; y += 2) {
        const t = (y - 318) / 30,
          v = 2 * (y - 318) + 2;
        g.globalAlpha = 0.6 - t * 0.35;
        for (const c of [far, near]) g.drawImage(c, 0, (306 - v) * px, c.width, 2 * px, 800 + Math.sin(y * 0.9) * (1 + t * 4), y, fw, 2);
      }
      g.globalAlpha = 1;
      glints(g, 0, sea, w, h - sea, 0xf6cf72, 90, r, 0.55);
      glints(g, 0, sea + 10, w, h - sea, 0x3a2408, 60, r, 0.5);
      g.drawImage(far, 780, 12, fw, fh);
      for (const [x, y, R] of [
        [1040, 316, 118],
        [890, 326, 124],
      ])
        for (let i = 0; i < 4; i++) {
          g.lineWidth = 2.6 - i * 0.5;
          g.strokeStyle = css(i % 2 ? 0x5a3a10 : 0xffe09a, 0.75 - i * 0.14);
          g.beginPath();
          g.ellipse(x, y, R + i * 26, (R + i * 26) * 0.12, 0, 0, TAU);
          g.stroke();
        }
      g.drawImage(near, 800, 12, nw, nh);
    }),
  );
  g.fillStyle = css(0x14261d);
  type(g, 'Stand in it.', 44, 204, 122, { w: 900, st: 75, tr: -18, max: 736 });
  type(g, 'MERIDIAN BOOTS', 50, 62, 23, { w: 800, st: 125, tr: 90 });
  g.fillStyle = css(0xffe3a4);
  type(g, 'Natural rubber. Made by hand on the nineteenth floor.', 50, 306, 14, { w: 500, st: 100, tr: 20 });
  drips(a, 46, 0.7, 0.13);
  const paste = sheets(a, 7, 2, 0.8);
  peel(a, 0, 0, 40);
  return { on: 'paper', sheets: paste };
};
PAINT.tidewater = (a) => {
  const { g, w, h } = a,
    sea = 200,
    o = { w: 800, st: 100, tr: -8, fit: 1096 };
  box(g, 0, 0, w, h, 0xe6e2d6);
  g.fillStyle = css(0x14171a);
  type(g, 'You knew.', 46, 262, 158, o);
  // under water everything is a little to the left of where it is
  keep(g, () => {
    g.beginPath();
    g.rect(0, sea, w, h);
    g.clip();
    box(g, 0, sea, w, h - sea, grad(g, 0, sea, 0, h, [0, 0x3b7f9c], [0.3, 0x2a6684], [1, 0x174660]));
    scratch(
      w,
      h,
      1,
      (q) => {
        q.fillStyle = css(0x0c2636);
        type(q, 'You knew.', 46, 262, 158, o);
      },
      (c, cw) => {
        const px = c.width / cw;
        for (let y = sea; y < h; y += 2) {
          const t = y - sea;
          g.globalAlpha = 0.92;
          g.drawImage(c, 0, y * px, c.width, 2 * px, -11 + Math.sin(t * 0.21) * 3.4 + Math.sin(t * 0.09 + 1) * 5, y + 3, cw, 2);
        }
        g.globalAlpha = 1;
      },
    );
    for (let i = 0; i < 26; i++) {
      const y = sea + 8 + a.r() * (h - sea),
        x = a.r() * w;
      g.lineWidth = a.r.range(1, 2.4);
      g.strokeStyle = css(0x8fc4d8, a.r.range(0.05, 0.22));
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x + 40, y - 6, x + 80, y + 6, x + a.r.range(90, 190), y);
      g.stroke();
    }
  });
  g.beginPath();
  g.moveTo(0, sea);
  for (let x = 0; x <= w; x += 8) g.lineTo(x, sea + Math.sin(x * 0.021) * 1.6 + Math.sin(x * 0.057) * 0.9);
  g.lineWidth = 7;
  g.strokeStyle = css(0x1c4a62, 0.55);
  g.stroke();
  keep(g, () => {
    g.translate(0, -2);
    g.lineWidth = 2.6;
    g.strokeStyle = css(0xf6fbfa);
    g.stroke();
  });
  g.fillStyle = css(0x14171a);
  type(g, 'TIDEWATER MUTUAL', w - 44, 74, 24, { w: 800, st: 88, al: 1 });
  type(g, 'Flood cover, from the twelfth floor up.', w - 44, 104, 14.5, { w: 500, st: 100, al: 1 });
  g.fillStyle = css(0xcfe6ee);
  type(g, 'Not available below the twelfth floor. You know why.', w - 44, h - 30, 11.5, { w: 500, st: 100, al: 1, tr: 10 });
  drips(a, 34, 0.5, 0.1);
  const paste = sheets(a, 6, 2, 0.6);
  return { on: 'paper', sheets: paste };
};
PAINT.lamps = (a) => {
  const { g, w, h, r } = a,
    W = 34,
    H = 52,
    px = 62,
    py = 84;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0x1a2028], [1, 0x10141a]));
  for (let y = 0; y < h; y += 5) box(g, 0, y, w, 1, css(0, 0.12));
  const X = (i) => 40 + i * px,
    Y = (j) => 22 + j * py,
    on = [9, 2];
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 19; i++) {
      if (i > 11 && j > 0 && j < 3) continue;
      const x = X(i),
        y = Y(j);
      box(g, x - 4, y - 5, W + 8, H + 11, 0x242b33);
      box(g, x - 6, y + H + 3, W + 12, 5, 0x2f373f);
      box(g, x, y, W, H, grad(g, x, y, x + W, y + H, [0, 0x0c1016], [0.4, 0x1b2530], [0.42, 0x0d1218], [1, 0x0a0d12]));
      box(g, x, y + H / 2 - 1, W, 2.4, 0x242b33);
      if (r() < 0.4) box(g, x, y, W, H * r.range(0.2, 0.7), css(0x2a323b, 0.7));
    }
  const x = X(on[0]),
    y = Y(on[1]);
  soft(g, 46, 0xffa040, 0.42, (q) => box(q, x - 26, y - 24, W + 52, H + 52), 'lighter');
  soft(g, 9, 0xffb858, 0.7, (q) => box(q, x - 4, y - 4, W + 8, H + 8), 'lighter');
  box(g, x, y, W, H, grad(g, x, y, x, y + H, [0, 0xffdf9c], [0.5, 0xffc466], [1, 0xe88a2c]));
  disc(g, x + 23, y + 17, 5, 0xfffbe8);
  box(g, x + 22.2, y, 1.4, 13, 0x5a3010);
  g.fillStyle = css(0x5a3010);
  blob(g, `M${x + 23} ${y + 9}L${x + 31} ${y + 18}H${x + 15}Z`);
  box(g, x, y + H / 2 - 1, W, 2, 0x7a4a1c);
  g.fillStyle = css(0x1a0f08);
  blob(
    g,
    `M${x + 5} ${y + H}C${x + 4} ${y + H - 11} ${x + 7} ${y + H - 14} ${x + 9} ${y + H - 16}L${x + 7} ${y + H - 23}L${x + 11} ${y + H - 20}H${x + 14}L${x + 18} ${y + H - 23}L${x + 17} ${y + H - 15}C${x + 22} ${y + H - 11} ${x + 21} ${y + H - 5} ${x + 21} ${y + H - 2}C${x + 25} ${y + H - 1} ${x + 27} ${y + H - 4} ${x + 27} ${y + H - 8}L${x + 29} ${y + H - 7}C${x + 29} ${y + H - 2} ${x + 27} ${y + H} ${x + 23} ${y + H}Z`,
  );
  g.fillStyle = css(0xf2dcb0);
  block(g, ['Be the window', 'that is on.'], X(12) - 4, 154, 36, 54, { w: 400, st: 100 });
  type(g, 'FERRO & VALE  LAMPS', X(12), 253, 11, { w: 700, st: 125, tr: 220 });
  drips(a, 20, 0.5, 0.2, 0x05070a);
  return { on: 'plastic' };
};
PAINT.herons = (a) => {
  const { g, w, h } = a,
    ink = 0x22343a,
    paper = 0xc6cdbb;
  box(g, 0, 0, w, h, paper);
  box(g, 0, 236, w, h, 0xaab9ac);
  for (let i = 0; i < 15; i++) {
    const y = 240 + i * i * 0.34;
    g.lineWidth = 1 + i * 0.12;
    g.strokeStyle = css(0xe6e9da, 0.75);
    g.beginPath();
    for (let x = 0; x <= w + 12; x += 12) g.lineTo(x, y + Math.sin((x * 0.05) / (1 + i * 0.1) + i * 2) * (0.6 + i * 0.12));
    g.stroke();
  }
  const H = lines(
      'M2 62L54 45C62 38 76 38 84 46L122 62L84 58C79 64 74 66 70 73C62 86 60 98 68 112C78 128 98 138 110 158C132 156 162 166 188 196C206 216 218 242 226 272C206 262 192 258 176 255C160 262 138 262 122 253C98 240 90 212 85 188C78 166 52 146 45 124C38 102 42 82 54 66L40 64Z',
    ),
    legs = lines('M138 252L134 322L139 392M160 254L169 318L162 392M139 392L122 396M139 392L150 397M162 392L146 397M162 392L174 396');
  for (const [flip, al] of [
    [1, 1],
    [-1, 0.2],
  ])
    keep(g, () => {
      g.globalAlpha = al;
      g.translate(800, flip > 0 ? -4 : 2 * 258 + 4);
      g.scale(0.66, 0.66 * flip);
      g.fillStyle = g.strokeStyle = css(ink);
      g.fill(path(H));
      g.lineWidth = 5;
      g.lineJoin = g.lineCap = 'round';
      g.stroke(path(legs));
    });
  disc(g, 800 + 64 * 0.66, -4 + 51 * 0.66, 2.4, 0xe8b83a);
  g.fillStyle = css(0x55696c);
  keep(g, () => {
    g.translate(800, -4);
    g.scale(0.66, 0.66);
    g.fill(path(lines('M116 170C146 168 176 188 196 220C176 206 146 200 124 206C112 196 112 180 116 170Z')));
  });
  g.fillStyle = css(ink);
  block(g, ['The herons', 'are not lost.'], 44, 96, 50, 68, { w: 800, st: 100, tr: -14 });
  type(g, 'Please stop giving them directions.', 46, 208, 19, { w: 500, st: 100 });
  // the board's seal: a drop over three waves
  keep(g, () => {
    g.translate(66, 268);
    g.lineWidth = 2;
    g.strokeStyle = css(ink);
    disc(g, 0, 0, 19, ink);
    g.fillStyle = css(paper);
    blob(g, 'M0 -14C5 -7 7 -4 7 0A7 7 0 0 1 -7 0'.replace('A7 7 0 0 1 -7 0', 'C7 9 -7 9 -7 0') + 'C-7 -4 -5 -7 0 -14Z');
  });
  g.fillStyle = css(ink);
  type(g, 'CITY WATER BOARD', 96, 266, 11.5, { w: 800, st: 112, tr: 110 });
  type(g, 'Public notice 114. They live here.', 96, 284, 9.5, { w: 500, st: 100 });
  drips(a, 40, 0.7, 0.12);
  const paste = sheets(a, 6, 2, 0.9);
  peel(a, 1, 0, 54, 0x70604c);
  return { on: 'paper', sheets: paste };
};

PAINT.ferry = (a) => {
  const { g, w, h, r } = a,
    cx = 270,
    sea = 352,
    night = 0x16333c,
    cream = 0xf0e3c6,
    red = 0xc63a22;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, sea, [0, 0x0f2730], [0.45, 0x1d4a52], [0.8, 0x6f8f80], [1, 0xe0b980]));
  soft(g, 40, 0xf6d49a, 0.6, (q) => disc(q, cx, sea, 190, null, 70));
  // the bow, dead ahead: one side in the light, one in the dark
  const L = 'M0 58L-150 74C-140 140 -96 230 -22 352H0Z',
    side = (sx, c0, c1, b) => {
      const P = path(warp(lines(b), (x, y) => [cx - x * sx, y]));
      g.fillStyle = grad(g, cx + 150 * sx, 0, cx, 0, [0, c0], [1, c1]);
      g.fill(P);
      return P;
    };
  box(g, cx - 66, 26, 132, 60, cream);
  box(g, cx, 26, 66, 60, css(0x7a8a80, 0.75));
  for (let i = -4; i < 4; i++) box(g, cx + i * 15 + 3, 38, 9, 13, i < 0 ? 0x24464c : 0x15282d);
  box(g, cx - 84, 62, 168, 14, 0xe6d8ba);
  box(g, cx, 62, 84, 14, 0x6e7e76);
  box(g, cx - 23, 0, 46, 28, red);
  box(g, cx, 0, 23, 28, 0x7c1f12);
  box(g, cx - 1.5, 0, 3, 60, 0x2c3b3c);
  side(-1, 0x4b7a80, 0x2b545c, L);
  side(1, 0x0a1a20, 0x12292f, L);
  const low = 'M0 268L-68 262C-54 296 -38 326 -22 352H0Z';
  side(-1, 0xe0512f, 0xb83219, low);
  side(1, 0x5c160b, 0x7a2010, low);
  const rail = 'M0 58L-150 74L-149 84L0 69Z';
  side(-1, 0xfaf0d8, 0xe8d8b4, rail);
  side(1, 0x8c9288, 0xb0ac98, rail);
  for (const s of [-1, 1]) {
    disc(g, cx + s * 58, 124, 10, 0x0a171b, 12);
    g.fillStyle = css(s < 0 ? 0xe8d9b8 : 0x5a6a68);
    blob(
      g,
      `M${cx + s * 56} 130H${cx + s * 60}V158C${cx + s * 74} 158 ${cx + s * 76} 146 ${cx + s * 78} 144C${cx + s * 78} 166 ${cx + s * 64} 170 ${cx + s * 58} 172C${cx + s * 50} 170 ${cx + s * 38} 166 ${cx + s * 38} 144C${cx + s * 40} 146 ${cx + s * 42} 158 ${cx + s * 56} 158Z`,
    );
  }
  g.strokeStyle = css(cream);
  mono(g, 'KESTREL', cx - 84, 108, 9, { al: 0.5, tr: 40, pen: 18 });
  // sea in flat bands, broken where the ship stands in it
  box(g, 0, sea, w, h - sea, grad(g, 0, sea, 0, h, [0, 0x24505a], [1, 0x0c2129]));
  keep(g, () => {
    g.beginPath();
    g.rect(0, sea, w, h);
    g.clip();
    for (let y = sea; y < h; y += 7) {
      const t = (y - sea) / (h - sea),
        W = 24 + t * 70;
      box(g, cx - W + Math.sin(y) * 7, y, W, 4, css(0xd04a2a, 0.75 - t * 0.5));
      box(g, cx + Math.sin(y * 1.7) * 6, y, W, 4, css(0x06141a, 0.7 - t * 0.4));
    }
  });
  for (let i = 0; i < 9; i++) {
    const y = sea + 4 + i * i * 1.25;
    g.fillStyle = css(0xf2d9a8, 0.55 - i * 0.04);
    for (const s of [-1, 1]) {
      const x = cx + s * (34 + i * 13);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + s * 60, y - 3 - i * 0.4, x + s * (110 + i * 22), y + 1);
      g.quadraticCurveTo(x + s * 60, y + 1, x, y);
      g.fill();
    }
  }
  g.fillStyle = css(cream);
  blob(
    g,
    `M${cx - 22} 352C${cx - 60} 342 ${cx - 92} 356 ${cx - 128} 358C${cx - 80} 364 ${cx - 40} 362 ${cx} 360C${cx + 40} 362 ${cx + 80} 364 ${cx + 128} 358C${cx + 92} 356 ${cx + 60} 342 ${cx + 22} 352Z`,
  );
  g.lineWidth = 2;
  g.strokeStyle = css(cream);
  for (const [x, y, s] of [
    [84, 122, 1],
    [118, 104, 0.8],
    [150, 126, 0.65],
    [438, 160, 0.8],
    [462, 146, 0.6],
  ]) {
    g.beginPath();
    g.moveTo(x - 12 * s, y - 5 * s);
    g.quadraticCurveTo(x - 4 * s, y - 7 * s, x, y);
    g.quadraticCurveTo(x + 4 * s, y - 7 * s, x + 12 * s, y - 5 * s);
    g.stroke();
  }
  g.strokeStyle = css(cream);
  mono(g, 'KESTREL', 508, 164, 70, { pen: 17, fit: 344 });
  mono(g, 'FERRY', 508, 264, 70, { pen: 17, fit: 344 });
  box(g, 503, 290, 354, 3, red);
  g.fillStyle = css(cream);
  type(g, 'Every roof, every hour.', 503, 326, 20, { w: 600, st: 100, fit: 354 });
  g.fillStyle = css(0xd8c496);
  type(g, 'SALTMARKET  GANTRIES  GLASSHOUSE  LANTERNWAY  CISTERNS', 503, 412, 8, { w: 700, st: 100, tr: 60, fit: 354 });
  drips(a, 30, 0.6, 0.14);
  const paste = sheets(a, 4, 2, 0.8);
  peel(a, 1, 1, 46);
  return { on: 'paper', sheets: paste };
};
PAINT.pluvia = (a) => {
  const { g, w, h } = a,
    ink = 0x16181a,
    paper = 0xeadfc6,
    red = 0xd2401f;
  box(g, 0, 0, w, h, paper);
  // one drop falling into the board: rings cut into arcs, each louder than the last
  const cx = 336,
    cy = 262,
    arcs = [
      [34, 12, 0, 360],
      [62, 16, -150, 60],
      [62, 16, 90, 170],
      [98, 24, -100, 30],
      [98, 24, 60, 200],
      [146, 36, -178, -40],
      [146, 36, 10, 120],
      [210, 52, -120, 12],
      [210, 52, 40, 150],
      [294, 72, -92, -6],
      [294, 72, 120, 212],
      [406, 98, -60, 30],
      [406, 98, 160, 236],
      [552, 130, -40, 20],
    ];
  g.lineCap = 'butt';
  arcs.forEach(([R, W, a0, a1], i) => {
    g.lineWidth = W;
    g.strokeStyle = css(i === 6 || i === 3 ? red : ink);
    g.beginPath();
    g.arc(cx, cy, R, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180);
    g.stroke();
  });
  disc(g, cx, cy, 15, red);
  box(g, 0, h - 92, w, 92, paper);
  g.fillStyle = css(ink);
  type(g, 'PLUVIA 88.1', 30, h - 26, 44, { w: 900, st: 112, tr: -10 });
  type(g, 'Weather and sad songs, all night.', w - 32, h - 46, 15.5, { w: 600, st: 100, al: 1 });
  g.fillStyle = css(red);
  type(g, 'It is still raining. We will let you know.', w - 32, h - 24, 11.5, { w: 600, st: 100, al: 1 });
  drips(a, 30, 0.5, 0.12);
  const paste = sheets(a, 4, 2, 0.9);
  peel(a, 0, 1, 44, 0x4a5a5c);
  return { on: 'paper', sheets: paste };
};
PAINT.swim = (a) => {
  const { g, w, h, r } = a;
  box(g, 0, 0, w, h, grad(g, 0, 0, w, h, [0, 0x5fb3b0], [0.5, 0x3f9a9e], [1, 0x277c88]));
  // light on the bottom of the pool, then lanes seen from above, slightly turned
  render(
    g,
    0,
    0,
    w,
    h,
    (x, y, o) => {
      const u = x * 0.13 + sample(CLOUD, x * 0.1, y * 0.12) * 26,
        v = y * 0.19 + sample(CLOUD, y * 0.1 + 90, x * 0.09) * 26,
        a1 = Math.abs(sample(CLOUD, u, v) - 0.5),
        a2 = Math.abs(sample(CLOUD, u * 1.3 + 50, v * 1.3 + 20) - 0.47);
      o[0] = 214;
      o[1] = 244;
      o[2] = 232;
      o[3] = Math.max(0, 1 - a1 * 17) ** 2 * 0.55 + Math.max(0, 1 - a2 * 15) ** 2 * 0.35;
    },
    0.4,
  );
  keep(g, () => {
    g.translate(w / 2, h / 2);
    g.rotate(-0.13);
    for (const y of [-190, 26, 262]) {
      soft(g, 7, 0x0c3e48, 0.5, (q) => box(q, -620, y + 14, 1240, 9));
      for (let x = -620, i = 0; x < 620; x += 15, i++) {
        g.fillStyle = css(Math.floor(i / 6) % 2 ? 0xd4452a : 0xf4ead2);
        g.beginPath();
        g.roundRect(x, y - 6, 13, 12, 5);
        g.fill();
        g.fillStyle = css(0xffffff, 0.35);
        g.fillRect(x + 2, y - 4, 9, 2);
      }
    }
    // front crawl, breathing out
    const skin = 0xb8764e,
      shade = 0x7c4a30;
    soft(g, 12, 0x0c3e48, 0.5, (q) => blob(q, 'M60 10C120 -14 230 -20 330 -4C340 6 330 22 310 26C220 40 120 40 60 10Z'));
    g.fillStyle = css(skin);
    blob(
      g,
      'M46 -84C54 -88 60 -82 64 -74C84 -72 106 -74 124 -78C150 -86 176 -84 190 -76C230 -80 268 -74 296 -64L380 -58C392 -56 392 -48 380 -47L300 -46C270 -34 226 -32 196 -36C184 -30 170 -24 160 -12C150 4 146 22 136 36C130 44 118 40 122 30C126 8 128 -12 140 -30C120 -38 96 -44 74 -52C62 -54 44 -60 40 -70C38 -78 40 -82 46 -84Z',
    );
    g.fillStyle = css(shade, 0.55);
    blob(g, 'M190 -58C230 -60 268 -56 296 -54L380 -52C390 -50 386 -47 380 -47L300 -46C270 -34 226 -32 196 -36Z');
    g.fillStyle = css(0x20303c);
    blob(g, 'M232 -78C258 -78 280 -72 298 -64L300 -46C276 -36 252 -33 234 -34Z');
    disc(g, 150, -57, 25, 0xd4452a, 21);
    disc(g, 143, -64, 9, css(0xffffff, 0.35), 6);
    g.lineWidth = 2.4;
    g.strokeStyle = css(0x8c2414);
    g.beginPath();
    g.moveTo(126, -50);
    g.quadraticCurveTo(150, -40, 174, -50);
    g.stroke();
    for (let i = 0; i < 90; i++) {
      const t = r(),
        x = t < 0.5 ? 34 + r.gauss() * 12 : 388 + r.gauss() * 26,
        y = t < 0.5 ? -70 + r.gauss() * 12 : -52 + r.gauss() * 13;
      disc(g, x, y, r.range(0.8, 4), css(0xffffff, r.range(0.4, 0.95)));
    }
    for (let i = 0; i < 5; i++) {
      g.lineWidth = 2.4 - i * 0.3;
      g.strokeStyle = css(0xe8fbf4, 0.7 - i * 0.1);
      g.beginPath();
      g.moveTo(410 + i * 24, -52 - 6 - i * 7);
      g.quadraticCurveTo(210, -118 - i * 9, 26 - i * 18, -76);
      g.quadraticCurveTo(210, 0 + i * 12, 410 + i * 24, -52 + 8 + i * 8);
      g.stroke();
    }
  });
  g.fillStyle = css(0xf8efd8);
  type(g, 'BETTER', 34, 330, 74, { w: 900, st: 125, tr: -20 });
  type(g, 'LATE.', 34, 420, 74, { w: 900, st: 125, tr: -20 });
  type(g, "MISS ODUYA'S SWIMMING SCHOOL", w - 34, 396, 13.5, { w: 800, st: 112, al: 1, tr: 30 });
  type(g, 'Grown-ups welcome. Mornings, in the old car park.', w - 34, 418, 12, { w: 500, st: 100, al: 1 });
  drips(a, 30, 0.6, 0.1);
  const paste = sheets(a, 4, 2, 0.6);
  return { on: 'paper', sheets: paste };
};
PAINT.dryseason = (a) => {
  const { g, w, h, r } = a,
    sx = 560,
    sy = 236;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, 300, [0, 0x8f2f12], [0.4, 0xcf5a1c], [1, 0xf2a43a]));
  soft(g, 60, 0xffd070, 0.6, (q) => disc(q, sx, sy, 230));
  disc(g, sx, sy, 158, 0xffe7a6);
  halftone(g, sx - 160, sy - 160, 320, 320, 5.2, 0.4, 0xf2a43a, (x, y) =>
    Math.hypot(x - sx, y - sy) < 158 ? smoothstep(0.35, 1.05, (y - sy + 158) / 316) * 0.62 : 0,
  );
  keep(g, () => {
    g.beginPath();
    g.arc(sx, sy, 158, 0, TAU);
    g.clip();
    for (let i = 0; i < 7; i++) box(g, sx - 170, sy + 20 + i * 15, 340, 1.5 + i * 1.3, 0xee9a34);
  });
  // dunes, near ones darker; one person, one umbrella, no use for it
  g.fillStyle = css(0xb8511c);
  blob(g, 'M0 322C120 280 220 300 330 316S560 296 680 310S840 280 896 296V448H0Z');
  g.fillStyle = css(0x7c2c10);
  blob(g, 'M0 356C160 320 300 372 440 342S720 320 896 352V448H0Z');
  g.fillStyle = css(0x3a120a);
  blob(g, 'M0 400C200 372 380 414 560 388S800 384 896 402V448H0Z');
  for (let i = 0; i < 16; i++) {
    g.lineWidth = 1;
    g.strokeStyle = css(0xe07a2c, 0.35 - i * 0.015);
    g.beginPath();
    g.moveTo(90 + i * 6, 352 + i * 3);
    g.quadraticCurveTo(330 + i * 8, 348 + i * 4.4, 470 + i * 9, 344 + i * 4);
    g.stroke();
  }
  keep(g, () => {
    g.fillStyle = css(0x3a120a, 0.75);
    g.beginPath();
    g.moveTo(566, 344);
    g.lineTo(572, 344);
    g.lineTo(476, 410);
    g.lineTo(450, 412);
    g.fill();
    g.fillStyle = css(0x1a0805);
    disc(g, 568, 283, 5.2, 0x1a0805);
    blob(g, 'M562 290H574L577 318L573 346H569L568 322L566 346H562L560 318Z');
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    g.strokeStyle = css(0x1a0805);
    g.beginPath();
    g.moveTo(574, 293);
    g.lineTo(583, 312);
    g.stroke();
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(583, 306);
    g.lineTo(588, 347);
    g.stroke();
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(584.4, 316);
    g.lineTo(586.6, 334);
    g.stroke();
  });
  g.fillStyle = css(0xfff0c8);
  type(g, 'THE', 38, 92, 28, { w: 800, st: 62, tr: 80 });
  type(g, 'DRY', 34, 196, 88, { w: 900, st: 62, tr: 10 });
  type(g, 'SEASON', 34, 298, 88, { w: 900, st: 62, tr: 10, max: 330 });
  type(g, 'A FILM ABOUT DUST', 40, 52, 10, { w: 700, st: 112, tr: 220 });
  g.fillStyle = css(0xe8a862);
  type(
    g,
    'AN IDA MARSH PICTURE   WITH TOM VELL   LENA OKORO   AND THE SUN AS ITSELF   MUSIC BY P. ARNAUD   FILMED ENTIRELY INDOORS',
    w / 2,
    432,
    10.5,
    { w: 500, st: 62, tr: 60, al: 0.5, fit: w - 90 },
  );
  g.fillStyle = css(0xfff0c8);
  type(g, 'IN CINEMAS ABOVE THE NINTH FLOOR', w - 38, 52, 10, { w: 700, st: 112, tr: 120, al: 1 });
  drips(a, 26, 0.6, 0.14);
  const paste = sheets(a, 4, 2, 0.8);
  return { on: 'paper', sheets: paste };
};

PAINT.tea = (a) => {
  const { g, w, h } = a,
    cx = 336,
    cy = 344,
    R = 128;
  box(g, 0, 0, w, h, radial(g, 200, 160, 40, 620, [0, 0xcf5a35], [0.6, 0xbd4727], [1, 0x8e2f18]));
  soft(g, 22, 0x2a0a04, 0.6, (q) => disc(q, cx + 34, cy + 42, 204));
  soft(g, 5, 0x2a0a04, 0.5, (q) => disc(q, cx + 8, cy + 10, 203));
  // seen from straight above: saucer, cup, tea. Porcelain is all about the slope of the surface, so shade it from its profile
  const Lx = -0.52,
    Ly = -0.6,
    Lz = 0.61;
  render(
    g,
    cx - 210,
    cy - 210,
    420,
    420,
    (u, v, o) => {
      const x = u - 210,
        y = v - 210,
        r = Math.sqrt(x * x + y * y),
        nx = x / (r + 1e-6),
        ny = y / (r + 1e-6);
      if (r > 206) {
        o[3] = 0;
        return;
      }
      let s = 0,
        t = 0,
        amb = 0.46;
      if (r > R + 5) {
        s = r > 192 ? -(r - 197) * 0.1 : r > 150 ? -0.2 : (150 - r) * 0.004 - 0.05;
        const q = Math.sqrt((x - 26) ** 2 + (y - 32) ** 2);
        t = 1 - smoothstep(R + 26, R - 12, q) * 0.62;
        amb *= 0.72 + 0.28 * smoothstep(R, R + 34, r);
      } else if (r > R - 9) {
        s = (r - (R - 2)) * 0.15;
        t = 1;
      } else if (r > R - 20) {
        s = -1.5;
        t = 0.75;
        amb = 0.34;
      }
      if (r > R - 20) {
        const n = 1 / Math.sqrt(1 + s * s),
          d = Math.max(0, (nx * s * Lx + ny * s * Ly + Lz) * n) * t,
          hz = (nx * s * -0.29 + ny * s * -0.33 + 0.9) * n,
          sp = Math.max(0, hz) ** 90 * t * 0.55,
          k = amb + d * 0.72;
        o[0] = 246 * k + 255 * sp;
        o[1] = 233 * (k * 0.985) + 255 * sp;
        o[2] = 208 * (k * 0.95) + 250 * sp;
        if (r > 176 && r < 181) {
          o[0] *= 0.8;
          o[1] *= 0.42;
          o[2] *= 0.3;
        }
        o[3] = clamp(205 - r + 0.5, 0, 1);
        return;
      }
      // tea: one raindrop has just landed in it
      const dx = x + 24,
        dy = y - 30,
        q = Math.sqrt(dx * dx + dy * dy) + 1e-3,
        wv = Math.cos(q * 0.42) * Math.exp(-q * 0.022) * 0.9,
        X = x + (dx / q) * wv * 13,
        Y = y + (dy / q) * wv * 13;
      const e = smoothstep(40, R - 20, r),
        win = 1 - smoothstep(17, 24, Math.sqrt((X + 34) ** 2 + ((Y + 46) * 1.2) ** 2)), // the lamp over the table
        k = 1 + wv * 0.35;
      o[0] = (118 + 78 * e) * k + 214 * win;
      o[1] = (40 + 46 * e) * k + 205 * win;
      o[2] = (10 + 8 * e) * k + 180 * win;
      const sh = smoothstep(R - 20, R - 52, Math.sqrt((x - 16) ** 2 + (y - 20) ** 2)) * 0.35 + 0.65;
      if (win < 0.5) {
        o[0] *= sh;
        o[1] *= sh;
        o[2] *= sh;
      }
    },
    0.8,
  );
  keep(g, () => {
    // handle, foreshortened to almost nothing, and a tag on a string
    g.lineCap = 'round';
    for (const [lw, c, d] of [
      [25, 0x8e6f52, 3],
      [22, 0xe9dcc2, 0],
      [8, 0xfffaf0, -4],
    ]) {
      g.lineWidth = lw;
      g.strokeStyle = css(c, d < 0 ? 0.8 : 1);
      g.beginPath();
      g.moveTo(cx + 92 + d * 0.7, cy + 92 + d);
      g.quadraticCurveTo(cx + 122 + d, cy + 122 + d, cx + 140 + d, cy + 140 + d);
      g.stroke();
    }
    g.lineWidth = 1.8;
    g.strokeStyle = css(0xfff6e4);
    g.beginPath();
    g.moveTo(cx - 64, cy - 88);
    g.bezierCurveTo(cx - 120, cy - 150, cx - 190, cy - 60, cx - 226, cy - 18);
    g.stroke();
    g.translate(cx - 240, cy + 14);
    g.rotate(-0.5);
    box(g, -28, -34, 60, 78, css(0x2a0a04, 0.35));
    g.fillStyle = css(0xf6ecd4);
    g.beginPath();
    g.moveTo(-30, -26);
    g.lineTo(-18, -40);
    g.lineTo(18, -40);
    g.lineTo(30, -26);
    g.lineTo(30, 40);
    g.lineTo(-30, 40);
    g.fill();
    disc(g, 0, -31, 3, 0x9a3a20);
    g.fillStyle = css(0xb8421f);
    type(g, 'LOW', 0, 0, 12, { w: 900, st: 100, al: 0.5 });
    type(g, 'CLOUD', 0, 18, 12, { w: 900, st: 75, al: 0.5 });
  });
  g.fillStyle = css(0xfdf0d6);
  type(g, 'Water,', 34, 86, 52, { w: 700, st: 100, tr: -20 });
  type(g, 'improved.', 34, 152, 52, { w: 700, st: 100, tr: -20 });
  type(g, 'LOW CLOUD TEA', 36, h - 32, 12, { w: 800, st: 125, tr: 120 });
  drips(a, 18, 0.5, 0.1);
  return { on: 'vinyl' };
};
PAINT.cracker = (a) => {
  const { g, w, h } = a,
    cx = 300,
    cy = 306,
    H = 150,
    an = -0.14,
    co = Math.cos(an),
    si = Math.sin(an);
  box(g, 0, 0, w, h, radial(g, 230, 200, 40, 620, [0, 0x4f7c8c], [0.55, 0x3a6474], [1, 0x23434f]));
  for (const [r, d] of [
    [14, 25],
    [3, 6],
  ])
    soft(g, r, 0x04141a, 0.6, (q) => {
      q.translate(cx + d * 0.9, cy + d * 1.1);
      q.rotate(an);
      box(q, -H, -H, H * 2, H * 2);
    });
  // flour, water, a grid of holes and slightly too long in the oven
  // bump: a cheap cosine for |t| < 0.5
  const pit = 44,
    hole = (v) => v - (Math.floor(v / pit) + 0.5) * pit,
    bump = (t) => 1 - 16 * t * t * (1 - Math.abs(t));
  const edge = (x, y) => {
    // distance from the middle, rounded at the corners, crimped along the sides
    const ax = Math.abs(x),
      ay = Math.abs(y),
      X = ax - H + 20,
      Y = ay - H + 20,
      e = X > 0 && Y > 0 ? H - 20 + Math.sqrt(X * X + Y * Y) : Math.max(ax, ay);
    return e < H - 8 ? e : e + 1.6 * Math.cos((x + y) * 0.42) * Math.cos((x - y) * 0.42);
  };
  const height = (x, y, e) => {
    const hx = hole(x),
      hy = hole(y),
      q = (hx * hx + hy * hy) / 49;
    return (
      sample(CLOUD, x * 0.42 + 300, y * 0.42 + 300) * 9 +
      CRUST[(((y * 0.5) & 255) << 8) | ((x * 0.5) & 255)] / 85 -
      (q < 1 ? (1 - q) * 7 : 0) -
      (e > H - 13 ? smoothstep(H - 13, H, e) * 12 : 0) -
      bump(hx / pit) * bump(hy / pit) * 1.5
    );
  };
  // relief and distance to the edge, once per texel
  const res = 0.75,
    q = 1 / (S * res),
    n = Math.ceil(362 / q),
    z = new Float32Array(n * n),
    d = new Float32Array(n * n);
  for (let j = 0, m = 0; j < n; j++)
    for (let i = 0; i < n; i++, m++) {
      const X = (i + 0.5) * q - 180,
        Y = (j + 0.5) * q - 180,
        x = X * co + Y * si,
        y = Y * co - X * si,
        e = (d[m] = edge(x, y));
      if (e < H + 4) z[m] = height(x, y, e);
    }
  render(
    g,
    cx - 180,
    cy - 180,
    360,
    360,
    (u, v, o) => {
      const m = Math.floor(v / q) * n + Math.floor(u / q),
        e = d[m];
      if (e > H + 1) {
        o[3] = 0;
        return;
      }
      const X = u - 180,
        Y = v - 180,
        x = X * co + Y * si,
        y = Y * co - X * si,
        k = clamp(0.8 + (((z[m + 1] - z[m]) * 0.32 + (z[m + n] - z[m]) * 0.36) * 0.77) / q, 0.25, 1.3),
        hx = hole(x),
        hy = hole(y),
        r = Math.sqrt(hx * hx + hy * hy);
      const b = clamp(
          sample(CLOUD, x * 0.42 + 300, y * 0.42 + 300) * 1.5 -
            0.7 +
            smoothstep(H - 30, H, e) * 0.6 +
            smoothstep(13, 6, r) * 0.22 +
            CRUST[(((y * 0.8) & 255) << 8) | ((x * 0.8) & 255)] / 1275,
          0,
          1,
        ),
        dk = 0.4 + 0.6 * smoothstep(2.2, 4.4, r);
      o[0] = lerp(244, 176, b) * k * dk * 1.08;
      o[1] = lerp(206, 102, b) * k * dk * 1.06;
      o[2] = lerp(138, 42, b) * k * dk;
      o[3] = clamp(H + 1 - e, 0, 1);
    },
    res,
  );
  for (let i = 0; i < 46; i++) {
    const t = a.r() * TAU,
      R = 170 + a.r() ** 2 * 130,
      x = cx + Math.cos(t) * R + 10,
      y = cy + Math.sin(t) * R + 14,
      q = a.r.range(0.8, 4);
    disc(g, x + 1.4, y + 1.8, q, css(0x04141a, 0.5));
    disc(g, x, y, q, mix(0xe8be78, 0xa8642a, a.r()), q * 0.8);
  }
  g.fillStyle = css(0xf6ecd4);
  type(g, 'The last dry thing.', 32, 74, 42, { w: 800, st: 88, tr: -10, fit: w - 66 });
  type(g, "PELL'S WATER BISCUITS", 34, h - 50, 15, { w: 800, st: 112, tr: 60 });
  type(g, 'Keep the lid on.', 34, h - 28, 12, { w: 500, st: 100 });
  drips(a, 18, 0.5, 0.12, 0x0a1418);
  return { on: 'vinyl' };
};
PAINT.watch = (a) => {
  const { g, w, h } = a,
    cx = 364,
    cy = 344,
    ring = (R, c) => disc(g, cx, cy, R, c),
    steel = (g2, turn, lo, hi) => {
      const q = g2.createConicGradient(turn, cx, cy);
      [0.32, 0.95, 0.42, 0.2, 0.7, 0.3, 1, 0.45, 0.22, 0.78, 0.25, 0.6, 0.32].forEach((v, i) => q.addColorStop(i / 12, css(mix(lo, hi, v))));
      return q;
    };
  box(g, 0, 0, w, h, radial(g, 420, 120, 60, 640, [0, 0x3a4144], [0.5, 0x1e2325], [1, 0x0c0e0f]));
  soft(g, 26, 0, 0.8, (q) => disc(q, cx + 16, cy + 34, 262));
  for (const s of [-1, 1]) {
    box(
      g,
      cx - 118,
      cy + s * 300 - 90,
      236,
      180,
      grad(g, cx - 118, 0, cx + 118, 0, [0, 0x0a0b0b], [0.12, 0x2a2d2e], [0.5, 0x1c1f20], [0.88, 0x262a2b], [1, 0x070808]),
    );
    for (let i = 0; i < 8; i++) box(g, cx - 118, cy + s * (222 + i * 14), 236, 4, css(0, 0.35));
  }
  g.fillStyle = steel(g, 0.3, 0x15181a, 0xc9d1d4);
  g.beginPath();
  for (let i = 0; i < 240; i++) {
    const t = (i / 240) * TAU,
      R = 253 + (Math.floor(i / 2) % 2 ? -4 : 2);
    g.lineTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R);
  }
  g.fill();
  ring(240, 0x050606);
  ring(238, radial(g, cx - 90, cy - 110, 10, 330, [0, 0x3a4347], [0.4, 0x15191b], [1, 0x090b0c]));
  g.fillStyle = steel(g, 1.1, 0x2a3032, 0xf4f8f8);
  ring(190, g.fillStyle);
  ring(183, 0x050606);
  ring(181, radial(g, cx - 40, cy - 60, 10, 240, [0, 0x1d2c34], [0.6, 0x0d1519], [1, 0x060a0c]));
  keep(g, () => {
    g.globalAlpha = 0.5;
    g.globalCompositeOperation = 'lighter';
    const q = g.createConicGradient(0.9, cx, cy);
    for (let i = 0; i <= 12; i++) q.addColorStop(i / 12, css(0x3a5562, i % 3 === 0 ? 0.55 : i % 3 === 1 ? 0.05 : 0.12));
    disc(g, cx, cy, 180, q);
  });
  const lume = 0xcfe6b4,
    at = (t, R) => [cx + Math.sin(t) * R, cy - Math.cos(t) * R],
    bar = (t, r0, r1, W, c) => {
      g.lineCap = 'butt';
      g.lineWidth = W;
      g.strokeStyle = css(c);
      g.beginPath();
      g.moveTo(...at(t, r0));
      g.lineTo(...at(t, r1));
      g.stroke();
    };
  for (let i = 0; i < 60; i++) {
    const t = (i / 60) * TAU;
    bar(t, 164, i % 5 ? 172 : 175, i % 5 ? 1.6 : 3, 0xe8ece6);
    if (i % 10) bar(t, i % 5 ? 226 : 214, 234, i % 5 ? 1.4 : 3.4, 0xc8ccc6);
  }
  for (let i = 1; i < 6; i++)
    keep(g, () => {
      const t = (i / 6) * TAU;
      g.translate(...at(t, 208));
      g.rotate(t);
      g.fillStyle = css(0xd8dcd6);
      type(g, String(i * 10), 0, 10, 20, { w: 700, st: 100, al: 0.5 });
    });
  {
    const [x, y] = at(0, 214);
    g.fillStyle = css(lume);
    blob(g, `M${x} ${y + 14}L${x - 12} ${y - 8}H${x + 12}Z`);
  }
  const wedge = (c, W, top, tip) => {
    g.fillStyle = css(c);
    blob(g, `M${cx} ${cy - tip}L${cx - W} ${cy - top}H${cx + W}Z`);
  };
  for (let i = 1; i < 12; i++) {
    // luminous markers in steel cups: bars at 3, 6 and 9, dots between, a triangle at 12
    const t = (i / 12) * TAU,
      [x, y] = at(t, 140);
    if (i % 3) {
      disc(g, x, y, 14, 0xaeb8b8);
      disc(g, x, y, 12, lume);
    } else {
      bar(t, 118, 156, 19, 0xaeb8b8);
      bar(t, 120, 154, 15, lume);
    }
  }
  wedge(0xaeb8b8, 19, 154, 106);
  wedge(lume, 14.5, 151, 111);
  g.fillStyle = css(0xe4e8e2);
  type(g, 'HALLOWAY', cx, cy - 62, 11, { w: 700, st: 112, tr: 120, al: 0.5 });
  type(g, 'SUBMERSIBLE', cx, cy - 46, 6.5, { w: 500, st: 112, tr: 160, al: 0.5 });
  g.fillStyle = css(0xd8452a);
  type(g, '200 m', cx, cy + 74, 8.5, { w: 700, st: 100, al: 0.5 });
  const hand = (t, L, W, tip) => {
    soft(g, 4, 0, 0.55, (q) => {
      q.lineCap = 'round';
      q.lineWidth = W;
      q.beginPath();
      q.moveTo(cx + 5, cy + 8);
      q.lineTo(at(t, L)[0] + 5, at(t, L)[1] + 8);
      q.stroke();
    });
    bar(t, -26, L, W, 0x8d9798);
    bar(t, -26, L, W * 0.72, 0xe6ecec);
    bar(t, 34, L - 8, W * 0.52, lume);
    if (tip) {
      const [x, y] = at(t, L);
      g.fillStyle = css(0xe6ecec);
      disc(g, x, y, W * 0.5);
    }
  };
  hand(-0.98, 92, 19, 1);
  hand(0.86, 150, 14, 1);
  bar(2.75, -40, 158, 3, 0xd8452a);
  {
    const [x, y] = at(2.75, 112);
    disc(g, x, y, 8, 0xd8452a);
    disc(g, x, y, 5, lume);
  }
  disc(g, cx, cy, 11, 0xb8c2c2);
  disc(g, cx, cy, 6, 0x5a6466);
  // the crystal: one big soft window
  keep(g, () => {
    g.beginPath();
    g.arc(cx, cy, 182, 0, TAU);
    g.clip();
    soft(g, 10, 0x9ab4c0, 0.22, (q) => blob(q, `M${cx - 200} ${cy - 30}L${cx - 30} ${cy - 200}H${cx + 60}L${cx - 200} ${cy + 66}Z`), 'lighter');
  });
  g.fillStyle = css(0xf2efe6);
  block(g, ['It was always', 'going to be', 'useful.'], 30, 66, 30, 46, { w: 600, st: 100, tr: -10 });
  g.fillStyle = css(0xb8beb8);
  block(g, ['Waterproof to', 'two hundred', 'metres. You are', 'at forty-six.'], 31, 204, 9.5, 18, { w: 500, st: 100 });
  drips(a, 14, 0.4, 0.12, 0x000000);
  return { on: 'vinyl' };
};

PAINT.halcyon = (a) => {
  const { g, w, h } = a,
    gold = 0xd9ae5c,
    cream = 0xf3e6c8,
    X = w / 2;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0x0c2a33], [0.5, 0x14424a], [1, 0x081c23]));
  // a kingfisher asleep on the room key. The bird is what the hotel is named after; it was supposed to calm the sea
  soft(g, 36, 0x4d9a98, 0.5, (q) => disc(q, X, 420, 150));
  disc(g, X, 420, 148, 0xf0dcae);
  halftone(g, X - 150, 270, 300, 300, 5, 0.6, 0xd9a860, (x, y) =>
    Math.hypot(x - X, y - 420) < 147 ? smoothstep(0.3, 1.1, (y - 272) / 296) * 0.6 : 0,
  );
  const key = (c, dx) => {
    g.strokeStyle = g.fillStyle = css(c);
    g.lineWidth = 17;
    g.beginPath();
    g.ellipse(X + dx, 600, 50, 42, 0, 0, TAU);
    g.stroke();
    box(g, X - 8 + dx, 640, 16, 158, c);
    box(g, X - 15 + dx, 646, 30, 8, c);
    box(g, X - 13 + dx, 662, 26, 5, c);
    box(g, X + 8 + dx, 742, 32, 13, c);
    box(g, X + 8 + dx, 768, 42, 13, c);
    box(g, X + 28 + dx, 742, 12, 22, c);
    box(g, X + 38 + dx, 768, 12, 24, c);
  };
  soft(g, 8, 0, 0.5, (q) => {
    q.lineWidth = 17;
    q.beginPath();
    q.ellipse(X + 6, 610, 50, 42, 0, 0, TAU);
    q.stroke();
    q.fillRect(X, 660, 16, 148);
  });
  key(0x8a6428, 3);
  key(gold, 0);
  g.lineWidth = 3;
  g.strokeStyle = css(0xffe9b4, 0.8);
  g.beginPath();
  g.ellipse(X - 2, 598, 54, 46, 0, 2.6, 4.9);
  g.stroke();
  box(g, X - 6, 640, 3, 156, css(0xffe9b4, 0.7));
  keep(g, () => {
    // the tag
    g.lineWidth = 1.6;
    g.strokeStyle = css(cream);
    g.beginPath();
    g.moveTo(X + 50, 626);
    g.quadraticCurveTo(X + 84, 650, X + 98, 668);
    g.stroke();
    g.translate(X + 104, 706);
    g.rotate(-0.16);
    g.fillStyle = css(0xb8391f);
    g.beginPath();
    g.roundRect(-30, -40, 60, 84, 9);
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = css(cream, 0.8);
    g.beginPath();
    g.roundRect(-25, -35, 50, 74, 6);
    g.stroke();
    disc(g, 0, -28, 4, 0x0d2a30);
    g.fillStyle = css(cream);
    type(g, '31', 0, 18, 27, { w: 800, st: 75, al: 0.5 });
  });
  keep(g, () => {
    g.translate(X - 122, 322);
    g.scale(0.96, 0.96);
    const f = (c, p) => {
        g.fillStyle = css(c);
        blob(g, p);
      },
      body =
        'M100 84C102 56 126 42 154 44C182 46 198 66 200 92C218 112 230 140 230 168C230 196 218 216 204 230L212 296L190 298L180 246C158 254 134 246 122 226C106 200 104 164 114 138C108 132 102 126 98 118Z';
    f(0x14303a, 'M-14 112L102 80L104 100L-14 114Z');
    f(0x7c3418, 'M-14 114L104 98L102 112Z');
    f(0x1a6f7c, body);
    keep(g, () => {
      g.clip(path(lines(body)));
      f(0xd9682a, 'M90 128C110 150 128 150 150 142C166 170 178 210 184 252L140 262L90 230Z');
      f(0xf2a04a, 'M96 150C112 158 120 156 132 152C126 186 132 220 146 246L110 236Z');
      f(0xf4ead2, 'M96 112C120 124 140 126 158 116C160 132 146 146 126 146C110 144 100 132 94 122Z');
      f(0xf4ead2, 'M172 92C186 92 200 100 208 114C196 120 180 116 170 106Z');
      f(0xd9682a, 'M122 96C140 88 160 88 176 96C172 110 150 114 126 108Z');
      f(0x123f4c, 'M166 124C196 130 220 150 226 180C226 206 214 226 200 238C190 214 176 170 150 142Z');
      f(0x49b6bc, 'M200 100C218 120 228 146 226 172C216 146 200 124 184 112Z');
      g.fillStyle = css(0x7fd4d2);
      for (let i = 0; i < 13; i++) disc(g, 174 + (i % 5) * 9 + ((i / 5) | 0) * 6, 146 + ((i / 5) | 0) * 20 + (i % 5) * 8, 2.1);
      for (let i = 0; i < 9; i++) disc(g, 122 + (i % 5) * 13, 58 + ((i / 5) | 0) * 10 + Math.abs(2 - (i % 5)) * 3, 1.8, 0x7fd4d2);
    });
    g.lineWidth = 3.4;
    g.lineCap = 'round';
    g.strokeStyle = css(0x0a2027);
    g.beginPath();
    g.moveTo(124, 86);
    g.quadraticCurveTo(133, 93, 143, 86);
    g.stroke();
    g.lineWidth = 4;
    g.strokeStyle = css(0xc2461e);
    for (const x of [146, 164]) {
      g.beginPath();
      g.moveTo(x, 246);
      g.lineTo(x - 4, 256);
      g.lineTo(x - 13, 257);
      g.stroke();
    }
  });
  g.strokeStyle = css(gold);
  g.lineWidth = 3;
  g.strokeRect(17, 17, w - 34, h - 34);
  g.lineWidth = 1.2;
  g.strokeRect(25, 25, w - 50, h - 50);
  for (const [sx, sy] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ])
    keep(g, () => {
      g.translate(sx * w, sy * h);
      g.scale(sx ? -1 : 1, sy ? -1 : 1);
      box(g, 0, 0, 40, 40, sy ? 0x081c23 : 0x0c2a33);
      g.lineWidth = 3;
      g.strokeStyle = css(gold);
      g.beginPath();
      g.moveTo(17, 42);
      g.lineTo(42, 42);
      g.lineTo(42, 17);
      g.stroke();
      disc(g, 27, 27, 4, gold);
    });
  g.fillStyle = css(gold);
  type(g, 'THE', X, 84, 13, { w: 600, st: 125, tr: 420, al: 0.5 });
  g.fillStyle = css(cream);
  roman(g, 'HALCYON', X, 172, 64, { nib: 15, hair: 2.8, al: 0.5, fit: w - 82 });
  type(g, 'Sleep above it.', X, 846, 26, { w: 400, st: 100, al: 0.5 });
  g.fillStyle = css(gold);
  type(g, 'ROOMS FROM THE THIRTY-FIRST FLOOR', X, 874, 8, { w: 600, st: 112, tr: 130, al: 0.5, max: w - 80 });
  drips(a, 20, 0.35, 0.16, 0x02080a);
  const paste = sheets(a, 2, 4, 0.7);
  peel(a, 1, 1, 40, 0x7a6a50);
  return { on: 'paper', sheets: paste };
};
PAINT.petrichor = (a) => {
  const { g, w, h, r } = a,
    sky = 0x120d0a,
    hz = 628;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, hz, [0, sky], [0.6, 0x2a1a11], [1, 0x5a3820]));
  soft(g, 60, 0xd08a4a, 0.26, (q) => blob(q, 'M60 60L250 40L330 640H60Z'));
  // the ground has not looked like this for eleven years: dry clay, with the first drops on it
  render(
    g,
    0,
    hz,
    w,
    h - hz,
    (u, v, o) => {
      const z = 1 / (0.1 + v / 300),
        x = (u - w / 2) * z * 0.018,
        y = z * 4.3,
        xi = Math.floor(x),
        yi = Math.floor(y);
      let d1 = 9,
        d2 = 9,
        id = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          let q = Math.imul(((xi + i) * 73856093) ^ ((yi + j) * 19349663), 1274126177);
          q ^= q >>> 15;
          const f = (q & 1023) / 1023,
            X = xi + i + 0.15 + f * 0.7 - x,
            Y = yi + j + 0.15 + (((q >>> 10) & 1023) / 1023) * 0.7 - y,
            d = X * X + Y * Y;
          if (d < d1) {
            d2 = d1;
            d1 = d;
            id = f;
          } else if (d < d2) d2 = d;
        }
      d1 = Math.sqrt(d1);
      d2 = Math.sqrt(d2);
      const e = d2 - d1,
        far = smoothstep(3.5, 8, z),
        cr = lerp(smoothstep(0.03, 0.09 + z * 0.006, e), 0.8, far),
        curl = smoothstep(0.3, 0.08, e) * 0.35 * (1 - far),
        lit = Math.exp(-(((u - 190) / 210) ** 2) - ((v - 60) / 170) ** 2),
        k = (0.1 + lit * 0.95) * (0.72 + id * 0.3 + curl) * (0.15 + 0.85 * cr) * (0.85 + 0.3 * sample(CRUST, x * 22, y * 22));
      o[0] = 226 * k;
      o[1] = 160 * k;
      o[2] = 104 * k;
    },
    0.55,
  );
  const bx = 122,
    by = 330,
    bw = 172,
    bh = 350,
    base = by + bh; // bottle
  soft(g, 11, 0, 0.75, (q) => blob(q, `M${bx} ${base - 8}H${bx + bw}L${bx + bw + 100} ${base + 40}L${bx + 60} ${base + 34}Z`));
  soft(
    g,
    13,
    0xff9a30,
    0.85,
    (q) => blob(q, `M${bx + 60} ${base + 2}H${bx + bw - 6}L${bx + bw + 62} ${base + 34}L${bx + 116} ${base + 38}Z`),
    'lighter',
  );
  const glass = new Path2D();
  glass.roundRect(bx, by, bw, bh, 15);
  keep(g, () => {
    g.clip(glass);
    box(
      g,
      bx,
      by,
      bw,
      bh,
      grad(
        g,
        bx,
        0,
        bx + bw,
        0,
        [0, 0xe8c8a0, 0.85],
        [0.035, 0x6a4a34, 0.8],
        [0.1, 0x1a100a, 0.92],
        [0.5, 0x3a2418, 0.7],
        [0.9, 0x160d08, 0.92],
        [0.965, 0x8a6446, 0.8],
        [1, 0xf0d8b4, 0.8],
      ),
    );
    const lx = bx + 20,
      ly = by + 62,
      lw = bw - 40,
      lh = bh - 100;
    box(g, lx, ly, lw, lh, grad(g, lx, 0, lx + lw, 0, [0, 0x5a2206], [0.18, 0xb85410], [0.5, 0xe8861e], [0.82, 0xc05a10], [1, 0x4a1a04]));
    keep(g, () => {
      g.beginPath();
      g.rect(lx, ly, lw, lh);
      g.clip();
      soft(g, 22, 0xffb850, 0.62, (q) => disc(q, lx + lw * 0.56, ly + lh * 0.74, 42, null, 72), 'lighter');
    });
    box(g, lx, ly - 1, lw, 5, css(0xffd89a, 0.8));
    box(g, lx, ly + 4, lw, 12, grad(g, 0, ly + 4, 0, ly + 16, [0, 0x3a1604, 0.7], [1, 0x3a1604, 0]));
    box(
      g,
      bx,
      base - 38,
      bw,
      38,
      grad(g, 0, base - 38, 0, base, [0, 0xffc070, 0.75], [0.2, 0x7a3c10, 0.8], [0.7, 0xd88030, 0.75], [1, 0xffe0a8, 0.8]),
    );
    box(g, bx, by, bw, 16, grad(g, 0, by, 0, by + 16, [0, 0xfff0d8, 0.75], [1, 0xfff0d8, 0]));
    soft(g, 2, 0xffffff, 0.85, (q) => {
      q.fillRect(bx + 11, by + 22, 10, bh - 84);
      q.fillRect(bx + 25, by + 22, 2.6, bh - 90);
    });
    soft(g, 3, 0xffd8a0, 0.8, (q) => q.fillRect(bx + bw - 13, by + 60, 5, bh - 130));
  });
  box(
    g,
    bx + bw / 2 - 25,
    by - 27,
    50,
    29,
    grad(g, bx + bw / 2 - 25, 0, bx + bw / 2 + 25, 0, [0, 0x5a4020], [0.2, 0xf2dca0], [0.45, 0xb48c48], [0.8, 0x6a4a22], [1, 0xc8a460]),
  );
  // stopper: a drop of solid glass
  {
    const x = bx + bw / 2,
      D = path(
        lines(
          `M${x} ${by - 160}C${x + 20} ${by - 118} ${x + 42} ${by - 96} ${x + 42} ${by - 68}C${x + 42} ${by - 42} ${x + 24} ${by - 26} ${x} ${by - 26}C${x - 24} ${by - 26} ${x - 42} ${by - 42} ${x - 42} ${by - 68}C${x - 42} ${by - 96} ${x - 20} ${by - 118} ${x} ${by - 160}Z`,
        ),
      );
    keep(g, () => {
      g.fillStyle = grad(g, x - 42, 0, x + 42, 0, [0, 0xd8b890], [0.08, 0x4a3424], [0.5, 0x1c120c], [0.86, 0x5a4430], [1, 0xf4e2c4]);
      g.fill(D);
      g.clip(D);
      soft(g, 9, 0xffc27a, 0.8, (q) => disc(q, x + 13, by - 54, 21, null, 17), 'lighter');
      soft(g, 2.2, 0xffffff, 0.9, (q) =>
        blob(
          q,
          `M${x - 8} ${by - 128}C${x - 22} ${by - 104} ${x - 31} ${by - 90} ${x - 30} ${by - 66}C${x - 24} ${by - 84} ${x - 16} ${by - 98} ${x - 8} ${by - 128}Z`,
        ),
      );
    });
  }
  g.fillStyle = css(0x2a1206);
  roman(g, 'PETRICHOR', bx + bw / 2, by + 178, 17, { nib: 11, hair: 3, serif: 7, al: 0.5, fit: 108 });
  type(g, 'EAU DE PARFUM', bx + bw / 2, by + 196, 4.6, { w: 600, st: 112, tr: 180, al: 0.5 });
  // drops on the glass and on the clay
  for (let i = 0; i < 70; i++) {
    const x = bx + 6 + r() * (bw - 12),
      y = by + 10 + r() * (bh - 20),
      R = r.range(1, 3.6);
    disc(g, x, y + R * 0.5, R, css(0x1a0a04, 0.5));
    disc(g, x, y, R * 0.92, css(0xffd8a0, 0.35));
    disc(g, x - R * 0.3, y - R * 0.35, R * 0.32, css(0xffffff, 0.9));
  }
  for (let i = 0; i < 26; i++) {
    const t = r(),
      y = hz + 14 + t * (h - hz - 60),
      x = r() * w,
      R = 3 + t * 13;
    disc(g, x, y, R, css(0x140a06, 0.6), R * 0.34);
  }
  g.fillStyle = css(0xf4e4c8);
  roman(g, 'PETRICHOR', w / 2, 112, 44, { nib: 8, hair: 2.2, serif: 9, al: 0.5, fit: w - 78 });
  type(g, 'Remember dry.', w / 2, 154, 16.5, { w: 400, st: 100, al: 0.5, tr: 20 });
  drips(a, 14, 0.3, 0.16, 0x000000);
  return { on: 'vinyl' };
};
PAINT.eel = (a) => {
  const { g, w, h, r } = a,
    paper = 0xefdfb8,
    red = 0xc2301a,
    ink = 0x1b1512;
  box(g, 0, 0, w, h, paper);
  // the water, one floor below the restaurant, as always
  const sea = 372;
  g.fillStyle = css(0x8fb7b2);
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(0, sea);
  for (let x = 0; x <= w; x += 8) g.lineTo(x, sea + Math.sin(x * 0.045) * 5);
  g.lineTo(w, h);
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = css(0x4d817f);
  g.beginPath();
  for (let k = 0; k < 9; k++)
    for (let x = 0; x <= w; x += 8) {
      const y = sea + k * 58 + Math.sin(x * 0.045 + k * 1.9) * 5;
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
  g.globalAlpha = 0.35;
  g.stroke();
  g.globalAlpha = 1;
  // eleven floors of noodles
  const N = 9;
  g.lineCap = 'butt';
  for (const [lw, c] of [
    [13, 0x8a5a1c],
    [10, 0xf4cf74],
    [3.6, 0xffeeb6],
  ]) {
    g.lineWidth = lw;
    g.strokeStyle = css(c);
    for (let i = 0; i < N; i++) {
      g.beginPath();
      for (let y = 262; y <= 800; y += 10) {
        const t = (y - 262) / 538,
          sp = lerp(15.4, 13.6, Math.sin(t * Math.PI)),
          x = 282 + (i - (N - 1) / 2) * sp + Math.sin(y * 0.021 + i * 0.16) * 13 * Math.min(1, t * 5) + (lw < 5 ? -1.4 : 0);
        if (y === 262) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  keep(g, () => {
    for (const [y, t] of [
      [246, -0.1],
      [270, -0.055],
    ])
      keep(g, () => {
        g.translate(300, y);
        g.rotate(t);
        box(g, -112, 4, 250, 7, css(0x3a1408, 0.4));
        box(g, -118, -6, 256, 12, grad(g, 0, -6, 0, 6, [0, 0xd8442a], [0.4, 0xb02a14], [1, 0x6a140a]));
        box(g, -118, -4, 256, 2, css(0xffc0a0, 0.5));
      });
  });
  // bowl
  g.fillStyle = css(0x7c1a0c);
  g.beginPath();
  g.ellipse(284, 798, 128, 22, 0, 0, TAU);
  g.fill();
  g.fillStyle = css(0xe8a93c);
  g.beginPath();
  g.ellipse(284, 800, 114, 16, 0, 0, TAU);
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = css(0xfff0c8, 0.9);
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.ellipse(230 + i * 21, 800, 24, 8, 0, 0, Math.PI);
    g.strokeStyle = css(i % 2 ? 0xf4cf74 : 0xffe49a);
    g.stroke();
  }
  g.fillStyle = grad(g, 156, 0, 412, 0, [0, 0xd8432a], [0.35, red], [1, 0x7c1a0c]);
  blob(g, 'M156 798C158 812 220 820 284 820S410 812 412 798C410 862 372 902 330 912H238C196 902 158 862 156 798Z');
  g.lineWidth = 4;
  g.strokeStyle = css(0xf6e2b4);
  g.beginPath();
  for (let i = 0; i < 7; i++) {
    const x = 190 + i * 32;
    g.moveTo(x - 11, 850);
    g.arc(x, 850, 11, Math.PI, 0);
    g.moveTo(x - 5, 850);
    g.arc(x, 850, 5, Math.PI, 0);
  }
  g.stroke();
  // the lift indicator
  for (let i = 0; i < 11; i++) {
    const n = 11 - i,
      y = 334 + i * 46,
      top = !i;
    g.fillStyle = css(top ? red : ink, top ? 1 : 0.8);
    type(g, String(n), 84, y + 14, top ? 38 : 29, { w: 900, st: 62, al: 0.5 });
  }
  g.lineCap = 'round';
  for (let i = 1; i < 11; i++) {
    const y = 333 + i * 46 + r.range(-3, 3);
    g.strokeStyle = css(red, 0.92);
    for (const d of [0, 2, -2]) {
      g.lineWidth = r.range(3, 6);
      g.beginPath();
      g.moveTo(48 + r.range(-4, 4), y + 6 + d);
      g.quadraticCurveTo(84, y - 6 + d + r.range(-3, 3), 122 + r.range(-5, 8), y - 4 + d);
      g.stroke();
    }
  }
  for (const [d, W] of [
    [0, 6],
    [3, 3.5],
  ]) {
    g.lineWidth = W;
    g.strokeStyle = css(red);
    g.beginPath();
    g.ellipse(84, 334, 47 + d, 34 + d * 0.7, -0.12, -0.4 + d * 0.1, TAU - 0.7 + d * 0.06);
    g.stroke();
  }
  g.fillStyle = css(ink);
  type(g, 'SAME', 30, 112, 74, { w: 900, st: 62, fit: 180 });
  type(g, 'NOODLES.', 30, 200, 74, { w: 900, st: 62, fit: w - 60 });
  g.fillStyle = css(red);
  block(g, ['ELEVENTH', 'FLOOR NOW'], 228, 66, 28, 46, { w: 900, st: 62, fit: 158 });
  g.fillStyle = css(ink);
  type(g, 'LUCKY EEL', 24, 870, 18, { w: 900, st: 75 });
  type(g, 'NOODLE HOUSE', 24, 889, 9, { w: 700, st: 88, tr: 40 });
  drips(a, 26, 0.5, 0.13);
  const paste = sheets(a, 2, 4, 0.9);
  peel(a, 0, 0, 34);
  return { on: 'paper', sheets: paste };
};

// ---- screens (the shader adds the grid of diodes) --------------------------------------------------------------------------

PAINT.forecast = (a, k) => {
  const { g, e, w, h } = a,
    last = k === 3,
    ink = last ? 0x2a1604 : 0xf4f8fc;
  box(e, 0, 0, w, h, 0xffffff);
  box(g, 0, 0, w, h, last ? grad(g, 0, 0, 0, h, [0, 0xe89a2c], [1, 0xc8661a]) : grad(g, 0, 0, w, h, [0, 0x1d4c7c], [0.6, 0x12335a], [1, 0x0c2240]));
  box(g, 0, h - 38, w, 38, last ? 0x4a2206 : 0x07162a);
  g.fillStyle = css(last ? 0xffd890 : 0xffc24a);
  type(g, ['WATER LEVEL  STEADY', 'WIND  SOUTH-WEST, MOIST', 'UMBRELLAS  YES', 'PLUVIA 88.1'][k], 20, h - 13, 13, { w: 700, st: 100, tr: 60 });
  g.fillStyle = css(last ? 0x5a2c08 : 0x9cc4ea);
  type(g, ['TODAY', 'TOMORROW', 'THURSDAY', 'NEXT DRY DAY'][k], last ? 24 : 206, 50, 18, { w: 700, st: 100, tr: 60 });
  g.fillStyle = css(ink);
  if (last) block(g, ['We will', 'call you.'], 22, 112, 44, 62, { w: 800, st: 88 });
  else type(g, ['Rain', 'Rain', 'Rain,'][k], 204, k === 2 ? 108 : 124, k === 2 ? 40 : 56, { w: 800, st: 100 });
  if (k === 2) type(g, 'but softer', 204, 160, 34, { w: 500, st: 88 });
  if (k < 2) {
    g.fillStyle = css(0xffc24a);
    type(g, ['14°', '14°'][k], 206, 170, 26, { w: 700, st: 100 });
    g.fillStyle = css(0x9cc4ea);
    type(g, ['feels like rain', 'also feels like rain'][k], 274, 170, 13, { w: 500, st: 100 });
  }
  if (last) {
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.strokeStyle = css(0xffe6a4);
    disc(g, 380, 100, 32, 0xffe6a4);
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * TAU;
      g.beginPath();
      g.moveTo(380 + Math.cos(t) * 48, 100 + Math.sin(t) * 48);
      g.lineTo(380 + Math.cos(t) * 62, 100 + Math.sin(t) * 62);
      g.stroke();
    }
    return;
  }
  const c = (x, y, s2, col2) => {
    g.fillStyle = css(col2);
    for (const [dx, dy, r] of [
      [-34, 0, 22],
      [-8, -16, 30],
      [24, -4, 24],
      [46, 6, 15],
    ])
      disc(g, x + dx * s2, y + dy * s2, r * s2);
    box(g, x - 36 * s2, y, 84 * s2, 21 * s2, col2);
  };
  if (k) c(122, 74, 0.8, 0x5c7ea4);
  c(96, 88, 1.12, 0xe8f0f8);
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.strokeStyle = css(0x6fb4f4);
  for (let i = 0; i < 9; i++) {
    const x = 58 + (i % 5) * 21 - (i > 4 ? -10 : 0),
      y = 130 + (i > 4 ? 26 : 0);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - (k === 2 ? 2 : 5), y + (k === 2 ? 7 : 14));
    g.stroke();
  }
};
PAINT.umbrella = (a, k) => {
  const { g, e, w, h, r } = a,
    red = 0xd23420,
    X = w / 2;
  box(e, 0, 0, w, h, 0xffffff);
  const foot = (c) => {
    g.fillStyle = css(c);
    type(g, 'HOLLOWAY', X, h - 30, 13, { w: 800, st: 112, tr: 140, al: 0.5 });
    type(g, 'RAINWEAR', X, h - 14, 7, { w: 600, st: 112, tr: 260, al: 0.5 });
  };
  if (k === 0) {
    // an umbrella from above
    box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0xa9b8ba], [1, 0x71858b]));
    const cx = X + 14,
      cy = 214,
      R = 152,
      n = 8,
      pt = (i, q) => [cx + Math.cos((i / n) * TAU + 0.2) * q, cy + Math.sin((i / n) * TAU + 0.2) * q];
    soft(g, 14, 0x18262c, 0.55, (q) => disc(q, cx + 12, cy + 26, R * 0.93));
    for (let i = 0; i < n; i++) {
      const [x0, y0] = pt(i, R),
        [x1, y1] = pt(i + 1, R),
        [mx, my] = pt(i + 0.5, R * 0.86),
        l = 0.5 - 0.5 * Math.cos(((i + 0.5) / n) * TAU + 0.2 - 0.9);
      g.fillStyle = css(mix(0xe2452c, 0x8a1a0e, l));
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(x0, y0);
      g.quadraticCurveTo(mx, my, x1, y1);
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = css(0x5a0e06, 0.6);
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(x0, y0);
      g.stroke();
    }
    disc(g, cx, cy, 6, 0x2a1a14);
    for (let i = 0; i < 60; i++) {
      const t = r() * TAU,
        q = Math.sqrt(r()) * R * 0.86,
        x = cx + Math.cos(t) * q,
        y = cy + Math.sin(t) * q;
      g.lineWidth = 1.4;
      g.strokeStyle = css(0xffffff, 0.5);
      g.beginPath();
      g.ellipse(x, y, r.range(2, 6), r.range(1.6, 4.6), 0, 0, TAU);
      g.stroke();
    }
    foot(0xf6f4ee);
  } else if (k === 1) {
    // somebody small, a lot of weather
    box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0x5c7178], [0.7, 0xb4c0be], [0.705, 0x5f747a], [1, 0x32454c]));
    g.lineWidth = 1.2;
    g.strokeStyle = css(0xffffff, 0.3);
    g.beginPath();
    for (let i = 0; i < 90; i++) {
      const x = r() * (w + 60),
        y = r() * h,
        L = r.range(10, 34);
      g.moveTo(x, y);
      g.lineTo(x - L * 0.22, y + L);
    }
    g.stroke();
    for (const [f, al] of [
      [-1, 0.4],
      [1, 1],
    ])
      keep(g, () => {
        g.globalAlpha = al;
        g.translate(X, 360);
        g.scale(1.25, f * 1.25);
        g.fillStyle = css(red);
        blob(g, 'M-40 -62C-34 -92 34 -92 40 -62C32 -68 24 -68 16 -62C8 -69 -8 -69 -16 -62C-24 -68 -32 -68 -40 -62Z');
        g.fillStyle = css(0x14191c);
        box(g, -1, -66, 2, 34);
        disc(g, -5, -49, 5);
        blob(g, 'M-12 -43C-6 -46 2 -45 4 -40L6 -14L3 0H-1L-3 -16L-8 0H-12L-13 -16Z');
      });
    foot(0xf6f4ee);
  } else if (k === 2) {
    box(g, 0, 0, w, h, red);
    g.fillStyle = css(0xfdeedd);
    block(g, ['Dry', 'is a', 'feel-', 'ing.'], 22, 116, 58, 82, { w: 800, st: 100, tr: -30 });
    foot(0xfdeedd);
  } else {
    // the yellow one
    box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0x2e4148], [1, 0x1b292f]));
    soft(g, 12, 0, 0.5, (q) => blob(q, 'M100 130L164 130L210 300L190 400H70L50 300Z'));
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.strokeStyle = css(0xb8a888);
    g.beginPath();
    g.moveTo(X, 84);
    g.lineTo(X, 104);
    g.stroke();
    g.fillStyle = css(0xe8b020);
    blob(
      g,
      'M116 98C146 100 152 124 150 138L178 156C190 200 198 250 200 306L176 312L166 226L174 392H58L66 226L56 312L32 306C34 250 42 200 54 156L82 138C80 124 86 100 116 98Z',
    );
    g.fillStyle = css(0xb87e10, 0.75);
    blob(g, 'M116 398V160L150 138L178 156C190 200 198 250 200 306L176 312L166 226L174 392H116Z');
    g.fillStyle = css(0x5a3c08);
    blob(g, 'M116 112C134 112 140 126 138 140C130 152 102 152 94 140C92 126 98 112 116 112Z');
    g.lineWidth = 2;
    g.strokeStyle = css(0x7a5208);
    g.beginPath();
    g.moveTo(116, 152);
    g.lineTo(116, 392);
    g.moveTo(74, 300);
    g.lineTo(100, 298);
    g.moveTo(132, 298);
    g.lineTo(158, 300);
    g.stroke();
    for (let i = 0; i < 5; i++) disc(g, 122, 176 + i * 44, 3.4, 0x3a2606);
    g.fillStyle = css(0xf6e4b0);
    type(g, 'The yellow one is back.', X, 442, 11.5, { w: 600, st: 100, al: 0.5 });
    foot(0xf6e4b0);
  }
};
/** The usual 5 x 7 dot-matrix characters, one byte per column, lowest bit on top. */
const DOTS = {
  A: '7e1111117e',
  B: '7f49494936',
  C: '3e41414122',
  D: '7f4141221c',
  E: '7f49494941',
  F: '7f09090901',
  G: '3e41495a7a',
  H: '7f0808087f',
  I: '00417f4100',
  K: '7f08142241',
  L: '7f40404040',
  M: '7f020c027f',
  N: '7f0408107f',
  O: '3e4141413e',
  P: '7f09090906',
  R: '7f09192946',
  S: '4649494931',
  T: '01017f0101',
  U: '3f4040403f',
  V: '1f2040201f',
  W: '3f4038403f',
  X: '6314081463',
  Y: '0708700807',
  Z: '6151494543',
  0: '3e5149453e',
  1: '00427f4000',
  2: '4261514946',
  3: '2141454b31',
  4: '1814127f10',
  5: '2745454539',
  6: '3c4a494930',
  7: '0171090503',
  8: '3649494936',
  9: '064949291e',
  ':': '0036360000',
  '.': '0060600000',
  ',': '0050300000',
  "'": '0005030000',
};
/** A board of light-emitting diodes, P units apart. rows: lines of text, each 9 rows high; the first one is the header. */
function board(a, P, rows, lead, colours, rule) {
  const { g, e, w, h } = a,
    on = [[], []];
  box(e, 0, 0, w, h, 0xffffff);
  box(g, 0, 0, w, h, 0x0a0705);
  rows.forEach((s, line) =>
    [...s].forEach((ch, i) => {
      const d = DOTS[ch];
      if (d)
        for (let c = 0; c < 5; c++) {
          const b = parseInt(d.slice(c * 2, c * 2 + 2), 16);
          for (let r = 0; r < 7; r++)
            if ((b >> r) & 1) on[line ? 0 : 1].push([(3 + i * 6 + c + 0.5) * P, (1 + line * lead + (line ? 1 : 0) + r + 0.5) * P]);
        }
    }),
  );
  if (rule) for (let c = 0; c < w / P; c++) on[1].push([(c + 0.5) * P, 9 * P]);
  const all = (q, l, r) => {
    q.beginPath();
    for (const [x, y] of l) q.rect(x - r, y - r, r * 2, r * 2);
    q.fill();
  };
  shine(
    a,
    (q) =>
      on.forEach((l, i) => {
        q.fillStyle = css(colours[i]);
        all(q, l, P / 2);
      }),
    [8, 0.4, 0],
  );
  on.forEach((l, i) => {
    g.fillStyle = css(colours[i]);
    all(g, l, P * 0.43);
  });
}
PAINT.departures = (a, k) =>
  board(
    a,
    4,
    [
      [
        'KESTREL FERRY         23:41',
        'SALTMARKET ROOF 4     2 MIN',
        'GANTRIES   CRANE 2    6 MIN',
        'CISTERNS   PUMPS     11 MIN',
        'THE SPIRE  SUSPENDED 11 YRS',
      ],
      ['KESTREL FERRY         23:41', 'PLEASE STAND BEHIND THE', 'YELLOW LINE.', 'THE YELLOW LINE IS NOW', 'UNDER WATER.'],
    ][k],
    9,
    [0xffa028, 0xffd070],
    true,
  );
PAINT.loopBoard = (a, k) =>
  board(
    a,
    4,
    [
      ['THE LOOP     23:41', 'ALL ROOFS    2 MIN', 'ALL ROOFS    8 MIN'],
      ['STAND BACK.', 'LOOK DOWN.', "LOVELY, ISN'T IT."],
    ][k],
    10,
    [0xbcd4ff, 0xf2f6ff],
    false,
  );
PAINT.cloudStreet = (a, k) => {
  // the new towers sell the one thing the old city has run out of
  const { g, e, w, h, r } = a,
    X = 150,
    sea = 330;
  box(e, 0, 0, w, h, 0xffffff);
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0x0b1730], [0.45, 0x1e3a5c], [0.64, 0x6d7f92], [1, 0x1a2634]));
  for (let i = 0; i < 46; i++) disc(g, r() * w, r() * 220, r.range(0.4, 1.1), css(0xffffff, r.range(0.2, 0.9)));
  if (!k) {
    disc(g, 60, 172, 17, 0xf6ecd0);
    box(g, X - 13, 128, 26, 260, grad(g, X - 13, 0, X + 13, 0, [0, 0xdfe6ea], [0.5, 0x8fa0ae], [1, 0x34465a]));
    box(g, X - 1, 92, 2, 38, 0xdfe6ea);
    for (let i = 0; i < 130; i++)
      if (r() < 0.5) box(g, X - 11 + (i % 5) * 4.6, 134 + Math.floor(i / 5) * 7.4, 2.8, 3.4, css(0xffd89a, r.range(0.5, 1)));
  }
  for (let j = 0; j < 4; j++) {
    g.fillStyle = css(mix(0xb9c6d0, 0x51616f, j / 3), 0.96);
    for (let i = 0; i < 9; i++) {
      const x = i * 32 + r.range(-12, 12),
        R = r.range(20, 34);
      disc(g, x, sea + j * 30 + R * 0.4, R, null, R * 0.62);
    }
    box(g, 0, sea + 16 + j * 30, w, h, null);
  }
  box(g, 0, sea + 60, w, h, grad(g, 0, sea + 60, 0, h, [0, 0x1a2634, 0], [1, 0x101a26, 0.85]));
  g.fillStyle = css(0xf4f7fa);
  if (k) {
    block(g, ['Floors', '88 to 140.'], 20, 62, 27, 42, { w: 700, st: 88 });
    type(g, 'Bring sunglasses.', 20, 142, 14, { w: 500, st: 100 });
  } else type(g, 'Above it.', 20, 62, 31, { w: 700, st: 88 });
  type(g, 'ONE CLOUD STREET', w / 2, h - 26, 10, { w: 800, st: 112, tr: 70, al: 0.5 });
};

// ---- painted walls: colour on one canvas, where the paint sits on the other -------------------------------------------------

/** Paints the same thing as colour and as cover. */
const coat = (a, c, cover, fn) => {
  a.g.fillStyle = a.g.strokeStyle = css(c);
  fn(a.g);
  const v = 255 * cover;
  a.e.fillStyle = a.e.strokeStyle = css([v, v, v]);
  fn(a.e);
};
/** Sign painter's letters with a block shade. */
const shaded = (a, c, shade, d, fn) => {
  coat(a, shade, 0.9, (q) => {
    for (let i = d; i > 0; i -= 1.5)
      keep(q, () => {
        q.translate(-i, i);
        fn(q);
      });
  });
  coat(a, c, 1, fn);
};
/** Capitals set on an arch: every letter stands on a circle of radius R around (cx, cy). */
function arch(g, s, cx, cy, R, cap, o) {
  const W = type(null, s, 0, 0, cap, o),
    px = (q) => type(null, q, 0, 0, cap, o);
  let at = -W / 2;
  for (const ch of s) {
    const cw = px(ch);
    keep(g, () => {
      g.translate(cx, cy);
      g.rotate((at + cw / 2) / R);
      type(g, ch, 0, -R, cap, { ...o, al: 0.5 });
    });
    at += cw + (o.gap ?? 2);
  }
}

PAINT.ghostUmbrella = (a) => {
  const { w, h } = a,
    X = w / 2;
  coat(a, 0x1f2d38, 0.86, (q) => q.fillRect(16, 16, w - 32, h - 32));
  coat(a, 0xd9cda8, 0.95, (q) => {
    q.lineWidth = 5;
    q.strokeRect(30, 30, w - 60, h - 60);
  });
  shaded(a, 0xe4d9b8, 0x8a2f20, 6, (q) => arch(q, 'PEMBERTON', X, 700, 540, 52, { w: 900, st: 75, gap: 3 }));
  coat(a, 0xa83a26, 0.95, (q) => {
    q.beginPath();
    q.moveTo(X - 178, 470);
    q.bezierCurveTo(X - 160, 270, X + 160, 270, X + 178, 470);
    for (let i = 0; i < 4; i++) q.quadraticCurveTo(X + 178 - i * 89 - 44, 436, X + 178 - (i + 1) * 89, 470);
    q.fill();
  });
  coat(a, 0xe4d9b8, 1, (q) => {
    q.beginPath();
    q.moveTo(X, 318);
    q.bezierCurveTo(X - 42, 350, X - 84, 400, X - 89, 470);
    q.quadraticCurveTo(X - 44, 436, X, 470);
    q.moveTo(X, 318);
    q.bezierCurveTo(X + 42, 350, X + 84, 400, X + 89, 470);
    q.quadraticCurveTo(X + 134, 436, X + 178, 470);
    q.bezierCurveTo(X + 166, 390, X + 90, 330, X, 318);
    q.fill();
    q.lineWidth = 8;
    q.beginPath();
    q.moveTo(X, 300);
    q.lineTo(X, 318);
    q.moveTo(X, 455);
    q.lineTo(X, 590);
    q.arc(X + 21, 590, 21, Math.PI, 0.1, true);
    q.stroke();
  });
  shaded(a, 0xe4d9b8, 0x8a2f20, 8, (q) => type(q, 'UMBRELLAS', X, 752, 84, { w: 900, st: 62, al: 0.5, fit: w - 100 }));
  coat(a, 0xd9cda8, 0.95, (q) => {
    type(q, 'IT WILL PASS.', X, 846, 42, { w: 700, st: 88, al: 0.5, tr: 40, fit: w - 140 });
    type(q, 'SHOWROOM ON THE GROUND FLOOR', X, 906, 14, { w: 700, st: 88, al: 0.5, tr: 60, fit: w - 140 });
  });
  return { wear: 0.47, lean: 0.18, seed: 12 };
};
PAINT.ghostStorage = (a) => {
  const { w } = a,
    X = w / 2;
  coat(a, 0xe0d8c0, 0.95, (q) => {
    type(q, 'FIREPROOF', X, 62, 34, { w: 900, st: 62, al: 0.5, fit: w - 34 });
    q.fillRect(17, 78, w - 34, 6);
  });
  shaded(a, 0xe4dcc4, 0x20201e, 8, (q) => [...'STORAGE'].forEach((ch, i) => type(q, ch, X + 3, 196 + i * 108, 88, { w: 900, st: 100, al: 0.5 })));
  coat(a, 0xe0d8c0, 0.95, (q) => {
    q.fillRect(17, 872, w - 34, 6);
    type(q, 'DRY ROOMS', X, 928, 33, { w: 900, st: 62, al: 0.5, fit: w - 34 });
    type(q, 'FLOORS 1 TO 6', X, 966, 22, { w: 800, st: 62, al: 0.5, fit: w - 34 });
  });
  return { wear: 0.49, lean: -0.2 };
};
PAINT.ghostTonic = (a) => {
  const { w, h } = a;
  coat(a, 0xc9b98c, 0.42, (q) => type(q, 'GLOVES', w / 2, h - 90, 250, { w: 900, st: 62, al: 0.5, fit: w - 30 })); // what was here before
  coat(a, 0xb98a30, 0.8, (q) => q.fillRect(14, 14, w - 28, h - 28));
  coat(a, 0x6e2016, 0.95, (q) => {
    q.fillRect(14, 14, w - 28, 12);
    q.fillRect(14, h - 26, w - 28, 12);
  });
  coat(a, 0x24352c, 1, (q) => type(q, "Dr. Abel's", 52, 118, 56, { w: 700, st: 88, skew: 0.18 }));
  shaded(a, 0x7c2417, 0x24352c, 7, (q) => {
    type(q, 'DROUGHT', 50, 238, 92, { w: 900, st: 62, fit: 560 });
    type(q, 'TONIC', 50, 352, 92, { w: 900, st: 62, fit: 560 });
  });
  coat(a, 0x24352c, 1, (q) => type(q, 'FOR DUST, THIRST & SUNBURN', 48, 414, 25, { w: 800, st: 75, fit: 566 }));
  coat(a, 0x24352c, 0.95, (q) => {
    q.beginPath();
    q.moveTo(722, 64);
    q.lineTo(776, 64);
    q.lineTo(776, 148);
    q.bezierCurveTo(776, 178, 822, 180, 822, 220);
    q.lineTo(822, 418);
    q.lineTo(676, 418);
    q.lineTo(676, 220);
    q.bezierCurveTo(676, 180, 722, 178, 722, 148);
    q.fill();
  });
  coat(a, 0xe2d6b0, 1, (q) => {
    q.fillRect(676, 246, 146, 112);
    q.fillRect(716, 52, 66, 16);
  });
  coat(a, 0x7c2417, 1, (q) => {
    type(q, 'ONE', 749, 290, 24, { w: 900, st: 75, al: 0.5 });
    type(q, 'SPOON', 749, 316, 16, { w: 800, st: 75, al: 0.5 });
    type(q, 'DAILY', 749, 340, 16, { w: 800, st: 75, al: 0.5 });
  });
  return { wear: 0.5, lean: 0.26 };
};
PAINT.ghostCoal = (a) => {
  const { w, h } = a;
  coat(a, 0x191a1b, 0.88, (q) => q.fillRect(10, 12, w - 20, h - 24));
  coat(a, 0xdcd2b8, 0.95, (q) => {
    q.fillRect(24, 26, w - 48, 5);
    q.fillRect(24, h - 31, w - 48, 5);
  });
  coat(a, 0xe0d7be, 1, (q) => {
    roman(q, 'COLLIER & SONS', 44, 142, 88, { nib: 19, hair: 5, serif: 9, slab: 6, fit: 640 });
    type(q, 'COAL', 44, 226, 50, { w: 900, st: 75 });
    type(q, 'COKE', 232, 226, 50, { w: 900, st: 75 });
    type(q, 'KINDLING', 430, 226, 50, { w: 900, st: 75, fit: 254 });
  });
  // the pointing hand every sign painter knew by heart
  coat(a, 0xe0d7be, 1, (q) => {
    q.fill(
      path(
        place(
          lines(
            'M0 22H34V88H0ZM40 24C60 18 78 16 96 18L176 22C188 24 188 40 176 41L118 42C126 46 126 56 116 58C122 62 120 72 110 73C114 78 110 87 100 87C82 90 60 90 40 86Z',
          ),
          726,
          70,
          1.05,
        ),
      ),
    );
    type(q, 'YARD AT REAR', 726, 206, 20, { w: 800, st: 75, fit: 196 });
  });
  coat(a, 0x191a1b, 0.9, (q) => {
    q.lineWidth = 2.6;
    q.stroke(path(place(lines('M118 42H86M116 58H84M110 73H82M8 30V80'), 726, 70, 1.05)));
  });
  return { wear: 0.47, lean: -0.22 };
};
PAINT.ghostBread = (a) => {
  const { w, h } = a,
    X = w / 2;
  coat(a, 0x2c4660, 0.82, (q) => q.fillRect(12, 12, w - 24, h - 24));
  coat(a, 0xe2d5b2, 0.95, (q) => {
    q.beginPath();
    q.ellipse(X, h / 2 - 6, 274, 176, 0, 0, TAU);
    q.fill();
  });
  coat(a, 0x98301f, 0.95, (q) => {
    q.beginPath();
    q.ellipse(X, h / 2 - 6, 260, 162, 0, 0, TAU);
    q.fill();
  });
  shaded(a, 0xe8dcba, 0x3c120c, 6, (q) => {
    arch(q, "MORROW'S", X, 560, 420, 40, { w: 800, st: 88, gap: 5 });
    type(q, 'BREAD', X, 294, 108, { w: 900, st: 75, al: 0.5, fit: 408 });
  });
  coat(a, 0xe8dcba, 1, (q) => type(q, 'Toast it while you can.', X, 344, 20, { w: 600, st: 88, al: 0.5 }));
  return { wear: 0.5, lean: 0.16, seed: 6 };
};

// ---- small stuff -----------------------------------------------------------------------------------------------------------

/** Enamelled steel: a gloss, a rolled edge, screw holes, chips down to the rust. */
function enamel(a, c, o = {}) {
  const { g, w, h, r } = a,
    { rim = null, chips = 5, m = 9 } = o;
  box(g, 0, 0, w, h, grad(g, 0, 0, w, h, [0, mix(c, 0xffffff, 0.12)], [0.5, c], [1, mix(c, 0, 0.12)]));
  if (rim != null) {
    g.lineWidth = 3;
    g.strokeStyle = css(rim);
    g.beginPath();
    g.roundRect(m, m, w - m * 2, h - m * 2, 8);
    g.stroke();
  }
  return () => {
    // called last: chips go through everything
    for (const [x, y] of [
      [m + 2, m + 2],
      [w - m - 2, m + 2],
      [m + 2, h - m - 2],
      [w - m - 2, h - m - 2],
    ]) {
      box(g, x - 2.5, y, 5, r.range(14, 44), grad(g, 0, y, 0, y + 40, [0, 0x7a3c1c, 0.6], [1, 0x7a3c1c, 0]));
      disc(g, x, y, 5.4, css(0x5a2c14, 0.7));
      disc(g, x, y, 3, 0x8d8a84);
      disc(g, x - 0.7, y - 0.8, 1.1, 0xe4e2dc);
    }
    for (let i = 0; i < chips; i++) {
      const e = r() < 0.5,
        x = e ? (r() < 0.5 ? r() * 6 : w - r() * 6) : r() * w,
        y = e ? r() * h : r() < 0.5 ? r() * 5 : h - r() * 5,
        R = r.range(3, 9);
      for (const [k, c2] of [
        [1.35, 0x8a4a24],
        [1, 0x2a1c16],
      ]) {
        g.fillStyle = css(c2);
        g.beginPath();
        for (let j = 0; j < 7; j++) {
          const t = (j / 7) * TAU,
            q = R * k * (0.7 + ((i * 7 + j * 5) % 7) / 12);
          g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q);
        }
        g.fill();
      }
    }
  };
}
const stairs = (q, x, y, k, up = true) => {
  q.lineWidth = 9 * k;
  q.lineCap = 'butt';
  q.lineJoin = 'miter';
  q.beginPath();
  q.moveTo(x, y);
  for (let i = 0; i < 4; i++) {
    q.lineTo(x + (i + 1) * 17 * k, y - i * 17 * k);
    q.lineTo(x + (i + 1) * 17 * k, y - (i + 1) * 17 * k);
  }
  q.lineTo(x + 86 * k, y - 68 * k);
  q.stroke();
  if (up) {
    q.beginPath();
    q.moveTo(x - 4 * k, y - 34 * k);
    q.lineTo(x + 32 * k, y - 70 * k);
    q.stroke();
    q.beginPath();
    q.moveTo(x + 44 * k, y - 82 * k);
    q.lineTo(x + 38 * k, y - 50 * k);
    q.lineTo(x + 12 * k, y - 76 * k);
    q.fill();
  }
};

PAINT.floor9 = (a) => {
  const { g, w } = a,
    end = enamel(a, 0xe8e4d6, { rim: 0x20262a });
  g.fillStyle = css(0x20262a);
  type(g, '9', w / 2, 120, 84, { w: 800, st: 100, al: 0.5 });
  type(g, 'FLOOR', w / 2, 150, 14, { w: 700, st: 112, tr: 140, al: 0.5 });
  end();
};
PAINT.floor14 = (a) => {
  // sprayed through a stencil on the wall itself
  const { g, w, h, r } = a;
  box(g, 0, 0, w, h, 0x8d8b85);
  for (let i = 0; i < 500; i++) disc(g, r() * w, r() * h, r.range(0.5, 1.6), css(r() < 0.5 ? 0x55534e : 0xb6b3ab, 0.4));
  soft(g, 7, 0x29557e, 0.92, (q) => box(q, 20, 20, w - 40, h - 40));
  box(g, 22, 22, w - 44, h - 44, 0x29557e);
  // bridges that hold a stencil together
  soft(g, 2.4, 0xf0ece0, 0.3, (q) => type(q, '14', w / 2, 118, 70, { w: 900, st: 75, al: 0.5 }));
  g.fillStyle = css(0xf0ece0);
  type(g, '14', w / 2, 118, 70, { w: 900, st: 75, al: 0.5 });
  type(g, 'LEVEL', w / 2, 143, 13, { w: 900, st: 75, tr: 200, al: 0.5 });
  for (const y of [74, 128]) box(g, 30, y, w - 60, 3.4, 0x29557e);
  drips(a, 6, 0.7, 0.3);
  return { on: 'rough' };
};
PAINT.floor22 = (a) => {
  const { g, w, h } = a,
    end = enamel(a, 0xe4b02a, { chips: 7 });
  keep(g, () => {
    g.beginPath();
    g.rect(0, h - 38, w, 38);
    g.clip();
    box(g, 0, h - 38, w, 38, 0x1b1a18);
    g.fillStyle = css(0xe4b02a);
    for (let x = -40; x < w + 40; x += 34) {
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + 17, h);
      g.lineTo(x + 55, h - 38);
      g.lineTo(x + 38, h - 38);
      g.fill();
    }
  });
  g.fillStyle = css(0x1b1a18);
  type(g, '22', w / 2, 116, 78, { w: 900, st: 88, al: 0.5 });
  end();
};
PAINT.roofAccess = (a) => {
  const { g, w, h } = a,
    end = enamel(a, 0x1f6a48, { rim: 0xeef2ea, m: 8 });
  g.fillStyle = g.strokeStyle = css(0xf2f4ec);
  stairs(g, 26, 118, 1);
  type(g, 'ROOF', 136, 70, 36, { w: 800, st: 88, fit: 96 });
  type(g, 'ACCESS', 136, 108, 25, { w: 800, st: 88, fit: 96 });
  type(g, 'The door sticks. Be firm.', w / 2, h - 28, 13.5, { w: 500, st: 100, al: 0.5 });
  end();
};
PAINT.mindGap = (a) => {
  const { g, w, h, r } = a;
  box(g, 0, 0, w, h, 0xd9a820);
  g.fillStyle = css(0x191816);
  for (const s of [0, 1])
    for (let i = 0; i < 4; i++) {
      const x = s ? w - 14 - i * 22 : 14 + i * 22,
        d = s ? -1 : 1;
      g.beginPath();
      g.moveTo(x, 12);
      g.lineTo(x + d * 11, 12);
      g.lineTo(x + d * 27, h / 2);
      g.lineTo(x + d * 11, h - 12);
      g.lineTo(x, h - 12);
      g.lineTo(x + d * 16, h / 2);
      g.fill();
    }
  type(g, 'MIND THE GAP', w / 2, h / 2 + 17, 34, { w: 900, st: 100, al: 0.5, max: 268 }); // scuffed by everybody who did
  for (let i = 0; i < 90; i++) {
    g.lineWidth = r.range(0.5, 2.4);
    g.strokeStyle = css(r() < 0.6 ? 0x5a5448 : 0x8a8270, r.range(0.15, 0.6));
    const x = r() * w,
      y = r() * h;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + r.range(-34, 34), y + r.range(-8, 8));
    g.stroke();
  }
  for (let i = 0; i < 16; i++) disc(g, r() * w, r() * h, r.range(2, 9), css(0x6a6457, 0.55), r.range(1, 4));
  return { on: 'rough' };
};
PAINT.ferryArrow = (a) => {
  const { g, w, h } = a,
    end = enamel(a, 0x1f4d86, { rim: 0xf2f4f4, m: 9 });
  g.fillStyle = g.strokeStyle = css(0xf4f6f6);
  g.fill(path(place(lines('M4 52H96L82 80H20ZM22 48V32H70L78 48ZM34 28V16H52V28Z'), 26, 16, 0.86)));
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.stroke(path(place(lines('M2 92C10 84 18 84 26 92S42 100 50 92S66 84 74 92S90 100 98 92'), 26, 16, 0.86)));
  type(g, 'FERRY', 132, 84, 42, { w: 800, st: 100, fit: 172 });
  g.lineWidth = 13;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.beginPath();
  g.moveTo(326, h / 2);
  g.lineTo(w - 36, h / 2);
  g.moveTo(w - 66, h / 2 - 30);
  g.lineTo(w - 34, h / 2);
  g.lineTo(w - 66, h / 2 + 30);
  g.stroke();
  end();
};
PAINT.highVoltage = (a) => {
  const { g, w } = a,
    end = enamel(a, 0xe6b422, { rim: 0x1a1916, m: 8, chips: 6 });
  g.fillStyle = css(0x1a1916);
  g.lineJoin = 'round';
  g.lineWidth = 10;
  g.strokeStyle = css(0x1a1916);
  g.stroke(path(lines(`M${w / 2} 30L${w - 34} 136H34Z`)));
  blob(g, `M${w / 2 + 9} 54L${w / 2 - 20} 104H${w / 2 - 2}L${w / 2 - 12} 130L${w / 2 + 22} 86H${w / 2 + 3}Z`);
  type(g, 'HIGH VOLTAGE', w / 2, 180, 17, { w: 900, st: 75, al: 0.5, fit: 140 });
  type(g, 'AND ALSO WET', w / 2, 206, 13, { w: 700, st: 75, al: 0.5, fit: 140 });
  end();
};
PAINT.waterMarks = (a) => {
  // a staff gauge, and what people have written next to it
  const { g, w, h } = a,
    end = enamel(a, 0xe6e4da, { m: 5, chips: 14 }),
    red = 0xb5301c,
    M = h / 4;
  g.fillStyle = css(0x17191a);
  for (let i = 0; i < 40; i++) {
    const y = h - ((i + 1) * M) / 10;
    if (i % 2) box(g, 8, y, 24, M / 10, null);
    for (let j = 0; j < 5; j += 2) box(g, 8, y + (j * M) / 50, i % 2 ? 24 : 15, M / 50, null);
    if (i && i % 5 === 0) type(g, (i / 10).toFixed(1), 38, y + M / 10, 11, { w: 700, st: 75 });
  }
  [0.06, 0.13, 0.24, 0.3, 0.41, 0.47, 0.6, 0.66, 0.79, 0.88, 0.955].forEach((t, i) => {
    const y = h - t * h;
    box(g, 62, y - 1.5, w - 66, 3, red);
    g.fillStyle = css(red);
    keep(g, () => {
      g.translate(68, y - 5);
      g.rotate((((i * 7) % 5) - 2) * 0.012);
      type(g, 'yr ' + (i + 1), 0, 0, 12.5, { w: 600, st: 88 });
    });
  });
  end();
  drips(a, 14, 0.9, 0.22, 0x4a3a20);
};
PAINT.wetFloors = (a) => {
  const { g, w } = a,
    end = enamel(a, 0xf0c022, { rim: 0x181716, m: 8, chips: 4 });
  g.fillStyle = css(0x181716);
  type(g, 'CAUTION', w / 2, 46, 21, { w: 900, st: 88, al: 0.5, fit: 158 });
  g.fillStyle = g.strokeStyle = css(0x181716);
  disc(g, 74, 78, 11);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [lw, p] of [
    [17, 'M82 98L106 132'],
    [9, 'M84 98L112 88L128 72M80 100L62 118L50 108'],
    [11, 'M106 132L138 126L160 138M104 134L122 152L112 172'],
  ]) {
    g.lineWidth = lw;
    g.stroke(path(lines(p)));
  }
  g.lineWidth = 4;
  g.stroke(path(lines('M40 182C52 174 62 174 74 182S96 190 108 182S130 174 142 182S158 188 166 184')));
  type(g, 'WET FLOORS', w / 2, 222, 20, { w: 900, st: 75, al: 0.5, fit: 158 });
  g.fillStyle = css(0xb02a18);
  keep(g, () => {
    g.translate(w / 2, 250);
    g.rotate(-0.03);
    type(g, '1 to 9', 0, 0, 17, { w: 700, st: 100, al: 0.5, skew: 0.2 });
  });
  end();
  return { on: 'plastic' };
};
PAINT.noDiving = (a) => {
  const { g, w, h } = a,
    end = enamel(a, 0xeceae0, { m: 7 }),
    X = w / 2;
  g.fillStyle = g.strokeStyle = css(0x181a1c);
  g.lineCap = g.lineJoin = 'round';
  keep(g, () => {
    g.translate(X - 2, 86);
    g.rotate(-0.66);
    disc(g, -46, 4, 10);
    g.lineWidth = 14;
    g.stroke(path(lines('M-30 0L10 -4')));
    g.lineWidth = 8;
    g.stroke(path(lines('M10 -4L46 -10M10 -2L46 0M-28 0L-62 16M-28 0L-58 26')));
  });
  g.lineWidth = 5;
  g.stroke(path(lines('M54 142C64 134 74 134 84 142S104 150 114 142S134 134 144 142S158 148 164 144')));
  g.lineCap = 'butt';
  g.lineWidth = 14;
  g.strokeStyle = css(0xc22a1a);
  g.beginPath();
  g.arc(X, 96, 72, 0, TAU);
  g.stroke();
  g.lineWidth = 12;
  g.beginPath();
  g.moveTo(X - 50, 46);
  g.lineTo(X + 50, 146);
  g.stroke();
  g.fillStyle = css(0x181a1c);
  type(g, 'NO DIVING. AGAIN.', X, h - 16, 13, { w: 800, st: 88, al: 0.5, fit: 172 });
  end();
};
PAINT.assembly = (a) => {
  const { g, w, h } = a,
    end = enamel(a, 0x1c7048, { rim: 0xf0f4ec, m: 8 });
  g.fillStyle = g.strokeStyle = css(0xf4f6ee);
  for (const [x, k] of [
    [64, 0.86],
    [104, 1],
    [144, 0.86],
  ]) {
    disc(g, x, 62 - 10 * k, 10 * k);
    g.beginPath();
    g.roundRect(x - 13 * k, 66, 26 * k, 48 * k, 9);
    g.fill();
  }
  g.lineWidth = 15;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.beginPath();
  g.moveTo(218, 116);
  g.lineTo(218, 42);
  g.moveTo(190, 72);
  g.lineTo(218, 42);
  g.lineTo(246, 72);
  g.stroke();
  type(g, 'ASSEMBLY POINT: UP', w / 2, h - 34, 16.5, { w: 800, st: 88, al: 0.5, fit: 232 });
  end();
};
PAINT.canalSt = (a) => {
  const { g, w } = a,
    end = enamel(a, 0x15603f, { rim: 0xe8eee6, m: 6, chips: 4 });
  g.fillStyle = css(0xf2f5ee);
  type(g, 'CANAL', 26, 66, 38, { w: 800, st: 88, fit: 206 });
  type(g, 'ST', 244, 48, 21, { w: 800, st: 88 });
  type(g, 'all of them', w - 24, 76, 12.5, { w: 500, st: 100, al: 1 });
  end();
};
/** Brass, brushed along its length and rubbed bright in the middle. */
function brass(a) {
  const { g, w, h, r } = a;
  box(g, 0, 0, w, h, grad(g, 0, 0, w, h, [0, 0x6a4c20], [0.3, 0xb58c44], [0.5, 0xd8b468], [0.7, 0xa67c38], [1, 0x5c421c]));
  for (let i = 0; i < 130; i++) box(g, r() * w - 40, r() * h, r.range(40, 200), 0.8, css(r() < 0.5 ? 0xf6dc9c : 0x3e2a10, 0.14));
  g.lineWidth = 2;
  g.strokeStyle = css(0x3a270e, 0.8);
  g.strokeRect(9, 9, w - 18, h - 18);
  g.lineWidth = 1;
  g.strokeStyle = css(0xffe8b0, 0.5);
  g.strokeRect(10.5, 10.5, w - 21, h - 21);
  for (const [x, y] of [
    [18, 18],
    [w - 18, 18],
    [18, h - 18],
    [w - 18, h - 18],
  ]) {
    disc(g, x, y, 5, 0x4a3414);
    disc(g, x, y, 4, 0xcaa258);
    box(g, x - 3, y - 0.6, 6, 1.4, 0x3a270e);
  }
}
// engraved: a lit lower edge under dark letters
const cutIn = (g, fn) => {
  keep(g, () => {
    g.translate(0.8, 1);
    g.fillStyle = css(0xffe9b4, 0.6);
    fn();
  });
  g.fillStyle = css(0x23170a);
  fn();
};
PAINT.plateTuner = (a) => {
  const { g, w } = a;
  brass(a);
  cutIn(g, () => {
    roman(g, 'R. ADEYEMI', w / 2, 68, 28, { nib: 14, hair: 4, serif: 7, al: 0.5, fit: 180 });
    type(g, 'PIANO TUNER', w / 2, 96, 12, { w: 600, st: 112, tr: 180, al: 0.5 });
    type(g, 'Sixth floor. Ring twice.', w / 2, 126, 11, { w: 500, st: 100, al: 0.5 });
    type(g, 'Damp cases a speciality.', w / 2, 144, 11, { w: 500, st: 100, al: 0.5 });
  });
};
PAINT.plateLock = (a) => {
  const { g, w } = a,
    end = enamel(a, 0xf0ede2, { rim: 0x1c2c4a, m: 8, chips: 4 });
  g.fillStyle = css(0x1c2c4a);
  g.fill(path(place(lines('O20 20 20 20 0 360L78 14V36L68 28L60 36L52 28L44 28L38 26Z'), 28, 26, 0.86)));
  disc(g, 40, 43, 6, 0xf0ede2);
  g.fillStyle = css(0x1c2c4a);
  type(g, 'KEYS CUT', 108, 54, 21, { w: 800, st: 88, fit: 124 });
  type(g, 'LOCKS PICKED', 28, 98, 20, { w: 800, st: 88, fit: 204 });
  g.fillStyle = css(0xb5301c);
  type(g, 'Yours only. We check.', w / 2, 134, 14.5, { w: 600, st: 100, al: 0.5 });
  end();
};

/** One bill on a hoarding, slightly crooked. fn paints it in its own w x h box. */
function bill(a, x, y, w, h, turn, c, fn) {
  const { g } = a;
  keep(g, () => {
    g.translate(x + w / 2, y + h / 2);
    g.rotate(turn);
    g.translate(-w / 2, -h / 2);
    box(g, 2, 3, w, h, css(0, 0.4));
    box(g, 0, 0, w, h, c);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    fn(g, w, h);
    for (let i = 0; i < 5; i++) {
      const q = a.r() * h;
      box(g, 0, q, w, 1, css(0, 0.08));
      box(g, 0, q + 1, w, 1, css(0xffffff, 0.12));
    }
  });
}
/** Strips torn off, down to the paper underneath. */
function torn(a, n) {
  const { g, w, h, r } = a;
  for (let i = 0; i < n; i++) {
    let x = r() * w,
      y = r() * h * 0.7;
    const L = r.range(40, 170),
      W = r.range(8, 34),
      P = [],
      Q = [];
    for (let k = 0; k <= 9; k++) {
      const t = k / 9,
        q = W * Math.sin(Math.PI * Math.min(1, t * 1.1)) * r.range(0.7, 1.1) + 1;
      P.push([x - q / 2 + r.range(-2, 2), y + t * L]);
      Q.unshift([x + q / 2 + r.range(-2, 2), y + t * L]);
      x += r.range(-5, 5);
    }
    for (const [d, c] of [
      [1.6, 0xf2ede0],
      [0, r.pick([0xb8ad96, 0xa39a88, 0xc8bda4])],
    ]) {
      g.fillStyle = css(c);
      g.beginPath();
      for (const [px, py] of [...P, ...Q]) g.lineTo(px + (px > x ? d : -d), py - d);
      g.fill();
    }
  }
}
PAINT.postersA = (a) => {
  const { g, w, h, r } = a;
  box(g, 0, 0, w, h, 0x4a5550);
  for (let i = 0; i < 26; i++)
    bill(
      a,
      r() * w - 60,
      r() * h - 80,
      r.range(90, 180),
      r.range(120, 200),
      r.range(-0.06, 0.06),
      r.pick([0xb8ae98, 0x9aa09a, 0xc4b8a0, 0xa88a72, 0x8a9498]),
      (q, W) => {
        q.fillStyle = css(0x2a2a2a, 0.35);
        for (let j = 0; j < 9; j++) q.fillRect(12, 16 + j * 18, W * r.range(0.4, 0.85), 7);
      },
    );
  const gig = (x, t, c, ink) =>
    bill(a, x, 12, 146, 206, t, c, (q, W) => {
      q.strokeStyle = css(ink);
      q.lineWidth = 7;
      for (let i = 0; i < 7; i++) {
        q.beginPath();
        q.arc(W / 2, 96, 8 + i * 12, Math.PI, 0);
        q.stroke();
        q.beginPath();
        q.moveTo(W / 2 - 80, 102 + i * 9);
        q.lineTo(W / 2 + 80, 102 + i * 9);
        q.lineWidth = 5;
        q.stroke();
        q.lineWidth = 7;
      }
      box(q, 0, 0, W, 20, c);
      box(q, 0, 150, W, 60, c);
      q.fillStyle = css(ink);
      type(q, 'THE BILGE', W / 2, 176, 20, { w: 900, st: 75, al: 0.5, fit: 122 });
      type(q, 'LIVE ON ROOF 9, FRIDAY', W / 2, 192, 7.5, { w: 700, st: 88, al: 0.5, fit: 122 });
    });
  gig(22, -0.02, 0xe2622c, 0x1c1a1e);
  gig(170, 0.012, 0xe2622c, 0x1c1a1e);
  gig(18, 0.02, 0xe2622c, 0x1c1a1e);
  bill(a, 330, 16, 136, 190, 0.02, 0xe9e2cc, (q, W) => {
    q.fillStyle = css(0x1a1a1a);
    type(q, 'LOST', W / 2, 40, 27, { w: 900, st: 100, al: 0.5, fit: 112 });
    box(q, 14, 52, W - 28, 78, 0x8a8578);
    q.fillStyle = css(0x23211e);
    q.fill(
      path(place(lines('M20 70C18 50 24 36 34 30L30 12L42 24H58L70 12L66 30C78 38 84 52 82 70L96 62L98 50L104 52L102 68L84 78H20Z'), 18, 54, 0.95)),
    );
    q.fillStyle = css(0x1a1a1a);
    type(q, 'BISCUIT. GREY.', W / 2, 148, 10, { w: 700, st: 88, al: 0.5 });
    type(q, 'SWIMS. PROBABLY FINE.', W / 2, 162, 8, { w: 600, st: 88, al: 0.5 });
    type(q, 'I am less fine. 6th floor.', W / 2, 176, 7, { w: 500, st: 100, al: 0.5 });
  });
  bill(a, 482, 10, 146, 210, -0.015, 0x2b6a72, (q, W) => {
    q.fillStyle = css(0xf2e6c4);
    type(q, 'VOTE', W / 2, 60, 40, { w: 900, st: 88, al: 0.5, fit: 122 });
    type(q, 'UPSTAIRS', W / 2, 92, 20, { w: 900, st: 88, al: 0.5, fit: 122 });
    q.strokeStyle = css(0xf2e6c4);
    stairs(q, 32, 178, 0.98, false);
  });
  bill(a, 20, 226, 190, 206, 0.012, 0xecdca8, (q, W) => {
    disc(q, W / 2, 76, 52, 0xd8392a);
    q.fillStyle = css(0xecdca8);
    for (let i = 0; i < 6; i++) q.fillRect(0, 80 + i * 9, W, 2 + i);
    q.fillStyle = css(0x24303c);
    type(q, 'NIGHT MARKET', W / 2, 160, 19, { w: 900, st: 75, al: 0.5, fit: 164 });
    type(q, 'SALTMARKET ROOFS, WHENEVER IT RAINS', W / 2, 180, 7, { w: 700, st: 88, al: 0.5, fit: 164 });
  });
  bill(a, 224, 222, 176, 214, -0.02, 0x1d2126, (q, W) => {
    q.fillStyle = css(0xf0c24a);
    block(q, ['SLOW', 'DANCE', 'FAST', 'WATER'], 14, 52, 34, 44, { w: 900, st: 62, fit: W - 28 });
  });
  bill(a, 414, 230, 206, 200, 0.02, 0xd9d4c6, (q, W) => {
    q.fillStyle = css(0x9c2a1c);
    type(q, 'PIANO, UPRIGHT', W / 2, 34, 16, { w: 800, st: 88, al: 0.5, fit: 178 });
    q.fillStyle = css(0x222);
    block(q, ['Free to anyone who can get it', 'down from the fourteenth floor.', 'Or up to the fifteenth.'], 14, 62, 8.6, 17, { w: 500, st: 100 });
    box(q, 14, 112, W - 28, 62, 0x3c3a38);
    for (let i = 0; i < 22; i++) box(q, 18 + i * 7.8, 134, 6.8, 36, 0xf0ece0);
    for (let i = 0; i < 22; i++) if (![2, 6].includes(i % 7)) box(q, 23 + i * 7.8, 134, 4.4, 22, 0x141414);
  });
  torn(a, 11);
  drips(a, 30, 0.8, 0.2);
  return { on: 'rough' };
};
PAINT.postersB = (a) => {
  const { g, w, h, r } = a;
  box(g, 0, 0, w, h, 0x59605c);
  for (let i = 0; i < 8; i++) bill(a, r() * w - 80, r() * h - 80, 150, 190, r.range(-0.08, 0.08), r.pick([0xb8ae98, 0x9aa09a, 0xa88a72]), () => {});
  bill(a, 22, 18, w - 44, h - 40, -0.012, 0xece7d8, (q, W, H) => {
    q.fillStyle = css(0x161616);
    type(q, 'LOST', W / 2, 70, 48, { w: 900, st: 112, al: 0.5, fit: W - 40 });
    type(q, 'ONE STREET', W / 2, 106, 24, { w: 800, st: 88, al: 0.5, fit: W - 40 });
    box(q, 20, 122, W - 40, 118, 0xb4b0a4);
    for (let i = 0; i < 6; i++) {
      const x = 24 + i * 38,
        t = [54, 78, 62, 90, 70, 58][i];
      box(q, x, 206 - t, 36, t, mix(0x3c3a38, 0x6a665e, (i % 3) / 2));
      for (let j = 0; j < 12; j++) if ((j / 3) * 18 < t - 14) box(q, x + 5 + (j % 3) * 10, 206 - t + 8 + ((j / 3) | 0) * 17, 6, 9, 0xc8c2b2);
    }
    box(q, 20, 206, W - 40, 34, 0x77736a);
    box(q, 20, 221, W - 40, 2, 0xd8d2c2);
    q.fillStyle = css(0x161616);
    block(
      q,
      ['Answers to Mercer. Two rows of trees,', 'one bakery, a dog called Admiral.', 'Last seen eleven years ago, going down.'],
      20,
      264,
      8.8,
      18,
      { w: 500, st: 100, max: W - 40 },
    );
    type(q, 'WE WOULD JUST LIKE TO KNOW IT IS OK', 20, 326, 8, { w: 700, st: 88, fit: W - 40 });
    for (let i = 0; i < 9; i++) {
      const x = 6 + (i * (W - 12)) / 9;
      if ([2, 3, 6].includes(i)) box(q, x, H - 64, (W - 12) / 9, 64, 0x6e716a);
      else {
        box(q, x, H - 64, 1.2, 64, css(0, 0.4));
        keep(q, () => {
          q.translate(x + 19, H - 8);
          q.rotate(-Math.PI / 2);
          q.fillStyle = css(0x161616);
          type(q, '88-0411', 0, 0, 8, { w: 600, st: 88 });
        });
      }
    }
  });
  drips(a, 14, 0.8, 0.16);
  return { on: 'rough' };
};
PAINT.stickers = (a) => {
  const { g, w, h, r } = a;
  box(g, 0, 0, w, h, grad(g, 0, 0, 0, h, [0, 0x7c8482], [1, 0x5c6462]));
  box(g, w - 34, 90, 12, 44, 0x3a403e);
  const put = (x, y, t, fn) =>
      keep(g, () => {
        g.translate(x, y);
        g.rotate(t);
        fn(g);
      }),
    chip = (W, H, c, R = 5) => {
      g.fillStyle = css(0, 0.3);
      g.beginPath();
      g.roundRect(-W / 2 + 1.5, -H / 2 + 2, W, H, R);
      g.fill();
      g.fillStyle = css(0xf4f2ea);
      g.beginPath();
      g.roundRect(-W / 2, -H / 2, W, H, R);
      g.fill();
      g.fillStyle = css(c);
      g.beginPath();
      g.roundRect(-W / 2 + 3, -H / 2 + 3, W - 6, H - 6, R - 1);
      g.fill();
    };
  put(66, 46, -0.12, () => {
    chip(104, 44, 0xc8321e);
    g.fillStyle = css(0xfff4e0);
    type(g, 'STILL HERE', 0, 6, 12, { w: 900, st: 88, al: 0.5, max: 88 });
  });
  put(172, 54, 0.15, () => {
    disc(g, 1.5, 2, 35, css(0, 0.3));
    disc(g, 0, 0, 34, 0xf4f2ea);
    disc(g, 0, 0, 31, 0xe8b428);
    g.fillStyle = css(0x1a1a1a);
    blob(g, 'M-20 4C-14 -12 -2 -14 6 -8L22 -6L8 0C8 10 -4 16 -14 12L-26 16Z');
  });
  put(58, 116, 0.06, () => {
    chip(82, 58, 0x1d3f66);
    g.fillStyle = css(0xf4f2ea);
    type(g, 'DEEP', 0, -2, 15, { w: 900, st: 112, al: 0.5 });
    type(g, 'END', 0, 19, 15, { w: 900, st: 112, al: 0.5 });
  });
  put(150, 134, -0.2, () => {
    chip(74, 74, 0xf0ead8, 4);
    for (let i = 0; i < 5; i++) {
      g.lineWidth = 4;
      g.strokeStyle = css(0x20262a);
      g.beginPath();
      g.arc(0, 0, 4 + i * 6.6, 0, TAU);
      g.stroke();
    }
  });
  put(74, 186, -0.05, () => {
    chip(120, 34, 0xf4f2ea);
    g.fillStyle = css(0x16181a);
    type(g, 'EVERY ST IS CANAL ST', 0, 4, 8.5, { w: 800, st: 75, al: 0.5 });
  });
  put(182, 196, 0.1, () => {
    chip(80, 46, 0x2f7a56);
    g.fillStyle = css(0xf4f2ea);
    type(g, 'PLUVIA', 0, -1, 11, { w: 900, st: 112, al: 0.5 });
    type(g, '88.1', 0, 15, 11, { w: 900, st: 112, al: 0.5 });
  });
  for (let i = 0; i < 3; i++) {
    const x = r() * w,
      y = r() * h;
    g.fillStyle = css(0xe8e4d8, 0.5);
    g.beginPath();
    for (let k = 0; k < 9; k++) {
      const t = (k / 9) * TAU,
        q = r.range(5, 16);
      g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q);
    }
    g.fill();
  }
  drips(a, 14, 0.9, 0.24);
  return { on: 'rough' };
};
