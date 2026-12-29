// The new city: what New York built after the water came. Slender towers that start where the old roofs end, bridges between them, a maglev ring
// at y = 92, and the machines that the new people bolted onto the old roofs. Restrained on purpose: white composite, dark glass, bronze, carbon,
// stainless steel, and thin lines of warm light.
import { PAL, F, ANIM, FACADE, MAT } from './kit.js';
import { TAU, lerp, clamp, vadd, vsub, vlerp, vlen, vnorm, vcross, qLook, qRot, qConj, qAxis } from '../core/m.js';
import { rng } from '../core/rng.js';
import { SIGNS } from './signs.js';
import { galleries, tubesUp, steps, crownSwitch, vent, WALK } from './balconies.js';

const HALF = Math.PI / 2;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** Where the new city begins: every tower has a planted terrace at this height, level with the ring line. */
export const TERRACE = 90;

// ---- materials: functions, because the kit writes into the option objects it is given ---------------------------------

const white = (o) => ({ m: 'stucco', c: 0xe2dfd8, grime: 0.3, ...o });
const bronze = (o) => ({ m: 'galv', c: 0xb07a45, grime: 0.25, ...o });
const steel = (o) => ({ m: 'galv', c: 0xe6ebee, grime: 0.15, ...o });
const carbon = (o) => ({ m: 'paint', c: 0x24282c, grime: 0.2, ...o });
const black = (o) => ({ m: 'glass', c: PAL.black, ...o });
/** A wall with windows. style: see FACADE, wall: its material, lit: share of windows with somebody at home. */
const skin = (style, wall, c, lit, o) => ({
  m: 'facade',
  a: FACADE[style],
  e: MAT[wall],
  c,
  b: Math.round(lit * 255),
  s: style === 'curtain' ? 'glass' : 'concrete',
  ...o,
});
/** A line of light: thin, warm, and never brighter than it has to be. */
const glow = (o) => ({ m: 'emit', c: PAL.lampSoft, e: 1.6, col: false, ...o });

// ---- shapes -----------------------------------------------------------------------------------------------------------

/** Box from a to b whose local X stays as close as possible to the direction `side`: fins and struts that lean without twisting. */
function strut(k, a, b, side, w, d, o) {
  const y = vnorm(vsub(b, a)),
    c = vlerp(a, b, 0.5),
    h = vlen(vsub(b, a));
  k.box(c[0], c[1] - h / 2, c[2], w, h, d, { q: qLook(vcross(side, y), y), ...o });
}

/** Points of a smooth curve through P (Catmull-Rom), n pieces between neighbours. */
function curve(P, n) {
  const at = (i) => P[clamp(i, 0, P.length - 1)],
    out = [];
  for (let i = 0; i + 1 < P.length; i++)
    for (let j = 0; j < n; j++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)],
        t = j / n;
      out.push(
        [0, 1, 2].map(
          (m) =>
            0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t ** 3),
        ),
      );
    }
  return [...out, at(P.length - 1)];
}

/** Upright prism with rounded corners, flush all the way round, so that a wallrun carries on around the corner. */
function rounded(k, x, y, z, w, h, d, r, o) {
  const sd = k.rand();
  k.box(x, y, z, w - 2 * r, h, d, { sd, ...o });
  k.box(x, y, z, w, h, d - 2 * r, { sd, ...o });
  for (const [i, j] of CORNERS) k.cyl(x + i * (w / 2 - r), y, z + j * (d / 2 - r), r, h - 0.01, { sd, ...o });
}

/** Invisible rail standing on the line from a to b: stops a stumble, can be vaulted at a run, and the camera ignores it. */
function guard(k, a, b, h = 1, f = 0) {
  const c = vlerp(a, b, 0.5);
  k.solid(c[0], c[1], c[2], 0.05, h, vlen(vsub(b, a)), { q: qLook(vsub(b, a)), f: F.THIN | F.NOWALLRUN | f, s: 'metal' });
}

/** Local height of whatever has been built under local point p so far, or of the canal bed. Lets legs find their own length: build the roofs first. */
function footing(k, p) {
  const [x, y, z] = k.wp(...p);
  let best = -6;
  for (const c of k.colliders) {
    const cyl = c.k === 'cyl',
      top = c.p[1] + (cyl ? c.hh : c.h[1]);
    if (top <= best || top > y - 0.05 || qRot(c.q, [0, 1, 0])[1] < 0.999) continue;
    const l = qRot(qConj(c.q), [x - c.p[0], 0, z - c.p[2]]);
    if (cyl ? Math.hypot(l[0], l[2]) < c.r : Math.abs(l[0]) < c.h[0] && Math.abs(l[2]) < c.h[2]) best = top;
  }
  return best - k.wp(0, 0, 0)[1];
}

/** Hangs a sign from world/signs.js on a wall facing local +Z, w metres wide. (x, y, z): middle of its lower edge. Screens get a glow in front of them. */
function sign(k, name, x, y, z, w, { e = 1.6, pw = 0, light = 0 } = {}) {
  const s = SIGNS[name],
    h = w / s.aspect,
    t = 0.05;
  k.box(x, y, z + t / 2, w, h, t, { m: 'sign', c: 0xffffff, a: s.id, b: s.frames ?? 1, e: s.kind === 'print' ? 0 : e, pw, col: false });
  if (light) k.light(x, y + h / 2, z + 1.1, s.glow[0], light * s.lum, 9, { pw });
}

/** A young tree in the wind-shadow of a parapet: a thin stem and a loose crown of small clumps. */
function tree(k, x, y, z, h = 3.4) {
  const lean = (k.rand() - 0.5) * 0.12 * h,
    cx = x + lean,
    top = y + h * 0.62;
  k.pipe([x, y, z], [cx, top, z], 0.03 + h * 0.007, { m: 'wood', c: PAL.woodDark, col: false, lod: 1 });
  for (let i = 0; i < 6; i++) {
    const a = k.rand() * TAU,
      q = h * (i ? 0.17 : 0);
    k.bush(cx + Math.cos(a) * q, top + h * (i ? k.rand() * 0.24 - 0.04 : 0.1), z + Math.sin(a) * q, h * (i ? 0.13 + k.rand() * 0.05 : 0.2), {
      c: i % 2 ? PAL.leafDark : PAL.leaf,
      lod: 1,
    });
  }
}

// ---- supertall towers ----------------------------------------------------------------------------------------------------

export const TOWERS = ['taper', 'twist', 'cells', 'bundle', 'hollow', 'blades'];
const KINDS = {};
const LOBBY = 5.05; // one storey of windows under a deep beam

/**
 * A slender tower of the new city, 150 to 260 m. x, z: centre; w, d: footprint; top: height of the roof (the crown goes on above it).
 * At y = 90 comes the sky lobby, a covered hall with trees that can be run around (or, in `hollow`, straight through); above it the tower proper goes up.
 * All of it collides, and all of it can be climbed: galleries and ladders (balconies.js) lead from `base`, the height of the roof next door, up to the switch
 * for the light in the crown. breeze: 1 or -1, on which end of its side the warm air rises. door: { side: 'n' 'e' 's' 'w', gap, u } puts a gangway to that roof, gap metres away; first: the face of the first ladder.
 */
export function supertall(
  k,
  {
    x = 0,
    z = 0,
    w = 24,
    d = 24,
    top = 200,
    kind = 'taper',
    seed = 1,
    yaw = 0,
    lit = 0.1,
    pw = 1,
    base = 52,
    door = null,
    first = 0,
    swing = 0,
    breeze = 1,
    free = [],
    name = null,
  } = {},
) {
  const t = { k, r: rng(seed * 7919 + 13), w, d, top, lit, pw, base, first, swing, free, door, breeze, name: name ?? `${k.district} tower` };
  k.at([x, 0, z], yaw, () => {
    KINDS[kind](t);
    const [cx, , cz] = k.wp(0, 0, 0);
    Object.assign(k.crowns.at(-1), { x: cx, z: cz });
    if (!door) return;
    const f = 'senw'.indexOf(door.side),
      depth = (f & 1 ? w : d) / 2,
      u = door.u ?? 0; // from the roof next door onto the lowest gallery
    k.at([0, 0, 0], f * HALF, () => {
      if (door.gap > 2) gangway(k, [u, (door.y ?? base) + 0.03, depth + door.gap + 0.5], [u, base + 0.03, depth + WALK - 0.25], { w: 1.8, pw: 0 });
      k.light(u, base + 2.6, depth + 1.6, PAL.lampSoft, 1.1, 11, { pw: 0, halo: 1 });
      k.box(u, base + 2.5, depth + 0.12, 0.6, 0.12, 0.2, glow({ e: 5, col: false }));
    });
  });
  k.roofs.push({ x, z, w, d, yaw, top: TERRACE, name: `${k.district}-${kind}-${seed}`, district: k.district });
}

const SIDES = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];
const block = (k, y, W, h, D, R, o) => (R ? rounded(k, 0, y, 0, W, h, D, R, o) : k.box(0, y, 0, W, h, D, o));

/** Water to terrace. body: options of the wall, R: corner radius, trim: material of the two ledges. */
function shaft({ k, r, w, d }, body, { R = 0, trim = bronze } = {}) {
  block(k, -6, w, TERRACE + 6, d, R, body);
  block(k, -6, w + 1.2, 10.8 + r() * 2.5, d + 1.2, R, { m: 'concrete', c: 0x8b9094, grime: 1 });
  r();
  r();
  block(k, TERRACE - 0.3, w + 0.7, 0.42, d + 0.7, R && R + 0.35, trim({ wet: 0.5 }));
  block(k, TERRACE + 0.12, w - 0.3, 0.02, d - 0.3, R && R - 0.15, { m: 'paver', c: PAL.pale, wet: 0.6, col: false });
}

/** The galleries of a tower: on its shaft up to the terrace, then on whatever upper(y) says stands there, up to the roof, where the switch is. */
/** Two columns of rising air on one side of a tower: from the lowest gallery to the terrace, and from there some way up. The last part is for the hands. */
function warmAir(k, { w, d, base, first, door, free, breeze }, upper) {
  const T = TERRACE + 0.12,
    taken = [first % 4, 'senw'.indexOf(door?.side ?? 's'), ...free.map(([, f]) => f)],
    f = [2, 3, 1, 0].map((q) => (first + q) % 4).find((q) => !taken.includes(q)) ?? (first + 2) % 4,
    u = Math.min((f & 1 ? d : w) / 2 - 2.4, 5) * breeze;
  vent(k, { W: w, D: d, out: 0 }, base, f, u, TERRACE - base + 3.4);
  if (upper) vent(k, { W: w, D: d, out: Math.max(0.35, upper(T + 6).out) }, T, f, -u, 44);
  return { f, u };
}

function climbable({ k, w, d, base, first, pw, name, free, door, breeze }, top, upper, { stops = null, face = null, high = 1.05, crown = 8 } = {}) {
  const T = TERRACE + 0.12,
    ys = [...steps(base, T), ...(stops ?? steps(T, top)).slice(1)],
    at = (y) => (y < T - 0.01 ? { W: w, D: d, out: 0 } : y < T + 0.01 ? { W: w, D: d, out: Math.max(0.35, upper(T + 6).out) } : upper(y));
  const column = warmAir(k, { w, d, base, first, door, free, breeze }, upper);
  galleries(k, { ys, at, first, pw, free, column });
  gild(k, at(top), top, crown);
  crownSwitch(k, at(top), top, face ?? (first + ys.length + 1) % 4, name, high);
}

/** The sky lobby: a glass hall behind a covered gallery, lit from its ceiling. W, D: outline of what stands on top of it. */
function lobby({ k, r, w, d, pw }, W, D, { depth = 3.1, col = white } = {}) {
  const y = TERRACE + 0.12,
    hw = W / 2 - depth,
    hd = D / 2 - depth,
    top = TERRACE + LOBBY;
  k.box(0, y, 0, hw * 2, LOBBY - 0.12, hd * 2, skin('curtain', 'concrete', PAL.slate, 0.8, { pw }));
  for (const [i, j] of CORNERS) k.cyl(i * (W / 2 - 0.7), y, j * (D / 2 - 0.7), 0.42, LOBBY, col({ f: F.NOWALLRUN }));
  for (const [i, j] of SIDES) {
    const run = (i ? D : W) - 5,
      a = i ? HALF : 0,
      X = i * (W / 2 - depth * 0.45),
      Z = j * (D / 2 - depth * 0.45);
    k.box(X, top - 0.1, Z, run, 0.06, 0.4, glow({ e: 0.8, yaw: a, pw }));
    k.light(X, top - 1.3, Z, PAL.lampSoft, 1.7, 15, { pw });
    // a glass balustrade with a way in at the middle of each side, planters and trees next to it
    const E = [i * (w / 2 - 0.12), j * (d / 2 - 0.12)],
      half = ((i ? d : w) - 6.4) / 2;
    for (const s of [-1, 1]) {
      const at = (q) => [E[0] + (i ? 0 : s * q), E[1] + (i ? s * q : 0)],
        [bx, bz] = at(3.2 + half / 2),
        [px, pz] = at(3.2 + half * 0.55);
      k.pane(bx, y, bz, half, 1.05, 0.03, { yaw: a, f: F.THIN, o: 0.1 });
      k.box(bx, y + 1.05, bz, half, 0.04, 0.07, steel({ yaw: a, col: false, lod: 1 }));
      if (r.chance(0.55)) {
        const X1 = px - i * 0.8,
          Z1 = pz - j * 0.8;
        k.box(X1, y, Z1, 1.9, 0.55, 0.9, white({ yaw: a, lod: 1 }));
        tree(k, X1, y + 0.5, Z1, r.range(2.6, 3.6));
      }
    }
  }
}

/** Dark storeys full of machines: louvres instead of windows. */
const machines = (o) => ({ m: 'louvre', c: 0x2a2d31, grime: 0.2, ...o });
const glass = (lit, o) => skin('curtain', 'concrete', PAL.slate, lit, o);
/** The one precise seam of light. */
const seam = (pw, o) => glow({ e: 1.5, pw, ...o });

/** The colour of the crowns. Nothing else on the skyline has it, so that a lit one always means: somebody was up there. */
const GOLD = 0xffa03c;
/** A crown that glows: frosted glass with lamps behind it. It waits for somebody to climb up and throw the switch. */
const lantern = (o) => glow({ c: GOLD, e: 1.1, pw: 1, ...o });
/** What the same switch does for the storeys below: gold runs down the walls, and the rain around the roof begins to glow. W, D: outline of the top, h: how far the crown rises above it. */
function gild(k, { W, D, x = 0, z = 0, yaw = 0 }, top, h) {
  k.at([x, 0, z], yaw, () => {
    k.light(0, top + h * 0.6, 0, GOLD, 24, 34, { pw: 1, halo: 15 });
    for (const [i, j] of SIDES) {
      const out = Math.min((i ? W : D) / 2 + 3.6, 16.5); // further out it would belong to somebody else's switch
      k.light(i * out, top + 3, j * out, GOLD, 30, 34, { pw: 1, dir: [-i * 0.42, -1, -j * 0.42], cone: 104, air: 0.3 });
    }
  });
}

