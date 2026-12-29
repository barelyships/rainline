// Plays the whole game in Node, from Wren's roof to the kettle: a bot runs from lantern to lantern through the finished city with the real story engine,
// trains and all, then a runner climbs the Spire. Prints what happened when.     node tools/journey.mjs [--verbose]
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { Autopilot } from '../src/player/autopilot.js';
import { Traffic } from '../src/game/traffic.js';
import { Weather } from '../src/game/weather.js';
import { Director } from '../src/game/director.js';
import { Settings } from '../src/core/settings.js';
import { Bus } from '../src/core/events.js';
import { Runner } from './runner.mjs';
import * as lines from '../src/world/districts/lines.js';
import { args } from './lib.mjs';

const DT = 1 / 120,
  a = args(),
  T0 = performance.now(),
  kit = new Kit();
build(kit);
const world = new CollisionWorld(kit.colliders);
console.log(
  `the city stands after ${((performance.now() - T0) / 1000).toFixed(1)} s: ${kit.inst.length} pieces, ${kit.colliders.length} solid, ${kit.lights.length} lamps`,
);
const bus = new Bus(),
  traffic = new Traffic(kit, bus),
  player = new Player(world, kit, bus),
  weather = new Weather(bus),
  director = new Director({ kit, player, weather, bus, settings: new Settings(), world });
player.movers = traffic.movers;
let t = 0,
  falls = 0;
const clock = () => `${String(Math.floor(t / 60)).padStart(2)}:${String(Math.floor(t % 60)).padStart(2, '0')}`,
  tell = (...x) => console.log(clock(), ...x);
bus.on('lantern', (e) => tell(`lantern ${e.count}: ${e.id}`));
bus.on('upgrade', (e) => tell('  upgrade', JSON.stringify(e)));
bus.on('note', (e) => tell(`  note ${e.id} (${e.found}/${e.total})`));
bus.on('ending', (e) => tell('  ending:', e.phase));
bus.on('splash', () => {
  falls++;
});
bus.on('objective', (e) => a.verbose && tell('  goal:', e.text));
bus.on('say', (e) => a.verbose && tell(`  "${e.text}"`));
const step = (keys) => {
  t += DT;
  traffic.step(t, player.pos);
  player.step(DT, keys);
  if (Math.round(t * 120) % 4 === 0) weather.update(DT * 4);
  director.step(DT);
};

const start = kit.spawns.find((s) => s.id === 'start');
player.teleport(...start.p, start.yaw);
director.begin(true);
const reversed = (name) => [...kit.paths[name]].reverse(),
  way = (...parts) => parts.flat();
const LEGS = [
  // the ways a player would find by following the swift
  ['saltmarket', kit.paths['first-light']],
  [
    'gantries',
    way(kit.paths['saltmarket-gantries'], kit.paths['gantries-saltmarket'], [
      [-187, 78, 80],
      [-203, 83.5, 79],
    ]),
  ],
  ['glasshouse', way(reversed('gantries-glasshouse'), kit.paths['glasshouse-gantries'], [[-140, 70.5, -181]])],
  ['lanternway', way(reversed('glasshouse-lanternway'), kit.paths['lanternway-glasshouse'], [[139, 67.5, -180]])],
  ['cisterns', way(reversed('lanternway-cisterns'), kit.paths['cisterns-lanternway'], [[205, 63.5, 82]])],
];
for (const [id, pts] of LEGS) {
  const bot = new Autopilot(player, world, kit, { style: 0.4, seed: 3 }),
    lantern = director.lanterns.find((l) => l.id === id),
    from = t,
    was = falls;
  bot.follow(pts, { timeout: 90 });
  while (!lantern.lit && t - from < 240) {
    if (bot.done || bot.failed)
      bot.follow(
        [
          [lantern.p[0], lantern.p[1] - 1.5, lantern.p[2] + 2.4],
          [lantern.p[0] + 2.4, lantern.p[1] - 1.5, lantern.p[2]],
        ],
        { timeout: 40 },
      );
    step(bot.step(DT));
  }
  if (!lantern.lit) {
    tell(`FAILED to light ${id}; stuck at ${[player.pos.x, player.pos.y, player.pos.z].map((v) => v.toFixed(1))}`);
    process.exit(1);
  }
  tell(`  took ${(t - from).toFixed(0)} s, ${falls - was} falls`);
  for (let i = 0; i < 6 * 120; i++)
    step(bot.idle ?? { mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false });
}
for (let i = 0; i < 30 * 120; i++)
  step({ mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false }); // Wren has things to say
player.teleport(...lines.CLIMB_START.p, lines.CLIMB_START.yaw);
tell('at the foot of the wind shaft, tether charges:', player.maxCharges);
const runner = new Runner(player, lines.THE_CLIMB);
while (!runner.done && !runner.failed) step(runner.step(DT));
if (runner.failed) {
  tell('FAILED on the climb:', runner.late);
  process.exit(1);
}
for (let i = 0; i < 40 * 120; i++) step(runner.step(DT));
tell(director.ending === 'done' ? 'THE END' : `the ending stopped at "${director.ending}"`, JSON.stringify(director.stats()));
process.exit(director.ending === 'done' ? 0 : 1);
