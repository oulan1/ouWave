import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(rootDir, 'dist');

// 1. Clean dist/
rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

// 2. Generate crisp PNG icons from pure vector SVG
execSync('node scripts/generate-icons.mjs', { cwd: rootDir, stdio: 'inherit' });

// 3. Build popup with Vite + Preact
await viteBuild({
  configFile: resolve(rootDir, 'vite.popup.config.ts'),
  root: rootDir,
});

// 4. Build standalone IIFE bundles for MV3 service worker, MAIN world, and content script
const iifeEntries = [
  {
    entryPoints: [resolve(rootDir, 'src/background/index.ts')],
    outfile: resolve(distDir, 'background.js'),
    target: 'es2022',
  },
  {
    entryPoints: [resolve(rootDir, 'src/main-world/index.ts')],
    outfile: resolve(distDir, 'main-world.js'),
    target: 'es2022',
  },
  {
    entryPoints: [resolve(rootDir, 'src/content/i18n/early.ts')],
    outfile: resolve(distDir, 'i18n-early.js'),
    target: 'es2022',
  },
  {
    entryPoints: [resolve(rootDir, 'src/content/index.tsx')],
    outfile: resolve(distDir, 'content.js'),
    target: 'es2022',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: {
      '.css': 'text',
    },
  },
];

for (const cfg of iifeEntries) {
  await esbuild({
    bundle: true,
    format: 'iife',
    platform: 'browser',
    minify: true,
    sourcemap: false,
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    ...cfg,
  });
  console.log(`Bundled ${cfg.outfile}`);
}

// 5. Copy icons and synced manifest.json
cpSync(resolve(rootDir, 'public/icons'), resolve(distDir, 'icons'), { recursive: true });

const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(resolve(rootDir, 'public/manifest.json'), 'utf8'));
manifest.version = pkg.version;
writeFileSync(resolve(distDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log(`ouWave v${manifest.version} built successfully -> dist/`);
