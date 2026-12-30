// The lettering at the end of a film. First the line draws itself across the water, then the word rises out of it, slowly and whole, and stands there to be read.
// Only when a drop falls on the line does the water wake up and show the reflection.
import { readFile } from 'node:fs/promises';
import * as esbuild from 'esbuild';
import { at, esbuildOptions } from './lib.mjs';

/** When things happen, in seconds after the beginning. */
export const TIMES = { line: [0, 1.9], word: [0.4, 4], drop: 5, mirror: [5.1, 7.3], text: [6.2, 7.2] };

/** Prepares a page: a canvas of w x h pixels, the game's own wordmark, and the typeface. word: width of the word as a part of the picture. */
export async function setTitle(page, w, h, word = 0.54) {
  const source = await readFile(at('src/ui/wordmark.js'), 'utf8'),
    lettering = (
      await esbuild.build({
        ...esbuildOptions(),
        entryPoints: undefined,
        stdin: { contents: `${source}\nexport { bendable };`, resolveDir: at('src/ui') },
        format: 'iife',
        globalName: 'logo',
        outdir: undefined,
        sourcemap: false,
      })
    ).outputFiles[0].text,
    font = (await readFile(at('node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'))).toString('base64');
  await page.setContent('<canvas id="card"></canvas>');
  await page.addScriptTag({ content: lettering });
  await page.evaluate(
    async ([w, h, wide, src, times]) => {
      document.fonts.add(await new FontFace('Archivo', `url(data:font/woff2;base64,${src})`, { weight: '100 900', stretch: '62% 125%' }).load());
      const { Wordmark, bendable } = window.logo,
        upsideDown = bendable.map((c) => c.map((v, i) => (i % 2 ? -v : v))),
        // the reflection of the whole word, painted a few times over itself like the wet half of the logo
        layers = [
          { stretch: 1.3, near: 0.14, far: 0, phase: 2.4 },
          { stretch: 1.04, near: 0.44, far: 0.05, phase: 0 },
          { stretch: 1.04, near: 0.44, far: 0.05, phase: 0.9 },
          { stretch: 1.04, near: 0.36, far: 0.04, phase: 1.9 },
        ];
      class Risen extends Wordmark {
        get sink() {
          return this.flip ? 0 : (this.deep ?? 1.3);
        }
        _drawWet(g) {
          if (!(this.wake > 0)) return;
          const own = (this.water ??= Object.assign(document.createElement('canvas'), { width: this.canvas.width, height: this.canvas.height })),
            q = own.getContext('2d');
          q.setTransform(1, 0, 0, 1, 0, 0);
          q.globalCompositeOperation = 'source-over';
          q.clearRect(0, 0, own.width, own.height);
          q.translate(0, this.above);
          q.beginPath();
          q.rect(0, 0, this.width, this.below);
          q.save();
          q.clip();
          this.flip = true;
          for (const l of layers) {
            const f = q.createLinearGradient(0, 0, 0, this.cap * l.stretch * 1.08);
            f.addColorStop(0, `rgb(255 255 255 / ${l.near})`);
            f.addColorStop(0.5, `rgb(255 255 255 / ${l.near * 0.45 + l.far * 0.55})`);
            f.addColorStop(1, `rgb(255 255 255 / ${l.far})`);
            q.beginPath();
            for (const c of upsideDown) this._bend(q, c, l);
            q.fillStyle = f;
            q.fill();
          }
          this.flip = false;
          q.restore();
          // it spreads from where the drop fell
          const x = this.width / 2,
            r = this.width * 0.75 * this.wake,
            m = q.createLinearGradient(x - r - this.cap * 2, 0, x + r + this.cap * 2, 0),
            soft = Math.min(0.49, (this.cap * 2) / (2 * r + this.cap * 4));
          m.addColorStop(0, 'rgb(0 0 0 / 0)');
          m.addColorStop(soft, `rgb(0 0 0 / ${Math.min(1, this.wake * 1.6)})`);
          m.addColorStop(1 - soft, `rgb(0 0 0 / ${Math.min(1, this.wake * 1.6)})`);
          m.addColorStop(1, 'rgb(0 0 0 / 0)');
          q.globalCompositeOperation = 'destination-in';
          q.fillStyle = m;
          q.fillRect(0, -this.above, this.width, this.above + this.below);
          g.drawImage(own, 0, -this.above, this.width, this.above + this.below);
        }
      }
      const all = document.getElementById('card'),
        mark = new Risen();
      Object.assign(all, { width: w, height: h });
      mark.layout(w, (w * (1 - wide)) / 2, w * wide);
      mark.rise = 2; // whole letters; how far they are out of the water is up to `deep`
      mark._drop.wait = 1e9;
      const between = (u, a, b) => Math.min(1, Math.max(0, (u - a) / (b - a))),
        soft = (v) => v * v * (3 - 2 * v),
        g = all.getContext('2d');
      /** Draws the picture dt seconds after the last one. u: seconds since the beginning of the title, y: height of the line 0..1, text: lines below it. */
      window.title = (dt, u, y, text) => {
        g.clearRect(0, 0, w, h);
        if (u >= 0) {
          const Y = h * y,
            { cap } = mark,
            up = between(u, ...times.word),
            wake = soft(between(u, ...times.mirror)),
            seen = soft(between(u, 0, 1.6));
          // behind the word and below it the picture gets a little darker, so that it can be read
          const shade = g.createLinearGradient(0, Y - cap * 2.6, 0, h);
          const line = (cap * 2.6) / (h - Y + cap * 2.6);
          shade.addColorStop(0, 'rgb(8 13 17 / 0)');
          shade.addColorStop(line * 0.72, `rgb(8 13 17 / ${0.42 * seen})`);
          shade.addColorStop(line, `rgb(8 13 17 / ${0.5 * seen})`);
          shade.addColorStop(1, `rgb(8 13 17 / ${0.36 * seen})`);
          g.fillStyle = shade;
          g.fillRect(0, Y - cap * 2.6, w, h);
          mark.deep = 1.08 * (1 - soft(up)); // the feet of the letters, in letter heights below the line
          mark.wake = wake;
          mark.reach = soft(between(u, ...times.line));
          if (u >= times.drop - 0.12 && u - dt < times.drop - 0.12) Object.assign(mark._drop, { x: w / 2, y: -mark.above, falling: true });
          mark.draw(dt);
          if (!mark._drop.falling) mark._drop.wait = 1e9;
          g.drawImage(mark.canvas, 0, Y - mark.above, w, mark.above + mark.below);
          const t = soft(between(u, ...times.text));
          g.textAlign = 'center';
          text.forEach((words, i) => {
            g.globalAlpha = t * (i ? 0.82 : 1);
            g.fillStyle = '#fff';
            g.font = `${i ? 400 : 500} ${Math.round(h * (i ? 0.031 : 0.04))}px Archivo`;
            g.fillText(words, w / 2, Y + cap * 1.62 + h * 0.052 * i);
          });
          g.globalAlpha = 1;
        }
        return all.toDataURL('image/png').slice(22);
      };
    },
    [w, h, word, font, TIMES],
  );
}
