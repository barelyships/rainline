// Renders the game's sound to WAV files, faster than real time and without speakers, using the real modules in headless Chromium.
//
//   node tools/audio-render.mjs steady storm        named scenarios (no name: list them)
//   node tools/audio-render.mjs all --out DIR       everything, default DIR is shots/audio
//     --seconds N     another length               --music 0.7 --sfx 0.8 --rain 0.9 --master 0.9     volume sliders
//     --parts rain,wind  which parts of the engine to build; default is the weather, and everything for the tour
//     --solo rain.near   one layer on its own (part.layer, comma separated), for looking at it closely
//     --rate 44100       another sample rate
//
// Besides the files it reports what the sound costs: baking time, longest pause, memory, and the load on the audio thread.
import * as esbuild from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { args, at, browser, esbuildOptions } from './lib.mjs';

const ENTRY = `
  export { Audio } from './src/audio/index.js';
  export { Bus } from './src/core/events.js';
  export { Settings } from './src/core/settings.js';
  export { Weather } from './src/game/weather.js';
`;

/** Runs inside the page. `game` is the bundle of ENTRY. Without a name it only lists the scenarios. */
async function renderInPage({ name, seconds, rate, volumes, parts, solo }) {
  const { Audio, Bus, Settings, Weather } = globalThis.game;
  const ramp = (t, from, to) => {
    const k = Math.min(1, Math.max(0, (t - from) / (to - from)));
    return k * k * (3 - 2 * k);
  };
  const run = (speed, extra = {}) => ({ speed, vel: { x: 0, y: 0, z: -speed }, ...extra });

  // weather: [second, preset, seconds to get there]   state: what main.js would pass, by time   events: [second, name, payload]
  const SCENARIOS = {
    steady: { about: 'the default: standing on a roof in steady rain', seconds: 40 },
    drizzle: { about: 'single drops and air', seconds: 40, weather: [[0, 'drizzle', 0]] },
    mist: { about: 'almost no rain, dripping edges', seconds: 40, weather: [[0, 'mist', 0]] },
    downpour: { about: 'deep and enveloping', seconds: 40, weather: [[0, 'downpour', 0]] },
    storm: {
      about: 'downpour, gusts, a far, a middle and a near strike',
      seconds: 60,
      weather: [[0, 'storm', 0]],
      bolts: [
        [4, 0.9, 1500, 0.6],
        [22, 1, 750, 3.6],
        [38, 1.2, 180, 5.2],
      ],
    },
    hail: {
      about: 'hail in light rain, close hits around the player',
      seconds: 40,
      weather: [[0, 'hail', 0]],
      events: Array.from({ length: 90 }, (_, i) => [
        2 + i * 0.4 + (i % 7) * 0.05,
        'hail-hit',
        {
          x: Math.sin(i * 2.4) * (1 + (i % 5)),
          y: 50,
          z: Math.cos(i * 2.4) * (1 + (i % 5)),
          surf: ['concrete', 'metal', 'membrane', 'glass'][i % 4],
          near: 1 - (i % 5) / 5,
        },
      ]),
    },
    'hail-cover': { about: 'hail drumming on the roof above', seconds: 30, weather: [[0, 'hail', 0]], state: () => ({ cover: 1 }) },
    cover: { about: 'steady rain on the roof above', seconds: 40, state: () => ({ cover: 1 }) },
    'cover-downpour': { about: 'downpour on the roof above', seconds: 30, weather: [[0, 'downpour', 0]], state: () => ({ cover: 1 }) },
    doorway: { about: 'walking under a roof and out again', seconds: 40, state: (t) => ({ cover: ramp(t, 9, 11) - ramp(t, 27, 29) }) },
    wind: {
      about: 'a high exposed place, then running and falling fast',
      seconds: 40,
      state: (t) => ({ height: 190, player: run(26 * ramp(t, 14, 24) * (1 - ramp(t, 32, 34)), { yaw: 0.8 * Math.sin(t * 1.4) * ramp(t, 14, 24) }) }),
    },
    splash: {
      about: 'falling into the water and waking up on a roof',
      seconds: 20,
      events: [
        [4, 'splash', { x: 0, z: 0, speed: 24 }],
        [8, 'respawn', { x: 0, y: 40, z: 0 }],
      ],
      state: (t) => ({
        height: t < 4 ? 40 * (1 - ramp(t, 1.5, 4.2)) : t < 8 ? 0 : 40,
        underwater: ramp(t, 4, 4.4) - ramp(t, 7.8, 8.6),
        player: run(t < 4 ? 24 * ramp(t, 1.5, 4) : 0),
      }),
    },
    above: { about: 'climbing out of the rain', seconds: 70, state: (t) => ({ above: ramp(t, 8, 50), height: 200 + 90 * ramp(t, 0, 50) }) },
    pause: { about: 'the pause menu and back', seconds: 20, state: (t) => ({ paused: t > 7 && t < 13, frozen: t > 7 && t < 13 }) },
    shower: { about: 'every intensity from nothing to storm and back', seconds: 60, sweep: (t) => 1.25 * Math.sin((Math.PI * t) / 60) },
    tour: {
      about: 'a minute of play: run, cover, downpour, thunder, a fall, hail, and up above the clouds',
      seconds: 60,
      sliders: { music: 0.7 },
      parts: ['rain', 'hail', 'thunder', 'wind', 'water', 'music', 'foley'],
      weather: [
        [14, 'downpour', 5],
        [20, 'storm', 4],
        [33, 'hail', 4],
        [42, 'steady', 4],
      ],
      bolts: [[23, 1, 420, 0.9]],
      events: [
        [2, 'step', { foot: 1, surf: 'concrete', speed: 6, x: 0, y: 50, z: 0 }],
        [29, 'splash', { x: 0, z: 0, speed: 20 }],
        [32, 'respawn', { x: 0, y: 40, z: 0 }],
      ],
      state: (t) => ({
        cover: ramp(t, 8, 9) - ramp(t, 17, 18),
        underwater: ramp(t, 29, 29.4) - ramp(t, 31.8, 32.6),
        above: ramp(t, 46, 58),
        lanterns: Math.floor(t / 12),
        height: 50 + 200 * ramp(t, 44, 58),
        player: run(9 * (ramp(t, 1, 3) - ramp(t, 7, 9)) + 20 * (ramp(t, 25, 28) - ramp(t, 29, 29.1))),
      }),
    },
  };
  if (!name) return Object.fromEntries(Object.entries(SCENARIOS).map(([k, v]) => [k, v.about]));

  const scene = SCENARIOS[name],
    length = seconds ?? scene.seconds,
    ctx = new OfflineAudioContext(2, Math.ceil(length * rate), rate);
  const bus = new Bus(),
    weather = new Weather(bus),
    settings = new Settings({ master: 0.9, rain: 0.9, music: 0, sfx: 0.8, ...scene.sliders, ...volumes });
  weather.set('steady', 0);

  // meter the baking: every buffer that is made, and every stretch of work between two breaths
  const cost = { bytes: 0, busy: 0, longest: 0 },
    createBuffer = ctx.createBuffer.bind(ctx);
  ctx.createBuffer = (channels, frames, r) => {
    cost.bytes += channels * frames * 4;
    return createBuffer(channels, frames, r);
  };
  const audio = new Audio(bus, settings, { context: ctx, parts: parts ?? scene.parts ?? ['rain', 'hail', 'thunder', 'wind', 'water'] });
  const breathe = audio.breathe.bind(audio);
  let since = performance.now();
  const stretch = () => {
    const ms = performance.now() - since;
    cost.busy += ms;
    cost.longest = Math.max(cost.longest, ms);
  };
  audio.breathe = async () => {
    stretch();
    await breathe();
    since = performance.now();
  };
  await audio.start();
  await audio.ready;

  if (solo) {
    const wanted = new Set(solo.split(','));
    for (const part of ['rain', 'hail', 'thunder', 'wind', 'water']) {
      for (const [layer, node] of Object.entries(audio[part]?.layers ?? {}))
        if (!wanted.has(part) && !wanted.has(`${part}.${layer}`)) node.disconnect();
    }
  }

  // The offline context stops at every frame of an imaginary game; the game updates the sound and lets it run on.
  const queue = [
    ...(scene.weather ?? []).map(([t, preset, dur]) => [t, () => weather.set(preset, dur)]),
    ...(scene.bolts ?? []).map(([t, power, dist, az]) => [t, () => weather.strike(power, dist, az)]),
    ...(scene.events ?? []).map(([t, event, payload]) => [t, () => bus.emit(event, payload)]),
  ].sort((a, b) => a[0] - b[0]);
  const still = { pos: { x: 0, y: 50, z: 0 }, vel: { x: 0, y: 0, z: 0 }, speed: 0, yaw: 0, state: 'ground', surf: 'membrane', grounded: true };
  const dt = 1 / 60;
  let t = 0;
  const frame = () => {
    while (queue.length && queue[0][0] <= t) queue.shift()[1]();
    if (scene.bolts) weather.nextBolt = 1e9; // strikes come from the scenario, not from chance
    weather.update(dt);
    if (scene.sweep) weather.rain = scene.sweep(t);
    const state = scene.state?.(t) ?? {};
    audio.update(dt, {
      weather,
      cover: 0,
      height: 50,
      lanterns: 0,
      above: 0,
      underwater: 0,
      night: 0.3,
      ...state,
      player: { ...still, ...state.player },
    });
    t += dt;
    if (t < length - dt) ctx.suspend(t).then(frame);
    ctx.resume();
  };
  ctx.suspend(0).then(frame);
  const began = performance.now(),
    sound = await ctx.startRendering();
  cost.load = (performance.now() - began) / 1000 / length;

  const left = sound.getChannelData(0),
    right = sound.getChannelData(1),
    bytes = new Uint8Array(left.length * 6);
  for (let i = 0, o = 0; i < left.length; i++) {
    for (const x of [left[i], right[i]]) {
      const v = Math.round(Math.max(-1, Math.min(1, x)) * 8388607);
      bytes[o++] = v & 255;
      bytes[o++] = (v >> 8) & 255;
      bytes[o++] = (v >> 16) & 255;
    }
  }
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { cost, data: btoa(text) };
}

