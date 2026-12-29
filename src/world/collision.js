// Collision against the static city: oriented boxes and capped cylinders of any rotation, kept in flat typed arrays.
//
// Broadphase: a uniform grid in XZ. Every cell has two lists of colliders.
//   tight  the ones whose bounds touch the cell; long rays walk from cell to cell through these
//   near   the ones whose bounds come within NEAR metres of the cell; a body standing anywhere in the cell finds everything
//          it can touch in this single list, which keeps a simulation step in the low microseconds
//
// Narrow phase: exact, no sphere approximations. Bodies are upright capsules, so contacts are a closest-point problem between a
// vertical segment and a convex shape. Most of the city is upright, and upright shapes have cheap closed-form answers.
//
// Queries never allocate when the caller passes an `out` object, so the autopilot can afford thousands of simulated seconds.

import { qNorm, qRot, clamp } from '../core/m.js';

const NEVER_STAND = 64; // F.SURF in kit.js: steep glass, not even its narrow upper edge is a floor
const CELL = 3; // grid cell in metres
const NEAR = 1.6; // reach of the `near` lists; the largest radius capsule() and support() accept
const MAX_CELLS = 1.5e6; // cells grow beyond CELL when a stray far-away collider would blow up the grid
const EPS = 1e-9;
const TOUCH = 1e-6; // closer than this counts as inside: the direction of a shorter vector would be rounding noise

/** Steepest walkable slope, as the y component of its normal (48 degrees). */
export const WALKABLE = Math.cos((48 * Math.PI) / 180);

const UPRIGHT_BOX = 0,
  TILTED_BOX = 1,
  UPRIGHT_CYL = 2,
  TILTED_CYL = 3;

/** Reusable list of capsule contacts. Normals point out of the geometry; (px, py, pz) is the closest point on it (a rough one when depth > radius). */
export class Contacts {
  constructor(max = 24) {
    this.max = max;
    this.n = 0;
    for (const k of ['nx', 'ny', 'nz', 'px', 'py', 'pz', 'depth']) this[k] = new Float64Array(max);
    this.id = new Int32Array(max); // index into world.colliders
    this.corner = new Uint8Array(max); // 1 when a vertical edge or a slim post was touched, not a flat side
  }
}

// Results of the narrow-phase functions below. Module-level scratch, so that nothing has to be allocated.
let hitT = 0,
  hitX = 0,
  hitY = 0,
  hitZ = 0; // ray: distance and normal
let sepD = 0,
  sepX = 0,
  sepY = 0,
  sepZ = 0,
  sepCorner = 0,
  sepAlong = 0; // separation (negative = overlap), direction, metres along the segment
let topY = 0,
  topOverhang = 0; // nearest top surface
let restY = 0,
  restX = 0,
  restN = 1,
  restZ = 0,
  restFirm = false; // resting height and normal; firm = standing, not just leaning on an edge

export class CollisionWorld {
  /** colliders: kit.colliders, `{k:'box', p, q, h:[x,y,z], f, s}` and `{k:'cyl', p, q, r, hh, f, s}` (cylinder axis = local Y). */
  constructor(colliders = []) {
    const n = colliders.length;
    this.colliders = colliders;
    this.shape = new Uint8Array(n);
    this.flags = new Uint16Array(n);
    this.centre = new Float64Array(n * 3);
    this.axes = new Float64Array(n * 9); // local x, y and z axis in world space, three numbers each
    this.half = new Float64Array(n * 3); // half extents; cylinders use (r, half height, r)
    this.bounds = new Float64Array(n * 6); // min x, y, z, max x, y, z
    for (let i = 0; i < n; i++) this._store(i, colliders[i]);
    this._buildGrid();
    this._seen = new Uint32Array(n); // which ray last tested a collider, so each is tested once per ray
    this._rayId = 0;
  }

  // ---- building ---------------------------------------------------------------------------------------------------

  _store(i, col) {
    const q = qNorm(col.q),
      isCyl = col.k === 'cyl';
    const axes = [qRot(q, [1, 0, 0]), qRot(q, [0, 1, 0]), qRot(q, [0, 0, 1])];
    let half = isCyl ? [col.r, col.hh, col.r] : [...col.h];
    if (!isCyl) half = sortUpAxisFirst(axes, half);
    if (axes[1][1] < 0) axes[1] = axes[1].map((v) => -v);
    const upright = axes[1][1] > 1 - EPS;
    if (upright) straighten(axes);
    this.shape[i] = isCyl ? (upright ? UPRIGHT_CYL : TILTED_CYL) : upright ? UPRIGHT_BOX : TILTED_BOX;
    this.flags[i] = col.f ?? 0;
    this.centre.set(col.p, i * 3);
    this.half.set(half, i * 3);
    this.axes.set(axes.flat(), i * 9);
    for (let k = 0; k < 3; k++) {
      const ay = axes[1][k];
      const reach = isCyl
        ? Math.abs(ay) * half[1] + half[0] * Math.sqrt(Math.max(0, 1 - ay * ay))
        : Math.abs(axes[0][k]) * half[0] + Math.abs(ay) * half[1] + Math.abs(axes[2][k]) * half[2];
      this.bounds[i * 6 + k] = col.p[k] - reach;
      this.bounds[i * 6 + 3 + k] = col.p[k] + reach;
    }
  }

