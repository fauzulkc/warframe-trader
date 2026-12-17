import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import { initDatabase, getAllInventory, getScanHistory, getSettings, saveSettings, upsertInventoryItem } from '../electron/db/database';
import { marketClient } from '../electron/market/client';
import { recordScan, refreshScanPrices, describeValue } from '../electron/market/scan_prices';
import type { ParseResult } from '../electron/ocr/parser';
import type { InventoryItem } from '../shared/types';

before(async () => {
  await initDatabase({ dataDir: path.join(os.tmpdir(), `wft-scans-${Date.now()}`) });
});

const item = (name: string, quantity: number, platPrice: number, isTradeable = true): InventoryItem => ({
  id: `inv_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
  name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), category: 'Prime Parts', quantity,
  isMastered: false, requiredMR: 0, platPrice, isTradeable
});

test('Mastery rank saves on its own and reads back, including the default 16', () => {
  saveSettings({ playerMasteryRank: 16 });
  assert.equal(getSettings().playerMasteryRank, 16);
  saveSettings({ playerMasteryRank: 0 });
  assert.equal(getSettings().playerMasteryRank, 0);
  saveSettings({ playerMasteryRank: 27 });
  assert.equal(getSettings().playerMasteryRank, 27);
});

test('A hotkey scan is recorded at once, then re-priced live into history and the vault', async () => {
  const parts = [item('Nyx Prime Neuroptics Blueprint', 2, 10), item('Wyrm Prime Carapace', 3, 5), item('Forma Blueprint', 1, 0, false)];
  parts.forEach(p => upsertInventoryItem(p));
  const result: ParseResult = { sourceFile: 'C:\\shots\\capture_1.png', items: parts.map(p => ({ ...p })), usedAI: false, notes: '' };

  const entry = recordScan(result, 'hotkey');
  assert.equal(entry.prices, 'cached');
  assert.equal(entry.totalPlat, 2 * 10 + 3 * 5, 'untradeable items are not counted');
  assert.equal(getScanHistory()[0].id, entry.id, 'saved before prices arrive');

  const asked: string[] = [];
  const original = marketClient.getItemOrders;
  marketClient.getItemOrders = (async (slug: string, force: boolean) => {
    asked.push(`${slug}:${force}`);
    const sell = slug.startsWith('nyx') ? 25 : 17;
    return { slug, lowestSellPrice: sell, highestBuyPrice: sell - 3, activeSellersCount: 4, updatedAt: new Date().toISOString() };
  }) as typeof original;
  try {
    const priced = await refreshScanPrices(result, entry);
    assert.deepEqual(asked, ['nyx_prime_neuroptics_blueprint:true', 'wyrm_prime_carapace:true'], 'fresh lookups, untradeable skipped');
    assert.equal(priced.prices, 'live');
    assert.equal(priced.totalPlat, 2 * 25 + 3 * 17);
    assert.equal(priced.items[0].buy, 22);
    const saved = getScanHistory().find(e => e.id === entry.id)!;
    assert.equal(saved.prices, 'live', 'history entry updated in place');
    assert.equal(getScanHistory().filter(e => e.id === entry.id).length, 1);
    assert.equal(getAllInventory().find(i => i.name === 'Wyrm Prime Carapace')!.platPrice, 17, 'vault price updated');
    assert.match(describeValue(priced), /^101p total — Nyx Prime Neuroptics Blueprint ×2 25p/);
  } finally {
    marketClient.getItemOrders = original;
  }
});

test('Offline: the scan keeps its cached answer', async () => {
  const result: ParseResult = { sourceFile: 'C:\\shots\\capture_2.png', items: [item('Wyrm Prime Carapace', 1, 5)], usedAI: false, notes: '' };
  const entry = recordScan(result, 'hotkey');
  const original = marketClient.getItemOrders;
  marketClient.getItemOrders = (async () => null) as typeof original;
  try {
    const priced = await refreshScanPrices(result, entry);
    assert.equal(priced.prices, 'cached');
    assert.equal(priced.totalPlat, 5);
  } finally {
    marketClient.getItemOrders = original;
  }
});
