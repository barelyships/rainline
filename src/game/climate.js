// Every part of town has its own air: the haze of sodium lamps over the Gantries, green mist on Glasshouse Hill, neon in the fog of the Lanternway.
// The weather is the same everywhere; this only tints what the rain and the clouds send back. Borders are eighty metres wide, so nobody sees one.
import { clamp, damp, smoothstep } from '../core/m.js';

/** Factors on the weather's own values. hor, core, gnd: light from the horizon, the dome over the city, the streets. mist, fog: how much of either. tint: the grade. */
const A = (o) => ({ hor: [1, 1, 1], core: [1, 1, 1], gnd: [1, 1, 1], tint: [1, 1, 1], mist: 1, fog: 1, ...o });
export const AIR = {
  saltmarket: A({ hor: [1.28, 1.0, 0.76], core: [1.22, 0.98, 0.76], gnd: [1.45, 1.05, 0.72], tint: [1.02, 1.0, 0.975] }),
  gantries: A({ hor: [1.75, 1.02, 0.6], core: [1.55, 0.96, 0.6], gnd: [1.7, 1.0, 0.55], tint: [1.045, 0.99, 0.94], mist: 1.25, fog: 1.25 }),
  glasshouse: A({ hor: [0.8, 1.22, 0.96], core: [0.86, 1.18, 0.88], gnd: [0.85, 1.4, 0.9], tint: [0.965, 1.02, 0.98], mist: 1.8, fog: 1.2 }),
  lanternway: A({ hor: [1.5, 0.76, 1.32], core: [1.5, 0.72, 1.12], gnd: [1.7, 0.66, 1.1], tint: [1.025, 0.97, 1.02], mist: 1.3, fog: 1.1 }),
  cisterns: A({ hor: [0.66, 0.98, 1.38], core: [0.74, 1.0, 1.3], gnd: [0.68, 1.05, 1.35], tint: [0.965, 1.0, 1.035], mist: 0.5, fog: 0.55 }),
  bridge: A({ hor: [0.86, 1.0, 1.16], core: [1.15, 1.0, 0.86], gnd: [1.1, 1.0, 0.95], tint: [1.005, 1.0, 1.0], mist: 1.15, fog: 0.75 }),
  meadow: A({ hor: [0.98, 1.12, 0.84], core: [1.1, 1.08, 0.8], gnd: [1.0, 1.3, 0.7], tint: [1.0, 1.015, 0.965], mist: 1.5, fog: 0.9 }),
  midtown: A({ hor: [0.96, 1.0, 1.1], core: [1.12, 1.06, 1.0], mist: 0.85, fog: 0.85 }),
  spire: A({ hor: [0.92, 0.96, 1.16], core: [1.05, 1.0, 1.05], mist: 0.8, fog: 0.9 }),
};
const PLAIN = A({}),
  NUM = ['mist', 'fog'],
  VEC = ['hor', 'core', 'gnd', 'tint'],
  REACH = 40;

export class Climate {
  /** areas: [{ id, title, rects: [[x0, x1, z0, z1], ...] }] */
  constructor(areas, bus = null) {
    this.areas = areas;
    this.bus = bus;
    this.now = structuredClone(PLAIN);
    this.fresh = true;
    this.here = null;
    this.stay = 0;
    this.seen = new Map();
    this.clock = 0;
  }

  /** How far (x, z) lies outside an area, negative inside it. */
  static outside({ rects }, x, z) {
    let best = Infinity;
    for (const [x0, x1, z0, z1] of rects) best = Math.min(best, Math.max(x0 - x, x - x1, z0 - z, z - z1));
    return best;
  }

  /** Eases towards the air at this place. jump: at once, after a cut. */
  update(dt, x, z, jump = false) {
    const want = structuredClone(PLAIN),
      w = this.areas.map((a) => smoothstep(REACH, -REACH, Climate.outside(a, x, z))),
      all = w.reduce((s, v) => s + v, 0),
      scale = 1 / Math.max(1, all);
    this.areas.forEach((a, i) => {
      const air = AIR[a.id];
      if (!air || w[i] <= 0) return;
      for (const n of NUM) want[n] += (air[n] - 1) * w[i] * scale;
      for (const n of VEC) for (let c = 0; c < 3; c++) want[n][c] += (air[n][c] - 1) * w[i] * scale;
    });
    const ease = (a, b) => (jump || this.fresh ? b : damp(a, b, 0.9, dt));
    for (const n of NUM) this.now[n] = ease(this.now[n], want[n]);
    for (const n of VEC) for (let c = 0; c < 3; c++) this.now[n][c] = ease(this.now[n][c], want[n][c]);
    this.fresh = false;
  }

  /** The weather as it looks from here. above: 0 in the city, 1 over the clouds, where every place is the same. */
  apply(weather, above = 0) {
    const out = (this.out ??= Object.create(weather)),
      k = 1 - clamp(above);
    for (const n of NUM) out[n] = weather[n] * (1 + (this.now[n] - 1) * k);
    for (const n of VEC) out[n] = weather[n].map((v, c) => v * (1 + (this.now[n][c] - 1) * k));
    return out;
  }

  /** Says where you are when you come to a different part of town, unless you have only just left it. */
  announce(dt, x, z) {
    this.clock += dt;
    let area = null;
    for (const a of this.areas) if (Climate.outside(a, x, z) < 0) area = a; // the last one wins: the Spire stands in the middle of midtown
    if (area && area !== this.here) {
      if ((this.stay += dt) < 0.8) return;
      this.here = area;
      const last = this.seen.get(area.id);
      if (last === undefined || this.clock - last > 150) this.bus?.emit('place', { id: area.id, title: area.title, first: last === undefined });
    }
    this.stay = 0;
    if (this.here) this.seen.set(this.here.id, this.clock);
  }
}
