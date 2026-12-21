import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

// Bundle the client app + the AI web worker (separate entry so it loads as a Worker).
await esbuild.build({
  entryPoints: ['src/client/app.js'],
  bundle: true,
  format: 'esm',
  splitting: false,
  outfile: 'dist/app.js',
  minify: true,
  sourcemap: false,
  // chess.js is bundled in; the ai-worker is referenced via new URL() and
  // esbuild will emit it as a separate chunk automatically.
  loader: { '.js': 'js' }
});

// The worker is loaded with new URL('./ai-worker.js', import.meta.url).
// esbuild handles this when bundle:true, emitting the worker file. To be safe
// we also build it explicitly to a predictable name.
await esbuild.build({
  entryPoints: ['src/client/ai-worker.js'],
  bundle: true,
  format: 'esm',
  outfile: 'dist/ai-worker.js',
  minify: true
});

// Copy static assets.
cpSync('src/client/index.html', 'dist/index.html');
cpSync('src/client/styles.css', 'dist/styles.css');

console.log('✓ Client built to dist/');
