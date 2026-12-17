import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import { initDatabase, getAllInventory, getSyncLedger } from '../electron/db/database';
import { mergeScan, canonicalName, revertSync } from '../electron/inventory/merge';
import type { InventoryItem } from '../shared/types';

before(async () => {
  await initDatabase({ dataDir: path.join(os.tmpdir(), `wft-merge-${Date.now()}`) });
});

const item = (name: string, quantity: number, rank?: number): InventoryItem => ({
  id: `inv_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}${rank !== undefined ? `_${rank}` : ''}`,
  name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), category: 'Warframes', quantity, rank,
  isMastered: false, requiredMR: 0
});
const rows = (name: string) => getAllInventory().filter(i => i.name.toLowerCase().startsWith(name.toLowerCase()));

test('Canonical names: Foundry titles and built-part names map to the tradeable blueprint', () => {
  assert.equal(canonicalName('Nekros Prime Chassis'), 'Nekros Prime Chassis Blueprint');
  assert.equal(canonicalName('Nekros Prime Chassis Blueprint'), 'Nekros Prime Chassis Blueprint');
  assert.equal(canonicalName('Banshee Prime', 'FOUNDRY'), 'Banshee Prime Blueprint');
  assert.equal(canonicalName('Banshee Prime', 'INVENTORY'), 'Banshee Prime', 'the built Warframe in the Warframes tab');
  assert.equal(canonicalName('Wyrm Prime Carapace'), 'Wyrm Prime Carapace', 'sentinel parts have no blueprint');
  assert.equal(canonicalName('Akbolto Prime Barrel'), 'Akbolto Prime Barrel');
});

test('Re-scanning the same page replaces counts, never adds them', () => {
  const t = '2026-10-24T10:00:00.000Z';
  const first = mergeScan([item('Nekros Prime Chassis Blueprint', 1)], { seenAt: t });
  const again = mergeScan([item('Nekros Prime Chassis Blueprint', 1)], { seenAt: t });
  assert.deepEqual(first.added, ['Nekros Prime Chassis Blueprint']);
  assert.deepEqual(again.unchanged, ['Nekros Prime Chassis Blueprint']);
  assert.equal(rows('Nekros Prime Chassis').length, 1);
  assert.equal(rows('Nekros Prime Chassis')[0].quantity, 1);
});

test('Foundry and inventory views of one blueprint are one row', () => {
  mergeScan([item('Oberon Prime Chassis', 2)], { seenAt: '2026-10-24T10:00:00.000Z', screen: 'FOUNDRY' });
  const r = mergeScan([item('Oberon Prime Chassis Blueprint', 3)], { seenAt: '2026-10-24T10:05:00.000Z', screen: 'INVENTORY' });
  assert.deepEqual(r.updated, ['Oberon Prime Chassis Blueprint']);
  const all = rows('Oberon Prime Chassis');
  assert.equal(all.length, 1);
  assert.equal(all[0].quantity, 3, 'the newer screenshot sets the count');
});

test('An older screenshot never overwrites a newer one', () => {
  mergeScan([item('Mag Prime Systems Blueprint', 4)], { seenAt: '2026-10-24T12:00:00.000Z' });
  const old = mergeScan([item('Mag Prime Systems Blueprint', 1)], { seenAt: '2026-10-23T08:00:00.000Z' });
  assert.deepEqual(old.olderSkipped, ['Mag Prime Systems Blueprint']);
  assert.equal(rows('Mag Prime Systems')[0].quantity, 4);
});

test('A read that missed the rank updates the ranked copy instead of adding one', () => {
  mergeScan([{ ...item('Tigris', 1, 30), category: 'Primary' }], { seenAt: '2026-10-24T10:00:00.000Z' });
  mergeScan([{ ...item('Tigris', 1), category: 'Primary' }], { seenAt: '2026-10-24T11:00:00.000Z' });
  const t = rows('Tigris');
  assert.equal(t.length, 1);
  assert.equal(t[0].rank, 30);

  // …and a later read that has the rank upgrades an unranked row.
  mergeScan([{ ...item('Vectis', 1), category: 'Primary' }], { seenAt: '2026-10-24T10:00:00.000Z' });
  mergeScan([{ ...item('Vectis', 1, 30), category: 'Primary' }], { seenAt: '2026-10-24T11:00:00.000Z' });
  const v = rows('Vectis');
  assert.equal(v.length, 1);
  assert.equal(v[0].rank, 30);
});

test('Two real copies at different ranks stay separate (Supra Vandal [0] and [30])', () => {
  mergeScan([{ ...item('Supra Vandal', 1, 0), category: 'Primary' }, { ...item('Supra Vandal', 1, 30), category: 'Primary' }], { seenAt: '2026-10-24T10:00:00.000Z' });
  const s = rows('Supra Vandal').filter(i => i.seenAt);
  assert.deepEqual(s.map(i => i.rank).sort((a, b) => (a ?? 0) - (b ?? 0)), [0, 30]);
});

test('Sync ledger: removing an entry undoes it, but keeps rows a later sync changed', () => {
  mergeScan([item('Gara Prime Systems Blueprint', 2)], { seenAt: '2026-10-24T13:00:00.000Z', source: 'paste', sourceFile: 'a.png' });
  const second = mergeScan(
    [item('Gara Prime Systems Blueprint', 5), item('Gara Prime Chassis Blueprint', 1)],
    { seenAt: '2026-10-24T13:10:00.000Z', source: 'folder', sourceFile: 'b.png' }
  );
  const entry = getSyncLedger().find(e => e.id === second.ledgerId);
  assert.ok(entry);
  assert.equal(entry.source, 'folder');
  assert.equal(entry.added, 1);
  assert.equal(entry.updated, 1);

  const undo = revertSync(second.ledgerId!);
  assert.equal(undo.reverted, 2);
  assert.equal(rows('Gara Prime Systems')[0].quantity, 2, 'back to the first paste');
  assert.equal(rows('Gara Prime Chassis').length, 0, 'the new row is gone');
  assert.ok(!getSyncLedger().some(e => e.id === second.ledgerId));

  const first = getSyncLedger().find(e => e.sourceFile === 'a.png')!;
  mergeScan([item('Gara Prime Systems Blueprint', 9)], { seenAt: '2026-10-24T14:00:00.000Z', source: 'hotkey' });
  const stale = revertSync(first.id);
  assert.deepEqual(stale.keptNewer, ['Gara Prime Systems Blueprint']);
  assert.equal(rows('Gara Prime Systems')[0].quantity, 9);
});

test('Scans without a source (and unchanged re-scans) leave no ledger entry', () => {
  const r = mergeScan([item('Nekros Prime Chassis Blueprint', 1)], { seenAt: '2026-10-24T10:00:00.000Z', source: 'paste' });
  assert.equal(r.ledgerId, undefined);
});
