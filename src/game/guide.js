// Where the swift flies. Pure logic: no three.js, no DOM, the same flight every time.
//
// The roofs and the ways between them (jumps, climbs, tether throws, ziplines, rising air, the level designers' own lines) form a graph.
// A* finds the way from the player to the goal; the swift flies along it, a few jumps' worth ahead, and waits where it can be seen:
// on the edge you have to leave from next. If you go another way it thinks again and catches up.
import { clamp, damp, lerp } from '../core/m.js';
import { rng, noise1 } from '../core/rng.js';
import { F } from '../world/kit.js';

const CLEAR = 1.5; // flies at least this high above whatever is below
const STEP = 2.5; // metres between two points of the flight path
const FAR = 130; // how much of the way is worked out in detail
const LEAD = [8, 20]; // how far ahead it stays, metres along the way
const CRUISE = 13,
  SPRINT = 27; // m/s
const PATIENCE = 0.7; // seconds of dawdling before it looks for a place to sit
const { hypot, min, max, abs, sqrt, floor, ceil, round, sin, cos } = Math;

// ---- the graph --------------------------------------------------------------------------------------------------------------

/** Nearest point of a roof's rectangle to (x, z). */
function nearest(r, x, z) {
  const c = cos(r.yaw),
    s = sin(r.yaw),
    dx = x - r.x,
    dz = z - r.z,
    u = clamp(dx * c - dz * s, -r.w / 2, r.w / 2),
    v = clamp(dx * s + dz * c, -r.d / 2, r.d / 2);
  return [r.x + u * c + v * s, r.z - u * s + v * c];
}
/** Points along the edge of a roof, every metre and a half. */
function rim(r) {
  const c = cos(r.yaw),
    s = sin(r.yaw),
    out = [],
    put = (u, v) => out.push([r.x + u * c + v * s, r.z - u * s + v * c]);
  for (const [len, side] of [
    [r.w, 0],
    [r.d, 1],
  ])
    for (let i = 0, n = max(2, ceil(len / 1.5)); i <= n; i++)
      for (const e of [-1, 1]) {
        const t = (i / n - 0.5) * len;
        if (side) put((e * r.w) / 2, t);
        else put(t, (e * r.d) / 2);
      }
  return out;
}
/** Where two roofs come closest: the middle of the stretch where they face each other. */
function crossing(a, b) {
  let best = Infinity;
  const near = rim(a).map(([x, z]) => {
    const q = nearest(b, x, z),
      g = hypot(q[0] - x, q[1] - z);
    best = min(best, g);
    return [x, z, g];
  });
  let x = 0,
    z = 0,
    n = 0;
  for (const p of near)
    if (p[2] < best + 0.35) {
      x += p[0];
      z += p[1];
      n++;
    }
  const from = nearest(a, x / n, z / n),
    to = nearest(b, from[0], from[1]);
  return { from, to, gap: hypot(to[0] - from[0], to[1] - from[1]) };
}

