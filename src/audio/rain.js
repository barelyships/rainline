// The rain. None of it is filtered noise: every layer is a sum of separate impacts, from a whole city of roofs too far away to tell
// apart down to single drops next to your ear.
//
//   far     the city: a low and a high band per ear, each swelling and fading on its own
//   mid     the roofs around you, a sparse and a dense loop, every impact placed around the head
//   near    single drops, played live: concrete, puddles, roofing, metal, glass, leaves, the hood of your raincoat; drips from ledges
//   gutter  water running down a pipe, always a little behind the sky
//   roof    the drumming above your head once you step under something

import { TAU, clamp, damp, lerp, smoothstep } from '../core/m.js';
import { noise1, rng } from '../core/rng.js';
import { Glide, Poisson, bubble, burst, hollow, kernel, node, ring, seamless, shower, stream, threeDistances, wash } from './dsp.js';

/** What one drop sounds like on each surface. `size` is 1 for an ordinary drop; fat ones are lower and ring longer. */
const DROPS = {
  concrete(x, rate, r, size) {
    burst(x, rate, r, { lo: 500, hi: 3800 / size, decay: 0.0018 * size, attack: 0.0003 });
    ring(x, rate, { f: r.range(430, 700) / size ** 0.6, decay: 0.005 * size, gain: 0.8, attack: 0.0006 });
    burst(x, rate, r, { at: 0.0015, lo: 1500, hi: 4500, decay: 0.008, gain: 0.06, attack: 0.001 });
  },
  /** The impact is only a tick. The plip is the bubble that the closing crater traps a few milliseconds later. */
  puddle(x, rate, r, size) {
    const wait = r.range(0.004, 0.016) * size;
    burst(x, rate, r, { lo: 900, hi: 3600, decay: 0.0012, gain: 0.35, attack: 0.0003 });
    bubble(x, rate, { at: wait, r: r.range(1.3, 2.9) * size, rise: r.range(0.05, 0.2) });
    if (r.chance(0.4)) bubble(x, rate, { at: wait + r.range(0.006, 0.03), r: r.range(0.9, 1.6) * size, gain: 0.35, rise: r.range(0.05, 0.2) });
  },
  membrane(x, rate, r, size) {
    const f = r.range(190, 340) / size ** 0.5;
    ring(x, rate, { f, decay: 0.013 * size, attack: 0.0012 });
    ring(x, rate, { f: f * r.range(1.5, 1.8), decay: 0.007 * size, gain: 0.5, attack: 0.0012 });
    burst(x, rate, r, { lo: 200, hi: 1300 / size, decay: 0.005, gain: 0.9, attack: 0.0007 });
  },
  metal(x, rate, r, size) {
    const f = r.range(520, 1500) / size ** 0.4;
    [1, 1.47, 2.09, 2.56, 3.39].forEach((ratio, i) =>
      ring(x, rate, { f: f * ratio, decay: r.range(0.03, 0.075) / (1 + i * 0.7), gain: 0.8 / (1 + i) ** 1.5, attack: 0.0006 }),
    );
    burst(x, rate, r, { lo: 700, hi: 3500, decay: 0.0015, gain: 0.5, attack: 0.0004 });
  },
  glass(x, rate, r, size) {
    const f = r.range(900, 1900) / size ** 0.5;
    ring(x, rate, { f, decay: 0.014, attack: 0.0005 });
    ring(x, rate, { f: f * 1.72, decay: 0.008, gain: 0.4, attack: 0.0005 });
    burst(x, rate, r, { lo: 700, hi: 4200, decay: 0.002, gain: 0.8, attack: 0.0003 });
  },
  leaf(x, rate, r, size) {
    burst(x, rate, r, { lo: 500, hi: 3000 / size, decay: 0.006 * size, attack: 0.0009 });
    ring(x, rate, { f: r.range(260, 420), decay: 0.006, gain: 0.5, attack: 0.001 });
  },
  hood(x, rate, r, size) {
    const f = r.range(150, 280) / size ** 0.5;
    ring(x, rate, { f, decay: 0.015, attack: 0.0016 });
    ring(x, rate, { f: f * r.range(1.9, 2.3), decay: 0.008, gain: 0.45, attack: 0.0012 });
    burst(x, rate, r, { lo: 220, hi: 1500, decay: 0.006, gain: 0.8, attack: 0.001 });
    burst(x, rate, r, { at: 0.001, lo: 1400, hi: 3600, decay: 0.005, gain: 0.08, attack: 0.001 });
  },
  /** A heavy drop that has run along a ledge and falls into a puddle: a knock, the bubble it pulls under, a few crumbs of spray. */
  drip(x, rate, r, size) {
    burst(x, rate, r, { lo: 250, hi: 1900, decay: 0.004, gain: 0.45, attack: 0.0006 });
    const wait = r.range(0.012, 0.026);
    bubble(x, rate, { at: wait, r: r.range(3.2, 4.4) * size, rise: r.range(0.08, 0.16) });
    bubble(x, rate, { at: wait + r.range(0.012, 0.045), r: r.range(1.7, 2.4) * size, gain: 0.4, rise: 0.12 });
    for (let i = 0; i < 4; i++) bubble(x, rate, { at: wait + r.range(0.03, 0.13), r: r.range(0.9, 1.4), gain: r.range(0.04, 0.12), rise: 0.1 });
  },
  /** A drop on the sheet above your head, heard from below: a soft knock, then the panel it fell on. */
  roof(x, rate, r, size) {
    const f = r.pick([148, 171, 193, 226, 254, 291]) * r.range(0.97, 1.03); // a handful of panels, each with its own note
    [1, 1.59, 2.14, 2.92, 3.6].forEach((ratio, i) =>
      ring(x, rate, { f: f * ratio, decay: r.range(0.014, 0.024) / (1 + i * 0.4), gain: 0.8 / (1 + i) ** 0.55, attack: 0.0014 }),
    );
    burst(x, rate, r, { lo: 300, hi: 2100 / size, decay: 0.005 * size, gain: 1.9, attack: 0.0008 });
  },
};

