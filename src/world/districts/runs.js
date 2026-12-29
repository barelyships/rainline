// The surf runs: glass gutters that bring the rain down from the skyscrapers. Every one of them starts at a red gate next to a gallery you can climb to, and ends
// somewhere worth arriving at. Nobody has to use them, but they are the fastest way across town.
import { PAL } from '../kit.js';
import { vadd, vmul, vnorm, vsub } from '../../core/m.js';
import { catcher, helix, smoothPath } from '../catchers.js';
import { gangway } from '../future.js';
import * as life from '../props-life.js';

/** A small deck behind the upper end of a gutter, the red gate that says what it is for, and a gangway to it from `from`. */
function gate(k, pts, from) {
  const d = vnorm(vsub(pts[1], pts[0])),
    f = vnorm([d[0], 0, d[2]]),
    y = pts[0][1] + 0.22,
    c = vadd(pts[0], vmul(f, -2.3)),
    yaw = Math.atan2(f[0], f[2]);
  k.at([c[0], y, c[2]], yaw, () => {
    // +z leads into the gutter
    k.box(0, -0.2, 0, 4.4, 0.2, 5, { m: 'grate', c: PAL.none });
    k.box(0, -0.42, 0, 4.6, 0.22, 5.2, { m: 'stucco', c: 0xe2dfd8, col: false });
    k.box(0, -0.24, 2.56, 4.4, 0.05, 0.03, { m: 'emit', c: PAL.lampSoft, e: 2, col: false });
    life.redFrame(k, 0, 2.2, { w: 3.2, h: 2.9, lamp: true });
    k.light(0, 2.5, 1.2, PAL.lampSoft, 1.4, 11, { halo: 1.2 });
    k.box(0, 0.004, 1.2, 0.5, 0.006, 1.6, { m: 'runner', c: PAL.vermilion, col: false, lod: 1 });
  });
  if (from) {
    const side = Math.sign((from[0] - c[0]) * f[2] - (from[2] - c[2]) * f[0]) || 1,
      along = (from[0] - c[0]) * f[0] + (from[2] - c[2]) * f[2];
    const back = along < -2.4 && Math.abs((from[0] - c[0]) * f[2] - (from[2] - c[2]) * f[0]) < 2.4;
    gangway(k, from, back ? vadd([c[0], y, c[2]], vmul(f, -2.3)) : [c[0] + f[2] * side * 2, y, c[2] - f[0] * side * 2], { w: 2 });
  }
}

/** One run: the gutter, its gate, and a view of it. */
function run(k, name, pts, { from = null, ...o } = {}) {
  const first = k.colliders.length;
  catcher(k, pts, { name, ...o });
  gate(k, pts, from);
  Object.assign(k.surfs.at(-1), { first, last: k.colliders.length });
}

export function runs(k, has = () => true) {
  // Down from the crown of the Honeycomb, nearly five times round it, and out over the roofs to the lantern on Glasshouse Hill
  if (has('glasshouse'))
    run(
      k,
      'The Helter Skelter',
      [
        ...helix(-219, -192, 21.8, 177.6, 80, -4.75, Math.PI / 2),
        ...smoothPath(
          [
            [-219, 80, -213.8],
            [-203, 77.2, -213.2],
            [-184, 73.2, -208],
            [-168, 69.6, -199],
            [-155, 67.2, -190.5],
          ],
          4,
        ).slice(1),
      ],
      { from: [-207.9, 178.03, -194.3], legs: 0, rims: 0xcfffe0 },
    );
  // From the terrace of the Corkscrew into the largest mirror in town
  if (has('cisterns') && has('lanternway'))
    run(
      k,
      'The Long Drink',
      smoothPath(
        [
          [220, 89.6, -58],
          [229, 84.5, -38],
          [222, 79, -13],
          [231, 73, 12],
          [224, 66, 33],
          [215, 61.4, 47],
          [211, 60.1, 55],
        ],
        4,
      ),
      { from: [218.6, 90.15, -67.3], legs: 30, rims: 0xcfeaff },
    );
  // From the far tower of the Old Bridge over the harbour to the filter beds
  if (has('bridge') && has('cisterns'))
    run(
      k,
      'The Undertow',
      smoothPath(
        [
          [346.5, 88.6, 231],
          [334, 83, 212],
          [313, 76.5, 197],
          [292, 69.5, 188],
          [272, 62, 178],
          [256, 54.6, 166],
          [249, 52, 157],
        ],
        4,
      ),
      { from: null, legs: 40, rims: 0xcfeaff },
    );
  // Out of the crown of the old oak, over the islands and back to the city
  if (has('meadow') && has('glasshouse'))
    run(
      k,
      'The Long Way Home',
      smoothPath(
        [
          [-3.6, 80.85, -353],
          [-22, 79, -338],
          [-46, 77.4, -310],
          [-73, 75.4, -291],
          [-100, 72.6, -281],
          [-113, 69, -262],
          [-106, 64.8, -243],
          [-101, 63.4, -232],
        ],
        4,
      ),
      { from: null, legs: 34, rims: 0xffe2b0 },
    );
  // From Meridian House through the neon of Broadwater, under the cables and the screens, to the market that nobody finds from above
  if (has('lanternway') && has('midtown'))
    run(
      k,
      'Neon Gutter',
      smoothPath(
        [
          [100, 68.2, -93],
          [104, 60.2, -108],
          [109, 52, -126],
          [106, 47.3, -146],
          [103, 43.8, -164],
          [107, 41.2, -184],
          [109, 38.7, -203],
          [107.4, 36.9, -218],
        ],
        4,
      ),
      { from: [97.5, 68.75, -88], legs: 26, rims: 0xff9ad0 },
    );
  // From Halyard House to midtown, for everybody who is late
  if (has('saltmarket') && has('midtown'))
    run(
      k,
      'The Short Cut',
      smoothPath(
        [
          [81, 89.6, 187],
          [73, 83.5, 170],
          [80, 76.5, 151],
          [67, 69, 133],
          [53, 62.2, 119],
          [47.5, 57.6, 108.5],
        ],
        4,
      ),
      { from: [82.4, 90.15, 194.3], legs: 30, rims: PAL.lampSoft },
    );
}
