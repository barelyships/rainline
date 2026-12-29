// Sizes and encodings shared by the offline light bake (tools/bake.mjs) and the renderer. Change these and the bake must be redone.

/** Bounce-light volume: 5 m voxels over the whole city. */
export const VOL = { n: [170, 44, 167], min: [-360, -4, -475], size: [850, 220, 835] };
/** Which lamps matter where: 8 m cells, up to 336 m high so the Spire is covered. */
export const GRID = { n: [107, 42, 105], cell: 8, min: [-360, -8, -480] };
/** How much lamp l matters in the cell whose lowest corner is (x, y, z); 0 = not at all. Spotlights only count where their cone goes. */
export function lampWeight(l, x, y, z) {
  const S = GRID.cell,
    near = (p, a) => Math.min(a + S, Math.max(a, p)) - p,
    dx = near(l.p[0], x),
    dy = near(l.p[1], y),
    dz = near(l.p[2], z),
    d2 = dx * dx + dy * dy + dz * dz,
    r2 = l.r * l.r;
  if (d2 >= r2) return 0;
  if (l.dir && l.cone < 300) {
    const cx = x + S / 2 - l.p[0],
      cy = y + S / 2 - l.p[1],
      cz = z + S / 2 - l.p[2],
      d = Math.sqrt(cx * cx + cy * cy + cz * cz),
      R = S * 0.87;
    if (
      d > R &&
      Math.acos(Math.max(-1, Math.min(1, (cx * l.dir[0] + cy * l.dir[1] + cz * l.dir[2]) / d))) - Math.asin(R / d) > (l.cone * Math.PI) / 360
    )
      return 0;
  }
  return (l.i / (d2 + 2)) * (1 - d2 / r2);
}
/** Each lamp's shadow is a TILE x TILE octahedral map with a one-texel border, packed into rows of an ATLAS-wide texture. */
export const TILE = 48;
export const ATLAS = 2016;

/** Light is stored logarithmically in 8 bits: fine steps in the dark, up to about 20 in the bright. GLSL twin: decodeLight(). */
export const encodeLight = (x) => Math.max(0, Math.min(255, Math.round((Math.log2(1 + Math.max(0, x) * 50) / 10) * 255)));

/** Texel (x, y) of an octahedral tile -> unit direction [x, y, z]; +Y is the centre of the map. Border texels wrap around the edge. */
export function octDir(x, y) {
  let u = ((x - 0.5) / (TILE - 2)) * 2 - 1,
    v = ((y - 0.5) / (TILE - 2)) * 2 - 1;
  if (u > 1) {
    u = 2 - u;
    v = -v;
  } else if (u < -1) {
    u = -2 - u;
    v = -v;
  }
  if (v > 1) {
    v = 2 - v;
    u = -u;
  } else if (v < -1) {
    v = -2 - v;
    u = -u;
  }
  let dx = u,
    dz = v;
  const dy = 1 - Math.abs(u) - Math.abs(v);
  if (dy < 0) {
    dx = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1);
    dz = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
  }
  const l = Math.hypot(dx, dy, dz);
  return [dx / l, dy / l, dz / l];
}

/** Fingerprint of everything that affects the bake, so a stale file is noticed and ignored. */
export function worldHash(kit) {
  let h = 2166136261;
  const add = (n) => {
    h ^= Math.round(n * 100) | 0;
    h = Math.imul(h, 16777619);
  };
  for (const l of kit.lights) {
    l.p.forEach(add);
    l.c.forEach(add);
    add(l.i);
    add(l.r);
    add(l.pw);
    add(l.shadow ? 1 : 0);
    if (l.dir) l.dir.forEach(add);
    add(l.cone);
  }
  for (const i of kit.inst)
    if (i.lod < 2) {
      i.p.forEach(add);
      i.k.forEach(add);
      add(i.m);
    }
  return h >>> 0;
}
