// The real interface over a painted stand-in for the city, so that it can be designed and tested without the renderer.
//
//   node tools/ui-preview.mjs                          every state at every size, into shots/ui/
//   node tools/ui-preview.mjs --only pause,hint        some of them        --size 844x390      one size        --out dir
//   node tools/ui-preview.mjs --backdrop still.png     over a picture of the real game instead of the painted one
//   node tools/ui-preview.mjs --serve                  look at it in your own browser: http://127.0.0.1:5174/#title
//   node tools/ui-preview.mjs --check                  drive it with keys, mouse and fingers and report what breaks
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { args, at, browser, bundleHTML, serve } from './lib.mjs';

const SIZES = ['1920x1080', '1280x720', '844x390', '390x844'];
const options = args();

// ---- in the page ----------------------------------------------------------------------------------------------------
// These functions run in the browser. They are sent there as text, so they only know each other and what they are given.

/** A stand-in for main.js: answers the interface the way the game does, and keeps a record of what it was asked. */
function fakeGame({ UI, Input, Bus, Settings, LANTERNS, NOTES }) {
  const colors = { saltmarket: 0xf0432a, gantries: 0xffa62b, glasshouse: 0x2fa36b, lanternway: 0xff3d8f, cisterns: 0x3f8bff };
  const calls = [];
  const settings = new Settings();
  settings.progress = { lanterns: [], notes: [], best: null, finished: false };
  const state = {
    mode: 'loading',
    player: { tether: { on: false, t: 0 } },
    aim: { ok: false, node: null },
    charges: 1,
    maxCharges: 1,
    speed: 0,
    flow: 0,
    objective: null,
    weather: 'steady',
    time: 0,
    hint: false,
    touch: false,
    night: 0.1,
    lanterns: Object.keys(LANTERNS).map((id) => ({ id, name: LANTERNS[id].name, color: colors[id], lit: false })),
    notes: Object.keys(NOTES).map((id) => ({ id, found: false })),
  };
  const bus = new Bus(),
    input = new Input(document.getElementById('game'), settings, bus);

  const enter = (mode) => {
    state.mode = mode;
    ui.setMode(mode);
  };
  const play = () => {
    input.begin();
    enter('play');
  };
  const pause = () => {
    input.end();
    enter('pause');
  };
  const answers = {
    wake() {
      state.gesture = navigator.userActivation.isActive;
    }, // sound may only start inside a click or a key press
    start: play,
    resume: play,
    pause,
    restart() {
      settings.resetProgress();
      play();
    },
    photo(what) {
      if (what === true) {
        input.end();
        input.begin({ lock: false });
        enter('photo');
      }
      if (what === false) play();
      return what.shoot && document.getElementById('game').toDataURL(); // undefined for anything else
    },
  };
  const actions = {};
  for (const name of ['wake', 'start', 'resume', 'pause', 'respawn', 'restart', 'photo', 'quality']) {
    actions[name] = (...args) => {
      calls.push([name, ...args.map((x) => JSON.stringify(x))].join(' '));
      return answers[name]?.(...args);
    };
  }
  bus.on('key', ({ action }) => {
    calls.push(`key ${action}`);
    if (action === 'pause') pause();
    if (action === 'photo') actions.photo(true);
  });
  const ui = new UI(document.getElementById('ui'), bus, settings, actions);

  // The player as far as the input can tell: where the stick would have taken them, how far they turned, what they pressed.
  const player = { x: 0, z: 0, yaw: 0, pitch: 0, jump: 0, slide: 0, tether: 0, now: {} };
  const step = (dt) => {
    const { lookX, lookY } = input.frame(dt);
    player.yaw += lookX;
    player.pitch += lookY;
    for (let i = 0; i < 2; i++) {
      const now = input.tick(player.now);
      player.x += now.mx;
      player.z += now.mz;
      player.jump += now.jumpHit;
      player.slide += now.slideHit;
      player.tether += now.tetherHit;
    }
    state.hint = input.hint;
    state.touch = settings.touch === 'on' || (settings.touch === 'auto' && input.device === 'touch');
    ui.update(dt, state);
  };
  /** Lets the game run for a while, right now. */
  const later = (seconds) => {
    for (let t = 0; t < seconds; t += 1 / 30) step(1 / 30);
  };
  /** Ends every running transition, so that a screenshot shows the resting state. */
  const settle = () =>
    document.getAnimations().forEach((a) => {
      try {
        a.finish();
      } catch {
        /* endless ones cannot finish */
      }
    });

  return { ui, bus, input, settings, state, colors, calls, player, enter, pause, step, later, settle };
}