const beacon = (k, x, y, z, h) => {
  k.box(x, y, z, 0.32, h, 0.32, steel({ col: false }));
  k.sphere(x, y + h, z, 0.3, { m: 'emit', c: 0xff2a1a, e: 7, an: ANIM.blink });
};

/** Dark glass drawn in towards the top along a gentle curve; bronze fins follow it and go on above the roof as an open crown, cut at a slant. */
KINDS.taper = (t) => {
  const { k, w, d, top, lit, pw } = t;
  shaft(t, glass(lit));
  lobby(t, w - 1.2, d - 1.2, { col: bronze });
  const y0 = TERRACE + LOBBY,
    H = top - y0,
    n = Math.round(H / 7.6),
    a = [w - 1.2, d - 1.2],
    b = [w * 0.36, d * 0.6],
    bend = (u) => u * u * (0.6 + 0.4 * u);
  const size = (u) => [lerp(a[0], b[0], bend(u)), lerp(a[1], b[1], bend(u))],
    rise = (u) => y0 + H * u,
    knots = [0, 0.4, 0.7, 1];
  for (let i = 0; i < n; i++) {
    const [W, D] = size((i + 0.5) / n),
      dark = i === Math.round(n * 0.3) || i === Math.round(n * 0.68);
    k.box(0, rise(i / n), 0, W, H / n + 0.02, D, dark ? machines() : glass(lit));
  }
  for (const [i, s] of [
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
  ])
    for (let j = 0, m = Math.round(a[i] / 2.6); j < m; j++) {
      const q = (j + 0.5) / m - 0.5,
        at = (u, y) => {
          const S = size(u);
          return i ? [s * (S[0] / 2 + 0.1), y, q * S[1]] : [q * S[0], y, s * (S[1] / 2 + 0.1)];
        },
        cut = 8 + 10 * ((i ? s * 0.5 : q) + 0.5);
      for (let g = 0; g < 3; g++)
        strut(k, at(knots[g], rise(knots[g])), g < 2 ? at(knots[g + 1], rise(knots[g + 1])) : at(1, top + cut), i ? [0, 0, 1] : [1, 0, 0], 0.2, 0.5, {
          m: 'paint',
          c: 0xa87b4b,
          f: F.NOWALLRUN,
        });
    }
  const corner = (u) => {
    const S = size(u);
    return [S[0] / 2 + 0.16, rise(u), S[1] / 2 + 0.16];
  };
  for (let g = 0; g < 3; g++) strut(k, corner(knots[g]), corner(knots[g + 1]), [1, 0, 0], 0.42, 0.42, seam(pw));
  const [W, D] = size(1);
  k.box(0, top, 0, W - 1.6, 7, D - 1.6, lantern());
  k.light(0, top + 7.5, 0, PAL.lampSoft, 5, 26, { pw: 1 });
  beacon(k, W * 0.1, top + 7, 0, 21);
  climbable(t, top, (y) => {
    const S = size((Math.min(n - 1, Math.floor(((y - y0) / H) * n)) + 0.5) / n);
    return { W: S[0], D: S[1], out: 0.35 };
  });
};

/** Every storey is turned a little further than the one below. White floor plates draw the twist, and the light climbs one corner like a thread. */
KINDS.twist = (t) => {
  const { k, w, d, top, lit, pw } = t,
    w0 = Math.min(w, d);
  shaft(t, glass(lit), { trim: white });
  lobby(t, w0 - 2, w0 - 2);
  const y0 = TERRACE + LOBBY,
    n = Math.round((top - y0) / 3.8),
    h = (top - y0) / n,
    S = (i) => w0 - 2.4 - (4 * i) / n,
    ang = (i) => i * 0.0375;
  const at = (i, c) => {
    const [p, q] = CORNERS[c],
      e = S(i) / 2 + 0.3,
      a = ang(i);
    return [(p * Math.cos(a) + q * Math.sin(a)) * e, y0 + i * h, (-p * Math.sin(a) + q * Math.cos(a)) * e];
  };
  for (let i = 0; i < n; i++) {
    const yaw = ang(i + 0.5),
      u = i / n,
      dark = (u > 0.34 && u < 0.4) || (u > 0.72 && u < 0.78);
    k.box(0, y0 + i * h, 0, S(i), h, S(i), { ...(dark ? machines() : glass(lit)), yaw });
    k.box(0, y0 + i * h - 0.18, 0, S(i) + 1.3, 0.36, S(i) + 1.3, white({ yaw: ang(i) }));
  }
  for (let c = 0; c < 4; c++)
    for (let i = 0; i < n + 5; i += 2)
      strut(k, at(i, c), at(i + 2, c), [1, 0, 0], c ? 0.55 : 0.4, c ? 0.55 : 0.4, c ? white({ f: F.NOWALLRUN }) : seam(pw));
  for (let i = n; i <= n + 5; i += 2.4) for (let c = 0; c < 4; c++) strut(k, at(i, c), at(i, (c + 1) % 4), [0, 1, 0], 0.5, 0.5, white());
  k.box(0, top + 0.2, 0, S(n) - 5, h * 2.6, S(n) - 5, lantern({ yaw: ang(n + 1.5) }));
  climbable(t, y0 + n * h + 0.18, (y) => {
    const i = (y - y0) / h;
    return { W: S(i), D: S(i), yaw: ang(i), out: 0.66 };
  });
  k.at([0, top, 0], ang(n + 1.5), () => {
    for (const [i, j] of SIDES)
      for (let c = 0; c < 6; c++) {
        const e = (S(n) - 5) / 2 + 0.05,
          q = (c / 5 - 0.5) * 2 * e;
        k.box(i ? i * e : q, 0.2, j ? j * e : q, 0.14, h * 2.6, 0.14, white({ col: false, lod: 1 }));
      }
  });
  k.light(0, top + 3.2 * h, 0, PAL.lampSoft, 5, 24, { pw: 1 });
  beacon(k, 0, top + 2 * h, 0, 20);
};

/** White mineral composite, cast in one piece: rounded piers with deep cells of dark glass between them, soft corners, and a garden inside the last three storeys. */
KINDS.cells = (t) => {
  const { k, w, d, top, lit, pw } = t;
  shaft(t, skin('slot', 'stucco', PAL.white, lit), { R: 2.4, trim: white });
  lobby(t, w - 1, d - 1);
  const y0 = TERRACE + LOBBY,
    H = top - y0,
    W = w - 1,
    D = d - 1,
    crown = 11.4,
    nx = Math.round(W / 3.3),
    nz = Math.round(D / 3.3);
  k.box(0, y0, 0, W - 2.6, H, D - 2.6, glass(lit * 1.3));
  const pier = (x, z, i) => k.cyl(x, y0, z, i ? 1.05 : 0.5, H + crown, white({ r2: i ? 0.5 : 1.05, f: F.NOWALLRUN }));
  for (let i = 1; i < nx; i++) for (const s of [-1, 1]) pier((i / nx - 0.5) * (W - 1.6), s * (D / 2 - 1.05), 0);
  for (let i = 1; i < nz; i++) for (const s of [-1, 1]) pier(s * (W / 2 - 1.05), (i / nz - 0.5) * (D - 1.6), 1);
  for (const [i, j] of CORNERS) k.cyl(i * (W / 2 - 1.6), y0, j * (D / 2 - 1.6), 1.6, H + crown, white());
  for (let y = top + crown; y > y0 - 1; y -= 7.6)
    for (const [i, j] of SIDES) {
      const L = (i ? D : W) - 2,
        r = y > top + 8 ? 0.6 : 0.42;
      k.cyl(
        i * (W / 2 - 1),
        y - L / 2,
        j * (D / 2 - 1),
        r,
        L,
        white({ r2: 0.85, q: i ? qLook([0, -1, 0], [0, 0, 1]) : qLook([0, 1, 0], [1, 0, 0]) }),
      );
    }
  for (const [i, j] of [
    [-0.25, 0.2],
    [0.24, -0.2],
    [0.05, 0.05],
  ])
    tree(k, i * W, top, j * D, 7.5);
  k.light(0, top + 3, 0, PAL.lampSoft, 7, 28, { pw: 1 });
  k.box(0, top, 0, W - 4, 0.1, D - 4, glow({ e: 1.1, pw: 1 }));
  for (const y of [top + 3.1, top + 10.6])
    for (const [i, j] of SIDES)
      k.box(i * (W / 2 - 2.1), y, j * (D / 2 - 2.1), i ? 0.2 : W - 4.4, 0.2, i ? D - 4.4 : 0.2, lantern({ e: 3, col: false })); // tubes of light along the frame above the roof
  climbable(t, top, () => ({ W, D, out: 0.12 }));
};

/** Slim glass tubes standing close together, each one stopping at its own height. The light lives in a crease between two of them. */
KINDS.bundle = (t) => {
  const { k, r, w, d, top, lit, pw } = t;
  shaft(t, glass(lit), { R: 4, trim: steel });
  const y0 = TERRACE + 0.12,
    H = top - y0,
    R = Math.min(w, d) * 0.186,
    q = R * 1.72,
    turn = r() * TAU,
    cut = [0.94, 0.85, 0.7, 0.6, 0.44, 0.3];
  const tubes = [[0, 0, top], ...cut.map((c, i) => [Math.cos(turn + (i * TAU) / 6) * q, Math.sin(turn + (i * TAU) / 6) * q, y0 + H * c])];
  tubes.forEach(([x, z, y1], i) => {
    k.cyl(x, y0, z, R, y1 - y0, glass(lit));
    for (const f of [0.36, 0.72]) if (y0 + H * f + 8 < y1) k.cyl(x, y0 + H * f, z, R + 0.06, 7.6, machines({ col: false }));
    k.cyl(x, y1, z, R + 0.18, 0.5, steel());
    k.cyl(x, y1 - 1.5, z, R + 0.05, 0.3, glow({ e: 1.2, pw }));
    k.cyl(x, y0 + 0.05, z, R + 0.05, 0.07, glow({ e: 0.9, pw }));
    if (i) for (let j = 0; j < 2; j++) tree(k, x + (j - 0.5) * R * 0.9, y1 + 0.5, z + (k.rand() - 0.5) * R, 4);
  });
  for (const [i, j] of CORNERS) {
    const X = i * (w / 2 - 2.2),
      Z = j * (d / 2 - 2.2);
    k.light(X, y0 + 1, Z, PAL.lampSoft, 1.5, 15, { pw });
    k.cyl(X, y0, Z, 0.8, 0.5, white({ lod: 1 }));
    tree(k, X, y0 + 0.5, Z, r.range(3.2, 4.2));
  }
  const a = turn + TAU / 12,
    e = R * 1.72 * Math.cos(TAU / 12) + R * 0.72;
  k.cyl(Math.cos(a) * e, y0, Math.sin(a) * e, 0.28, H * 0.85, seam(pw));
  k.cyl(0, top + 0.5, 0, R * 0.62, 9, lantern());
  for (let i = 0; i < 12; i++) {
    const p = (i / 12) * TAU;
    k.box(Math.cos(p) * R * 0.9, top + 0.4, Math.sin(p) * R * 0.9, 0.16, 12, 0.5, steel({ yaw: -p + HALF }));
  }
  k.light(0, top + 11, 0, PAL.lampSoft, 5, 24, { pw: 1 });
  gild(k, { W: 2 * R, D: 2 * R }, top, 11);
  beacon(k, 0, top + 9.5, 0, 22);
  // the roofs of the tubes are a winding staircase: each one is the way to the next
  const column = warmAir(k, t, null);
  galleries(k, { ys: steps(t.base, y0), at: (y) => ({ W: w, D: d, out: y > y0 - 0.01 ? 0.35 : 0 }), first: t.first, pw, column });
  tubesUp(k, {
    R,
    from: y0,
    tubes: tubes.map(([x, z, y]) => ({ x, z, top: y + 0.5 })).sort((p, q) => p.top - q.top),
    pw,
    name: t.name,
    swing: t.swing,
  });
};

/** Blocks of fifteen storeys with a storey of nothing but wind between them. In the last one hangs the mass that keeps the tower still. */
KINDS.hollow = (t) => {
  const { k, w, d, top, lit, pw } = t,
    wall = (o) => ({ m: 'stone', c: PAL.none, ...o });
  shaft(t, skin('office', 'stone', PAL.none, lit), { trim: carbon });
  const m = Math.max(2, Math.round((top - TERRACE) / 45)),
    last = 13,
    gap = 7.4,
    h = (top - last - TERRACE - gap * m) / m;
  for (let i = 0; i <= m; i++) {
    const y = TERRACE + 0.12 + i * (h + gap),
      g = i === m ? last - 0.12 : gap;
    k.box(0, y, 0, w - 0.4, 0.04, d - 0.4, { m: 'paver', c: PAL.pale, wet: 0.5, col: false, lod: i ? 1 : 0 });
    for (const [p, q] of CORNERS) k.box(p * (w / 2 - 0.9), y, q * (d / 2 - 0.9), 1.8, g, 1.8, wall());
    for (const [p, q] of SIDES)
      for (const s of [-1, 1])
        k.box(p ? p * (w / 2 - 0.6) : (s * w) / 6, y, p ? (s * d) / 6 : q * (d / 2 - 0.6), p ? 1.2 : 0.8, g, p ? 0.8 : 1.2, wall());
    k.box(0, y + g - 0.1, 0, w - 2.6, 0.1, d - 2.6, white({ col: false }));
    for (const q of [-0.3, 0.3]) {
      k.box(0, y + g - 0.16, d * q, w - 5, 0.07, 0.7, glow({ e: 1.2, pw }));
      k.light(0, y + g - 2.4, d * q, PAL.lampSoft, 3, 22, { pw });
    }
    if (i === m) break;
    k.box(0, y, 0, 5, g, 5, wall());
    k.box(0, y, 0, 2, 2.6, 5.1, steel({ col: false, lod: 1 }));
    k.box(0, y + 2.7, 0, 2.2, 0.08, 5.2, glow({ lod: 1, pw }));
    k.box(0, y + g, 0, w, h, d, skin('office', 'stone', PAL.none, lit));
    for (const s of [-1, 1]) k.box(0, y + g + 0.6, s * (d / 2 + 0.04), 0.42, h - 1.2, 0.1, seam(pw));
  }
  k.box(0, top, 0, w + 0.8, 0.9, d + 0.8, wall());
  for (const [p, q] of SIDES)
    for (let i = 1; i < 12; i++) {
      const u = (i / 12 - 0.5) * ((p ? d : w) - 3.6);
      k.cyl(p ? p * (w / 2 - 0.6) : u, top - last + 0.16, p ? u : q * (d / 2 - 0.6), 0.045, last - 0.3, lantern({ e: 3.4, col: false })); // the strings of the harp
    }
  k.sphere(0, top - 6.4, 0, 3.1, bronze({ col: true }));
  k.cyl(0, top - 8.0, 0, 3.4, 0.35, bronze({ col: false }));
  k.cyl(0, top - 9.8, 0, 2.4, 0.2, glow({ e: 3, pw }));
  k.light(0, top - 10.4, 0, PAL.lampWarm, 3, 14, { pw });
  for (const [p, q] of CORNERS) k.beam([p * 1.7, top - 4.6, q * 1.7], [p * 4.2, top, q * 4.2], 0.12, 0.12, steel());
  const floors = Array.from({ length: m + 1 }, (_, i) => TERRACE + 0.12 + i * (h + gap)); // every open storey is a stop
  climbable(t, top + 0.9, () => ({ W: w, D: d, out: 0.42 }), {
    stops: [...floors.flatMap((y, i) => (i < m ? steps(y, floors[i + 1]).slice(0, -1) : [y])), top + 0.9],
  });
  beacon(k, -w * 0.3, top + 0.9, -d * 0.3, 20);
  k.box(-w * 0.3 + 1.4, top + 0.9, -d * 0.3, 0.2, 12, 0.2, steel({ col: false }));
};

