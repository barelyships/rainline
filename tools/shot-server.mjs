// Keeps one browser warm for everybody who needs stills of the city: node tools/shot-server.mjs
// Compiled shaders, painted materials and signs stay loaded; a job only bundles the level code, swaps the city and takes the pictures.
// It ends by itself after a while without work (--idle minutes, 25 by default). tools/shot.mjs uses it by itself while it runs. Changes to the renderer are noticed and reload the page.
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import * as esbuild from 'esbuild';
import { args, at, browser, bundleHTML, esbuildOptions, serve } from './lib.mjs';

const NOTE = at('dist/cache/shot-server.json'),
  log = (...x) => console.log(new Date().toTimeString().slice(0, 8), ...x);
/** Everything that is compiled into the page; if it changes, the page is stale. */
async function rendererHash() {
  const h = createHash('sha1'),
    files = [
      'src/world/signs.js',
      'src/world/light-layout.js',
      'src/world/kit.js',
      'src/core/m.js',
      'src/game/weather.js',
      ...['src/render', 'tools/lookdev'].flatMap((d) => [d]),
    ];
  for (const f of files) if (f.endsWith('.js')) h.update(await readFile(at(f)));
  for (const f of (await readdir(at('src/render'))).sort())
    if (/^(renderer|city|city-shader|common|lighting|sky|rain|post|textures|forge|forge-shaders|sign-atlas|facades)\.js$/.test(f))
      h.update(await readFile(at('src/render', f)));
  for (const f of ['still.js', 'server-page.js', 'texture-cache.js']) h.update(await readFile(at('tools/lookdev', f)));
  return h.digest('hex');
}
/** Bundles an entry with its preview(kit) call redirected to the server page. */
async function bundleCity(entry, area) {
  const handOver = {
    name: 'hand-over',
    setup(b) {
      b.onLoad({ filter: /tools\/lookdev\/preview\.js$/ }, () => ({ contents: 'export const preview = async (kit) => globalThis.__handOver(kit);' }));
    },
  };
  const r = await esbuild.build({
    ...esbuildOptions({ entry }),
    plugins: [handOver],
    define: { __DEV__: 'true', 'location.search': JSON.stringify(area ? '?area=' + area : '') },
    sourcemap: false,
  });
  return r.outputFiles.find((f) => f.path.endsWith('.js')).text;
}

const b = await browser();
let page = null,
  site = null,
  hash = null;
async function freshPage() {
  await page?.close();
  site?.close();
  const t = Date.now();
  site = await serve(await bundleHTML({ entry: at('tools/lookdev/server-page.js') }));
  page = await b.newPage({ viewport: { width: 640, height: 360 } });
  let crash;
  const crashed = new Promise((_, rej) => {
    crash = rej;
  });
  crashed.catch(() => {});
  page.on('pageerror', (e) => crash(e));
  page.on('console', (m) => {
    if (m.type() === 'error') log('[page]', m.text().slice(0, 600));
  });
  await page.goto(site.url);
  await Promise.race([page.waitForFunction(() => window.__srv?.ready, null, { timeout: 600000 }), crashed]);
  hash = await rendererHash();
  log(`page ready in ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
async function job({ entry, area, list, width = 960, height = 540 }) {
  const t = Date.now();
  if (!page || page.isClosed() || hash !== (await rendererHash())) await freshPage();
  await page.evaluate((c) => window.__srv.load(c), await bundleCity(entry ?? at('tools/lookdev/area.js'), area));
  const loaded = Date.now(),
    done = [];
  for (const o of list) {
    const url = await page.evaluate(([q, w, h]) => window.__srv.still(q, w, h), [o, width, height]);
    await mkdir(path.dirname(o.out), { recursive: true });
    await writeFile(o.out, Buffer.from(url.split(',')[1], 'base64'));
    done.push(o.out);
  }
  log(
    `${area ?? path.basename(entry)}: city ${((loaded - t) / 1000).toFixed(1)} s, ${list.length} stills ${((Date.now() - loaded) / 1000).toFixed(1)} s`,
  );
  return { done, city: (loaded - t) / 1000, stills: (Date.now() - loaded) / 1000 };
}

await freshPage();
let queue = Promise.resolve(),
  used = Date.now();
const server = http.createServer(async (req, res) => {
  if (req.method !== 'POST') {
    res.end('ok');
    return;
  }
  used = Date.now();
  let body = '';
  for await (const c of req) body += c;
  // one at a time, in order of arrival; one bad job must not spoil the next
  const mine = (queue = queue.catch(() => {}).then(() => job(JSON.parse(body))));
  try {
    const r = await mine;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(r));
  } catch (e) {
    log('job failed:', e.message.split('\n')[0]);
    res.writeHead(500).end(String(e.message).slice(0, 2000));
  }
});
server.listen(0, '127.0.0.1', async () => {
  await mkdir(at('dist/cache'), { recursive: true });
  await writeFile(NOTE, JSON.stringify({ port: server.address().port, pid: process.pid }));
  log('listening on', server.address().port);
});
const stop = async () => {
  await rm(NOTE, { force: true });
  await b.close();
  process.exit(0);
};
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, stop);
const idle = Number(args().idle ?? 25) * 60000;
setInterval(() => {
  if (Date.now() - used > idle) {
    log('nothing to do, good night');
    stop();
  }
}, 20000);
