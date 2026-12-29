// Films the game: a bot plays the real thing, every frame is rendered at leisure, and the sound is made by the game's own audio engine
// from what happened in the shot. That is how the clips for the README and for posts are made, on a machine without a graphics card.
//
//   node tools/film.mjs film.json --out DIR              renders every shot that is not there yet, then sound, then DIR/film.mp4
//   node tools/film.mjs film.json --out DIR --only 02    one shot
//   node tools/film.mjs film.json --out DIR --sound      only the sound and the final cut
//   node tools/film.mjs film.json --out DIR --peek 4     four small pictures of every shot, to judge the storyboard before spending hours on it
//   --shots 01,05                                         only these, without the cut: several of these can run side by side
//
// film.json: { fps, size: "1280x720", quality, shots: [...], end: { seconds } }     every shot has a name and seconds, and one of
//   { view | pos + look, drift: [right, up, forward] metres, fov }                    a slow camera move from a named view
//   { spawn | from: [x, y, z, yaw], line | path | points, skip, style, fov }          a run through the runner's eyes: stage directions from districts/lines.js,
//                                                                                    or a bot that finds its own way; skip = seconds before the camera rolls
//   { surf: name, at: 0..1, speed, swing, beat }                                       down a surf run, starting some way along it
//   { hold: [x, y, z, yaw], keys, pitch, turn }                                      somebody who holds the same keys the whole time: climbing, hopping, running up a cable
// plus optionally crown (seconds until a skyscraper's crown is switched on, by name: crownOf), weather, night 0..1, lit (number of burning lanterns), time (traffic clock), ignite (seconds until a lantern is lit).
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { args, at, browser, bundleHTML, esbuildOptions, serve } from './lib.mjs';

const a = args(),
  film = JSON.parse(await readFile(a._[0], 'utf8')),
  dir = path.resolve(a.out ?? 'shots/film'),
  fps = film.fps ?? 60,
  [W, H] = (film.size ?? '1280x720').split('x').map(Number);
await mkdir(dir, { recursive: true });
const exists = (f) =>
    access(f).then(
      () => true,
      () => false,
    ),
  file = (s, ext) => path.join(dir, `${s.name}.${ext}`);
const run = (cmd, argv, feed) =>
  new Promise((res, rej) => {
    const p = spawn(cmd, argv, { stdio: [feed ? 'pipe' : 'ignore', 'inherit', 'inherit'] });
    p.on('error', rej);
    p.on('exit', (c) => (c ? rej(new Error(`${cmd} failed`)) : res()));
    if (feed) feed(p.stdin);
  });