/** Two thin blades with nothing between them but light. */
KINDS.blades = (t) => {
  const { k, w, d, top, lit, pw } = t;
  shaft(t, glass(lit), { trim: white });
  lobby(t, w - 1, d - 1);
  const y0 = TERRACE + LOBBY,
    H = top - y0,
    g = 2.6,
    B = (w - 1 - g) / 2 - 0.4,
    n = Math.round(H / 7.6);
  for (const s of [-1, 1]) {
    const h = s < 0 ? H : H * 0.84,
      x = (s * (g + B)) / 2,
      D = (u) => d - 1 - 7 * u * u,
      edge = (u, q) => [s * (g / 2 + B + 0.2), y0 + h * u, q * (D(u) / 2 + 0.3)];
    for (let i = 0; i < n; i++)
      k.box(x, y0 + (h * i) / n, 0, B, h / n + 0.02, D((i + 0.5) / n), i === Math.round(n * 0.45) ? machines() : glass(lit));
    k.box(s * (g / 2 + B + 0.2), y0, 0, 0.4, h + 5, D(1), skin('slot', 'stucco', PAL.white, lit * 0.6));
    for (const q of [-1, 0, 1]) tree(k, x, y0 + h, q * 4.5, 4.5);
    k.light(x, y0 + h + 1, 2, PAL.lampSoft, 2.4, 16, { pw });
    for (const q of [-1, 1])
      for (let i = 0; i < 4; i++) strut(k, edge(i / 4, q), edge((i + 1) / 4 + (i === 3 ? 5 / h : 0), q), [1, 0, 0], 0.4, 0.9, white());
  }
  k.box(0, y0, 0, g + 0.2, H * 0.84, d - 9.5, black());
  for (const q of [-1, 1]) k.box(0, y0, q * (d / 2 - 4.6), 0.5, H * 0.9, 0.2, seam(pw, { e: 2 }));
  for (const s of [-1, 1]) k.box(s * (g / 2 + B + 0.2), y0 + (s < 0 ? H : H * 0.84) + 5, 0, 0.56, 0.22, d - 8, lantern({ e: 3, col: false })); // a line of light along the back of each sister
  beacon(k, -(g + B) / 2, top, 0, 25);
  const low = y0 + H * 0.84,
    deep = (u) => d - 1 - 7 * u * u + 0.6,
    both = { W: g + 2 * B + 0.8 };
  climbable(
    t,
    top,
    (y) =>
      y < low + 0.01 ? { ...both, D: deep((y - y0) / (H * 0.84)), out: 0.5 } : { x: -(g + B) / 2 - 0.1, W: B + 0.6, D: deep((y - y0) / H), out: 0.5 },
    { stops: [...steps(TERRACE + 0.12, low), ...steps(low, top).slice(1)] },
  );
};

/**
 * The same silhouettes in 6 to 14 instances for the distant skyline, out of reach: no lamps, no colliders, no detail. The options are those of supertall().
 * Their light does not wait for a lantern: somewhere out there the city never went dark.
 */
export function supertallFar(k, { x = 0, z = 0, w = 24, d = 24, top = 200, kind = 'taper', yaw = 0, lit = 0.12, pw = 0 } = {}) {
  const y0 = TERRACE + 1.3,
    H = top - y0,
    off = (o) => ({ ...o, col: false }),
    line = (o) => glow({ e: 1.3, pw, ...o });
  const far = (o) => glow({ c: PAL.lampWarm, e: 0.22, pw: 1, ...o }); // nobody can get there: quieter than the crowns that can be won
  k.at([x, 0, z], yaw, () => {
    const pale = kind === 'cells' || kind === 'hollow',
      body = () => off(pale ? skin(kind === 'cells' ? 'slot' : 'office', 'stucco', PAL.white, lit) : glass(lit));
    k.box(0, -6, 0, w, TERRACE + 6, d, body());
    if (kind !== 'bundle') k.box(0, TERRACE, 0, w - 1.6, 1.3, d - 1.6, line({ e: 0.8 }));
    if (kind === 'taper') {
      const bend = (u) => u * u * (0.6 + 0.4 * u),
        W = (u) => lerp(w - 1.2, w * 0.36, bend(u)),
        D = (u) => lerp(d - 1.2, d * 0.6, bend(u));
      for (let i = 0; i < 5; i++) k.box(0, y0 + (H * i) / 5, 0, W((i + 0.5) / 5), H / 5, D((i + 0.5) / 5), body());
      k.box(0, top, 0, W(1), 12, D(1), off(bronze()));
      k.box(0, top, 0, W(1) + 0.3, 5, D(1) + 0.3, far());
      strut(k, [W(0) / 2, y0, D(0) / 2], [W(0.6) / 2, y0 + H * 0.6, D(0.6) / 2], [1, 0, 0], 0.8, 0.8, line());
      strut(k, [W(0.6) / 2, y0 + H * 0.6, D(0.6) / 2], [W(1) / 2, top, D(1) / 2], [1, 0, 0], 0.8, 0.8, line());
    } else if (kind === 'twist') {
      const turn = (H / 3.8) * 0.0375,
        S = (u) => Math.min(w, d) - 2.4 - 4 * u,
        at = (u) => {
          const e = S(u) / Math.SQRT2 + 0.4,
            a = Math.PI / 4 - turn * u;
          return [Math.cos(a) * e, y0 + H * u, Math.sin(a) * e];
        };
      for (let i = 0; i < 7; i++) k.box(0, y0 + (H * i) / 7, 0, S(i / 7), H / 7, S(i / 7), { ...body(), yaw: (turn * (i + 0.5)) / 7 });
      for (let i = 0; i < 3; i++) strut(k, at(i / 3), at((i + 1) / 3), [1, 0, 0], 0.8, 0.8, line());
      k.box(0, top, 0, S(1) - 5, 9, S(1) - 5, far({ pw, e: 0.12, yaw: turn }));
    } else if (kind === 'cells') {
      k.box(0, y0, 0, w - 1, H, d - 1, body());
      k.box(0, top, 0, w - 3, 8, d - 3, far({ pw, e: 0.09 }));
      for (const [i, j] of CORNERS) k.cyl(i * (w / 2 - 2.1), y0, j * (d / 2 - 2.1), 1.6, H + 11.4, off(white()));
      k.box(0, top + 10.4, 0, w - 1.6, 1.2, d - 1.6, off(white()));
    } else if (kind === 'bundle') {
      const R = Math.min(w, d) * 0.186;
      [
        [0, 0, 1],
        [1, 0, 0.94],
        [0.5, 0.87, 0.7],
        [-0.5, -0.87, 0.6],
        [-1, 0, 0.44],
      ].forEach(([p, q, c]) => k.cyl(p * R * 1.72, TERRACE, q * R * 1.72, R, (top - TERRACE) * c, body()));
      k.cyl(0, top, 0, R * 0.62, 10, far());
      k.cyl(R * 1.72, TERRACE + (top - TERRACE) * 0.94, 0, R + 0.2, 0.9, line());
      k.cyl(R * 0.86, TERRACE + (top - TERRACE) * 0.7, R * 1.5, R + 0.2, 0.9, line());
    } else if (kind === 'hollow') {
      const m = Math.max(2, Math.round((top - TERRACE) / 45)),
        h = (top - TERRACE - 13 - 7.4 * m) / m;
      for (let i = 0; i < m; i++) {
        const y = TERRACE + 7.4 + i * (h + 7.4);
        k.box(0, y, 0, w, h, d, body());
        k.box(0, y + h, 0, 6, 7.4, 6, off({ m: 'stone' }));
        k.box(0, y + h + 0.2, 0, w - 5, 0.5, d - 5, line({ e: 0.6 }));
      }
      for (const [i, j] of CORNERS) k.box(i * (w / 2 - 1), TERRACE, j * (d / 2 - 1), 1.8, top - TERRACE, 1.8, off({ m: 'stone' }));
      k.box(0, top, 0, w + 0.8, 1.2, d + 0.8, off({ m: 'stone' }));
      k.sphere(0, top - 6.4, 0, 3.1, off(bronze()));
    } else {
      const B = (w - 3.6) / 2 - 0.4;
      for (const s of [-1, 1]) {
        const h = s < 0 ? H : H * 0.84;
        for (const i of [0, 1]) k.box(s * (B / 2 + 1.3), y0 + (h * i) / 2, 0, B, h / 2, d - 1 - i * 3, body());
        k.box(s * (B + 1.6), y0, 0, 0.8, h + 5, d - 6, off(white()));
      }
      k.box(0, y0, 0, 1, H * 0.9, d - 9, line());
    }
    k.sphere(0, top + 24, 0, 0.5, { m: 'emit', c: 0xff2a1a, e: 7, an: ANIM.blink });
  });
}

// ---- the ring line ---------------------------------------------------------------------------------------------------------

/** The maglev: a rounded rectangle over the flooded streets between the districts. y is the top of the deck. */
const RING = { x0: -113, x1: 113, z0: -95, z1: 115, r: 34, y: 92 };

/**
 * The exact centre line at deck height: {length, at(s) -> {p: [x, y, z], dir: [x, y, z]}}, s in metres, any number (it wraps).
 * s = 0 is the middle of the station at (113, 0); s grows northwards from there, which is anticlockwise seen from above.
 */
export function ringPath() {
  const { x0, x1, z0, z1, r, y } = RING,
    pieces = [];
  let p = [x1, 0],
    h = 0,
    length = 0; // h: heading, 0 = north, growing to the left like the player's yaw
  const fwd = (a) => [-Math.sin(a), -Math.cos(a)],
    left = (a) => [-Math.cos(a), Math.sin(a)];
  const add = (len, turn) => {
    pieces.push({ s: length, len, p, h, turn });
    length += len;
    const e = turn ? left(h + HALF) : fwd(h);
    p = turn ? [p[0] + (left(h)[0] - e[0]) * r, p[1] + (left(h)[1] - e[1]) * r] : [p[0] + e[0] * len, p[1] + e[1] * len];
    if (turn) h += HALF;
  };
  const long = x1 - x0 - 2 * r,
    deep = z1 - z0 - 2 * r,
    arc = HALF * r;
  add(-z0 - r);
  add(arc, 1);
  add(long);
  add(arc, 1);
  add(deep);
  add(arc, 1);
  add(long);
  add(arc, 1);
  add(z1 - r);
  return {
    length,
    at(s) {
      s = ((s % length) + length) % length;
      const q = pieces.findLast((o) => o.s <= s),
        t = s - q.s,
        a = q.turn ? q.h + t / r : q.h,
        d = fwd(a),
        l0 = left(q.h),
        l1 = left(a);
      return {
        p: q.turn ? [q.p[0] + (l0[0] - l1[0]) * r, y, q.p[1] + (l0[1] - l1[1]) * r] : [q.p[0] + d[0] * t, y, q.p[1] + d[1] * t],
        dir: [d[0], 0, d[1]],
      };
    },
  };
}

/** Where the pylons stand: [x, z, mast]. At the ends of the bends and between the gates, never within 14 m of one. Masts carry the wide openings on cables. */
const PYLONS = [
  [113, -61, 1],
  [79, -95, 1],
  [39.5, -95],
  [0, -95],
  [-39.5, -95],
  [-79, -95, 1],
  [-113, -61, 1],
  [-113, -20],
  [-113, 20],
  [-113, 81, 1],
  [-79, 115, 1],
  [-38, 115],
  [12, 115, 1],
  [79, 115, 1],
  [113, 81, 1],
];
const STATION_PYLONS = [-20, 20];

/** Slender box girder with a hull like a boat, seen mostly from below: light in the shadow gap under its edge, a guide slot of light on top. Local Z runs along the track, +X points to the middle of the city. */
function girder(k, len, i) {
  const y = i % 2 ? 0 : -0.004; // neighbours overlap a little in the bends; half a step apart they do not flicker
  k.box(0, y - 0.34, 0, 3.2, 0.34, len, { m: 'panel', c: PAL.white, wet: 0.6, grime: 0.2 });
  for (const s of [-1, 1]) {
    k.box(s * 1.075, y - 1.68, 0, 0.1, 1.5, len, white({ roll: -s * 0.612, col: false }));
    k.box(s * 1.42, y - 0.52, 0, 0.1, 0.18, len, glow({ c: PAL.lampNeutral, e: 0.7 }));
    k.box(s * 1.5, y, 0, 0.16, 0.13, len, steel());
    k.box(s * 0.2, y, 0, 0.075, 0.022, len, glow({ c: PAL.lampNeutral, e: 1 }));
  }
  k.box(0, y - 1.6, 0, 1.34, 0.12, len, white({ col: false }));
  k.solid(0, y - 1.6, 0, 1.9, 1.3, len, { s: 'metal' });
  k.box(0, y, 0, 0.62, 0.012, len, carbon({ col: false, wet: 0.8 }));
}

/** Service walkway on the inner side, a step below the deck: safe from passing trains, with a light in the handrail. */
function walkway(k, len) {
  k.box(2.24, -0.8, 0, 0.96, 0.05, len, { m: 'grate' });
  k.box(1.7, -0.72, 0, 0.06, 0.1, len, steel({ col: false, lod: 1 }));
  k.box(2.7, 0.2, 0, 0.07, 0.05, len, carbon({ f: F.THIN }));
  k.box(2.66, 0.13, 0, 0.05, 0.07, len, glow({ e: 0.6 }));
  k.solid(2.7, -0.75, 0, 0.04, 0.95, len, { f: F.THIN | F.NOWALLRUN, s: 'metal' });
  const n = Math.max(1, Math.round(len / 2.2));
  for (let j = 0; j < n; j++) k.box(2.7, -0.8, ((j + 0.5) / n - 0.5) * len, 0.03, 1, 0.05, carbon({ col: false, lod: 2 }));
  k.box(1.9, -0.98, 0, 1.6, 0.18, 0.12, steel({ col: false, lod: 1 }));
}

/**
 * Y-shaped pylon standing in the canal. mast: the arms go on past the track and close above it, and cables fan out to the deck.
 * At the station the fork sits higher, because the stair winds around the stem, and the outer arm reaches out to carry the platform.
 */
