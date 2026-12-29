// Every sign, billboard and screen in the city. Pure data, no DOM: level code picks signs from here, render/sign-atlas.js paints them.
//
//   kind    'print'   paper, vinyl, enamel or paint: never glows, wants a floodlight
//           'neon'    glass tubes on a backing
//           'channel' channel letters and lightboxes: an even glow behind acrylic
//           'led'     video screen, `frames` pictures side by side
//   x y w h place in the atlas, 0..1, y down. w is the width of ONE frame; frame k starts at x + k * w
//   aspect  width / height in the real world          size  [width, height] it was designed for, in metres
//   glow    colours of the light it throws, strongest first (for print: what bounces off it under a lamp)
//   design  [width, height] of the canvas its painter works on
//   lum     how much light it gives off compared with the brightest sign, 0..1       e  emissive strength that suits it (0 = needs a lamp)
//   wall    painted straight on brick, with the bricks in the picture
//   cut     free-standing letters and shaped boards: texels that are black in colour and in emission are holes, the rest is clearly brighter
//
// Ids are positions in the table: append new signs at the end.

/** name, kind, real width in metres, design width and height, glow, lum, extras. dense: texels per design unit in the 4096 atlas, 1 if missing. */
const TABLE = [
  // ---- billboards, 3.5:1
  ['boots', 'print', 14, 1200, 344, [0xd9a648], 0.1],
  ['tidewater', 'print', 14, 1200, 344, [0xcfd6d4], 0.13],
  ['lamps', 'print', 14, 1200, 344, [0x6d5a44], 0.03],
  ['herons', 'print', 12, 1064, 304, [0xb9c2b2], 0.1],
  // 2:1
  ['ferry', 'print', 10, 896, 448, [0x9aa79c], 0.07],
  ['pluvia', 'print', 10, 896, 448, [0xc9b694], 0.09],
  ['swim', 'print', 10, 896, 448, [0x7fb8b4], 0.09],
  ['dryseason', 'print', 10, 896, 448, [0xe08a3c], 0.09],
  // 1:1
  ['watch', 'print', 6.5, 576, 576, [0x8b8f90], 0.03],
  ['tea', 'print', 6.5, 576, 576, [0xc2583a], 0.06],
  ['cracker', 'print', 6.5, 576, 576, [0x7d8f96], 0.06],
  // 1:2.2
  ['halcyon', 'print', 4.2, 416, 912, [0x3f6c70], 0.05],
  ['petrichor', 'print', 4.2, 416, 912, [0x9a6a3c], 0.04],
  ['eel', 'print', 4.2, 416, 912, [0xd8c8a4], 0.09],
  // screens
  ['forecast', 'led', 8, 480, 240, [0x8fb4dc, 0xf2c25a], 0.7, { frames: 4, dense: 0.84 }],
  ['umbrella', 'led', 3.3, 232, 512, [0xd8d2c4, 0xe0402c], 0.75, { frames: 4, dense: 0.84 }],
  ['departures', 'led', 7.56, 672, 192, [0xffa030], 0.45, { frames: 2, dense: 0.75 }],
  // ---- neon
  ['nNoodles', 'neon', 2.8, 480, 480, [0xff5a2c, 0xffc890], 0.8],
  ['nHotel', 'neon', 1.5, 200, 840, [0xff3a20, 0xffc890], 0.95],
  ['nRepair', 'neon', 2.2, 368, 480, [0x6fa8ff, 0xffd09a], 0.7],
  ['nOpen', 'neon', 1.5, 400, 256, [0xff4a2a, 0x5f9cff], 0.55],
  ['nBar', 'neon', 3.2, 512, 280, [0xff6a3a, 0x58d08a], 0.75],
  ['nTea', 'neon', 1.7, 336, 336, [0x58d890, 0xffd2a0], 0.6],
  ['nFish', 'neon', 3.6, 560, 280, [0xff8a3c, 0x6fa8ff], 0.7],
  ['nMoon', 'neon', 2.2, 368, 368, [0xffd28c, 0x7fb0ff], 0.65],
  ['nArrow', 'neon', 2.4, 368, 488, [0xffb458, 0xffd2a0], 0.95, { cut: true }],
  ['nLaundry', 'neon', 4.4, 656, 232, [0x7ab4ff, 0xfff0dc], 0.75],
  ['nPharmacy', 'neon', 1.3, 304, 304, [0x46e08a], 0.8, { cut: true }],
  ['nJazz', 'neon', 2.2, 352, 544, [0xff7a98, 0xffc070], 0.75],
  ['n24h', 'neon', 1.1, 280, 280, [0xff4028], 0.6],
  ['nSwift', 'neon', 3.0, 448, 248, [0x7ab4ff], 0.5],
  // ---- channel letters and lightboxes
  ['roofHalcyon', 'channel', 22, 1392, 176, [0xff5a30], 0.9, { cut: true }],
  ['roofTidewater', 'channel', 26, 1536, 160, [0xdfeaff], 0.95, { cut: true }],
  ['roofSaltmarket', 'channel', 19, 1296, 176, [0xffc27a], 0.9, { cut: true }],
  ['park', 'channel', 1.5, 200, 800, [0xffd060], 0.8],
  ['marquee', 'channel', 9, 976, 392, [0xffe6c4, 0xff5a34], 1],
  ['grocer', 'channel', 6, 800, 168, [0xf4f0c8], 0.8],
  ['bank', 'channel', 7, 800, 160, [0xe8f2ea], 0.5],
  ['baths', 'channel', 1.2, 208, 616, [0xc8ece6], 0.7],
  ['dentist', 'channel', 1.2, 240, 240, [0xe6f0ff], 0.6],
  ['pier', 'channel', 4, 624, 184, [0xcfe0f0, 0xffc860], 0.5],
  // ---- painted walls, brick courses are 75 mm at the designed size
  ['ghostUmbrella', 'print', 5, 552, 992, [0x7a6a5c], 0.03, { wall: true, dense: 0.82 }],
  ['ghostStorage', 'print', 2.6, 264, 1016, [0x7a5a4a], 0.03, { wall: true, dense: 0.82 }],
  ['ghostTonic', 'print', 8.4, 880, 480, [0x8a7048], 0.03, { wall: true, dense: 0.82 }],
  ['ghostCoal', 'print', 10, 960, 288, [0x5c5048], 0.03, { wall: true, dense: 0.82 }],
  ['ghostBread', 'print', 5.6, 600, 448, [0x8a5a48], 0.03, { wall: true, dense: 0.82 }],
  // ---- small stuff
  ['floor9', 'print', 0.9, 176, 176, [0xc8c4b8], 0.02],
  ['floor14', 'print', 0.9, 176, 176, [0x3c5f86], 0.02],
  ['floor22', 'print', 0.9, 176, 176, [0xd8a834], 0.02],
  ['roofAccess', 'print', 0.6, 256, 192, [0x3b7d57], 0.02],
  ['mindGap', 'print', 2.4, 512, 88, [0xd8b030], 0.02],
  ['ferryArrow', 'print', 1.6, 448, 128, [0x2c5f9e], 0.02],
  ['highVoltage', 'print', 0.42, 184, 248, [0xd8b030], 0.02],
  ['waterMarks', 'print', 0.5, 128, 1024, [0xc8c8c0], 0.02],
  ['wetFloors', 'print', 0.55, 200, 272, [0xd8b030], 0.02],
  ['noDiving', 'print', 0.55, 216, 216, [0xc8c4b8], 0.02],
  ['assembly', 'print', 0.8, 280, 184, [0x3b7d57], 0.02],
  ['canalSt', 'print', 1.2, 384, 96, [0x2f6a4c], 0.02],
  ['plateTuner', 'print', 0.45, 256, 176, [0x9a7a40], 0.02],
  ['plateLock', 'print', 0.45, 256, 176, [0xc8c4b8], 0.02],
  ['postersA', 'print', 2.6, 640, 448, [0xb0a48c], 0.03],
  ['postersB', 'print', 1.3, 320, 448, [0xb0a48c], 0.03],
  ['stickers', 'print', 0.7, 240, 240, [0xa8a49c], 0.02],
  // ---- the new city: maglev, boats, supertalls
  ['loopName', 'channel', 4.6, 736, 144, [0xdce8ee, 0x35c3b6], 0.3],
  ['loopBoard', 'led', 5.04, 448, 128, [0xd4e2ff], 0.4, { frames: 2 }],
  ['waterTaxi', 'channel', 1.3, 288, 112, [0xffe6a4], 0.6],
  ['cloudStreet', 'led', 9, 232, 512, [0x8fa4bc], 0.5, { frames: 2 }],
];