/** Loudness of the single drops relative to each other: the musical ones may stand out, the ticking ones may not. */
const PRESENCE = { concrete: 0.85, puddle: 1.15, membrane: 1, metal: 0.8, glass: 0.8, leaf: 0.8, hood: 1.1, drip: 1, roof: 1 };

/** What lies around you, by the surface you stand on: how often the next drop falls on what. */
const AROUND = {
  concrete: { concrete: 5, puddle: 3, membrane: 1, metal: 1 },
  membrane: { membrane: 4, puddle: 3, concrete: 2, metal: 1 },
  metal: { metal: 4, puddle: 2, membrane: 2, concrete: 2 },
  glass: { glass: 5, puddle: 2, concrete: 2, metal: 1 },
  wood: { membrane: 5, concrete: 2, puddle: 2, metal: 1 },
  water: { puddle: 8, concrete: 1, membrane: 1 },
  foliage: { leaf: 6, puddle: 2, membrane: 2 },
};
Object.assign(AROUND, { tile: AROUND.concrete, gravel: AROUND.concrete, grate: AROUND.metal, cloth: AROUND.wood });

/** What falls on the roof above you, by what it is made of, if the game says so (`s.roof`, a surface name). */
const OVERHEAD = { glass: { glass: 3, roof: 1 }, metal: { roof: 4, metal: 1 }, cloth: { hood: 3, roof: 1 }, foliage: { leaf: 3, hood: 1 } };
const SOLID = { roof: 1 };

/**
 * The loops. Their lengths share no factor, so together they would repeat after 172 days, and dark ones are baked at a low sample rate.
 * players: the same buffer can play more than once, at another place, speed and offset. More rain for the same memory.
 */
