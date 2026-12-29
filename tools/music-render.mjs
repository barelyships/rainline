// Renders music and foley to WAV files, faster than real time and without speakers, using the real engine in headless Chromium.
//
//   node tools/music-render.mjs                     lists the scenes
//   node tools/music-render.mjs city3 tether        renders some of them (or `all`) into shots/audio
//     --out DIR --seconds N --rate 44100            another place, length, sample rate; volumes are the defaults a new player gets
//     --solo pad,bass                               only these channels of the music's mixing desk
//     --rain                                        with the whole weather around it; otherwise only music and foley are built
//     --notes                                       also writes NAME.json: every note the music played, [seconds, player, midi, gain, until]
//
// It also reports what the sound costs: baking time, longest pause, memory, load on the audio thread, and how many voices sounded.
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

// The next three functions run inside the page, where `game` is the bundle of ENTRY.

/** state(t): what main.js would pass to the engine, by second.   events: [second, name, payload]   sliders: volumes that differ. */
function buildScenes() {
  const ramp = (t, from, to) => {
    const k = Math.min(1, Math.max(0, (t - from) / (to - from)));
    return k * k * (3 - 2 * k);
  };
  const run = (speed, extra = {}) => ({ speed, flow: speed / 10, vel: { x: 0, y: 0, z: -speed }, ...extra });
  const every = (gap, count, event, payload, from = 0.5) => Array.from({ length: count }, (_, i) => [from + i * gap, event, payload(i)]);
  const strides = (from, count, surf, speed = 8.8, gap = 0.29) =>
    every(gap, count, 'step', (i) => ({ foot: i % 2 ? 1 : -1, surf, speed, ...here }), from);

  const here = { x: 0, y: 50, z: 0 },
    foley = { sliders: { music: 0 } },
    spire = [0.1, 'objective', { id: 'spire', text: '' }];
  const city = (lanterns, about) => ({ about, seconds: 60, state: (t) => ({ lanterns, player: run(8.8 * ramp(t, 20, 30)) }) });
  const lit = (count, about) => ({
    about,
    seconds: 45,
    state: (t) => ({ lanterns: t < 12 ? count - 1 : count }),
    events: [
      [12, 'lantern', { id: 'saltmarket', count, ...here, color: 0 }],
      [17, 'say', { text: '', dur: 4 }],
    ],
  });

  const surfaces = ['concrete', 'membrane', 'metal', 'grate', 'wood', 'glass', 'tile', 'foliage', 'cloth', 'gravel', 'water'];
  const moves = [
    ['jump', { kind: 'ground', speed: 8 }],
    ['jump', { kind: 'wall', speed: 8 }],
    ['land', { impact: 4, surf: 'concrete' }],
    ['land', { impact: 9, surf: 'concrete' }],
    ['land', { impact: 16, hard: true, surf: 'concrete' }],
    ['roll', { speed: 8 }],
    ['vault', { kind: 'over', height: 1, side: 1 }],
    ['climb', { surf: 'concrete' }],
    ['mantle', { height: 1.5 }],
    ['wallrun', { side: -1, surf: 'concrete' }],
    ['wallstep', { side: -1, foot: 1, surf: 'concrete' }],
    ['slide', { on: true, surf: 'membrane' }],
  ];
  const swings = [
    [0.5, 2],
    [2.9, 4.4],
    [5.2, 6.7],
  ];

  return {
    title: { about: 'title screen: the first half of the theme, twice', seconds: 80, state: () => ({ title: true }) },
    city0: city(0, 'no lantern: drone and piano. The player starts running after 20 s'),
    city1: city(1, 'one lantern: plus pad'),
    city2: city(2, 'two: plus bass and pulse'),
    city3: city(3, 'three: plus kalimba, which follows the running'),
    city4: city(4, 'four: plus choir'),
    city5: city(5, 'five: plus drops and cello'),
    night: { about: 'deep night, four lanterns', seconds: 60, state: () => ({ lanterns: 4, night: 0.55 }) },
    long: {
      about: 'ten minutes at five lanterns, running now and then',
      seconds: 600,
      state: (t) => ({ lanterns: 5, player: run(8.8 * ramp(Math.sin(t / 11), -0.2, 0.4)) }),
    },
    lantern2: lit(2, 'lighting the second lantern, somebody speaks'),
    lantern5: lit(5, 'lighting the last lantern'),
    thunder: {
      about: 'stepping back for a near strike',
      seconds: 30,
      state: () => ({ lanterns: 3 }),
      events: [[14, 'lightning', { az: 0, dist: 300, power: 1.2, delay: 0.9 }]],
    },
    climb: {
      about: 'up the Spire in a minute and a half',
      seconds: 100,
      events: [spire],
      state: (t) => ({ lanterns: 5, height: 50 + 240 * Math.min(1, t / 92), player: run(6) }),
    },
    ending: {
      about: 'the last stretch, the clouds, and the theme',
      seconds: 130,
      state: (t) => ({ lanterns: 5, height: 200 + 100 * ramp(t, 0, 24), above: ramp(t, 14, 26), player: run(t < 26 ? 6 : 0) }),
      events: [spire, ...['cloud', 'above', 'arrive', 'done'].map((phase, i) => [[12, 24, 60, 92][i], 'ending', { phase }])],
    },
    fall: {
      about: 'into the clouds, out of them again, and back',
      seconds: 60,
      events: [spire, [8, 'ending', { phase: 'cloud' }], [40, 'ending', { phase: 'cloud' }]],
      state: (t) => ({ lanterns: 5, height: 210 + 40 * (ramp(t, 0, 8) - 3 * ramp(t, 16, 19) + 3 * ramp(t, 22, 40)), player: run(7) }),
    },
    after: {
      about: 'back down in the city once the story is over: the cello and the whole theme, slowly',
      seconds: 210,
      state: () => ({ lanterns: 5 }),
      events: [[0.2, 'ending', { phase: 'done' }]],
    },

    steps: {
      about: 'four slow and four fast steps on every surface, two seconds each',
      seconds: 23,
      ...foley,
      events: surfaces.flatMap((surf, k) => [...strides(0.2 + 2 * k, 4, surf, 3, 0.24), ...strides(1.16 + 2 * k, 4, surf, 9.5, 0.24)]),
    },
    moves: {
      about: 'every move once, one and a half seconds each',
      seconds: 20,
      ...foley,
      events: [...moves.map(([event, payload], k) => [0.3 + 1.5 * k, event, payload]), [17.5, 'slide', { on: false, surf: 'membrane' }]],
      state: (t) => ({ player: t > 16.8 && t < 17.5 ? run(9 - 5 * (t - 16.8), { state: 'slide' }) : run(6) }),
    },
    tether: {
      about: 'three swings in a row, landing, recharging, an empty glove, a miss',
      seconds: 14,
      ...foley,
      events: [
        ...swings.flatMap(([on, off]) => [
          [on, 'tether-fire', { ...here, hit: true }],
          [on + 0.05, 'tether-on', here],
          [off, 'tether-off', { reason: 'release', speed: 18 }],
        ]),
        [0.1, 'charges', { n: 1, max: 3 }],
        [8.2, 'land', { impact: 8, surf: 'membrane', ...here }],
        [9, 'charges', { n: 3, max: 3 }],
        [10.3, 'tether-empty', {}],
        [11.3, 'tether-fire', { ...here, hit: false }],
      ],
      state(t) {
        const [on, off] = swings.find((swing) => t > swing[0] + 0.05 && t < swing[1]) ?? [];
        return {
          player: on
            ? run(8 + 9 * Math.sin((2 * (t - on)) / (off - on)), { state: 'air', tether: { on: true, t: t - on } })
            : run(8, { state: 'air' }),
        };
      },
    },
    rides: {
      about: 'a zipline, an updraft, a springboard',
      seconds: 14,
      ...foley,
      events: [
        [0.5, 'zip', { on: true, speed: 8 }],
        [5, 'zip', { on: false, speed: 19 }],
        [6.5, 'updraft', { on: true, v: 14 }],
        [9, 'updraft', { on: false, v: 14 }],
        [11.5, 'jump', { kind: 'spring', speed: 5 }],
      ],
      state: (t) => ({
        player: t > 0.5 && t < 5 ? run(8 + 11 * ramp(t, 0.5, 4), { state: 'zip' }) : { vel: { x: 0, y: t > 6.5 && t < 9 ? 14 : 0, z: 0 } },
      }),
    },
    things: {
      about: 'a lantern being lit, a note, a respawn',
      seconds: 14,
      ...foley,
      events: [
        [0.5, 'lantern', { count: 1, ...here }],
        [7, 'note', { id: 's1' }],
        [9.5, 'respawn', here],
      ],
    },
    menus: {
      about: 'hover, click, open, close; then the swift: near, flying past, landing, far away',
      seconds: 16,
      ...foley,
      events: [
        ...every(0.5, 5, 'ui', () => ({ kind: 'hover' })),
        ...every(0.6, 3, 'ui', () => ({ kind: 'click' }), 3.2),
        [5.2, 'ui', { kind: 'open' }],
        [6, 'ui', { kind: 'close' }],
        ...every(1, 3, 'swift', () => ({ kind: 'chirp', x: 1, y: 51, z: -4 }), 7),
        ...every(0.45, 7, 'swift', (i) => ({ kind: 'flap', x: -9 + 3 * i, y: 53, z: -5 }), 10),
        [13.4, 'swift', { kind: 'land', x: 9, y: 52, z: -5 }],
        [14, 'swift', { kind: 'chirp', x: 25, y: 60, z: -30 }],
      ],
    },
    play: {
      about: 'an ordinary run at three lanterns: jump, slide, swing, roll, wall',
      seconds: 24,
      events: [
        ...strides(1, 12, 'concrete'),
        ...strides(4.48, 12, 'membrane'),
        [8, 'jump', { kind: 'ground', speed: 8.8 }],
        [8.8, 'land', { impact: 6, surf: 'metal' }],
        [9, 'slide', { on: true, surf: 'metal' }],
        [10, 'slide', { on: false, surf: 'metal' }],
        ...strides(10.3, 8, 'metal'),
        [12.7, 'jump', { kind: 'ground', speed: 8.8 }],
        [13, 'tether-fire', { hit: true }],
        [13.05, 'tether-on', here],
        [14.3, 'tether-off', { reason: 'release', speed: 19 }],
        [15.6, 'land', { impact: 11, rolled: true, surf: 'membrane' }],
        [15.6, 'roll', { speed: 10 }],
        ...strides(16.5, 8, 'membrane'),
        [19, 'wallrun', { side: 1, surf: 'concrete' }],
        ...every(0.24, 5, 'wallstep', (i) => ({ side: 1, foot: i % 2 ? 1 : -1, surf: 'concrete' }), 19.1),
        [20.4, 'jump', { kind: 'wall', speed: 8 }],
        [21.3, 'land', { impact: 5, surf: 'wood' }],
        ...strides(21.6, 6, 'wood'),
      ],
      state(t) {
        const swinging = { state: 'air', tether: { on: true, t: t - 13 } };
        return { lanterns: 3, player: t > 13.05 && t < 14.3 ? run(8 + 9 * (t - 13), swinging) : run(8.8, t > 9 && t < 10 ? { state: 'slide' } : {}) };
      },
    },
  };
}

