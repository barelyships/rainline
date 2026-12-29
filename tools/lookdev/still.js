// One still of a kit, from a named view or a free position. Shared by the stand-alone previews and the preview server.
import { Weather } from '../../src/game/weather.js';
import { Climate } from '../../src/game/climate.js';
import { qLook, vsub } from '../../src/core/m.js';

/** Height of the roof under a point, for the mirror plane. */
function floorAt(kit, p) {
  let y = -9;
  for (const r of kit.roofs) {
    const c = Math.cos(-r.yaw),
      s = Math.sin(-r.yaw),
      dx = p[0] - r.x,
      dz = p[2] - r.z,
      lx = c * dx + s * dz,
      lz = -s * dx + c * dz;
    if (Math.abs(lx) < r.w / 2 + 2 && Math.abs(lz) < r.d / 2 + 2 && r.top < p[1] + 0.5) y = Math.max(y, r.top);
  }
  return y < 0 ? p[1] - 1.7 : y;
}

/**
 * R: Renderer with this kit's city in place. o: { view | pos + look, fov, weather, night, lit (0..5 lanterns, default all), time, hint, above, lens, expo, reflY, flash, hailCover, moonAz, wave: {p, r, k},
 * cine: lens and shutter as in render/post.js, from: { pos, look } of the frame before }.
 * Returns a data URL.
 */
export function still(R, kit, o) {
  const v = o.view ? kit.marks[o.view] : { p: o.pos, look: o.look };
  if (!v) throw new Error('no view called ' + o.view + '; have ' + Object.keys(kit.marks).join(' '));
  const weather = new Weather(null),
    w = weather;
  w.nightTarget = o.night ?? 0.4;
  w.set(o.weather || 'steady', 0);
  w.settle();
  w.wx = Math.cos(0.4) * w.wind;
  w.wz = Math.sin(0.4) * w.wind;
  if (o.hailCover != null) w.hailCover = o.hailCover;
  if (o.flash) {
    w.flash = o.flash;
    w.flashDir = [-0.3, 0.25, -0.9];
  }
  const n = o.lit ?? 9,
    burning = kit.lanterns.slice(0, n).map((l) => ({ p: l.p, color: 0xffc48c, r: l.radius, wave: 0 })); // every lantern lit also means that power reaches everywhere
  if (n >= 5) burning[5] = { p: [0, 60, 0], color: 0xffc48c, r: 900, wave: 0 };
  if (o.wave) burning[0] = { p: o.wave.p ?? v.p, color: 0xffc48c, r: o.wave.r, wave: o.wave.k ?? 1 };
  while (burning.length < 6) burning.push({ p: [0, -999, 0], color: 0xffffff, r: 0, wave: 0 });
  for (let i = 0; i < 6; i++) burning[i] ??= { p: [0, -999, 0], color: 0xffffff, r: 0, wave: 0 };
  const climate = new Climate(kit.areas ?? []);
  climate.update(0, v.p[0], v.p[2], true);
  return picture(R, kit, o, v, o.air === false ? w : climate.apply(w, o.above ?? 0), burning);
}

function picture(R, kit, o, v, w, burning) {
  R.cam.position.set(...v.p);
  R.uniforms(w, o.time ?? 12.4, burning, {
    moonAz: o.moonAz,
    above: o.above ?? 0,
    hint: o.hint ?? 0,
    crowns: (kit.crowns ?? []).map((c) => ({ ...c, on: o.crowns !== false })),
  });
  if (o.from) {
    R.post.vpWas = null;
    R.render({ pos: o.from.pos, quat: qLook(vsub(o.from.pos, o.from.look)), fov: o.fov ?? 68, rush: 0 }, w, {
      reflY: o.reflY ?? floorAt(kit, v.p),
      freshEnv: true,
      cine: { dt: 0.016 },
    });
  } // the frame before, for motion blur
  else R.post.vpWas = null;
  R.render({ pos: v.p, quat: qLook(vsub(v.p, v.look)), fov: o.fov ?? 68, rush: o.rush ?? 0 }, w, {
    reflY: o.reflY ?? floorAt(kit, v.p),
    vel: o.vel,
    freshEnv: true,
    exposure: o.expo,
    lens: o.lens,
    cine: o.cine,
  });
  return R.gl.domElement.toDataURL('image/png');
}
