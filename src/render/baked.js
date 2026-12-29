// Unpacks the light that tools/bake.mjs traced in advance. Returns null when it is missing or no longer matches the city.
import data from '../world/baked.bin';
import { VOL, TILE, worldHash } from '../world/light-layout.js';

const MAGIC = 0x524c4c31;

export async function loadBaked(kit) {
  if (data.length < 64 || typeof DecompressionStream === 'undefined') return null;
  const raw = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const [magic, hash, tiles, n] = new Uint32Array(raw.buffer, 0, 4);
  if (magic !== MAGIC || n !== VOL.n[0] * VOL.n[1] * VOL.n[2] || hash !== worldHash(kit)) {
    console.info('The baked light is out of date; using quick light. Run `npm run bake`.');
    return null;
  }
  let at = 16;
  const take = (len) => raw.subarray(at, (at += len)),
    shadow = take(tiles * TILE * TILE);
  // stored plane by plane as differences, which is what makes it small
  const volume = (channels) => {
    const out = new Uint8Array(n * 4).fill(255);
    for (let c = 0; c < channels; c++) {
      const p = take(n);
      for (let i = 0, v = 0; i < n; i++) {
        v = (v + p[i]) & 255;
        out[i * 4 + c] = v;
      }
    }
    return out;
  };
  return { shadow, volA: volume(4), volB: volume(3), volD: volume(3) };
}
