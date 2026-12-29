// Plays routes through a world with the autopilot, in Node and faster than real time. Level builders use it to prove that their lines work.
//
//   node tools/playtest.mjs                                                          random roofs of a generated test city
//   node tools/playtest.mjs --world src/world/city.js --area saltmarket --runs 10    random roofs of a real area
//   node tools/playtest.mjs --world src/world/city.js --from start --to saltmarket   between two named places: spawn, lantern, note, view, roof or x,y,z
//   node tools/playtest.mjs --world src/world/city.js --path tenements               along a route recorded with kit.path(); --path all plays every one
//
// Options: --foot (no tether), --charges 1..3, --timeout seconds per leg, --style 0..1 (1 = shows off), --seed n, --verbose (what it did and why).
// Prints one line per route and exits with 1 when a route could not be finished.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Kit, F } from '../src/world/kit.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { Autopilot, routeMap } from '../src/player/autopilot.js';
import { Bus } from '../src/core/events.js';
import { rng } from '../src/core/rng.js';
import { args } from './lib.mjs';

const DT = 1 / 120;

// ---- the test city --------------------------------------------------------------------------------------------------

/**
 * A small city with a bit of everything the movement code has to cope with: rotated buildings, parapets with openings, stair huts, tanks,
 * pipes, crates, chairs, railings, ramps, planks, awnings, slippery roofs, ziplines, updrafts, springboards and floating tether nodes.
 */
export function testCity(k, { seed = 1, size = 5 } = {}) {
  const r = rng(`test-city-${seed}`),
    step = 30,
    roofs = [];
  k.district = 'test';
  for (let i = 0; i < size; i++)
    for (let j = 0; j < size; j++) {
      const w = r.range(18, 26),
        d = r.range(18, 26),
        top = Math.round(40 + 9 * Math.sin(i * 1.3 + seed) + 7 * Math.cos(j * 1.1) + r.range(-3, 3));
      const parapet = r.pick([0, 0.5, 0.9, 0.9, 1.1]),
        sides = ['n', 's', 'e', 'w'];
      const b = k.building({
        x: (i - (size - 1) / 2) * step + r.range(-1.5, 1.5),
        z: (j - (size - 1) / 2) * step + r.range(-1.5, 1.5),
        w,
        d,
        top,
        yaw: r.chance(0.3) ? r.range(-0.35, 0.35) : 0,
        parapet,
        gaps: sides.filter(() => r.chance(0.4)).map((side) => ({ side, at: r.range(-4, 4), w: 3 })),
        style: 'punch',
      });
      roofs.push(b);
      b.on(() => furnishRoof(k, r, w, d));
      k.spawn(`roof-${i}-${j}`, ...b.p(0, 0.05, 0), r.range(-3, 3));
    }
  connectRoofs(k, r, roofs, size);
  return roofs;
}

/** Leaves the middle free, so that every roof has a place to start from. */
function furnishRoof(k, r, w, d) {
  const spots = [
    [-0.3, -0.3],
    [0.3, -0.3],
    [-0.3, 0.3],
    [0.3, 0.3],
    [0, -0.33],
    [0, 0.33],
    [-0.34, 0],
    [0.34, 0],
  ];
  for (const [u, v] of spots) if (r.chance(0.75)) k.at([u * w, 0, v * d], r.chance(0.5) ? 0 : r.range(-1, 1), () => r.pick(FURNITURE)(k, r));
}

