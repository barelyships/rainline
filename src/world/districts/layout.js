// How districts are written down. Everything is in world coordinates, x to the east and z to the south, so that the numbers in a district file
// are the numbers on the plan that tools/plan.mjs draws.

const { cos, sin, round } = Math,
  HALF = Math.PI / 2;

/** Turning a building so that its street front looks this way. */
const FACING = { s: 0, e: HALF, n: Math.PI, w: -HALF };
const OUT = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

/**
 * A building between x0 and x1, z0 and z1, with its roof at `top`.
 *   preset   one from architecture.js, or null for a plain kit.building()
 *   faces    the side its street front is on: 'n' 'e' 's' 'w'
 *   open     where the parapet is left out: { n: [middle, width], w: [...] }, the middle as a world coordinate. true opens the whole side
 * The result is the building's handle, with two frames to work in:
 *   roof(fn)               world x and z, y = 0 on the roof
 *   wall(side, u, y, fn)   on a wall, at the world coordinate u along it and y above the water; +Z points out of the wall
 */
export function house(k, preset, [x0, x1], [z0, z1], top, { faces = 's', open = {}, ...o } = {}) {
  const yaw = FACING[faces],
    turned = faces === 'e' || faces === 'w',
    c = round(cos(yaw)),
    s = round(sin(yaw)),
    x = (x0 + x1) / 2,
    z = (z0 + z1) / 2;
  const w = turned ? z1 - z0 : x1 - x0,
    d = turned ? x1 - x0 : z1 - z0,
    local = (wx, wz) => [c * wx - s * wz, s * wx + c * wz];
  const gaps = Object.entries(open).flatMap(([side, list]) => {
    const [ox, oz] = OUT[side],
      [lx, lz] = local(ox, oz),
      own = lz > 0.5 ? 's' : lz < -0.5 ? 'n' : lx > 0 ? 'e' : 'w',
      along = side === 'n' || side === 's',
      whole = [along ? x : z, 99];
    return (list === true ? [whole] : Array.isArray(list[0]) ? list : [list]).map(([u, width]) => {
      const p = along ? local(u - x, (oz * (z1 - z0)) / 2) : local((ox * (x1 - x0)) / 2, u - z);
      return { side: own, at: own === 'n' || own === 's' ? p[0] : p[1], w: width };
    });
  });
  const spec = { x, z, w, d, top, yaw, ...(gaps.length ? { gaps } : {}), ...o },
    b = preset ? preset(k, spec) : k.building(spec);
  return Object.assign(b, {
    x0,
    x1,
    z0,
    z1,
    roof: (fn) => k.at([0, b.top, 0], 0, fn),
    wall: (side, u, y, fn) => k.at([side === 'e' ? x1 : side === 'w' ? x0 : u, y, side === 's' ? z1 : side === 'n' ? z0 : u], FACING[side], fn),
  });
}

// ---- routes first -------------------------------------------------------------------------------------------------------------------

/** Where the way from a to b (both [x, z]) crosses the outline of a rectangle: [{ side, u, out }], out = leaving it. */
function crossings([ax, az], [bx, bz], { x0, x1, z0, z1 }) {
  const dx = bx - ax,
    dz = bz - az,
    found = [];
  for (const [side, at, d, lo, hi] of [
    ['w', (x0 - ax) / dx, dx, z0, z1],
    ['e', (x1 - ax) / dx, -dx, z0, z1],
    ['n', (z0 - az) / dz, dz, x0, x1],
    ['s', (z1 - az) / dz, -dz, x0, x1],
  ]) {
    if (!(at >= 0 && at <= 1)) continue;
    const u = side === 'w' || side === 'e' ? az + dz * at : ax + dx * at;
    if (u > lo && u < hi) found.push({ side, u, out: d < 0 });
  }
  return found;
}

/**
 * A whole neighbourhood from two lists.
 *   houses   { name: [preset, [x0, x1], [z0, z1], top, options] }
 *   routes   { name: [[x, z] | [x, y, z], ...] }, points on roofs; where y is missing it is the roof's height
 * Every house opens its parapet where a route crosses it, every route becomes a kit path. Returns the houses by name.
 * through: [[from, to], ...] slides, gangways and other shortcuts that want an opening too, but are no route.
 */
export function town(k, houses, routes, { gap = 4.6, through = [] } = {}) {
  const flat = Object.entries(routes).map(([name, pts]) => [name, pts.map((q) => (q.length === 2 ? q : [q[0], q[2]]))]),
    built = {};
  for (const [name, [preset, xs, zs, top, o = {}]] of Object.entries(houses)) {
    const open = Object.fromEntries(Object.entries(o.open ?? {}).map(([s, l]) => [s, l === true || Array.isArray(l[0]) ? l : [l]])),
      rect = { x0: xs[0], x1: xs[1], z0: zs[0], z1: zs[1] };
    for (const [, pts] of [
      ...through.map(([a, b]) => [
        '',
        [
          [a[0], a.at(-1)],
          [b[0], b.at(-1)],
        ],
      ]),
      ...flat,
    ])
      for (let i = 1; i < pts.length; i++)
        for (const c of crossings(pts[i - 1], pts[i], rect))
          if (open[c.side] !== true && !(open[c.side] ??= []).some(([u, w]) => Math.abs(u - c.u) < w / 2 - 0.8)) open[c.side].push([c.u, gap + 0.8]);
    built[name] = house(k, preset, xs, zs, top, { seed: Object.keys(built).length + 1, ...o, open, name: `${k.district}-${name}` });
  }
  const all = Object.values(built),
    under = (x, z) =>
      all.filter((b) => x >= b.x0 - 0.5 && x <= b.x1 + 0.5 && z >= b.z0 - 0.5 && z <= b.z1 + 0.5).sort((a, b) => b.top - a.top)[0]?.top;
  const lost = [];
  for (const [name, pts] of Object.entries(routes))
    k.path(
      name,
      pts.map((q) => (q.length === 3 ? q : [q[0], under(q[0], q[1]) ?? (lost.push(`${name} at ${q}`), 0), q[1]])),
    );
  if (lost.length) throw new Error(`routes that lead over open water: ${lost.join('; ')}`);
  return built;
}