function pylon(k, mast, platform) {
  const deck = RING.y,
    w = (o) => white({ grime: 0.45, ...o });
  k.cyl(0, -6, 0, 2.6, 8.4, { m: 'concrete', c: 0x8b9094, grime: 1, r2: 3.4 });
  k.cyl(0, 2.4, 0, 2.7, 0.3, { m: 'rubber', c: PAL.black, r2: 3.5, col: false, lod: 1 });
  for (const s of [-1, 1]) k.sphere(s * 1.8, 2.95, 0, 0.12, { m: 'emit', c: s < 0 ? 0xff3a22 : 0x8fffc0, e: 5, an: ANIM.blink, sd: 0.2, lod: 1 });
  k.cyl(0, 2, 0, 1.05, 40, w({ r2: 1.65 }));
  k.cyl(0, 42, 0, 0.92, platform ? 42.5 : 34, w({ r2: 1.45 }));
  k.cyl(0, 41.7, 0, 1.12, 0.5, steel({ r2: 1.72, col: false, lod: 1 }));
  for (const s of [-1, 1]) {
    const fork = platform
        ? [
            [0, 82],
            [0.8, 86],
            [2.1, 89.2],
          ]
        : [
            [0, 73],
            [0.9, 80.6],
            [2.15, 86.6],
          ],
      reach = platform && s < 0;
    const P = curve(
      (reach
        ? [
            [0, 82],
            [1.6, 87],
            [3.6, 90],
            [5.8, 92.4],
          ]
        : [
            ...fork,
            [3.1, 91.4],
            ...(mast
              ? [
                  [3.25, 97],
                  [2.1, 106],
                  [0, 115],
                ]
              : [[3.3, 93.4]]),
          ]
      ).map(([x, y]) => [s * x, y, 0]),
      3,
    );
    for (let i = 0; i + 1 < P.length; i++) {
      const r = lerp(0.62, 0.32, Math.min(1, i / 12)),
        up = vnorm(vsub(P[i + 1], P[i])),
        lap = 0.12;
      strut(
        k,
        P[i],
        vadd(
          P[i + 1],
          up.map((v) => v * lap),
        ),
        [1, 0, 0],
        r * 1.5,
        r * 2.6,
        w({ f: F.NOWALLRUN }),
      );
    }
    k.anchor(s * 3.2, 90.9, 0);
  }
  k.box(0, deck - 2.0, 0, 5.2, 0.42, 0.9, w());
  k.box(0, deck - 1.62, 0, 1.2, 0.2, 1.3, carbon({ col: false, lod: 1 }));
  if (mast) {
    strut(k, [0, 113, 0], [0, 127, 0], [1, 0, 0], 0.4, 0.6, w({ col: false }));
    k.box(0, 114, 0.32, 0.12, 12, 0.05, glow({ e: 1.5 }));
    k.sphere(0, 127.2, 0, 0.22, { m: 'emit', c: 0xff2a1a, e: 7, an: ANIM.blink });
    k.light(0, deck - 0.4, 0, PAL.lampSoft, 2.2, 24, { dir: [0, 1, 0], cone: 100, halo: 0 });
  }
}

/** Cables from a mast at world point m to the deck: from[] are distances along the track, side: which edges they hold (1 = inner, -1 = outer). */
function stays(k, path, s0, from, sides) {
  const top = path.at(s0).p;
  for (const d of from)
    for (const e of sides) {
      const { p, dir } = path.at(s0 + d),
        y = RING.y - (e > 0 ? 1.12 : 0.5),
        at = (q, h = y) => [p[0] + e * dir[2] * q, h, p[2] - e * dir[0] * q];
      k.beam(at(3), [top[0], 114.5 + Math.abs(d) * 0.2, top[2]], 0.08, 0.08, { m: 'paint', c: 0x3a3f44, col: false, lod: 0 });
      k.beam(at(1.2), at(3.1), 0.14, 0.26, steel({ lod: 1 }));
    }
}

/**
 * The static part of the maglev: deck, pylons, cables and the station. The track is a long flat run at y = 92 with a walkway beside it (y = 91.2) where
 * trains cannot hurt you; both can be reached from a roof with the tether (hooks under every pylon head) and, on foot, by the stair of the station.
 * stair: height of the stair's lowest landing, next to the pylon at (113, 20).
 */