/** Everything worth looking at. Each entry brings a freshly loaded page into that state. */
function gameStates(game, { LANTERNS, NOTES }) {
  const { ui, bus, input, settings, state, colors, enter, pause, later } = game;
  const EVERY_HINT = ['move', 'jump', 'tether', 'slide', 'wall', 'guide', 'water'];

  const click = () => {
    ui.progress(1);
    later(2.5);
    document.querySelector('.begin').click();
  };
  const title = () => {
    enter('title');
    click();
    ui.opening.finish();
    later(3);
  };
  const start = () => {
    title();
    enter('play');
    input.active = true;
  }; // without taking the mouse, which only a click may do
  const middle = () => {
    // of a game: two lanterns, a few notes, no hints any more
    settings.progress = { lanterns: ['saltmarket', 'gantries'], notes: ['s1', 's2', 'g1', 'm2', 'l1'], best: null, finished: false };
    for (const list of ['lanterns', 'notes']) for (const item of state[list]) item.lit = item.found = settings.progress[list].includes(item.id);
    state.time = 872;
  };
  const playing = () => {
    settings.progress.hints = EVERY_HINT;
    start();
    later(8);
  };
  const goal = (o) => {
    state.objective = { label: 'Glasshouse Hill', dist: 214, x: 0.62, y: 0.4, on: true, behind: false, color: colors.glasshouse, ...o };
  };
  const paused = (screen) => {
    middle();
    playing();
    pause();
    later(2);
    if (screen) {
      ui.screens.open(screen);
      later(1);
    }
  };
  /** A thumb on the glass, as fractions of the screen. There is no real pointer behind it, so nothing can be captured. */
  const thumb = (x0, y0, x1, y1) => {
    const { pad } = ui.touch;
    pad.setPointerCapture = () => {};
    const send = (type, x, y) => {
      pad.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: innerWidth * x, clientY: innerHeight * y }));
    };
    send('pointerdown', x0, y0);
    send('pointermove', x1, y1);
  };

  return {
    loading() {
      ui.progress(0.46, 'Raising the city');
      later(4);
    },
    failed() {
      ui.fail('This browser cannot draw the city: it needs WebGL 2. A current Chrome, Edge, Firefox or Safari will do.');
      later(2);
    },
    gate() {
      ui.progress(1);
      later(4);
    },
    intro() {
      click();
      later(5.6);
    },
    title,
    continue() {
      middle();
      title();
    },

    move() {
      start();
      later(2.6);
    },
    hint() {
      settings.progress.hints = ['move', 'jump'];
      start();
      state.speed = 8;
      state.aim = { ok: true };
      ui.coach.c.jumps = 3;
      later(2.4);
    },
    play() {
      playing();
      goal();
      later(1);
    },
    reach() {
      playing();
      goal();
      state.aim = { ok: true };
      state.maxCharges = state.charges = 2;
      later(1);
      state.charges = 1;
      later(0.5);
    },
    node() {
      playing();
      state.aim = { ok: true, node: {} };
      later(0.5);
    },
    tether() {
      middle();
      playing();
      state.maxCharges = 3;
      state.player.tether = { on: true, t: 0.9 };
      later(0.5);
    },
    edge() {
      middle();
      playing();
      goal({ x: 1.4, y: 0.2, dist: 96 });
      bus.emit('objective', { id: 'glasshouse', text: LANTERNS.glasshouse.goal });
      later(1);
    },
    behind() {
      middle();
      playing();
      goal({ x: 0.7, y: 0.5, behind: true });
      later(1);
    },
    lantern() {
      middle();
      playing();
      state.lanterns[2].lit = true;
      bus.emit('lantern', { id: 'glasshouse', count: 3, x: 0, y: 0, z: 0, color: colors.glasshouse });
      bus.emit('say', { text: LANTERNS.glasshouse.say[0], who: 'Wren' });
      later(1.6);
    },
    lost() {
      middle();
      playing();
      ui.fail('The graphics card took a break. Reload the page to carry on; your lanterns are safe.');
      later(2);
    },
    subtitle() {
      middle();
      playing();
      goal();
      bus.emit('weather', { name: 'downpour', dur: 14 });
      bus.emit('say', { text: 'Took you fourteen minutes. I said I could do it in ten. I was showing off.', who: 'Wren' });
      later(1.5);
    },
    note() {
      middle();
      playing();
      bus.emit('note', { id: 'l2', text: NOTES.l2, found: 6, total: 15 });
      later(1.2);
    },
    touch() {
      settings.touch = 'on';
      middle();
      playing();
      goal();
      state.maxCharges = 2;
      thumb(0.18, 0.68, 0.2, 0.6);
      later(0.5);
    },

    pause() {
      paused();
    },
    settings() {
      paused('settings');
    },
    controls() {
      paused('controls');
    },
    notes() {
      paused('notes');
    },
    sure() {
      paused('sure');
    },
    photo() {
      middle();
      playing();
      enter('photo');
      later(2);
    },
    ending() {
      middle();
      playing();
      enter('ending');
      ui.showEnding({ time: 872, best: 872, lanterns: 5, notes: 9, notesTotal: 15, metres: 4231, flight: 86, falls: 3 });
      later(3);
    },
  };
}

