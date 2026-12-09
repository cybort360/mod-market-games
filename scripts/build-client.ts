// Bundles src/client/main.ts (and the shared game/spec/market modules it imports) for the browser.
import * as esbuild from 'esbuild';
import { brandAssets } from '../src/brand.ts';

const watch = process.argv.includes('--watch');
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

// The studio (React + React Flow) is code-split into its own chunk and only loads on /mod/studio.
rmSync('dist/client', { recursive: true, force: true });
mkdirSync('dist/client', { recursive: true });
copyFileSync('node_modules/@xyflow/react/dist/style.css', 'dist/client/xyflow.css');
mkdirSync('dist/client/brand', { recursive: true });
for (const [name, svg] of Object.entries(brandAssets())) writeFileSync(`dist/client/brand/${name}`, svg);
copyFileSync('node_modules/@fontsource-variable/space-grotesk/LICENSE', 'dist/client/brand/LICENSE-Space-Grotesk.txt');
// Self-hosted fonts (OFL-1.1, latin subset, variable weight) and their licences: no third-party font requests.
mkdirSync('dist/client/fonts', { recursive: true });
for (const [pkg, out] of [['space-grotesk', 'space-grotesk'], ['manrope', 'manrope'], ['geist-mono', 'geist-mono']] as const) {
  copyFileSync(`node_modules/@fontsource-variable/${pkg}/files/${pkg}-latin-wght-normal.woff2`, `dist/client/fonts/${out}.woff2`);
  copyFileSync(`node_modules/@fontsource-variable/${pkg}/LICENSE`, `dist/client/fonts/LICENSE-${out}.txt`);
}
const options: esbuild.BuildOptions = {
  entryPoints: ['src/client/main.ts'],
  outdir: 'dist/client',
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  splitting: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV === 'production' ? 'production' : 'development') },
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  platform: 'browser',
  sourcemap: true,
  minify: process.env.NODE_ENV === 'production',
  logLevel: 'info',
  legalComments: 'none',
};
// The design system: layered CSS sources bundled into one stylesheet. Font URLs stay absolute (served from /fonts/).
const css: esbuild.BuildOptions = {
  entryPoints: { style: 'src/client/styles/index.css' },
  outdir: 'dist/client',
  bundle: true,
  external: ['/fonts/*'],
  minify: process.env.NODE_ENV === 'production',
  target: ['chrome111', 'safari16.4', 'firefox115'], // @layer support everywhere we target
  logLevel: 'info',
  legalComments: 'none',
};
if (watch) { await (await esbuild.context(options)).watch(); await (await esbuild.context(css)).watch(); }
else { await esbuild.build(options); await esbuild.build(css); }
