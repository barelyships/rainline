// Preview of one area (?area=name) or the whole city (?area=all), with the same window.__rl.still() as the game.
import { Kit } from '../../src/world/kit.js';
import { build } from '../../src/world/city.js';
import { preview } from './preview.js';
const area = new URLSearchParams(location.search).get('area') || 'all',
  kit = new Kit();
build(kit, { only: area === 'all' ? null : [area] });
await preview(kit);
