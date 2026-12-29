// The material and light test block.
import { Kit } from '../../src/world/kit.js';
import { build } from '../../src/world/lookdev.js';
import { preview } from './preview.js';
const kit = new Kit();
build(kit);
await preview(kit);
