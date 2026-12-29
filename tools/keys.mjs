// Presses real keys in a real browser and looks at what the game makes of them: node tools/keys.mjs [--file docs/index.html]. The game runs at its own pace here, so
// everything is measured in what the player does, not in seconds.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, at, browser } from './lib.mjs';

const a = args(),
  b = await browser(),
  page = await b.newPage({ viewport: { width: 480, height: 270 } }),
  errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
await page.goto(`${pathToFileURL(path.resolve(a.file ?? at('docs/index.html')))}?q=low&watch`);
await page.waitForFunction(() => window.__game?.mode === 'title' || document.body.innerText.includes('Click to begin'), null, { timeout: 90000 });
const see = () =>
  page.evaluate(() => {
    const g = window.__game,
      p = g.player;
    return {
      mode: g.mode,
      state: p.state,
      speed: +p.speed.toFixed(1),
      y: +p.pos.y.toFixed(1),
      hops: p.hops,
      sprint: !!g.pressed.sprint,
      slide: !!g.pressed.slide,
      mz: g.pressed.mz,
      t: +g.time.toFixed(1),
    };
  });
const until = async (what, fn, ms = 25000) => {
  const t0 = Date.now();
  let s;
  while (Date.now() - t0 < ms) {
    s = await see();
    if (fn(s)) {
      console.log('ok  ', what, JSON.stringify(s));
      return true;
    }
    await page.waitForTimeout(80);
  }
  console.log('FAIL', what, JSON.stringify(s));
  process.exitCode = 1;
  return false;
};
// without a graphics card a frame takes a second, and this is about keys, not about pictures
await page.mouse.click(240, 135);
await page.evaluate(() => {
  const g = window.__game;
  g.draw = () => {};
  g.ui.setMode = () => {};
  g.play(true);
});
await until('the game starts', (s) => s.mode === 'play', 30000);
await page.evaluate(() => {
  const g = window.__game,
    r = g.kit.roofs.filter((q) => q.top < 70).sort((p, q) => q.w * q.d - p.w * p.d)[0];
  g.world.flags.fill(0);
  window.__roof = r;
  g.player.teleport(r.x, r.top, r.z + r.d / 2 - 3, 0);
});
const back = () =>
  page.evaluate(() => {
    const g = window.__game,
      r = window.__roof;
    g.player.teleport(r.x, r.top, r.z + r.d / 2 - 3, 0);
  });
await page.keyboard.down('KeyW');
await until('W runs', (s) => s.speed > 6 && s.mz === 1);
await back();
await page.keyboard.down('ShiftLeft');
await until('Shift sprints: faster than running', (s) => s.sprint && s.speed > 9.4);
await page.keyboard.up('ShiftLeft');
await back();
await until('running again', (s) => s.speed > 6);
await page.keyboard.down('ControlLeft');
await until('Ctrl slides, and W still counts', (s) => s.slide && s.mz === 1 && s.state === 'slide');
await page.keyboard.up('KeyW');
await page.keyboard.down('KeyW');
await until('W can be let go and pressed again while Ctrl is held', (s) => s.slide && s.mz === 1);
await page.keyboard.up('ControlLeft');
await back();
await page.keyboard.up('KeyW');
await page.keyboard.down('Space');
await until('holding Space hops', (s) => s.hops >= 2);
await page.keyboard.up('Space');
await until('standing still', (s) => s.speed < 0.5);
console.log(errors.length ? errors : 'no errors');
await b.close();