/** Dusk, a white city, wet roofs: enough to judge type and contrast. mood 'bright' is the worst case for white text. */
function paintCity(canvas, mood) {
  const w = (canvas.width = innerWidth),
    h = (canvas.height = innerHeight),
    roof = h * 0.7,
    g = canvas.getContext('2d');
  const { sky, far, wall, side, ground, lit, wet } = {
    dusk: { sky: ['#4c6a86', '#8fa9ba', '#d9b8a6'], far: '#7d95a6', wall: '#c9d3d9', side: '#8fa0ac', ground: '#27333c', lit: '#ffcf8f', wet: 0.62 },
    bright: { sky: ['#b9cbd6', '#dfe8ec', '#f6efe6'], far: '#cfdae0', wall: '#f5f8f9', side: '#dde5e9', ground: '#8d9aa3', lit: '#fff0cf', wet: 0.4 },
    dawn: { sky: ['#6f8fc4', '#f0b48c', '#ffe3b8'], far: '#f3c9a8', wall: '#fff3e2', side: '#ecc3a2', ground: '#ffe9cf', lit: '#fff6da', wet: 0.4 },
  }[mood];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const fill = (color, x, y, width, height, alpha = 1) => {
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.fillRect(x, y, width, height);
  };

  const air = g.createLinearGradient(0, 0, 0, roof);
  sky.forEach((color, i) => air.addColorStop(i / 2, color));
  fill(air, 0, 0, w, h);
  for (let x = -40; x < w; x += 30 + random() * 60) {
    const tall = h * (0.08 + random() * 0.3);
    fill(far, x, roof - tall, 30 + random() * 70, tall, 0.5);
  }
  for (let x = -60; x < w; x += w * (0.1 + random() * 0.09)) {
    const width = w * (0.08 + random() * 0.1),
      top = roof - h * (0.12 + random() * 0.5);
    fill(wall, x, top, width, roof - top);
    fill(side, x + width, top, width * 0.22, roof - top);
    for (let y = top + 14; y < roof - 16; y += 22) {
      for (let u = x + 10; u < x + width - 12; u += 18) fill(random() < 0.24 ? lit : '#6d7f8d', u, y, 10, 13);
    }
  }
  g.save();
  g.translate(0, roof * 2);
  g.scale(1, -1); // the wet roof mirrors what is above it
  g.globalAlpha = 0.5;
  g.drawImage(canvas, 0, 0, w, roof, 0, roof * 2 - h, w, h - roof);
  g.restore();
  fill(ground, 0, roof, w, h - roof, wet);
  g.globalAlpha = 0.22;
  g.strokeStyle = '#fff';
  g.beginPath();
  for (let i = 0; i < 320; i++) {
    const x = random() * w,
      y = random() * h,
      l = 14 + random() * 34;
    g.moveTo(x, y);
    g.lineTo(x - l * 0.12, y + l);
  }
  g.stroke();
}

/** The address says what to show: #title, or #title@bright for another backdrop. ?still keeps time from passing. */
async function showPage(parts) {
  const [name, mood = 'dusk'] = decodeURIComponent(location.hash.slice(1) || 'title').split('@'),
    canvas = document.getElementById('game');
  if (parts.backdrop) canvas.style.background = `url(${parts.backdrop}) center / cover`;
  else paintCity(canvas, mood);
  const game = fakeGame(parts),
    states = gameStates(game, parts);
  await document.fonts.load('500 20px Archivo');
  states[name]?.();
  if (states[name]) game.settle();
  window.preview = { ...game, states: Object.keys(states) };
  if (location.search.includes('still')) return;
  let last = performance.now();
  requestAnimationFrame(function loop(now) {
    game.step(Math.min(0.1, (now - last) / 1000));
    last = now;
    requestAnimationFrame(loop);
  });
}

// ---- in Node --------------------------------------------------------------------------------------------------------