async function renderInPage({ name, seconds, rate, solo, wantNotes, parts }) {
  const { Audio, Bus, Settings, Weather } = globalThis.game,
    scene = globalThis.buildScenes()[name],
    length = seconds ?? scene.seconds;
  const ctx = new OfflineAudioContext(2, Math.ceil(length * rate), rate),
    bus = new Bus(),
    weather = new Weather(bus);
  const audio = new Audio(bus, new Settings(scene.sliders), { context: ctx, parts });
  weather.set('steady', 0);

  // meter the baking: every buffer that is made, and every stretch of work between two breaths
  const cost = { bytes: 0, busy: 0, longest: 0 },
    createBuffer = ctx.createBuffer.bind(ctx),
    breathe = audio.breathe.bind(audio);
  ctx.createBuffer = (channels, frames, r) => {
    cost.bytes += channels * frames * 4;
    return createBuffer(channels, frames, r);
  };
  let since = performance.now();
  audio.breathe = async () => {
    const ms = performance.now() - since;
    cost.busy += ms;
    cost.longest = Math.max(cost.longest, ms);
    await breathe();
    since = performance.now();
  };
  await audio.start();
  await audio.ready;

  // count the voices: whatever starts has to end, or a long evening would fill the audio thread
  const voices = { started: 0, live: 0, most: 0 },
    createSource = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const src = createSource();
    voices.started++;
    voices.most = Math.max(voices.most, ++voices.live);
    src.addEventListener('ended', () => {
      voices.live--;
    });
    return src;
  };

  const { music } = audio,
    played = [];
  if (solo) for (const [channel, { input }] of Object.entries(music.desk)) if (!solo.split(',').includes(channel)) input.disconnect();
  const listen = (player, sampler, method) => {
    const play = sampler[method],
      round = (x) => Number(x.toFixed(3));
    sampler[method] = function record(note, when, how) {
      const entry = [round(when), player, note, round(how?.gain ?? 1)],
        voice = play.call(this, note, when, how),
        stop = voice?.stop;
      if (stop)
        voice.stop = (end, fade) => {
          entry.push(round(end));
          stop(end, fade);
        };
      played.push(entry);
      return voice;
    };
  };
  if (wantNotes) {
    for (const player of ['piano', 'kalimba', 'pulse', 'harp', 'glass']) listen(player, music[player], 'strike');
    for (const [player, { sampler }] of Object.entries(music.held)) listen(player, sampler, 'hold');
  }

  // The offline context stops at every frame of an imaginary game; the game updates the sound and lets it run on.
  const queue = [...(scene.events ?? [])].sort((a, b) => a[0] - b[0]),
    dt = 1 / 60;
  const still = {
    pos: { x: 0, y: 50, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    speed: 0,
    flow: 0,
    yaw: 0,
    state: 'ground',
    surf: 'membrane',
    grounded: true,
    tether: { on: false },
  };
  let t = 0;
  const frame = () => {
    while (queue.length && queue[0][0] <= t) {
      const [, event, payload] = queue.shift();
      bus.emit(event, payload);
    }
    weather.update(dt);
    const state = scene.state?.(t) ?? {},
      player = { ...still, ...state.player };
    audio.update(dt, {
      weather,
      cover: 0,
      height: 50,
      lanterns: 0,
      above: 0,
      underwater: 0,
      night: 0,
      paused: false,
      title: false,
      ending: null,
      ...state,
      player,
    });
    t += dt;
    if (t < length - dt) ctx.suspend(t).then(frame);
    ctx.resume();
  };
  ctx.suspend(0).then(frame);
  const began = performance.now();
  globalThis.sound = await ctx.startRendering();
  cost.load = (performance.now() - began) / 1000 / length;
  return { cost, voices, played, frames: globalThis.sound.length };
}

