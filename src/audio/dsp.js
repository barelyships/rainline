// Building blocks of the sound engine. The first half is plain number crunching (runs anywhere, also in Node), the second half
// wraps the few Web Audio patterns that every part needs.
//
// Heavy functions are generators: they yield every fraction of a millisecond, and `engine.work()` decides when to give the page a turn.
// Their inner loops live in plain functions that keep their state in locals: JavaScript engines optimise neither hot loops inside a
// generator nor numbers changed through a closure, and the difference is a factor of ten.

import { TAU } from '../core/m.js';

/** One step of a small random generator, for noise at audio rate. Times NOISE it gives -1..1. */
const scramble = (seed) => (Math.imul(seed, 1664525) + 1013904223) | 0;
const NOISE = 1 / 2147483648;
const seedFrom = (rand) => (rand() * 4294967296) | 0;

// ---- cells: what a single small sound is made of ------------------------------------------------------------------------

/** Adds a damped sine, the cell of everything that rings. `rise`: by how much the pitch has climbed after one decay time. */
export function ring(out, rate, { at = 0, f, decay, gain = 1, rise = 0, attack = 0.0002 }) {
  const from = Math.floor(at * rate),
    n = Math.min(out.length - from, Math.ceil(decay * 7 * rate));
  const fade = Math.exp(-1 / (decay * rate)),
    open = Math.exp(-1 / (attack * rate)),
    step = (TAU * f) / rate,
    climb = rise / (decay * rate);
  let phase = 0,
    level = gain,
    shut = 1;
  for (let i = 0; i < n; i++) {
    shut *= open;
    out[from + i] += Math.sin(phase) * level * (1 - shut);
    level *= fade;
    phase += step * (1 + climb * i);
  }
}

/** Adds a burst of noise between two frequencies, `gain` loud (RMS) at its start, with a soft attack and an exponential decay. */
export function burst(out, rate, rand, { at = 0, lo = 100, hi = 8000, decay, gain = 1, attack = 0.0002 }) {
  const from = Math.floor(at * rate),
    n = Math.min(out.length - from, Math.ceil(decay * 7 * rate));
  const a = 1 - Math.exp((-TAU * hi) / rate),
    b = 1 - Math.exp((-TAU * lo) / rate);
  const power = (a * (2 - 2 * a + a * a)) / (2 - a) ** 3 / 3; // of uniform noise behind two one-pole low-passes
  const fade = Math.exp(-1 / (decay * rate)),
    open = Math.exp(-1 / (attack * rate));
  let p = 0,
    q = 0,
    low = 0,
    level = gain / Math.sqrt(power),
    shut = 1,
    seed = seedFrom(rand);
  for (let i = 0; i < n; i++) {
    seed = scramble(seed);
    p += (seed * NOISE - p) * a;
    q += (p - q) * a;
    low += (q - low) * b;
    shut *= open;
    out[from + i] += (q - low) * level * (1 - shut);
    level *= fade;
  }
}

/**
 * Adds the voice of an air bubble under water, the sound of every plip and gurgle. A bubble of radius r millimetres rings at
 * 3.26 / r kHz (Minnaert 1933), small ones die faster, and the pitch climbs as the bubble nears the surface (van den Doel 2005).
 */
export function bubble(out, rate, { at = 0, r, gain = 1, rise = 0.1 }) {
  const m = r / 1000,
    f = 3.26 / m;
  ring(out, rate, { at, f, decay: 1 / (0.13 / m + 0.0072 * m ** -1.5), gain, rise, attack: 0.4 / f });
}

/** One small sound on its own: painted, rid of its harsh top, trimmed where it falls below `floor` of its peak, scaled to unit energy. */
export function kernel(rate, seconds, paint, floor = 0.0015) {
  const x = new Float32Array(Math.ceil(seconds * rate));
  paint(x);
  smooth(x, rate, 9000);
  smooth(x, rate, 12000);
  let peak = 0,
    end = x.length;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  while (end > 1 && Math.abs(x[end - 1]) < peak * floor) end--;
  const tail = Math.min(end, Math.round(0.002 * rate));
  for (let i = 0; i < tail; i++) x[end - 1 - i] *= i / tail;
  const sound = x.slice(0, end);
  return scale(sound, 1 / Math.sqrt(energy(sound) + 1e-30));
}