/** Bundles the functions above together with the real interface. */
async function buildPage() {
  const dir = await mkdtemp(path.join(tmpdir(), 'rainline-ui-')),
    entry = path.join(dir, 'page.js');
  const from = (file) => JSON.stringify(at(file));
  const backdrop = options.backdrop ? `data:image/png;base64,${await readFile(options.backdrop, 'base64')}` : null;
  await writeFile(
    entry,
    [
      `import ${from('src/ui/style.css')};`,
      `import { UI } from ${from('src/ui/index.js')};`,
      `import { Input } from ${from('src/core/input.js')};`,
      `import { Bus } from ${from('src/core/events.js')};`,
      `import { Settings } from ${from('src/core/settings.js')};`,
      `import { LANTERNS, NOTES } from ${from('src/game/story.js')};`,
      ...[fakeGame, gameStates, paintCity, showPage].map(String),
      `showPage({ UI, Input, Bus, Settings, LANTERNS, NOTES, backdrop: ${JSON.stringify(backdrop)} });`,
    ].join('\n'),
  );
  try {
    return await bundleHTML({ entry });
  } finally {
    await rm(dir, { recursive: true });
  }
}

const server = await serve(options.serve ? buildPage : await buildPage(), options.serve ? 5174 : 0);
if (options.serve) console.log(`Interface preview: ${server.url}#title`);
else {
  try {
    await (options.check ? checks() : screenshots());
  } finally {
    server.close();
  }
}

async function openState(page, state, still = false) {
  await page.goto(`${server.url}?${still ? 'still&' : ''}${state}#${state}`);
  await page.waitForFunction(() => window.preview);
}

