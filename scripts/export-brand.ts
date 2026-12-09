// Portable logo exports share the same vector source as the website and favicon.
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { brandAssets } from '../src/brand.ts';
const dir = 'docs/brand';
mkdirSync(dir, { recursive: true });
for (const [name, svg] of Object.entries(brandAssets())) writeFileSync(`${dir}/${name}`, svg);
copyFileSync('node_modules/@fontsource-variable/space-grotesk/LICENSE', `${dir}/LICENSE-Space-Grotesk.txt`);
console.log(`Exported ${Object.keys(brandAssets()).length} SVG assets to ${dir}`);