const STRENGTH = { print: 0, neon: 2.6, channel: 1.6, led: 1.2 };
const ATLAS = 4096;
/** Texels of bleed painted around every sign, so that neighbours do not leak into each other when the atlas is minified. */
export const SIGN_BLEED = 8;

/** Fits rectangles [w, h] into a square: always the spot where the leftover strip is thinnest, biggest pieces first. */
function pack(items, size) {
  const at = [];
  let free = [[0, 0, size, size]];
  const long = (i) => Math.max(...items[i]),
    area = (i) => items[i][0] * items[i][1];
  const order = items.map((_, i) => i).sort((a, b) => long(b) - long(a) || area(b) - area(a));
  for (const i of order) {
    const [w, h] = items[i];
    let best = null,
      bs = 1e9,
      bl = 1e9;
    for (const f of free)
      if (f[2] >= w && f[3] >= h) {
        const s = Math.min(f[2] - w, f[3] - h),
          l = Math.max(f[2] - w, f[3] - h);
        if (s < bs || (s === bs && l < bl)) {
          best = f;
          bs = s;
          bl = l;
        }
      }
    if (!best) throw new Error('sign atlas is full');
    const x = best[0],
      y = best[1],
      next = [];
    at[i] = [x, y];
    for (const f of free) {
      const [fx, fy, fw, fh] = f;
      if (x >= fx + fw || x + w <= fx || y >= fy + fh || y + h <= fy) {
        next.push(f);
        continue;
      }
      if (x > fx) next.push([fx, fy, x - fx, fh]);
      if (x + w < fx + fw) next.push([x + w, fy, fx + fw - x - w, fh]);
      if (y > fy) next.push([fx, fy, fw, y - fy]);
      if (y + h < fy + fh) next.push([fx, y + h, fw, fy + fh - y - h]);
    }
    // drop every free rectangle that lies inside another one; of two equal ones the first stays
    const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[0] + a[2] <= b[0] + b[2] && a[1] + a[3] <= b[1] + b[3];
    free = next.filter((a, j) => !next.some((b, k) => k !== j && inside(a, b) && (k < j || !inside(b, a))));
  }
  return at;
}

// multiples of 8 keep the first mipmaps clean
const texels = TABLE.map(([, , , w, h, , , o]) => [w, h].map((v) => Math.round((v * (o?.dense ?? 1)) / 8) * 8));
const spots = pack(
  TABLE.map((t, i) => [texels[i][0] * (t[7]?.frames ?? 1) + SIGN_BLEED * 2, texels[i][1] + SIGN_BLEED * 2]),
  ATLAS,
);

/** Sign names by id. */
export const SIGN_LIST = TABLE.map((t) => t[0]);
export const SIGNS = Object.fromEntries(
  TABLE.map(([name, kind, m, w, h, glow, lum, o], id) => [
    name,
    {
      id,
      kind,
      x: (spots[id][0] + SIGN_BLEED) / ATLAS,
      y: (spots[id][1] + SIGN_BLEED) / ATLAS,
      w: texels[id][0] / ATLAS,
      h: texels[id][1] / ATLAS,
      aspect: w / h,
      size: [m, (m * h) / w],
      design: [w, h],
      glow,
      lum,
      e: STRENGTH[kind],
      ...o,
    },
  ]),
);
