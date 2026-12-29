// The music of RAINLINE. It lives under the rain: slow, warm, mostly silence, never in a hurry.
//
//   Key      A flat major, 66 beats a minute, four beats to a bar. E flat belongs to every chord of the journey, so the
//            drone, the choir and the hum of the tether can hold on to it through anything.
//
//   Theme    Eight bars, four phrases. Three of them fall, as rain does, but each starts one step higher than the last:
//            C, D flat, E flat. The fourth only climbs, and it is the one that gets home.
//
//              | C  -  - Bb F | Eb -  -  F  | Db -  - C Ab | Bb -  -  -   |     Dbmaj9  Ab/C  Bbm11       Ebsus
//              | Eb -  - C Bb | G  -  -  -  | Bb C  Eb F   | Ab -  -  -   |     Fm11    Cm7   Dbmaj9 Ebsus Abadd9
//
//   Secret   The climbing phrase has five notes and the city has five lanterns. Each lantern gives one of them back, so only the
//            fifth lets the phrase arrive. The theme as a whole is never heard before the ending, only fragments of it.
//
//   Journey  The same chords, two bars each, in paragraphs of four (JOURNEY). Deep night takes the darker road.
//            Lanterns add layers: 0 drone and piano, 1 pad, 2 bass and pulse, 3 kalimba, 4 choir, 5 rain drops and a cello line
//            that rises where the theme falls. In the Spire the roots walk up the scale together with the player (CLIMB).
//
// Every instrument is synthesised once into short buffers, then played by a scheduler that thinks a beat ahead.

import { TAU, clamp, damp, lerp } from '../core/m.js';
import { rng } from '../core/rng.js';
import { Glide, bubble, node } from './dsp.js';

// ---- the score ----------------------------------------------------------------------------------------------------------

const SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'Eb4' -> 63 */
const midi = (name) => SEMITONES[name[0]] - (name[1] === 'b' ? 1 : 0) + 12 * (Number(name.at(-1)) + 1);
const notes = (text) => text.split(' ').map(midi);
export const hz = (note) => 440 * 2 ** ((note - 69) / 12);

/** 'C5:2.5 Bb4:.5 -:1' -> notes with a start and a length in beats; '-' is a rest, bar lines are for the reader. */
function line(text) {
  const out = [];
  let at = 0;
  for (const word of text.split(/[\s|]+/)) {
    const [name, len] = word.split(':');
    if (name !== '-') out.push({ note: midi(name), at, len: Number(len) });
    at += Number(len);
  }
  return out;
}

const THEME = line('C5:2.5 Bb4:.5 F4:1 | Eb4:3 F4:1 | Db5:2.5 C5:.5 Ab4:1 | Bb4:4 | ' + 'Eb5:2.5 C5:.5 Bb4:1 | G4:4 | Bb4:1 C5:1 Eb5:1 F5:1 | Ab5:4');
const LEFT_HAND = line(
  'Db2:1 Ab2:1 F3:2 | C2:1 Ab2:1 Eb3:2 | Bb1:1 F2:1 Db3:2 | Eb2:1 Bb2:1 F3:2 | ' +
    'F2:1 C3:1 Ab3:2 | C2:1 G2:1 Eb3:2 | Db2:1 Ab2:1 Eb2:1 Bb2:1 | Ab1:1 Eb2:1 Ab2:1 C3:1',
);
/** The cello line: it moves while the theme holds still, and climbs while the theme falls. */
const ANSWER = line('Ab3:3 Bb3:1 | C4:4 | Db4:4 | Eb4:2 F4:2 | Ab4:3 G4:1 | Eb4:4 | F4:2 Eb4:2 | C4:4');
/** The harmony under the theme, by half bars. */
const UNDER_THEME = ['IV', 'IV', 'I3', 'I3', 'ii', 'ii', 'V', 'V', 'vi', 'vi', 'iii', 'iii', 'IV', 'V', 'I', 'I'];
const FIVE_NOTES = notes('Bb4 C5 Eb5 F5 Ab5');

const chord = ([bass, pad, crown, choir, ...fragments]) => ({
  bass: midi(bass),
  pad: notes(pad),
  crown: midi(crown),
  choir: notes(choir),
  fragments: fragments.map(line),
});

// No pad holds two notes a semitone apart, so any two of its notes sound well together. The kalimba and everything the
// player does (tether, droplets, menus) pick from these.
const CHORDS = Object.fromEntries(
  Object.entries({
    //    bass   pad              crown  choir      fragments of the theme for the piano
    IV: ['Db2', 'F3 Ab3 C4 Eb4', 'Ab4', 'Ab4 Eb5', 'C5:2.5 Bb4:.5 F4:4', 'Eb5:3 C5:4', 'F4:1 Ab4:1 C5:4', 'C5:5'],
    I3: ['C2', 'Eb3 Ab3 Bb3 Eb4', 'Ab4', 'Bb4 Eb5', 'Eb4:3 F4:1 Eb4:3', 'Eb5:2.5 Bb4:.5 C5:4', 'Bb4:5'],
    ii: ['Bb1', 'F3 Ab3 Db4 Eb4', 'Ab4', 'Ab4 Eb5', 'Db5:2.5 C5:.5 Ab4:4', 'F5:3 Db5:4', 'Ab4:5'],
    V: ['Eb2', 'F3 Ab3 Bb3 Eb4', 'Bb4', 'Bb4 F5', 'F5:2.5 Eb5:.5 Bb4:4', 'Ab4:2 Bb4:4', 'Eb5:5'],
    vi: ['F2', 'Eb3 Ab3 Bb3 C4', 'G4', 'C5 Eb5', 'Eb5:2.5 C5:.5 Bb4:4', 'Ab4:1 Bb4:1 C5:4', 'Eb5:5'],
    iii: ['C2', 'Eb3 G3 Bb3 Eb4', 'F4', 'Bb4 Eb5', 'Eb5:2.5 Bb4:.5 G4:4', 'Bb4:2 G4:4', 'G4:5'],
    I: ['Ab1', 'Eb3 Ab3 Bb3 C4', 'Eb4', 'C5 Eb5', 'C5:2.5 Bb4:.5 Eb4:4', 'Bb4:1 C5:1 Eb5:4', 'C5:5'],
  }).map(([name, row]) => [name, chord(row)]),
);

/** Paragraphs of eight bars. The numbers say how much a layer takes part once its lantern is lit; `verse` is the half of the cello line. */
const JOURNEY = [
  { chords: ['IV', 'I3', 'ii', 'V'], dark: ['vi', 'iii', 'ii', 'V'], piano: 1, pulse: 1, arp: 1, drops: 1 },
  { chords: ['vi', 'iii', 'IV', 'I'], dark: ['vi', 'IV', 'ii', 'iii'], piano: 0.6, pulse: 1, arp: 1, choir: 1, drops: 1 },
  { chords: ['ii', 'IV', 'vi', 'V'], dark: ['ii', 'vi', 'IV', 'iii'], piano: 1, choir: 1 },
  { chords: ['IV', 'I3', 'ii', 'V'], pulse: 1, arp: 0.7, answer: 1, verse: 0, drops: 1 },
  { chords: ['vi', 'iii', 'IV', 'I'], pulse: 1, arp: 0.7, answer: 1, verse: 1, choir: 0.7, drops: 1 },
  { chords: ['IV', 'I', 'IV', 'I3'], dark: ['vi', 'ii', 'vi', 'I3'], piano: 0.8, hush: true },
];
/** Which paragraph shows the newest layer best, by number of lanterns. */
const FIRST_PARAGRAPH = [0, 0, 0, 0, 1, 3];
const HUSH = JOURNEY.findIndex((part) => part.hush);