  _buildGrid() {
    const n = this.colliders.length,
      b = this.bounds;
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (let i = 0; i < n * 6; i += 6) {
      x0 = Math.min(x0, b[i]);
      z0 = Math.min(z0, b[i + 2]);
      x1 = Math.max(x1, b[i + 3]);
      z1 = Math.max(z1, b[i + 5]);
    }
    if (n === 0) x0 = z0 = x1 = z1 = 0;
    const w = x1 - x0 + 0.02,
      d = z1 - z0 + 0.02;
    this.cell = Math.max(CELL, Math.sqrt((w * d) / MAX_CELLS));
    this.inv = 1 / this.cell;
    this.x0 = x0 - 0.01;
    this.z0 = z0 - 0.01;
    this.nx = Math.ceil(w * this.inv);
    this.nz = Math.ceil(d * this.inv);
    this.tight = this._lists(0);
    this.near = this._lists(NEAR);
    // Rays skip a cell when they pass above everything in it, which makes looking at the sky nearly free.
    this.cellTop = new Float64Array(this.nx * this.nz).fill(-Infinity);
    for (let c = 0; c < this.cellTop.length; c++) {
      for (let k = this.tight.start[c]; k < this.tight.start[c + 1]; k++) this.cellTop[c] = Math.max(this.cellTop[c], b[this.tight.item[k] * 6 + 4]);
    }
  }

