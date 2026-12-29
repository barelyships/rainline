// The catchers: long gutters of steep glass that carry the rain down from the skyscrapers. The city drinks what they catch, and everybody under twenty
// has worked out what else they are good for. The glass is too steep to stand on and too smooth to stop you (F.SURF, see player/controller.js), and in the
// middle runs a channel with water in it, so nobody has to know how to surf: whoever slips off the glass simply slides on.
import { PAL, F } from './kit.js';
import { clamp, lerp, vadd, vsub, vmul, vdot, vlen, vnorm, vcross, vlerp, qLook } from '../core/m.js';
import { rng } from '../core/rng.js';

const GLASS = F.SURF | F.NOWALLRUN | F.NOGRAB | F.SMOOTH,
  UP = [0, 1, 0],
  DEG = Math.PI / 180;
const white = (o) => ({ m: 'stucco', c: 0xe2dfd8, grime: 0.3, ...o });
const steel = (o) => ({ m: 'galv', c: 0xe6ebee, grime: 0.15, ...o });
const glow = (o) => ({ m: 'emit', c: 0xcfeaff, e: 2.2, col: false, ...o });

/** A smooth curve through the points P, cut into pieces of about `step` metres. */
export function smoothPath(P, step = 5) {
  const at = (i) => P[clamp(i, 0, P.length - 1)],
    out = [P[0]];
  for (let i = 0; i + 1 < P.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)],
      n = Math.max(1, Math.round(vlen(vsub(c, b)) / step));
    for (let j = 1; j <= n; j++) {
      const t = j / n;
      out.push(
        [0, 1, 2].map(
          (m) =>
            0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t ** 3),
        ),
      );
    }
  }
  return out;
}

/** A winding way down around (x, z): from height y0 to y1, `turns` times round at radius r, starting at angle a (0 = south, counting towards the east). */
export function helix(x, z, r, y0, y1, turns, a = 0, step = 3.4) {
  const n = Math.round((Math.abs(turns) * Math.PI * 2 * r) / step);
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n,
      b = a + turns * Math.PI * 2 * u;
    return [x + Math.sin(b) * r, lerp(y0, y1, u), z + Math.cos(b) * r];
  });
}

/** The frame of a piece from A to B: d along it, s to the right, u upwards. */
function frame(A, B) {
  const d = vnorm(vsub(B, A)),
    s = vnorm(vcross(d, UP));
  return { d, s, u: vcross(s, d) };
}

/**
 * A gutter along the path `pts` (its channel, from high to low): two walls of glass, `tall` metres from the channel to the rim, `steep` degrees.
 * visor: height of the glass that leans inwards above the rim, 0 for none: then you can fly off, and have to be good.
 * left, right: leave out a wall, to open the way in or out: a list of [from, to] in fractions of the length. legs: metres between two supports, 0 for none; a
 * support reaches down to whatever is below. rims: colour of the two lines of light along the edges.
 */