// The Spire: every rung is one step of the scale higher, in the bass and in the top voice. G flat is the only chord from
// outside the key, kept for the moment the clouds are close. The last rung leans on E flat and waits for the theme.
const CLIMB = [
  ['Ab1', 'Eb3 Ab3 C4 Eb4', 'Eb4', 'C5 Eb5'],
  ['Bb1', 'F3 Ab3 Db4 F4', 'F4', 'Db5 F5'],
  ['C2', 'G3 Bb3 Eb4 G4', 'G4', 'Eb5 G5'],
  ['Db2', 'Ab3 C4 F4 Ab4', 'Ab4', 'F5 Ab5'],
  ['Eb2', 'Bb3 Eb4 F4 Bb4', 'Bb4', 'F5 Bb5'],
  ['F2', 'C4 Eb4 Ab4 C5', 'C5', 'Ab5 C6'],
  ['Gb2', 'Db4 F4 Bb4 Db5', 'Db5', 'Bb5 Db6'],
  ['Eb2', 'Eb4 Ab4 Bb4 Eb5', 'Eb5', 'Bb5 Eb6'],
].map(chord);
const CLIMB_FROM = 60,
  CLOUDS = 235,
  CLIMB_TO = 285; // metres

/** Four bars of kalimba in sixteenths. `tones` counts chord tones upwards; `order` says who joins first as the player gets going. */
const FIGURE = [
  { tones: [0, 3, 2, 4, 5, 3, 4, 6, 3, 5, 2, 4, 6, 5, 4, 2], order: [0, 15, 7, 8, 4, 13, 1, 10, 5, 14, 3, 9, 2, 12, 6, 11] },
  { tones: [1, 3, 2, 5, 4, 2, 6, 4, 5, 3, 7, 4, 3, 5, 2, 4], order: [3, 12, 0, 9, 6, 15, 4, 11, 1, 14, 5, 8, 7, 13, 2, 10] },
  { tones: [2, 4, 3, 1, 5, 4, 2, 6, 4, 3, 5, 2, 7, 4, 3, 5], order: [0, 13, 6, 10, 3, 15, 1, 8, 5, 12, 7, 11, 2, 14, 4, 9] },
  { tones: [4, 2, 5, 3, 2, 4, 3, 1, 5, 3, 2, 4, 0, 3, 2, 1], order: [1, 14, 5, 9, 2, 12, 7, 11, 0, 15, 4, 8, 3, 13, 6, 10] },
];

/** Percussion by sixteenths: how likely each sound is on each of them. */
const RHYTHM = {
  deep: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0],
  hush: [0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0],
  tick: [0, 0, 0.3, 0, 0, 0, 0.7, 0.25, 0, 0, 0, 0.4, 0, 0, 0.6, 0],
};

// ---- what everybody else may know about the music -------------------------------------------------------------------------

/** The chord that is sounding, for anything that wants to be in tune with it. */
class Harmony {
  constructor() {
    this.chord = CHORDS.I;
    this.coming = [];
  }
  /** The music writes ahead of time: the change counts from context time `at`. */
  plan(next, at) {
    this.coming = this.coming.filter((c) => c.at < at);
    this.coming.push({ next, at });
  }
  follow(now) {
    while (this.coming.length && this.coming[0].at <= now) this.chord = this.coming.shift().next;
  }
  /** The chord of the beat being written, which is not the one you hear yet. */
  get ahead() {
    return this.coming.at(-1)?.next ?? this.chord;
  }
  /** The nth chord tone at or above the MIDI note `low`. */
  tone(n, low, { pad } = this.chord) {
    const steps = [...new Set(pad.map((note) => (((note - low) % 12) + 12) % 12))].sort((a, b) => a - b);
    return low + steps[n % steps.length] + 12 * Math.floor(n / steps.length);
  }
}
const harmonies = new WeakMap();
/** Music and foley are built separately; whoever asks first creates the harmony they share. */
export function harmonyOf(engine) {
  if (!harmonies.has(engine)) harmonies.set(engine, new Harmony());
  return harmonies.get(engine);
}

// ---- synthesis ------------------------------------------------------------------------------------------------------------

/**
 * A short stereo sound under construction. Every method adds one physical event and returns the clip, so a recipe reads like
 * a sentence. Nothing is computed before `paint()` or `done()`, which work through the list in slices that hide between frames.
 * Times are seconds, frequencies Hz, and `decay` is the time it takes to fall by 60 dB.
 */
export class Clip {
  /** `canvas` is a length in seconds, or a finished buffer to add to. */
  constructor(engine, canvas, rate = engine.rate) {
    this.engine = engine;
    this.jobs = [];
    this.buffer = typeof canvas === 'number' ? engine.ctx.createBuffer(2, Math.ceil(canvas * rate), rate) : canvas;
    this.rate = this.buffer.sampleRate;
    this.ears = earsOf(this.buffer);
  }

  /** Something stiff was struck or plucked: decaying partials [{ f, a, decay, phase }], heard by each ear from its own angle. */
  ring(partials, { at = 0, width = 1 } = {}) {
    const audible = partials.filter(({ f }) => f < this.rate * 0.45);
    for (const partial of audible) this.jobs.push(() => this._partial(partial, Math.round(at * this.rate), width));
    return this;
  }
  /** A tone gliding from f to `to`. mod: { ratio, index, decay } adds frequency modulation, for anything with an electric edge. */
  tone(o) {
    this.jobs.push(() => this._tone(o));
    return this;
  }
  /**
   * Air and friction: noise between `low` and `high`, on its way to `toLow` and `toHigh`, and `a` loud (RMS) throughout.
   * `rough` is the length of the crumbs it breaks into: 2 ms is gravel, 15 ms is cloth.
   */
  burst({ at = 0, attack = 0.002, hold = 0, decay = 0.05, rough = 0, ...air }) {
    const {
        rate,
        engine: { rand },
      } = this,
      from = Math.round(at * rate);
    const n = Math.max(0, Math.min(this.buffer.length - from, Math.ceil((attack + hold + decay * 1.2) * rate)));
    const crumb = rough ? Math.ceil(rough * rate) : Infinity; // samples from one random loudness to the next
    const crumbs = Float32Array.from({ length: Math.ceil(n / crumb) + 2 }, () => (rough ? 1.9 * rand() ** 2.2 : 1));
    // both ears replay the same random numbers: the first of each pair is what they share, the second what sets them apart
    const shape = { from, n, attack, hold, decay, crumb, crumbs, seed: (rand() * 4294967296) | 0 };
    this.ears.forEach((ear, i) => this.jobs.push(() => this._breath(ear, i ? 1 : -1, { ...air, ...shape })));
    return this;
  }
  /** Drops falling into water: n bubbles between `small` and `large` millimetres, most of them small and early. */
  drops(o) {
    this.jobs.push(() => this._drops(o));
    return this;
  }

  async paint() {
    for (const job of this.jobs) {
      job();
      await this.engine.breathe();
    }
    this.jobs = [];
    return this.buffer;
  }

  /** Paints, trims both ends, and sets the level: the loudest 50 ms in dBFS (RMS), so that sounds can be balanced on paper. */
  async done({ level = -14, attack = 0.001, fade = 0.02 } = {}) {
    await this.paint();
    const n = this.buffer.length,
      rise = attack * this.rate,
      fall = fade * this.rate;
    for (const x of this.ears) {
      for (let i = 0; i < rise; i++) x[i] *= Math.sin(((Math.PI / 2) * i) / rise) ** 2;
      for (let i = 1; i <= fall; i++) x[n - i] *= (i - 1) / fall;
    }
    scale(this.ears, fromDb(level) / loudest(this.ears, Math.round(this.rate * 0.05)));
    await this.engine.breathe();
    return this.buffer;
  }

