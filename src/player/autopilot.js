// A bot that plays the game through the same input as a person. It proves that routes work, and it flies the camera in the trailer.
//
// It thinks on two levels:
//   RouteMap   a coarse map of every spot in the world a body can stand on. A search backwards from the goal gives each spot its time to go.
//              It only guesses whether a gap can be jumped or needs the tether.
//   Autopilot  a few times per second it saves the player, rehearses a few dozen plans on the real simulation (run, jump at the edge,
//              throw the tether at that corner and hold for 0.7 s ...) and keeps the one with the smallest sum of time spent and time to go.
//
// The rehearsal and the performance share the same code (_act), and the simulation is deterministic, so what was rehearsed is what happens.

import { clamp, wrapPi, DEG } from '../core/m.js';
import { rng } from '../core/rng.js';
import { F } from '../world/kit.js';
import { Contacts, WALKABLE } from '../world/collision.js';
import { MOVE } from './controller.js';

const DT = 1 / 120;
const PACE = 9; // m/s, for turning distances into seconds
const UNKNOWN = 1e9;

// ---- the map ----------------------------------------------------------------------------------------------------------

const SPACING = 2; // metres between spots
const JUMP = 8.4,
  WALLRUN = 19,
  THROW = 41; // furthest links the search considers, from spot to spot
const CLIMB = MOVE.climbRise + MOVE.ledgeMax - 0.1; // tallest wall a run gets up

export class RouteMap {
  constructor(world, kit) {
    this.world = world;
    this.kit = kit;
    this._hit = {};
    this._touch = new Contacts();
    this._survey();
    this._linkMachines();
  }

  /** Finds the places a body can stand: plumb lines on a grid, and extra ones along anything too narrow for the grid. */
  _survey() {
    const { world } = this;
    this.x0 = world.x0 + SPACING / 2;
    this.z0 = world.z0 + SPACING / 2;
    this.cols = Math.max(1, Math.ceil((world.nx * world.cell) / SPACING));
    this.rows = Math.max(1, Math.ceil((world.nz * world.cell) / SPACING));
    const cells = Array.from({ length: this.cols * this.rows }, () => []); // spots per cell as [x, y, z]
    for (let c = 0; c < cells.length; c++) this._plumb(this.x0 + (c % this.cols) * SPACING, this.z0 + Math.floor(c / this.cols) * SPACING, cells);
    this._surveyWalkways(cells);

    this.count = cells.reduce((n, spots) => n + spots.length, 0);
    this.start = new Int32Array(cells.length + 1);
    this.x = new Float32Array(this.count);
    this.y = new Float32Array(this.count);
    this.z = new Float32Array(this.count);
    let i = 0;
    cells.forEach((spots, c) => {
      for (const [x, y, z] of spots) {
        this.x[i] = x;
        this.y[i] = y;
        this.z[i] = z;
        i++;
      }
      this.start[c + 1] = i;
    });
    this.edge = Uint8Array.from({ length: this.count }, (_, k) => (this._isEdge(k) ? 1 : 0));
  }

  /** Notes every surface under (x, z) that a body fits on. */
  _plumb(x, z, cells) {
    const c = this.cellOf(x, z);
    if (c < 0) return;
    let from = 600;
    for (let level = 0; level < 6; level++) {
      const hit = this.world.raycast(x, from, z, 0, -1, 0, from, 0, this._hit);
      if (!hit || hit.y < 0.5) break;
      const { y, ny } = hit;
      if (ny >= WALKABLE && this._roomAt(x, y, z) && !cells[c].some((s) => Math.hypot(s[0] - x, s[1] - y, s[2] - z) < 0.9)) cells[c].push([x, y, z]);
      from = y - 0.3;
    }
  }

  /** Gangways, planks and crane arms are narrower than the grid is wide. */
  _surveyWalkways(cells) {
    const { world } = this;
    for (let i = 0; i < world.colliders.length; i++) {
      const col = world.colliders[i];
      if (col.k !== 'box' || !world.hasWalkableTop(i)) continue;
      const c = i * 3,
        m = i * 9,
        [w, l] = [world.half[c], world.half[c + 2]],
        long = w > l ? 0 : 6,
        half = Math.max(w, l);
      if (Math.min(w, l) < 0.25 || Math.min(w, l) > SPACING * 0.75 || half < 1) continue;
      for (let d = -half + 0.4; d <= half - 0.3; d += SPACING * 0.75)
        this._plumb(world.centre[c] + world.axes[m + long] * d, world.centre[c + 2] + world.axes[m + long + 2] * d, cells);
    }
  }

  _roomAt(x, y, z) {
    const c = this.world.capsule(x, y + 0.05, z, 0.3, 1.1, this._touch);
    for (let i = 0; i < c.n; i++) if (c.depth[i] > 0.1 && c.ny[i] < WALKABLE) return false;
    return true;
  }

