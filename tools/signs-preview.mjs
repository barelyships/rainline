// Renders the signs so that people can look at them.
//   node tools/signs-preview.mjs boots,ferry --mode lit --out /tmp/a.png      contact sheet of some signs (raw, lit or glow)
//   node tools/signs-preview.mjs --kind neon --zoom 0.5                       ... or of a whole kind
//   node tools/signs-preview.mjs --scene list.json                            signs on a wall at night: [{signs: [[name, x, y, width]], eye, look, fov, out}]
//   node tools/signs-preview.mjs --atlas 4096                                 the whole atlas, with timings
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bundleHTML, serve, browser, args, at } from './lib.mjs';

const a = args(),
  num = (s) => String(s).split(',').map(Number);
const s = await serve(await bundleHTML({ entry: at('tools/lookdev/signs-main.js') })),
  b = await browser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => {
  if (a.verbose || m.type() === 'error') console.log(`[page ${m.type()}]`, m.text().slice(0, 1500));
});
page.on('pageerror', (e) => console.log('[page error]', e.stack.slice(0, 1200)));
try {
  await page.goto(s.url);
  await page.waitForFunction(() => window.__signs?.ready, null, { timeout: 30000 });
  const save = async (url, out) => {
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
    console.log(out);
  };
  if (a.scene) {
    for (const o of JSON.parse(await readFile(a.scene, 'utf8'))) {
      const t = Date.now();
      await save(await page.evaluate((q) => window.__signs.scene(q), o), o.out);
      console.log(`${((Date.now() - t) / 1000).toFixed(1)} s`);
    }
  } else if (a.atlas) {
    const r = await page.evaluate(
      ([n, v, l]) => window.__signs.full(n, v, l),
      [a.atlas === true ? 4096 : +a.atlas, +(a.view ?? 2048), +(a.level ?? 0)],
    );
    console.log(`painted in ${r.ms} ms`);
    await save(r.url, a.out ?? at('shots/signs-atlas.png'));
  } else {
    const names = a._.length
      ? a._[0].split(',')
      : await page.evaluate((k) => window.__signs.SIGN_LIST.filter((n) => !k || window.__signs.SIGNS[n].kind === k), a.kind);
    const r = await page.evaluate(
      ([n, o]) => window.__signs.sheet(n, o),
      [names, { scale: +(a.scale ?? 1), mode: a.mode ?? 'raw', width: +(a.width ?? 1400), zoom: +(a.zoom ?? 1), crop: a.crop && num(a.crop) }],
    );
    console.log(JSON.stringify(r.times));
    await save(r.url, a.out ?? at('shots/signs.png'));
  }
} finally {
  await b.close();
  s.close();
}
