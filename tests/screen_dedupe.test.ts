import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PNG } from 'pngjs';
import { initDatabase, getAllInventory, getProcessedScreen, saveProcessedScreen, insertTrade, deleteInventoryItem, upsertInventoryItem } from '../electron/db/database';
import { mergeScan, revertSync } from '../electron/inventory/merge';
import { hashImage } from '../electron/ocr/image';
import { parseScreenshot } from '../electron/ocr/parser';
import type { InventoryItem } from '../shared/types';

const dir = path.join(os.tmpdir(), `wft-dedupe-${Date.now()}`);

before(async () => {
  await initDatabase({ dataDir: dir });
});

const item = (name: string, quantity: number): InventoryItem => ({
  id: `inv_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
  name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), category: 'Warframes', quantity,
  isMastered: false, requiredMR: 0
});
const rows = (name: string) => getAllInventory().filter(i => i.name.toLowerCase().startsWith(name.toLowerCase()));

/** A small PNG; `level` picks its colour. */
function writePng(file: string, level: number, compression = 6) {
  const png = new PNG({ width: 8, height: 8 });
  png.data.fill(level);
  fs.writeFileSync(file, PNG.sync.write(png, { deflateLevel: compression }));
}

test('The hash follows the pixels, not the file: a re-encoded copy matches, a different picture does not', () => {
  const a = path.join(dir, 'a.png'), copy = path.join(dir, 'copy.png'), other = path.join(dir, 'other.png');
  writePng(a, 40, 9);
  writePng(copy, 40, 0);
  writePng(other, 41);
  assert.notDeepEqual(fs.readFileSync(a), fs.readFileSync(copy), 'the files differ byte-for-byte');
  assert.equal(hashImage(a), hashImage(copy));
  assert.notEqual(hashImage(a), hashImage(other));
});

test('A picture already read is skipped: no OCR, no vault change, the earlier result is returned', async () => {
  const file = path.join(dir, 'seen.png');
  writePng(file, 90);
  const before = getAllInventory().length;
  saveProcessedScreen({
    hash: hashImage(file), at: '2026-10-20T09:00:00.000Z', seenAt: '2026-10-20T08:59:00.000Z', sourceFile: 'old.png',
    result: { items: [item('Rhino Prime Blueprint', 1)], notes: 'Read 1 items', layoutType: 'INVENTORY' }
  });

  const result = await parseScreenshot(file, { source: 'paste' });
  assert.deepEqual(result.duplicateOf, { at: '2026-10-20T09:00:00.000Z', seenAt: '2026-10-20T08:59:00.000Z', sourceFile: 'old.png' });
  assert.equal(result.merge, undefined);
  assert.deepEqual(result.items.map(i => i.name), ['Rhino Prime Blueprint']);
  assert.equal(getAllInventory().length, before);
});

test('Undoing a sync forgets its screenshot, so it can be imported again', () => {
  const r = mergeScan([item('Volt Prime Blueprint', 1)], { seenAt: '2026-10-24T10:00:00.000Z', source: 'paste', sourceFile: 'v.png' });
  saveProcessedScreen({ hash: 'volt', at: '2026-10-24T10:00:01.000Z', seenAt: '2026-10-24T10:00:00.000Z', sourceFile: 'v.png', ledgerId: r.ledgerId, result: { items: [], notes: '' } });
  revertSync(r.ledgerId!);
  assert.equal(getProcessedScreen('volt'), undefined);
});

test('An item sold out after the screenshot was taken does not come back from it', () => {
  mergeScan([item('Saryn Prime Neuroptics Blueprint', 1)], { seenAt: '2026-10-24T10:00:00.000Z' });
  insertTrade({
    id: 't_saryn', at: '2026-10-24T11:00:00.000Z', kind: 'SELL', plat: 20, source: 'manual',
    items: [{ name: 'Saryn Prime Neuroptics', quantity: 1, plat: 20 }]
  });
  // What applyTradeToInventory does when the last one leaves.
  deleteInventoryItem('inv_saryn_prime_neuroptics_blueprint');

  const older = mergeScan([item('Saryn Prime Neuroptics Blueprint', 1)], { seenAt: '2026-10-24T10:30:00.000Z' });
  assert.deepEqual(older.olderSkipped, ['Saryn Prime Neuroptics Blueprint']);
  assert.equal(rows('Saryn Prime Neuroptics').length, 0);

  const newer = mergeScan([item('Saryn Prime Neuroptics Blueprint', 1)], { seenAt: '2026-10-24T12:00:00.000Z' });
  assert.deepEqual(newer.added, ['Saryn Prime Neuroptics Blueprint'], 'a screenshot after the sale (bought another) still counts');
});

test('A row a trade changed is dated by the trade, so an older screenshot cannot restore it', () => {
  mergeScan([item('Mesa Prime Blueprint', 3)], { seenAt: '2026-10-24T10:00:00.000Z' });
  const row = rows('Mesa Prime Blueprint')[0];
  // What applyTradeToInventory writes after selling one.
  upsertInventoryItem({ ...row, quantity: 2, seenAt: '2026-10-24T11:00:00.000Z' });

  const replay = mergeScan([item('Mesa Prime Blueprint', 3)], { seenAt: '2026-10-24T10:00:00.000Z' });
  assert.deepEqual(replay.olderSkipped, ['Mesa Prime Blueprint']);
  assert.equal(rows('Mesa Prime Blueprint')[0].quantity, 2);
});