  _isEdge(i) {
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dz) && this.spotAt(this.x[i] + dx * SPACING, this.y[i], this.z[i] + dz * SPACING, 0.6) < 0) return true;
      }
    return false;
  }

  cellOf(x, z) {
    const c = Math.round((x - this.x0) / SPACING),
      r = Math.round((z - this.z0) / SPACING);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -1 : r * this.cols + c;
  }

  /** The spot in the grid cell of (x, z) whose height is within `tol` of y, or -1. */
  spotAt(x, y, z, tol) {
    const c = this.cellOf(x, z);
    if (c < 0) return -1;
    for (let i = this.start[c]; i < this.start[c + 1]; i++) if (Math.abs(this.y[i] - y) <= tol) return i;
    return -1;
  }

  /** The best spot to stand for around a point: near, and not far below it. */
  nearest(x, y, z, reach = 3) {
    let best = -1,
      bestD = Infinity;
    this.around(x, z, reach, (i) => {
      const dy = y - this.y[i],
        d = Math.hypot(this.x[i] - x, this.z[i] - z) + (dy < -0.6 ? 3 * -dy : dy * 0.6);
      if (dy > -4.2 && dy < 6 && d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  /** Calls visit(spot) for every spot in the grid cells within `reach` of (x, z). */
  around(x, z, reach, visit) {
    const n = Math.ceil(reach / SPACING),
      c0 = Math.round((x - this.x0) / SPACING),
      r0 = Math.round((z - this.z0) / SPACING);
    for (let r = Math.max(0, r0 - n); r <= Math.min(this.rows - 1, r0 + n); r++) {
      const row = r * this.cols;
      for (
        let i = this.start[row + Math.max(0, Math.min(this.cols, c0 - n))], e = this.start[row + Math.max(0, Math.min(this.cols, c0 + n + 1))];
        i < e;
        i++
      )
        visit(i);
    }
  }

  /** Ziplines, updrafts and springboards as explicit links: linksTo.get(spot) = [{from, cost, kind}]. */
  _linkMachines() {
    this.linksTo = new Map();
    const link = (from, to, cost, kind) => {
      if (from !== to) {
        if (!this.linksTo.has(to)) this.linksTo.set(to, []);
        this.linksTo.get(to).push({ from, cost, kind });
      }
    };
    const pairs = (starts, ends, cost, kind) => {
      for (const a of starts) for (const b of ends) link(a, b, cost(a, b), kind);
    };
    const spots = (x, z, reach, ok) => {
      const out = [];
      this.around(x, z, reach, (i) => {
        if (Math.hypot(this.x[i] - x, this.z[i] - z) <= reach && ok(this.y[i])) out.push(i);
      });
      return out;
    };
    for (const { a, b } of this.kit.ziplines) {
      const [hi, lo] = a[1] >= b[1] ? [a, b] : [b, a],
        len = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
      pairs(
        spots(hi[0], hi[2], 5, (y) => hi[1] - y > 1 && hi[1] - y < 4.4),
        spots(lo[0], lo[2], 7, (y) => lo[1] - y > 0 && lo[1] - y < 6),
        () => 1 + len / 14,
        'zip',
      );
    }
    for (const { p, r, h } of this.kit.updrafts) {
      pairs(
        spots(p[0], p[2], r + 6, (y) => y > p[1] - 2 && y < p[1] + h * 0.6),
        spots(p[0], p[2], r + 7, (y) => y > p[1] + 3 && y < p[1] + h + 0.5),
        (a, b) => 2 + Math.max(0, this.y[b] - this.y[a]) / 10,
        'draft',
      );
    }
    for (const { p, v } of this.kit.springs) {
      const rise = (v * v) / (2 * MOVE.springGravity) - 0.5;
      pairs(
        spots(p[0], p[2], 2.2, (y) => Math.abs(y - p[1]) < 0.8),
        spots(p[0], p[2], 8, (y) => y > p[1] + 1 && y < p[1] + rise),
        () => 1.6,
        'spring',
      );
    }
  }

  /** Seconds to get from spot u to spot v, or UNKNOWN. How to do it ends up in this.kind. */
  _link(u, v, canThrow) {
    const dx = this.x[v] - this.x[u],
      dy = this.y[v] - this.y[u],
      dz = this.z[v] - this.z[u],
      d = Math.hypot(dx, dz);
    if (d < 0.1) return UNKNOWN; // straight above or below
    if (d < SPACING * 1.5) return this._stepTo(u, v, d, dy);
    if (!this.edge[u] || !this.edge[v]) return UNKNOWN;
    const far = dy > 0 ? JUMP - 1.3 * dy : JUMP + Math.min(5, 1.6 * Math.sqrt(-dy));
    if (dy < 2.3 && d < far && this._sees(u, v, 1.9)) {
      this.kind = 'jump';
      return d / PACE + 0.3 + (d > 6.8 ? 0.5 : 0) + (dy > 0.5 ? 0.4 : 0) + (dy < -3 ? 0.4 : 0);
    }
    if (canThrow && d > 5 && d < THROW && dy < 14 && dy > -25 && this._sees(u, v, 2.2)) {
      this.kind = 'throw';
      return 2.2 + d / 15 + Math.max(0, dy) * 0.06 + (d > 32 ? 1 : 0);
    }
    if (!canThrow && d > 6 && d < WALLRUN && dy < 0.6 && dy > -8 && this._wallAlong(u, v, d)) {
      this.kind = 'wallrun';
      return d / PACE + 1.2;
    }
    return UNKNOWN;
  }

  /** Is there a wall to run along on the way from u to v? */
  _wallAlong(u, v, d) {
    const { world } = this,
      dx = (this.x[v] - this.x[u]) / d,
      dz = (this.z[v] - this.z[u]) / d;
    for (let side = -1; side <= 1; side += 2) {
      let found = 0;
      for (let f = 0.25; f < 1; f += 0.25) {
        const x = this.x[u] + dx * d * f,
          y = this.y[u] + (this.y[v] - this.y[u]) * f + 1.6,
          z = this.z[u] + dz * d * f,
          hit = world.raycast(x, y, z, -dz * side, 0, dx * side, 3.5, F.NOWALLRUN, this._hit);
        if (!hit || Math.abs(hit.nx * dx + hit.nz * dz) > 0.3) break;
        found++;
      }
      if (found === 3) return true;
    }
    return false;
  }

  /** Between neighbours: walk, vault, climb or drop, depending on the tallest thing in between. */
  _stepTo(u, v, d, dy) {
    const y = this.y[u];
    if (dy > CLIMB || !this._clear(u, v, y + CLIMB)) return UNKNOWN;
    if (dy < -1 && !this._free(this.x[v], y + 0.5, this.z[v], this.x[v], this.y[v] + 0.3, this.z[v])) return UNKNOWN; // there is a floor in between
    this.kind = 'walk';
    const vault = !this._clear(u, v, y + 0.6),
      climb = vault && !this._clear(u, v, y + MOVE.vaultMax + 0.1);
    return d / PACE + (vault ? 0.2 : 0) + (climb ? 0.8 : 0) + (dy < -3 ? 0.4 : 0);
  }

  /** Is there nothing between two spots at height y? */
  _clear(u, v, y) {
    return this._free(this.x[u], y, this.z[u], this.x[v], y, this.z[v]);
  }

  /** Can someone h metres above spot u see the same height above spot v? */
  _sees(u, v, h) {
    return this._free(this.x[u], this.y[u] + h, this.z[u], this.x[v], this.y[v] + h, this.z[v]);
  }

  _free(ax, ay, az, bx, by, bz) {
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az,
      d = Math.hypot(dx, dy, dz);
    return this.world.raycast(ax, ay, az, dx / d, dy / d, dz / d, d, 0, this._hit) === null;
  }

  /**
   * Time to go from everywhere to the goal, searched outwards from the goal until `from` is reached and a little beyond.
   * avoid: Map of spots that have caused trouble before to extra seconds for going there.
   */
  field(goal, from, { canThrow = true, avoid = new Map() } = {}) {
    const time = new Float32Array(this.count).fill(UNKNOWN),
      next = new Int32Array(this.count).fill(-1),
      kinds = new Array(this.count),
      done = new Uint8Array(this.count),
      heap = new Heap();
    const end = this.nearest(...goal, 6),
      begin = this.nearest(...from, 5);
    if (end < 0) return null;
    time[end] = 0;
    heap.push(0, end);
    let limit = Infinity;
    const relax = (u, v, cost, kind) => {
      const t = time[v] + cost + (avoid.get(v) ?? 0);
      if (t < time[u]) {
        time[u] = t;
        next[u] = v;
        kinds[u] = kind;
        heap.push(t, u);
      }
    };
    while (heap.size) {
      const v = heap.pop();
      if (done[v]) continue;
      done[v] = 1;
      if (time[v] > limit) break;
      if (v === begin) limit = time[v] + 5;
      this.around(this.x[v], this.z[v], SPACING, (u) => {
        if (!done[u]) {
          const c = this._link(u, v, false);
          if (c < UNKNOWN) relax(u, v, c, this.kind);
        }
      });
      if (this.edge[v]) {
        this.around(this.x[v], this.z[v], canThrow ? THROW : WALLRUN, (u) => {
          if (done[u] || !this.edge[u] || time[u] < time[v] + 0.6) return;
          const c = this._link(u, v, canThrow);
          if (c < UNKNOWN) relax(u, v, c, this.kind);
        });
      }
      for (const l of this.linksTo.get(v) ?? []) if (!done[l.from]) relax(l.from, v, l.cost, l.kind);
    }
    return { map: this, time, next, kinds, goal, end, reached: begin >= 0 && time[begin] < UNKNOWN };
  }

  /** Seconds to go from an arbitrary position. */
  timeFrom(field, x, y, z) {
    let best = UNKNOWN;
    this.around(x, z, SPACING * 1.5, (i) => {
      const dy = y - this.y[i];
      if (dy < -1.5 || dy > 8 || (dy > 1.5 && !this._free(x, y + 0.4, z, this.x[i], this.y[i] + 0.4, this.z[i]))) return;
      const t = field.time[i] + Math.hypot(this.x[i] - x, this.z[i] - z) / PACE + (dy < 0 ? -dy * 0.4 : dy * 0.02);
      if (t < best) best = t;
    });
    return best;
  }

  /** The way from here as points {x, y, z, kind}, kind being how to leave that point. */
  way(field, x, y, z, seconds = 6) {
    let i = -1,
      best = UNKNOWN;
    this.around(x, z, SPACING * 1.5, (k) => {
      const dy = y - this.y[k],
        t = field.time[k] + Math.hypot(this.x[k] - x, this.z[k] - z) / PACE;
      if (dy > -1.5 && dy < 8 && t < best && (dy < 1.5 || this._free(x, y + 0.4, z, this.x[k], this.y[k] + 0.4, this.z[k]))) {
        best = t;
        i = k;
      }
    });
    const out = [],
      stop = best - seconds;
    for (let n = 0; i >= 0 && n < 60; n++) {
      out.push({ x: this.x[i], y: this.y[i], z: this.z[i], kind: field.kinds[i] ?? 'walk', spot: i });
      if (field.time[i] < stop) break;
      i = field.next[i];
    }
    return out;
  }
}

/** Binary min-heap of (key, value) pairs in flat arrays. */
class Heap {
  constructor() {
    this.keys = [];
    this.values = [];
  }
  get size() {
    return this.keys.length;
  }
  push(key, value) {
    const { keys, values } = this;
    let i = keys.length;
    keys.push(key);
    values.push(value);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      values[i] = values[p];
      i = p;
    }
    keys[i] = key;
    values[i] = value;
  }
  pop() {
    const { keys, values } = this,
      top = values[0],
      key = keys.pop(),
      value = values.pop(),
      n = keys.length;
    let i = 0;
    while (n > 0) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      keys[i] = keys[c];
      values[i] = values[c];
      i = c;
    }
    if (n > 0) {
      keys[i] = key;
      values[i] = value;
    }
    return top;
  }
}

// ---- the pilot --------------------------------------------------------------------------------------------------------

const NEVER = Infinity,
  AT_EDGE = -1;
const HORIZON = 3.6; // longest rehearsal in seconds
const LOOK = 11,
  SHARP = 1.5; // stiffness of the neck, and how much quicker it is when aiming
const maps = new WeakMap();

/** The RouteMap of a world. Surveying a city takes a moment, so every bot that plays in it shares one. */
export function routeMap(world, kit) {
  if (!maps.has(world)) maps.set(world, new RouteMap(world, kit));
  return maps.get(world);
}

/**
 * const bot = new Autopilot(player, world, kit, { maxTurn, style, seed, tether });
 * bot.goTo([x, y, z], { radius, timeout });   or   bot.follow([[x, y, z], ...], { radius, timeout });
 * every step:  const input = bot.step(dt); player.step(dt, input);
 */
export class Autopilot {
  /**
   * maxTurn: fastest look in degrees per second. style: 0 = shortest time, 1 = goes out of its way for tethers and wallruns.
   * seed: varies the choices between equally good plans. tether: false plays on foot only.
   */
  constructor(player, world, kit, { maxTurn = 260, style = 0.4, seed = 1, tether = true } = {}) {
    this.player = player;
    this.world = world;
    this.kit = kit;
    this.maxTurn = maxTurn * DEG;
    this.style = style;
    this.tether = tether;
    this.rand = rng(seed);
    this.map = routeMap(world, kit);
    this.input = { mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
    this.log = [];
    this.falls = 0;
    this.rehearsed = 0; // simulated steps spent on thinking
    this._hit = {};
    this._go = { x: 0, z: 0, m: 0 }; // reused results of _direction() and _viewPoint()
    this._view = { x: 0, y: 0, z: 0 };
    this._goals = [];
    this._snapshot = [];
    this._reset();
    this.done = true;
    this.failed = false;
  }

  goTo(goal, options = {}) {
    this.follow([goal], options);
  }

  /** Visits the points in order. radius: how close counts as visited. timeout: seconds allowed per point. */
  follow(points, { radius = 3, timeout = 60 } = {}) {
    this._goals = points.map((p) => [...p]);
    this.radius = radius;
    this.timeout = timeout;
    this.time = 0;
    this.done = points.length === 0;
    this.failed = false;
    this.log = [];
    this.falls = 0;
    this._avoid = new Map();
    this._reset();
    this._aimForNext();
  }

  _reset() {
    this.plan = null;
    this.mem = { t: 0, yawV: 0, pitchV: 0, jumped: 0, firedAt: -1, jump: 0, slide: 0, tether: 0 };
    this._thinkIn = 0;
  }

  _aimForNext() {
    this.goal = this._goals[0];
    this._deadline = this.time + this.timeout;
    this._best = UNKNOWN;
    this._bestAt = this.time;
    if (this.goal) this._search();
  }

  _search() {
    const { pos } = this.player;
    this.field = this.map.field(this.goal, [pos.x, pos.y, pos.z], { canThrow: this.tether && this.player.maxCharges > 0, avoid: this._avoid });
    this._note(this.field?.reached ? 'route' : 'no route', { goal: this.goal, eta: +this._timeToGo().toFixed(1) });
  }

  _note(what, more = {}) {
    const { x, y, z } = this.player.pos;
    this.log.push({ t: +this.time.toFixed(2), what, x: +x.toFixed(1), y: +y.toFixed(1), z: +z.toFixed(1), ...more });
  }

  /** Seconds to go from where the player is, from the map if it knows the place and as the crow flies otherwise. */
  _timeToGo() {
    const { x, y, z } = this.player.pos,
      t = this.field ? this.map.timeFrom(this.field, x, y, z) : UNKNOWN;
    return t < UNKNOWN ? t : 12 + Math.hypot(this.goal[0] - x, (this.goal[1] - y) * 2, this.goal[2] - z) / PACE;
  }

  /** Decides on the input for the next step and turns the player's head. Follow it with player.step(dt, input). */
  step(dt) {
    const p = this.player;
    this.time += dt;
    if (this.done || this.failed) return this._rest(dt);
    if (p.drowning > 0) {
      this._fell();
      return this._rest(dt);
    }
    this._sank = false;
    if (this._arrived()) {
      this._goals.shift();
      this._note('arrived');
      if (!this._goals.length) {
        this.done = true;
        return this._rest(dt);
      }
      this._aimForNext();
    }
    if (this.time > this._deadline) {
      this.failed = true;
      this._note('timeout');
      return this._rest(dt);
    }
    const wall = p.climbing;
    if (wall?.holding && wall.grip > 0.03) return this._climbOn(wall, dt);
    if (p.state === 'air' && p.grip < 0.1 && !p.tether.on && p.vel.y < -7 && p.charges === 0) return this._rest(dt); // too tired to hold on, nothing left to throw: down it goes, the water is not far
    this._thinkIn -= dt;
    if (this._thinkIn <= 0 && p.state !== 'vault' && p.state !== 'mantle') this._think();
    return this.plan ? this._act(this.plan, this.mem, dt) : this._rest(dt); // in the middle of a vault there is nothing to decide yet
  }

  /** On a wall there is not much to think about: eyes on it, forward, until the hands find an edge or give up. */
  _climbOn({ nx, nz }, dt) {
    const i = this._rest(dt),
      p = this.player,
      off = Math.atan2(nx, nz) - p.yaw;
    p.yaw += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, 10 * dt);
    this._thinkIn = 0;
    this.plan = null;
    i.mz = 1;
    return i;
  }

  /** At the goal, or at the spot next to it: a lantern may hang out of reach of the feet. */
  _arrived() {
    const { map, field } = this,
      [x, y, z] = this.goal;
    return this._near(x, y, z) || (field !== null && this._near(map.x[field.end], map.y[field.end], map.z[field.end]));
  }

  _near(x, y, z) {
    const { pos } = this.player;
    return Math.hypot(x - pos.x, z - pos.z) < this.radius && Math.abs(y - pos.y) < 2.5;
  }

  _rest(dt) {
    const i = this.input,
      m = this.mem;
    this.player.yaw += m.yawV * dt;
    this.player.pitch += m.pitchV * dt;
    m.yawV *= Math.exp(-6 * dt);
    m.pitchV *= Math.exp(-6 * dt);
    i.mx = i.mz = 0;
    i.jump = i.slide = i.tether = i.jumpHit = i.slideHit = i.tetherHit = false;
    return i;
  }

  /** Into the water. The place where the leap should have ended gets more expensive, so the next attempt may look elsewhere. */
  _fell() {
    if (this._sank) return;
    this._sank = true;
    this.falls++;
    this._note('fell', { plan: this.plan?.name });
    const leap = this._way?.findIndex((p) => p.kind !== 'walk') ?? -1;
    if (leap >= 0 && this._way[leap + 1]) this._blame(this._way[leap + 1].spot, 4);
    this._reset();
    this._searchSoon = true;
    if (this.field && !this.field.reached && this.falls >= 2) {
      this.failed = true;
      this._note('gave up: no way there that the map knows of');
    }
  }

  /** Makes a place and its surroundings less attractive. */
  _blame(spot, seconds, reach = 4) {
    const { map, _avoid } = this;
    if (spot < 0) return;
    map.around(map.x[spot], map.z[spot], reach, (i) => {
      const d = Math.hypot(map.x[i] - map.x[spot], map.y[i] - map.y[spot], map.z[i] - map.z[spot]);
      if (d < reach) _avoid.set(i, (_avoid.get(i) ?? 0) + seconds * (1 - d / (reach + 2)));
    });
  }

  // ---- thinking ---------------------------------------------------------------------------------------------------

  _think() {
    const p = this.player;
    if (this._searchSoon || !this.field || this.map.timeFrom(this.field, p.pos.x, p.pos.y, p.pos.z) === UNKNOWN) {
      if (p.grounded) {
        this._searchSoon = false;
        this._search();
      }
    }
    this._watchProgress();
    this._way = this.field ? this.map.way(this.field, p.pos.x, p.pos.y, p.pos.z) : [];
    if (!this._way.length) this._way = [{ x: this.goal[0], y: this.goal[1], z: this.goal[2], kind: 'walk', spot: -1 }];

    const ideas = [...this._ideas()],
      start = this._freshStart(),
      wasMuted = p.muted; // all of it now: the first rehearsal moves the player it is based on
    p.save(this._snapshot);
    p.muted = true;
    let best = null,
      bestScore = Infinity;
    if (this.plan) {
      best = this.plan;
      bestScore = this._rehearse(this.plan, { ...this.mem }) - 0.15;
    } // changing one's mind has a price
    for (const plan of ideas) {
      const score = this._rehearse(plan, { ...start });
      if (score < bestScore) {
        best = plan;
        bestScore = score;
      }
    }
    p.load(this._snapshot);
    p.muted = wasMuted;
    if (best !== this.plan) {
      this.plan = best;
      this.mem = { ...start };
      this._note('plan', { plan: best.name, score: +bestScore.toFixed(2) });
    }
    this._thinkIn = p.grounded ? 0.12 : 0.15;
  }

  /** Memory for a new plan: its own clock, but the head keeps turning and the fingers stay where they are. */
  _freshStart() {
    return { ...this.mem, t: 0, jumped: 0, firedAt: this.player.tether.on ? 0 : -1 };
  }

  /** No progress for a while: the map must be wrong about something here, so make the next part of the route less attractive. */
  _watchProgress() {
    const t = this._timeToGo();
    if (t < this._best - 0.3) {
      this._best = t;
      this._bestAt = this.time;
      return;
    }
    if (this.time - this._bestAt < 5) return;
    this._note('stuck', { eta: +t.toFixed(1) });
    if (this._way?.length > 1) this._blame(this._way[1].spot, 3);
    if (this._way?.length > 2) this._blame(this._way[2].spot, 3);
    this._best = UNKNOWN;
    this._bestAt = this.time;
    if (this.player.grounded) this._search();
  }

  /** Candidate plans for the current situation. Each is a small set of parameters for _act(). */
  *_ideas() {
    const p = this.player,
      way = this._way,
      leap = way.findIndex((w) => w.kind !== 'walk'),
      land = leap >= 0 && leap + 1 < way.length ? this._landing(leap) : null;
    const plan = (name, o) => ({
      name,
      target: this._ahead(8),
      bias: 0,
      jumpAt: NEVER,
      slideAt: NEVER,
      land,
      grip: null,
      fireAt: 0,
      hold: NEVER,
      leaveWall: 0.9,
      ...o,
    });
    if (p.tether.on) {
      yield* this._ideasOnRope(plan, land);
      return;
    }
    if (p.state === 'wallrun') yield* this._ideasOnWall(plan, land);
    else if (p.grounded) yield* this._ideasOnFoot(plan);
    else yield* this._ideasInAir(plan, land);
    const worthwhile = leap >= 0 && (way[leap].kind === 'throw' || this.style > 0.3 || !p.grounded);
    if (this.tether && p.charges > 0 && p.state !== 'zip' && worthwhile) yield* this._ideasForThrows(plan, land);
  }

  *_ideasOnFoot(plan) {
    for (const jumpAt of [NEVER, AT_EDGE]) {
      const leap = jumpAt === AT_EDGE ? ' and leap' : '';
      for (const metres of [3, 7, 12]) yield plan(`run ${metres} m ahead${leap}`, { target: this._ahead(metres), jumpAt });
      for (const degrees of [-50, -25, -12, 12, 25, 50])
        yield plan(`run ${degrees} degrees off${leap}`, { target: this._ahead(5), bias: degrees * DEG, jumpAt });
    }
    for (const jumpAt of [0, 0.12, 0.25, 0.4, 0.6]) yield plan(`jump in ${jumpAt} s`, { target: this._ahead(9), jumpAt });
    for (const slideAt of [0, 0.25]) yield plan(`slide in ${slideAt} s`, { slideAt });
    yield plan('brake', { target: null });
  }

  *_ideasInAir(plan, land) {
    for (const spot of this._landings(land)) yield plan('fly', { land: spot, target: spot });
    yield plan('let go', { jumpAt: 0 }); // of a zipline or a wall
  }

  *_ideasOnWall(plan, land) {
    for (const more of [0, 0.2, 0.45, 0.8, 1.2])
      for (const spot of this._landings(land)) yield plan(`wall for ${more} s`, { leaveWall: this.player.stateT + more, land: spot });
  }

  *_ideasOnRope(plan, land) {
    for (const hold of [0, 0.15, 0.35, 0.6, 1, NEVER])
      for (const spot of this._landings(land)) yield plan(`hold for ${hold} s`, { hold, land: spot });
  }

  *_ideasForThrows(plan, land) {
    for (const grip of this._grips(land))
      for (const hold of [0.45, 0.8, NEVER]) {
        if (this.player.grounded) yield plan('leap and throw', { grip, hold, jumpAt: AT_EDGE, fireAt: AT_EDGE, target: this._ahead(9) });
        yield plan('throw', { grip, hold });
      }
  }

  /** The point of the route that many metres ahead. */
  _ahead(metres) {
    const way = this._way;
    let i = 0;
    for (let d = 0; i < way.length - 1 && d < metres; i++) d += Math.hypot(way[i + 1].x - way[i].x, way[i + 1].z - way[i].z);
    return way[i];
  }

  /** Where to come down after the leap that starts at way[i]: a little behind the far edge. */
  _landing(i) {
    const way = this._way,
      a = way[i],
      b = way[i + 1],
      d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: b.x + ((b.x - a.x) / d) * 1.2, y: b.y, z: b.z + ((b.z - a.z) / d) * 1.2 };
  }

  _landings(land) {
    const way = this._way,
      out = [land, way[Math.min(way.length - 1, 3)], way[Math.min(way.length - 1, 7)]].filter(Boolean);
    return out.filter((l, i) => out.findIndex((o) => Math.hypot(o.x - l.x, o.z - l.z) < 1.5) === i);
  }

  /** Points worth throwing the tether at: nodes, the edge we want to reach, and whatever a fan of rays towards the goal finds. Best guesses first. */
  _grips(land) {
    const p = this.player,
      { pos, range } = p,
      ey = pos.y + p.eyeH,
      to = land ?? this._way.at(-1),
      yaw = Math.atan2(-(to.x - pos.x), -(to.z - pos.z)),
      found = [];
    const add = (x, y, z, isNode) => {
      const dx = x - pos.x,
        dz = z - pos.z,
        d = Math.hypot(dx, y - ey, dz),
        off = Math.abs(wrapPi(Math.atan2(-dx, -dz) - yaw));
      if (d < 5 || d > range - 1 || off > 75 * DEG || found.some((g) => Math.hypot(g.x - x, g.y - y, g.z - z) < 1.8)) return;
      found.push({ x, y, z, detour: Math.hypot(x - to.x, z - to.z) + Math.abs(y - to.y - 1) * 1.4 + off * 8 - (isNode ? 5 : 0) });
    };
    const feel = (dx, dy, dz) => {
      const l = Math.hypot(dx, dy, dz),
        hit = this.world.raycast(pos.x, ey, pos.z, dx / l, dy / l, dz / l, range - 1, F.NOTETHER, this._hit);
      if (hit) add(hit.x, hit.y, hit.z, false);
    };
    for (const { p: node } of this.kit.anchors) add(...node, true);
    for (const side of [0, -3, 3])
      for (const up of [0.6, -0.4, -1.5, -3]) feel(to.x - pos.x + Math.cos(yaw) * side, to.y + up - ey, to.z - pos.z - Math.sin(yaw) * side);
    for (const aside of [-40, -20, 0, 20, 40])
      for (const up of [4, 14, 26, 40]) {
        const a = yaw + aside * DEG,
          e = up * DEG;
        feel(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
      }
    return found.sort((a, b) => a.detour - b.detour).slice(0, 7);
  }

  /** Plays a plan on the saved player and returns its cost in seconds: time spent, time still to go, and a little for safety and looks. */
  _rehearse(plan, mem) {
    const p = this.player;
    p.load(this._snapshot);
    let t = 0,
      turning = 0,
      wall = 0,
      rope = 0;
    while (t < HORIZON) {
      p.step(DT, this._act(plan, mem, DT));
      this.rehearsed++;
      t += DT;
      if (p.drowning > 0) return 40 - t;
      if (this._arrived()) return t - 1 - (this._goals[1] ? this._headway(this._goals[1][0], this._goals[1][2]) : 0);
      turning += Math.abs(mem.yawV) * DT;
      if (p.state === 'wallrun') wall += DT;
      if (p.tether.on) rope += DT;
      if (t > 0.9 && p.state === 'ground' && p.stateT > 0.08 && !this._pending(plan, mem)) break;
    }
    const last = this._way.at(-1),
      upInTheAir = !p.grounded && p.state !== 'zip';
    return (
      t +
      this._timeToGo() -
      this._headway(last.x, last.z) +
      (upInTheAir ? 3 : 0) +
      (p.stumbling ? 0.5 : 0) +
      turning * 0.06 -
      this.style * (Math.min(wall, 0.8) * 0.8 + Math.min(rope, 0.8) * 0.7) +
      this.rand() * 0.02
    );
  }

  /** What speed in the right direction is worth, in seconds. */
  _headway(x, z) {
    const { pos, vel } = this.player,
      dx = x - pos.x,
      dz = z - pos.z;
    return clamp((vel.x * dx + vel.z * dz) / (Math.hypot(dx, dz) || 1), -5, 14) * 0.035;
  }

  /** Has the plan still to do what it is about? */
  _pending(plan, mem) {
    if (mem.t > 2.2) return false;
    return (plan.jumpAt !== NEVER && !mem.jumped) || (plan.grip !== null && mem.firedAt < 0);
  }

  // ---- acting -----------------------------------------------------------------------------------------------------

  /** One step of a plan: where to look, where to go, which keys to hold. Runs in rehearsal and in earnest. */
  _act(plan, mem, dt) {
    const p = this.player,
      i = this.input,
      was = { jump: mem.jump, slide: mem.slide, tether: mem.tether };
    mem.t += dt;
    const go = this._direction(plan, mem);
    this._lookAround(plan, mem, go, dt);
    mem.jump = this._wantsJump(plan, mem, go) ? 1 : 0;
    mem.slide = this._wantsSlide(plan, mem) ? 1 : 0;
    mem.tether = this._wantsTether(plan, mem) ? 1 : 0;

    const sin = Math.sin(p.yaw),
      cos = Math.cos(p.yaw);
    i.mz = go.m * (-sin * go.x - cos * go.z);
    i.mx = go.m * (cos * go.x - sin * go.z);
    if (Math.abs(i.mx) < 0.15) i.mx = 0;
    for (const k of ['jump', 'slide', 'tether']) {
      i[k] = mem[k] === 1;
      i[k + 'Hit'] = mem[k] === 1 && was[k] === 0;
    }
    return i;
  }

  /** The direction the feet should go, as a unit vector and a strength. */
  _direction(plan, mem) {
    const p = this.player,
      { pos, vel } = p,
      flying = p.state === 'air' && plan.land !== null;
    if (!plan.target) return p.speed > 1.5 ? this._head(-vel.x, -vel.z) : this._head(0, 0);
    if (flying && !p.tether.on) return this._steerTo(plan.land);
    const to = flying ? plan.land : plan.target,
      dx = to.x - pos.x,
      dz = to.z - pos.z;
    if (dx * dx + dz * dz < 1.5 && p.speed > 1) return this._head(vel.x, vel.z); // passing the target: carry on
    const a = plan.bias * clamp(1 - mem.t / 0.9),
      c = Math.cos(a),
      s = Math.sin(a); // a detour fades out
    return this._head(dx * c + dz * s, dz * c - dx * s);
  }

  _head(x, z, strength = 1) {
    const go = this._go,
      l = Math.hypot(x, z);
    go.x = l ? x / l : 0;
    go.z = l ? z / l : 0;
    go.m = l ? strength : 0;
    return go;
  }

  /** In the air: push towards the velocity that comes down on the landing spot. */
  _steerTo(land) {
    const { pos, vel } = this.player,
      g = MOVE.gravity,
      fall = Math.max(0, pos.y - land.y),
      t = Math.max(0.12, (vel.y + Math.sqrt(vel.y * vel.y + 2 * g * fall)) / g);
    const x = (land.x - pos.x) / t - vel.x,
      z = (land.z - pos.z) / t - vel.z;
    return this._head(x, z, clamp(Math.hypot(x, z) / 1.5));
  }

  /** Turns the head like a person would: towards what matters next, speeding up and slowing down smoothly. */
  _lookAround(plan, mem, go, dt) {
    const p = this.player,
      aiming = plan.grip !== null && mem.firedAt < 0 && p.charges > 0 && (plan.fireAt !== AT_EDGE || mem.jumped > 0 || this._edgeAhead(go, 0.5));
    const { x, y, z } = aiming ? this._aimPoint(plan.grip) : this._viewPoint(plan, go),
      dx = x - p.pos.x,
      dy = y - p.pos.y - p.eyeH,
      dz = z - p.pos.z,
      flat = Math.hypot(dx, dz);
    if (flat < 0.05) return;
    mem.yawV = this._swing(mem.yawV, wrapPi(Math.atan2(-dx, -dz) - p.yaw), aiming ? SHARP : 1, dt);
    mem.pitchV = this._swing(mem.pitchV, clamp(Math.atan2(dy, flat), -1.2, 1.3) - p.pitch, aiming ? SHARP : 1, dt);
    p.yaw = wrapPi(p.yaw + mem.yawV * dt);
    p.pitch = clamp(p.pitch + mem.pitchV * dt, -1.4, 1.4);
  }

  /** The neck trails a target that moves by a fixed time, so look that much ahead of it. */
  _aimPoint(grip) {
    const { vel } = this.player,
      lead = 2 / (LOOK * SHARP),
      v = this._view;
    v.x = grip.x - vel.x * lead;
    v.y = grip.y - vel.y * lead;
    v.z = grip.z - vel.z * lead;
    return v;
  }

  /** Where to look when there is nothing to aim at: along the wall, at the landing spot, or down the way ahead. */
  _viewPoint(plan, go) {
    const p = this.player,
      { pos, vel } = p,
      v = this._view,
      ey = pos.y + p.eyeH,
      { land } = plan;
    const ahead = (x, z, y) => {
      v.x = pos.x + x;
      v.y = y;
      v.z = pos.z + z;
      return v;
    };
    if (p.state === 'wallrun' && p.stateT < plan.leaveWall - 0.12) return ahead(vel.x, vel.z, ey - 0.5);
    if (p.grounded || !land)
      return ahead(go.x * 8, go.z * 8, ey - 0.4 + (plan.target && p.grounded ? clamp((plan.target.y - pos.y) * 0.5, -1.4, 2.5) : 0));
    if (Math.hypot(land.x - pos.x, land.z - pos.z) < 2.5) return ahead(vel.x, vel.z, ey - 1); // about to land: look where the run continues
    v.x = land.x;
    v.y = land.y + 1.2;
    v.z = land.z;
    return v;
  }

  /** New turning speed: a critically damped spring towards the target, with limits on speed and on how suddenly it sets in. */
  _swing(v, error, sharp, dt) {
    const w = LOOK * sharp,
      most = this.maxTurn * sharp,
      push = clamp(w * w * error - 2 * w * v, -12 * most, 12 * most);
    return clamp(v + push * dt, -most, most);
  }

  _wantsJump(plan, mem, go) {
    const p = this.player;
    if (p.state === 'wallrun') {
      if (p.stateT < plan.leaveWall) return false;
      mem.jumped = mem.t;
      return true;
    }
    if (mem.jumped) return mem.jump === 1 && p.state === 'air' && p.vel.y > 0; // keep it pressed for the full height
    const now =
      plan.jumpAt !== AT_EDGE ? mem.t >= plan.jumpAt : p.grounded ? this._edgeAhead(go, 0.07) : p.state === 'vault' && this._edgeAhead(go, 0.2); // also from the top of a parapet
    if (now) mem.jumped = mem.t;
    return now;
  }

  /** Does the floor end within the distance covered in `seconds`? */
  _edgeAhead(go, seconds) {
    const { pos, speed } = this.player,
      d = 0.15 + speed * seconds;
    return !this.world.ground(pos.x + go.x * d, pos.z + go.z * d, pos.y + 1.4, 2.4, this._hit);
  }

  /** Slides when the plan says so, and always just before a hard landing: that makes it a roll. */
  _wantsSlide(plan, mem) {
    const { pos, vel, state } = this.player;
    if (mem.t >= plan.slideAt && mem.t < plan.slideAt + 0.7) return true;
    if (state !== 'air' || vel.y > -MOVE.hardLanding + 1) return false;
    return this.world.ground(pos.x, pos.z, pos.y, -vel.y * 0.2, this._hit) !== null;
  }

  _wantsTether(plan, mem) {
    const p = this.player;
    if (p.tether.on) {
      if (mem.firedAt < 0) mem.firedAt = mem.t;
      return mem.t - mem.firedAt < plan.hold;
    }
    if (!plan.grip || mem.firedAt >= 0 || p.charges <= 0) return false;
    if (plan.fireAt === AT_EDGE ? !mem.jumped || mem.t < mem.jumped + 0.1 : mem.t < plan.fireAt) return false;
    const { pos, yaw, pitch } = p,
      dx = plan.grip.x - pos.x,
      dy = plan.grip.y - pos.y - p.eyeH,
      dz = plan.grip.z - pos.z,
      d = Math.hypot(dx, dy, dz);
    const cos = (-Math.sin(yaw) * Math.cos(pitch) * dx + Math.sin(pitch) * dy - Math.cos(yaw) * Math.cos(pitch) * dz) / d;
    if (cos < 0.9988) return false; // wait until the crosshair is within three degrees
    mem.firedAt = mem.t;
    return true;
  }
}
