// The material forge. At load time the GPU paints two dozen tiling materials into two texture arrays, once; from then on every wall
// and roof only samples them. That buys real joints, chips, stains and mip-mapped detail for the price of two texture fetches.
//
// How one material is made:
//   1. a generator pass computes colour, roughness and height (in real millimetres) at twice the final resolution
//   2. a finishing pass, the same for all materials, turns the height field into normals and ambient occlusion, lets grime settle in the
//      cavities, wears the edges, and scales everything down into one layer of each array
// The generators do not evaluate noise themselves. They sample a "bank" of tileable noise and cells painted by the very first pass, and
// an "ink" canvas with drawn cracks, scratches and stencils. This keeps the programs small, which is what decides compile time.
import * as THREE from 'three';
import { rng } from '../core/rng.js';
import { VERT, BANK, FINISH, GROUPS, generator } from './forge-shaders.js';

/**
 * One row per material: metres covered by one repeat, relief = lowest and highest point in millimetres, metal, porous (how much rain
 * darkens it), rough = typical roughness, bump = variance of the normals (relief that mip maps flatten; far away it belongs into the
 * roughness). For the finishing pass: grime = dirt in cavities, wear = rubbed, brighter edges, even = brightness is evened out over
 * 2^even blocks per side, so that a wall of repeats shows no grid. The preview tool prints the measured values.
 */
const SPEC = {
  concrete: { tile: 2.4, relief: [-9, 3], metal: 0, porous: 1, rough: 0.84, bump: 0.002, grime: 0.35, wear: 0.05 },
  panel: { tile: 3.0, relief: [-10, 3], metal: 0, porous: 0.9, rough: 0.79, bump: 0.004, grime: 0.4, wear: 0.1 },
  brick: { tile: 1.8, relief: [-8, 4], metal: 0, porous: 0.95, rough: 0.9, bump: 0.04, grime: 0.4, wear: 0.12 },
  brickpaint: { tile: 1.8, relief: [-8, 4], metal: 0, porous: 0.45, rough: 0.46, bump: 0.014, grime: 0.45, wear: 0.05 },
  stucco: { tile: 2.4, relief: [-3, 3], metal: 0, porous: 0.95, rough: 0.88, bump: 0.001, grime: 0.3, wear: 0.05 },
  stone: { tile: 2.4, relief: [-8, 4], metal: 0, porous: 0.85, rough: 0.79, bump: 0.006, grime: 0.45, wear: 0.1 },
  walltile: { tile: 1.2, relief: [-7, 2], metal: 0, porous: 0.2, rough: 0.24, bump: 0.016, grime: 0.5, wear: 0 },
  tar: { tile: 3.0, relief: [-5, 9], metal: 0, porous: 0.6, rough: 0.92, bump: 0.002, grime: 0.2, wear: 0.1 },
  gravel: { tile: 1.0, relief: [-22, 14], metal: 0, porous: 0.75, rough: 0.82, bump: 0.17, grime: 0.5, wear: 0 },
  membrane: { tile: 3.0, relief: [-3, 5], metal: 0, porous: 0.25, rough: 0.49, bump: 0.001, grime: 0.2, wear: 0, even: 3 },
  paver: { tile: 1.8, relief: [-22, 6], metal: 0, porous: 1, rough: 0.85, bump: 0.02, grime: 0.4, wear: 0.1 },
  corrugated: { tile: 1.52, relief: [-10, 13], metal: 0.5, porous: 0.1, rough: 0.47, bump: 0.1, grime: 0.2, wear: 0 },
  galv: { tile: 1.0, relief: [-1, 1], metal: 0.85, porous: 0.05, rough: 0.46, bump: 0.001, grime: 0.1, wear: 0 },
  paint: { tile: 1.5, relief: [-1.5, 1], metal: 0, porous: 0.15, rough: 0.37, bump: 0.001, grime: 0.2, wear: 0 },
  rust: { tile: 1.5, relief: [-3, 3], metal: 0.05, porous: 0.7, rough: 0.85, bump: 0.018, grime: 0.3, wear: 0.1 },
  wood: { tile: 1.2, relief: [-8, 3], metal: 0, porous: 0.8, rough: 0.75, bump: 0.025, grime: 0.4, wear: 0.1 },
  stave: { tile: 2.4, relief: [-7, 3], metal: 0, porous: 0.8, rough: 0.75, bump: 0.01, grime: 0.4, wear: 0.05 },
  shingle: { tile: 1.2, relief: [-10, 12], metal: 0, porous: 0.8, rough: 0.84, bump: 0.03, grime: 0.4, wear: 0.1 },
  copper: { tile: 1.8, relief: [-3, 26], metal: 0.12, porous: 0.3, rough: 0.77, bump: 0.01, grime: 0.25, wear: 0.1 },
  rubber: { tile: 1.0, relief: [-1.5, 1.5], metal: 0, porous: 0.1, rough: 0.65, bump: 0.005, grime: 0, wear: 0.2 },
  canvas: { tile: 1.0, relief: [-12, 12], metal: 0, porous: 0.9, rough: 0.9, bump: 0.006, grime: 0.2, wear: 0 },
  ply: { tile: 1.22, relief: [-4, 2], metal: 0, porous: 0.85, rough: 0.74, bump: 0.003, grime: 0.3, wear: 0 },
  grate: { tile: 0.6, relief: [-25, 1], metal: 0.7, porous: 0, rough: 0.42, bump: 0.065, grime: 0.2, wear: 0.2 },
  louvre: { tile: 0.6, relief: [-30, 2], metal: 0.1, porous: 0.1, rough: 0.46, bump: 0.08, grime: 0.4, wear: 0.05 },
};