async function screenshots() {
  const out = options.out ?? at('shots/ui'),
    sizes = options.size ? [options.size] : SIZES;
  await mkdir(out, { recursive: true });
  const b = await browser();
  try {
    for (const size of sizes) {
      const [width, height] = size.split('x').map(Number),
        phone = Math.min(width, height) < 600;
      const deviceScaleFactor = Number(options.dpr ?? (phone ? 2 : 1));
      const context = await b.newContext({ viewport: { width, height }, deviceScaleFactor, hasTouch: phone, isMobile: phone });
      const page = await context.newPage();
      page.on('pageerror', (e) => console.log(`  page error: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') console.log(`  console: ${m.text()}`);
      });
      await openState(page, 'title', true);
      const all = await page.evaluate(() => window.preview.states);
      for (const name of options.only ? options.only.split(',') : all) {
        await openState(page, name, true);
        await page.evaluate(async () => {
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          window.preview.settle(); // transitions that started with the first real frame
          await new Promise(requestAnimationFrame);
        });
        await page.screenshot({ path: path.join(out, `${name.replace('@', '-')}-${size}.png`) });
      }
      console.log(`${size} done`);
      await context.close();
    }
  } finally {
    await b.close();
  }
}

// ---- checks ---------------------------------------------------------------------------------------------------------

/** Drives the interface with real events and reports what breaks. Each check gets a fresh page in the given state. */
async function checks() {
  const b = await browser();
  let failed = 0;
  const check = async (what, state, test, contextOptions = {}) => {
    if (options.only && !what.includes(options.only)) return;
    const context = await b.newContext({ viewport: { width: 1280, height: 720 }, ...contextOptions });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openState(page, state);
    try {
      await test(page, tools(page));
      assert.deepEqual(errors, [], 'page errors');
      console.log(`  ok    ${what}`);
    } catch (e) {
      failed++;
      console.log(`  FAIL  ${what}\n        ${e.message.split('\n').slice(0, 6).join('\n        ')}`);
    }
    await context.close();
  };

  await check('only a real gesture gets past the first screen, and it wakes the sound', 'manual', async (page, t) => {
    await page.evaluate(() => {
      preview.ui.progress(0.5, 'Raising the city');
    });
    await page.mouse.click(600, 300);
    assert.deepEqual(await t.calls(), [], 'a click while loading does nothing');
    await page.evaluate(() => {
      preview.ui.progress(1);
      preview.state.mode = 'title';
      preview.ui.setMode('title');
    });
    await page.waitForSelector('.gate.open');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    assert.deepEqual(await t.calls(), []);
    await page.mouse.click(600, 300);
    assert.deepEqual(await t.calls(), ['wake']);
    assert.equal(await page.evaluate(() => preview.state.gesture), true);
    await page.waitForTimeout(900);
    await page.keyboard.press('Space');
    await page.waitForSelector('.title.on');
    assert.equal(await t.focus(), 'Begin');
    const seen = new Set();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      seen.add(await t.focus());
    }
    assert.ok(!seen.has('Skip') && !seen.has('Click to begin'), 'nothing invisible in the tab order');
    await page.waitForFunction(() => !document.querySelector('.gate, .cover'));
  });

  await check('menus work with the keyboard alone', 'title', async (page, t) => {
    await page.keyboard.press('ArrowRight');
    assert.equal(await t.focus(), 'Settings');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.settings.on');
    assert.equal(await t.focus(), 'Back');
    await page.keyboard.press('ArrowDown');
    assert.equal(await t.focus(), 'Look sensitivity');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => preview.settings.sens), 1.1);
    await page.keyboard.press('KeyS'); // letters move through menus too
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => preview.settings.invertY), true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.title.on');
    assert.equal(await t.focus(), 'Settings', 'back where we came from');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage['rainline.v1']).settings.sens), 1.1, 'saved');
  });

  await check('starting over asks first', 'continue', async (page, t) => {
    await page.click('text=Start over');
    await page.waitForSelector('.sure.on');
    assert.equal(await t.focus(), 'Keep going', 'the safe answer is selected');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.title.on');
    assert.deepEqual((await t.calls()).slice(1), []);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.sure.on');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.deepEqual((await t.calls()).slice(1), ['restart']);
  });

  await check('every press counts exactly once, however short', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(40);
    }
    await page.evaluate(() => {
      // twice between two steps
      for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
    });
    await page.waitForTimeout(100);
    assert.equal((await t.player()).jump, 7);
    await page.keyboard.down('KeyD');
    await page.keyboard.down('KeyA');
    await page.waitForTimeout(60);
    assert.equal((await t.player()).now.mx, -1, 'the last key wins');
    await page.keyboard.up('KeyA');
    await page.waitForTimeout(60);
    assert.equal((await t.player()).now.mx, 1, 'and gives way again');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(60);
    const { now } = await t.player();
    assert.ok(Math.abs(Math.hypot(now.mx, now.mz) - 1) < 1e-6, 'diagonals are not faster');
  });

  await check('browser shortcuts are left alone', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    const swallowed = await page.evaluate(() =>
      ['ctrlKey', 'metaKey', 'altKey'].map(
        (mod) => !dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', [mod]: true, cancelable: true })),
      ),
    );
    assert.deepEqual(swallowed, [false, false, false]);
    await page.waitForTimeout(60);
    assert.equal((await t.player()).now.mz, 0);
  });

  await check('menus never move the player', 'pause', async (page, t) => {
    const before = await t.player();
    for (const key of ['KeyW', 'KeyA', 'ArrowDown', 'ArrowUp', 'KeyD', 'KeyS']) await page.keyboard.press(key, { delay: 40 });
    await page.mouse.move(300, 300);
    await page.mouse.move(700, 400);
    await page.waitForTimeout(60);
    const after = await t.player();
    assert.deepEqual([after.x, after.z, after.yaw, after.jump], [before.x, before.z, before.yaw, before.jump]);
  });

  await check('the mouse looks, and one absurd jump of it is ignored', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    await page.waitForFunction(() => preview.input.locked, null, { timeout: 3000 });
    const move = (movementX, movementY) =>
      page.evaluate(
        (e) => {
          dispatchEvent(new MouseEvent('mousemove', e));
        },
        { movementX, movementY },
      );
    await move(900, -500); // what some browsers send right after locking
    await move(10, 0);
    await move(0, -10);
    await page.waitForTimeout(60);
    const { yaw, pitch } = await t.player();
    assert.ok(yaw < 0 && yaw > -0.05, `right turns right by a little, got ${yaw}`);
    assert.ok(pitch > 0 && pitch < 0.05, `up looks up by a little, got ${pitch}`);
    for (const d of [60, 240, 900, 900]) await move(d, 0); // a real flick builds up
    await page.waitForTimeout(60);
    assert.ok((await t.player()).yaw < -3.9, 'a fast flick is not mistaken for one');
    await page.mouse.down();
    await page.waitForTimeout(60);
    assert.equal((await t.player()).now.tether, true);
  });

  await check('Escape pauses once and resumes once, also in a hurry', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    await page.keyboard.press('Escape');
    await t.mode('pause');
    await page.waitForTimeout(350);
    await page.keyboard.press('Escape');
    await t.mode('play');
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => preview.state.mode), 'play', 'and stays that way');
    await page.evaluate(() => {
      preview.input.end();
      preview.input.begin();
    }); // before the browser has even confirmed the release
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => [preview.state.mode, preview.input.locked]), ['play', true]);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(90);
      await page.evaluate(() => document.activeElement.click());
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(500);
    const end = await page.evaluate(() => [preview.state.mode, !!preview.ui.screens.current, preview.input.active]);
    assert.deepEqual(end, end[0] === 'play' ? ['play', false, true] : ['pause', true, false], 'game, interface and input agree');
  });

  await check('a direction still held after a pause carries on', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    await page.keyboard.down('KeyW');
    await page.evaluate(() => preview.bus.emit('key', { action: 'pause' }));
    await page.waitForTimeout(100);
    assert.equal((await t.player()).now.mz, 0);
    await page.click('text=Resume');
    await page.keyboard.down('KeyW'); // held down, the keyboard repeats it
    await page.waitForTimeout(60);
    assert.equal((await t.player()).now.mz, 1);
  });

  await check('losing focus lets go of every key and pauses', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    await page.keyboard.down('KeyW');
    await page.keyboard.down('Space');
    await page.waitForTimeout(80);
    await page.evaluate(() => dispatchEvent(new Event('blur')));
    await t.mode('pause');
    const { now } = await t.player();
    assert.deepEqual([now.mz, now.jump, now.jumpHit], [0, false, false]);
  });

  await check('a frame that forbids pointer lock can still be played by dragging', 'manual', async (page) => {
    await page.setContent(`<style>* { margin: 0; border: 0; } iframe { width: 1280px; height: 720px; }</style>
      <iframe sandbox="allow-scripts" src="${server.url}#title"></iframe>`);
    const frame = await (await page.waitForSelector('iframe')).contentFrame(),
      t = tools(frame);
    await frame.waitForFunction(() => window.preview);
    await page.mouse.click(120, 590); // Begin
    await t.mode('play');
    await page.waitForTimeout(1200);
    assert.deepEqual(await frame.evaluate(() => [preview.input.locked, preview.input.blocked]), [false, true]);
    assert.equal(await frame.textContent('.prompt.on'), 'Drag to look around');
    await page.mouse.move(600, 300);
    await page.mouse.move(700, 300);
    assert.equal((await t.player()).yaw, 0, 'moving alone does nothing');
    await page.mouse.down();
    await page.mouse.move(760, 300);
    await page.mouse.move(800, 300);
    await page.mouse.up();
    await page.waitForTimeout(60);
    assert.ok((await t.player()).yaw < -0.2);
    await page.mouse.down({ button: 'right' });
    await page.waitForTimeout(60);
    assert.equal((await t.player()).now.tether, true);
  });

  await check(
    'three fingers at once',
    'title',
    async (page, t) => {
      await page.tap('.title .item');
      await t.mode('play');
      await page.waitForSelector('.touch.on');
      await page.waitForTimeout(300);
      const middle = async (act) => {
        const { x, y, width, height } = await page.locator(`.drop.${act}`).boundingBox();
        return [x + width / 2, y + height * 0.6];
      };
      const [tx, ty] = await middle('tether'),
        jump = await middle('jump'),
        finger = await t.fingers();
      const now = async () => {
        await page.waitForTimeout(60);
        const p = await t.player();
        return { ...p.now, presses: p.jump, yaw: p.yaw };
      };
      await finger.down(1, 160, 260);
      await finger.move(1, 160, 180);
      assert.ok((await now()).mz > 0.99, 'full tilt is a sprint');
      await finger.down(2, tx, ty);
      await finger.move(2, tx - 60, ty);
      await finger.move(2, tx - 90, ty);
      await finger.down(3, ...jump);
      let p = await now();
      assert.deepEqual([p.tether, p.jump, p.presses, p.mz > 0.99], [true, true, 1, true]);
      assert.ok(p.yaw > 0.2, 'the finger on the tether also aims');
      await finger.up(1, 160, 180); // the running thumb lifts first
      p = await now();
      assert.deepEqual([p.mz, p.tether, p.jump], [0, true, true]);
      await finger.up(3, ...jump);
      await finger.down(4, 200, 250);
      await finger.move(4, 200, 330); // a new thumb, backwards
      p = await now();
      assert.deepEqual([p.mz < -0.99, p.tether, p.jump], [true, true, false]);
      await finger.up(2, tx - 90, ty);
      await finger.up(4, 200, 330);
      p = await now();
      assert.deepEqual([p.mz, p.tether, p.jump], [0, false, false]);
      assert.equal(await page.evaluate(() => visualViewport.scale), 1, 'no zoom');
      await page.tap('.stop');
      await t.mode('pause');
      await page.tap('text=Photo mode');
      await t.mode('photo');
      await page.waitForTimeout(300);
      const { yaw } = await now();
      await finger.down(5, 700, 60);
      await finger.move(5, 600, 60);
      await finger.up(5, 600, 60);
      assert.ok((await now()).yaw > yaw + 0.3, 'photo mode can look around too');
    },
    { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true },
  );

  await check('a gamepad plays and drives the menus', 'title', async (page, t) => {
    await page.evaluate(() => {
      const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }));
      window.pad = { connected: true, mapping: 'standard', id: 'Xbox', axes: [0, 0, 0, 0], buttons };
      navigator.getGamepads = () => [null, window.pad];
      dispatchEvent(new Event('gamepadconnected'));
    });
    const press = async (button) => {
      for (const value of [1, 0]) {
        await page.evaluate(
          ([i, v]) => {
            window.pad.buttons[i] = { value: v, pressed: v > 0 };
          },
          [button, value],
        );
        await page.waitForTimeout(60);
      }
    };
    await press(15);
    assert.equal(await t.focus(), 'Settings');
    await press(14);
    await press(0);
    await t.mode('play');
    assert.equal((await t.player()).jump, 0, 'the button that confirmed the menu does not also jump');
    await press(0);
    assert.equal((await t.player()).jump, 1);
    await page.evaluate(() => {
      window.pad.axes = [0.05, -1, 0.06, 0];
      window.pad.buttons[7] = { value: 1, pressed: true };
    });
    await page.waitForTimeout(80);
    const { now, yaw } = await t.player();
    assert.deepEqual([now.mz > 0.99, now.tether, yaw], [true, true, 0], 'and a worn stick does not drift');
    await press(9);
    await t.mode('pause');
  });

  await check('sliders and choices with the mouse', 'settings', async (page) => {
    const box = await page.locator('input[aria-label="Rain"]').boundingBox();
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    assert.ok(Math.abs((await page.evaluate(() => preview.settings.rain)) - 0.25) <= 0.05);
    await page.click('text=Ultra');
    assert.equal(await page.evaluate(() => preview.settings.quality), 'ultra');
    assert.ok((await page.evaluate(() => preview.calls)).includes('quality "ultra"'));
  });

  await check('photo mode: letters fly, the panel keeps its keys, one tap brings it back', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    await page.keyboard.press('KeyP');
    await t.mode('photo');
    await page.waitForTimeout(300);
    await page.click('text=Storm');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(60);
    assert.equal((await t.player()).now.mz, 1);
    await page.keyboard.up('KeyW');
    await page.keyboard.press('ArrowLeft');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Take picture')]);
    assert.match(download.suggestedFilename(), /^rainline \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/);
    assert.deepEqual((await t.calls()).slice(-3), ['photo {"weather":"storm"}', 'photo {"weather":"hail"}', 'photo {"shoot":true}']);
    await page.keyboard.press('KeyH');
    await page.waitForSelector('#ui.hidden');
    await page.mouse.click(500, 200);
    await page.waitForSelector('#ui:not(.hidden)');
    await page.keyboard.press('Escape');
    await t.mode('play');
    await page.keyboard.press('KeyP');
    await t.mode('photo');
    await page.keyboard.press('KeyP');
    await t.mode('play');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => preview.state.mode), 'play', 'P leaves as well, and does not come straight back');
  });

  await check('the result can be copied, or at least selected', 'ending', async (page) => {
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => {
        window.copied = text;
      };
    });
    await page.click('text=Copy result');
    const text = await page.evaluate(() => window.copied);
    assert.match(text, /14:32/);
    assert.match(text, /http:\/\/127/);
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('no'));
      document.execCommand = () => false;
    });
    await page.click('text=Copy result');
    await page.waitForSelector('.share:not([hidden])');
    const selected = await page.evaluate(() => {
      const { value, selectionStart, selectionEnd } = document.querySelector('.share');
      return value.slice(selectionStart, selectionEnd);
    });
    assert.equal(selected, text);
  });

  await check('hints appear once and stay away when the move is known', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    const shown = await page.evaluate(() => {
      const { ui, state, later, bus } = preview,
        seen = [];
      const run = (seconds) => {
        for (let t = 0; t < seconds; t += 0.25) {
          later(0.25);
          const text = document.querySelector('.subtitle.on.hint')?.textContent;
          if (text && seen.at(-1) !== text) seen.push(text);
        }
      };
      run(4);
      state.speed = 8;
      run(9); // told to run, runs, is told to jump
      bus.emit('jump', { kind: 'ground' });
      run(12);
      bus.emit('tether-on', {});
      state.aim = { ok: true };
      bus.emit('jump', {});
      run(12); // finds the tether alone
      return [seen, ui.coach.known.has('tether')];
    });
    assert.equal(shown[0].length, 2, shown[0].join(' | '));
    assert.match(shown[0][1], /^Space to jump/);
    assert.equal(shown[1], true);
  });

  await check('a hint waits until nobody is talking', 'title', async (page, t) => {
    await page.keyboard.press('Enter');
    await t.mode('play');
    const [during, after] = await page.evaluate(() => {
      const text = () => document.querySelector('.subtitle.on')?.textContent ?? '';
      preview.bus.emit('say', { text: 'If you are reading this, I went up.', dur: 12, who: 'Wren' });
      preview.later(11);
      const first = text();
      preview.later(2.5);
      return [first, text()];
    });
    assert.match(during, /I went up/);
    assert.match(after, /W A S D to run/);
  });

  await check('the marker points to the side we should turn to', 'play', async (page) => {
    const side = (goal) =>
      page.evaluate((o) => {
        Object.assign(preview.state.objective, o);
        preview.later(2);
        const box = document.querySelector('.gem').getBoundingClientRect();
        return [(box.x + box.width / 2) / innerWidth, (box.y + box.height / 2) / innerHeight];
      }, goal);
    assert.ok((await side({ x: 0.9, y: 0.5, behind: true }))[0] > 0.9, 'behind, to the right');
    assert.ok((await side({ x: 0.1, y: 0.5, behind: true }))[0] < 0.1, 'behind, to the left');
    assert.ok((await side({ x: 0.5, y: 0.5, behind: true }))[1] > 0.85, 'right behind us');
    assert.ok((await side({ x: 0.5, y: -3, behind: false }))[1] < 0.2, 'above');
    const [x, y] = await side({ x: 0.3, y: 0.6, behind: false });
    assert.ok(Math.abs(x - 0.3) < 0.01 && Math.abs(y - 0.6) < 0.01, 'in view it sits on the goal');
  });

  await check('losing the graphics card in the middle of a game is explained', 'play', async (page) => {
    await page.evaluate(() => {
      preview.step = () => {};
      preview.ui.fail('Reload the page to carry on.');
    });
    await page.waitForSelector('.trouble.on');
    assert.match(await page.textContent('.trouble'), /Reload the page/);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.tide')).visibility === 'visible');
    await Promise.all([page.waitForEvent('load'), page.click('.trouble .item')]);
  });

  await check('an idle interface leaves the page alone', 'play', async (page) => {
    await page.waitForTimeout(1500);
    const writes = await page.evaluate(async () => {
      let count = 0;
      const { later, state } = preview,
        pause = () => new Promise((r) => setTimeout(r, 50));
      const watch = new MutationObserver((list) => {
        count += list.length;
      });
      watch.observe(document.getElementById('ui'), { subtree: true, attributes: true, childList: true, characterData: true });
      later(12);
      await pause();
      count = 0;
      later(5);
      await pause();
      const idle = count;
      count = 0;
      for (let i = 0; i < 60; i++) {
        state.objective.x = 0.5 + i * 0.002;
        later(1 / 60);
      }
      await pause();
      return { idle, moving: count };
    });
    const cdp = await page.context().newCDPSession(page),
      heap = async () => (await cdp.send('Runtime.getHeapUsage')).usedSize;
    const spin = (n) =>
      page.evaluate((times) => {
        const { ui, state } = preview,
          t = performance.now();
        for (let i = 0; i < times; i++) ui.update(1 / 60, state);
        return (performance.now() - t) / times;
      }, n);
    await spin(20000); // let the compiler settle
    await cdp.send('HeapProfiler.collectGarbage');
    const before = await heap(),
      ms = await spin(2000),
      bytes = ((await heap()) - before) / 2000;
    console.log(`        ${writes.idle} DOM writes in 5 s of nothing, ${writes.moving} in 60 frames of a moving marker`);
    console.log(`        one update takes ${(ms * 1000).toFixed(1)} µs and leaves ${bytes.toFixed(0)} bytes of garbage`);
    assert.equal(writes.idle, 0);
    assert.ok(writes.moving <= 65);
    assert.ok(bytes < 200, `${bytes} bytes of garbage per frame`);
  });

  await check('fades cover the picture and always finish', 'play', async (page) => {
    const [took, interrupted, opacity] = await page.evaluate(async () => {
      const { ui } = preview,
        t = performance.now(),
        first = ui.fade(1, 5);
      await ui.fade(1, 0.2, 0x000000);
      const took = performance.now() - t;
      await first; // replaced by the second one, so nobody waits for it any longer
      ui.flash(0xf0432a, 0.8);
      return [took, performance.now() - t, getComputedStyle(document.querySelector('.curtain')).opacity];
    });
    assert.ok(took > 190 && interrupted < 1000);
    assert.equal(opacity, '1');
  });

  await check(
    'less motion for those who ask for it',
    'title',
    async (page) => {
      assert.equal(await page.evaluate(() => preview.settings.motion), 0.35);
    },
    { reducedMotion: 'reduce' },
  );

  await b.close();
  console.log(failed ? `${failed} failed` : 'all good');
  process.exitCode = failed ? 1 : 0;
}

/** Shorthands for one page (or frame). */
function tools(page) {
  return {
    calls: () => page.evaluate(() => preview.calls),
    player: () => page.evaluate(() => structuredClone(preview.player)),
    mode: (mode) => page.waitForFunction((m) => preview.state.mode === m, mode, { timeout: 3000 }),
    focus: () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el.ariaLabel || el.textContent;
      }),
    /** Real fingers, one call per finger and change. */
    async fingers() {
      const cdp = await page.context().newCDPSession(page);
      const send = (type) => (id, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ id, x, y }] });
      return { down: send('touchStart'), move: send('touchMove'), up: send('touchEnd') };
    },
  };
}