  _partial({ f, a, decay, phase = 0 }, from, width) {
    // a damped vector turning at its own speed: four multiplications a sample instead of a sine
    const {
      rate,
      ears: [left, right],
      engine: { rand },
    } = this;
    const r = 10 ** (-3 / (decay * rate)),
      w = (TAU * f) / rate,
      cr = r * Math.cos(w),
      ci = r * Math.sin(w);
    const lean = width * Math.min(1, f / 500) * (rand() - 0.5) * 1.2,
      tilt = 1 + width * 0.35 * (rand() - 0.5);
    const lx = a * tilt * Math.sin(phase - lean),
      ly = a * tilt * Math.cos(phase - lean);
    const rx = (a / tilt) * Math.sin(phase + lean),
      ry = (a / tilt) * Math.cos(phase + lean);
    const silent = (decay / 3) * Math.log10(Math.max(2, a * 3e5)); // seconds until it is 110 dB down
    const end = Math.min(left.length, from + Math.ceil(silent * rate));
    let x = 1,
      y = 0;
    for (let i = from; i < end; i++) {
      left[i] += x * lx + y * ly;
      right[i] += x * rx + y * ry;
      const turned = x * cr - y * ci;
      y = x * ci + y * cr;
      x = turned;
    }
  }

  _tone({ at = 0, f, to = f, glide = 0.05, a = 1, attack = 0.002, decay = 0.2, mod = { ratio: 0, index: 0, decay: 1 }, pan = 0 }) {
    const {
        rate,
        ears: [left, right],
      } = this,
      from = Math.round(at * rate),
      rise = attack * rate;
    const n = Math.min(left.length - from, Math.ceil((attack + decay * 1.3) * rate)),
      l = a * Math.min(1, 1 - pan),
      r = a * Math.min(1, 1 + pan);
    const settle = Math.exp(-4 / (glide * rate)),
      fade = Math.exp(-6.9 / (decay * rate)),
      calm = Math.exp(-6.9 / (mod.decay * rate)),
      { ratio } = mod;
    let phase = 0,
      wobble = 0,
      away = f - to,
      loud = 1,
      depth = mod.index;
    for (let k = 0; k < n; k++) {
      const step = (TAU * (to + away)) / rate;
      phase += step;
      wobble += step * ratio;
      const y = Math.min(1, k / rise) * loud * Math.sin(depth ? phase + depth * Math.sin(wobble) : phase);
      left[from + k] += y * l;
      right[from + k] += y * r;
      away *= settle;
      loud *= fade;
      depth *= calm;
    }
  }

  _breath(out, side, { low, high, toLow = low, toHigh = high, slide = 0.1, a = 1, width = 0.6, pan = 0, ...shape }) {
    const { rate } = this,
      { from, n, attack, hold, decay, crumb, crumbs, seed } = shape;
    const loud = (a * Math.min(1, 1 + side * pan)) / Math.sqrt(1 + width * width);
    const rise = attack * rate,
      lasts = (attack + hold) * rate,
      fade = Math.exp(-6.9 / (decay * rate));
    let s = seed,
      swell = 1,
      up = 0,
      down = 0,
      level = 0,
      p = 0,
      q = 0,
      u = 0,
      v = 0;
    for (let k = 0; k < n; k++) {
      if (k % 32 === 0) {
        const far = Math.min(1, k / (slide * rate));
        up = 1 - Math.exp((-TAU * high * (toHigh / high) ** far) / rate);
        down = 1 - Math.exp((-TAU * low * (toLow / low) ** far) / rate);
        level = loud * Math.sqrt((3 * (2 - up) ** 3) / (up * (2 - 2 * up + up * up))); // gives back what the two low-pass poles take
      }
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      const shared = s;
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      p += ((shared + side * width * s) / 2147483648 - p) * up;
      q += (p - q) * up; // two poles off the top
      u += (q - u) * down;
      v += (q - u - v) * down; // two poles off the bottom
      if (k > lasts) swell *= fade;
      const c = k / crumb,
        j = c | 0,
        grain = crumbs[j] + (crumbs[j + 1] - crumbs[j]) * (c - j);
      out[from + k] += level * (k < rise ? Math.sin(((Math.PI / 2) * k) / rise) ** 2 : swell) * grain * (q - u - v);
    }
  }

  _drops({ n = 1, at = 0, over = 0.05, small = 0.8, large = 2.5, a = 0.3, rise = 0.1, width = 0.8 }) {
    const {
      rate,
      ears,
      engine: { rand },
    } = this;
    for (let i = 0; i < n; i++) {
      const r = small * (large / small) ** (rand() ** 1.7),
        when = at + over * rand() ** 1.6,
        pan = width * (rand() * 2 - 1);
      const gain = a * (0.35 + 0.65 * rand()) * Math.sqrt(r / large);
      bubble(ears[0], rate, { at: when, r, gain: gain * Math.min(1, 1 - pan), rise });
      bubble(ears[1], rate, { at: when, r, gain: gain * Math.min(1, 1 + pan), rise });
    }
  }
}

const earsOf = (buffer) => [buffer.getChannelData(0), buffer.getChannelData(1)];
const fromDb = (level) => 10 ** (level / 20);
const scale = (ears, k) => {
  for (const x of ears) for (let i = 0; i < x.length; i++) x[i] *= k;
};

/** RMS of the loudest stretch of `window` samples. */
function loudest(ears, window) {
  let most = 0;
  for (let from = 0; from < ears[0].length; from += window >> 1) {
    const end = Math.min(ears[0].length, from + window);
    let sum = 0;
    for (const x of ears) for (let i = from; i < end; i++) sum += x[i] * x[i];
    most = Math.max(most, sum);
  }
  return Math.sqrt(most / (2 * window)) || 1;
}

const DARK = 24000; // samples a second for everything that has no business above 10 kHz
const cents = (c) => 2 ** (c / 1200);

/**
 * A sound that can be held for ever. Every partial { f, a, cents, core } becomes one steady line (`core` of its power) inside a
 * narrow band of random phases, and one big inverse Fourier transform turns them all into a stereo loop without a seam (the idea
 * behind Paul Nasca's PADsynth). A few cents wide it is players who never quite agree; an octave wide it is breath, or running water.
 */
export async function smear(engine, partials, { size = 17, rate = DARK, width = 1, level = -14 } = {}) {
  const n = 1 << size,
    re = new Float64Array(n),
    im = new Float64Array(n),
    { rand } = engine;
  for (const { f, a, cents: wide, core = 0 } of partials) {
    const bin = (f / rate) * n,
      spread = Math.max(1.2, bin * (cents(wide) - 1));
    if (core) paintBand(re, im, rand, { bin: Math.round(bin), spread: 0.1, a: a * Math.sqrt(core), width: width * 0.3 });
    const last = Math.min(n / 2 - 1, Math.ceil(bin + spread * 3));
    for (let first = Math.max(1, Math.floor(bin - spread * 3)); first <= last; first += 4096) {
      paintBand(re, im, rand, { bin, spread, a: a * Math.sqrt(1 - core), width, first, last: Math.min(last, first + 4095) });
      await engine.breathe();
    }
  }
  await inverseFourier(re, im, engine);
  const buffer = engine.ctx.createBuffer(2, n, rate),
    ears = earsOf(buffer);
  ears[0].set(re);
  ears[1].set(im);
  await engine.breathe();
  scale(ears, fromDb(level) / loudest(ears, n));
  await engine.breathe();
  return buffer;
}

/** Adds a bell-shaped band to a spectrum that carries the left ear as its real and the right ear as its imaginary part. */
function paintBand(re, im, rand, { bin, spread, a, width, first = bin, last = bin }) {
  const n = re.length,
    height = a / Math.sqrt(Math.max(1, spread * 1.2533)); // equal power however wide it is
  for (let k = first; k <= last; k++) {
    const x = (k - bin) / spread,
      g = height * Math.exp(-x * x),
      l = rand() * TAU,
      r = l + width * (rand() - 0.5) * TAU;
    const lx = g * Math.cos(l),
      ly = g * Math.sin(l),
      rx = g * Math.cos(r),
      ry = g * Math.sin(r);
    re[k] += lx - ry;
    im[k] += ly + rx;
    re[n - k] += lx + ry;
    im[n - k] += rx - ly;
  }
}