export const LAYERS = Object.keys(SPEC);
export const TILE = Object.fromEntries(LAYERS.map((n) => [n, SPEC[n].tile]));
export const PROPS = Object.fromEntries(LAYERS.map((n) => [n, (({ metal, porous, rough, bump }) => ({ metal, porous, rough, bump }))(SPEC[n])]));

/**
 * Marks that are drawn, not computed, because real ones are strokes: red = cracks, green = scratches, blue = stencils and boot prints.
 * Everything that crosses the border is drawn again on the other side, so the sheet tiles.
 */
function inkCanvas(S) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'),
    r = rng('ink'),
    k = S / 1024;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.scale(k, k);
  const wrapped = (x, y, reach, draw) => {
    x = ((x % 1024) + 1024) % 1024;
    y = ((y % 1024) + 1024) % 1024;
    for (const ox of [-1024, 0, 1024])
      for (const oy of [-1024, 0, 1024]) {
        const X = x + ox,
          Y = y + oy;
        if (X > -reach && X < 1024 + reach && Y > -reach && Y < 1024 + reach) draw(X, Y);
      }
  };
  const stroke = (x, y, dx, dy, bend, w, style) => {
    g.strokeStyle = style;
    g.lineWidth = w;
    wrapped(x, y, Math.hypot(dx, dy) + 8, (X, Y) => {
      g.beginPath();
      g.moveTo(X, Y);
      g.quadraticCurveTo(X + dx / 2 - dy * bend, Y + dy / 2 + dx * bend, X + dx, Y + dy);
      g.stroke();
    });
  };
  const crack = (x, y, a, len, w, depth) => {
    for (let s = 0, drift = 0; s < len;) {
      drift = drift * 0.86 + r.gauss() * 0.16;
      const l = r.range(3, 9),
        b = a + drift + (r.chance(0.16) ? r.gauss() * 0.7 : 0),
        dx = Math.cos(b) * l,
        dy = Math.sin(b) * l;
      const q = 1 - (0.75 * s) / len; // cracks thin out towards their end
      stroke(x, y, dx, dy, 0, Math.max(0.6, w * q * r.range(0.6, 1.25)), `rgba(255,0,0,${0.35 + 0.65 * q})`);
      x += dx;
      y += dy;
      s += l;
      if (depth && r.chance(0.03)) crack(x, y, b + r.sign() * r.range(0.5, 1.3), len * r.range(0.15, 0.45), w * 0.7, depth - 1);
    }
  };
  for (let i = 0; i < 6; i++) crack(r() * 1024, r() * 1024, r() * 6.283, r.range(260, 820), r.range(1.6, 2.6), 2);
  for (let i = 0; i < 420; i++) {
    // most scratches are short and faint, and many run the same way because one thing made them
    const a = r.chance(0.55) ? r.pick([0.4, 0.55, 2.2, 1.35]) + r.gauss() * 0.08 : r() * 6.283,
      l = 6 + 190 * r() ** 4;
    const x = r() * 1024,
      y = r() * 1024,
      bend = r.gauss() * 0.05,
      w = r.range(0.7, 1.7);
    stroke(x, y, Math.cos(a) * l, Math.sin(a) * l, bend, w, `rgba(0,255,0,${0.12 + 0.85 * r() ** 2.2})`);
  }
  // boots that had been in the mud, fading as they walked it off
  const sole = (x, y, a, side, alpha) =>
    wrapped(x, y, 80, (X, Y) => {
      g.save();
      g.translate(X, Y);
      g.rotate(a);
      g.scale(side, 1);
      g.beginPath();
      g.ellipse(1, -22, 17, 29, 0.06, 0, 7);
      g.ellipse(-1, 33, 13, 17, 0, 0, 7);
      g.clip();
      for (let i = -56; i < 56; i += 6) {
        g.fillStyle = `rgba(0,0,255,${alpha * r.range(0.4, 1)})`;
        g.fillRect(-20 + r.range(0, 7), i, 34 + r.range(0, 7), 4);
      }
      g.restore();
    });
  for (let i = 0; i < 7; i++) sole(150 + i * 28 + (i & 1 ? 20 : -20), 1000 - i * 122, 0.22, i & 1 ? 1 : -1, 0.95 * 0.8 ** i);
  for (let i = 0; i < 5; i++) sole(830 + i * 9 + (i & 1 ? 19 : -19), 150 + i * 118, 3.07, i & 1 ? -1 : 1, 0.6 * 0.75 ** i);
  // the mill's stamp on a sheet of plywood, in the middle of the page
  g.save();
  g.translate(512, 512);
  g.rotate(-0.035);
  g.strokeStyle = g.fillStyle = 'rgba(0,0,255,0.9)';
  g.textAlign = 'center';
  g.lineWidth = 4;
  g.strokeRect(-128, -72, 256, 144);
  g.fillRect(-112, 17, 224, 3);
  const line = (text, y, px) => {
    g.font = `bold ${px}px "Arial Narrow", Arial, sans-serif`;
    g.fillText(text, 0, y, 224);
  };
  line('EXTERIOR', -30, 40);
  line('18 MM  5 PLY  B-C', 6, 25);
  line('MILL 417   TOUCH SANDED', 50, 25);
  g.restore();
  return c;
}