  /** Per-cell lists of the colliders whose bounds, grown by `margin`, touch the cell: items of cell c are item[start[c] .. start[c+1]). */
  _lists(margin) {
    const n = this.colliders.length,
      b = this.bounds,
      start = new Int32Array(this.nx * this.nz + 1);
    const each = (fn) => {
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        const ax = this._ix(b[o] - margin),
          bx = this._ix(b[o + 3] + margin),
          az = this._iz(b[o + 2] - margin),
          bz = this._iz(b[o + 5] + margin);
        for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) fn(z * this.nx + x, i);
      }
    };
    each((c) => {
      start[c + 1]++;
    });
    for (let c = 0; c < start.length - 1; c++) start[c + 1] += start[c];
    const total = start[start.length - 1],
      fill = start.slice(),
      item = new Int32Array(total);
    // The height range sits next to the index: most candidates are rejected on height without touching anything else.
    const lo = new Float32Array(total),
      hi = new Float32Array(total);
    each((c, i) => {
      const k = fill[c]++;
      item[k] = i;
      lo[k] = b[i * 6 + 1] - 0.001;
      hi[k] = b[i * 6 + 4] + 0.001;
    });
    return { start, item, lo, hi };
  }

  _ix(x) {
    return clamp(Math.floor((x - this.x0) * this.inv), 0, this.nx - 1);
  }
  _iz(z) {
    return clamp(Math.floor((z - this.z0) * this.inv), 0, this.nz - 1);
  }

  // ---- rays -------------------------------------------------------------------------------------------------------

  /**
   * First surface along a ray, or null. The direction should be a unit vector; t is then in metres.
   * Shapes the ray starts inside of are passed through. `col` is the collider record from the kit, `id` its index.
   * ignoreFlags: colliders with any of these F flags are skipped. Pass `out` to reuse a result object.
   */
  raycast(ox, oy, oz, dx, dy, dz, max, ignoreFlags = 0, out = {}) {
    const id = this._nearestAlong(ox, oy, oz, dx, dy, dz, max, ignoreFlags);
    if (id < 0) return null;
    out.t = hitT;
    out.x = ox + dx * hitT;
    out.y = oy + dy * hitT;
    out.z = oz + dz * hitT;
    out.nx = hitX;
    out.ny = hitY;
    out.nz = hitZ;
    out.id = id;
    out.col = this.colliders[id];
    return out;
  }

  /** Highest surface at or below fromY straight under (x, z): `{y, col, id}` or null. */
  ground(x, z, fromY, maxDrop = 200, out = {}) {
    const id = this._nearestAlong(x, fromY + 1e-4, z, 0, -1, 0, maxDrop + 1e-4, 0);
    if (id < 0) return null;
    out.y = fromY + 1e-4 - hitT;
    out.id = id;
    out.col = this.colliders[id];
    return out;
  }

  /** Walks the grid cells under the ray. Leaves distance and normal in hitT, hitX.. and returns the collider index or -1. */
  _nearestAlong(ox, oy, oz, dx, dy, dz, max, ignoreFlags) {
    if (!(dx * dx + dy * dy + dz * dz > 0) || Number.isNaN(ox + oy + oz)) return -1; // no direction: also catches NaN, which would walk the grid forever
    const { cell, nx, nz, x0, z0 } = this,
      x1 = x0 + nx * cell,
      z1 = z0 + nz * cell,
      ivx = 1 / dx,
      ivz = 1 / dz;
    // clip the ray to the grid
    let t = 0,
      end = max;
    if (dx !== 0) {
      const a = (x0 - ox) * ivx,
        b = (x1 - ox) * ivx;
      t = Math.max(t, Math.min(a, b));
      end = Math.min(end, Math.max(a, b));
    } else if (ox < x0 || ox > x1) return -1;
    if (dz !== 0) {
      const a = (z0 - oz) * ivz,
        b = (z1 - oz) * ivz;
      t = Math.max(t, Math.min(a, b));
      end = Math.min(end, Math.max(a, b));
    } else if (oz < z0 || oz > z1) return -1;
    if (t > end) return -1;

    let ix = this._ix(ox + dx * t),
      iz = this._iz(oz + dz * t);
    const stepX = dx > 0 ? 1 : -1,
      stepZ = dz > 0 ? 1 : -1;
    const deltaX = Math.abs(cell * ivx),
      deltaZ = Math.abs(cell * ivz);
    let nextX = dx !== 0 ? (x0 + (ix + (dx > 0 ? 1 : 0)) * cell - ox) * ivx : Infinity;
    let nextZ = dz !== 0 ? (z0 + (iz + (dz > 0 ? 1 : 0)) * cell - oz) * ivz : Infinity;

    const { start, item } = this.tight,
      seen = this._seen,
      rayId = (this._rayId = (this._rayId + 1) >>> 0);
    let best = -1,
      bestT = max,
      bx = 0,
      by = 0,
      bz = 0;
    for (;;) {
      const leave = Math.min(nextX, nextZ, bestT),
        c = iz * nx + ix;
      if (Math.min(oy + dy * t, oy + dy * leave) <= this.cellTop[c]) {
        for (let k = start[c], e = start[c + 1]; k < e; k++) {
          const i = item[k];
          if (seen[i] === rayId) continue;
          seen[i] = rayId;
          if (this.flags[i] & ignoreFlags || !this._rayMeetsBounds(i, ox, oy, oz, dx, dy, dz, bestT)) continue;
          if (this._rayShape(i, ox, oy, oz, dx, dy, dz, bestT)) {
            best = i;
            bestT = hitT;
            bx = hitX;
            by = hitY;
            bz = hitZ;
          }
        }
      }
      t = leave;
      if (t >= bestT || t >= end) break;
      if (nextX < nextZ) {
        ix += stepX;
        nextX += deltaX;
        if (ix < 0 || ix >= nx) break;
      } else {
        iz += stepZ;
        nextZ += deltaZ;
        if (iz < 0 || iz >= nz) break;
      }
    }
    hitT = bestT;
    hitX = bx;
    hitY = by;
    hitZ = bz;
    return best;
  }

  _rayMeetsBounds(i, ox, oy, oz, dx, dy, dz, max) {
    const b = this.bounds,
      o = i * 6;
    let t0 = 0,
      t1 = max;
    if (dx !== 0) {
      const a = (b[o] - ox) / dx,
        c = (b[o + 3] - ox) / dx;
      t0 = Math.max(t0, Math.min(a, c));
      t1 = Math.min(t1, Math.max(a, c));
    } else if (ox < b[o] || ox > b[o + 3]) return false;
    if (dy !== 0) {
      const a = (b[o + 1] - oy) / dy,
        c = (b[o + 4] - oy) / dy;
      t0 = Math.max(t0, Math.min(a, c));
      t1 = Math.min(t1, Math.max(a, c));
    } else if (oy < b[o + 1] || oy > b[o + 4]) return false;
    if (dz !== 0) {
      const a = (b[o + 2] - oz) / dz,
        c = (b[o + 5] - oz) / dz;
      t0 = Math.max(t0, Math.min(a, c));
      t1 = Math.min(t1, Math.max(a, c));
    } else if (oz < b[o + 2] || oz > b[o + 5]) return false;
    return t0 <= t1 + 1e-7;
  }

  /** Exact ray test against one shape, in its local frame. */
  _rayShape(i, ox, oy, oz, dx, dy, dz, max) {
    const c = this.centre,
      a = this.axes,
      h = this.half,
      o = i * 3,
      m = i * 9;
    const x = ox - c[o],
      y = oy - c[o + 1],
      z = oz - c[o + 2];
    const lx = x * a[m] + y * a[m + 1] + z * a[m + 2],
      ly = x * a[m + 3] + y * a[m + 4] + z * a[m + 5],
      lz = x * a[m + 6] + y * a[m + 7] + z * a[m + 8];
    const vx = dx * a[m] + dy * a[m + 1] + dz * a[m + 2],
      vy = dx * a[m + 3] + dy * a[m + 4] + dz * a[m + 5],
      vz = dx * a[m + 6] + dy * a[m + 7] + dz * a[m + 8];
    const hit =
      this.shape[i] < UPRIGHT_CYL
        ? rayBox(lx, ly, lz, vx, vy, vz, h[o], h[o + 1], h[o + 2], max)
        : rayCylinder(lx, ly, lz, vx, vy, vz, h[o], h[o + 1], max);
    if (!hit) return false;
    const nx = hitX,
      ny = hitY,
      nz = hitZ;
    hitX = nx * a[m] + ny * a[m + 3] + nz * a[m + 6];
    hitY = nx * a[m + 1] + ny * a[m + 4] + nz * a[m + 7];
    hitZ = nx * a[m + 2] + ny * a[m + 5] + nz * a[m + 8];
    return true;
  }

  // ---- bodies -----------------------------------------------------------------------------------------------------

  /**
   * Contacts of an upright capsule whose lowest point is (x, y, z). Every overlapping collider gives one contact with the
   * shortest way out: an exact closest-point normal while the capsule's axis is outside, the least penetrating side when it is not.
   */
  capsule(x, y, z, r, h, out = new Contacts()) {
    const { start, item, lo, hi } = this.near,
      c = this._iz(z) * this.nx + this._ix(x),
      top = y + h,
      b = this.bounds;
    out.n = 0;
    for (let k = start[c], e = start[c + 1]; k < e; k++) {
      if (hi[k] < y || lo[k] > top) continue;
      const i = item[k],
        o = i * 6;
      if (b[o] > x + r || b[o + 3] < x - r || b[o + 2] > z + r || b[o + 5] < z - r) continue;
      this._separation(i, x, y + r, z, h - 2 * r);
      const depth = r - sepD;
      if (depth <= 0 || out.n === out.max) continue;
      const j = out.n++;
      out.id[j] = i;
      out.depth[j] = depth;
      out.corner[j] = sepCorner;
      out.nx[j] = sepX;
      out.ny[j] = sepY;
      out.nz[j] = sepZ;
      out.px[j] = x - sepX * sepD;
      out.py[j] = y + r + sepAlong - sepY * sepD;
      out.pz[j] = z - sepZ * sepD;
    }
    return out;
  }

  /**
   * What an upright body of radius r at (x, y, z) stands on, looking `up` above and `down` below its feet.
   * The body's round bottom rolls over edges, so the height it finds changes smoothly over kerbs, stairs and crests; but once it is
   * up, it stands flat until its centre hangs more than `lip` over the edge. Returns false when there is nothing to stand on.
   * out: {y, nx, ny, nz, id, firm}; firm is false while the body is only leaning on the edge of something it is climbing.
   */
  support(x, y, z, r, up, down, lip, out) {
    const { start, item, lo, hi } = this.near,
      c = this._iz(z) * this.nx + this._ix(x),
      b = this.bounds;
    let found = false;
    out.y = -Infinity;
    for (let k = start[c], e = start[c + 1]; k < e; k++) {
      if (hi[k] < y - down || lo[k] > y + up) continue;
      const i = item[k],
        o = i * 6;
      if (this.flags[i] & NEVER_STAND) continue;
      if (b[o] > x + r || b[o + 3] < x - r || b[o + 2] > z + r || b[o + 5] < z - r) continue;
      if (!this._rest(i, x, y, z, r, up, down, lip) || restY <= out.y) continue;
      found = true;
      out.y = restY;
      out.nx = restX;
      out.ny = restN;
      out.nz = restZ;
      out.id = i;
      out.firm = restFirm;
    }
    return found;
  }

  /** Height of the top surface of collider i at the place closest to (x, z). */
  topNear(i, x, z) {
    this._top(i, x, z);
    return topY;
  }

  /** True when collider i has a top a body can stand on. */
  hasWalkableTop(i) {
    return !(this.flags[i] & NEVER_STAND) && (this.shape[i] !== TILTED_BOX || this.axes[i * 9 + 4] >= WALKABLE);
  }

  /** True when a body at (x, y, z) could step up onto collider i, that is, when support() would lift it there. Everything else is a wall. */
  isStep(i, x, y, z, r, up, lip) {
    return this.shape[i] === UPRIGHT_BOX || this.shape[i] === UPRIGHT_CYL ? this.topNear(i, x, z) <= y + up : this._rest(i, x, y, z, r, up, r, lip);
  }

  _rest(i, x, y, z, r, up, down, lip) {
    const kind = this.shape[i];
    return kind === UPRIGHT_BOX || kind === UPRIGHT_CYL
      ? this._restOnFlatTop(i, x, y, z, r, up, down, lip)
      : this._restOnSlope(i, x, y, z, r, up, down);
  }

  _restOnFlatTop(i, x, y, z, r, up, down, lip) {
    this._top(i, x, z);
    const d = topOverhang;
    if (d >= r || topY > y + up || topY < y - down) return false;
    restX = 0;
    restN = 1;
    restZ = 0;
    restFirm = d <= lip;
    if (restFirm && y >= topY - 0.02) {
      restY = topY;
      return true;
    }
    restY = topY - r + Math.sqrt(r * r - d * d);
    return restY > y - EPS;
  }

  /** Lowers a sphere onto a tilted shape. Newton steps cannot overshoot, because the distance to a convex shape is convex along the way down. */
  _restOnSlope(i, x, y, z, r, up, down) {
    let feet = y + up + r; // start with clearance: near its high end a ramp reaches further up than right here
    for (let n = 0; n < 20; n++) {
      this._separation(i, x, feet + r, z, 0);
      const gap = sepD - r;
      if (gap < 1e-7) {
        if (n === 0) return false; // overlaps even up there: a wall, not a floor
        break;
      }
      if (sepY < 0.02) return false;
      feet -= gap / sepY;
      if (feet < y - down) return false;
    }
    if (feet > y + up) return false;
    restY = feet;
    restFirm = sepY >= WALKABLE;
    if (restFirm) {
      restX = sepX;
      restN = sepY;
      restZ = sepZ;
      return true;
    }
    restX = 0;
    restN = 1;
    restZ = 0;
    return feet > y - EPS && this.hasWalkableTop(i) && this.topNear(i, x, z) <= y + up;
  }

  /** Nearest point of the top surface: height in topY, horizontal distance outside the footprint in topOverhang (upright shapes only). */
  _top(i, x, z) {
    const c = this.centre,
      a = this.axes,
      h = this.half,
      o = i * 3,
      m = i * 9,
      kind = this.shape[i];
    const dx = x - c[o],
      dz = z - c[o + 2],
      hx = h[o],
      hy = h[o + 1],
      hz = h[o + 2];
    topOverhang = 0;
    if (kind === UPRIGHT_BOX) {
      const ex = Math.max(0, Math.abs(dx * a[m] + dz * a[m + 2]) - hx),
        ez = Math.max(0, Math.abs(dx * a[m + 6] + dz * a[m + 8]) - hz);
      topOverhang = Math.sqrt(ex * ex + ez * ez);
      topY = c[o + 1] + hy;
    } else if (kind === UPRIGHT_CYL) {
      topOverhang = Math.max(0, Math.sqrt(dx * dx + dz * dz) - hx);
      topY = c[o + 1] + hy;
    } else {
      const ux = a[m + 3],
        uy = a[m + 4],
        uz = a[m + 5];
      if (kind === TILTED_CYL && uy < WALKABLE) {
        // lying pipe: its top is a line, the axis shifted up by the radius
        const lean = Math.sqrt(1 - uy * uy),
          s = clamp((dx * ux + dz * uz) / (lean * lean) + (hx * uy) / lean, -hy, hy);
        topY = c[o + 1] + hx * lean + uy * s;
        return;
      }
      // drop the point onto the top face's plane, then pull it back inside the face
      const px = dx - ux * hy,
        pz = dz - uz * hy,
        py = -(px * ux + pz * uz) / uy;
      if (kind === TILTED_CYL) {
        const len = Math.sqrt(px * px + py * py + pz * pz);
        topY = c[o + 1] + uy * hy + py * (len > hx ? hx / len : 1);
      } else {
        const s = clamp(px * a[m] + py * a[m + 1] + pz * a[m + 2], -hx, hx),
          t = clamp(px * a[m + 6] + py * a[m + 7] + pz * a[m + 8], -hz, hz);
        topY = c[o + 1] + uy * hy + a[m + 1] * s + a[m + 7] * t;
      }
    }
  }

  // ---- closest points ---------------------------------------------------------------------------------------------

  /**
   * Separation between collider i and the vertical segment from (x, y, z) to (x, y + len, z).
   * sepD: distance, negative when the segment is inside; (sepX, sepY, sepZ): unit direction out of the collider.
   */
  _separation(i, x, y, z, len) {
    const kind = this.shape[i];
    sepCorner = 0;
    if (kind === UPRIGHT_BOX) this._sepUprightBox(i, x, y, z, len);
    else if (kind === UPRIGHT_CYL) this._sepUprightCyl(i, x, y, z, len);
    else if (kind === TILTED_BOX) this._sepTiltedBox(i, x, y, z, len);
    else this._sepTiltedCyl(i, x, y, z, len);
  }

  _sepUprightBox(i, x, y, z, len) {
    const c = this.centre,
      a = this.axes,
      h = this.half,
      o = i * 3,
      m = i * 9;
    const dx = x - c[o],
      dz = z - c[o + 2],
      ax = a[m],
      az = a[m + 2],
      bx = a[m + 6],
      bz = a[m + 8];
    const hx = h[o],
      hy = h[o + 1],
      hz = h[o + 2],
      bottom = c[o + 1] - hy,
      top = c[o + 1] + hy;
    const lx = dx * ax + dz * az,
      lz = dx * bx + dz * bz;
    const ex = lx > hx ? lx - hx : lx < -hx ? lx + hx : 0,
      ez = lz > hz ? lz - hz : lz < -hz ? lz + hz : 0;
    const ey = verticalGap(y, len, bottom, top);
    const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (d > EPS) {
      sepD = d;
      sepY = ey / d;
      sepX = (ex * ax + ez * bx) / d;
      sepZ = (ex * az + ez * bz) / d;
      sepCorner = ex !== 0 && ez !== 0 ? 1 : 0;
      return;
    }
    // the axis runs through the box: leave by the nearest side
    const outX = hx - Math.abs(lx),
      outZ = hz - Math.abs(lz),
      outUp = top - y,
      outDown = y + len - bottom;
    const least = Math.min(outX, outZ, outUp, outDown);
    sepD = -least;
    sepX = 0;
    sepY = 0;
    sepZ = 0;
    if (least === outUp) sepY = 1;
    else if (least === outDown) sepY = -1;
    else if (least === outX) {
      const s = lx < 0 ? -1 : 1;
      sepX = ax * s;
      sepZ = az * s;
    } else {
      const s = lz < 0 ? -1 : 1;
      sepX = bx * s;
      sepZ = bz * s;
    }
  }

  _sepUprightCyl(i, x, y, z, len) {
    const c = this.centre,
      h = this.half,
      o = i * 3,
      R = h[o],
      bottom = c[o + 1] - h[o + 1],
      top = c[o + 1] + h[o + 1];
    const dx = x - c[o],
      dz = z - c[o + 2],
      rho = Math.sqrt(dx * dx + dz * dz);
    const ux = rho > EPS ? dx / rho : 1,
      uz = rho > EPS ? dz / rho : 0;
    const er = Math.max(0, rho - R),
      ey = verticalGap(y, len, bottom, top),
      d = Math.sqrt(er * er + ey * ey);
    if (d > EPS) {
      sepD = d;
      sepX = (ux * er) / d;
      sepY = ey / d;
      sepZ = (uz * er) / d;
      sepCorner = er > 0 && R < 0.6 ? 1 : 0;
      return;
    }
    const outR = R - rho,
      outUp = top - y,
      outDown = y + len - bottom,
      least = Math.min(outR, outUp, outDown);
    sepD = -least;
    sepX = 0;
    sepY = 0;
    sepZ = 0;
    if (least === outUp) sepY = 1;
    else if (least === outDown) sepY = -1;
    else {
      sepX = ux;
      sepZ = uz;
    }
  }

  /**
   * The squared distance from a point sliding along the segment to a box is convex and piecewise quadratic. Its derivative is
   * piecewise linear with kinks where the point crosses a face plane, so bracketing the root between kinks gives the exact answer.
   */
  _sepTiltedBox(i, x, y, z, len) {
    const c = this.centre,
      a = this.axes,
      h = this.half,
      o = i * 3,
      m = i * 9;
    const wx = x - c[o],
      wy = y - c[o + 1],
      wz = z - c[o + 2],
      hx = h[o],
      hy = h[o + 1],
      hz = h[o + 2];
    const px = wx * a[m] + wy * a[m + 1] + wz * a[m + 2],
      py = wx * a[m + 3] + wy * a[m + 4] + wz * a[m + 5],
      pz = wx * a[m + 6] + wy * a[m + 7] + wz * a[m + 8];
    const vx = len * a[m + 1],
      vy = len * a[m + 4],
      vz = len * a[m + 7];
    let lo = 0,
      hi = 1,
      gLo = boxSlope(0, px, py, pz, vx, vy, vz, hx, hy, hz),
      gHi = boxSlope(1, px, py, pz, vx, vy, vz, hx, hy, hz),
      t = 0;
    if (gLo < 0 && gHi <= 0) t = 1;
    else if (gLo < 0) {
      for (let k = 0; k < 6; k++) {
        const v = k < 2 ? vx : k < 4 ? vy : vz,
          p = k < 2 ? px : k < 4 ? py : pz,
          e = k < 2 ? hx : k < 4 ? hy : hz;
        const kink = ((k & 1 ? e : -e) - p) / v;
        if (!(kink > lo && kink < hi)) continue;
        const g = boxSlope(kink, px, py, pz, vx, vy, vz, hx, hy, hz);
        if (g < 0) {
          lo = kink;
          gLo = g;
        } else {
          hi = kink;
          gHi = g;
        }
      }
      t = gHi > gLo ? lo - (gLo * (hi - lo)) / (gHi - gLo) : lo;
    }
    sepAlong = t * len;
    const ex = outside(px + vx * t, hx),
      ey = outside(py + vy * t, hy),
      ez = outside(pz + vz * t, hz),
      d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (d < TOUCH) {
      this._leaveTiltedBox(i, wx, wz, px, py, pz, vx, vy, vz);
      return;
    }
    sepD = d;
    sepX = (ex * a[m] + ey * a[m + 3] + ez * a[m + 6]) / d;
    sepY = (ex * a[m + 1] + ey * a[m + 4] + ez * a[m + 7]) / d;
    sepZ = (ex * a[m + 2] + ey * a[m + 5] + ez * a[m + 8]) / d;
  }

  /** Shortest push that takes a segment out of a box: try its three face axes and the three axes perpendicular to segment and box edge. */
  _leaveTiltedBox(i, wx, wz, px, py, pz, vx, vy, vz) {
    const a = this.axes,
      h = this.half,
      o = i * 3,
      m = i * 9;
    let least = Infinity;
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? px : k === 1 ? py : pz,
        v = k === 0 ? vx : k === 1 ? vy : vz,
        e = h[o + k],
        n = m + k * 3;
      const outPos = e - Math.min(p, p + v),
        outNeg = e + Math.max(p, p + v),
        s = outPos <= outNeg ? 1 : -1,
        push = Math.min(outPos, outNeg);
      if (push < least) {
        least = push;
        sepX = a[n] * s;
        sepY = a[n + 1] * s;
        sepZ = a[n + 2] * s;
      }
      // up x axis: horizontal, so the vertical segment projects onto it as a single point
      const l = Math.sqrt(a[n] * a[n] + a[n + 2] * a[n + 2]);
      if (l < 1e-4) continue;
      const cx = a[n + 2] / l,
        cz = -a[n] / l,
        at = wx * cx + wz * cz;
      let extent = 0;
      for (let j = 0; j < 3; j++) extent += Math.abs(cx * a[m + j * 3] + cz * a[m + j * 3 + 2]) * h[o + j];
      if (extent - Math.abs(at) < least) {
        least = extent - Math.abs(at);
        const side = at < 0 ? -1 : 1;
        sepX = cx * side;
        sepY = 0;
        sepZ = cz * side;
      }
    }
    sepD = -least;
  }

  /** Same idea as for boxes, but the curved side needs a search: halve the interval on the sign of the derivative. */
  _sepTiltedCyl(i, x, y, z, len) {
    const c = this.centre,
      a = this.axes,
      h = this.half,
      o = i * 3,
      m = i * 9,
      R = h[o],
      hh = h[o + 1];
    const wx = x - c[o],
      wy = y - c[o + 1],
      wz = z - c[o + 2];
    const px = wx * a[m] + wy * a[m + 1] + wz * a[m + 2],
      py = wx * a[m + 3] + wy * a[m + 4] + wz * a[m + 5],
      pz = wx * a[m + 6] + wy * a[m + 7] + wz * a[m + 8];
    const vx = len * a[m + 1],
      vy = len * a[m + 4],
      vz = len * a[m + 7];
    let t = 0;
    if (cylinderSlope(0, px, py, pz, vx, vy, vz, R, hh) < 0) {
      if (cylinderSlope(1, px, py, pz, vx, vy, vz, R, hh) <= 0) t = 1;
      else {
        let lo = 0,
          hi = 1;
        for (let k = 0; k < 26; k++) {
          t = (lo + hi) / 2;
          if (cylinderSlope(t, px, py, pz, vx, vy, vz, R, hh) < 0) lo = t;
          else hi = t;
        }
      }
    }
    sepAlong = t * len;
    const qx = px + vx * t,
      qy = py + vy * t,
      qz = pz + vz * t,
      rho = Math.sqrt(qx * qx + qz * qz),
      er = Math.max(0, rho - R),
      ey = outside(qy, hh),
      d = Math.sqrt(er * er + ey * ey);
    if (d < TOUCH) {
      this._leaveTiltedCyl(i, x, y, z, len, px, pz, vx, vz);
      return;
    }
    const side = rho > EPS ? er / (d * rho) : 0,
      nx = qx * side,
      ny = ey / d,
      nz = qz * side;
    sepD = d;
    sepX = nx * a[m] + ny * a[m + 3] + nz * a[m + 6];
    sepY = nx * a[m + 1] + ny * a[m + 4] + nz * a[m + 7];
    sepZ = nx * a[m + 2] + ny * a[m + 5] + nz * a[m + 8];
  }

  /** Shortest push out of a cylinder among the sensible ones: past a cap, sideways past the axis, or radially from either end of the segment. */
  _leaveTiltedCyl(i, x, y, z, len, px, pz, vx, vz) {
    const a = this.axes,
      m = i * 9,
      ux = a[m + 3],
      uy = a[m + 4],
      uz = a[m + 5];
    sepD = -Infinity;
    this._tryPush(i, x, y, z, len, ux, uy, uz);
    this._tryPush(i, x, y, z, len, uz, 0, -ux);
    for (let end = 0; end < 2; end++) {
      const lx = px + vx * end,
        lz = pz + vz * end;
      this._tryPush(i, x, y, z, len, lx * a[m] + lz * a[m + 6], lx * a[m + 1] + lz * a[m + 7], lx * a[m + 2] + lz * a[m + 8]);
    }
  }

  /** Measures how far the segment has to move along (dx, dy, dz), or against it, to clear cylinder i. Keeps the best answer so far in sep*. */
  _tryPush(i, x, y, z, len, dx, dy, dz) {
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < 1e-6) return;
    const c = this.centre,
      a = this.axes,
      o = i * 3,
      m = i * 9,
      nx = dx / l,
      ny = dy / l,
      nz = dz / l;
    const along = nx * a[m + 3] + ny * a[m + 4] + nz * a[m + 5];
    const reach = Math.abs(along) * this.half[o + 1] + this.half[o] * Math.sqrt(Math.max(0, 1 - along * along));
    const from = nx * (x - c[o]) + ny * (y - c[o + 1]) + nz * (z - c[o + 2]),
      to = from + ny * len;
    const ahead = reach - Math.min(from, to),
      back = reach + Math.max(from, to);
    if (Math.min(ahead, back) >= -sepD) return;
    const s = ahead <= back ? 1 : -1;
    sepD = -Math.min(ahead, back);
    sepX = nx * s;
    sepY = ny * s;
    sepZ = nz * s;
  }
}

