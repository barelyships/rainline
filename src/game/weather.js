// Weather and time of night. Pure logic: the renderer, the audio engine and gameplay all read the same `Weather` object.
//
// Two things are blended:
//   night  0 = nightfall, 0.5 = deep night, 1 = the last hour before dawn. Moves on as lanterns are lit. It is always night down here.
//   preset one of WEATHER below. Transitions are slow on purpose; the shifts should be felt, not noticed.

import { clamp, lerp, damp, smoothstep, vlerp } from '../core/m.js';
import { rng, noise1 } from '../core/rng.js';

/**
 * Sky colours over the night, linear light. The city never gets fully dark: its own lamps light the clouds from below.
 * zen: overhead, hor: horizon, core: the dome of light over the city centre, gnd: bounce from below.
 */
const NIGHT = [
  { t: 0.0, zen: [0.0125, 0.0225, 0.044], hor: [0.031, 0.043, 0.062], core: [0.084, 0.07, 0.056], gnd: [0.02, 0.019, 0.0175], glow: 0.9 },
  { t: 0.5, zen: [0.008, 0.013, 0.025], hor: [0.02, 0.0275, 0.04], core: [0.078, 0.062, 0.047], gnd: [0.0185, 0.0165, 0.0145], glow: 1.0 },
  { t: 1.0, zen: [0.023, 0.0385, 0.074], hor: [0.06, 0.076, 0.106], core: [0.098, 0.085, 0.074], gnd: [0.024, 0.024, 0.025], glow: 0.85 },
];

/**
 * rain, hail 0..1.5   fog: distance haze   mist: low-lying fog between the buildings   wind: m/s   gust 0..1
 * cloud: cover 0..1   dark: how far the clouds darken the sky   lightning: strikes per minute
 * moon: strength of moonlight   moonC: its colour   moonEl: elevation in radians
 * tint, sat, con: grade   expo: exposure   puddle: standing water target
 */
const P = (o) => ({
  rain: 0.6,
  hail: 0,
  fog: 0.8,
  mist: 0.6,
  wind: 3,
  gust: 0.35,
  cloud: 0.86,
  dark: 0.1,
  lightning: 0,
  moon: 0.05,
  moonC: [0.62, 0.78, 1.0],
  moonEl: 0.85,
  tint: [1, 1, 1],
  sat: 1,
  con: 1,
  expo: 1,
  puddle: 0.75,
  ...o,
});
export const WEATHER = {
  steady: P({}),
  drizzle: P({ rain: 0.25, fog: 0.75, mist: 0.45, wind: 1.6, gust: 0.2, cloud: 0.7, dark: 0, puddle: 0.6, moon: 0.1 }),
  downpour: P({ rain: 1.0, fog: 1.6, mist: 1.0, wind: 5, gust: 0.5, cloud: 1, dark: 0.25, moon: 0.02, tint: [0.97, 1.0, 1.03], puddle: 1 }),
  storm: P({
    rain: 1.25,
    fog: 1.5,
    mist: 0.9,
    wind: 9,
    gust: 0.9,
    cloud: 1,
    dark: 0.45,
    lightning: 6,
    moon: 0.01,
    tint: [0.97, 0.99, 1.05],
    con: 1.05,
    puddle: 1,
  }),
  hail: P({
    rain: 0.22,
    hail: 1,
    fog: 1.0,
    mist: 0.5,
    wind: 6,
    gust: 0.6,
    cloud: 1,
    dark: 0.15,
    moon: 0.05,
    tint: [0.98, 1.0, 1.03],
    sat: 0.92,
    puddle: 0.55,
  }),
  mist: P({ rain: 0.12, fog: 2.6, mist: 2.2, wind: 0.9, gust: 0.1, cloud: 0.9, dark: 0, moon: 0.06, sat: 0.95, puddle: 0.7 }),
  break: P({
    rain: 0.34,
    fog: 0.6,
    mist: 0.6,
    wind: 2.2,
    gust: 0.25,
    cloud: 0.42,
    dark: 0,
    moon: 0.95,
    moonEl: 0.62,
    tint: [0.98, 1.0, 1.03],
    puddle: 0.8,
  }),
  clear: P({ rain: 0, fog: 0.45, mist: 0.3, wind: 2, gust: 0.15, cloud: 0.2, dark: 0, moon: 0.6, puddle: 0.5 }),
};
export const WEATHER_NAMES = ['drizzle', 'steady', 'downpour', 'hail', 'storm', 'mist', 'break'];
/** What the interface calls them. `break` is the clouds opening and the moon coming out while it still rains. */
export const WEATHER_LABEL = {
  drizzle: 'Drizzle',
  steady: 'Steady rain',
  downpour: 'Downpour',
  hail: 'Hail',
  storm: 'Thunderstorm',
  mist: 'Mist',
  break: 'Moonlight',
  clear: 'Clear',
};

const NUM = ['rain', 'hail', 'fog', 'mist', 'wind', 'gust', 'cloud', 'dark', 'lightning', 'moon', 'moonEl', 'sat', 'con', 'expo', 'puddle'];
const VEC = ['moonC', 'tint'];