/** Lamps at the places where a route leaves a roof, so that every jump is lit from the take-off. One in `every` burns before the lantern does. */
export function lampsAtEdges(k, houses, routes, lamp, { every = 3 } = {}) {
  const seen = [];
  let n = 0;
  for (const pts of Object.values(routes))
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        A = [a[0], a.at(-1)],
        B = [b[0], b.at(-1)];
      for (const h of houses)
        for (const c of crossings(A, B, h)) {
          if (!c.out) continue;
          const along = c.side === 'n' || c.side === 's',
            [ox, oz] = OUT[c.side],
            side = n % 2 ? 1 : -1,
            u = c.u + side * 3,
            x = along ? Math.min(h.x1 - 1, Math.max(h.x0 + 1, u)) : (ox > 0 ? h.x1 : h.x0) - ox * 1.1,
            z = along ? (oz > 0 ? h.z1 : h.z0) - oz * 1.1 : Math.min(h.z1 - 1, Math.max(h.z0 + 1, u));
          if (seen.some((s) => Math.hypot(s[0] - x, s[1] - z) < 7)) continue;
          seen.push([x, z]);
          h.roof(() => lamp(k, x, z, { yaw: Math.atan2(ox, oz), pw: n % every ? 1 : 0 }));
          n++;
        }
    }
}

// ---- dressing roofs -----------------------------------------------------------------------------------------------------------------

/**
 * Furnishes a roof the way roofs get furnished: big things in corners and along the edges, small ones in between, and nothing where people run.
 *   things   [[width, depth, where, how many, (k, x, z, yaw) => ...], ...]; where: 'corner', 'edge' (its back to the parapet) or 'any'.
 *            'how many' below one is a chance
 *   clear    metres kept free on either side of every route
 *   taken    [[x, z, radius], ...] places that already hold something
 */
export function dress(k, b, routes, things, { clear = 1.5, taken = [], edge = 0.75 } = {}) {
  const r = k.rand,
    ways = Object.values(routes).flatMap((pts) => pts.slice(1).map((q, i) => [pts[i][0], pts[i].at(-1), q[0], q.at(-1)])),
    rects = [];
  const toWay = (x, z, hx, hz) =>
    ways.every(([ax, az, bx, bz]) => {
      // is the box around (x, z) far enough from every way? Checked along the way, half a metre at a time
      const L = Math.hypot(bx - ax, bz - az),
        n = Math.max(1, Math.ceil(L * 2));
      if (
        Math.max(ax, bx) < x - hx - clear ||
        Math.min(ax, bx) > x + hx + clear ||
        Math.max(az, bz) < z - hz - clear ||
        Math.min(az, bz) > z + hz + clear
      )
        return true;
      for (let i = 0; i <= n; i++) {
        const px = ax + ((bx - ax) * i) / n,
          pz = az + ((bz - az) * i) / n;
        if (Math.hypot(Math.max(0, Math.abs(px - x) - hx), Math.max(0, Math.abs(pz - z) - hz)) < clear) return false;
      }
      return true;
    });
  const free = (x, z, hx, hz) =>
    x - hx > b.x0 + 0.4 &&
    x + hx < b.x1 - 0.4 &&
    z - hz > b.z0 + 0.4 &&
    z + hz < b.z1 - 0.4 &&
    toWay(x, z, hx, hz) &&
    rects.every(([px, pz, qx, qz]) => Math.abs(px - x) > qx + hx + 0.35 || Math.abs(pz - z) > qz + hz + 0.35) &&
    taken.every(([px, pz, q]) => Math.hypot(Math.max(0, Math.abs(px - x) - hx), Math.max(0, Math.abs(pz - z) - hz)) > q);
  b.roof(() => {
    for (const [w, d, where, count, make] of things)
      for (let i = 0, n = count < 1 ? (r.chance(count) ? 1 : 0) : count; i < n; i++)
        for (let tries = 0; tries < 40; tries++) {
          const side = r.int(0, 3),
            turned = side === 1 || side === 3,
            hx = (turned ? d : w) / 2,
            hz = (turned ? w : d) / 2; // sides: 0 back to the north, 1 to the west, 2 to the south, 3 to the east
          let x = r.range(b.x0 + edge + hx, b.x1 - edge - hx),
            z = r.range(b.z0 + edge + hz, b.z1 - edge - hz);
          if (where !== 'any') {
            if (side === 0) z = b.z0 + edge + hz;
            if (side === 2) z = b.z1 - edge - hz;
            if (side === 1) x = b.x0 + edge + hx;
            if (side === 3) x = b.x1 - edge - hx;
          }
          if (where === 'corner') {
            if (turned) z = r.chance(0.5) ? b.z0 + edge + hz : b.z1 - edge - hz;
            else x = r.chance(0.5) ? b.x0 + edge + hx : b.x1 - edge - hx;
          }
          if (!free(x, z, hx, hz)) continue;
          rects.push([x, z, hx, hz]);
          make(k, x, z, side * HALF);
          break;
        }
  });
  return rects;
}
