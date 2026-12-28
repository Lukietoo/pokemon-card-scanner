// Copy the installed, lockfile-pinned runtime. No postinstall downloads or CDN at scan time.
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const tesseract = createRequire(require.resolve('tesseract.js/package.json'));
const coreDir = path.dirname(tesseract.resolve('tesseract.js-core/package.json'));
const modelDir = path.dirname(require.resolve('@tesseract.js-data/eng/package.json'));
const target = fileURLToPath(new URL('../public/ocr/', import.meta.url));
await mkdir(target, { recursive: true });
const assets = [
  [require.resolve('tesseract.js/dist/worker.min.js'), 'worker.min.js'],
  [require.resolve('tesseract.js/dist/worker.min.js.LICENSE.txt'), 'worker.min.js.LICENSE.txt'],
  [require.resolve('tesseract.js/LICENSE.md'), 'TESSERACT-LICENSE.md'],
  [path.join(coreDir, 'LICENSE'), 'CORE-LICENSE'],
  [path.join(modelDir, '4.0.0_best_int/eng.traineddata.gz'), 'eng.traineddata.gz'],
  [path.join(modelDir, 'package.json'), 'MODEL-package.json'],
];
// Let the worker feature-detect SIMD instead of assuming a particular browser.
// These .wasm.js entrypoints already embed the WebAssembly bytes.
for (const variant of ['', '-simd', '-relaxedsimd']) {
  const name = `tesseract-core${variant}-lstm.wasm.js`;
  assets.push([path.join(coreDir, name), name]);
}
await Promise.all(assets.map(([source, name]) => copyFile(source, path.join(target, name))));
