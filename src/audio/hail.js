// Hail: ice pellets that click and hop. Close ones are played live, every hop on its own, where the game sees them land
// ('hail-hit'); the mass of them is a rustling loop, and under a roof it turns into applause.

import { TAU, clamp } from '../core/m.js';
import { rng } from '../core/rng.js';
import { Glide, Poisson, burst, kernel, node, ring, shower, threeDistances } from './dsp.js';

/** One pellet on each surface: a tiny bright tick, the ring of what it hit, and a little body so that it is not only a click. */
const PELLETS = {
  concrete(x, rate, r) {
    burst(x, rate, r, { lo: 1700, hi: 6000, decay: 0.0012, attack: 0.0002 });
    ring(x, rate, { f: r.range(2300, 3400), decay: 0.0032, gain: 0.7, attack: 0.0003 });
    ring(x, rate, { f: r.range(900, 1400), decay: 0.004, gain: 0.35, attack: 0.0003 });
  },
  metal(x, rate, r) {
    const f = r.range(900, 1900);
    [1, 1.62, 2.41, 3.3].forEach((ratio, i) =>
      ring(x, rate, { f: f * ratio, decay: r.range(0.022, 0.05) / (1 + 0.8 * i), gain: 0.7 / (1 + i) ** 1.1, attack: 0.0004 }),
    );
    burst(x, rate, r, { lo: 1200, hi: 5000, decay: 0.0012, gain: 0.9, attack: 0.0002 });
  },
  glass(x, rate, r) {
    const f = r.range(1900, 2900);
    ring(x, rate, { f, decay: 0.016, gain: 0.8, attack: 0.0003 });
    ring(x, rate, { f: f * 1.71, decay: 0.008, gain: 0.3, attack: 0.0003 });
    burst(x, rate, r, { lo: 1200, hi: 5400, decay: 0.0013, gain: 0.7, attack: 0.0002 });
  },
  membrane(x, rate, r) {
    burst(x, rate, r, { lo: 700, hi: 3600, decay: 0.0024, attack: 0.0003 });
    ring(x, rate, { f: r.range(380, 620), decay: 0.006, gain: 0.45, attack: 0.0006 });
    ring(x, rate, { f: r.range(1700, 2600), decay: 0.0026, gain: 0.5, attack: 0.0003 });
  },
  /** From below, through a sheet of metal or a tight cloth: a small drum with a bright skin. */
  roof(x, rate, r) {
    const f = r.pick([204, 238, 271, 322]) * r.range(0.97, 1.03);
    [1, 1.59, 2.3, 3.4].forEach((ratio, i) =>
      ring(x, rate, { f: f * ratio, decay: r.range(0.018, 0.03) / (1 + 0.5 * i), gain: 0.8 / (1 + i) ** 0.5, attack: 0.001 }),
    );
    burst(x, rate, r, { lo: 500, hi: 3000, decay: 0.0035, gain: 1.7, attack: 0.0005 });
  },
};
const AS = { tile: 'concrete', gravel: 'concrete', grate: 'metal', wood: 'membrane', cloth: 'membrane', foliage: 'membrane', water: 'membrane' };

/** A whole field of them. `mix` says how many different ones of each kind there are; ice stays bright even from afar. */
function mass(mix, r, options) {
  return function* paint(ears, rate) {
    const sounds = [];
    for (const [kind, share] of Object.entries(mix)) {
      for (let i = 0; i < share * 4; i++) {
        sounds.push(
          threeDistances(
            kernel(rate, 0.2, (x) => PELLETS[kind](x, rate, r), 0.02),
            rate,
            9000,
            5500,
          ),
        );
        yield;
      }
    }
    yield* shower(ears, rate, r, { ...options, sounds });
  };
}

export class Hail {
  constructor(engine) {
    this.engine = engine;
    this.rand = rng('hail');
    this.unseen = 9; // seconds since the game last reported a close pellet
  }

