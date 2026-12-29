// Look at, measure and test the forged materials in headless Chromium.
//   node tools/forge-preview.mjs --layers brick,tar --mode flat,room,close,floor,far --out /tmp/forge     one picture per layer and view
//   node tools/forge-preview.mjs --sheet room,far --out /tmp/forge    twelve layers to a page (--per 6: larger), dry and wet (--wet 1: only wet)
//   node tools/forge-preview.mjs --stats       colour, roughness and height of every layer in numbers
//   node tools/forge-preview.mjs --tiles       proves that every layer repeats without a seam
//   node tools/forge-preview.mjs --prints      a fingerprint per layer, to prove that a clean-up changed no pixel
//   node tools/forge-preview.mjs --time        how long the set takes to paint
// All of them take --size (512) and --layers (all).
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { bundleHTML, serve, browser, args, at } from './lib.mjs';

const a = args(),
  out = path.resolve(a.out ?? '/tmp/forge'),
  size = Number(a.size ?? 512),
  only = a.layers ? String(a.layers).split(',') : null;
const s = await serve(await bundleHTML({ entry: at('tools/lookdev/forge-main.js') })),
  b = await browser();
const page = await b.newPage({ viewport: { width: 640, height: 480 } });
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) console.log(`[page ${m.type()}]`, m.text().slice(0, 3000));
});
page.on('pageerror', (e) => console.log('[page error]', e.message.slice(0, 2000)));

/** Calls a function of the page's window.__forge. */
const call = (fn, ...rest) => page.evaluate(([f, r]) => window.__forge[f](...r), [fn, rest]);
const save = async (name, url) => writeFile(path.join(out, name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
try {
  await page.goto(s.url);
  await page.waitForFunction(() => window.__forge?.ready, null, { timeout: 30000 });
  const layers = only ?? (await page.evaluate(() => window.__forge.LAYERS));
  if (a.time) {
    // at 8 pixels there is nothing to paint, so the first line is the price of the programs alone
    for (const n of [8, size, size]) console.log(`size ${n}:`, JSON.stringify(await call('make', n, only)));
    console.log('per layer:', JSON.stringify(await call('profile', size, only)));
  } else if (a.prints) console.log(JSON.stringify(await call('prints', size), null, 1));
  else if (a.tiles) {
    for (const [name, mean, bad] of await call('tiles', size, only)) {
      console.log(name.padEnd(11), `mean difference ${mean.toFixed(2)}, visible in ${bad.toFixed(3)} %`, bad > 0.05 ? '  <-- does not tile' : '');
    }
  } else {
    console.log('forged', JSON.stringify(await call('make', size, only)));
    await mkdir(out, { recursive: true });
    if (a.stats) for (const name of layers) console.log(name.padEnd(11), JSON.stringify(await call('stats', name)));
    else if (a.sheet) {
      const per = Number(a.per ?? 12),
        grid = per === 6 ? [3, 640, 560] : [4, 480, 400],
        wets = a.wet === undefined ? [0, 1] : [Number(a.wet)];
      for (const view of String(a.sheet).split(','))
        for (let k = 0; k < layers.length; k += per)
          for (const wet of wets) {
            await save(`sheet-${view}-${k / per + 1}-${wet ? 'wet' : 'dry'}`, await call('sheet', layers.slice(k, k + per), view, wet, ...grid));
          }
    } else {
      const tint = a.tint ? String(a.tint).split(',').map(Number) : undefined;
      for (const name of layers)
        for (const mode of String(a.mode ?? 'flat,room').split(',')) {
          await save(`${name}-${mode}`, mode === 'flat' ? await call('flat', name) : await call('lit', name, mode, tint));
        }
    }
  }
} finally {
  await b.close();
  s.close();
}
