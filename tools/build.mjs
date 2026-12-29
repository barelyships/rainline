// Builds the whole game into one self-contained file: docs/index.html (GitHub Pages can serve /docs as is).
import { writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { bundleHTML, at, args } from './lib.mjs';

const a = args();
const html = await bundleHTML({ minify: !a.dev });
const out = a.out ?? at('docs/index.html');
await mkdir(at('docs'), { recursive: true });
await writeFile(out, html);
console.log(`${out}  ${(html.length / 1024).toFixed(0)} KB  (${(gzipSync(html).length / 1024).toFixed(0)} KB gzipped)`);