export function ringLine(k, { stair = 60 } = {}) {
  const path = ringPath(),
    arc = HALF * RING.r,
    n = [];
  // straights in lengths of up to 24 m, bends in twelve short chords
  let s = 0;
  for (const [len, bend] of [[61], [arc, 1], [158], [arc, 1], [142], [arc, 1], [158], [arc, 1], [81]]) {
    const m = bend ? 12 : Math.ceil(len / 24);
    for (let i = 0; i < m; i++) n.push([s + (len * (i + 0.5)) / m, len / m + (bend ? 0.24 : 0)]);
    s += len;
  }
  n.forEach(([c, len], i) => {
    const { p, dir } = path.at(c),
      yaw = Math.atan2(dir[0], dir[2]);
    k.at(p, yaw, () => {
      girder(k, len, i);
      walkway(k, len);
      for (let z = -len / 2 + 6; z < len / 2; z += 12) k.box(0, 0.002, z, 3.0, 0.004, 0.05, carbon({ col: false, lod: 2 }));
    });
  });
  for (let q = 9; q < path.length; q += 18) {
    const { p, dir } = path.at(q);
    k.light(p[0] + dir[2] * 2.5, p[1] - 0.2, p[2] - dir[0] * 2.5, PAL.lampSoft, 0.14, 5.5, { shadow: false });
  }
  const along = (x, z) => {
    let best = 0,
      bd = 1e9;
    for (let q = 0; q < path.length; q += 0.5) {
      const { p } = path.at(q),
        d = Math.hypot(p[0] - x, p[2] - z);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    return best;
  };
  for (const [x, z, mast] of PYLONS) {
    const q = along(x, z),
      { p, dir } = path.at(q);
    k.at([p[0], 0, p[2]], Math.atan2(dir[0], dir[2]), () => pylon(k, mast));
    if (mast)
      for (const f of [-1, 1]) {
        const bend = Math.abs(path.at(q + f * 8).dir[0] * dir[2] - path.at(q + f * 8).dir[2] * dir[0]) > 0.05;
        stays(
          k,
          path,
          q,
          [8, 14, 20, 26, ...(bend ? [] : [32])].map((d) => d * f),
          bend ? [1] : [-1, 1],
        );
      }
  }
  station(k, stair);
}

/** Bench: wooden slats on a white cantilever. Vault height, or a step up. Faces local -X. */
function bench(k, x, y, z, len = 2.6) {
  k.box(x + 0.12, y, z, 0.12, 0.38, len * 0.8, white({ col: false, lod: 1 }));
  k.solid(x, y, z, 0.5, 0.46, len, { s: 'wood' });
  for (let i = 0; i < 4; i++) k.box(x - 0.18 + i * 0.125, y + 0.4, z, 0.1, 0.05, len, { m: 'wood', c: PAL.warmTint, turn: true, col: false, lod: 1 });
  k.box(x, y + 0.36, z, 0.05, 0.03, len * 0.8, glow({ e: 1.2, lod: 1 }));
}

/** Flight of steps from a (low) to b (high), straight along Z: a ramp to the feet, treads to the eye, a light under the handrail on one side. */
function flight(k, a, b, w, side) {
  const n = Math.round((b[1] - a[1]) / 0.19);
  k.ramp(a, b, w, 0.1, { m: 'grate' });
  for (const s of [-1, 1]) {
    const at = (p, y) => [a[0] + (s * w) / 2, p[1] + y, p[2]];
    k.beam(at(a, 0), at(b, 0), 0.05, 0.34, carbon());
    k.beam(at(a, 1), at(b, 1), 0.05, 0.05, carbon({ lod: 1 }));
    guard(k, at(a, 0), at(b, 0));
    for (let i = 0; i <= 3; i++) k.beam(at(vlerp(a, b, i / 3), 0), at(vlerp(a, b, i / 3), 1), 0.03, 0.03, carbon({ lod: 2 }));
    if (s === side) k.beam(at(a, 0.94), at(b, 0.94), 0.06, 0.05, glow({ e: 0.7 }));
  }
  for (let i = 0; i < n; i++) {
    const p = vlerp(a, b, (i + 0.5) / n);
    k.box(p[0], p[1] + 0.02, p[2], w, 0.03, 0.27, steel({ col: false, lod: 2 }));
  }
}

/**
 * The station over the cisterns: platform at y = 93 under a glass vault that also covers the track. Three wide gaps in its back wall are landing spots for the
 * tether (hooks below the edge). On foot: up the stair that winds around the pylon at (113, 20), then the long flight that rises through the platform floor.
 */
function station(k, stair) {
  k.at([RING.x1, RING.y, 0], 0, () => {
    const L = 41.2,
      bays = 10,
      bay = L / bays,
      Z = (i) => (i / bays - 0.5) * L,
      open = [2, 4, 5, 7],
      floor = 1.0;
    for (const z of STATION_PYLONS) k.at([0, -RING.y, z], Math.PI, () => pylon(k, false, true));
    // platform, in four pieces around the stairwell
    for (const [x0, x1, z0, z1] of [
      [1.76, 3.1, -L / 2, L / 2],
      [4.6, 6.9, -L / 2, L / 2],
      [3.1, 4.6, -L / 2, 3.5],
      [3.1, 4.6, 7.6, L / 2],
    ])
      k.box((x0 + x1) / 2, floor - 0.36, (z0 + z1) / 2, x1 - x0, 0.36, z1 - z0, { m: 'paver', c: PAL.white, wet: 0.2, grime: 0.2 });
    k.box(4.33, floor - 0.62, 0, 5.0, 0.26, L, white({ col: false, lod: 0 }));
    k.box(2.05, floor, 0, 0.42, 0.012, L, { m: 'walltile', c: PAL.yellow, col: false, lod: 1 });
    k.box(1.78, floor - 0.06, 0, 0.05, 0.07, L, glow({ c: PAL.lampNeutral, e: 1.4 }));
    k.box(6.93, floor - 0.2, 0, 0.05, 0.1, L, glow({ e: 1.3 }));
    // the vault
    const arc = Array.from({ length: 11 }, (_, i) => {
      const a = (Math.PI * i) / 10;
      return [2 + 4.9 * Math.cos(a), floor + 8.2 * Math.sin(a) ** 0.8, 0];
    });
    arc.push([-2.9, -0.5, 0]);
    for (let i = 0; i <= bays; i++)
      for (let j = 0; j < arc.length - 1; j++)
        strut(
          k,
          [arc[j][0], arc[j][1], Z(i)],
          [arc[j + 1][0], arc[j + 1][1], Z(i)],
          [0, 0, 1],
          i % bays ? 0.16 : 0.3,
          i % bays ? 0.34 : 0.5,
          white({ f: F.NOWALLRUN, lod: i % 2 ? 1 : 0 }),
        );
    const sheet = (a, b, z, len) => {
      const d = vsub(b, a),
        l = vlen(d),
        c = vlerp(a, b, 0.5),
        steep = Math.abs(d[1]) > 0.8 * l,
        o = { o: 0.1, f: Math.abs(d[1]) > 0.25 * l ? F.SLIDE : 0 };
      // the rain map only sees panes that lie flat in their own frame, but drops run down the others better
      if (steep) k.pane(c[0], c[1] - l / 2, z, len, l, 0.05, { ...o, q: qLook([-d[1], d[0], 0], d) });
      else k.pane(c[0], c[1] - 0.025, z, len, 0.05, l, { ...o, q: qLook(d, [-d[1], d[0], 0]) });
    };
    for (let j = 0; j < 10; j++)
      if (j > 1) sheet(arc[j], arc[j + 1], 0, L);
      else for (let i = 0; i < bays; i++) if (!open.includes(i)) sheet(arc[j], arc[j + 1], Z(i + 0.5), bay);
    for (const j of [2, 4, 6, 8]) k.pipe([arc[j][0], arc[j][1], -L / 2], [arc[j][0], arc[j][1], L / 2], 0.05, steel({ col: false, lod: 1 }));
    // back wall in white subway tile with a teal band, as in the stations that drowned
    for (let i = 0; i < bays; i++)
      if (!open.includes(i)) {
        k.box(6.7, floor, Z(i + 0.5), 0.2, 1.15, bay, { m: 'walltile', c: PAL.white, grime: 0.2 });
        k.box(6.7, floor + 0.72, Z(i + 0.5), 0.215, 0.16, bay, { m: 'walltile', c: PAL.teal, col: false, lod: 1 });
      }
    // light: two lines under the crown, lamps along them
    for (const j of [4, 6]) k.box(arc[j][0], arc[j][1] - 0.32, 0, 0.14, 0.05, L - 1, glow({ e: 1.5 }));
    for (let i = 0; i < 5; i++) k.light(3.2, 6.2, (i - 2) * 8.2, PAL.lampSoft, 1.5, 16);
    for (const z of [-15.4, -5.7, 5.7, 15.4]) bench(k, 6.15, floor, z);
    // line map: the ring, its stops, and where you are; departures above the platform; the emblem at both ends
    k.at([5.4, floor, -10.4], 0, () => {
      k.box(0, 0, 0, 1.9, 2.5, 0.1, carbon());
      for (const s of [-1, 1]) lineMap(k, s);
    });
    for (const [z, name] of [
      [-7, 'loopBoard'],
      [11.5, 'loopBoard'],
      [1.4, 'loopName'],
    ]) {
      k.box(3.4, 5.1, z, 3.9, name === 'loopName' ? 0.9 : 1.24, 0.12, carbon({ col: false }));
      for (const s of [-1, 1]) {
        k.beam([3.4 + s * 1.6, 5.9, z], [3.4 + s * 1.6, 8.7, z], 0.03, 0.03, carbon({ lod: 1 }));
        k.at([3.4, 0, z], s < 0 ? Math.PI : 0, () => sign(k, name, 0, 5.18, 0.05, 3.7));
      }
    }
    k.at([6.93, 0, 0], HALF, () => sign(k, 'loopName', 0, floor - 0.95, 0.02, 4.6));
    for (const s of [-1, 1]) {
      k.ring(4.6, 7.0, s * (L / 2 + 0.12), 0.75, { m: 'emit', c: PAL.lampNeutral, e: 1.8, t: 0.09 });
    }
    // gate of light at the head of the stair: no barrier, it only counts
    for (const x of [2.98, 4.72]) k.box(x, floor, 3.1, 0.12, 2.35, 0.34, carbon());
    k.box(3.85, floor + 2.35, 3.1, 1.86, 0.12, 0.34, carbon());
    k.box(3.85, floor + 2.31, 3.1, 1.6, 0.04, 0.1, glow({ c: PAL.lampNeutral, e: 2.5 }));
    for (const s of [-1, 1]) k.box(3.85 + s * 0.79, floor + 0.1, 3.1, 0.03, 2.2, 0.08, glow({ c: PAL.lampNeutral, e: 2 }));
    for (const x of [3.04, 4.66]) {
      k.pane(x, floor, 5.55, 0.04, 1.05, 4.1, { f: F.THIN, o: 0.1 });
      k.box(x, floor + 1.05, 5.55, 0.06, 0.04, 4.1, carbon({ col: false, lod: 1 }));
    }
    k.pane(3.85, floor, 7.66, 1.6, 1.05, 0.04, { f: F.THIN, o: 0.1 });
    // the long flight under the platform, the landing at its foot, and the stair around the pylon
    const low = -8;
    flight(k, [3.85, low, 17], [3.85, floor, 3.5], 1.4, 1);
    for (const [x, y, z] of [
      [3.85, floor - 1.4, 10.4],
      [3.85, low + 3.2, 16.2],
    ]) {
      k.box(x, y + 0.55, z, 0.5, 0.05, 0.5, glow({ e: 6 }));
      k.light(x, y + 0.3, z, PAL.lampSoft, 1, 10);
    }
    for (const z of [-14, 0, 14]) k.anchor(7.1, floor - 0.5, z);
    const flights = Math.round((RING.y + low - stair) / 3),
      rise = (RING.y + low - stair) / flights;
    for (let i = 0; i <= flights; i++) {
      const y = low - i * rise,
        s = i % 2 ? 1 : -1,
        z = 20 + s * 2.8,
        first = i === 0;
      k.box(first ? 1.25 : 0, y - 0.12, z, first ? 6.6 : 4.1, 0.12, 1.4, { m: 'grate' });
      k.box(first ? 1.25 : 0, y - 0.3, z + s * 0.68, first ? 6.6 : 4.1, 0.3, 0.05, carbon({ col: false }));
      for (const x of [-0.6, 0.6]) k.beam([x, y - 0.2, z + s * 0.6], [x, y - 1.6, 20 + s * 1.3], 0.09, 0.09, carbon({ lod: 1 }));
      // a storey-high screen at the turn: anything lower would be vaulted by somebody who comes up at a run
      const wide = first ? 5.1 : 4.1,
        mid = first ? 0.5 : 0; // the top landing leads on to the long flight
      k.pane(mid, y, z + s * 0.68, wide, 2.2, 0.04, { f: F.THIN | F.NOWALLRUN | F.NOGRAB, o: 0.1 });
      for (const q of [-0.5, 0, 0.5]) k.box(mid + q * wide, y, z + s * 0.68, 0.05, 2.2, 0.08, carbon({ col: false, lod: 1 }));
      k.box(mid, y + 2.2, z + s * 0.68, wide, 0.06, 0.08, carbon({ col: false }));
      k.box(mid, y + 2.14, z + s * 0.68, wide, 0.05, 0.05, glow({ e: 0.7 }));
      if (i < flights) {
        const e = i % 2 ? -1 : 1;
        flight(k, [e * 1.5, y - rise, 20 - s * 2.1], [e * 1.5, y, 20 + s * 2.1], 1.05, e);
      }
      if (i % 2 === 0) k.light(-1.2, y + 2.2, z, PAL.lampSoft, 0.7, 9);
    }
    const foot = low - flights * rise,
      fz = 20 + (flights % 2 ? 1 : -1) * 2.8;
    k.ring(1.7, foot + 2.5, fz, 0.42, { m: 'emit', c: PAL.lampNeutral, e: 2.2, t: 0.09 });
    k.box(1.7, foot, fz, 0.07, 2.1, 0.07, carbon({ f: F.THIN }));
  });
}

/** The line as a drawing of light on a dark panel: a rounded rectangle, one dot per stop, vermilion where you are. s: which side of the panel. */
function lineMap(k, s) {
  const z = s * 0.06,
    W = 0.66,
    H = 0.6,
    y = 1.45,
    c = 0.24,
    on = (o) => glow({ c: PAL.lampNeutral, e: 1.4, lod: 1, ...o });
  for (const q of [-1, 1]) {
    k.box(0, y + q * H - 0.012, z, (W - c) * 2, 0.024, 0.02, on());
    k.box(q * W, y - H + c, z, 0.024, (H - c) * 2, 0.02, on());
    for (const p of [-1, 1]) k.beam([p * (W - c), y + q * H, z], [p * W, y + q * (H - c), z], 0.024, 0.02, on());
  }
  for (const [x, v, here] of [
    [W, 0.1, 1],
    [-W, 0.1],
    [0.2, H],
    [-0.35, -H],
  ])
    k.sphere(x * s, y + v, z, here ? 0.055 : 0.04, on(here ? { c: PAL.vermilion, e: 5 } : { e: 2.5 }));
}

// ---- bridges, slides and walls to run on -------------------------------------------------------------------------------------

/** Handrail of carbon with a warm strip of light under it, from floor point a to floor point b. Vaultable. glass: panes instead of wires. */
export function carbonRail(k, a, b, { h = 1, glass: panes = false, pw = 0 } = {}) {
  const d = vsub(b, a),
    L = vlen(d),
    n = Math.max(1, Math.round(L / 1.7)),
    up = (p, y) => [p[0], p[1] + y, p[2]],
    q = qLook(d);
  k.beam(up(a, h - 0.02), up(b, h - 0.02), 0.075, 0.045, carbon());
  k.beam(up(a, h - 0.06), up(b, h - 0.06), 0.035, 0.03, glow({ e: 0.8, pw }));
  for (let i = 0; i <= n; i++) {
    const p = vlerp(a, b, i / n);
    k.beam(p, up(p, h - 0.04), 0.03, 0.055, carbon({ lod: 1 }));
  }
  if (panes) {
    const c = vlerp(a, b, 0.5);
    k.pane(c[0], c[1] + 0.06, c[2], 0.03, h - 0.18, L, { q, o: 0.09, col: false });
  } else for (const y of [0.26, 0.5, 0.74]) k.beam(up(a, h * y), up(b, h * y), 0.012, 0.012, steel({ lod: 2 }));
  guard(k, a, b, h);
}

/** Light gangway from a to b with glass balustrades: 1.6 m wide, any slope up to about 25 degrees. Hinged plates at both ends, so there is no edge to trip over. */
export function gangway(k, a, b, { w = 1.6, pw = 0 } = {}) {
  const d = vsub(b, a),
    side = vnorm(vcross([0, 1, 0], d)),
    at = (p, x) => [p[0] + side[0] * x, p[1], p[2] + side[2] * x];
  k.ramp(a, b, w, 0.09, { m: 'grate' });
  for (const s of [-1, 1]) {
    k.beam(at(vadd(a, [0, -0.1, 0]), (s * w) / 2), at(vadd(b, [0, -0.1, 0]), (s * w) / 2), 0.06, 0.24, white());
    carbonRail(k, at(a, s * (w / 2 - 0.03)), at(b, s * (w / 2 - 0.03)), { glass: true, pw });
  }
  for (const p of [a, b]) k.box(p[0], p[1] - 0.03, p[2], w + 0.1, 0.045, 0.5, steel({ col: false, lod: 1, yaw: Math.atan2(d[0], d[2]) }));
}

/**
 * Sky bridge from a to b (floor heights at both ends). enclosed: a faceted glass tube with floor plates and a warm strip of light: run through it, or land on the
 * white spine on top (2.1 m wide) and slide down it if it slopes. Otherwise an open carbon deck hanging on cables from a raking mast at a (at both ends when longer
 * than 26 m); the mast is tied back 0.27 of the length behind the edge, so give it a roof to stand on.
 */
export function skyBridge(k, a, b, { w = 3.2, enclosed = true, pw = 0 } = {}) {
  const L = vlen(vsub(b, a));
  k.at(vlerp(a, b, 0.5), qLook(vsub(b, a)), () => {
    if (!enclosed) {
      openDeck(k, L, w, pw);
      return;
    }
    const half = w / 2,
      eaves = 2.15,
      top = 2.9,
      spine = 1.05,
      n = Math.max(2, Math.round(L / 3)),
      Z = (i) => (i / n - 0.5) * (L - 0.3);
    k.box(0, -0.26, 0, w, 0.26, L, { m: 'membrane', c: PAL.grey, wet: 0.1 });
    k.box(0, top, 0, spine * 2, 0.14, L, white({ wet: 0.6, s: 'metal' }));
    for (const s of [-1, 1]) {
      k.pane(s * half, 0.02, 0, 0.04, eaves, L, { o: 0.1 });
      k.box(s * (half - 0.09), 0, 0, 0.05, 0.02, L, glow({ e: 0.7, pw }));
      const f = [(s * (half + spine)) / 2, (eaves + top) / 2],
        l = Math.hypot(half - spine, top - eaves);
      k.pane(f[0], f[1] - 0.02, 0, l, 0.04, L, { roll: -s * Math.atan2(top - eaves, half - spine), o: 0.1 });
      k.box(s * (half + 0.03), -0.3, 0, 0.08, 0.34, L, white());
      k.box(s * half, eaves - 0.04, 0, 0.07, 0.08, L, white({ col: false, lod: 1 }));
    }
    for (let i = 0; i <= n; i++) {
      const end = i % n === 0,
        t = end ? 0.34 : 0.09,
        d = end ? 0.3 : 0.12,
        o = () => white({ col: false, lod: end ? 0 : 1 }),
        z = Z(i);
      for (const s of [-1, 1]) {
        strut(k, [s * half, -0.3, z], [s * half, eaves + 0.04, z], [0, 0, 1], t, d, o());
        strut(k, [s * half, eaves, z], [s * spine, top + 0.05, z], [0, 0, 1], t, d, o());
      }
      k.box(0, top - 0.06, z, spine * 2, 0.1, t, o());
    }
    k.box(0, top - 0.09, 0, 0.16, 0.05, L - 1.2, glow({ e: 0.9, pw }));
    for (let i = 0, m = Math.max(1, Math.round(L / 8)); i < m; i++) k.light(0, top - 0.5, ((i + 0.5) / m - 0.5) * L, PAL.lampSoft, 0.34, 9, { pw });
    // a slim truss below: one tube, held off the floor by pairs of struts
    k.pipe([0, -1.25, -L * 0.42], [0, -1.25, L * 0.42], 0.09, white({ lod: 0 }));
    for (const s of [-1, 1]) k.pipe([0, -1.25, s * L * 0.42], [0, -0.3, s * L * 0.48], 0.09, white({ col: false }));
    for (let i = 1; i < n; i++)
      if (Math.abs(Z(i)) < L * 0.42)
        for (const s of [-1, 1]) k.beam([0, -1.25, Z(i)], [s * (half - 0.1), -0.26, Z(i)], 0.05, 0.05, white({ lod: 1 }));
  });
}

/** The open version of skyBridge, drawn in its frame: local Z along the deck. */
function openDeck(k, L, w, pw) {
  const H = 2.5 + L * 0.24,
    back = L * 0.27,
    n = Math.round(L / 3.4);
  k.box(0, -0.14, 0, w, 0.14, L, { m: 'membrane', c: 0x4a5056, wet: 0.7, s: 'metal' });
  for (const s of [-1, 1]) {
    k.box((s * w) / 2, -0.2, 0, 0.07, 0.27, L, carbon());
    k.box(s * (w / 2 - 0.05), 0.015, 0, 0.03, 0.03, L, glow({ e: 0.7, pw }));
  }
  k.box(0, -0.42, 0, 0.5, 0.3, L * 0.96, carbon());
  for (let i = 0; i <= n; i++) k.box(0, -0.24, (i / n - 0.5) * (L - 0.3), w - 0.1, 0.1, 0.09, carbon({ col: false, lod: 1 }));
  for (const e of L > 26 ? [-1, 1] : [-1]) {
    const foot = (e * L) / 2,
      head = [0, H, foot + e * H * 0.3],
      reach = L > 26 ? 0.46 : 0.86;
    for (const s of [-1, 1]) {
      strut(k, [s * (w / 2 + 0.3), -0.3, foot], [s * 0.1, H, head[2]], [0, 0, 1], 0.26, 0.16, white({ f: F.NOWALLRUN }));
      for (let i = 1; i <= n * reach; i++)
        k.beam(
          [s * (w / 2 + 0.02), -0.08, foot - (e * L * i) / n],
          [0, H - 0.25 - ((0.2 * (n - i)) / n) * 2, head[2] - e * 0.05],
          0.022,
          0.022,
          steel({ lod: 0 }),
        );
      k.beam([s * (w / 2 + 0.2), 0.05, foot + e * back], head, 0.035, 0.035, steel({ lod: 0 }));
      k.box(s * (w / 2 + 0.2), 0, foot + e * back, 0.3, 0.22, 0.4, steel({ lod: 1 }));
    }
    k.sphere(0, H + 0.12, head[2], 0.07, { m: 'emit', c: 0xff2a1a, e: 5, an: ANIM.blink });
    k.light(0, 0.5, foot + e * 0.8, PAL.lampSoft, 0.4, 7, { pw });
  }
}

/**
 * A long wet slide from a (high) to b (low), w metres wide: a solar roof (`pv`), a glass roof over a planted court (`atrium`) or a steel channel with water in it
 * (`spillway`). The bed is one plane made for speed: whoever stands on it slides. The lips are 0.12 m high and rounded off, you can drift over them but they never
 * stop you. end: `run` flattens out over the last metres, so that you arrive on your feet; `lip` kicks up and throws you, about 12 m at full speed. 10 to 24 degrees of slope
 * play best (at 14 degrees 40 m take you from 9 to about 17 m/s). Legs reach down to whatever has been built below, so call this after the roofs.
 */
export function chute(k, a, b, { w = 4, kind = 'pv', end = 'run', pw = 0 } = {}) {
  const X = Math.hypot(b[0] - a[0], b[2] - a[2]),
    drop = a[1] - b[1];
  // the last pieces are given, the main slope follows from them
  const tail =
      end === 'lip'
        ? [
            [2.2, 0.5],
            [2.4, null],
          ]
        : [
            [2.4, 0.55],
            [2.6, 0.12],
          ],
    rise = Math.tan(0.14);
  const fall = (t) => {
    const f = tail.reduce((s, [l, q]) => s + l * (q === null ? -rise : Math.tan(t * q)), 0);
    return f + (X - tail.reduce((s, [l]) => s + l, 0)) * Math.tan(t);
  };
  let lo = 0,
    hi = 1.1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (fall(m) < drop) lo = m;
    else hi = m;
  }
  const P = [[0, 0]];
  for (const [l, q] of [[X - tail[0][0] - tail[1][0], 1], ...tail]) {
    const [z, y] = P.at(-1);
    P.push([z + l, y - l * (q === null ? -rise : Math.tan(lo * q))]);
  }
  const long = Math.hypot(P[1][0], P[1][1]);
  k.at(a, Math.atan2(b[0] - a[0], b[2] - a[2]), () => {
    const at = (x, y, i) => [x, P[i][1] + y, P[i][0]];
    P.slice(1).forEach((_, i) => {
      const slip = end === 'run' && i === 2 ? 0 : F.SLIDE,
        bed = (x, W, t, o, y = 0) => k.ramp(at(x, y, i), at(x, y, i + 1), W, t, o);
      if (kind === 'pv') bed(0, w, 0.12, { m: 'glass', c: 0x1b2f52, f: slip });
      else if (kind === 'spillway') {
        bed(0, w, 0.12, steel({ f: slip, wet: 1 }));
        bed(0, w - 0.5, 0.004, { m: 'water', c: 0x2c4c55, col: false }, 0.012);
      } else {
        const c = vlerp(at(0, 0, i), at(0, 0, i + 1), 0.5),
          d = vsub(at(0, 0, i + 1), at(0, 0, i));
        k.pane(c[0], c[1] - 0.045, c[2], w, 0.05, vlen(d), { q: qLook(d), o: 0.12, f: slip });
      }
      for (const s of [-1, 1]) {
        k.pipe(at(s * (w / 2 + 0.03), 0.03, i), at(s * (w / 2 + 0.03), 0.03, i + 1), 0.09, (kind === 'spillway' ? steel : white)({ f: slip }));
        k.beam(at(s * (w / 2 + 0.02), -0.22, i), at(s * (w / 2 + 0.02), -0.22, i + 1), 0.12, 0.34, (kind === 'spillway' ? steel : white)());
        k.beam(at(s * (w / 2 + 0.09), -0.1, i), at(s * (w / 2 + 0.09), -0.1, i + 1), 0.03, 0.05, glow({ e: 0.9, pw }));
      }
    });
    // a body that rolls over the end of a slope leaves it flat, so small springs in the lip give it the climb
    if (end === 'lip') for (let i = 0, m = Math.round(w); i < m; i++) k.spring(((i + 0.5 - m / 2) * w) / m, P[3][1], P[3][0] - 0.3, 0.6, 6.2);
    // the main slope: joints, ribs, what lies below the glass, and legs. Drawn in its own tilted frame, local -Z uphill
    k.at([0, P[1][1] / 2, P[1][0] / 2], qLook([0, P[1][1], P[1][0]]), () => {
      const n = Math.round(long / 1.05),
        z = (i) => (i / n - 0.5) * long;
      if (kind === 'pv') {
        for (const x of [-0.25, 0, 0.25]) k.box(x * w, 0, 0, 0.03, 0.006, long, steel({ col: false, lod: 1 }));
        for (let i = 1; i < n; i++) k.box(0, 0, z(i), w, 0.006, i % 2 ? 0.012 : 0.03, steel({ col: false, lod: i % 2 ? 2 : 1 }));
      }
      if (kind === 'spillway') for (let i = 1; i < n / 3; i++) k.box(0, -0.006, z(i * 3), w, 0.01, 0.04, carbon({ col: false, lod: 2 }));
      if (kind === 'atrium') {
        const deep = 1.5;
        k.box(0, -deep - 0.12, 0, w, 0.12, long, { m: 'gravel', c: 0x5a4a3c, col: false });
        for (const s of [-1, 1]) {
          k.box(s * (w / 2 - 0.05), -deep, 0, 0.1, deep - 0.06, long, white({ f: F.NOWALLRUN }));
          k.box(s * (w / 2 - 0.14), -0.2, 0, 0.06, 0.05, long - 0.6, glow({ e: 0.8, pw }));
        }
        for (let i = 0; i <= n; i += 2) k.box(0, -0.13, z(i), w, 0.13, 0.06, white({ col: false }));
        for (let i = 0; i < long * 1.1; i++)
          k.bush((k.rand() - 0.5) * (w - 1), -deep + 0.25 + k.rand() * 0.3, (k.rand() - 0.5) * (long - 1), 0.3 + k.rand() * 0.35, {
            c: [PAL.leaf, PAL.leafDark, PAL.leafWarm][i % 3],
            lod: 1,
          });
        for (let i = 0, m = Math.max(1, Math.round(long / 5)); i < m; i++)
          k.light(0, -0.5, ((i + 0.5) / m - 0.5) * long, PAL.lampSoft, 0.26, 6, { pw });
      }
    });
    for (let i = 0, m = Math.max(1, Math.round(long / 6.5)); i <= m; i++) {
      const t = lerp(0.06, 0.97, i / m),
        y = P[1][1] * t - (kind === 'atrium' ? 1.6 : 0.4),
        Z = P[1][0] * t;
      k.box(0, y, Z, w, 0.18, 0.14, white({ lod: 1 }));
      for (const s of [-1, 1]) {
        const g = footing(k, [s * w * 0.42, y, Z]);
        if (y - g > 0.3 && y - g < 14) {
          strut(k, [s * w * 0.42, g, Z], [s * w * 0.42, y + 0.05, Z], [1, 0, 0], 0.13, 0.2, white({ f: F.NOWALLRUN }));
          k.box(s * w * 0.42, g, Z, 0.4, 0.05, 0.46, steel({ col: false, lod: 1 }));
        }
      }
    }
  });
}