const FURNITURE = [
  (k, r) => k.box(0, 0, 0, r.range(1, 2.6), r.range(0.5, 1.6), r.range(1, 2.6), { m: 'metal' }), // air handler
  (k, r) => {
    for (let i = 0; i < 5; i++) k.box(r.range(-1.2, 1.2), 0, r.range(-1.2, 1.2), 0.6, r.range(0.3, 0.9), 0.6, { m: 'wood', yaw: r() * 3 });
  }, // crates
  (k) => {
    for (const x of [-0.6, 0.6]) {
      k.box(x, 0, 0, 0.45, 0.45, 0.45, { m: 'wood' });
      k.box(x, 0.45, -0.2, 0.45, 0.5, 0.05, { m: 'wood' });
    }
  }, // chairs
  (k) => {
    k.box(0, 0, 0, 3, 2.8, 3.4);
    k.box(0, 2.8, 0, 3.4, 0.2, 3.8);
  }, // stair hut with an overhanging lid
  (k, r) => k.pipe([-2.5, r.range(0.4, 1.3), 0], [2.5, r.range(0.4, 1.3), 0.4], r.range(0.12, 0.35)), // pipe to vault or slide under
  (k) => {
    for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) k.cyl(x, 0, z, 0.12, 2.2, { m: 'metal' });
    k.cyl(0, 2.2, 0, 3, 3.6, { m: 'wood' });
    k.cyl(0, 5.8, 0, 3.2, 0.2);
  }, // water tank on legs
  (k) => k.box(0, 0, 0, 0.4, 3.4, 6), // free-standing wall
  (k) => {
    k.wedge(0, 0, 0, 2.6, 1.4, 4);
    k.wedge(0, 0, 4.2, 2.6, 1.4, 4, { yaw: Math.PI });
  }, // skylight, two ramps
  (k) => {
    for (let i = -2; i <= 2; i++) k.box(i, 0, 0, 0.05, 1, 0.05, { m: 'metal', f: F.THIN });
    k.beam([-2, 1, 0], [2, 1, 0], 0.06, 0.06, { col: true, f: F.THIN });
  }, // railing
  (k) => {
    for (const x of [-1.5, 1.5]) k.box(x, 0, 0, 0.3, 1.02, 3);
    k.box(0, 1.02, 0, 3.6, 0.25, 3);
  }, // low duct bridge: slide under it
  (k, r) => {
    for (let i = 0; i < 4; i++) k.cyl(r.range(-1, 1), 0, r.range(-1, 1), r.range(0.15, 0.4), r.range(0.4, 2.4), { m: 'metal' });
  }, // vents and posts
  (k, r) => k.spring(0, 0, 0, 0.9, r.range(11, 14)),
  (k) => k.box(0, 0, 0, 3, 0.6, 3, { m: 'cloth', f: F.SOFT }),
];

function connectRoofs(k, r, roofs, size) {
  for (let i = 0; i < roofs.length; i++) {
    const a = roofs[i],
      right = i + size < roofs.length ? roofs[i + size] : null,
      below = (i + 1) % size ? roofs[i + 1] : null;
    if (right && r.chance(0.35)) k.ramp(a.p(a.w / 2 - 0.4, 0.05, 2), right.p(-right.w / 2 + 0.4, 0.05, 2), 1.2, 0.15, { m: 'runner' }); // gangway
    if (below && r.chance(0.4)) {
      const [hi, lo] = a.top > below.top ? [a, below] : [below, a];
      k.zip(hi.p(3, 3.6, 0), lo.p(3, 3, 0), 0.6);
    }
    if (right && r.chance(0.4)) k.anchor((a.x + right.x) / 2, Math.max(a.top, right.top) + 7, a.z, 'buoy');
    if (r.chance(0.2)) k.updraft(a.x + a.w / 2 + 2, a.top - 12, a.z, 2.2, r.range(12, 18), 15);
    if (r.chance(0.25)) k.box(a.x - a.w / 2 - 1.4, a.top - 3.2, a.z, 2.4, 0.15, 5, { m: 'cloth', f: F.SOFT }); // awning
  }
}

// ---- playing --------------------------------------------------------------------------------------------------------

/** Plays one route and reports how it went. stops: [[x, y, z], ...], the first one is where it starts. */
export function play({ kit, world }, name, stops, { foot = false, charges = 1, timeout = 60, style = 0.4, seed = 1, yaw = 0 } = {}) {
  const bus = new Bus(),
    player = new Player(world, kit, bus),
    moves = {};
  player.charges = player.maxCharges = charges;
  player.teleport(...stops[0], yaw);
  bus.on('*', (event, p) => {
    const move = MOVES[event]?.(p);
    if (move) moves[move] = (moves[move] ?? 0) + 1;
  });
  const bot = new Autopilot(player, world, kit, { tether: !foot, style, seed });
  bot.follow(stops.slice(1), { timeout });
  let top = 0;
  while (!bot.done && !bot.failed) {
    player.step(DT, bot.step(DT));
    top = Math.max(top, player.speed);
  }
  const length = stops.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - stops[i - 1][0], p[2] - stops[i - 1][2]) : 0), 0);
  return {
    name,
    ok: bot.done,
    length,
    climb: stops.at(-1)[1] - stops[0][1],
    time: bot.time,
    falls: bot.falls,
    stuck: bot.log.filter((l) => l.what === 'stuck').length,
    top,
    moves,
    log: bot.log,
  };
}

const MOVES = {
  jump: (p) => (p.kind === 'ground' ? 'jump' : `${p.kind} jump`),
  vault: () => 'vault',
  mantle: () => 'mantle',
  climb: () => 'climb',
  wallrun: () => 'wallrun',
  'tether-on': () => 'tether',
  zip: (p) => p.on && 'zipline',
  updraft: (p) => p.on && 'updraft',
  slide: (p) => p.on && 'slide',
  roll: () => 'roll',
};

