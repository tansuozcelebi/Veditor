#!/usr/bin/env node
/**
 * Copies the ONNX runtime's WebAssembly (MIT) into public/ort/, so automatic captions run it from our
 * own origin – the site's Content-Security-Policy allows no foreign scripts. Git-ignored, like public/ffmpeg/.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules/onnxruntime-web/dist'), to = join(root, 'public/ort');
if (!existsSync(from)) { console.warn('⚠ onnxruntime-web is not installed – automatic captions will not work'); process.exit(0); }
mkdirSync(to, { recursive: true });
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) {
  const src = join(from, f), dst = join(to, f);
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) continue;
  copyFileSync(src, dst);
  console.log(`  onnx runtime → public/ort/${f} (${(statSync(dst).size / 1048576).toFixed(1)} MB)`);
}
