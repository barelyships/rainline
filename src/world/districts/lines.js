// Stage directions for tools/runner.mjs: how a person runs the lines that the districts were drawn for. Tests replay them, and so does the trailer.

/** Wren's roof to the lantern: every move once. */
export const FIRST_LIGHT = [
  { to: [15, 253.6] },
  { jump: true, to: [15, 246.4] },
  { to: [15, 229.1] },
  { jump: true, to: [15, 223.5] }, // the ledge, the duct, the red board
  { to: [15.4, 217.4] },
  { slide: true, to: [16.4, 211.6] }, // under the services
  { to: [18.6, 206.9] },
  { jump: true, to: [19.9, 203.6], until: 'wall' },
  { to: [19.9, 190], until: (p) => p.pos.z < 197.4 }, // along the ferry board
  { jump: true, to: [16.4, 193.2] },
  { to: [14.5, 184] }, // down the tin roof
  { throw: [14.4, 50.6, 163.8], until: 'arrive' },
  { to: [13.6, 158] },
  { to: [13.4, 153], until: (p) => p.grounded && p.pos.y > 49.9, look: 0.1 }, // the kite, the wall
];

const above = (y) => (p) => p.pos.y > y,
  landed = (y) => (p) => p.grounded && p.pos.y > y;
/** From the last roof anyone reaches in the dark, up through the storm and the cloud to Wren. All five lanterns burn. */
export const THE_CLIMB = [
  { to: [0, 23.4] },
  { to: [0, 17.4], until: above(120), look: 0.7, timeout: 9 },
  { to: [12, 18.6], until: landed(129.9) }, // the wind shaft
  { to: [18.4, 17.4] },
  { throw: [20.4, 148.4, -13.4], until: 'arrive' },
  { to: [20.6, -23], until: landed(143.9) }, // three kites, three glass leaves
  { to: [19, -21.6] },
  { throw: [-13.4, 162.4, -20.4], until: 'arrive' },
  { to: [-23, -20.6], until: landed(157.9) },
  { to: [-21.6, -19] },
  { throw: [-20.4, 175.6, 13.4], until: 'arrive' },
  { to: [-20.6, 23], until: landed(170.9) },
  { to: [-16.4, 16.4] },
  { jump: true, to: [-12.6, 13.6], until: landed(169.9) },
  { to: [-3, 13.5] },
  { to: [0, 13.4], until: above(204), look: 0.8 },
  { to: [6, 9.6], until: landed(204.8) }, // the second vent
  { to: [10.6, 10.8] },
  { to: [13.4, 12.6] },
  { to: [16.2, 9.2] }, // and down the spiral
  ...[72, 84, 102, 120, 138, 156, 174, 192, 210, 228, 240].map((a) => ({
    to: [Math.sin((a * Math.PI) / 180) * 18.6, Math.cos((a * Math.PI) / 180) * 18.6],
    slide: true,
    look: -0.12,
  })),
  { to: [-17.4, -6.7], until: above(237.6), look: 0.5, timeout: 9 },
  { to: [-12.4, -7.6], until: landed(235.9) }, // into the cloud
  { to: [-9.9, -9.9] },
  { to: [9.9, -9.9] },
  { to: [9.9, 9.9] },
  { to: [-9.9, 9.9] },
  { to: [-9.9, -9.9] },
  { to: [9.9, -9.9] },
  { to: [10.2, 10.2] },
  { to: [15.9, 15.9], until: above(327), look: 0.9, timeout: 12 },
  { to: [5, 5], until: landed(325.9) },
  { to: [5.4, 0.6], easy: true, pace: 0.6 },
];
export const CLIMB_START = { p: [9, 90.05, 24], yaw: 1.4 };