function energy(x) {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
  return sum;
}
function scale(x, k) {
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return x;
}

/** A gentle low-pass, 6 dB per octave, in place. */
export function smooth(x, rate, cutoff) {
  const a = 1 - Math.exp((-TAU * cutoff) / rate);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    y += (x[i] - y) * a;
    x[i] = y;
  }
  return x;
}

// ---- loops: thousands of small sounds ---------------------------------------------------------------------------------

/** Mixes x into a loop. What runs past the end carries on at the beginning, which is why none of the loops has a seam. */
function addTo(loop, x, at, gain) {
  const n = loop.length,
    first = Math.min(x.length, n - at);
  for (let i = 0; i < first; i++) loop[at + i] += x[i] * gain;
  for (let i = first; i < x.length; i++) loop[at + i - n] += x[i] * gain;
}

/** A smooth random curve over one loop as a table of 0..1 that ends where it began. `waves`: about how many swells fit into the loop. */
function swell(rand, waves, size = 1024) {
  const parts = Array.from({ length: 6 }, () => ({ k: Math.max(1, Math.round(waves * (0.5 + rand()))), p: rand() * TAU }));
  return Float32Array.from({ length: size }, (_, i) => {
    let v = 0;
    for (const { k, p } of parts) v += Math.sin((TAU * k * i) / size + p);
    return Math.min(1, Math.max(0, 0.5 + v / 6));
  });
}

/** A random moment in a loop of n samples, more often where `busy` is high. */
function moment(n, rand, busy, swells) {
  for (;;) {
    const u = rand();
    if (rand() >= swells * (1 - busy[(u * busy.length) | 0])) return (u * n) | 0;
  }
}

/** A small sound at three distances: air, corners and the far side of your head all take the edge off (Hz left at `mid` and `far`). */
export const threeDistances = (x, rate, mid = 6500, far = 3000) => ({
  near: x,
  mid: smooth(x.slice(), rate, mid),
  far: smooth(x.slice(), rate, far),
});

/**
 * Rain on a loop, heard from its middle: impacts at independent random moments, spread evenly over a disc of `radius` metres around
 * ears that are `height` metres above it. So most impacts are far and faint and a few are close and loud, which is what makes it rain
 * instead of noise. Each ear gets its own arrival time, level and head shadow.
 *   sounds: from threeDistances()   swells: 0..1, how much busier some moments are than others
 *   hops: for what bounces instead of splashing, about how many times
 */
export function* shower(ears, rate, rand, { sounds, perSecond, height = 1.7, radius = 14, swells = 0.4, waves = 9, hops = 0 }) {
  const total = Math.round((perSecond * ears[0].length) / rate),
    scene = { ears, rate, sounds, height, radius, swells, hops, busy: swell(rand, waves) };
  for (let done = 0; done < total; done += 32) {
    fall(scene, rand, 32);
    yield;
  }
}

function fall({ ears, rate, sounds, height, radius, swells, hops, busy }, rand, drops) {
  const n = ears[0].length;
  for (let k = 0; k < drops; k++) {
    const sound = sounds[(rand() * sounds.length) | 0],
      out = radius * Math.sqrt(rand()),
      dist = Math.sqrt(out * out + height * height);
    const side = (Math.sin(TAU * rand()) * out) / dist,
      off = Math.abs(side),
      left = side < 0 ? 0 : 1,
      late = Math.round(off * 0.00066 * rate);
    const here = dist < 4 ? sound.near : dist < 9 ? sound.mid : sound.far,
      there = off < 0.4 ? here : here === sound.near ? sound.mid : sound.far;
    let gain = (height / dist) * (0.6 + 0.8 * rand()) * (rand() < 0.5 ? -1 : 1); // both polarities, or thousands of drops add up to an offset
    let at = moment(n, rand, busy, swells),
      wait = (0.08 + 0.16 * rand()) * rate;
    for (let hop = Math.round(2 * hops * rand()); hop >= 0; hop--) {
      addTo(ears[left], here, at, gain);
      addTo(ears[1 - left], there, (at + late) % n, gain * (1 - 0.4 * off));
      at = (at + Math.round(wait)) % n;
      wait *= 0.35 + 0.25 * rand();
      gain *= 0.35 + 0.3 * rand();
    }
  }
}