const BEDS = {
  low: {
    seconds: 17,
    rate: 16000,
    layer: 'far',
    players: [{ pan: -0.7 }, { pan: 0.7, speed: 0.985, offset: 8.3 }],
    paint: ([x], rate, r) => wash(x, rate, r, { lo: 60, hi: 900, tilt: 0, perSecond: 1400 }),
  },
  high: {
    seconds: 19,
    rate: 32000,
    layer: 'far',
    players: [
      { pan: -1, speed: 0.981 },
      { pan: 1, offset: 9.1 },
    ],
    paint: ([x], rate, r) => wash(x, rate, r, { lo: 700, hi: 8000, tilt: -2, perSecond: 4200 }),
  },
  sparse: {
    seconds: 23,
    rate: 32000,
    ears: 2,
    layer: 'mid',
    players: [{}],
    paint: roofs({ concrete: 4, puddle: 4, membrane: 3 }, { perSecond: 150, height: 2.4, radius: 11 }),
  },
  dense: {
    seconds: 13,
    rate: 32000,
    ears: 2,
    layer: 'mid',
    players: [{}],
    paint: roofs({ concrete: 5, membrane: 3, puddle: 2 }, { perSecond: 1300, height: 3, radius: 18 }),
  },
  roof: {
    seconds: 11,
    rate: 24000,
    ears: 2,
    layer: 'roof',
    players: [{}, { speed: 0.93, offset: 5.1 }],
    paint: roofs({ roof: 9 }, { perSecond: 110, height: 1.2, radius: 5 }),
  },
  gutter: {
    seconds: 14,
    rate: 16000,
    layer: 'gutter',
    players: [{}],
    *paint([x], rate, r) {
      yield* stream(x, rate, r, { sizes: [0.9, 6], perSecond: 150 });
      yield* seamless(
        x,
        hollow(rate, 0.5, [
          [230, 0.02, 3],
          [410, 0.014, 2.2],
          [690, 0.01, 1.6],
          [1180, 0.006, 1],
        ]),
      ); // the pipe around it
    },
  },
};

/** Impacts on the roofs around: `mix` says how many different ones of each kind there are. */
function roofs(mix, options) {
  return function* paint(ears, rate, r) {
    const sounds = [];
    for (const [kind, share] of Object.entries(mix)) {
      for (let i = 0; i < share * 6; i++) {
        const size = 0.55 - 0.45 * Math.log(1 - r() * 0.97); // as in real rain: many small drops, few fat ones
        sounds.push(
          threeDistances(
            kernel(rate, 0.25, (x) => DROPS[kind](x, rate, r, size), 0.02),
            rate,
          ),
        );
        yield;
      }
    }
    yield* shower(ears, rate, r, { ...options, sounds });
  };
}

/**
 * The character of each intensity: the level of every bed, and single drops and knocks on the roof per second.
 * Drizzle is single drops and air, steady rain is a blanket with detail in it, a downpour is a deep roar that hides its drops.
 */
const CHARACTER = [
  { at: 0, low: 0, high: 0, dense: 0, sparse: 0, drops: 0, gutter: 0, roof: 0, knocks: 0 },
  { at: 0.12, low: 0.08, high: 0.05, dense: 0, sparse: 0.08, drops: 3, gutter: 0.1, roof: 0.1, knocks: 1.5 },
  { at: 0.25, low: 0.17, high: 0.1, dense: 0.02, sparse: 0.3, drops: 9, gutter: 0.35, roof: 0.35, knocks: 5 },
  { at: 0.6, low: 0.5, high: 0.27, dense: 0.32, sparse: 0.48, drops: 21, gutter: 0.8, roof: 0.85, knocks: 11 },
  { at: 1, low: 1.1, high: 0.41, dense: 0.58, sparse: 0.44, drops: 27, gutter: 1.2, roof: 1.1, knocks: 14 },
  { at: 1.25, low: 1, high: 0.36, dense: 0.54, sparse: 0.4, drops: 30, gutter: 1.4, roof: 1.2, knocks: 15 },
];

function character(rain) {
  const last = CHARACTER.length - 1,
    i = Math.max(
      1,
      CHARACTER.findIndex((c, k) => k === last || rain < c.at),
    ),
    a = CHARACTER[i - 1],
    b = CHARACTER[i];
  const k = clamp((rain - a.at) / (b.at - a.at)),
    out = {};
  for (const key of Object.keys(a)) out[key] = lerp(a[key], b[key], k);
  return out;
}

const MIX_EVERY = 0.2; // seconds between two looks at the balance of the beds

export class Rain {
  early = true; // it may rain before every drop is ready