const COLUMNS = [
  ['route', 34],
  ['length', 8],
  ['climb', 7],
  ['time', 8],
  ['falls', 6],
  ['stuck', 6],
  ['top', 7],
];
const cell = (text, width, i) => (i ? String(text).padStart(width) : String(text).slice(0, width).padEnd(width));
const tableHead = () => `      ${COLUMNS.map(([name, w], i) => cell(name, w, i)).join('')}  moves`;
function tableRow(r) {
  const values = [
    r.name,
    `${r.length.toFixed(0)} m`,
    `${r.climb >= 0 ? '+' : ''}${r.climb.toFixed(0)} m`,
    `${r.time.toFixed(1)} s`,
    r.falls,
    r.stuck,
    `${r.top.toFixed(0)} m/s`,
  ];
  return `${r.ok ? 'ok   ' : 'FAIL '} ${values.map((v, i) => cell(v, COLUMNS[i][1], i)).join('')}  ${Object.entries(r.moves)
    .map(([k, n]) => `${n} ${k}`)
    .join(', ')}`;
}

// ---- command line ---------------------------------------------------------------------------------------------------

/** Turns a name or "x,y,z" into a place to stand. */
function place(kit, name) {
  if (/^-?[\d.]+,-?[\d.]+,-?[\d.]+$/.test(name)) return { p: name.split(',').map(Number) };
  const roof = kit.roofs.find((r) => r.name === name);
  const found =
    kit.spawns.find((s) => s.id === name) ??
    kit.lanterns.find((l) => l.id === name) ??
    kit.notes.find((n) => n.id === name) ??
    kit.marks[name] ??
    (roof && { p: [roof.x, roof.top, roof.z] });
  if (!found) throw new Error(`no spawn, lantern, note, view or roof called "${name}"`);
  return found;
}

/** The routes the command line asks for, as { name, stops, yaw }. */
function routes({ kit, world }, a) {
  if (a.path || a.paths) {
    // --paths a,b,c plays several
    const names = a.paths ? a.paths.split(',') : a.path === 'all' ? Object.keys(kit.paths) : [a.path];
    if (!names.length || names.some((n) => !kit.paths[n]))
      throw new Error(`no path called "${a.path}"; there are: ${Object.keys(kit.paths).join(', ') || 'none'}`);
    return names.map((name) => ({ name, stops: kit.paths[name] }));
  }
  if (a.from || a.to) {
    const from = place(kit, a.from ?? kit.spawns[0]?.id ?? ''),
      to = place(kit, a.to);
    return [{ name: `${a.from ?? 'start'} > ${a.to}`, stops: [from.p, to.p], yaw: from.yaw }];
  }
  // random pairs of neighbouring roofs, from a free spot near the middle of one to one near the middle of the other
  const r = rng(Number(a.seed ?? 1)),
    map = routeMap(world, kit),
    out = [];
  const roofs = kit.roofs
    .map((b) => ({ ...b, spot: map.nearest(b.x, b.top, b.z, 8) }))
    .filter((b) => b.spot >= 0 && Math.min(b.w, b.d) > 6 && (!a.area || b.district === a.area));
  if (roofs.length < 2) throw new Error(`no roofs to run between${a.area ? ` in ${a.area}` : ''}`);
  for (let i = 0; i < Number(a.runs ?? 6); i++) {
    const from = r.pick(roofs),
      near = roofs
        .filter((b) => b !== from)
        .sort((p, q) => Math.hypot(p.x - from.x, p.z - from.z) - Math.hypot(q.x - from.x, q.z - from.z))
        .slice(0, 24),
      to = r.pick(near);
    out.push({ name: `${from.name} > ${to.name}`, stops: [from, to].map(({ spot }) => [map.x[spot], map.y[spot], map.z[spot]]) });
  }
  return out;
}

async function main() {
  const a = args(),
    kit = new Kit(),
    module = a.world ? await import(pathToFileURL(path.resolve(a.world))) : { build: (k) => testCity(k, { seed: Number(a.seed ?? 1) }) };
  module.build(kit, a.area ? { only: [a.area] } : undefined);
  const city = { kit, world: new CollisionWorld(kit.colliders) },
    options = {
      foot: !!a.foot,
      charges: Number(a.charges ?? 1),
      timeout: Number(a.timeout ?? 60),
      style: Number(a.style ?? 0.4),
      seed: Number(a.seed ?? 1),
    };
  console.log(tableHead());
  let failed = 0;
  for (const { name, stops, yaw } of routes(city, a)) {
    const report = play(city, name, stops, { ...options, yaw });
    console.log(tableRow(report));
    if (a.verbose || !report.ok) for (const l of report.log.slice(a.verbose ? 0 : -6)) console.log('        ', JSON.stringify(l));
    if (!report.ok) failed++;
  }
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main().catch((e) => {
    console.error(e.message);
    process.exitCode = 2;
  });
