// Shared helpers for the build, the dev server and every headless test tool.
import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const at = (...p) => path.join(ROOT, ...p);

export const esbuildOptions = (o = {}) => ({
  entryPoints: [o.entry ?? at('src/main.js')],
  bundle: true,
  format: 'esm',
  target: ['es2022', 'safari16'],
  outdir: at('dist'),
  write: false,
  minify: !!o.minify,
  sourcemap: o.minify ? false : 'inline',
  legalComments: 'none',
  loader: { '.woff2': 'dataurl', '.bin': 'binary', '.glsl': 'text', '.png': 'dataurl', '.jpg': 'dataurl' },
  define: { __DEV__: o.minify ? 'false' : 'true' },
  logLevel: 'silent',
});

/** Bundles the game (or another entry) into one self-contained HTML string. */
export async function bundleHTML(o = {}) {
  const r = await esbuild.build(esbuildOptions(o));
  // the same name twice in one table silently throws the first value away
  const twice = r.warnings.filter((w) => w.id === 'duplicate-object-key' || w.id === 'duplicate-case');
  if (twice.length) throw new Error(twice.map((w) => `${w.location?.file}:${w.location?.line} ${w.text}`).join('\n'));
  const js = r.outputFiles.find((f) => f.path.endsWith('.js'))?.text ?? '';
  const css = r.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? '';
  const tpl = await readFile(o.template ?? at('src/index.html'), 'utf8');
  // function replacers: bundle text may contain "$&" and friends
  return tpl.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js.replaceAll('</script', '<\\/script'));
}

/**
 * Painted materials and signs, cached between runs of the preview tools: without a GPU they take half a minute to paint.
 * The file name contains a hash of the code that paints them, so an edit never shows stale textures.
 */
const PAINTERS = { forge: ['src/render/forge.js', 'src/render/forge-shaders.js'], signs: ['src/world/signs.js', 'src/render/sign-atlas.js'] };
async function cacheFile(kind) {
  const h = createHash('sha1');
  for (const f of PAINTERS[kind]) h.update(await readFile(at(f)).catch(() => ''));
  return at('dist/cache', `${kind}-${h.digest('hex').slice(0, 12)}.bin`);
}
async function serveCache(req, rep) {
  const kind = req.url.slice(7);
  if (!PAINTERS[kind]) {
    rep.writeHead(404).end();
    return;
  }
  const file = await cacheFile(kind);
  if (req.method === 'POST') {
    const parts = [];
    for await (const c of req) parts.push(c);
    await mkdir(at('dist/cache'), { recursive: true });
    const tmp = `${file}.${process.pid}`;
    await writeFile(tmp, Buffer.concat(parts));
    await rename(tmp, file); // atomic: other tools may be reading
    rep.writeHead(204).end();
    return;
  }
  const data = await readFile(file).catch(() => null);
  if (!data) {
    rep.writeHead(204).end();
    return;
  }
  rep.writeHead(200, { 'content-type': 'application/octet-stream' }).end(data);
}

/** Serves one HTML string on a free local port, plus /cache/* for the preview tools. */
export function serve(getHTML, port = 0) {
  return new Promise((res) => {
    const s = http.createServer(async (req, rep) => {
      try {
        if (req.url.startsWith('/favicon')) {
          rep.writeHead(204).end();
          return;
        }
        if (req.url.startsWith('/cache/')) {
          await serveCache(req, rep);
          return;
        }
        rep.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        rep.end(typeof getHTML === 'function' ? await getHTML(req) : getHTML);
      } catch (e) {
        rep.end('<pre>' + String(e.message ?? e).replace(/</g, '&lt;'));
      }
    });
    s.listen(port, '127.0.0.1', () => res({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() }));
  });
}

/** Headless Chromium from the globally installed Playwright. */
export async function browser(o = {}) {
  const require = createRequire(import.meta.url);
  let pw;
  try {
    pw = require('playwright');
  } catch {
    pw = createRequire('/opt/node22/lib/node_modules/')('playwright');
  }
  return pw.chromium.launch({
    args: [
      '--ignore-gpu-blocklist',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
      '--js-flags=--expose-gc',
      ...(o.args ?? []),
    ],
  });
}

/** `--key value` and `--flag` parsing. */
export function args(argv = process.argv.slice(2)) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2),
        n = argv[i + 1];
      if (n === undefined || n.startsWith('--')) o[k] = true;
      else {
        o[k] = n;
        i++;
      }
    } else o._.push(a);
  }
  return o;
}