/**
 * A smooth surface for running sideways, 3 m tall or more, facing local +Z (both faces work). (x, z): middle of its foot.
 * screen: a wall of light; sign: name from world/signs.js. baffle: glass wind break. barrier: flood wall in white composite with the red band that says "run here".
 * y: height of its lower edge. back: 0 = braced by struts behind it; otherwise it hangs on brackets from a wall this far behind it, with nothing below.
 */
export function wallrunPanel(k, x, z, { w = 12, h = 3.4, y = 0.3, yaw = 0, kind = 'screen', sign: name, back = 0, pw = 0 } = {}) {
  k.at([x, y, z], yaw, () => {
    const n = Math.max(2, Math.round(w / 3.2)),
      X = (i) => (i / n - 0.5) * (w - 0.5);
    if (kind === 'screen') {
      const pick =
          name ??
          Object.keys(SIGNS)
            .filter((q) => SIGNS[q].kind === 'led')
            .sort((p, q) => Math.abs(SIGNS[p].aspect - w / h) - Math.abs(SIGNS[q].aspect - w / h))[0],
        W = Math.min(w - 0.16, (h - 0.16) * SIGNS[pick].aspect);
      k.box(0, 0, -0.1, w, h, 0.2, carbon());
      sign(k, pick, 0, 0.08 + (h - 0.16 - W / SIGNS[pick].aspect) / 2, 0, W, { e: 1.5, pw });
      for (const s of [-1, 1])
        k.light(s * w * 0.27, h * 0.45, 0.4, SIGNS[pick].glow[0], 1.8 * SIGNS[pick].lum, 12, { dir: [0, -0.2, 1], cone: 165, pw });
      for (const q of [0, h]) k.box(0, q - 0.03, -0.08, w + 0.08, 0.06, 0.3, white({ col: false }));
    } else if (kind === 'baffle') {
      k.pane(0, 0, 0, w, h, 0.06, { o: 0.13 });
      k.box(0, -0.06, 0, w, 0.12, 0.16, steel({ col: false }));
      k.box(0, 0.07, 0.06, w, 0.03, 0.03, glow({ e: 1, pw }));
      k.box(0, h - 0.02, 0, w, 0.06, 0.1, steel({ col: false }));
      for (let i = 0; i <= n * 2; i++) k.box((i / n / 2 - 0.5) * w, 0, 0, 0.035, h, 0.075, steel({ col: false, lod: 1 }));
      k.box(0, 1.35, 0.032, w, 0.05, 0.005, { m: 'paint', c: PAL.white, col: false, lod: 1 });
      k.light(0, 0.5, 0.9, PAL.lampSoft, 0.5, 8, { pw });
    } else {
      k.box(0, 0, -0.2, w, h, 0.4, white({ grime: 0.6, wet: 0.4 }));
      k.box(0, 0.85, 0.001, w, 0.36, 0.02, { m: 'runner', c: PAL.red, col: false });
      k.box(0, h, -0.2, w + 0.1, 0.1, 0.52, steel({ wet: 0.5 }));
      for (let i = 0; i <= n; i++) k.box((i / n - 0.5) * w, 0, 0.004, 0.03, h, 0.012, carbon({ col: false, lod: 1 }));
      sign(k, 'waterMarks', w / 2 - 0.7, 0, 0.01, (h - 0.1) * SIGNS.waterMarks.aspect);
      for (const s of [-0.3, 0.3]) {
        k.box(s * w, h + 0.1, 0.02, 0.5, 0.07, 0.3, carbon({ col: false, lod: 1 }));
        k.box(s * w, h + 0.09, 0.12, 0.4, 0.02, 0.07, glow({ e: 9, lod: 1, pw }));
        k.light(s * w, h - 0.1, 0.5, PAL.lampSoft, 0.9, 8, { dir: [0, -1, -0.25], cone: 140, pw });
      }
    }
    for (let i = 0; i <= n; i++) {
      const Z = kind === 'barrier' ? -0.42 : -0.14;
      if (back) {
        for (const q of [0.3, h - 0.4]) k.beam([X(i), q, Z], [X(i), q, -back], 0.1, 0.14, steel());
        k.beam([X(i), 0.35, Z], [X(i), h - 0.45, -back], 0.05, 0.05, steel({ lod: 1 }));
      } else {
        k.box(X(i), -y, Z - 0.02, 0.09, h * 0.92 + y, 0.12, steel({ f: F.NOWALLRUN }));
        k.beam([X(i), -y, Z - h * 0.34], [X(i), h * 0.72, Z], 0.08, 0.1, steel());
        k.box(X(i), -y, Z - h * 0.18, 0.22, 0.05, h * 0.44, steel({ lod: 1, col: false }));
      }
    }
    if (y > 0.05 && !back) k.box(0, -y, -0.06, w, y, 0.1, carbon());
  });
}

// ---- machines on the roofs ----------------------------------------------------------------------------------------------------
// All of them sit on y = 0 at (x, z) in the current frame and face local +Z.

/** The one small light by which a machine says that it is well. */
const status = (k, x, y, z, c = 0x9dffc4) => k.sphere(x, y, z, 0.016, { m: 'emit', c, e: 6, lod: 2 });

/** Solar roof on two white stems, tilted to the south: a dry spot with a light, 2.2 m clear underneath. Jump up at the low edge and run across. */
export function pvCanopy(k, x, z, { yaw = 0, w = 5.4, d = 3.2, h = 2.5, tilt = 0.13, i = 0.5, pw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    for (const s of [-1, 1]) {
      k.box(s * w * 0.3, 0, -0.1, 0.34, 0.03, 0.44, steel({ col: false, lod: 1 }));
      strut(k, [s * w * 0.3, 0, -0.1], [s * w * 0.3, h - 0.12, 0], [1, 0, 0], 0.11, 0.2, white());
    }
    k.at([0, h, 0], [Math.sin(tilt / 2), 0, 0, Math.cos(tilt / 2)], () => {
      for (const s of [-1, 1]) k.box(s * w * 0.3, -0.13, 0, 0.09, 0.13, d * 0.86, white({ col: false }));
      k.box(0, 0, 0, w, 0.06, d, white({ s: 'glass' }));
      k.box(0, 0.06, 0, w - 0.05, 0.02, d - 0.05, { m: 'glass', c: 0x1b2f52, col: false });
      const n = Math.round(w / 1.05),
        m = Math.round(d / 1.6);
      for (let q = 1; q < n; q++) k.box((q / n - 0.5) * w, 0.08, 0, 0.022, 0.005, d, steel({ col: false, lod: 1 }));
      for (let q = 1; q < m; q++) k.box(0, 0.08, (q / m - 0.5) * d, w, 0.005, 0.022, steel({ col: false, lod: 1 }));
      k.box(0, -0.035, d / 2 + 0.03, w, 0.1, 0.07, steel({ col: false }));
      k.box(0, -0.03, -d * 0.12, w * 0.84, 0.03, 0.06, glow({ e: 1.1, pw }));
      k.light(0, -0.4, 0, PAL.lampSoft, i, 7.5, { pw });
    });
  });
}

/** Vertical-axis wind turbine: tall white hoops turning slowly around a stem, with a sheet of dark glass between them. A round obstacle, 1.8 m across. */
export function windTurbine(k, x, z, { h = 6, r = 0.95, pw = 0 } = {}) {
  k.at([x, 0, z], 0, () => {
    const y0 = 1.25,
      H = h - y0 - 0.25;
    k.solid(0, y0, 0, r * 1.4, H, r * 1.4, { s: 'glass', f: F.NOWALLRUN });
    k.cyl(0, 0, 0, 0.42, 0.14, white());
    k.cyl(0, 0.14, 0, 0.13, 1.0, white());
    k.cyl(0, 1.1, 0, 0.05, h - 1.1, white({ col: false }));
    k.cyl(0, y0 - 0.14, 0, 0.2, 0.06, carbon({ col: false, lod: 1 }));
    k.cyl(0, 1.02, 0, 0.145, 0.03, glow({ e: 1.6, pw }));
    // the kit's rings are round; a tall one is the shape of a blade that a spinning rope would take
    const turn = (o) => ({ an: ANIM.spinYSlow, sd: 0.37, col: false, ...o });
    for (const a of [0, HALF]) k._push('ring', 0, y0 + H / 2, 0, qAxis(0, 1, 0, a), r * 2, H, 2.4, turn({ m: 'paint', c: PAL.white }));
    for (const [y, q] of [
      [0.14, 1.1],
      [0.3, 1.56],
      [0.5, 1.72],
      [0.7, 1.56],
      [0.86, 1.1],
    ])
      k.box(0, y0 + H * y - 0.02, 0, r * q, 0.03, 0.07, turn(steel({ lod: 1 })));
    k.box(0, y0 + H * 0.3, 0, r * 1.5, H * 0.4, 0.02, turn({ m: 'glass', c: 0x24384a }));
    k.sphere(0, h + 0.03, 0, 0.05, { m: 'emit', c: 0xff2a1a, e: 5, an: ANIM.blink, lod: 1 });
    status(k, 0, 0.8, 0.135);
  });
}

/** Row of n slim heat pumps, 1.28 m high: vault them. */
export function heatPump(k, x, z, { yaw = 0, n = 1 } = {}) {
  k.at([x, 0, z], yaw, () => {
    for (let i = 0; i < n; i++)
      k.at([(i - (n - 1) / 2) * 1.12, 0, 0], 0, () => {
        for (const s of [-1, 1]) k.box(s * 0.36, 0, 0, 0.1, 0.1, 0.46, { m: 'rubber', c: PAL.darkTint, col: false, lod: 1 });
        k.box(0, 0.1, 0, 1.0, 1.16, 0.4, { m: 'paint', c: 0xe4e2dc, grime: 0.4 });
        k.box(0, 1.24, 0, 1.03, 0.03, 0.43, { m: 'paint', c: 0xe4e2dc, wet: 0.4, col: false });
        k.solid(0, 0, 0, 1, 0.12, 0.4, { s: 'metal' });
        const disc = (r, y, t, o) => k.cyl(0, 0.68 - t / 2, y, r, t, { q: [Math.SQRT1_2, 0, 0, Math.SQRT1_2], col: false, ...o });
        disc(0.45, 0.2, 0.012, { m: 'rubber', c: PAL.darkTint });
        disc(0.07, 0.215, 0.03, carbon({ lod: 2 }));
        for (const q of [0, 1])
          k.box(0, 0.62, 0.21, 0.78, 0.12, 0.012, carbon({ roll: q * HALF, an: ANIM.spinZ, sd: 0.2 + i * 0.13, col: false, lod: 2 }));
        for (const r of [0.15, 0.29, 0.43]) k.ring(0, 0.68, 0.225, r, steel({ t: 0.014 / r, lod: 2 }));
        k.box(0.36, 0.17, 0.202, 0.18, 0.05, 0.006, carbon({ col: false, lod: 2 }));
        status(k, 0.4, 1.14, 0.2);
        k.pipe([-0.42, 0, -0.26], [-0.42, 0.42, -0.2], 0.022, { m: 'canvas', c: PAL.dark, col: false, lod: 1 });
      });
  });
}