class Net {
  constructor(kit, world) {
    this.world = world;
    this.nodes = kit.roofs.map((r, i) => ({ i, x: r.x, y: r.top, z: r.z, roof: r, ways: [] }));
    for (const pts of Object.values(kit.paths ?? {})) this._line(pts);
    const n = (this.roofs = kit.roofs.length),
      reach = kit.roofs.map((r) => hypot(r.w, r.d) / 2);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = kit.roofs[i],
          b = kit.roofs[j];
        if (hypot(a.x - b.x, a.z - b.z) - reach[i] - reach[j] > 40) continue;
        const c = crossing(a, b);
        this._way(i, j, a.top, b.top, c.from, c.to, c.gap);
        this._way(j, i, b.top, a.top, c.to, c.from, c.gap);
      }
    for (const z of kit.ziplines ?? []) this._link(z.a, z.b, 10 + 0.15 * hypot(z.a[0] - z.b[0], z.a[2] - z.b[2]));
    for (const u of kit.updrafts ?? []) this._lift(u);
  }

  /** One roof to the next: is it a jump, a climb or a throw of the tether? Cheap ways win, so the bird leads you along what is fun to run. */
  _way(i, j, top, there, from, to, gap) {
    const up = there - top;
    let cost = Infinity;
    if (gap <= 7.4 && up <= 1.1 && up > -16) cost = 6 + gap + max(0, -up - 3) * 0.8;
    else if (gap <= 5.2 && up <= 3.3 && up > 0) cost = 11 + gap + up * 3;
    else if (gap <= 1.6 && up <= 4 && up > 0) cost = 12 + up * 3;
    else if (hypot(gap, up) <= 40 && up < 26 && up > -30 && this._sees(from, top, to, there)) cost = 30 + gap + max(0, up) * 1.4;
    if (cost < Infinity) this.nodes[i].ways.push({ to: j, cost, a: [from[0], top, from[1]], b: [to[0], there, to[1]], gap });
  }
  /** A clear line for the tether from one roof's edge to the other's? */
  _sees(from, top, to, there) {
    const x = to[0] - from[0],
      y = there - 0.4 - top - 1.6,
      z = to[1] - from[1],
      d = hypot(x, y, z) || 1,
      h = this.world.raycast(from[0], top + 1.6, from[1], x / d, y / d, z / d, d, F.THIN, (this._hit ??= {}));
    return !h || h.t > d - 2.5;
  }
  /** A line somebody drew by hand: better than anything worked out here, so following it is cheap. */
  _line(pts) {
    let last = -1;
    for (const p of pts) {
      const i = this.nodes.push({ i: this.nodes.length, x: p[0], y: p[1], z: p[2], roof: null, ways: [] }) - 1;
      if (last >= 0) {
        const q = this.nodes[last],
          d = hypot(p[0] - q.x, p[1] - q.y, p[2] - q.z),
          way = { cost: d * 0.55, a: [q.x, q.y, q.z], b: [...p], gap: 0 };
        q.ways.push({ ...way, to: i });
      }
      last = i;
    }
  }
  /** Joins the places at two points, one way. */
  _link(a, b, cost) {
    const i = this.roofAt(a[0], a[1] + 1, a[2]),
      j = this.roofAt(b[0], b[1] + 1, b[2]);
    // the upper end has to be within reach of that roof: the cable home from the top of the Spire is not a way out of its terrace
    if (i >= 0 && j >= 0 && i !== j && a[1] - this.nodes[i].y < 12)
      this.nodes[i].ways.push({ to: j, cost, a: [...a], b: [...b], gap: hypot(a[0] - b[0], a[2] - b[2]) });
  }
  /** Rising air reaches every roof around it that is not much higher than its top. */
  _lift({ p, h, gate }) {
    if (gate) return;
    const i = this.roofAt(p[0], p[1] + 1, p[2]);
    if (i < 0) return;
    for (let j = 0; j < this.roofs; j++) {
      const b = this.nodes[j].roof,
        q = nearest(b, p[0], p[2]),
        g = hypot(q[0] - p[0], q[1] - p[2]);
      if (j !== i && g < 14 && b.top > this.nodes[i].y + 2 && b.top < p[1] + h)
        this.nodes[i].ways.push({ to: j, cost: 14 + g, a: [p[0], p[1] + h - 1, p[2]], b: [q[0], b.top, q[1]], gap: g });
    }
  }
  /** Joins the hand-drawn lines to the roofs they cross. Done last, when all roofs are known. */
  weave() {
    for (let i = this.roofs; i < this.nodes.length; i++) {
      const n = this.nodes[i],
        j = this.roofAt(n.x, n.y + 0.8, n.z);
      if (j < 0 || abs(this.nodes[j].y - n.y) > 1.5) continue;
      const p = [n.x, n.y, n.z];
      n.ways.push({ to: j, cost: 1, a: p, b: p, gap: 0 });
      this.nodes[j].ways.push({ to: i, cost: 1, a: p, b: p, gap: 0 });
    }
    return this;
  }
  /** The roof under a point, or the closest one that is not above it. -1 if there are none. */
  roofAt(x, y, z) {
    let best = -1,
      score = Infinity;
    for (let i = 0; i < this.nodes.length && this.nodes[i].roof; i++) {
      const r = this.nodes[i].roof;
      if (r.top > y + 0.6) continue;
      const q = nearest(r, x, z),
        s = hypot(q[0] - x, q[1] - z) * 3 + (y - r.top);
      if (s < score) {
        score = s;
        best = i;
      }
    }
    return best;
  }

  /** A*. Returns the ways to take, or null. */
  route(from, to) {
    const n = this.nodes.length,
      g = (this._g ??= new Float64Array(n)),
      f = (this._f ??= new Float64Array(n)),
      came = (this._came ??= new Int32Array(n)),
      via = (this._via ??= new Array(n)),
      state = (this._state ??= new Uint8Array(n)),
      goal = this.nodes[to],
      open = [from];
    g.fill(Infinity);
    state.fill(0);
    g[from] = 0;
    came[from] = -1;
    const guess = (i) => 0.5 * hypot(this.nodes[i].x - goal.x, this.nodes[i].z - goal.z);
    f[from] = guess(from);
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[k]]) k = i;
      const at = open[k];
      open[k] = open[open.length - 1];
      open.pop();
      state[at] = 2;
      if (at === to) {
        const out = [];
        for (let i = at; came[i] >= 0; i = came[i]) out.push(via[i]);
        return out.reverse();
      }
      const here = this.nodes[at],
        enter = came[at] >= 0 ? via[at].b : null;
      for (const w of here.ways) {
        const walk = enter ? hypot(w.a[0] - enter[0], w.a[2] - enter[2]) : 0,
          c = g[at] + w.cost + walk * (here.roof ? 1 : 0.55);
        if (c >= g[w.to]) continue;
        g[w.to] = c;
        f[w.to] = c + guess(w.to);
        came[w.to] = at;
        via[w.to] = w;
        if (state[w.to] !== 1) {
          state[w.to] = 1;
          open.push(w.to);
        }
      }
    }
    return null;
  }
}