  async prepare() {
    const { engine } = this,
      { ctx } = engine,
      r = rng('ice');
    const gain = (value, dest) => node(ctx, 'Gain', { gain: value }, dest);
    this.one = {};
    for (const [kind, paint] of Object.entries(PELLETS)) {
      this.one[kind] = [];
      for (let i = 0; i < 10; i++) {
        this.one[kind].push(engine.wrap(kernel(engine.rate, 0.3, (x) => paint(x, engine.rate, r))));
        await engine.breathe();
      }
    }
    const open = await engine.bakeSlowly(
      11,
      2,
      mass({ concrete: 9, membrane: 4, metal: 2 }, r, { perSecond: 260, height: 2, radius: 13, hops: 1.8, swells: 0.6 }),
      { rate: 32000 },
    );
    const roof = await engine.bakeSlowly(13, 2, mass({ roof: 10 }, r, { perSecond: 85, height: 1.2, radius: 5, hops: 1.2, swells: 0.5 }), {
      rate: 24000,
    });

    // The ear is most sensitive between 3 and 6 kHz, exactly where ice is loudest. Taking some of that away keeps it exciting for long.
    this.layers = { bed: gain(1, engine.bus.weather), roof: gain(1, engine.bus.weather) };
    const outside = node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: 11000, Q: 0 }, this.layers.bed);
    const softer = node(ctx, 'BiquadFilter', { type: 'peaking', frequency: 4300, Q: 0.8, gain: -4.5 }, outside);
    this.outside = new Glide(outside.frequency, 0.45, 0.01);
    this.bed = engine.loop(open, softer, { gain: 0 });
    this.drum = engine.loop(roof, this.layers.roof, { gain: 0 });
    this.clock = new Poisson(this.rand);
    engine.events.on('hail-hit', (hit) => {
      this.unseen = 0;
      this._hit(hit);
    });
  }

  update(dt, s) {
    const { cover } = s,
      hail = s.weather.hail * (1 - s.above) ** 1.5,
      gust = 1 + 0.8 * (s.weather.gustNow - 0.5 * s.weather.gust);
    this.unseen += dt;
    this.bed.level(0.7 * hail ** 1.2 * gust * (1 - 0.6 * cover), 0.5);
    this.drum.level(0.8 * hail * gust * cover, 0.5);
    this.outside.to(11000 * (1300 / 11000) ** cover, this.engine.ctx.currentTime);

    // pellets on the hood or the roof above are always ours; those around us only while the game does not report any
    const r = this.rand,
      rate = hail * (6 * cover + (this.unseen > 2 ? 7 : 2) * (1 - cover)),
      now = this.engine.ctx.currentTime;
    this.clock.run(now, now + this.engine.ahead, rate, (at) => {
      this._bounce(cover > 0.5 ? 'roof' : this.unseen > 2 ? (s.player.surf ?? 'concrete') : 'membrane', r() * TAU, at, 1.7 * r.range(0.25, 1) ** 1.5);
    });
  }

  /** near: 0..1, how close to the player it fell; worked out from the distance if the game does not say. */
  _hit({ x, y, z, surf, near }) {
    const { azimuth, dist } = this.engine.locate(x, y, z);
    this._bounce(surf, azimuth, this.engine.ctx.currentTime, 2 * clamp(near === undefined ? 1.3 - dist / 9 : Number(near), 0.08, 1));
  }

  /** The pellet and its hops: each lower than the last, so they come faster and faster. */
  _bounce(surf, azimuth, at, gain) {
    const r = this.rand,
      bank = this.one[surf] ?? this.one[AS[surf]] ?? this.one.concrete,
      sound = r.pick(bank);
    for (let hops = r.int(1, 4), wait = r.range(0.07, 0.21); hops >= 0; hops--) {
      this.engine.around.play(sound, azimuth, { at, gain, rate: r.range(0.94, 1.08) });
      at += wait;
      wait *= r.range(0.42, 0.62);
      gain *= r.range(0.35, 0.6);
    }
  }
}