// ---- helpers --------------------------------------------------------------------------------------------------------

/** How far p lies outside [-h, h], signed. */
const outside = (p, h) => (p > h ? p - h : p < -h ? p + h : 0);

/** Height difference between the vertical segment [y, y + len] and an upright shape; also notes where along the segment they meet. */
function verticalGap(y, len, bottom, top) {
  if (y > top) {
    sepAlong = 0;
    return y - top;
  }
  if (y + len < bottom) {
    sepAlong = len;
    return y + len - bottom;
  }
  sepAlong = (Math.max(y, bottom) + Math.min(y + len, top)) / 2 - y;
  return 0;
}

/** Half the derivative of the squared distance between a box and the point p + v t. */
const boxSlope = (t, px, py, pz, vx, vy, vz, hx, hy, hz) =>
  vx * outside(px + vx * t, hx) + vy * outside(py + vy * t, hy) + vz * outside(pz + vz * t, hz);

/** The same for a capped cylinder around the local Y axis. */
function cylinderSlope(t, px, py, pz, vx, vy, vz, r, hh) {
  const x = px + vx * t,
    z = pz + vz * t,
    rho = Math.sqrt(x * x + z * z);
  return (rho > r ? ((rho - r) * (x * vx + z * vz)) / rho : 0) + vy * outside(py + vy * t, hh);
}