// ---- the bird ---------------------------------------------------------------------------------------------------------------

export class Guide {
  /** kit, world: the city and its CollisionWorld. bus: optional, hears 'swift' {kind: 'chirp' | 'flap' | 'land', x, y, z}. */
  constructor(kit, world, bus = null) {
    Object.assign(this, { kit, world, bus, rand: rng('swift') });
    this.net = new Net(kit, world).weave();
    this.goal = null;
    this.path = [];
    this.stops = [];
    this.s = 0;
    this.u = 0;
    this.time = 0;
    this.here = -1;
    this.think = 0;
    this.idle = 0;
    this.hush = 3;
    this.seat = null;
    this.burst = 0;
    this.beats = 0;
    this.tries = 0;
    this._hit = {};
    this._want = [0, 0, 0];
    /** What the swift is doing. p, v: place and velocity. state: 'fly' | 'hover' | 'perch'. face: where the body points when it is not flying. look: what it looks at. flap 0..1. chirp: seconds since it last spoke. */
    this.out = { p: [0, -999, 0], v: [0, 0, 0], state: 'fly', face: [0, 0, -1], look: [0, 0, 0], flap: 1, chirp: 99, since: 0 };
  }

  /** Where to lead: [x, y, z], or null for nowhere in particular. */
  target(p) {
    if (p === this.goal || (p && this.goal && p[0] === this.goal[0] && p[1] === this.goal[1] && p[2] === this.goal[2])) return;
    this.goal = p ? [...p] : null;
    this.think = 0;
    this.here = -1;
    this._up();
  }
  /** Come and sit here, facing this way, until told otherwise (or null). For the end of the story. */
  sit(p, face = null) {
    this.reserved = p ? { p: [...p], face } : null;
    if (p) this._up();
  }

  _say(kind) {
    const [x, y, z] = this.out.p;
    if (kind === 'chirp') this.out.chirp = 0;
    this.bus?.emit('swift', { kind, x, y, z });
  }
  /** Leaves its seat. */
  _up() {
    const o = this.out;
    this.seat = null;
    if (o.state !== 'perch') return;
    o.state = 'fly';
    o.since = 0;
    o.v[1] += 2.6;
    this.burst = 0.7;
    this._say('flap');
  }