export function catcher(
  k,
  pts,
  { tall = 5, steep = 54, channel = 1.3, legs = 24, rims = 0xcfeaff, visor = 1.7, pw = 0, name = null, left = [], right = [], lamps = true } = {},
) {
  const c = Math.cos(steep * DEG),
    n = Math.sin(steep * DEG),
    N = pts.length - 1,
    r = rng(name ?? 'catcher'),
    normal = (f, side) => [0, 1, 2].map((m) => -side * f.s[m] * n + f.u[m] * c);
  let run = 0,
    nextLeg = legs * 0.4,
    nextLamp = 6;
  for (let i = 0; i < N; i++) {
    const A = pts[i],
      B = pts[i + 1],
      { d, s, u } = frame(A, B),
      L = vlen(vsub(B, A)),
      t = (i + 0.5) / N,
      before = i ? frame(pts[i - 1], A) : null,
      after = i + 1 < N ? frame(B, pts[i + 2]) : null;
    k.ramp(A, vadd(B, vmul(d, after ? 0.12 : 0)), channel, 0.1, { m: 'galv', c: 0xa9bcc4, wet: 1, grime: 0.1, f: F.SLIDE | F.NOGRAB, s: 'water' });
    for (const [side, gaps] of [
      [1, right],
      [-1, left],
    ]) {
      if (gaps.some(([a, b]) => t > a && t < b)) continue;
      const p = [0, 1, 2].map((m) => side * s[m] * c + u[m] * n),
        up = [0, 1, 2].map((m) => -side * s[m] * n + u[m] * c),
        foot = vadd(vlerp(A, B, 0.5), vmul(s, (side * channel) / 2)),
        T = 0.08;
      // The panes overlap like shingles, laid so that no edge ever faces the one who comes down: where the way turns towards a pane, the next one starts
      // early, hidden behind this one; where it turns away, the next one starts late, and this one runs on in front of it.
      const reach = (f, g) => (tall + channel / 2) * Math.tan(Math.acos(clamp(vdot(f.d, g.d), -1, 1)) / 2) + 0.02,
        towards = (f, g) => vdot(g.d, normal(f, side)) > 0;
      const start = before ? (towards(before, { d }) ? -reach(before, { d }) - tall * Math.abs(d[1]) : reach(before, { d })) : 0,
        end = after ? (towards({ s, u }, after) ? 1 : 2.2) * reach({ d }, after) : 0;
      const along = (start + L + end) / 2 - L / 2,
        deep = 0.3,
        mid = [0, 1, 2].map((m) => foot[m] + (p[m] * (tall - deep)) / 2 - (up[m] * T) / 2 + d[m] * along),
        q = qLook(d, up); // the lower edge disappears under the channel
      k.pane(mid[0], mid[1] - T / 2, mid[2], tall + deep, T, L + end - start, { q, o: 0.13, c: 0xa9dcec, f: GLASS });
      const rim = (P, e = 0) => [0, 1, 2].map((m) => P[m] + (side * s[m] * channel) / 2 + p[m] * (tall + 0.02) - up[m] * (0.07 + e));
      k.beam(rim(A), rim(B), 0.12, 0.12, white({ f: F.NOWALLRUN }));
      k.beam(rim(A, -0.075), rim(B, -0.075), 0.05, 0.03, glow({ c: rims, pw }));
      if (visor) {
        // like a bobsleigh run: above the rim the glass leans inwards, so that nobody leaves by accident
        const lean = 14 * DEG,
          q2 = [0, 1, 2].map((m) => -side * s[m] * Math.sin(lean) + u[m] * Math.cos(lean)),
          top = (P, h) => [0, 1, 2].map((m) => P[m] + (side * s[m] * channel) / 2 + p[m] * tall + q2[m] * h),
          M = vadd(top(vlerp(A, B, 0.5), visor / 2), vmul(d, along));
        k.pane(M[0], M[1] - visor / 2, M[2], 0.06, visor, L + end - start, { q: qLook(d, q2), o: 0.05, c: 0xa9dcec, f: GLASS });
        k.beam(top(A, visor), top(B, visor), 0.05, 0.05, white());
      }
      const low = (P, h, e = 0) => [0, 1, 2].map((m) => P[m] + (side * s[m] * channel) / 2 + p[m] * h - up[m] * (0.1 + e));
      k.detail(1, () => {
        k.beam(low(A, 0.02), low(A, tall), 0.05, 0.09, steel());
        k.beam(low(A, tall * 0.5), low(B, tall * 0.5), 0.03, 0.05, steel());
      }); // ribs, one more than anybody needs
    }
    k.beam(vadd(A, vmul(u, -0.16)), vadd(B, vmul(u, -0.16)), channel * 0.7, 0.16, white());
    run += L;
    if (lamps && run > nextLamp) {
      nextLamp += 22;
      const P = vadd(A, vmul(u, -1.5));
      k.light(...P, PAL.lampCool, 0.55, 10, { pw, halo: 0.8, dir: [0, 1, 0], cone: 170 });
      k.box(P[0], P[1] + 0.95, P[2], 0.3, 0.16, 0.3, glow({ e: 4, pw }));
      k.box(P[0], P[1] + 1.1, P[2], 0.08, 0.3, 0.08, steel({ col: false }));
    }
    if (legs && run > nextLeg) {
      // a white fork that carries the gutter: two arms under the glass, one stem down to a roof or into the water
      nextLeg += legs;
      const P = A,
        arm = (side) => [0, 1, 2].map((m) => P[m] + side * s[m] * (channel / 2 + c * tall * 0.86) + u[m] * n * tall * 0.86 - u[m] * 0.24),
        y = P[1] - 3.4,
        g = floorUnder(k, P[0], y - 1, P[2]);
      for (const side of [-1, 1]) {
        k.beam([P[0], y, P[2]], arm(side), 0.26, 0.4, white({ col: true, f: F.NOWALLRUN }));
        k.beam([P[0], P[1] - 0.2, P[2]], arm(side), 0.12, 0.2, white());
      }
      k.box(P[0], g, P[2], 0.62, y - g + 0.2, 0.62, white({ yaw: Math.atan2(d[0], d[2]) }));
      k.box(P[0], g, P[2], 1.5, 0.4, 1.5, white({ lod: 1 }));
      k.box(P[0], y - 0.5, P[2], 0.66, 0.05, 0.66, glow({ e: 1.4, pw }));
    }
  }
  k.surfs.push({ name, pts, length: run, tall, r: r() });
  return run;
}

/** Height of what has been built under a point, or of the canal bed. */
function floorUnder(k, x, y, z) {
  let best = -6;
  for (const c of k.colliders) {
    if (c.k !== 'box') continue;
    const top = c.p[1] + c.h[1];
    if (top > y || top <= best || Math.abs(c.p[0] - x) > 60 || Math.abs(c.p[2] - z) > 60) continue;
    if (Math.abs(c.q[0]) + Math.abs(c.q[2]) > 0.02) continue;
    const s = 2 * c.q[1] * c.q[3],
      w = 1 - 2 * c.q[1] ** 2,
      dx = x - c.p[0],
      dz = z - c.p[2];
    if (Math.abs(w * dx - s * dz) < c.h[0] && Math.abs(s * dx + w * dz) < c.h[2]) best = top;
  }
  return best;
}