/**
 * The same without a place, for one ear: impacts too far away to tell apart, each a few cycles of soft noise. Their pitches spread
 * evenly over the octaves between lo and hi, which makes the sum pink; `tilt` darkens it further, in dB per octave.
 */
export function* wash(loop, rate, rand, { lo, hi, tilt, perSecond, swells = 0.3, waves = 6 }) {
  const octaves = Math.log2(hi / lo),
    busy = swell(rand, waves),
    sounds = [];
  for (let i = 0; i < 160; i++) {
    const up = ((i + rand()) / 160) * octaves,
      f = lo * 2 ** up;
    const x = kernel(rate, 9 / f, (k) => burst(k, rate, rand, { lo: f * 0.7, hi: f * 1.3, decay: 1.1 / f, attack: 0.35 / f }), 0.02);
    sounds.push({ x, gain: 10 ** ((tilt * up) / 20) });
    yield;
  }
  const total = Math.round((perSecond * loop.length) / rate);
  for (let done = 0; done < total; done += 64) {
    sprinkle(loop, rand, sounds, busy, swells, 64);
    yield;
  }
}

function sprinkle(loop, rand, sounds, busy, swells, drops) {
  for (let k = 0; k < drops; k++) {
    const { x, gain } = sounds[(rand() * sounds.length) | 0];
    addTo(loop, x, moment(loop.length, rand, busy, swells), gain * (0.4 + rand()) * (rand() < 0.5 ? -1 : 1));
  }
}

/**
 * Water running through something: a crowd of bubbles that comes in gulps, small ones far more common than big ones.
 *   sizes: radius in millimetres, from and to   gulps: about how many a second
 */
export function* stream(loop, rate, rand, { sizes, perSecond, gulps = 2.5 }) {
  const seconds = loop.length / rate,
    busy = swell(rand, gulps * seconds, 4096),
    sounds = [];
  for (let i = 0; i < 48; i++) {
    const r = sizes[0] * (sizes[1] / sizes[0]) ** ((i + rand()) / 48);
    sounds.push({ x: kernel(rate, 0.09, (x) => bubble(x, rate, { r, rise: 0.05 + 0.2 * rand() }), 0.01), gain: 1 });
    yield;
  }
  const total = Math.round(perSecond * seconds);
  for (let done = 0; done < total; done += 32) {
    sprinkle(loop, rand, sounds, busy, 0.92, 32);
    yield;
  }
}

const CHUNK = 8192;

/**
 * Runs a filter over a loop without leaving a seam: first over the tail, to learn what came before the beginning.
 * filter(block, state) works in place and keeps its memory in `state`, a Float64Array.
 */
export function* seamless(x, filter) {
  const state = new Float64Array(16);
  filter(x.slice(-2 * CHUNK), state);
  for (let from = 0; from < x.length; from += CHUNK) {
    filter(x.subarray(from, from + CHUNK), state);
    yield;
  }
}

/** White noise, or the same tilted to pink (-3 dB per octave) or brown (-6 dB per octave). */
export function* fillNoise(x, colour, rand) {
  for (let from = 0; from < x.length; from += CHUNK) {
    whiten(x.subarray(from, from + CHUNK), seedFrom(rand));
    yield;
  }
  if (colour === 'pink') yield* seamless(x, pinken);
  if (colour === 'brown') yield* seamless(x, brownen);
  yield* setLevel([x], 0.2);
}

function whiten(x, seed) {
  for (let i = 0; i < x.length; i++) {
    seed = scramble(seed);
    x[i] = seed * NOISE;
  }
}

/** Paul Kellet's filter: a handful of one-poles that add up to -3 dB per octave. */
function pinken(x, s) {
  let [a, b, c, d, e, f] = s;
  for (let i = 0; i < x.length; i++) {
    const w = x[i];
    a = 0.99886 * a + w * 0.0555179;
    b = 0.99332 * b + w * 0.0750759;
    c = 0.969 * c + w * 0.153852;
    d = 0.8665 * d + w * 0.3104856;
    e = 0.55 * e + w * 0.5329522;
    f = -0.7616 * f - w * 0.016898;
    x[i] = a + b + c + d + e + f + w * 0.5362;
  }
  s.set([a, b, c, d, e, f]);
}

