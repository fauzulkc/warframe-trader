// Manual check: parse one screenshot with the bundled, offline OCR pipeline.
// Usage: npx tsx tests/check_offline_ocr.ts <image>
import os from 'os';
import path from 'path';
import { initDatabase } from '../electron/db/database';
import { parseScreenshot } from '../electron/ocr/parser';
import { terminateOcr, getOcrModelPath } from '../electron/ocr/ocr_engine';

const image = process.argv[2];
await initDatabase({ dataDir: path.join(os.tmpdir(), 'wft-ocr-check') });
const started = Date.now();
const res = await parseScreenshot(image, { persist: false });
console.log(JSON.stringify({ model: getOcrModelPath(), ms: Date.now() - started, items: res.items.map(i => `${i.name} x${i.quantity}`), notes: res.notes }, null, 2));
await terminateOcr();
