// Shared look-dev harness: renders stills of a kit without running the game.
// Entries call `await preview(kit)`. Inside the preview server the same call hands the kit over instead (see tools/shot-server.mjs).
import { Renderer } from '../../src/render/renderer.js';
import { cachedForge, cachedSigns } from './texture-cache.js';
import { still } from './still.js';

export async function preview(kit) {
  const P = new URLSearchParams(location.search),
    canvas = document.getElementById('game'),
    R = new Renderer(canvas, P.get('q') || 'high');
  R.resize(innerWidth, innerHeight, 1);
  await R.build(kit, undefined, { materials: await cachedForge(R.gl), signs: await cachedSigns() });
  window.__rl = { still: (o) => still(R, kit, o), kit, R, ready: true };
}