  constructor(engine) {
    this.engine = engine;
    this.rand = rng('drops');
    this.time = 0;
    this.nextMix = 0;
    this.gutterFill = 0;
    this.surge = 0;
    this.beds = {};
    this.one = {};
    this.clock = { drops: new Poisson(this.rand), knocks: new Poisson(this.rand), curtain: new Poisson(this.rand) };
    this.ledges = Array.from({ length: 5 }, () => this._ledge(0));
    // rain comes down harder for a moment after a close strike
    engine.events.on('lightning', ({ dist, power, delay }) => {
      if (dist < 900) this.surgeAt = [this.time + delay + 0.6, clamp(power * (1 - dist / 900))];
    });
    this._connect();
  }

  _connect() {
    const { engine } = this,
      { ctx } = engine,
      gain = (value, dest) => node(ctx, 'Gain', { gain: value }, dest);
    const sky = engine.bus.weather;
    const outside = node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: 18000, Q: 0 }, sky); // what a roof keeps out
    this.layers = { far: gain(1, outside), mid: gain(1, outside), gutter: node(ctx, 'StereoPanner', {}, sky), roof: gain(1, sky), near: engine.near };
    // The echo off the facades. A convolution is the most expensive thing here, and once it pours nobody hears a single drop echo.
    this.space = engine.fader(engine.weatherAir);
    for (const layer of ['near', 'mid', 'gutter']) this.layers[layer].connect(this.space.gain);
    const echo = gain(0, engine.weatherVerb);
    engine.near.connect(echo);
    this.outside = new Glide(outside.frequency, 0.45, 0.01);
    this.echo = new Glide(echo.gain, 0.6);
    this.side = new Glide(this.layers.gutter.pan, 0.45);
  }

  async prepare() {
    const r = rng('rain'),
      kinds = Object.keys(DROPS);
    for (const name of ['low', 'high']) await this._bakeBed(name, r);
    for (let i = 0; i < 12; i++) for (const kind of kinds) await this._bakeDrop(kind, r);
    for (const name of ['sparse', 'dense', 'roof', 'gutter']) await this._bakeBed(name, r);
  }

  async _bakeBed(name, r) {
    const { engine } = this,
      { seconds, rate, ears = 1, layer, players, paint } = BEDS[name];
    const buffer = await engine.bakeSlowly(seconds, ears, (data) => paint(data, rate, r), { rate });
    this.beds[name] = players.map(({ pan, speed = 1, offset = 0 }, i) => {
      const out = this.layers[layer],
        dest = pan === undefined ? out : node(engine.ctx, 'StereoPanner', { pan }, out);
      return { loop: engine.loop(buffer, dest, { gain: 0, rate: speed, offset }), speed, seed: 20 + 2 * Object.keys(BEDS).indexOf(name) + i };
    });
  }

  async _bakeDrop(kind, r) {
    const { engine } = this,
      { rate } = engine;
    (this.one[kind] ??= []).push(engine.wrap(kernel(rate, 0.3, (x) => DROPS[kind](x, rate, r, r.range(0.75, 1.5)))));
    await engine.breathe();
  }

  update(dt, s) {
    this.time += dt;
    const thin = 1 - s.above,
      now = this.engine.ctx.currentTime,
      mix = character(s.weather.rain * thin);
    this.gutterFill = damp(this.gutterFill, mix.gutter, 0.12, dt);
    if (this.surgeAt && this.time > this.surgeAt[0]) {
      this.surge = this.surgeAt[1];
      this.surgeAt = null;
    }
    this.surge = damp(this.surge, 0, 0.35, dt);
    if (this.time >= this.nextMix) {
      this.nextMix = this.time + MIX_EVERY;
      this._mix(s, mix, now);
    }

    const until = now + this.engine.ahead,
      open = 1 - s.cover,
      hood = 0.35 + 0.05 * s.player.speed; // running into the rain drums on the hood
    this.clock.drops.run(now, until, mix.drops * open * thin * (0.65 + hood), (at) => this._drop(at, s, hood));
    this.clock.knocks.run(now, until, mix.knocks * s.cover, (at) => this._play(this._pick(OVERHEAD[s.roof] ?? SOLID), at, 2));
    this.clock.curtain.run(now, until, 6 * mix.gutter * s.cover, (at) => this._play('puddle', at, 1.1)); // the edge of the roof drips
    this._drip(now, until, s, mix);
  }

  /** The slow part: the balance of the beds, the breathing of the far rain, gusts, and what a roof or the height keeps out. */
  _mix(s, mix, now) {
    const t = this.time,
      { cover, above, weather: w } = s;
    const gust = 1 + 1.1 * (w.gustNow - 0.5 * w.gust) + 0.35 * this.surge,
      outside = 1 - 0.45 * cover;
    const breath = (seed, depth, pace) => 1 + depth * noise1(t * pace, seed);
    this._level('low', ({ seed }) => (mix.low * gust * outside + 0.07 * above) * breath(seed, 0.3, 0.11)); // above the clouds it is a murmur from far below
    this._level('high', ({ seed }) => mix.high * gust * outside * breath(seed, 0.3, 0.13));
    this._level('dense', ({ seed }) => mix.dense * gust * outside * breath(seed, 0.2, 0.17));
    this._level('sparse', () => mix.sparse * outside * (1 - 0.7 * cover));
    this._level('roof', (_, i) => mix.roof * cover * gust * (i ? 0.8 * smoothstep(0.5, 1, w.rain) : 1)); // heavy rain gets a second, lower sheet
    this._level('gutter', () => 0.17 * this.gutterFill * (1 - above));

    // The speed of every loop wanders by a percent. Nobody hears that, but no two rounds are alike and no two loops ever line up again.
    for (const players of Object.values(this.beds))
      for (const { loop, speed, seed } of players) loop.rate(speed * (1 + 0.01 * noise1(t * 0.04, seed + 40)), 1);

    this.outside.to(18000 * (1100 / 18000) ** Math.max(cover, 0.8 * above), now); // from inside, or from above, the rain is a murmur
    this.space.level(0.35 * (1 - smoothstep(0.35, 0.55, w.rain * (1 - above))), 1.5);
    this.echo.to(0.7 * smoothstep(0.3, 0.9, above), now); // the last drops fall into a very large space
    this.side.to(0.65 * Math.sin(2.1 + s.player.yaw), now);
  }

  _level(name, level) {
    this.beds[name]?.forEach((player, i) => player.loop.level(level(player, i), 0.6));
  }

  _drop(at, s, hood) {
    const onHood = this.rand() < hood / (0.65 + hood);
    this._play(onHood ? 'hood' : this._pick(AROUND[s.player.surf] ?? AROUND.membrane), at, 2.2);
  }

  /** One drop somewhere around the head. Most are faint, a few are close. */
  _play(kind, at, gain) {
    const r = this.rand,
      bank = this.one[kind];
    if (bank)
      this.engine.around.play(r.pick(bank), r() * TAU, { at, gain: gain * PRESENCE[kind] * r.range(0.2, 1) ** 1.6, rate: r.range(0.9, 1.12) });
  }

  _pick(weights) {
    let left = this.rand() * Object.values(weights).reduce((a, b) => a + b, 0);
    for (const [kind, w] of Object.entries(weights)) if ((left -= w) <= 0) return kind;
    return 'puddle';
  }

  /** One place where water gathers and lets go: it keeps its pitch, its direction and more or less its rhythm for a while. */
  _ledge(from) {
    const r = this.rand;
    return {
      next: from + r.range(0.2, 3),
      every: r.range(0.9, 3.6),
      az: r() * TAU,
      pitch: r.range(0.75, 1.35),
      gain: r.range(0.35, 1),
      variant: r.int(0, 11),
    };
  }

  _drip(now, until, s, mix) {
    const r = this.rand,
      wet = clamp(mix.gutter + 0.25 * s.weather.wet) * (1 - s.above),
      bank = this.one.drip;
    if (!bank) return;
    this.ledges.forEach((ledge, i) => {
      if (ledge.next > until) return;
      const at = Math.max(ledge.next, now),
        sound = bank[ledge.variant % bank.length];
      if (wet > 0.02)
        this.engine.around.play(sound, ledge.az + s.player.yaw, {
          at,
          gain: 1.3 * ledge.gain * r.range(0.6, 1),
          rate: ledge.pitch * r.range(0.97, 1.03),
        });
      ledge.next = at + (ledge.every * r.range(0.75, 1.3)) / (0.3 + wet);
      if (r.chance(0.08)) this.ledges[i] = this._ledge(at);
    });
  }
}