/** In the page: puts the game into the state a shot wants. */
function prepare(o) {
  const { game: g, kit, Autopilot, Runner, SurfBot, lines } = window.__rl,
    p = g.player,
    w = g.weather,
    d = g.director;
  g.cine = null;
  g.moments.reset();
  g.mode = 'play';
  g.ui.setMode('play');
  d.reset();
  w.auto = null;
  w.set(o.weather ?? 'steady', 0);
  w.nightTarget = o.night ?? 0.3;
  w.settle();
  g.trafficTime = o.time ?? 0;
  d.lanterns.forEach((l, i) => {
    if (i < (o.lit ?? 0)) Object.assign(l, { lit: true, t: 60, r: (o.lit ?? 0) >= 5 ? 900 : l.reach });
  });
  d._equip();
  d._gates();
  p.maxCharges = Math.max(p.maxCharges, o.charges ?? 1);
  p.charges = p.maxCharges;
  const s = o.spawn && kit.spawns.find((q) => q.id === o.spawn),
    from = s ? [...s.p, s.yaw] : o.from;
  if (from) p.teleport(...from);
  let bot = null;
  if (o.line) {
    const r = new Runner(p, lines[o.line], { turn: o.turn ?? 7 });
    bot = (dt) => r.step(dt);
  }
  const pts = o.line ? null : (o.points ?? (o.path && kit.paths[o.path]));
  if (pts) {
    const pilot = new Autopilot(p, g.world, kit, { style: o.style ?? 0.8, seed: o.seed ?? 1, maxTurn: o.maxTurn ?? 220 });
    pilot.follow(pts, { radius: o.radius ?? 3, timeout: 60 });
    bot = (dt) => pilot.step(dt);
  }
  if (o.surf) {
    const { pts } = kit.surfs.find((q) => q.name === o.surf),
      i = Math.floor((o.at ?? 0) * (pts.length - 3)),
      P = pts[i],
      Q = pts[i + 1],
      L = Math.hypot(Q[0] - P[0], Q[2] - P[2]),
      v = o.speed ?? 14;
    p.autoHop = true;
    p.teleport(P[0], P[1] + 0.7, P[2], Math.atan2(-(Q[0] - P[0]), -(Q[2] - P[2])));
    p.vel.x = ((Q[0] - P[0]) / L) * v;
    p.vel.z = ((Q[2] - P[2]) / L) * v;
    const r = new SurfBot(p, pts, { swing: o.swing ?? 0.4, beat: o.beat ?? 1.8 });
    r.i = i;
    let slid = false;
    bot = (dt) => {
      const q = r.step(dt);
      if (o.slideOut && r.done) {
        q.slide = true;
        q.slideHit = !slid;
        slid = true;
      }
      return q;
    };
  }
  if (o.hold) {
    p.autoHop = true;
    p.teleport(...o.hold);
    p.pitch = o.pitch ?? 0;
    let t = 0,
      was = false;
    bot = (dt) => {
      t += dt;
      const q = {
        mx: 0,
        mz: 0,
        jump: false,
        sprint: false,
        slide: false,
        tether: false,
        slideHit: false,
        tetherHit: false,
        ...o.keys,
        ...(o.later && t > o.later.after ? o.later.keys : {}),
      };
      if (o.aimZ != null) p.yaw = Math.atan2(-(o.aimX ?? 8), -(o.aimZ - p.pos.z));
      p.yaw += (o.turn ?? 0) * dt;
      q.jumpHit = q.jump && !was;
      was = q.jump;
      return q;
    };
  }
  g.crownsLit = o.crowns;
  d.crowns.forEach((c) => Object.assign(c, { lit: o.crowns !== false, on: o.crowns !== false, t: 9 }));
  if (o.crownOf)
    Object.assign(
      d.crowns.find((c) => c.name === o.crownOf),
      { lit: false, on: false, t: -1 },
    );
  const still = { mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
  bot ??= () => still;
  if (o.view || o.pos) {
    const v = o.view ? kit.marks[o.view] : { p: o.pos, look: o.look },
      f = [0, 1, 2].map((i) => v.look[i] - v.p[i]),
      l = Math.hypot(...f);
    f.forEach((_, i) => {
      f[i] /= l;
    });
    g.cine = {
      base: v.p,
      look: v.look,
      f,
      r: [-f[2], 0, f[0]],
      drift: o.drift ?? [0.5, 0.05, 0],
      pos: [...v.p],
      quat: [0, 0, 0, 1],
      fov: o.fov ?? 58,
      rush: 0,
    };
  }
  if (o.fov && !o.view && !o.pos) g.settings.fov = o.fov;
  if (o.path && !from) {
    const [P, Q] = kit.paths[o.path];
    p.teleport(...P, Math.atan2(P[0] - Q[0], P[2] - Q[2]));
  }
  for (let t = 0; t < (o.skip ?? 0); t += 1 / 60) g.advance(1 / 60, bot);
  const film = (window.__film = { o, bot, n: 0, log: [], events: [] });
  film.off = g.bus.on('*', (name, e) => film.events.push([film.n, name, JSON.parse(JSON.stringify(e ?? {}))]));
}
/** In the page: one frame. Returns it as a JPEG and remembers what the audio engine was told. */
function shoot(dt, total, draw = true) {
  const { game: g } = window.__rl,
    f = window.__film,
    c = g.cine,
    u = f.n / total;
  if (f.o.ignite != null && f.n === Math.round(f.o.ignite / dt)) g.director.light(g.director.lanterns.find((l) => !l.lit));
  if (f.o.crown != null && f.n === Math.round(f.o.crown / dt)) g.director._crown(g.director.crowns.find((q) => q.name === f.o.crownOf));
  const pace = g.advance(dt, f.bot);
  if (!draw) {
    f.n++;
    return '';
  }
  if (c) {
    const e = (u - 0.5) * 2;
    for (let i = 0; i < 3; i++) c.pos[i] = c.base[i] + (c.r[i] * c.drift[0] + (i === 1 ? c.drift[1] : 0) + c.f[i] * c.drift[2]) * e;
    const z = [0, 1, 2].map((i) => c.pos[i] - c.look[i]),
      l = Math.hypot(...z).toFixed(9),
      yaw = Math.atan2(z[0], z[2]),
      pitch = -Math.asin(z[1] / l),
      cy = Math.cos(yaw / 2),
      sy = Math.sin(yaw / 2),
      cp = Math.cos(pitch / 2),
      sp = Math.sin(pitch / 2);
    c.quat = [cy * sp, sy * cp, -sy * sp, cy * cp];
  }
  g.draw(dt * pace, dt);
  const s = g.heard,
    p = s.player,
    w = s.weather,
    num = (q) => Object.fromEntries(Object.entries(q).filter(([, v]) => ['number', 'string', 'boolean'].includes(typeof v)));
  f.log.push({
    ...num(s),
    vehicles: s.vehicles,
    weather: num(w),
    player: { ...num(p), surfing: p.surfing, pos: { ...p.pos }, vel: { ...p.vel }, wall: p.wall && { ...p.wall }, tether: num(p.tether) },
  });
  f.n++;
  return g.canvas.toDataURL('image/jpeg', 0.95).slice(23);
}

if (a.peek) {
  // the game runs in full, but only a few frames are drawn
  const s = await serve(await bundleHTML()),
    b = await browser(),
    page = await b.newPage({ viewport: { width: 640, height: 360 } }),
    n = Number(a.peek),
    list = film.shots.filter(
      (q) =>
        !a.shots ||
        String(a.shots)
          .split(',')
          .some((k) => q.name.startsWith(k)),
    );
  page.on('pageerror', (e) => console.log('[page error]', e.message));
  await page.goto(`${s.url}?manual=1&q=${a.q ?? 'medium'}`);
  await page.waitForFunction(() => window.__rl?.ready, null, { timeout: 600000 });
  await page.evaluate(`window.__shoot = ${shoot}`);
  for (const o of list) {
    const total = Math.round(o.seconds * fps);
    await page.evaluate(prepare, o);
    let done = 0;
    for (let k = 0; k < n; k++) {
      const at = Math.round(((k + 0.5) / n) * total);
      await page.evaluate(
        ([dt, steps, t]) => {
          for (let i = 0; i < steps; i++) window.__shoot(dt, t, false);
        },
        [1 / fps, at - done, total],
      );
      done = at + 1;
      await writeFile(
        path.join(dir, `${o.name}-${k}.jpg`),
        Buffer.from(await page.evaluate(([dt, t]) => window.__shoot(dt, t), [1 / fps, total]), 'base64'),
      );
    }
    console.log(
      o.name,
      await page.evaluate(() => {
        const p = window.__rl.game.player;
        return `${p.state} at ${[p.pos.x, p.pos.y, p.pos.z].map((v) => v.toFixed(0)).join(' ')}, ${p.speed.toFixed(0)} m/s`;
      }),
    );
  }
  await b.close();
  s.close();
  process.exit(0);
}
const todo = [];
for (const s of film.shots)
  if (
    !a.sound &&
    (!a.only || s.name.startsWith(a.only)) &&
    (!a.shots ||
      String(a.shots)
        .split(',')
        .some((k) => s.name.startsWith(k))) &&
    (a.only || !(await exists(file(s, 'json'))))
  )
    todo.push(s);
if (todo.length) {
  const s = await serve(await bundleHTML()),
    b = await browser(),
    page = await b.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.log('[page error]', e.message));
  await page.goto(`${s.url}?manual=1&q=${film.quality ?? 'high'}${film.only ? '&only=' + film.only : ''}`);
  await page.waitForFunction(() => window.__rl?.ready, null, { timeout: 600000 });
  await page.evaluate(`window.__shoot = ${shoot}`);
  console.log('the city stands');
  for (const o of todo) {
    const total = Math.round(o.seconds * fps),
      t0 = Date.now();
    await page.evaluate(prepare, o);
    await run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-c:v',
        'mjpeg',
        '-r',
        String(fps),
        '-i',
        '-',
        '-c:v',
        'libx264',
        '-crf',
        '15',
        '-preset',
        'medium',
        '-pix_fmt',
        'yuv420p',
        file(o, 'mp4'),
      ],
      async (pipe) => {
        for (let i = 0; i < total; i++) {
          const jpg = Buffer.from(await page.evaluate(([dt, n]) => window.__shoot(dt, n), [1 / fps, total]), 'base64');
          if (!pipe.write(jpg)) await new Promise((r) => pipe.once('drain', r));
          if (i % 30 === 29) console.log(`${o.name}: ${i + 1}/${total}, ${((Date.now() - t0) / (i + 1) / 1000).toFixed(2)} s per frame`);
        }
        pipe.end();
      },
    );
    await writeFile(
      file(o, 'json'),
      JSON.stringify(
        await page.evaluate(() => {
          window.__film.off();
          return { log: window.__film.log, events: window.__film.events };
        }),
      ),
    );
  }
  await b.close();
  s.close();
}
if (a.only || a.shots) process.exit(0);

