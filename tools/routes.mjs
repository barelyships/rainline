// Sends bots along every route of the finished city, several at a time: npm run routes. Exits with 1 when one of them cannot be finished.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { args, at } from './lib.mjs';

const a = args(),
  kit = new Kit();
build(kit);
const names = Object.keys(kit.paths).filter((n) => !a.only || n.includes(a.only)),
  n = Number(a.jobs ?? Math.max(1, availableParallelism() - 1)),
  failed = [];
let done = 0;
/** One process walks through a list of routes, so that the city is only built once per process. */
const walk = (list) =>
  new Promise((res) => {
    let out = '';
    const p = spawn(
      process.execPath,
      [at('tools/playtest.mjs'), '--world', at('src/world/city.js'), '--paths', list.join(','), '--timeout', '45', ...(a.foot ? ['--foot'] : [])],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    p.stdout.on('data', (d) => {
      out += d;
    });
    p.on('exit', () => {
      for (const l of out.split('\n')) {
        if (/^(ok|FAIL) /.test(l)) {
          done++;
          console.log(l);
          if (l.startsWith('FAIL')) failed.push(l.split(/\s+/)[1]);
        }
      }
      res();
    });
  });
await Promise.all(Array.from({ length: n }, (_, i) => walk(names.filter((_, j) => j % n === i))));
console.log(`${done} of ${names.length} routes played, ${failed.length} failed${failed.length ? ': ' + failed.join(', ') : ''}`);
process.exit(failed.length || done < names.length ? 1 : 0);
