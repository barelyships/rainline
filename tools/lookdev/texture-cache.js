// Lets the preview tools reuse painted materials and signs from an earlier run (see serveCache in tools/lib.mjs). The game itself never uses this.
import * as THREE from 'three';
import { forge, LAYERS } from '../../src/render/forge.js';
import { signAtlas } from '../../src/render/sign-atlas.js';

const load = async (kind) => {
  const r = await fetch('/cache/' + kind).catch(() => null);
  return r?.status === 200 ? new Uint8Array(await r.arrayBuffer()) : null;
};
const save = (kind, data) => fetch('/cache/' + kind, { method: 'POST', body: data }).catch(() => {});

/** -> {albedo, surface} like forge(), from the cache when possible. */
export async function cachedForge(gl, size = 512) {
  const n = LAYERS.length,
    bytes = size * size * n * 4,
    hit = await load('forge');
  if (hit?.length === bytes * 2) {
    const [albedo, surface] = [0, 1].map((i) => {
      const t = new THREE.DataArrayTexture(hit.subarray(i * bytes, (i + 1) * bytes), size, size, n);
      Object.assign(t, {
        format: THREE.RGBAFormat,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: true,
        anisotropy: 8,
        needsUpdate: true,
      });
      return t;
    });
    return {
      albedo,
      surface,
      dispose() {
        albedo.dispose();
        surface.dispose();
      },
    };
  }
  const m = forge(gl, size),
    g = gl.getContext(),
    out = new Uint8Array(bytes * 2),
    fb = g.createFramebuffer(),
    layer = size * size * 4;
  g.bindFramebuffer(g.FRAMEBUFFER, fb);
  [m.albedo, m.surface].forEach((t, i) => {
    for (let l = 0; l < n; l++) {
      g.framebufferTextureLayer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, gl.properties.get(t).__webglTexture, 0, l);
      g.readPixels(0, 0, size, size, g.RGBA, g.UNSIGNED_BYTE, out.subarray(i * bytes + l * layer, i * bytes + (l + 1) * layer));
    }
  });
  g.deleteFramebuffer(fb);
  gl.resetState();
  await save('forge', out);
  return m;
}

/** -> texture like signAtlas(), from the cache when possible. */
export async function cachedSigns(size = 4096) {
  const hit = await load('signs');
  if (hit?.length === size * size * 4) {
    const t = new THREE.DataTexture(hit, size, size);
    Object.assign(t, {
      flipY: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy: 8,
      needsUpdate: true,
    });
    return t;
  }
  const t = await signAtlas(size);
  await save('signs', t.image.data);
  return t;
}
