// Takes stills of the running game from named or explicit camera positions, in headless Chromium.
//   node tools/shot.mjs --view start --weather steady --out shots/a.png
//   node tools/shot.mjs --area saltmarket --view start --size 960x540        preview one area without the game (or --area all)
//   node tools/shot.mjs --list shots.json          [{view|pos,look, weather, night, lit, time, fov, out, size}]
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { bundleHTML, serve, browser, args, at } from './lib.mjs';

const a = args(),
  vec = (s) => (s ? String(s).split(',').map(Number) : undefined);
const list = a.list
  ? JSON.parse(await readFile(a.list, 'utf8'))
  : [
      {
        view: a.view,
        pos: vec(a.pos),
        look: vec(a.look),
        weather: a.weather,
        night: a.night && +a.night,
        lit: a.lit && +a.lit,
        time: a.time && +a.time,
        fov: a.fov && +a.fov,
        above: a.above && +a.above,
        lens: a.lens && +a.lens,
        out: a.out,
      },
    ];
const [W, H] = (a.size ?? '1280x720').split('x').map(Number);
const entry = a.entry ? path.resolve(a.entry) : a.area ? at('tools/lookdev/area.js') : undefined;

// a warm preview server (tools/shot-server.mjs) saves half a minute per run; use it for anything that is just a city
const note =
  !a.alone && entry && !a.q
    ? await readFile(at('dist/cache/shot-server.json'), 'utf8')
        .then(JSON.parse)
        .catch(() => null)
    : null;
if (
  note &&
  (await fetch(`http://127.0.0.1:${note.port}/`).then(
    (r) => r.ok,
    () => false,
  ))
) {
  const jobs = list.map((o, i) => ({ ...o, out: path.resolve(o.out ?? at(`shots/still-${i}.png`)) })),
    code = (await readFile(entry, 'utf8')).replace(/\/\*[^]*?\*\/|\/\/.*/g, ''),
    simple = /preview\(kit\)/.test(code) && !/window\.__rl/.test(code); // entries that add their own tricks need a page of their own
  if (simple) {
    const r = await fetch(`http://127.0.0.1:${note.port}/`, {
      method: 'POST',
      body: JSON.stringify({ entry, area: a.area, list: jobs, width: W, height: H }),
      signal: AbortSignal.timeout(900000),
    });
    if (r.ok) {
      const q = await r.json();
      console.log(`city in ${q.city.toFixed(1)} s, ${jobs.length} stills in ${q.stills.toFixed(1)} s`);
      for (const f of q.done) console.log(f);
      process.exit(0);
    }
    console.log('[page error]', await r.text());
    process.exit(1);
  }
}

const html = await bundleHTML({ entry }),
  s = await serve(html),
  b = await browser();
const page = await b.newPage({ viewport: { width: W, height: H } });
page.on('console', (m) => {
  if ((['error', 'warning'].includes(m.type()) && !/GPU stall|too many errors/.test(m.text())) || a.verbose)
    console.log(`[page ${m.type()}]`, m.text().slice(0, 1800));
});
let crash;
const crashed = new Promise((_, rej) => {
  crash = rej;
});
crashed.catch(() => {});
page.on('pageerror', (e) => {
  console.log('[page error]', (e.stack ?? e.message).slice(0, 1200));
  crash(new Error('the page threw while loading'));
});
const t0 = Date.now();
await page.goto(`${s.url}?manual=1&q=${a.q ?? 'high'}${a.area ? '&area=' + a.area : ''}`);
// a page that throws while loading will never become ready: give up at once instead of waiting for the timeout
try {
  await Promise.race([page.waitForFunction(() => window.__rl?.ready, null, { timeout: 90000 }), crashed]);
} catch (e) {
  console.error(e.message.split('\n')[0]);
  await b.close();
  s.close();
  process.exit(1);
}
console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const [i, o] of list.entries()) {
  const t1 = Date.now(),
    url = await page.evaluate((q) => window.__rl.still(q), o),
    out = o.out ?? at(`shots/still-${i}.png`);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${out}  ${((Date.now() - t1) / 1000).toFixed(1)} s`);
}
await b.close();
s.close();
