// Screenshot accuracy suite: runs the real offline OCR pipeline over every
// labelled fixture and scores it. Usage:
//   npx tsx tests/screenshot_accuracy.ts            (all cases)
//   npx tsx tests/screenshot_accuracy.ts relics     (cases whose file contains "relics")
// Writes tests/fixtures/screenshots/REPORT.md and exits non-zero below the bar.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initDatabase } from '../electron/db/database';
import { parseScreenshot } from '../electron/ocr/parser';
import { terminateOcr } from '../electron/ocr/ocr_engine';

const DIR = path.join(process.cwd(), 'tests', 'fixtures', 'screenshots');
const MIN_RECALL = Number(process.env.MIN_RECALL ?? 0.9);
const MIN_PRECISION = Number(process.env.MIN_PRECISION ?? 0.9);

interface Case {
  file: string;
  screen: string;
  items: [string, number][];
  absent?: string[];
}

/** Compare by identity, not by the suffixes the game and our catalog disagree on. */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s*\[\d+\]\s*/g, ' ')
    .replace(/&/g, 'and')
    .replace(/\s+(blueprint|relic|set)\b/g, '')
    .replace(/\s+(intact|exceptional|flawless|radiant)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const filter = process.argv[2];
const { cases } = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8')) as { cases: Case[] };
const selected = cases.filter(c => !filter || c.file.includes(filter));

await initDatabase({ dataDir: path.join(os.tmpdir(), `wft-accuracy-${Date.now()}`) });

const rows: string[] = [];
let tp = 0, fn = 0, fp = 0, qtyOk = 0, absentHits = 0;
const misses: string[] = [];
const started = Date.now();

for (const c of selected) {
  const t0 = Date.now();
  const res = await parseScreenshot(path.join(DIR, c.file), { persist: false });
  const got = new Map<string, number>();
  for (const it of res.items) {
    const key = normalizeName(it.name);
    got.set(key, (got.get(key) ?? 0) + it.quantity);
  }
  const want = new Map<string, number>();
  for (const [name, qty] of c.items) want.set(normalizeName(name), (want.get(normalizeName(name)) ?? 0) + qty);

  const missed = [...want.keys()].filter(k => !got.has(k));
  const extra = [...got.keys()].filter(k => !want.has(k));
  const found = [...want.keys()].filter(k => got.has(k));
  const qtyRight = found.filter(k => got.get(k) === want.get(k));
  const wrongAbsent = (c.absent ?? []).map(normalizeName).filter(k => got.has(k));

  tp += found.length; fn += missed.length; fp += extra.length; qtyOk += qtyRight.length; absentHits += wrongAbsent.length;
  const recall = want.size ? found.length / want.size : 1;
  const precision = got.size ? found.length / got.size : 1;
  rows.push(`| ${c.file} | ${c.screen} | ${res.layoutType ?? '—'} | ${found.length}/${want.size} | ${(recall * 100).toFixed(0)}% | ${(precision * 100).toFixed(0)}% | ${qtyRight.length}/${found.length} | ${((Date.now() - t0) / 1000).toFixed(1)}s |`);
  if (missed.length || extra.length || wrongAbsent.length || qtyRight.length < found.length) {
    const wrongQty = found.filter(k => got.get(k) !== want.get(k)).map(k => `${k} (got ${got.get(k)}, want ${want.get(k)})`);
    misses.push(`**${c.file}**\n- missed: ${missed.join(', ') || '—'}\n- extra: ${extra.join(', ') || '—'}\n- wrong count: ${wrongQty.join(', ') || '—'}${wrongAbsent.length ? `\n- unowned but detected: ${wrongAbsent.join(', ')}` : ''}`);
  }
  console.log(`${c.file}: ${found.length}/${want.size} found, ${extra.length} extra, ${qtyRight.length}/${found.length} counts`);
  if (process.env.VERBOSE) {
    console.log(`  missed: ${missed.join(' | ')}\n  extra: ${extra.join(' | ')}`);
    console.log(`  read: ${res.items.map(i => `${i.name} x${i.quantity}`).join(' | ')}`);
  }
}
await terminateOcr();

const recall = tp / Math.max(1, tp + fn);
const precision = tp / Math.max(1, tp + fp);
const qtyAcc = qtyOk / Math.max(1, tp);
const summary = [
  `# Screenshot accuracy report`,
  ``,
  `Generated ${new Date().toISOString()} · ${selected.length} screenshots · ${((Date.now() - started) / 1000).toFixed(0)}s total · offline OCR`,
  ``,
  `| Metric | Result |`,
  `| --- | --- |`,
  `| Items found (recall) | ${tp}/${tp + fn} = **${(recall * 100).toFixed(1)}%** |`,
  `| Detections that were right (precision) | ${tp}/${tp + fp} = **${(precision * 100).toFixed(1)}%** |`,
  `| Stack counts exactly right | ${qtyOk}/${tp} = **${(qtyAcc * 100).toFixed(1)}%** |`,
  `| Unowned relics wrongly detected | ${absentHits} |`,
  ``,
  `| Screenshot | Screen | Detected layout | Found | Recall | Precision | Counts right | Time |`,
  `| --- | --- | --- | --- | --- | --- | --- | --- |`,
  ...rows,
  ``,
  `## Differences`,
  ``,
  misses.join('\n\n') || 'None.'
].join('\n');

if (!filter) fs.writeFileSync(path.join(DIR, 'REPORT.md'), summary + '\n');
console.log(`\nRECALL ${(recall * 100).toFixed(1)}%  PRECISION ${(precision * 100).toFixed(1)}%  COUNTS ${(qtyAcc * 100).toFixed(1)}%  ABSENT-HITS ${absentHits}`);
if (recall < MIN_RECALL || precision < MIN_PRECISION || absentHits > 0) process.exitCode = 1;