/** 24 bit PCM of a stretch of the rendered sound, as text: long recordings are fetched piece by piece. */
function fetchFromPage({ from, count }) {
  const ears = [0, 1].map((c) => globalThis.sound.getChannelData(c)),
    end = Math.min(ears[0].length, from + count);
  const bytes = new Uint8Array((end - from) * 6);
  for (let i = from, o = 0; i < end; i++) {
    for (const x of ears) {
      const v = Math.round(Math.max(-1, Math.min(1, x[i])) * 8388607);
      bytes[o++] = v & 255;
      bytes[o++] = (v >> 8) & 255;
      bytes[o++] = (v >> 16) & 255;
    }
  }
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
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
const { entryPoints, ...options } = esbuildOptions();
const bundle = await esbuild.build({ ...options, format: 'iife', globalName: 'game', stdin: { contents: ENTRY, resolveDir: at() } });
const chromium = await browser();
try {
  const page = await chromium.newPage();
  page.on('console', (m) => console.log(`  [page] ${m.text()}`));
  page.on('pageerror', (e) => console.log(`  [page error] ${e.message}`));
  await page.addScriptTag({ content: `${bundle.outputFiles[0].text}\nglobalThis.buildScenes = ${buildScenes};` });
  const known = await page.evaluate(() => Object.fromEntries(Object.entries(globalThis.buildScenes()).map(([name, { about }]) => [name, about])));
  const names = a._.includes('all') ? Object.keys(known) : a._;
  if (!names.length) for (const [name, about] of Object.entries(known)) console.log(`${name.padEnd(12)}${about}`);
  await mkdir(out, { recursive: true });
  for (const name of names) {
    if (!known[name]) throw new Error(`No scene called "${name}". Known: ${Object.keys(known).join(', ')}`);
    const order = {
      name,
      rate,
      solo: a.solo,
      wantNotes: a.notes,
      seconds: a.seconds && Number(a.seconds),
      parts: a.rain ? undefined : ['foley', 'music'],
    };
    const { cost, voices, played, frames } = await page.evaluate(renderInPage, order),
      pieces = [];
    for (let from = 0, count = 10 * rate; from < frames; from += count)
      pieces.push(Buffer.from(await page.evaluate(fetchFromPage, { from, count }), 'base64'));
    const file = path.join(out, `${name}${a.solo ? `-${a.solo.replaceAll(',', '+')}` : ''}`);
    await writeFile(`${file}.wav`, wav24(Buffer.concat(pieces), rate));
    if (a.notes) await writeFile(`${file}.json`, JSON.stringify(played));
    console.log(
      `${file}.wav   baking ${cost.busy.toFixed(0)} ms, longest block ${cost.longest.toFixed(1)} ms, buffers ${(cost.bytes / 1e6).toFixed(1)} MB, ` +
        `audio thread ${(cost.load * 100).toFixed(1)} %, ${voices.started} voices, ${voices.most} at once, ${voices.live} left at the end`,
    );
  }
} finally {
  await chromium.close();
}
