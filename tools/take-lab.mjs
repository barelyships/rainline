// Rehearses a take without a browser and says what is wrong with it. That takes seconds, a preview takes half an hour.
//   node tools/take-lab.mjs docs/trailer/one-take.json                 a line for every half second, then the faults
//   node tools/take-lab.mjs take.json --from 3 --to 9 --every 0.1      a closer look
// Also a module: const { check } = await lab(); check({ from, legs }, { seconds, time }) -> { log, marks, shots, faults, score, ... }
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { build } from '../src/world/city.js';
import { Kit } from '../src/world/kit.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { Autopilot } from '../src/player/autopilot.js';
import { Traffic } from '../src/game/traffic.js';
import { Bus } from '../src/core/events.js';
import { Stunt, rehearse, operate, begin, RATE } from './take.mjs';
import { film, faults, score, Scenery } from './critic.mjs';

export async function lab() {
  const kit = new Kit();
  build(kit);
  const world = new CollisionWorld(kit.colliders),
    still = [...kit.anchors],
    scenery = new Scenery(kit);
  const make = (take, time0, heard) => () => {
    const city = Object.assign(Object.create(Object.getPrototypeOf(kit)), kit, { anchors: [...still] }),
      trains = new Traffic(city, null),
      bus = new Bus(),
      p = new Player(world, city, bus);
    let time = time0,
      n = 0;
    p.movers = trains.movers;
    p.maxCharges = p.charges = 3;
    p.range = 55;
    p.autoHop = true;
    trains.step(time, null);
    begin(p, take.from, trains);
    if (heard) bus.on('*', (name, e) => heard.push([n / RATE, name, e]));
    const stunt = new Stunt({ player: p, world, kit: city, legs: take.legs, Autopilot });
    return {
      player: p,
      stunt,
      bus,
      world,
      scenery,
      trains,
      tick: () => {
        n++;
        trains.step((time += 1 / RATE), p.pos);
      },
    };
  };
  /** take: { from, legs, operator }. quick: only the body, no camera and no faults. */
  const check = (take, { seconds = 20, time = 0, quick = false, free = null, stop = true } = {}) => {
    const heard = [],
      steps = Math.ceil(seconds * RATE),
      r = rehearse(make(take, time, heard), steps),
      end = r.marks.find((m) => m.i === take.legs.length)?.from ?? steps,
      n = stop ? Math.min(steps, end + 1) : steps;
    const res = { ...r, heard, seconds: n / RATE, done: end < steps, end: end / RATE };
    if (quick) return res;
    const look = operate(r, take.legs, take.operator),
      shots = film(make(take, time), look, n),
      list = faults(shots, { free: free ?? take.legs.flatMap((l, i) => (l.sweep || l.wait != null ? [i] : [])) });
    return { ...res, look, shots, faults: list, score: score(shots, list) };
  };
  return { kit, world, scenery, check, RATE };
}

/** A table of what happens: every = seconds between two lines. */
export function table(r, { from = 0, to = Infinity, every = 0.5 } = {}) {
  const line = (s) => {
    const q = r.log[Math.min(r.log.length - 1, Math.round(s.t * RATE) - 1)],
      heard = r.heard
        .filter(([t, name]) => t > s.t - every && t <= s.t && !['step', 'wallstep', 'updraft'].includes(name))
        .map(([, name, e]) => (e?.on === false ? `${name}-end` : name));
    return (
      `${s.t.toFixed(2).padStart(6)} leg ${s.leg}.${s.step}`.padEnd(16) +
      `${s.state.padEnd(8)} at ${[q.x, q.y, q.z]
        .map((v) => v.toFixed(1))
        .join(' ')
        .padEnd(
          19,
        )} ${s.speed.toFixed(0).padStart(3)} m/s  view ${((((s.yaw * 180) / Math.PI) % 360) + 360).toFixed(0).padStart(4)}°${((s.pitch * 180) / Math.PI).toFixed(0).padStart(4)}°  free ahead ${s.mid.toFixed(0).padStart(3)} m  close ${(s.close * 100).toFixed(0).padStart(3)} %  open ${(s.open * 100).toFixed(0).padStart(3)} %  ${[...new Set(heard)].join(' ')}`
    );
  };
  let next = from;
  for (const s of r.shots) {
    if (s.t < next - 1e-6 || s.t > to) continue;
    console.log(line(s));
    next = s.t + every - 1e-6;
  }
  console.log(
    `\n${r.failed ? `FAILED: ${r.why}` : r.done ? `done after ${r.end.toFixed(2)} s` : 'not finished in this time'}${r.lost >= 0 ? `, LOST after ${(r.lost / RATE).toFixed(2)} s` : ''}; legs at ${r.marks.map((m) => (m.from / RATE).toFixed(1)).join(' ')}`,
  );
  for (const f of r.faults) console.log(`  ${f.from.toFixed(2)}-${f.to.toFixed(2)}  ${f.what} (${f.much.toFixed(2)})`);
  console.log(
    `average speed ${r.score.speed.toFixed(1)} m/s, ${(r.score.open * 100).toFixed(0)} % open view, faults ${r.score.faults.toFixed(1)}, score ${r.score.total.toFixed(1)}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2],
    opt = (name, d) => (process.argv.includes(`--${name}`) ? Number(process.argv[process.argv.indexOf(`--${name}`) + 1]) : d),
    f = JSON.parse(await readFile(file, 'utf8')),
    s = f.shots?.[0] ?? f,
    { check } = await lab();
  table(check(s.take ?? s, { seconds: opt('seconds', s.seconds ?? 20), time: s.time ?? 0, stop: !s.shots }), {
    from: opt('from', 0),
    to: opt('to', Infinity),
    every: opt('every', 0.5),
  });
}