export class Weather {
  constructor(bus, seed = 7) {
    this.bus = bus;
    this.rand = rng(seed);
    this.name = 'steady';
    this.time = 0;
    this.night = 0; // current time of night, eased towards nightTarget
    this.nightTarget = 0;
    this.from = { ...WEATHER.steady };
    this.to = WEATHER.steady;
    this.k = 1;
    this.dur = 1;
    // live values (same keys as a preset) plus the slow integrators below
    Object.assign(this, structuredClone(WEATHER.steady));
    this.wet = 1; // 0..1 surface wetness
    this.hailCover = 0; // 0..1 how much hail lies on flat ground
    this.windDir = 0.6; // radians
    this.wx = 0;
    this.wz = 0; // wind vector right now, gusts included
    this.gustNow = 0;
    this.flash = 0; // lightning brightness right now 0..1+
    this.flashDir = [0, 0.4, -1];
    this.moonAz = 2.35; // compass angle of the moon
    this.auto = null; // {min, max} seconds between automatic shifts, or null
    this.nextShift = 60;
    this.nextBolt = 5;
    this._flashT = 9;
    this._flashP = 0;
    this.skyNow();
  }

  /** Blend to a preset over `dur` seconds. */
  set(name, dur = 14) {
    if (!WEATHER[name]) return;
    const cur = {};
    for (const n of NUM) cur[n] = this[n];
    for (const n of VEC) cur[n] = [...this[n]];
    this.from = cur;
    this.to = WEATHER[name];
    this.k = 0;
    this.dur = Math.max(0.001, dur);
    if (name !== this.name) {
      this.name = name;
      this.bus?.emit('weather', { name, dur });
    }
    if (dur <= 0) this.settle();
  }

  /** Jump every slow value to where it would end up (used by screenshots and the title). */
  settle() {
    this.k = 1;
    this._blend();
    this.night = this.nightTarget;
    this.wet = this.rain + this.hail > 0.02 ? 1 : 0.4;
    this.hailCover = this.hail > 0.5 ? 0.85 : 0;
    this.skyNow();
  }

  _blend() {
    const t = smoothstep(0, 1, this.k);
    for (const n of NUM) this[n] = lerp(this.from[n], this.to[n], t);
    for (const n of VEC) this[n] = vlerp(this.from[n], this.to[n], t);
  }

  /** Sky colours for the current night position, before clouds. */
  skyNow() {
    const n = clamp(this.night),
      i = Math.max(
        0,
        NIGHT.findIndex((s, j) => j < NIGHT.length - 1 && n <= NIGHT[j + 1].t),
      );
    const a = NIGHT[i],
      b = NIGHT[i + 1],
      u = clamp((n - a.t) / (b.t - a.t));
    this.zen = vlerp(a.zen, b.zen, u);
    this.hor = vlerp(a.hor, b.hor, u);
    this.core = vlerp(a.core, b.core, u);
    this.gnd = vlerp(a.gnd, b.gnd, u);
    this.glow = lerp(a.glow, b.glow, u);
  }

  update(dt) {
    this.time += dt;
    if (this.k < 1) {
      this.k = Math.min(1, this.k + dt / this.dur);
      this._blend();
    }
    this.night = damp(this.night, this.nightTarget, 0.12, dt);
    this.skyNow();

    // slow integrators
    const raining = clamp(this.rain * 1.4 + this.hail * 0.5);
    this.wet = damp(this.wet, raining > 0.03 ? 1 : 0.35, raining > 0.03 ? 0.25 * (0.3 + raining) : 0.02, dt);
    const settle = this.hail > 0.25 ? (this.hail * dt) / 26 : (-(0.35 + this.rain) * dt) / 38;
    this.hailCover = clamp(this.hailCover + settle);

    // wind: a direction that wanders and gusts that swell and fade
    this.windDir += noise1(this.time * 0.05, 3) * 0.05 * dt;
    this.gustNow = clamp(0.5 + 0.5 * noise1(this.time * 0.23, 11) + 0.35 * noise1(this.time * 0.9, 12)) * this.gust;
    const w = this.wind * (0.65 + 0.9 * this.gustNow);
    this.wx = Math.cos(this.windDir) * w;
    this.wz = Math.sin(this.windDir) * w;

    // lightning: a double flicker, then thunder arrives when the distance says so
    this._flashT += dt;
    if (this.lightning > 0.2) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.strike();
        this.nextBolt = (60 / this.lightning) * (0.45 + 1.1 * this.rand());
      }
    }
    const f = this._flashT;
    this.flash =
      f < 1.2
        ? this._flashP *
          (Math.exp(-f * 16) + 0.75 * Math.exp(-Math.abs(f - 0.13) * 26) + 0.35 * Math.exp(-Math.max(0, f - 0.2) * 5) * (f > 0.2 ? 1 : 0))
        : 0;

    if (this.auto) {
      this.nextShift -= dt;
      if (this.nextShift <= 0) {
        this.shift();
        this.nextShift = this.auto.min + (this.auto.max - this.auto.min) * this.rand();
      }
    }
  }

  strike(power = 0.6 + 0.7 * this.rand(), dist = 300 + 1500 * this.rand(), az = this.rand() * Math.PI * 2) {
    this._flashT = 0;
    this._flashP = power * clamp(1.35 - dist / 2600, 0.35, 1.2);
    this.flashDir = [Math.cos(az) * 0.92, 0.38, Math.sin(az) * 0.92];
    this.bus?.emit('lightning', { az, dist, power, delay: dist / 343 });
  }

  /** Pick the next weather. Mostly rain, in all its moods; hail and storms are events. */
  shift(dur = 18) {
    const w = { drizzle: 3, steady: 4, downpour: 2.4, hail: 1.3, storm: 1, mist: 1.4, break: 1.2 };
    delete w[this.name];
    if (this.name === 'hail' || this.name === 'storm') {
      delete w.hail;
      delete w.storm;
    }
    let r = this.rand() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const [n, v] of Object.entries(w)) {
      r -= v;
      if (r <= 0) {
        this.set(n, dur);
        return n;
      }
    }
    return this.name;
  }
}