/** Integrated noise, minus the slow part that would only move the speaker cone. */
function brownen(x, s) {
  let [y, slow] = s;
  for (let i = 0; i < x.length; i++) {
    y = 0.9985 * y + x[i] * 0.05;
    slow += (y - slow) * 0.0015;
    x[i] = y - slow;
  }
  s.set([y, slow]);
}

/** A filter for seamless() that adds what a hollow body does to the sound inside it: a few resonances, [frequency, decay time, gain]. */
export function hollow(rate, dry, modes) {
  const cells = modes.map(([f, decay, gain]) => {
    const keep = Math.exp(-1 / (decay * rate));
    return { a: 2 * keep * Math.cos((TAU * f) / rate), b: -keep * keep, gain: gain * (1 - keep) };
  });
  return (x, s) => {
    const wet = new Float32Array(x.length);
    cells.forEach(({ a, b, gain }, k) => {
      let y1 = s[2 * k],
        y2 = s[2 * k + 1];
      for (let i = 0; i < x.length; i++) {
        const y = x[i] + a * y1 + b * y2;
        y2 = y1;
        y1 = y;
        wet[i] += y * gain;
      }
      s[2 * k] = y1;
      s[2 * k + 1] = y2;
    });
    for (let i = 0; i < x.length; i++) x[i] = x[i] * dry + wet[i];
  };
}

/** Scales channels together to a given RMS level. */
export function* setLevel(channels, rms) {
  const blocks = channels.flatMap((x) => Array.from({ length: Math.ceil(x.length / CHUNK) }, (_, i) => x.subarray(i * CHUNK, (i + 1) * CHUNK)));
  let sum = 1e-30,
    n = 0;
  for (const x of blocks) {
    sum += energy(x);
    n += x.length;
    yield;
  }
  const k = rms / Math.sqrt(sum / n);
  for (const x of blocks) {
    scale(x, k);
    yield;
  }
}

// ---- rooms ------------------------------------------------------------------------------------------------------------

/** One ear of a short cloud of reflections that swells before it fades. It takes the beginning off everything that enters the hall. */
export function* diffusion(x, rate, rand) {
  whiten(x, seedFrom(rand));
  yield;
  decay(x, rate, { bloom: 0.06, low: 1.4, mid: 1.2, high: 0.6 });
  scale(x, 1 / Math.sqrt(energy(x)));
}

/** One ear of a rooftop: open sky swallows nearly everything, what comes back are a few facades and a thin, dull tail. */
export function* rooftop(x, rate, rand) {
  whiten(x, seedFrom(rand));
  decay(x, rate, { bloom: 0.02, low: 0.8, mid: 0.6, high: 0.3 });
  scale(x, 0.5 / Math.sqrt(energy(x)));
  yield;
  for (let i = 0; i < 9; i++) {
    // walls 3 to 45 m away; every echo a little smeared, as window reveals and balconies do
    const at = 0.018 + 0.26 * ((i + rand()) / 9) ** 1.6;
    burst(x, rate, rand, { at, lo: 180, hi: 4200 - 9000 * at, decay: 0.0025 + 0.012 * at, gain: 0.055 * (0.018 / at) ** 0.55, attack: 0.0004 });
  }
  yield;
  scale(x, 1 / Math.sqrt(energy(x)));
}

/** Lets noise die away with a different reverberation time (to -60 dB) below 350 Hz, in the middle and above 3 kHz. */
function decay(x, rate, { bloom, low, mid, high }) {
  const a = 1 - Math.exp((-TAU * 350) / rate),
    b = 1 - Math.exp((-TAU * 3000) / rate),
    per = (t60) => Math.exp(-6.908 / (t60 * rate));
  const dl = per(low),
    dm = per(mid),
    dh = per(high),
    open = Math.exp(-1 / (bloom * rate)),
    close = 1 / (0.1 * x.length);
  let lp = 0,
    bp = 0,
    el = 1.5,
    em = 1,
    eh = 0.5,
    shut = 1;
  for (let i = 0; i < x.length; i++) {
    const w = x[i];
    lp += (w - lp) * a;
    bp += (w - bp) * b;
    el *= dl;
    em *= dm;
    eh *= dh;
    shut *= open;
    x[i] = (lp * el + (bp - lp) * em + (w - bp) * eh) * (1 - shut) * Math.min(1, (x.length - i) * close);
  }
}