/** Row of n battery cabinets, 2.05 m high: a wall to climb, or to run along when there are four or more. */
export function batteryCabinets(k, x, z, { yaw = 0, n = 3 } = {}) {
  k.at([x, 0, z], yaw, () => {
    const W = n * 0.86;
    k.box(0, 0, 0, W + 0.06, 0.1, 0.72, { m: 'concrete', c: PAL.grey, col: false });
    k.box(0, 0.1, 0, W, 1.92, 0.7, { m: 'paint', c: 0x5d646a, grime: 0.4 });
    k.box(0, 2.02, 0.02, W + 0.08, 0.04, 0.8, { m: 'paint', c: 0x5d646a, wet: 0.5, col: false });
    for (let i = 0; i < n; i++)
      k.at([(i - (n - 1) / 2) * 0.86, 0, 0.35], 0, () => {
        k.box(0, 0.16, 0.004, 0.8, 1.8, 0.02, { m: 'paint', c: 0x666d73, col: false, lod: 1 });
        for (const y of [0.24, 1.62]) k.box(0, y, 0.012, 0.62, 0.24, 0.012, { m: 'louvre', c: 0x5d646a, col: false, lod: 1 });
        k.box(0.32, 1.0, 0.03, 0.025, 0.26, 0.03, steel({ col: false, lod: 2 }));
        k.box(0, 1.42, 0.014, 0.3, 0.012, 0.006, glow({ c: 0x9dffc4, e: 1.2, lod: 1 }));
        status(k, -0.3, 1.43, 0.02, i === 1 ? 0xffc04a : undefined);
      });
    k.box(0, 2.06, -0.2, W + 0.3, 0.07, 0.24, { m: 'grate', c: PAL.darkTint, col: false, lod: 1 });
  });
}

/** Delivery drone at rest, about a metre across. */
function drone(k, y) {
  k.sphere(0, y + 0.17, 0, 0.21, white({ ry: 0.085, rz: 0.34 }));
  k.box(0, y + 0.02, 0, 0.26, 0.1, 0.36, { m: 'ply', c: PAL.warmTint, col: false, lod: 1 });
  k.solid(0, y, 0, 0.9, 0.26, 0.9, { s: 'metal' });
  for (const [i, j] of CORNERS) {
    k.beam([i * 0.1, y + 0.18, j * 0.14], [i * 0.38, y + 0.2, j * 0.38], 0.035, 0.025, carbon());
    k.ring(i * 0.4, y + 0.2, j * 0.4, 0.2, carbon({ pitch: HALF, t: 0.09, lod: 1 }));
    k.box(i * 0.4, y + 0.2, j * 0.4, 0.36, 0.006, 0.03, carbon({ yaw: i * 0.7 + j, col: false, lod: 2 }));
  }
  for (const s of [-1, 1]) k.sphere(s * 0.13, y + 0.18, 0.26, 0.016, { m: 'emit', c: s < 0 ? 0xff3020 : 0x40ff90, e: 5, lod: 2 });
}

/** Charging cradle beside a chimney: a white cup on a stem with a ring of light, 0.95 m high, and mostly a drone asleep in it. */
export function droneCradle(k, x, z, { yaw = 0, docked = true, pw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    k.box(0, 0, 0, 0.7, 0.06, 0.7, steel({ lod: 1, col: false }));
    k.cyl(0, 0, 0, 0.17, 0.9, white());
    k.cyl(0, 0.86, 0, 0.5, 0.06, white());
    k.cyl(0, 0.835, 0, 0.46, 0.02, glow({ e: 1.3, pw }));
    k.cyl(0, 0.92, 0, 0.36, 0.012, { m: 'rubber', c: PAL.black, col: false, lod: 1 });
    k.box(0, 0.5, 0.17, 0.12, 0.2, 0.03, carbon({ col: false, lod: 1 }));
    status(k, 0, 0.62, 0.19, docked ? 0xffc04a : undefined);
    k.light(0, 0.7, 0.45, PAL.lampSoft, 0.12, 4, { pw, shadow: false });
    if (docked) drone(k, 0.93);
  });
}

/** Round landing deck for cargo drones: r metres in radius, h metres above the roof (0.35 to 4), studs of light around the rim. Run over it, slide under it from 1.3 m up. */
export function landingPad(k, x, z, { r = 3, h = 0.35, pw = 0 } = {}) {
  k.at([x, 0, z], 0, () => {
    k.cyl(0, h - 0.16, 0, r, 0.16, { m: 'membrane', c: 0x50565c, wet: 0.8, s: 'metal' });
    k.cyl(0, h - 0.2, 0, r + 0.07, 0.17, white({ col: false }));
    for (const q of [0.55, 0.9]) k.ring(0, h - 0.002, 0, r * q, { m: 'paint', c: q > 0.8 ? PAL.yellow : PAL.white, pitch: HALF, t: 0.016, lod: 1 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      k.cyl(Math.cos(a) * r * 0.96, h, Math.sin(a) * r * 0.96, 0.045, 0.03, {
        m: 'emit',
        c: i % 3 ? PAL.lampNeutral : 0x7fe0b0,
        e: 5,
        pw,
        col: false,
      });
    }
    if (h < 0.7) k.cyl(0, 0, 0, r * 0.8, h - 0.18, { m: 'concrete', c: PAL.grey, col: false });
    else {
      k.cyl(0, 0, 0, 0.2, h - 0.2, white());
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) / 6) * TAU,
          C = Math.cos(a),
          S = Math.sin(a);
        strut(k, [C * 0.16, h * 0.42, S * 0.16], [C * r * 0.8, h - 0.2, S * r * 0.8], [-S, 0, C], 0.08, 0.16, white({ f: F.NOWALLRUN }));
      }
      k.cyl(0, 0, 0, 0.5, 0.05, steel({ col: false }));
    }
    k.light(0, h + 0.7, 0, PAL.lampNeutral, 0.3, 6, { pw, shadow: false });
  });
}

/** Mast of the city's network: a white shroud with a hair line of light, antennas behind smooth panels. h: height. */
export function antennaMast(k, x, z, { h = 12, pw = 0 } = {}) {
  k.at([x, 0, z], k.rand() * TAU, () => {
    k.box(0, 0, 0, 0.8, 0.14, 0.8, { m: 'concrete', c: PAL.grey, col: false });
    k.cyl(0, 0, 0, 0.16, h * 0.5, white());
    k.cyl(0, h * 0.5, 0, 0.11, h * 0.3, white({ col: false }));
    k.cyl(0, h * 0.8, 0, 0.035, h * 0.2, steel({ col: false }));
    for (const [y, H, R] of [
      [h * 0.44, 1.9, 0.3],
      [h * 0.66, 1.3, 0.24],
    ]) {
      for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3;
        k.box(Math.sin(a) * (R + 0.12), y, Math.cos(a) * (R + 0.12), 0.32, H, 0.12, white({ yaw: a, col: false }));
        k.beam([0, y + H * 0.5, 0], [Math.sin(a) * R, y + H * 0.5, Math.cos(a) * R], 0.05, 0.05, steel({ lod: 1 }));
      }
      k.cyl(0, y - 0.05, 0, R - 0.03, 0.03, glow({ e: 1.4, pw }));
    }
    k.box(0, 0.2, 0.2, 0.42, 0.9, 0.24, carbon());
    status(k, 0.1, 0.95, 0.33);
    k.sphere(0, h, 0, 0.07, { m: 'emit', c: 0xff2a1a, e: 6, an: ANIM.blink });
  });
}

/** Cleaning robot on a rail that runs along the top of a parapet, from a to b. t: where it is parked, 0..1. The rail is thin, the robot can be vaulted. Its arm hangs over local +X of the line. */
export function railRobot(k, a, b, { t = 0.4, pw = 0 } = {}) {
  const d = vsub(b, a),
    L = vlen(d),
    n = Math.max(1, Math.round(L / 1.8));
  k.pipe([a[0], a[1] + 0.14, a[2]], [b[0], b[1] + 0.14, b[2]], 0.035, steel({ f: F.THIN | F.NOWALLRUN }));
  for (let i = 0; i <= n; i++) {
    const p = vlerp(a, b, i / n);
    k.box(p[0], p[1], p[2], 0.05, 0.14, 0.05, carbon({ col: false, lod: 1 }));
  }
  k.at(vlerp(a, b, t), Math.atan2(d[0], d[2]), () => {
    k.box(0, 0.2, 0, 0.46, 0.3, 0.8, white());
    k.box(0, 0.5, 0, 0.36, 0.05, 0.66, white({ col: false }));
    k.box(0, 0.3, 0, 0.475, 0.05, 0.81, { m: 'paint', c: PAL.teal, col: false, lod: 1 });
    for (const s of [-1, 1]) k.cyl(0, 0.12, s * 0.27, 0.075, 0.06, { m: 'rubber', c: PAL.black, col: false, lod: 1 });
    k.sphere(0, 0.58, 0.18, 0.075, { m: 'glass', c: PAL.black, lod: 1 });
    status(k, 0, 0.62, 0.24, 0x8fd0ff);
    const P = [
      [0.2, 0.42, -0.2],
      [0.62, 0.66, -0.2],
      [0.82, -0.3, -0.2],
    ];
    for (let i = 0; i < 2; i++) {
      k.pipe(P[i], P[i + 1], 0.045 - i * 0.01, white({ col: false }));
      k.sphere(...P[i], 0.06, carbon({ lod: 1 }));
    }
    k.cyl(0.82, -0.72, -0.2, 0.07, 0.6, { m: 'canvas', c: PAL.pale, q: [Math.SQRT1_2, 0, 0, Math.SQRT1_2], col: false });
    k.box(0.24, 0.24, 0.25, 0.03, 0.07, 0.16, glow({ e: 5, pw }));
    k.light(0.75, 0.2, 0.25, PAL.lampNeutral, 0.25, 5, { dir: [0.5, -1, 0], cone: 110, pw, shadow: false });
  });
}

/** Slim post that lights the floor around it. Row of them = a path. Knee height, ignored by the camera. */
export function lightBollard(k, x, z, { h = 0.8, c = PAL.lampSoft, i = 0.22, pw = 0 } = {}) {
  k.box(x, 0, z, 0.1, h, 0.14, carbon({ f: F.THIN | F.NOWALLRUN }));
  k.box(x, h - 0.16, z, 0.108, 0.045, 0.148, glow({ c, e: 4, pw }));
  k.light(x, h - 0.2, z + 0.35, c, i, 5, { pw, shadow: false });
}

// ---- at the waterline ------------------------------------------------------------------------------------------------------------

/** Lifting flood gate in a canal; (x, z) is its middle, the canal runs along local Z, y = 0 is the water. open: 0 closed .. 1 fully up. The crossing on top is a walkway, the piers are 2.8 m wide walls. */
export function floodGate(k, x, z, { w = 8, h = 9, yaw = 0, open = 0.3, pw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    const P = w / 2 + 0.75,
      top = h + 3.2,
      up = 0.4 + open * (h - 2);
    for (const s of [-1, 1]) {
      k.box(s * P, -6, 0, 1.5, top + 6, 2.8, { m: 'concrete', c: PAL.pale, grime: 1 });
      k.box(s * P, top, 0, 1.8, 0.3, 3.1, white({ wet: 0.5 }));
      k.box(s * (w / 2 + 0.02), -2, 0, 0.12, top + 1.4, 0.5, carbon({ col: false }));
      k.pipe([s * (w / 2 - 0.5), up + 2.6, 0], [s * (w / 2 - 0.5), top, 0], 0.09, steel());
      k.pipe([s * (w / 2 - 0.5), top - 2.2, 0], [s * (w / 2 - 0.5), top + 0.5, 0], 0.17, white());
      k.at([s * P, 0, 1.4], 0, () => sign(k, 'waterMarks', 0.45, 0.2, 0.01, 0.62));
      k.sphere(s * P, top + 0.55, 1.2, 0.12, { m: 'emit', c: 0xffa030, e: 7, an: ANIM.blink, pw });
      k.box(s * P, top + 0.3, 1.2, 0.16, 0.18, 0.16, carbon({ col: false, lod: 1 }));
    }
    k.box(0, up - 3, 0, w, 5.6, 0.34, { m: 'paint', c: 0x5f7f82, grime: 1 });
    for (let i = 0; i <= 4; i++) k.box(0, up - 2.7 + i * 1.28, 0.2, w, 0.16, 0.2, { m: 'paint', c: 0x5f7f82, grime: 1, col: false });
    for (let i = 0; i < 6; i++)
      k.box(((i + 0.5) / 6 - 0.5) * w, up - 2.9, 0.18, 0.12, 5.4, 0.16, { m: 'paint', c: 0x5f7f82, grime: 1, col: false, lod: 1 });
    k.box(0, up + 1.4, 0.32, w, 0.4, 0.02, { m: 'paint', c: PAL.yellow, grime: 1, col: false });
    k.box(0, top - 0.1, -0.5, w, 0.12, 1.5, { m: 'grate' });
    k.box(0, top - 0.5, 0.6, w, 0.7, 0.3, white());
    carbonRail(k, [-w / 2, top + 0.02, -1.2], [w / 2, top + 0.02, -1.2], { pw });
    for (const s of [-1, 1]) {
      k.box(s * w * 0.25, top - 0.62, 0.7, 0.5, 0.1, 0.22, glow({ e: 6, pw }));
      k.light(s * w * 0.25, top - 0.9, 0.95, PAL.lampSoft, 2, 14, { dir: [0, -1, 0.15], cone: 130, pw });
    }
  });
}