function wav24(pcm, rate) {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 6, 28);
  head.writeUInt16LE(6, 32);
  head.writeUInt16LE(24, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

const a = args(),
  rate = Number(a.rate ?? 48000),
  out = path.resolve(a.out ?? at('shots/audio'));
const volumes = Object.fromEntries(['master', 'rain', 'music', 'sfx'].filter((k) => a[k] !== undefined).map((k) => [k, Number(a[k])]));
const { entryPoints, ...options } = esbuildOptions();
const bundle = await esbuild.build({ ...options, format: 'iife', globalName: 'game', stdin: { contents: ENTRY, resolveDir: at() } });
const chromium = await browser();
try {
  const page = await chromium.newPage();
  page.on('console', (m) => console.log(`  [page] ${m.text()}`));
  page.on('pageerror', (e) => console.log(`  [page error] ${e.message}`));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const known = await page.evaluate(renderInPage, {});
  const names = a._.includes('all') ? Object.keys(known) : a._;
  if (!names.length) for (const [name, about] of Object.entries(known)) console.log(`${name.padEnd(16)}${about}`);
  await mkdir(out, { recursive: true });
  for (const name of names) {
    if (!known[name]) throw new Error(`No scenario called "${name}". Known: ${Object.keys(known).join(', ')}`);
    const { cost, data } = await page.evaluate(renderInPage, {
      name,
      rate,
      volumes,
      parts: a.parts?.split(','),
      solo: a.solo,
      seconds: a.seconds && Number(a.seconds),
    });
    const file = path.join(out, `${name}${a.solo ? '-' + a.solo.replaceAll(',', '+') : ''}.wav`);
    await writeFile(file, wav24(Buffer.from(data, 'base64'), rate));
    console.log(
      `${file}   baking ${cost.busy.toFixed(0)} ms, longest block ${cost.longest.toFixed(1)} ms, buffers ${(cost.bytes / 1e6).toFixed(1)} MB, audio thread ${(cost.load * 100).toFixed(1)} %`,
    );
  }
} finally {
  await chromium.close();
}
