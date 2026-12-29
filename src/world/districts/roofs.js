// What stands on ordinary roofs, sorted by the kind of roof. Lists for dress() in layout.js: [width, depth, where, how many, make].
import { PAL } from '../kit.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';

const VENTS = ['cap', 'goose', 'turbine', 'mushroom', 'louvre', 'stub'],
  DOORS = [PAL.oxblood, PAL.navy, PAL.teal, PAL.ochre, PAL.green];
const small = [
  [0.9, 0.9, 'any', 4, (k, x, z) => p.vent(k, x, z, k.rand.pick(VENTS))],
  [1.7, 1.4, 'edge', 2, (k, x, z, yaw) => p.condenser(k, x, z, { yaw })],
  [1.3, 1.3, 'edge', 0.5, (k, x, z) => p.aerial(k, x, z, k.rand.range(2.6, 3.8))],
  [1.2, 1.2, 'edge', 0.4, (k, x, z, yaw) => p.crates(k, x, z, { yaw: yaw + 0.2, n: k.rand.int(2, 3) })],
];

/** Brick, tar and water towers. pw: 1 leaves the lamp over the stairs dark until the lantern burns. */
export const old = (pw = 1) => [
  [
    5,
    5,
    'corner',
    1,
    (k, x, z) =>
      p.waterTower(k, x, z, { kind: k.rand.pick(['cedar', 'cedar', 'cedar', 'steel']), yaw: k.rand.range(0.1, 0.8), r: k.rand.range(1.9, 2.4) }),
  ],
  [3.9, 4.2, 'edge', 1, (k, x, z, yaw) => p.bulkhead(k, x, z, { yaw, pw, door: k.rand.pick(DOORS) })],
  [4.4, 2.4, 'any', 0.7, (k, x, z, yaw) => p.skylight(k, x, z, { yaw, pw: 1, glow: k.rand.chance(0.7) ? 0.6 : 0 })],
  [4.8, 2.6, 'any', 1, (k, x, z, yaw) => p.airHandler(k, x, z, { yaw, w: k.rand.range(3, 4.2), h: k.rand.pick([1.3, 1.3, 1.75]) })],
  [2, 1.3, 'edge', 2, (k, x, z, yaw) => p.chimney(k, x, z, { yaw, h: k.rand.pick([1.2, 2.2, 2.6]), pots: k.rand.int(1, 3) })],
  [3.4, 1.3, 'edge', 0.6, (k, x, z, yaw) => p.condenserRack(k, x, z, { yaw, cols: 3, rows: k.rand.int(1, 2) })],
  [5.6, 2.6, 'any', 0.3, (k, x, z, yaw) => life.washing(k, x, z, { yaw, w: 4.4, lamp: false })],
  [1.7, 1.1, 'edge', 0.4, (k, x, z, yaw) => life.waterButt(k, x, z, {})],
  ...small,
];

/** Offices and hotels: machines, paving, order. */
export const office = (pw = 1) => [
  [6, 4.8, 'corner', 1, (k, x, z, yaw) => p.machineRoom(k, x, z, { yaw, pw, door: k.rand.pick(DOORS) })],
  [4.6, 4.6, 'corner', 0.6, (k, x, z, yaw) => p.coolingTower(k, x, z, { yaw, w: 3.4, d: 3.4, h: 3 })],
  [4.8, 2.6, 'any', 2, (k, x, z, yaw) => p.airHandler(k, x, z, { yaw, tint: k.rand.pick([PAL.bone, PAL.pale, PAL.sage]) })],
  [6, 1.2, 'any', 0.7, (k, x, z, yaw) => fut.heatPump(k, x, z, { yaw, n: 3 })],
  [5, 3.6, 'any', 0.4, (k, x, z, yaw) => fut.pvCanopy(k, x, z, { yaw, w: 4.8, pw: 1 })],
  [1.4, 1.4, 'edge', 0.6, (k, x, z, yaw) => fut.droneCradle(k, x, z, { yaw, pw: 1 })],
  [2.2, 2.2, 'corner', 0.5, (k, x, z) => fut.antennaMast(k, x, z, { h: k.rand.range(8, 13), pw: 1 })],
  [3.4, 1.3, 'edge', 0.6, (k, x, z, yaw) => fut.batteryCabinets(k, x, z, { yaw, n: 3 })],
  ...small.slice(0, 2),
];

/** Works, sheds and pumping stations. */
export const works = (pw = 1) => [
  [3.9, 4.2, 'edge', 1, (k, x, z, yaw) => p.bulkhead(k, x, z, { yaw, pw, door: PAL.ochre, wall: 'stucco', tint: PAL.grey })],
  [5, 5, 'corner', 0.7, (k, x, z) => p.waterTower(k, x, z, { kind: k.rand.pick(['steel', 'concrete', 'twin']), yaw: k.rand.range(0, 0.5) })],
  [4.4, 2.2, 'any', 0.7, (k, x, z, yaw) => p.boiler(k, x, z, { yaw })],
  [4, 1.4, 'edge', 1, (k, x, z, yaw) => p.cabinets(k, x, z, { yaw, n: 3, pw: 1 })],
  [2.6, 2.2, 'edge', 0.5, (k, x, z, yaw) => p.transformer(k, x, z, { yaw })],
  [2.4, 2.4, 'any', 1, (k, x, z, yaw) => p.barrels(k, x, z, { yaw, n: k.rand.int(3, 4) })],
  [1.6, 1.6, 'any', 1, (k, x, z, yaw) => p.cableDrum(k, x, z, { yaw: yaw + 0.4 })],
  [1.8, 1.6, 'any', 1, (k, x, z, yaw) => p.pallet(k, x, z, { yaw, load: k.rand.pick(['tarp', 'blocks', 'bags']) })],
  [2.2, 1.6, 'edge', 0.6, (k, x, z, yaw) => p.exhaustHood(k, x, z, { yaw, steam: 0.6 })],
  ...small.slice(0, 2),
];

/** Where things grow. */
export const garden = (pw = 1) => [
  [3.9, 4.2, 'edge', 1, (k, x, z, yaw) => p.bulkhead(k, x, z, { yaw, pw, door: PAL.green, wall: 'stucco', tint: PAL.bone })],
  [4.4, 4.4, 'corner', 0.6, (k, x, z) => life.roofTree(k, x, z, { pw: 1 })],
  [2.8, 1.4, 'any', 3, (k, x, z, yaw) => life.raisedBed(k, x, z, { yaw, crop: k.rand.pick(['tomato', 'salad', 'leeks', 'beans']) })],
  [2.6, 0.9, 'edge', 1, (k, x, z, yaw) => life.trellis(k, x, z, { yaw })],
  [1.3, 1.3, 'any', 2, (k, x, z) => life.crateTree(k, x, z, { h: k.rand.range(1.9, 2.6) })],
  [2, 1, 'edge', 2, (k, x, z, yaw) => life.pots(k, x, z, { yaw })],
  [1.7, 1.1, 'edge', 1, (k, x, z) => life.waterButt(k, x, z, {})],
  [2.6, 1, 'edge', 0.4, (k, x, z, yaw) => life.beehives(k, x, z, { yaw })],
  [2, 1, 'any', 0.5, (k, x, z, yaw) => life.bench(k, x, z, { yaw })],
  [0.9, 0.9, 'any', 2, (k, x, z) => p.vent(k, x, z, k.rand.pick(VENTS))],
];
