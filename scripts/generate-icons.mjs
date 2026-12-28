import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const svgPath = resolve(rootDir, 'assets/logo.svg');
const outDir = resolve(rootDir, 'public/icons');
const sizes = [16, 32, 48, 128];

mkdirSync(outDir, { recursive: true });
const svgData = readFileSync(svgPath, 'utf8');

for (const size of sizes) {
  const resvg = new Resvg(svgData, {
    fitTo: { mode: 'width', value: size },
    background: 'rgba(0,0,0,0)',
  });
  const pngData = resvg.render().asPng();
  const outFile = resolve(outDir, `icon-${size}.png`);
  writeFileSync(outFile, pngData);
  console.log(`Generated ${outFile} (${pngData.length} bytes)`);
}