/** Radix 2, in place, unscaled, with a pause after every pass. */
async function inverseFourier(re, im, engine) {
  const n = re.length,
    [cos, sin] = circle(n);
  await engine.breathe();
  reverseBits(re, im);
  await engine.breathe();
  for (let half = 1; half < n; half <<= 1) {
    butterflies(re, im, cos, sin, half);
    await engine.breathe();
  }
}
/** Cosines and sines of the first half turn in steps of 1/n, by turning a vector: a quarter of a million calls to Math.sin would take too long. */
function circle(n) {
  const cos = new Float64Array(n / 2),
    sin = new Float64Array(n / 2),
    c = Math.cos(TAU / n),
    s = Math.sin(TAU / n);
  cos[0] = 1;
  for (let i = 1; i < n / 2; i++) {
    cos[i] = cos[i - 1] * c - sin[i - 1] * s;
    sin[i] = cos[i - 1] * s + sin[i - 1] * c;
  }
  return [cos, sin];
}
function reverseBits(re, im) {
  for (let i = 1, j = 0, n = re.length; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const x = re[i],
        y = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = x;
      im[j] = y;
    }
  }
}
function butterflies(re, im, cos, sin, half) {
  const n = re.length,
    stride = n / (2 * half);
  for (let block = 0; block < n; block += 2 * half) {
    for (let k = 0; k < half; k++) {
      const i = block + k,
        j = i + half,
        wr = cos[k * stride],
        wi = sin[k * stride];
      const x = re[j] * wr - im[j] * wi,
        y = re[j] * wi + im[j] * wr;
      re[j] = re[i] - x;
      im[j] = im[i] - y;
      re[i] += x;
      im[i] += y;
    }
  }
}

// ---- instruments ----------------------------------------------------------------------------------------------------------
// Each is a function (engine, note) that resolves to an AudioBuffer.

/** Partials of something struck, from rows of [ratio to the note, loudness, decay]. */
const struck = (note, rows) => rows.map(([ratio, a, decay]) => ({ f: hz(note) * ratio, a, decay }));
/** Harmonics for smear(): shape(n, frequency) is their loudness, `wide` how far the players stray in cents, `core` how many do not. */
const harmonics = (note, count, wide, core, shape) =>
  Array.from({ length: count }, (_, i) => {
    const f = hz(note) * (i + 1);
    return { f, a: shape(i + 1, f), cents: wide, core };
  });
const bump = (f, centre, width) => Math.exp(-(((f - centre) / width) ** 2));

/**
 * Two strings per partial, struck together: one hands its energy to the soundboard at once, the other keeps it, a tenth of a hertz
 * out of tune. That is the bright start and the long, slowly turning tail of a real piano. Stiffness pushes the upper partials sharp.
 */
function pianoStrings(note, rand) {
  const f0 = hz(note),
    stiff = 3.2e-4 * 2 ** ((note - 60) / 8),
    out = [];
  for (let n = 1; n < 64; n++) {
    const f = n * f0 * Math.sqrt(1 + stiff * n * n);
    if (f > 7000) break;
    const hammer = (Math.abs(Math.sin(Math.PI * n * 0.118)) + 0.04) * Math.exp(-((f / (600 + f0)) ** 0.9)); // felt, an eighth along the string
    const board = (f * f) / (f * f + 90 * 90); // a small one, without much bass
    const a = ((hammer * board) / n) * 2 ** (rand() - 0.5),
      decay = 6.9 / (0.3 + 0.55 * (f0 / 262) ** 0.8 + 3.2 * (f / 2000) ** 1.25);
    if (a < 1e-5) continue;
    const beat = (0.05 + 0.09 * rand()) * (n % 2 ? 1 : -1);
    out.push({ f, a, decay }, { f: f + beat, a: a * (0.24 + 0.1 * rand()), decay: decay * 3.4, phase: rand() - 0.5 });
  }
  return out;
}
const piano = (engine, note) =>
  new Clip(engine, clamp(6.5 - (note - 36) * 0.075, 2.8, 6.2), DARK)
    .ring(pianoStrings(note, engine.rand))
    .ring([88, 131, 196, 285].map((f, i) => ({ f, a: 0.035 / (i + 1), decay: 0.18 }))) // the knock of key bed and case
    .burst({ low: 180, high: 1500, a: 0.092, attack: 0.005, decay: 0.07 }) // felt meeting string
    .burst({ low: 1800, high: 6000, a: 0.047, attack: 0.004, decay: 0.035 })
    .done({ attack: 0.003, fade: 1 });

/** Plucked a third of the way along the string, which is what makes a harp round and hollow. */
function harp(engine, note) {
  const f0 = hz(note),
    strings = Array.from({ length: 30 }, (_, i) => {
      const n = i + 1,
        f = f0 * n * Math.sqrt(1 + 6e-5 * n * n);
      return {
        f,
        a: Math.abs(Math.sin(Math.PI * n * 0.31)) / n / (1 + (f / 2300) ** 2),
        decay: 5.5 / (0.8 + (0.5 * f0) / 262 + 2.2 * (f / 2000) ** 1.1),
      };
    });
  return new Clip(engine, clamp(4.2 - (note - 56) * 0.05, 2, 4.2), DARK)
    .ring(strings)
    .burst({ low: 400, high: 3500, a: 0.058, decay: 0.02 })
    .done({ attack: 0.0015, fade: 0.5 });
}

/** A thumb on a metal tongue over a wooden box: almost a sine, with a glint at four and nine times the pitch. */
function kalimba(engine, note) {
  const s = (440 / hz(note)) ** 0.45; // long tongues ring longer
  return new Clip(engine, 2, DARK)
    .ring(
      struck(note, [
        [1, 1, 2.6 * s],
        [1.002, 0.25, 3.4 * s],
        [2, 0.03, s],
        [4.02, 0.16, 0.42 * s],
        [9.3, 0.05, 0.12 * s],
      ]),
    )
    .ring([
      { f: 214, a: 0.1, decay: 0.09 },
      { f: 390, a: 0.06, decay: 0.06 },
    ])
    .burst({ low: 900, high: 4200, a: 0.039, decay: 0.016 })
    .done({ attack: 0.0015, fade: 0.4 });
}

/** The rim of a glass. Each partial is a pair a fraction of a hertz apart, so that it turns slowly in the light. */
export function glass(engine, note, seconds = 4.5, level = -14) {
  const rim = struck(note, [
    [1, 1, seconds],
    [2.005, 0.12, seconds * 0.6],
    [2.76, 0.1, seconds * 0.22],
    [5.4, 0.05, seconds * 0.1],
  ]);
  const pairs = rim.flatMap(({ f, a, decay }) => [
    { f: f - 0.3, a, decay },
    { f: f + 0.3, a: a * 0.4, decay },
  ]);
  return new Clip(engine, seconds, 32000).ring(pairs).done({ level, attack: 0.004, fade: seconds * 0.3 });
}

/** A soft mallet on something large and muted: the heartbeat of the second lantern. */
const pulse = (engine, note) =>
  new Clip(engine, 1.4, DARK)
    .ring(
      struck(note, [
        [1, 1, 1.1],
        [2, 0.3, 0.6],
        [3, 0.12, 0.35],
        [4, 0.05, 0.2],
      ]),
      { width: 0.4 },
    )
    .burst({ low: 90, high: 500, a: 0.026, attack: 0.008, decay: 0.05 })
    .done({ attack: 0.014, fade: 0.3 });

const pad = (engine, note) =>
  smear(
    engine,
    harmonics(note, 22, 14, 0.88, (n, f) => (n ** -1.1 * (n % 2 ? 1 : 0.7)) / (1 + (f / 2800) ** 2)),
  );
const bass = (engine, note) =>
  smear(
    engine,
    harmonics(note, 6, 6, 0.9, (n) => [1, 0.34, 0.16, 0.06, 0.03, 0.015][n - 1]),
    { width: 0.15 },
  );

/** Strings on a wooden body with its resonances, and a little bow noise. */
function cello(engine, note) {
  const body = (f) => 0.5 + bump(f, 270, 90) + bump(f, 480, 130) + 0.8 * bump(f, 1150, 300) + 0.35 * bump(f, 2600, 500);
  const strings = harmonics(note, 26, 9, 0.8, (n, f) => body(f) / n / (1 + (f / 3200) ** 3));
  return smear(engine, [...strings, { f: 2400, a: 0.012, cents: 900 }]);
}