// ---- timing -----------------------------------------------------------------------------------------------------------

/** Moments that know nothing of each other, `rate` a second on average: the timing of raindrops (a Poisson process). */
export class Poisson {
  constructor(rand) {
    this.rand = rand;
    this.at = 0;
    this.wait = -Math.log(1 - rand());
  }
  /** Calls fn(time) for every moment between the last call and `until`. The rate may be different every time. */
  run(now, until, rate, fn) {
    let t = Math.max(this.at, now),
      expected = (until - t) * rate || 0; // what a sleeping page has missed stays missed
    this.at = until;
    while (expected >= this.wait) {
      t += this.wait / rate;
      expected -= this.wait;
      fn(t);
      this.wait = -Math.log(1 - this.rand());
    }
    this.wait -= expected;
  }
}

// ---- Web Audio --------------------------------------------------------------------------------------------------------

/** Creates a node, sets its parameters, and connects it: node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: 900 }, dest). */
export function node(ctx, kind, params = {}, dest = null) {
  const made = ctx[`create${kind}`]();
  for (const [key, value] of Object.entries(params))
    if (made[key] instanceof AudioParam) made[key].value = value;
    else made[key] = value;
  if (dest) made.connect(dest);
  return made;
}

/** An AudioParam that is only ever asked to glide, never to jump. Changes too small to hear are skipped, and so is nonsense like NaN. */
export class Glide {
  constructor(param, seconds = 0.12, tolerance = 0.004) {
    this.param = param;
    this.seconds = seconds;
    this.tolerance = tolerance;
    this.value = param.value;
  }
  /** `seconds` is how long the glide takes to sound finished. */
  to(value, now, seconds = this.seconds) {
    if (!Number.isFinite(value) || value === this.value || Math.abs(value - this.value) < this.tolerance * Math.abs(this.value)) return;
    this.param.setTargetAtTime(value, now, seconds / 3);
    this.value = value;
  }
}

/** A gain that unplugs itself once it has faded to nothing, so that silent layers cost nothing. Connect to `.gain`. */
export class Fader {
  constructor(ctx, dest, gain = 0) {
    this.ctx = ctx;
    this.dest = dest;
    this.gain = node(ctx, 'Gain', { gain });
    this._level = new Glide(this.gain.gain, 0.3);
    this._plugged = false;
    this._quietAt = 0;
    if (gain > 0) this._plug(true);
  }
  level(value, seconds = this._level.seconds) {
    const now = this.ctx.currentTime;
    if (value > 0) this._plug(true);
    else if (this._level.value > 0) this._quietAt = now + seconds * 4;
    this._level.to(value, now, seconds);
  }
  /** The engine calls this every frame. */
  tick(now) {
    if (this._plugged && this._level.value === 0 && now > this._quietAt) this._plug(false);
  }
  _plug(on) {
    if (on === this._plugged) return;
    if (on) this.gain.connect(this.dest);
    else this.gain.disconnect();
    this._plugged = on;
  }
}

/** A buffer playing for ever. */
export class Loop extends Fader {
  constructor(ctx, buffer, dest, { gain = 1, rate = 1, offset = 0 } = {}) {
    super(ctx, dest, gain);
    this.src = node(ctx, 'BufferSource', { buffer, loop: true, playbackRate: rate }, this.gain);
    this.src.start(0, offset % buffer.duration);
    this._rate = new Glide(this.src.playbackRate, 0.3, 0.0005);
  }
  rate(value, seconds) {
    this._rate.to(value, this.ctx.currentTime, seconds);
  }
  stop(seconds = 0.3) {
    this.level(0, seconds);
    this.src.stop(this.ctx.currentTime + seconds * 4);
    this.stopped = true;
  }
}

/**
 * A fixed set of reusable gain nodes for one-shots, so that a shower of short sounds leaves nothing behind but its sources. Seats
 * nobody sits on are unplugged. When all are taken the new sound is skipped: in a mix this dense nobody misses one drop.
 */
