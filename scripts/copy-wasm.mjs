import fs from 'node:fs';
import path from 'node:path';

const candidates = [
  path.resolve('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'),
  path.resolve('node_modules/zxing-wasm/dist/full/zxing_full.wasm'),
];
const targetDir = path.resolve('public');
const targetFile = path.join(targetDir, 'zxing_reader.wasm');

const source = candidates.find((p) => fs.existsSync(p));
if (!source) {
  console.warn('[copy-wasm] zxing_reader.wasm not found yet — skip');
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(source, targetFile);
console.log(`[copy-wasm] Copied ${path.basename(source)} -> public/zxing_reader.wasm`);