/** Many people a long way off, somewhere between "oo" and "ah", with their breath. */
function choir(engine, note) {
  const vowel = (f) => 1 / (1 + (f / 620) ** 2.4) + 0.16 * bump(f, 1120, 220) + 0.06 * bump(f, 2850, 400);
  const voices = harmonics(note, 14, 20, 0.75, (n, f) => n ** -0.5 * vowel(f));
  return smear(engine, [...voices, { f: 2700, a: 0.035, cents: 800 }, { f: 6200, a: 0.02, cents: 700 }]);
}

/** Three octaves of E flat and A flat, far away, never quite still. */
function drone(engine) {
  const pipes = [
    ['Eb2', 0.8],
    ['Ab2', 1],
    ['Eb3', 0.7],
    ['Bb3', 0.14],
    ['Eb4', 0.2],
  ];
  const tones = pipes.flatMap(([name, a]) => harmonics(midi(name), 5, 7, 0.75, (n) => a * n ** -1.8));
  return smear(engine, [...tones, { f: 420, a: 0.1, cents: 900 }], { size: 18 });
}

/** Percussion out of rain: a drop on a tarpaulin, a brush of drizzle, a drip in a pipe. */
const RAIN_KIT = {
  deep: (engine) =>
    new Clip(engine, 0.5, DARK)
      .tone({ f: 118, to: 62, glide: 0.09, attack: 0.004, decay: 0.3 })
      .burst({ low: 120, high: 700, a: 0.031, attack: 0.004, decay: 0.09 })
      .done({ attack: 0.002, fade: 0.1 }),
  hush: (engine) =>
    new Clip(engine, 0.6)
      .burst({ low: 2400, high: 7000, attack: 0.09, decay: 0.34 })
      .burst({ low: 3500, high: 11000, a: 0.25, attack: 0.05, decay: 0.3, rough: 0.003 })
      .done({ fade: 0.1 }),
  tick: (engine) => new Clip(engine, 0.2).drops({ n: 2, over: 0.03, small: 1.3, large: 3, a: 0.6 }).done(),
};

/** A few baked notes stand in for a whole keyboard: every other pitch borrows its nearest neighbour, a little faster or slower. */
class Sampler {
  constructor(ctx, out, rand, { seats = 16, wow = null } = {}) {
    Object.assign(this, { ctx, out, rand, seats, wow });
    this.zones = [];
    this.ringing = [];
  }

  async bake(engine, list, recipe) {
    for (const note of list) this.zones.push({ note, buffer: await recipe(engine, note) });
  }

  /** A struck note. `bright` is a low-pass in Hz: soft hammers leave the top out. After `hold` seconds the damper comes down. */
  strike(note, at, { gain = 1, bright = 0, pan = 0, hold = Infinity, release = 1.2 } = {}) {
    const { ctx } = this,
      src = this._source(note);
    if (!src) return;
    const amp = node(ctx, 'Gain', { gain });
    let last = src;
    if (bright) last = last.connect(node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: bright, Q: 0.4 }));
    last = last.connect(amp);
    if (pan) last = last.connect(node(ctx, 'StereoPanner', { pan }));
    last.connect(this.out);
    if (hold < Infinity) amp.gain.setTargetAtTime(0, at + hold, release / 3);
    const end = at + Math.min(src.buffer.duration / src.playbackRate.value, hold + release * 1.5);
    src.start(at);
    src.stop(end);
    this._seat({ src, amp, end, last }, at);
  }

  /** A held note: fades in and sounds until its stop(at, seconds) is called. */
  hold(note, at, { gain = 1, attack = 1 } = {}) {
    const src = this._source(note, true);
    if (!src) return { note, stop() {} };
    const swell = node(this.ctx, 'Gain', { gain: 0 }),
      cut = node(this.ctx, 'Gain', {}, this.out);
    swell.gain.setValueAtTime(0, at);
    swell.gain.linearRampToValueAtTime(gain, at + attack);
    src.connect(swell).connect(cut);
    src.start(at, this.rand() * src.buffer.duration); // two voices on the same loop must not walk in step
    src.onended = () => cut.disconnect();
    return {
      note,
      stop(when, seconds) {
        cut.gain.setTargetAtTime(0, when, seconds / 3);
        src.stop(when + seconds * 2.5);
      },
    };
  }

  _source(note, loop = false) {
    if (!this.zones.length) return null; // not baked yet
    const zone = this.zones.reduce((a, b) => (Math.abs(b.note - note) < Math.abs(a.note - note) ? b : a));
    const src = node(this.ctx, 'BufferSource', { buffer: zone.buffer, loop, playbackRate: 2 ** ((note - zone.note) / 12) });
    this.wow?.connect(src.playbackRate);
    return src;
  }

  /** Keeps count, unplugs what has ended, and when the house is full asks the oldest note to leave. */
  _seat(voice, at) {
    this.ringing = this.ringing.filter((v) => v.end > at);
    if (this.ringing.length >= this.seats) {
      const { amp, src } = this.ringing.shift();
      amp.gain.setTargetAtTime(0, at, 0.05);
      src.stop(at + 0.4);
    }
    this.ringing.push(voice);
    voice.src.onended = () => {
      this.wow?.disconnect(voice.src.playbackRate);
      voice.last.disconnect();
    };
  }
}

/** Voices that hold a chord and move as little as they can: whoever already sings one of its notes just keeps it. */
class Section {
  constructor(sampler, how = {}) {
    this.sampler = sampler;
    this.how = { attack: 0.5, release: 1.4, gain: 1, ...how };
    this.voices = [];
  }
  sing(chordNotes, at, how = {}) {
    const { attack, release, gain } = { ...this.how, ...how },
      wanted = new Set(chordNotes);
    for (const v of this.voices) if (!wanted.has(v.note)) v.stop(at, release);
    this.voices = this.voices.filter((v) => wanted.delete(v.note)); // true for the notes that were wanted: those voices stay
    for (const note of wanted) {
      const leanBack = clamp(0.7 + (note - 51) * 0.03, 0.7, 1); // low voices are felt more than heard
      this.voices.push(this.sampler.hold(note, at, { attack, gain: gain * leanBack }));
    }
  }
}

// ---- the performance ------------------------------------------------------------------------------------------------------

/**
 * The mixing desk. hall and echo: how much goes into the long reverb and the dotted-eighth delay. dark: low-pass in Hz.
 * The hall answers about 10 dB louder than it is spoken to in the octaves around middle C, so 0.1 is already a wet piano.
 * instant: struck instruments do not fade in, or their first note would lose its beginning.
 */
const DESK = {
  drone: { level: 0.06, dry: 0.5, hall: 0.3, dark: 500 },
  piano: { level: 1, hall: 0.12, echo: 0.06, instant: true },
  pad: { level: 0.095, hall: 0.12, dark: 1000 },
  bass: { level: 0.27 },
  pulse: { level: 0.38, hall: 0.06, echo: 0.2, dark: 520 },
  arp: { level: 0.4, hall: 0.16, echo: 0.35, dark: 2600 },
  choir: { level: 0.17, dry: 0.7, hall: 0.25 },
  lead: { level: 0.19, dry: 0.7, hall: 0.22 },
  answer: { level: 0.145, hall: 0.15 },
  drops: { level: 0.22, hall: 0.12, echo: 0.1 },
  harp: { level: 0.68, hall: 0.16, echo: 0.15, instant: true },
  glass: { level: 0.35, hall: 0.2, echo: 0.3, instant: true },
};
const BEAT = 60 / 66;

/** A soloist breathes: a little forward in the middle of a phrase of eight beats, a little held at its end. */
const rubato = (n) => [1, 0.98, 0.97, 0.99, 1, 1.02, 1.06, 1.12][n % 8];