export class Voices {
  constructor(ctx, dest, size) {
    this.ctx = ctx;
    this.dest = dest;
    this.seats = Array.from({ length: size }, () => ({ gain: node(ctx, 'Gain'), free: 0, taken: 0 }));
  }
  /** at: context time, 0 for now. Returns whether the sound found a seat. */
  play(buffer, { at = 0, gain = 1, rate = 1 } = {}) {
    const when = Math.max(at, this.ctx.currentTime),
      seat = this.seats.find((v) => v.free <= when);
    if (!seat || !(gain > 0)) return false;
    if (!seat.taken++) seat.gain.connect(this.dest);
    seat.free = when + buffer.duration / rate + 0.01;
    seat.gain.gain.setValueAtTime(gain, when); // the seat is silent here, so this jump cannot click
    const src = node(this.ctx, 'BufferSource', { buffer, playbackRate: rate }, seat.gain);
    src.onended = () => {
      src.disconnect();
      if (!--seat.taken) seat.gain.disconnect();
    };
    src.start(when);
    return true;
  }
}

/**
 * Eight places around the head. Each gives a mono sound what two ears use to tell where it is: at the far ear it is later, quieter
 * and duller. One-shots take the nearest place, so dozens of drops share a handful of nodes.
 */
export class Surround {
  constructor(ctx, dest, voices = 4) {
    this.places = Array.from({ length: 8 }, (_, i) => {
      const side = Math.sin(((i + 0.5) * TAU) / 8),
        off = Math.abs(side),
        near = side > 0 ? 1 : 0,
        ears = ctx.createChannelMerger(2);
      ears.connect(dest);
      const late = node(ctx, 'Delay', { delayTime: 0.00066 * off }),
        shadow = node(ctx, 'BiquadFilter', { type: 'highshelf', frequency: 1500, gain: -13 * off });
      const input = node(ctx, 'Gain', { gain: 1 - 0.2 * off });
      input.connect(ears, 0, near);
      input
        .connect(late)
        .connect(shadow)
        .connect(ears, 0, 1 - near);
      return new Voices(ctx, input, voices);
    });
  }
  /** azimuth in radians: 0 ahead, positive to the right. */
  play(buffer, azimuth, options) {
    const turn = (((azimuth / TAU) % 1) + 1) % 1;
    return this.places[Math.floor(turn * 8) % 8].play(buffer, options);
  }
}

/**
 * A long, soft hall: a diffuser in front of four stereo echoes that feed each other through a matrix (Householder) which neither adds
 * nor loses energy, so only the damping decides how it fades: 4.6 s below, 1.5 s above 2 kHz. It sounds like a convolution with the
 * recording of a hall at a fifth of the cost. `diffuser` is a buffer from diffusion(). Returns the node to send into.
 */
export function hall(ctx, diffuser, dest) {
  const input = node(ctx, 'BiquadFilter', { type: 'highpass', frequency: 140, Q: 0 }); // the lowest notes would ring on single modes
  const cloud = node(ctx, 'Convolver', { normalize: false }),
    level = node(ctx, 'Gain', { gain: 0.62 }, dest); // noise leaves as loud as it entered
  const mix = node(ctx, 'Gain', { gain: -2 / 4 });
  cloud.buffer = diffuser;
  input.connect(cloud).connect(node(ctx, 'Gain', { gain: 0.7 }, level)); // the first reflections, before the echoes come round
  [0.1511, 0.1873, 0.2269, 0.2683].forEach((seconds, i) => {
    const line = node(ctx, 'Delay', { delayTime: seconds }),
      keep = node(ctx, 'Gain', { gain: 10 ** ((-3 * seconds) / 4.6) }, level);
    const damp = node(ctx, 'BiquadFilter', { type: 'highshelf', frequency: 2000, gain: -60 * seconds * (1 / 1.5 - 1 / 4.6) }, keep);
    if (i === 0) crossEars(ctx, line, damp);
    else line.connect(damp); // one echo changes sides, or the ears would sit in two separate halls
    for (const from of [cloud, mix, keep]) from.connect(line);
    keep.connect(mix);
  });
  return input;
}

function crossEars(ctx, from, to) {
  const ears = ctx.createChannelSplitter(2),
    crossed = ctx.createChannelMerger(2);
  from.connect(ears);
  ears.connect(crossed, 0, 1);
  ears.connect(crossed, 1, 0);
  crossed.connect(to);
}
