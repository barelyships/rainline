// Starts the real game in a headless browser, lets a bot play it for a while and fails on any error: node tools/smoke.mjs [--seconds 20] [--shots dir] [--only area]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bundleHTML, serve, browser, args } from './lib.mjs';

const a = args(),
  secs = Number(a.seconds ?? 20),
  s = await serve(await bundleHTML({ minify: !!a.minify })),
  b = await browser(),
  errors = [];
const page = await b.newPage({ viewport: { width: 640, height: 360 } });
let crash;
const crashed = new Promise((_, rej) => {
  crash = rej;
});
crashed.catch(() => {});
page.on('pageerror', (e) => {
  errors.push(e.stack ?? e.message);
  crash(e);
});
page.on('console', (m) => {
  if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|ReadPixels/.test(m.text()))) errors.push(m.text().slice(0, 500));
});
const t0 = Date.now(),
  done = async (code) => {
    await b.close();
    s.close();
    if (errors.length) console.log([...new Set(errors)].slice(0, 12).join('\n---\n'));
    process.exit(code);
  };
await page.goto(`${s.url}?manual=1&q=${a.q ?? 'medium'}${a.only ? '&only=' + a.only : ''}`);
try {
  await Promise.race([page.waitForFunction(() => window.__rl?.ready, null, { timeout: Number(a.timeout ?? 170) * 1000 }), crashed]);
} catch {
  console.log('the game did not start');
  await done(1);
}
console.log(`started in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
// whatever goes wrong inside the page is a result, not a reason for this tool to crash
const inPage = (...x) =>
  page.evaluate(...x).catch(async (e) => {
    errors.push(e.message.slice(0, 900));
    await done(1);
  });
const r = await inPage(async (n) => {
  const { game } = window.__rl;
  await game.play(true);
  let steps = 0;
  const seen = {},
    walk = { mx: 0, mz: 1, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false },
    t1 = performance.now();
  // a simple-minded runner: forward, turning now and then, jumping and sliding on a beat
  const bot = () => {
    steps++;
    const s = steps / 120;
    walk.jumpHit = steps % 150 === 0;
    walk.jump = steps % 150 < 30;
    walk.slideHit = steps % 260 === 0;
    walk.slide = steps % 260 < 60;
    walk.tetherHit = steps % 330 === 0;
    walk.tether = steps % 330 < 120;
    game.player.yaw += Math.sin(s * 0.7) * 0.004;
    seen[game.player.state] = (seen[game.player.state] ?? 0) + 1;
    return walk;
  };
  window.__rl.sim(n, bot);
  const ms = performance.now() - t1,
    p = game.player;
  return {
    mode: game.mode,
    seen,
    ms: Math.round(ms),
    pos: [p.pos.x, p.pos.y, p.pos.z].map((v) => +v.toFixed(1)),
    stats: game.director.stats(),
    kit: window.__rl.kit.stats(),
  };
}, secs);
console.log(JSON.stringify(r));
// this machine allows 32 textures per shader; ordinary PCs, Macs and phones allow 16, and phones about 224 uniform vectors
const heavy = await inPage(() => {
  const { gl: three } = window.__rl.game.renderer,
    gl = three.getContext(),
    S = new Set([
      gl.SAMPLER_2D,
      gl.SAMPLER_3D,
      gl.SAMPLER_CUBE,
      gl.SAMPLER_2D_SHADOW,
      gl.SAMPLER_2D_ARRAY,
      gl.UNSIGNED_INT_SAMPLER_3D,
      gl.INT_SAMPLER_2D,
    ]),
    all = [];
  window.__rl.shot();
  for (const q of three.info.programs) {
    let tex = 0,
      vec = 0;
    for (let i = 0; i < gl.getProgramParameter(q.program, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(q.program, i);
      if (S.has(u.type)) tex += u.size;
      else vec += u.size * (u.type === gl.FLOAT_MAT4 ? 4 : u.type === gl.FLOAT_MAT3 ? 3 : 1);
    }
    all.push([tex, vec]);
  }
  return { programs: all.length, textures: Math.max(...all.map((x) => x[0])), vectors: Math.max(...all.map((x) => x[1])) };
});
console.log(`heaviest shader: ${heavy.textures} of 16 textures, ${heavy.vectors} of 224 uniform vectors (${heavy.programs} programs)`);
if (heavy.textures > 16 || heavy.vectors > 224) errors.push('a shader exceeds the limits of ordinary devices');
if (a.shots) {
  await mkdir(a.shots, { recursive: true });
  for (let i = 0; i < 3; i++) {
    const url = await inPage(() => {
      window.__rl.sim(1.5, null);
      return window.__rl.shot();
    });
    await writeFile(path.join(a.shots, `smoke-${i}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
}
console.log(errors.length ? `${errors.length} error(s)` : 'no errors');
await done(errors.length ? 1 : 0);