// ---- sound: the recorded state of every frame, played back through the real engine -----------------------------------------------------------
const log = [],
  events = [];
for (const s of film.shots) {
  const q = JSON.parse(await readFile(file(s, 'json'), 'utf8')),
    n = log.length;
  log.push(...q.log);
  events.push(...q.events.map(([i, ...r]) => [i + n, ...r]));
}
const js = (
  await esbuild.build({
    ...esbuildOptions(),
    entryPoints: undefined,
    stdin: {
      contents:
        "export { Audio } from './src/audio/index.js'; export { Bus } from './src/core/events.js'; export { Settings } from './src/core/settings.js';",
      resolveDir: at('.'),
    },
    format: 'iife',
    globalName: 'game',
    outdir: undefined,
    sourcemap: false,
  })
).outputFiles[0].text;
const b = await browser(),
  page = await b.newPage();
await page.goto('about:blank');
await page.addScriptTag({ content: js });
await page.evaluate(
  ([l, e]) => {
    window.data = { log: l, events: e };
  },
  [log, events],
);
const wav = await page.evaluate(
  async ({ fps: rate, volumes, tail }) => {
    const { Audio, Bus, Settings } = window.game,
      { log: l, events: ev } = window.data,
      sr = 48000,
      dt = 1 / rate,
      length = l.length * dt + tail,
      ctx = new OfflineAudioContext(2, Math.ceil(length * sr), sr),
      bus = new Bus(),
      audio = new Audio(bus, new Settings(volumes), { context: ctx });
    await audio.start();
    await audio.ready;
    let i = 0,
      k = 0;
    const frame = () => {
      const s = l[Math.min(i, l.length - 1)];
      while (k < ev.length && ev[k][0] <= i) {
        bus.emit(ev[k][1], ev[k][2]);
        k++;
      }
      audio.update(dt, s);
      i++;
      if (i * dt < length - dt) ctx.suspend(i * dt).then(frame);
      ctx.resume();
    };
    ctx.suspend(0).then(frame);
    const buf = await ctx.startRendering(),
      n = buf.length,
      out = new Int16Array(n * 2),
      L = buf.getChannelData(0),
      R = buf.getChannelData(1),
      fade = Math.floor(tail * sr);
    for (let j = 0; j < n; j++) {
      const g = Math.min(1, j / (sr * 0.4)) * Math.min(1, (n - j) / fade);
      out[j * 2] = Math.max(-1, Math.min(1, L[j] * g)) * 32767;
      out[j * 2 + 1] = Math.max(-1, Math.min(1, R[j] * g)) * 32767;
    }
    const u8 = new Uint8Array(out.buffer);
    let str = '';
    for (let j = 0; j < u8.length; j += 32768) str += String.fromCharCode(...u8.subarray(j, j + 32768));
    return btoa(str);
  },
  { fps, volumes: film.volumes ?? { music: 0.8, sfx: 0.8, rain: 0.9, master: 1 }, tail: film.end?.seconds ?? 1.5 },
);
await b.close();
await writeFile(path.join(dir, 'sound.pcm'), Buffer.from(wav, 'base64'));
await writeFile(path.join(dir, 'cut.txt'), film.shots.map((s) => `file '${s.name}.mp4'`).join('\n'));
await run('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  path.join(dir, 'cut.txt'),
  '-f',
  's16le',
  '-ar',
  '48000',
  '-ac',
  '2',
  '-i',
  path.join(dir, 'sound.pcm'),
  '-c:v',
  'copy',
  '-c:a',
  'aac',
  '-b:a',
  '256k',
  '-shortest',
  '-movflags',
  '+faststart',
  path.join(dir, 'film.mp4'),
]);
console.log(path.join(dir, 'film.mp4'));