const U = (value) => ({ value });
const REPEAT = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
const target = (size, count, o) => new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, count, ...REPEAT, ...o });

/**
 * Paints all materials and returns two sampler2DArray textures, one layer per entry of LAYERS:
 *   albedo:  rgb = base colour (gamma 2.2), a = roughness when dry
 *   surface: rg = tangent-space normal (0.5 = flat, +x along u, +y along v), b = height (1 = highest), a = occlusion (grate: 0 = hole)
 * size: pixels per repeat (a power of two; 256 on phones).
 * o is for the preview tool: only = paint just these layers, start() and each(name) = progress, vert = another vertex shader for the generators.
 */
export function forge(renderer, size = 512, o = {}) {
  const n = LAYERS.length,
    S = size * 2,
    cam = new THREE.Camera(),
    scene = new THREE.Scene();
  const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  scene.add(quad);
  const material = (fragmentShader, uniforms, vertexShader = VERT) =>
    new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false });

  const bank = target(S, 3, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapNearestFilter, generateMipmaps: true });
  const draft = target(S, 2, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  const opts = { ...REPEAT, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8 };
  const out = new THREE.WebGLArrayRenderTarget(size, size, n, { depthBuffer: false, ...opts });
  // three.js only makes the first attachment an array; the second one is ours to add
  const surface = Object.assign(new THREE.DataArrayTexture(null, size, size, n), opts, { isRenderTargetTexture: true });
  out.textures.push(surface);

  const ink = Object.assign(new THREE.CanvasTexture(inkCanvas(S)), REPEAT);
  const [uBank, uCell, uSoft] = bank.textures.map(U),
    [uCol, uAux] = draft.textures.map(U);
  const u = { uBank, uCell, uSoft, uInk: U(ink), uLayer: U(0), uTile: U(1), uUv: U(1 / S), uRelief: U(new THREE.Vector2()) };
  const f = { uCol, uAux, uPx: U(1), uRelief: u.uRelief, uAge: U(new THREE.Vector2()), uEven: U(2) };
  const mBank = material(BANK, { uSize: U(S) }),
    mFinish = material(FINISH, f),
    mGroup = GROUPS.map((g) => material(generator(g, LAYERS), u, o.vert));
  const all = [mBank, mFinish, ...mGroup];

  const was = { rt: renderer.getRenderTarget(), auto: renderer.autoClear };
  renderer.autoClear = false;
  const pass = (m, rt, layer = 0) => {
    quad.material = m;
    renderer.setRenderTarget(rt, layer);
    renderer.render(scene, cam);
  };
  // hand every program to the driver before using the first one, so that it can compile them side by side
  for (const m of all) {
    quad.material = m;
    renderer.compile(scene, cam);
  }

  pass(mBank, bank);
  o.start?.();
  const todo = LAYERS.map((name, i) => [name, i]).filter(([name]) => !o.only || o.only.includes(name));
  for (const [k, [name, i]] of todo.entries()) {
    const s = SPEC[name];
    u.uLayer.value = i;
    u.uTile.value = s.tile;
    u.uRelief.value.set(...s.relief);
    f.uPx.value = (s.tile * 1000) / S;
    f.uAge.value.set(s.grime, s.wear);
    f.uEven.value = s.even ?? 2;
    pass(mGroup[GROUPS.findIndex((g) => g.layers.includes(name))], draft);
    for (const t of out.textures) t.mipmapsAutoUpdate = k === todo.length - 1; // one mip chain at the very end, not one per layer
    pass(mFinish, out, i);
    o.each?.(name);
  }
  renderer.setRenderTarget(was.rt);
  renderer.autoClear = was.auto;
  for (const t of [...all, bank, draft, ink, tri]) t.dispose();
  return { albedo: out.textures[0], surface, dispose: () => out.dispose() };
}
