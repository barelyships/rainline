// Turns a frame of the game into a picture worth sharing: the logo in the corner, a name with a date, saved to the downloads.

import { h } from './dom.js';
import { stamp } from './wordmark.js';

/** url: the frame as a data URL. signed: put the logo on it. */
export async function savePicture(url, signed) {
  const frame = new Image();
  frame.src = url;
  await frame.decode();
  const { naturalWidth: width, naturalHeight: height } = frame,
    canvas = h('canvas', { width, height }),
    g = canvas.getContext('2d');
  g.drawImage(frame, 0, 0);
  if (signed) stamp(g, height * 0.055, height * 0.94, height * 0.03);
  const file = URL.createObjectURL(await new Promise((done) => canvas.toBlob(done, 'image/png')));
  h('a', { href: file, download: `rainline ${stampOfTime()}.png` }).click();
  setTimeout(() => URL.revokeObjectURL(file), 20000);
}

/** 2026-12-29 21.04.33, in local time and without characters that file systems dislike. */
function stampOfTime() {
  const now = new Date(),
    local = new Date(now - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '.');
}
