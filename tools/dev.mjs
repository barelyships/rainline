// `npm run dev`: rebuilds on every page load, so there is nothing to watch and nothing to restart.
import { bundleHTML, serve, args } from './lib.mjs';

const port = Number(args().port ?? 5173);
const s = await serve(() => bundleHTML(), port);
console.log(`RAINLINE dev server: ${s.url}`);