  // ---- the way ahead ------------------------------------------------------------------------------------------------

  /** Works out the way from the player to the goal and turns it into a line through the air. */
  _plan(player) {
    const { x, y, z } = player.pos,
      from = this.net.roofAt(x, y + 1, z);
    if (from < 0) {
      this.path = [];
      return;
    }
    const g = this.goal,
      to = this.net.roofAt(g[0], g[1] + 1, g[2]),
      ways = from === to ? [] : this.net.route(from, to);
    this.here = from;
    this.lost = !ways;
    const pts = [[x, max(y, this.net.nodes[from].y) + CLEAR + 0.4, z]],
      stops = [];
    let length = 0;
    for (const w of ways ?? []) {
      const p = pts[pts.length - 1];
      length += hypot(w.a[0] - p[0], w.a[2] - p[2]) + w.gap;
      stops.push([...w.a]);
      pts.push([w.a[0], w.a[1] + CLEAR + 0.5, w.a[2]]);
      if (w.gap > 2) pts.push([(w.a[0] + w.b[0]) / 2, max(w.a[1], w.b[1]) + CLEAR + 1.4, (w.a[2] + w.b[2]) / 2]);
      pts.push([w.b[0], w.b[1] + CLEAR + 0.5, w.b[2]]);
      if (length > FAR) break;
    }
    if (length <= FAR) pts.push([g[0], g[1] + 0.6, g[2]]);
    this.path = this._smooth(pts);
    this.stops = stops;
    this.s = 0;
    this.u = min(this.u, LEAD[1]);
    // the bird may be anywhere: join the line where it passes closest
    let best = Infinity;
    for (let i = 0; i < this.path.length && i * STEP < 45; i++) {
      const q = this.path[i],
        d = hypot(q[0] - this.out.p[0], q[1] - this.out.p[1], q[2] - this.out.p[2]);
      if (d < best) {
        best = d;
        this.u = i * STEP;
      }
    }
  }
  /** Even steps along a polyline, lifted over whatever stands in the way, with the corners taken off. */
  _smooth(pts) {
    const out = [];
    let left = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i],
        b = pts[i + 1],
        d = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      for (; left < d; left += STEP) {
        const t = left / d;
        out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
      }
      left -= d;
    }
    out.push([...pts[pts.length - 1]]);
    const n = out.length,
      low = out.map((p) => {
        const g = this.world.ground(p[0], p[2], p[1] + 9, 40, this._hit);
        return g ? g.y + CLEAR : -1e9;
      });
    for (let i = 0; i < n - 1; i++) out[i][1] = max(out[i][1], low[i], i > 0 ? low[i - 1] - 0.3 : -1e9, low[i + 1] - 0.3);
    for (let k = 0; k < 3; k++)
      for (let i = 1; i < n - 1; i++)
        for (let a = 0; a < 3; a++)
          out[i][a] =
            a === 1 ? max(low[i], (out[i - 1][1] + 2 * out[i][1] + out[i + 1][1]) / 4) : (out[i - 1][a] + 2 * out[i][a] + out[i + 1][a]) / 4;
    return out;
  }
  /** The point s metres along the way. */
  _at(s, out = [0, 0, 0]) {
    const p = this.path,
      n = p.length;
    if (!n) return out;
    const t = clamp(s / STEP, 0, n - 1),
      i = min(floor(t), n - 2);
    if (n === 1) {
      out[0] = p[0][0];
      out[1] = p[0][1];
      out[2] = p[0][2];
      return out;
    }
    const f = t - i,
      a = p[i],
      b = p[i + 1];
    out[0] = lerp(a[0], b[0], f);
    out[1] = lerp(a[1], b[1], f);
    out[2] = lerp(a[2], b[2], f);
    return out;
  }
  get length() {
    return max(0, this.path.length - 1) * STEP;
  }

  /** Keeps track of how far along the way the player is. Returns how far they are from it. */
  _follow(player) {
    const { x, y, z } = player.pos;
    let best = Infinity,
      at = this.s;
    const from = max(0, floor(this.s / STEP) - 3),
      to = min(this.path.length - 1, from + 16);
    for (let i = from; i <= to; i++) {
      const q = this.path[i],
        d = hypot(q[0] - x, (q[1] - y - CLEAR) * 0.6, q[2] - z);
      if (d < best) {
        best = d;
        at = i * STEP;
      }
    }
    this.s = at;
    return best;
  }

  // ---- places to sit ------------------------------------------------------------------------------------------------

  /** Somewhere to wait that the player can see: the edge they have to leave from, or the best thing to sit on near the way. */
  _seat(player) {
    const ex = player.pos.x,
      ey = player.pos.y + 1.6,
      ez = player.pos.z,
      r = this.rand;
    let best = null,
      score = 0;
    const consider = (x, z, high, bonus) => {
      const g = this.world.ground(x, z, high, 14, this._hit);
      if (!g || g.y < 2 || g.col.s === 'water' || g.col.s === 'foliage') return;
      const y = g.y,
        d = hypot(x - ex, y - ey, z - ez);
      if (d < 4.5 || d > 30) return;
      const dx = x - ex,
        dy = y + 0.12 - ey,
        dz = z - ez,
        l = hypot(dx, dy, dz),
        hit = this.world.raycast(ex, ey, ez, dx / l, dy / l, dz / l, l - 0.15, F.THIN, this._hit);
      if (hit) return; // out of sight is no use
      const lift = clamp((y - player.pos.y + 1) / 3),
        s = bonus + lift - abs(d - 12) * 0.05 + r() * 0.15;
      if (s > score) {
        score = s;
        best = { p: [x, y, z], face: null };
      }
    };
    for (const e of this.stops) {
      const q = this._at(this.s);
      if (hypot(e[0] - q[0], e[2] - q[2]) > 26) continue;
      const k = this._inward(e);
      for (const w of [0.16, 0.5])
        for (const o of [0, 1.1, -1.1]) consider(e[0] + k[0] * w - k[1] * o, e[2] + k[1] * w + k[0] * o, e[1] + 2.5, 2.2 - w);
    }
    for (let s = this.s + 7; s < min(this.length, this.s + 22); s += 3) {
      const q = this._at(s);
      for (const o of [0, 2.2, -2.2]) consider(q[0] + o, q[2] + o * 0.6, q[1] + 3, 0.6);
    }
    return best;
  }
  /** Unit vector from a take-off point back towards the middle of its roof: parapets are 0.3 m wide. */
  _inward(e) {
    const i = this.net.roofAt(e[0], e[1] + 0.5, e[2]),
      r = this.net.nodes[max(0, i)]?.roof;
    if (!r) return [0, 0];
    const c = cos(r.yaw),
      s = sin(r.yaw),
      dx = e[0] - r.x,
      dz = e[2] - r.z,
      u = (dx * c - dz * s) / (r.w / 2),
      v = (dx * s + dz * c) / (r.d / 2),
      eu = abs(u) > abs(v) ? -Math.sign(u) : 0,
      ev = eu ? 0 : -Math.sign(v);
    return [eu * c + ev * s, -eu * s + ev * c];
  }

  // ---- every frame ---------------------------------------------------------------------------------------------------

  /** Moves the bird on by dt. player: pos, vel, speed. Returns this.out. */
  update(dt, player) {
    const o = this.out,
      { x, y, z } = player.pos,
      r = this.rand;
    if (dt <= 0) return o;
    dt = min(dt, 0.05);
    this.time += dt;
    o.chirp += dt;
    o.since += dt;
    this.hush -= dt;
    if (o.p[1] < -900) {
      o.p[0] = x + 3;
      o.p[1] = y + 5;
      o.p[2] = z + 6;
    } // the first time anybody asks
    if (hypot(o.p[0] - x, o.p[1] - y, o.p[2] - z) > 160) {
      const q = this._at(this.s + 14);
      o.p[0] = q[0] + 14;
      o.p[1] = max(q[1], y) + 16;
      o.p[2] = q[2] + 14;
      o.v.fill(0);
      this._up();
    } // the player was moved, not running
    const speed = hypot(player.vel.x, player.vel.y, player.vel.z);
    this.idle = speed < 2.2 ? this.idle + dt : 0;

    // keep the plan fresh: a new roof, or a player who has left the line, needs a new one
    this.think -= dt;
    const away = this.path.length ? this._follow(player) : 99;
    if (this.goal && this.think <= 0) {
      const at = this.net.roofAt(x, y + 1, z);
      this.think = 0.5;
      if ((at !== this.here && (away > 5 || !this.path.length)) || away > 14 || (this.s > this.length - 30 && this.length > FAR * 0.6)) {
        this._plan(player);
        this.think = 1.2;
      }
    }

    const want = this._want;
    let brisk = 1,
      arrive = false;
    if (this.reserved) {
      want[0] = this.reserved.p[0];
      want[1] = this.reserved.p[1];
      want[2] = this.reserved.p[2];
      arrive = true;
      this.seat = this.reserved;
    } else if (this.goal && this.path.length) {
      const lead = clamp(LEAD[0] + speed * 1.15, ...LEAD),
        end = this.length,
        ahead = min(end, this.s + lead);
      if (this.idle > PATIENCE && !this.seat && this.tries <= 0) {
        this.seat = this._seat(player);
        this.tries = 1.5;
      }
      this.tries -= dt;
      if (this.seat) {
        const [px, py, pz] = this.seat.p,
          d = hypot(px - x, py - y, pz - z);
        if (d < 4.2 || d > 34 || (speed > 5 && this.s + lead > this.u + 4)) {
          this._up();
          this.hush = min(this.hush, 0.1);
        }
      }
      if (this.seat) {
        want[0] = this.seat.p[0];
        want[1] = this.seat.p[1];
        want[2] = this.seat.p[2];
        arrive = true;
      } else {
        this.u = clamp(this.u + clamp((ahead - this.u) * 2.2, -9, SPRINT) * dt, 0, end);
        this._at(this.u, want);
        const w = this.time,
          sway = 0.7 + 0.5 * noise1(w * 0.23, 5),
          q = this._at(this.u + 3, (this._q ??= [0, 0, 0])),
          dx = q[0] - want[0],
          dz = q[2] - want[2],
          l = hypot(dx, dz) || 1;
        const side = sway * sin(w * 1.25 + noise1(w * 0.31, 9) * 2.4);
        want[0] += (-dz / l) * side;
        want[2] += (dx / l) * side;
        want[1] += 0.35 * sin(w * 0.93); // never quite straight
        if (this.u >= end - 1) {
          const a = w * 1.5;
          want[0] += cos(a) * 1.9;
          want[2] += sin(a) * 1.9;
          want[1] += 0.5;
        } // here it is: round and round
      }
      brisk = clamp((this.s + lead - this.u) / 12, 0.55, 2);
    } else {
      const a = this.time * 1.05,
        R = 4.6 + 1.6 * sin(this.time * 0.37);
      want[0] = x + cos(a) * R;
      want[1] = y + 3.4 + 0.8 * sin(this.time * 0.8);
      want[2] = z + sin(a) * R;
    } // nowhere to go: loops around the player

    if (o.state === 'perch') this._rest(dt, player);
    else this._fly(dt, want, brisk, arrive, player);
    if (this.hush <= 0 && o.state !== 'fly') {
      this._say('chirp');
      this.hush = r.range(6, 11);
    }
    return o;
  }

  /** Sitting: keeps an eye on the player, hops round now and then. */
  _rest(dt, player) {
    const o = this.out;
    o.flap = 0;
    o.v.fill(0);
    o.look[0] = player.pos.x;
    o.look[1] = player.pos.y + 1.6;
    o.look[2] = player.pos.z;
    if (this.seat) for (let a = 0; a < 3; a++) o.p[a] = damp(o.p[a], this.seat.p[a], 16, dt);
  }

  /** Flying: bursts of quick wingbeats, then a glide; brakes with a flutter before it sits down. */
  _fly(dt, want, brisk, arrive, player) {
    const o = this.out,
      { p, v } = o,
      dx = want[0] - p[0],
      dy = want[1] - p[1],
      dz = want[2] - p[2],
      d = hypot(dx, dy, dz) || 1e-6,
      landing = arrive && d < 3.2;
    const top = arrive ? min(SPRINT, 0.4 + d * 2.3) : min(SPRINT, max(CRUISE * brisk, 1) * clamp(d / 2.5, 0, 2.2)),
      high = arrive && d > 0.7 ? 0.32 : 0; // comes in from a little above
    const k = 1 - Math.exp(-(landing ? 9 : 4.2) * dt);
    v[0] += ((dx / d) * top - v[0]) * k;
    v[1] += (((dy + high) / d) * top - v[1]) * k;
    v[2] += ((dz / d) * top - v[2]) * k;
    this._steer(dt);
    for (let a = 0; a < 3; a++) p[a] += v[a] * dt;
    const s = hypot(...v);
    this.burst -= dt;
    if (this.burst < -(s > 7 && v[1] < 1.2 ? 0.55 : 0.05)) {
      this.burst = this.rand.range(0.35, 0.8);
      if (s > 4 || o.state === 'hover') this._say('flap');
    }
    o.flap = damp(o.flap, landing || s < 4 ? 1 : this.burst > 0 || v[1] > 2 ? 0.85 : 0, 14, dt);
    o.state = s < 1.6 && !arrive ? 'hover' : 'fly';
    const near = hypot(player.pos.x - p[0], player.pos.z - p[2]);
    if (near < 14 || s < 3) {
      o.look[0] = player.pos.x;
      o.look[1] = player.pos.y + 1.6;
      o.look[2] = player.pos.z;
    } else for (let a = 0; a < 3; a++) o.look[a] = p[a] + v[a];
    if (landing) {
      const f = this.seat?.face,
        l = hypot(player.pos.x - want[0], player.pos.z - want[2]) || 1;
      o.face[0] = f ? f[0] : (player.pos.x - want[0]) / l;
      o.face[1] = 0;
      o.face[2] = f ? f[2] : (player.pos.z - want[2]) / l;
      if (d < 0.09) {
        p[0] = want[0];
        p[1] = want[1];
        p[2] = want[2];
        v.fill(0);
        o.state = 'perch';
        o.since = 0;
        this._say('land');
        this.hush = min(this.hush, 0.9);
      }
    }
  }
  /** Never through a wall: looks along its way, slides off what it sees and climbs. */
  _steer(dt) {
    const { p, v } = this.out,
      s = hypot(...v);
    if (s < 0.5) return;
    const look = 0.35 + s * 0.22,
      h = this.world.raycast(p[0], p[1], p[2], v[0] / s, v[1] / s, v[2] / s, look, F.THIN, this._hit);
    if (!h) return;
    if (this.seat && hypot(h.x - this.seat.p[0], h.y - this.seat.p[1], h.z - this.seat.p[2]) < 0.8) return; // that is where it wants to go
    const into = v[0] * h.nx + v[1] * h.ny + v[2] * h.nz,
      k = clamp(1.25 - h.t / look);
    if (into < 0) {
      v[0] -= h.nx * into * k;
      v[1] -= h.ny * into * k;
      v[2] -= h.nz * into * k;
    }
    if (h.ny < 0.5) v[1] += 26 * k * dt + (h.t < 0.6 ? 2 : 0);
    const again = hypot(...v),
      step = again * dt + 0.12,
      w = this.world.raycast(p[0], p[1], p[2], v[0] / again, v[1] / again, v[2] / again, step, F.THIN, this._hit);
    if (w) {
      const q = v[0] * w.nx + v[1] * w.ny + v[2] * w.nz;
      v[0] -= w.nx * (q - 0.4);
      v[1] -= w.ny * (q - 0.4);
      v[2] -= w.nz * (q - 0.4);
    }
  }
}