// A scene is a small piece of music. `tempo(n)` is the speed of its nth beat, `beat` plays it: m is the Music, `at` the time the
// beat falls on, `len` how long it lasts. A scene ends by calling m.go().
const SCENES = {
  /** Title screen. The first half of the theme on the piano, alone, and then a long time to look at the rain. */
  title: {
    tempo: (n) => 57 / rubato(n),
    start(m, at) {
      m.only({ drone: 0.9, piano: 1 }, at, 5);
    },
    beat(m, n, at, len) {
      const k = (n - 2) % 36,
        again = n > 36; // four bars of theme, five of rain
      if (k >= 0 && k < 16) m.theme(k, at, len, again ? { up: 12, touch: 0.36, left: 0.24 } : { touch: 0.5, left: 0.32 });
    },
  },

  city: {
    tempo: () => 66,
    start(m, at) {
      m.paragraph = (m.finished ? HUSH : FIRST_PARAGRAPH[m.lanterns]) - 1;
      m.speakAt = at + 2;
    },
    beat(m, n, at, len) {
      if (n % 4 === 0 && m.climbing) {
        m.go('climb', at);
        return;
      }
      if (n % 32 === 0) m.turnPage(at);
      if (n % 8 === 0) m.harmonise(CHORDS[m.page[(n % 32) / 8]], at);
      m.remember(8 - (n % 8), at, len);
      m.beatPulse(n, at);
      m.arpeggio(n, at, len, m.energy);
      m.raindrops(n, at, len);
      m.sing(m.verse * 32 + (n % 32), at);
    },
  },

  /** Inside the Spire. One rung of CLIMB per bar at most, up or down, so that every step can be heard. */
  climb: {
    tempo: () => 66,
    start(m, at) {
      m.rung = -1;
      m.only({ drone: 0.5, pad: 1, bass: 1, pulse: 1, arp: 1, choir: 0.6, drops: 0.8 }, at, 6);
    },
    beat(m, n, at, len) {
      const up = clamp((m.height - CLIMB_FROM) / (CLIMB_TO - CLIMB_FROM));
      if (n % 4 === 0) {
        if (m.height < CLIMB_FROM - 8) {
          m.go('city', at);
          return;
        }
        m.climbTo(Math.min(Math.floor(up * CLIMB.length), CLIMB.length - 1), n / 4, at);
        m.fade({ drops: 0.8 * (1 - up), choir: 0.5 + 0.7 * up, pulse: 0.7 + 0.5 * up, drone: 0.5 * (1 - up) }, at, 5);
      }
      m.beatPulse(n, at);
      m.arpeggio(n, at, len, Math.max(m.energy, 0.25 + 0.65 * up), 63 + 2 * m.rung);
      m.raindrops(n, at, len);
    },
  },

  /** A lantern catches: light runs up the harp, the hall blooms on the home chord, and the found notes of the last phrase ring out. */
  bloom: {
    tempo: () => 66,
    start(m, at) {
      m.only({ piano: 1, pad: 1.8, bass: 1.2, choir: 1.8, harp: 1, glass: 1 }, at, 2.5);
      m.harmonise(CHORDS.I, at, { choir: { attack: 2.6, release: 5 }, pad: { attack: 2.2, release: 4 }, bass: { attack: 1.4, release: 5 } });
      m.cascade(at, 2.6, 51, 92 + m.lanterns, 1);
      m.press(midi('Ab1'), at, 0.5);
      m.press(midi('Ab2'), at + 0.02, 0.36);
    },
    beat(m, n, at) {
      const k = n - 3,
        last = k === m.lanterns - 1;
      if (k >= 0 && k < m.lanterns) {
        m.press(FIVE_NOTES[k], at, last ? 0.66 : 0.52);
        m.glass.strike(FIVE_NOTES[k] + 12, at, { gain: last ? 0.8 : 0.5 });
      }
      if (n === 7) m.fade({ pad: 1, bass: 0.7, choir: 0.6 }, at, 8);
      if (n === (m.lanterns > 3 ? 14 : 10)) m.go('city', at);
    },
  },

  /** In the clouds nearly everything falls away. */
  cloud: {
    tempo: () => 52,
    start(m, at) {
      m.only({ choir: 0.8, glass: 0.7 }, at, 4);
      m.harmonise({ ...CLIMB.at(-1), choir: notes('Eb5 Bb5 Eb6') }, at, { choir: { attack: 3, release: 5 } });
    },
    beat(m, n, at, len) {
      const { rand } = m;
      if (m.fallen) m.go('climb', at);
      else if (rand.chance(0.45)) {
        m.glass.strike(m.harmony.tone(rand.int(0, 7), 87), at + rand() * len, { gain: rand.range(0.12, 0.4), pan: rand.range(-0.7, 0.7) });
      }
    },
  },

  /** Above the rain: a held breath. */
  breath: {
    tempo: () => 60,
    start(m, at) {
      m.only({}, at, 3.5);
    },
    beat(m, n, at) {
      if (m.fallen) m.go('climb', at);
      else if (n === 7) m.go('theme', at);
    },
  },

  /** The whole theme for the first time: alone on the piano, and when its last note has finally arrived, with everybody. */
  theme: {
    tempo: (n) => (n < 32 ? 59 / rubato(n) : 66),
    start(m, at) {
      m.only({ piano: 1 }, at, 1);
    },
    beat(m, n, at, len) {
      const k = n % 32,
        alone = n < 32,
        coda = n >= 64;
      if (m.fallen) {
        m.go('climb', at);
        return;
      }
      if (n === 80) {
        m.finished = true;
        m.go('city', at);
        return;
      }

      if (n === 16) m.fade({ pad: 0.5 }, at, 8);
      if (n === 28) {
        m.fade({ harp: 1, choir: 0.7, bass: 1 }, at, 2);
        m.cascade(at + len, 2.6, 56, 92, 0.6);
      }
      if (n === 32) m.fade({ pad: 1.4, pulse: 0.8, arp: 1, lead: 1, answer: 1, drops: 0.7 }, at, 3);
      if (n === 64) {
        m.fade({ arp: 0.5, pulse: 0, drops: 0, lead: 0, answer: 0, pad: 1, bass: 0.7, choir: 0.6 }, at, 7);
        m.cascade(at, 3.5, 56, 99, 0.5);
      }

      if (coda) {
        if (n === 64 || n === 72 || n === 76) m.harmonise(CHORDS[n === 72 ? 'IV' : 'I'], at); // rocking home
        m.arpeggio(n, at, len, 0.2);
        return;
      }
      if (k % 2 === 0) m.harmonise(CHORDS[UNDER_THEME[k / 2]], at, { pad: { attack: 0.8, release: 1.6 }, bass: { attack: 0.12, release: 0.5 } });
      m.theme(k, at, len, alone ? { touch: 0.5 + 0.12 * (k / 32), left: 0.34 } : { touch: 0.62, left: 0.4, octave: 0.3 });
      m.sing(k * 2, at, 2);
      m.arpeggio(n, at, len, 0.55);
      m.beatPulse(n, at);
      m.raindrops(n, at, len);
    },
  },
};

const span = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

export class Music {
  constructor(engine) {
    const { ctx, bus, verb, events, settings } = engine;
    this.engine = engine;
    this.ctx = ctx;
    this.rand = rng('music');
    this.harmony = harmonyOf(engine);
    // what the game tells us, some of it smoothed
    this.lanterns = 0;
    this.height = 0;
    this.above = 0;
    this.dark = 0;
    this.energy = 0;
    this.goal = null;
    this.finished = !!settings?.progress?.finished;
    // where we are in the piece
    this.scene = null;
    this.count = 0;
    this.next = 0;
    this.paragraph = 0;
    this.page = JOURNEY[0].chords;
    this.verse = 0;
    this.pianoShare = 1;
    this.speakAt = 0;
    this.said = null;
    this.rung = -1;
    this.landing = 0;
    this.quiet = [];

    this.dry = node(ctx, 'Gain', {}, bus.music);
    this.hall = node(ctx, 'Gain', {}, verb);
    this.ducks = [this.dry, this.hall].map((n) => new Glide(n.gain, 0.8));
    this.echo = this._buildEcho();
    this.desk = Object.fromEntries(Object.entries(DESK).map(([name, channel]) => [name, this._buildChannel(channel)]));
    this._buildPlayers();
    this._buildTides();

    this.clock = 0; // seconds of the picture, see _lantern
    this.catching = Infinity;
    events.on('lantern', ({ count }) => this._lantern(count));
    events.on('objective', ({ id }) => {
      this.goal = id;
    });
    events.on('ending', ({ phase }) => this._ending(phase));
    events.on('note', () => this.press(this.harmony.tone(2, 68), ctx.currentTime + 0.35, 0.6)); // first the paper is unfolded, see foley.js
    events.on('say', ({ dur = 3 }) => this._makeRoom(0, dur + 0.4, 0.74));
    events.on('lightning', ({ power, dist, delay }) => this._makeRoom(delay, delay + 3.5, lerp(0.95, 0.55, clamp(power * (1 - dist / 2200)))));
  }