/** Boxes are symmetric, so their axes can be renamed: make local Y the most vertical one. A post built lying down becomes a plain upright box. */
function sortUpAxisFirst(axes, half) {
  const up = [0, 1, 2].reduce((best, k) => (Math.abs(axes[k][1]) > Math.abs(axes[best][1]) + 1e-6 ? k : best), 1);
  if (up === 1) return half;
  [axes[1], axes[up]] = [axes[up], axes[1]];
  [half[1], half[up]] = [half[up], half[1]];
  return half;
}

/** Removes the last rounding error from an upright frame, so that flat roofs are exactly flat. */
function straighten(axes) {
  const [x, , z] = axes[0],
    l = Math.hypot(x, z);
  axes[0] = [x / l, 0, z / l];
  axes[1] = [0, 1, 0];
  axes[2] = [-z / l, 0, x / l];
}

function rayBox(ox, oy, oz, dx, dy, dz, hx, hy, hz, max) {
  let enter = -Infinity,
    leave = Infinity,
    axis = -1;
  for (let k = 0; k < 3; k++) {
    const o = k === 0 ? ox : k === 1 ? oy : oz,
      d = k === 0 ? dx : k === 1 ? dy : dz,
      h = k === 0 ? hx : k === 1 ? hy : hz;
    if (d === 0) {
      if (o < -h || o > h) return false;
      continue;
    }
    const s = d > 0 ? -h : h,
      a = (s - o) / d,
      b = (-s - o) / d;
    if (a > enter) {
      enter = a;
      axis = k;
    }
    if (b < leave) leave = b;
  }
  if (enter > leave || enter < 0 || enter > max) return false;
  hitT = enter;
  hitX = axis === 0 ? -Math.sign(dx) : 0;
  hitY = axis === 1 ? -Math.sign(dy) : 0;
  hitZ = axis === 2 ? -Math.sign(dz) : 0;
  return true;
}

function rayCylinder(ox, oy, oz, dx, dy, dz, r, hh, max) {
  let enter = -Infinity,
    leave = Infinity,
    cap = false;
  if (dy === 0) {
    if (oy < -hh || oy > hh) return false;
  } else {
    const s = dy > 0 ? -hh : hh;
    enter = (s - oy) / dy;
    leave = (-s - oy) / dy;
    cap = true;
  }
  const a = dx * dx + dz * dz,
    b = ox * dx + oz * dz,
    c = ox * ox + oz * oz - r * r;
  if (a < 1e-14) {
    if (c > 0) return false;
  } else {
    const disc = b * b - a * c;
    if (disc < 0) return false;
    const s = Math.sqrt(disc),
      t0 = (-b - s) / a,
      t1 = (-b + s) / a;
    if (t0 > enter) {
      enter = t0;
      cap = false;
    }
    if (t1 < leave) leave = t1;
  }
  if (enter > leave || enter < 0 || enter > max) return false;
  hitT = enter;
  if (cap) {
    hitX = 0;
    hitY = -Math.sign(dy);
    hitZ = 0;
  } else {
    hitX = (ox + dx * enter) / r;
    hitY = 0;
    hitZ = (oz + dz * enter) / r;
  }
  return true;
}