/** Pump intake against a wall at the waterline (the wall is at local z = 0, behind it): trash rack, pump, and two risers up to height `top`, thick enough to be run up. */
export function pumpIntake(k, x, z, { yaw = 0, top = 30, pw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    k.box(0, -6, 1.7, 6.4, 7.6, 3.4, { m: 'concrete', c: PAL.pale, grime: 1 });
    k.box(0, 1.6, 1.7, 6.6, 0.1, 3.6, { m: 'concrete', c: PAL.pale, wet: 0.8, col: false });
    for (let i = 0; i < 13; i++) k.box((i / 12 - 0.5) * 5.2, -1.4, 3.5, 0.06, 2.7, 0.12, { m: 'rust', col: false, lod: 1 });
    k.box(0, -1.4, 3.42, 5.4, 2.6, 0.04, { m: 'rubber', c: PAL.black, col: false });
    for (const s of [-1, 1]) {
      const X = s * 1.35;
      k.cyl(X, 1.6, 1.9, 0.78, 1.5, { m: 'paint', c: 0x5f7f82, grime: 0.8 });
      k.cyl(X, 3.1, 1.9, 0.86, 0.12, steel({ col: false }));
      k.cyl(X, 3.22, 1.9, 0.52, 0.9, white());
      k.cyl(X, 4.12, 1.9, 0.58, 0.08, white({ col: false }));
      k.pipe([X, 2.4, 1.2], [X, 2.4, 0.5], 0.42, { m: 'paint', c: 0x5f7f82, col: false });
      k.sphere(X, 2.4, 0.5, 0.43, { m: 'paint', c: 0x5f7f82 });
      k.pipe([X, 2.4, 0.5], [X, top, 0.5], 0.42, { m: 'paint', c: 0x5f7f82, grime: 0.8 });
      for (let y = 5; y < top - 1; y += 5.2) {
        k.cyl(X, y, 0.5, 0.5, 0.1, steel({ col: false, lod: 1 }));
        k.box(X, y + 0.5, 0.2, 1.1, 0.12, 0.4, steel({ col: false, lod: 1 }));
      }
      status(k, X, 2.6, 2.7);
      k.sphere(X, 4.32, 1.9, 0.07, { m: 'emit', c: 0xffa030, e: 6, an: ANIM.blink, sd: 0.3 + s * 0.2, pw, lod: 1 });
    }
    k.box(0, 4.9, 0.12, 0.7, 0.14, 0.24, carbon({ col: false, lod: 1 }));
    k.box(0, 4.86, 0.16, 0.6, 0.04, 0.14, glow({ e: 7, pw }));
    k.light(0, 4.6, 0.6, PAL.lampCool, 1.6, 13, { dir: [0, -1, 0.35], cone: 140, pw });
  });
}

// ---- grafts: new rooms on old roofs ------------------------------------------------------------------------------------------------

export const GRAFTS = ['penthouse', 'farm', 'deck', 'battery'];

/**
 * Bolts a new structure onto an old roof. host: the handle that k.building() returned, or {x, z, w, d, top, yaw}. at: [x, z] of its middle in roof space
 * (default: a corner chosen by the seed), yaw: which way it faces, kind: see GRAFTS (default: by the seed). Returns {kind, x, z, w, d, h, yaw}: the space it takes.
 *   penthouse  glass house on steel stilts: slide under it, up the stair and through the living room, climb onto its roof
 *   farm       vertical farm: an 8.4 m glass wall to run along, a roof 3.6 m up
 *   deck       landing deck 2.6 m up with a gangway: run up and jump off, or slide underneath
 *   battery    open battery room with a cable trunk to vault and a flat roof 2.7 m up
 */
export function graft(k, host, { seed = 1, kind, at, yaw, pw = 0 } = {}) {
  const r = rng(seed * 6151 + 5),
    K = kind ?? r.pick(GRAFTS),
    [w, d, h] = { penthouse: [10.6, 7.8, 6], farm: [8.6, 3.2, 3.7], deck: [7.6, 12.4, 2.6], battery: [6.4, 5.4, 2.8] }[K],
    a = yaw ?? (host.w >= host.d ? 0 : HALF) + r.int(0, 1) * Math.PI;
  const turned = Math.abs(Math.sin(a)) > 0.7,
    X = Math.max(0, host.w / 2 - (turned ? d : w) / 2 - 1.4),
    Z = Math.max(0, host.d / 2 - (turned ? w : d) / 2 - 1.4),
    [x, z] = at ?? [r.sign() * X, r.sign() * Z];
  const on = host.on ?? ((fn) => k.at([host.x, host.top, host.z], host.yaw ?? 0, fn));
  on(() => k.at([x, 0, z], a, () => ({ penthouse, farm, deck: landingDeck, battery: batteryRoom })[K](k, r, pw)));
  return { kind: K, x, z, w, d, h, yaw: a };
}

function penthouse(k, r, pw) {
  const W = 8.6,
    D = 5.6,
    f = 2.5,
    H = 2.9,
    y = f + 0.3,
    brass = (o) => ({ m: 'paint', c: 0x7d5c38, grime: 0.2, ...o });
  for (const i of [-1, 0, 1])
    for (const j of [-1, 1]) {
      k.cyl(i * W * 0.44, 0, j * D * 0.4, 0.085, f, steel());
      k.box(i * W * 0.44, 0, j * D * 0.4, 0.36, 0.05, 0.36, steel({ col: false, lod: 1 }));
    }
  for (const j of [-1, 1])
    for (const [p, q] of [
      [-1, 0],
      [0, -1],
    ])
      k.beam([p * W * 0.44, 0.1, j * D * 0.4], [q * W * 0.44, f - 0.1, j * D * 0.4], 0.025, 0.025, steel({ lod: 1 }));
  k.box(0, f, 0, W + 2, 0.3, D + 2.2, white({ wet: 0.5 }));
  k.box(0, y, 0, W - 0.1, 0.02, D - 0.1, { m: 'wood', c: PAL.warmTint, col: false });
  for (const i of [-1, 1]) {
    k.cyl(i * W * 0.24, f - 0.03, 0, 0.17, 0.03, glow({ e: 6, pw }));
    k.light(i * W * 0.24, f - 0.3, 0, PAL.lampSoft, 0.8, 8, { dir: [0, -1, 0], cone: 150, pw });
  }
  // glass on three and a half sides; front and back stand open in the middle, so there is a way straight through
  for (const j of [-1, 1])
    for (const i of [-1, 1]) {
      const q = W / 2 - 0.9;
      k.pane(i * (0.9 + q / 2), y, (j * D) / 2, q, H, 0.04, { o: 0.08 });
    }
  for (const i of [-1, 1]) k.pane((i * W) / 2, y, 0, 0.04, H, D, { o: 0.08 });
  for (let i = 0; i <= 6; i++)
    for (const j of [-1, 1]) k.box((i / 6 - 0.5) * W, y, (j * D) / 2, 0.06, H, 0.12, brass({ col: i === 0 || i === 6, lod: i % 6 ? 1 : 0 }));
  for (const i of [-1, 1]) for (const j of [-0.17, 0.17]) k.box((i * W) / 2, y, j * D, 0.12, H, 0.06, brass({ col: false, lod: 1 }));
  k.box(0, y + H, 0, W + 2.2, 0.26, D + 2.4, white({ wet: 0.6 }));
  k.box(0, y + H - 0.03, 0, W - 0.2, 0.03, D - 0.2, { m: 'wood', c: PAL.none, col: false });
  for (const j of [-1, 1]) k.box(0, y + H - 0.02, j * (D / 2 + 0.95), W + 1.8, 0.03, 0.05, glow({ e: 1.2, pw }));
  // somebody lives here
  k.detail(1, () => {
    k.box(-W * 0.3, y, -D * 0.2, 0.95, 0.4, 2.2, { m: 'canvas', c: 0x6f7f86 });
    k.box(-W * 0.3 - 0.38, y + 0.4, -D * 0.2, 0.22, 0.42, 2.2, { m: 'canvas', c: 0x6f7f86 });
    k.box(-W * 0.3 + 1.15, y, -D * 0.2, 0.6, 0.34, 1.1, { m: 'wood', c: PAL.woodDark });
    k.box(W * 0.46, y, -0.4, 0.34, 2.1, 3, { m: 'wood', c: PAL.woodDark });
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 9; j++)
        k.box(W * 0.46 - 0.18, y + 0.16 + i * 0.5, -1.7 + j * 0.3 + r() * 0.1, 0.05, 0.2 + r() * 0.14, 0.05 + r() * 0.1, {
          m: 'canvas',
          c: r.pick([PAL.oxblood, PAL.navy, PAL.ochre, PAL.sage, PAL.bone]),
          col: false,
          lod: 2,
        });
    k.cyl(W * 0.3, y, D * 0.32, 0.24, 0.42, { m: 'stucco', c: PAL.terracotta });
    tree(k, W * 0.3, y + 0.4, D * 0.32, 2);
    k.pipe([-W * 0.2, y + H - 0.03, -D * 0.2], [-W * 0.2, y + 1.9, -D * 0.2], 0.008, carbon({ col: false }));
    k.sphere(-W * 0.2, y + 1.82, -D * 0.2, 0.15, glow({ e: 5, ry: 0.11, pw }));
  });
  k.light(-W * 0.2, y + 1.6, -D * 0.2, PAL.lampWarm, 0.9, 11, { halo: 1.2, pw });
  k.light(W * 0.25, y + 2.3, 0.6, PAL.lampSoft, 0.5, 9, { pw });
  for (const i of [-1, 1])
    carbonRail(k, [i * (W / 2 + 0.93), y, -D / 2 - 0.9], [i * (W / 2 + 0.93), y, i < 0 ? D / 2 + 1 : D / 2 - 0.9], { glass: true, pw });
  carbonRail(k, [-W / 2 - 0.9, y, D / 2 + 1.03], [-1.6, y, D / 2 + 1.03], { glass: true, pw });
  k.at([W / 2 + 0.25, 0, 0], HALF, () => flight(k, [-D / 2 - 0.35, 0, 4.4], [-D / 2 - 0.35, y, 0.72], 1.1, 1));
  pvRow(k, 0, y + H + 0.26, 0, W);
}

/** Low solar panels in a row on somebody's roof. */
function pvRow(k, x, y, z, w) {
  for (let i = 0, n = Math.floor(w / 1.9); i < n; i++)
    k.at([x + (i - (n - 1) / 2) * 1.9, y, z], 0, () => {
      k.box(0, 0.12, 0, 1.75, 0.04, 1.1, { m: 'glass', c: 0x1b2f52, pitch: 0.2, lod: 1 });
      k.box(0, 0, -0.4, 1.4, 0.24, 0.05, steel({ col: false, lod: 1 }));
    });
}

function farm(k, r, pw) {
  const W = 8.4,
    D = 3,
    y = 0.3,
    H = 3.2;
  k.box(0, 0, 0, W + 0.1, y, D + 0.1, { m: 'concrete', c: PAL.pale, grime: 0.7 });
  k.box(0, y + H, 0, W + 0.24, 0.2, D + 0.3, white({ wet: 0.6 }));
  pvRow(k, 0, y + H + 0.2, 0, W - 1);
  for (const j of [-1, 1]) {
    k.pane(0, y, (j * D) / 2, W - 0.2, H, 0.04, { o: 0.08 });
    for (let i = 0; i <= 6; i++) k.box((i / 6 - 0.5) * (W - 0.1), y, j * (D / 2 - 0.01), 0.07, H, 0.09, white({ col: false, lod: i % 6 ? 1 : 0 }));
  }
  k.box(-W / 2 + 0.07, y, 0, 0.14, H, D, white());
  k.box(W / 2 - 0.9, y, 0, 1.8, H, D - 0.12, white()); // tanks and pumps at one end
  k.box(W / 2 - 0.9, y + 0.1, D / 2 - 0.02, 0.95, 2.1, 0.04, { m: 'paint', c: PAL.teal, col: false, lod: 1 });
  k.box(W / 2 - 0.56, y + 1, D / 2 + 0.02, 0.03, 0.2, 0.04, steel({ col: false, lod: 2 }));
  status(k, W / 2 - 0.25, y + 1.7, D / 2 - 0.04);
  k.box(W / 2 - 0.9, y + 2.5, D / 2 - 0.03, 1.2, 0.4, 0.03, { m: 'louvre', c: PAL.white, col: false, lod: 1 });
  k.box(-0.9, y, 0, W - 2.4, H - 0.1, 0.7, { m: 'panel', c: 0x59635c, col: false }); // the core with the water tanks
  for (let t = 0; t < 4; t++)
    for (const j of [-1, 1]) {
      const Y = y + 0.25 + t * 0.74,
        L = W - 2.3;
      k.box(-0.9, Y, j * 0.72, L, 0.1, 0.62, white({ col: false }));
      if (t) k.box(-0.9, Y - 0.05, j * 0.62, L - 0.2, 0.04, 0.1, glow({ c: PAL.lampNeutral, e: 1.1, pw }));
      for (let i = 0; i < 9; i++)
        k.bush(-0.9 + (i / 8 - 0.5) * (L - 0.5), Y + 0.19, j * 0.72, 0.27 + r() * 0.06, {
          ry: 0.17 + r() * 0.07,
          c: [PAL.leaf, PAL.leafWarm, PAL.leafDark, 0x6c4a5a][(t + (i > 4 ? 1 : 0)) % 4],
          lod: 1,
        });
    }
  for (const i of [-1, 1]) for (const j of [-1, 1]) k.light(-0.9 + i * 1.8, y + 2.4, j * 1.25, PAL.lampNeutral, 0.2, 8, { pw });
}

function landingDeck(k, r, pw) {
  landingPad(k, 0, -2.4, { r: 3.5, h: 2.6, pw });
  gangway(k, [0, 0.02, 6.1], [0, 2.6, 0.9], { w: 1.7, pw });
  droneCradle(k, 2.9, 3.2, { yaw: 0.6, pw });
  heatPump(k, -2.6, 3, { yaw: HALF, n: 2 });
  for (const s of [-1, 1]) lightBollard(k, s * 1.25, 6.2, { pw });
}

function batteryRoom(k, r, pw) {
  const W = 6,
    D = 3,
    z = -1,
    dark = (o) => ({ m: 'paint', c: 0x3f464c, grime: 0.4, ...o });
  k.box(0, 0, z, W, 0.12, D, { m: 'concrete', c: PAL.grey });
  k.box(0, 0.12, z - D / 2 + 0.06, W, 2.4, 0.12, dark());
  for (const s of [-1, 1]) {
    k.box(s * (W / 2 - 0.06), 0.12, z, 0.12, 2.4, D, dark());
    k.box(s * (W / 2 + 0.004), 0.5, z, 0.02, 1.6, D - 0.5, { m: 'louvre', c: 0x4a5157, col: false, lod: 1 });
  }
  k.box(0, 2.52, z + 0.2, W + 0.5, 0.2, D + 0.7, white({ wet: 0.6 }));
  k.at([0, 0.12, z - 0.7], 0, () => batteryCabinets(k, 0, 0, { n: 6 }));
  k.box(0, 2.47, z + 0.7, W - 1, 0.05, 0.08, glow({ c: PAL.lampNeutral, e: 1.6, pw }));
  k.light(0, 1.9, z + 1.1, PAL.lampNeutral, 0.4, 9, { pw });
  for (const x of [-1.5, 1.5]) {
    k.cyl(x, 2.72, z, 0.6, 0.34, white());
    k.cyl(x, 3.062, z, 0.52, 0.006, { m: 'rubber', c: PAL.black, col: false, lod: 1 });
    for (let i = 0; i < 2; i++) k.box(x, 3.07, z, 1, 0.012, 0.13, carbon({ yaw: i * HALF, an: ANIM.spinY, sd: 0.4, col: false, lod: 2 }));
    for (const q of [0.2, 0.36, 0.5]) k.ring(x, 3.1, z, q, steel({ pitch: HALF, t: 0.014 / q, lod: 2 }));
  }
  k.box(W / 2 - 1, 0.05, z + D / 2 + 1.6, 0.62, 0.5, 3, steel({ wet: 0.4 }));
  for (let i = 0; i < 4; i++) k.box(W / 2 - 1, 0.03, z + D / 2 + 0.4 + i * 0.8, 0.68, 0.54, 0.04, carbon({ col: false, lod: 1 })); // cable trunk
}
