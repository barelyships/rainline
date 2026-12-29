// Turns a run of the bot into a list of first-person views for tools/shot.mjs, so that a route can be judged the way a player sees it.
//   node tools/flipbook.mjs --area saltmarket --path first-light --every 1.5 --out dir     (or --line FIRST_LIGHT, stage directions from districts/lines.js)     then: node tools/shot.mjs --area saltmarket --list dir/list.json
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { Autopilot } from '../src/player/autopilot.js';
import { Bus } from '../src/core/events.js';
import { Runner } from './runner.mjs';
import * as lines from '../src/world/districts/lines.js';
import { args } from './lib.mjs';

const a = args(),
  kit = new Kit(),
  dir = path.resolve(a.out ?? 'shots/flip');
build(kit, { only: a.area ? a.area.split(',') : null });
const world = new CollisionWorld(kit.colliders),
  bus = new Bus(),
  player = new Player(world, kit, bus);
player.charges = player.maxCharges = Number(a.charges ?? 1);
let bot;
if (a.line) {
  const s = kit.spawns.find((q) => q.id === (a.start ?? 'start'));
  player.teleport(...s.p, s.yaw);
  bot = new Runner(player, lines[a.line]);
} else {
  const stops = kit.paths[a.path];
  if (!stops) throw new Error(`no path ${a.path}; have ${Object.keys(kit.paths).join(' ')}`);
  player.teleport(...stops[0], Math.atan2(stops[0][0] - stops[1][0], stops[0][2] - stops[1][2]));
  bot = new Autopilot(player, world, kit, { tether: !a.foot, style: Number(a.style ?? 0.5), seed: 1 });
  bot.follow(stops.slice(1), { timeout: 60 });
}
const every = Number(a.every ?? 1.5),
  from = Number(a.from ?? 0),
  till = Number(a.till ?? 1e9),
  list = [];
let t = 0,
  next = from;
while (!bot.done && !bot.failed && t < till) {
  player.step(1 / 120, bot.step(1 / 120));
  t += 1 / 120;
  if (t < next) continue;
  next += every;
  const { pos, yaw, pitch, eyeH } = player,
    eye = [pos.x, pos.y + eyeH, pos.z],
    c = Math.cos(pitch);
  list.push({
    pos: eye,
    look: [eye[0] - Math.sin(yaw) * c * 10, eye[1] + Math.sin(pitch) * 10, eye[2] - Math.cos(yaw) * c * 10],
    lit: Number(a.lit ?? 0),
    weather: a.weather,
    fov: 68,
    time: 12 + t,
    out: path.join(dir, `${String(list.length).padStart(2, '0')}.png`),
  });
  console.log(
    `${String(list.length - 1).padStart(2, '0')}  ${t.toFixed(1)} s  ${player.state.padEnd(7)} ${player.speed.toFixed(1).padStart(4)} m/s  at ${[pos.x, pos.y, pos.z].map((v) => v.toFixed(1))}`,
  );
}
console.log(bot.done ? `done in ${t.toFixed(1)} s, ${bot.falls} falls` : `stopped after ${t.toFixed(1)} s`);
await mkdir(dir, { recursive: true });
await writeFile(path.join(dir, 'list.json'), JSON.stringify(list));
