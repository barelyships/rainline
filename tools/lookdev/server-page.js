// The page behind tools/shot-server.mjs: one renderer that stays warm. Each job swaps in another city and takes its pictures.
import { Kit } from '../../src/world/kit.js';
import { Renderer } from '../../src/render/renderer.js';
import { cachedForge, cachedSigns } from './texture-cache.js';
import { still } from './still.js';

const R = new Renderer(document.getElementById('game'), 'high');
let kit = null;
R.resize(640, 360, 1);
await R.build(new Kit(), undefined, { materials: await cachedForge(R.gl), signs: await cachedSigns() });
window.__srv = {
  ready: true,
  /** code: a bundled entry whose preview(kit) call lands in __handOver. */
  async load(code) {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    let got;
    globalThis.__handOver = (k) => {
      got = k;
    };
    try {
      await import(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    if (!got) throw new Error('the entry never called preview(kit)');
    kit = got;
    await R.place(kit);
  },
  still(o, w, h) {
    if (R.w !== w || R.h !== h) R.resize(w, h, 1);
    return still(R, kit, o);
  },
};