  /** In the order in which a new player gets to hear them. */
  async prepare() {
    const { engine, held } = this;
    await this.drone.bake(engine, [0], drone);
    this.drone.hold(0, this.ctx.currentTime, { attack: 0.1 }); // it never stops; its fader decides who hears it
    await this.piano.bake(engine, span(34, 86, 4), piano);
    await held.pad.sampler.bake(engine, span(52, 72, 5), pad);
    await held.bass.sampler.bake(engine, [33, 39], bass);
    await this.pulse.bake(engine, [45, 52], pulse);
    await this.harp.bake(engine, span(54, 96, 7), harp);
    await this.glass.bake(engine, [80, 90], glass);
    await this.kalimba.bake(engine, span(65, 90, 5), kalimba);
    await held.choir.sampler.bake(engine, [70, 76, 82, 88], choir);
    await held.answer.sampler.bake(engine, [57, 62, 67], cello);
    for (const [name, recipe] of Object.entries(RAIN_KIT)) await this.kit[name].bake(engine, [0, 1, 2, 3], recipe);
  }

  update(dt, s) {
    const now = this.ctx.currentTime,
      { speed = 0, flow = 0 } = s.player;
    if (this.scene !== SCENES.bloom || s.lanterns > this.lanterns) this.lanterns = clamp(s.lanterns, 0, 5); // the event may be ahead of the state
    if (this.lanterns < 5 && !s.title) this.finished = false; // a new game
    this.height = s.height;
    this.above = s.above;
    this.clock = s.time ?? this.clock + dt;
    if (this.clock >= this.catching) {
      this.catching = Infinity;
      this.go('bloom', now + 0.03);
    }
    this.dark = damp(this.dark, 1 - Math.abs(clamp(s.night) - 0.55) / 0.55, 0.3, dt); // deepest at 0.55, light at both ends
    this.energy = damp(this.energy, clamp(0.45 * flow + 0.55 * (speed / 9.5)), 0.7, dt);

    this.harmony.follow(now);
    if (s.title && this.scene !== SCENES.title) this.go('title', now + 1);
    if (!s.title && (!this.scene || this.scene === SCENES.title)) this.go('city', now + 0.6);
    this._advance(now, clamp(dt * 3, 0.6, 3)); // far enough for a dropped frame, further when the page only gets an occasional turn
    this._shade(now);
  }

  get climbing() {
    return !this.finished && (this.goal === 'spire' || this.lanterns >= 5) && this.height > CLIMB_FROM;
  }
  /** Out of the sky and back into the rain, before the story was over. */
  get fallen() {
    return !this.finished && this.height < CLOUDS - 35;
  }

  /** Cut to another scene at a given time. */
  go(name, at) {
    this.scene = SCENES[name];
    this.count = 0;
    this.next = at;
    this.scene.start(this, at);
  }

  _advance(now, reach) {
    if (this.next < now) this.next = now + 0.05; // the page was asleep: carry on from here instead of catching up
    while (this.next < now + reach) {
      const at = this.next,
        n = this.count++,
        len = 60 / this.scene.tempo(n);
      this.next = at + len;
      this.scene.beat(this, n, at, len);
    }
  }

  _lantern(count) {
    this.lanterns = clamp(count, 1, 5);
    this.catching = this.clock + 0.45; // after the match, see foley.js: on the clock of the picture, which runs slowly just then
  }

  _ending(phase) {
    const at = this.ctx.currentTime + 0.05;
    if (phase === 'cloud') this.go('cloud', at);
    if (phase === 'above') this.go('breath', at);
    if (phase === 'arrive' || phase === 'done') this.finished = true;
    if (phase === 'done' && this.scene !== SCENES.theme) this.go('city', at + 1);
  }

  // ---- for the scenes -----------------------------------------------------------------------------------------------------

  /** Moves some faders; levels are relative to the desk. Whoever is faded out stops playing. */
  fade(levels, at, seconds) {
    for (const [name, value] of Object.entries(levels)) {
      const channel = this.desk[name];
      channel.level = value;
      channel.fader.to(value, at, value && channel.instant ? 0.02 : seconds);
      if (!value) this.held[name]?.sing([], at, { release: seconds });
    }
  }
  /** The same, and everybody who is not mentioned leaves. */
  only(levels, at, seconds) {
    this.fade({ ...Object.fromEntries(Object.keys(DESK).map((name) => [name, 0])), ...levels }, at, seconds);
  }

  /** Everybody who holds notes moves to the next chord. how: { pad: { attack, release }, ... } */
  harmonise(next, at, how = {}) {
    this.harmony.plan(next, at);
    const lit = this.dark < 0.6; // deep night takes the light off the top
    const parts = { pad: lit ? [...next.pad, next.crown] : next.pad, bass: [next.bass], choir: next.choir };
    for (const [name, chordNotes] of Object.entries(parts)) if (this.desk[name].level) this.held[name].sing(chordNotes, at, how[name]);
  }

  /** Moves one rung towards the goal. After two bars there the bass leans on the dominant, so that resting does not mean standing still. */
  climbTo(goal, bar, at) {
    if (this.rung !== goal) {
      this.rung = this.rung < 0 ? goal : this.rung + Math.sign(goal - this.rung);
      this.landing = bar;
    }
    const rung = CLIMB[this.rung],
      leaning = (bar - this.landing) % 4 >= 2;
    this.harmonise(leaning ? { ...rung, bass: midi('Eb2') } : rung, at);
  }

  /** The next paragraph of the journey, by day or by night, for the lanterns that are lit. */
  turnPage(at) {
    this.paragraph = (this.paragraph + 1) % JOURNEY.length;
    const part = JOURNEY[this.paragraph],
      { chords, dark, piano: speaks = 0, verse = 0, hush = false } = part;
    const lit = (lantern, amount = 0) => (this.lanterns >= lantern ? amount : 0);
    this.page = (this.dark > 0.55 && dark) || chords;
    this.pianoShare = speaks;
    this.verse = verse;
    this.only(
      {
        drone: this.lanterns ? 0.6 : 1,
        piano: 1,
        pad: lit(1, hush ? 0.4 : 1),
        bass: lit(2, hush ? 0 : 1),
        pulse: lit(2, part.pulse),
        arp: lit(3, part.arp),
        choir: lit(4, part.choir),
        answer: lit(5, part.answer),
        lead: this.finished ? lit(5, part.answer) : 0,
        drops: lit(5, part.drops) * (1 - this.above),
      },
      at,
      7,
    );
  }

  /** One piano note. touch 0..1 is how hard: louder and brighter together, as on the real thing. */
  press(note, at, touch, hold = Infinity) {
    this.piano.strike(note, at + 0.012 * this.rand(), {
      gain: touch ** 1.35,
      bright: 300 + hz(note) * 1.1 + 2600 * touch ** 1.8,
      pan: clamp((note - 66) / 70, -0.35, 0.35),
      hold,
    });
  }

