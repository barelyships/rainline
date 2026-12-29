// Walks through the assembled game like a first-time visitor and photographs every screen, interface included:
//   node tools/tour.mjs --out DIR [--file built.html] [--only area] [--q high] [--size 1280x720]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { args, browser, bundleHTML, serve } from './lib.mjs';

const a = args(),
  dir = path.resolve(a.out ?? 'shots/tour'),
  [W, H] = (a.size ?? '1280x720').split('x').map(Number);
await mkdir(dir, { recursive: true });
const html = a.file ? await readFile(a.file, 'utf8') : await bundleHTML(),
  s = await serve(html),
  b = await browser(),
  page = await b.newPage({ viewport: { width: W, height: H } }),
  errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 300));
});
await page.goto(`${s.url}?manual=1&q=${a.q ?? 'high'}${a.only ? '&only=' + a.only : ''}`);
await page.waitForFunction(() => window.__rl?.ready, null, { timeout: 600000 });
let n = 0;
/** Lets the game run for some seconds, draws once and photographs the page as the player sees it. */
const shot = async (name, seconds = 0, keys = null) => {
  await page.evaluate(
    ([t, k]) => {
      const { game, sim } = window.__rl,
        bot = k ? () => ({ mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false, ...k }) : null;
      for (let i = 0; i < t * 10; i++) {
        sim(0.1, bot);
        game.ui.update(0.1, game.ui.state ?? {});
      }
      game.draw(1 / 60);
    },
    [seconds, keys],
  );
  await page.waitForTimeout(a.settle ? Number(a.settle) : 900);
  await writeFile(path.join(dir, `${String(n++).padStart(2, '0')}-${name}.png`), await page.screenshot());
  console.log(name);
};
const go = (fn, arg) => page.evaluate(fn, arg);
await shot('title', 3);
await go(() => window.__rl.game.play(true));
await shot('opening', 2.5);
await shot('letter', 5);
await shot('goal', 8, { mz: 1 });
await go(() => {
  const { game } = window.__rl;
  game.player.teleport(18.7, 48, 256.6, 0.1);
});
await shot('note', 1.6);
await go(() => {
  const { game } = window.__rl,
    l = game.director.lanterns[0];
  game.player.teleport(l.p[0] - 0.6, l.p[1] - 1.4, l.p[2] + 2.5, 0.25);
  game.player.pitch = 0.04;
});
await shot('touch', 0.1);
await shot('touch-slow', 0.7, {});
await shot('wave', 1.8, {});
await shot('lit', 2.6, {});
await shot('after', 4, {});
await go(() => window.__rl.game.pause());
await shot('pause');
await go(() => [...document.querySelectorAll('button')].find((q) => q.textContent.trim() === 'Settings' && q.offsetParent)?.click());
await shot('settings');
await go(() => {
  const { game } = window.__rl;
  [...document.querySelectorAll('button')].find((q) => q.textContent.trim() === 'Back' && q.offsetParent)?.click();
  game.takePhoto(true);
});
await shot('photo', 0.5);
await go(() => {
  const { game } = window.__rl;
  game.takePhoto(false);
  game.director.finished = false;
  game.bus.emit('ending', { phase: 'done' });
});
await shot('ending', 2);
console.log(errors.length ? [...new Set(errors)].slice(0, 6).join('\n') : 'no errors');
await b.close();
s.close();
process.exit(errors.length ? 1 : 0);
