// Raw tesseract.js text for every labelled fixture, with the bundled offline model (no CDN).
// Run from the repo root:  node rust/ocr-bench/tesseract_raw.mjs
// Writes rust/ocr-bench/tesseract_raw.json for `cargo run --release -p wft-ocr --example ocr_bench`.
import fs from 'fs';
import path from 'path';
import Tesseract from 'tesseract.js';

const root = process.cwd();
const dir = path.join(root, 'tests', 'fixtures', 'screenshots');
const langPath = path.join(root, 'assets', 'tessdata');
const { cases } = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));

const t0 = Date.now();
const worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, { langPath, cachePath: langPath, gzip: false });
await worker.setParameters({ tessedit_pageseg_mode: '3' });
const initMs = Date.now() - t0;

const out = { _initMs: initMs };
for (const c of cases) {
  const started = Date.now();
  const { data } = await worker.recognize(path.join(dir, c.file));
  out[c.file] = { text: data.text, ms: Date.now() - started };
  console.log(`${c.file}: ${out[c.file].ms} ms`);
}
await worker.terminate();
const mem = process.memoryUsage();
out._rssMb = Math.round(mem.rss / 1048576);
fs.writeFileSync(path.join(root, 'rust', 'ocr-bench', 'tesseract_raw.json'), JSON.stringify(out, null, 1));
console.log(`init ${initMs} ms, rss ${out._rssMb} MB`);