  /** The nth beat of the theme with its left hand. */
  theme(n, at, len, { touch, left, up = 0, octave = 0 }) {
    const within = (x) => Math.floor(x.at) === n,
      when = (x) => at + (x.at - n) * len;
    for (const x of THEME.filter(within)) {
      const weight = touch * (x.len < 1 ? 0.8 : 1);
      this.press(x.note + up, when(x), weight);
      if (octave) this.press(x.note + up + 12, when(x), weight * octave);
    }
    for (const x of LEFT_HAND.filter(within)) this.press(x.note, when(x), left, 5.5 * len);
    if (n % 2 === 0) this.harmony.plan(CHORDS[UNDER_THEME[n / 2]], at);
  }

  /** Now and then the piano remembers a few notes of the theme. In the empty city that is every 5 to 12 seconds. */
  remember(beatsLeft, at, len) {
    if (at < this.speakAt || !this.pianoShare) return;
    const { fragments, bass: root } = this.harmony.ahead,
      options = fragments.filter((f) => f !== this.said && f.at(-1).at <= beatsLeft - 1.5);
    if (!options.length) return;
    this.said = this.rand.pick(options);
    const touch = this.rand.range(0.4, 0.52);
    for (const x of this.said) this.press(x.note, at + x.at * len, touch * (x.len < 1 ? 0.8 : 1));
    if (this.rand.chance(0.6)) this.press(root + 12, at, 0.3);
    const pause = (this.rand.range(5, 11) * (1 + 0.12 * this.lanterns)) / this.pianoShare;
    this.speakAt = at + this.said.at(-1).at * len + pause;
  }

  beatPulse(n, at) {
    if (this.desk.pulse.level) this.pulse.strike(this.harmony.ahead.bass + 12, at, { gain: [1, 0.4, 0.75, 0.35][n % 4] * this.rand.range(0.9, 1.1) });
  }

  /** Four sixteenths of the kalimba figure. The more energy, the more of them are played. */
  arpeggio(n, at, len, energy, low = 63) {
    if (!this.desk.arp.level) return;
    const { tones, order } = FIGURE[(n >> 2) % 4],
      busy = 2.5 + 8 * energy,
      { rand, harmony } = this;
    for (let i = 0; i < 4; i++) {
      const k = (n % 4) * 4 + i,
        step = tones[k];
      if (order[k] >= busy || rand.chance(0.07)) continue;
      const accent = order[k] < 3 ? 1 : 0.62;
      this.kalimba.strike(harmony.tone(step, low, harmony.ahead), at + (i / 4) * len + 0.014 * rand(), {
        gain: accent * rand.range(0.75, 1.1) * (1 - 0.05 * step),
        pan: clamp((step - 3) * 0.13, -0.6, 0.6),
      });
    }
  }

  raindrops(n, at, len) {
    if (!this.desk.drops.level) return;
    const { rand, kit } = this,
      beat = (n % 4) * 4;
    const play = (name, i, loud, pan = 0) => {
      if (!rand.chance(RHYTHM[name][beat + i])) return;
      kit[name].strike(rand.int(0, 3), at + (i / 4) * len + 0.02 * rand(), { gain: loud * rand.range(0.5, 1), pan });
    };
    for (let i = 0; i < 4; i++) {
      play('deep', i, 1);
      play('hush', i, 0.6);
      play('tick', i, 1, rand.range(-0.7, 0.7));
    }
  }

  /** The cello line, and once the story is over the theme above it. n counts half beats of the score: in the city both take twice as long. */
  sing(n, at, speed = 1) {
    const how = { attack: 0.5 / speed, release: 1.4 / speed },
      parts = { answer: ANSWER, lead: THEME.filter((x) => x.len >= 1) };
    for (const [name, written] of Object.entries(parts)) {
      const next = this.desk[name].level && written.find((x) => x.at * 2 === n);
      if (next) this.held[name].sing([next.note], at, how);
    }
  }

  /** A run up the current chord, hesitating at first, growing nearly to the top. */
  cascade(at, seconds, low, high, gain) {
    const { harmony, rand } = this,
      run = [];
    for (let i = 0; harmony.tone(i, low, harmony.ahead) <= high; i++) run.push(harmony.tone(i, low, harmony.ahead));
    run.forEach((note, i) => {
      const u = i / (run.length - 1),
        swell = 0.35 + 0.65 * Math.sin(Math.PI * (0.1 + 0.55 * u));
      this.harp.strike(note, at + seconds * (u + 0.09 * Math.sin(TAU * u)) + 0.01 * rand(), { gain: gain * swell, pan: lerp(-0.45, 0.45, u) });
    });
  }

  // ---- slow things --------------------------------------------------------------------------------------------------------

  /** Steps back between two moments, counted from now, for a voice or for thunder. */
  _makeRoom(from, until, level) {
    const now = this.ctx.currentTime;
    this.quiet.push({ from: now + from, until: now + until, level });
  }

  /** The colour of pad and kalimba, and stepping back for others. */
  _shade(now) {
    this.desk.pad.tone.to(1150 + 800 * this.energy - 500 * this.dark, now);
    this.desk.arp.tone.to(2200 + 2800 * this.energy, now);
    this.quiet = this.quiet.filter((q) => q.until > now);
    const level = Math.min(1, ...this.quiet.filter((q) => q.from <= now).map((q) => q.level));
    for (const duck of this.ducks) duck.to(level, now);
  }

  // ---- building -----------------------------------------------------------------------------------------------------------

  _buildChannel({ level, dry = 1, hall = 0, echo = 0, dark = 0, instant = false }) {
    const { ctx } = this,
      fader = node(ctx, 'Gain', { gain: 0 });
    for (const [amount, dest] of [
      [dry, this.dry],
      [hall, this.hall],
      [echo, this.echo],
    ]) {
      if (amount) fader.connect(node(ctx, 'Gain', { gain: amount * level }, dest));
    }
    const filter = dark ? node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: dark, Q: 0.3 }, fader) : null;
    return { input: filter ?? fader, tone: filter && new Glide(filter.frequency, 4), fader: new Glide(fader.gain), instant, level: 0 };
  }

  /** Repeats after three sixteenths, each darker than the last. Returns its input. */
  _buildEcho() {
    const { ctx } = this,
      delay = node(ctx, 'Delay', { delayTime: BEAT * 0.75 });
    const dull = node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: 1900, Q: 0.3 }, delay);
    delay.connect(node(ctx, 'Gain', { gain: 0.36 }, dull));
    delay.connect(this.dry);
    delay.connect(node(ctx, 'Gain', { gain: 0.15 }, this.hall));
    return dull;
  }

  _buildPlayers() {
    const { ctx, desk, rand } = this,
      sampler = (name, options) => new Sampler(ctx, desk[name].input, rand, options);
    const wow = node(ctx, 'Gain', { gain: 0.0011 }); // an old tape machine: the piano drifts by two cents either way
    for (const frequency of [0.17, 0.61]) node(ctx, 'Oscillator', { frequency }, wow).start();

    this.drone = sampler('drone');
    this.piano = sampler('piano', { seats: 22, wow });
    this.kalimba = sampler('arp');
    this.pulse = sampler('pulse', { seats: 4 });
    this.harp = sampler('harp', { seats: 28 });
    this.glass = sampler('glass', { seats: 10 });
    this.kit = { deep: sampler('drops'), hush: sampler('drops'), tick: sampler('drops') };
    this.held = {
      pad: new Section(sampler('pad'), { attack: 1.6, release: 2.8 }),
      bass: new Section(sampler('bass'), { attack: 0.35, release: 1.1 }),
      choir: new Section(sampler('choir'), { attack: 2.6, release: 3.4 }),
      lead: new Section(sampler('lead')),
      answer: new Section(sampler('answer')),
    };
    this.held.lead.sampler.zones = this.held.choir.sampler.zones; // the same singers, stepping forward
  }

  /** Slow tides in the colour of whatever is held, so that a long chord is never quite the same twice. */
  _buildTides() {
    for (const [name, frequency, depth] of [
      ['pad', 0.071, 260],
      ['pulse', 0.043, 190],
      ['drone', 0.031, 140],
    ]) {
      node(this.ctx, 'Oscillator', { frequency }, node(this.ctx, 'Gain', { gain: depth }, this.desk[name].tone.param)).start();
    }
  }
}
