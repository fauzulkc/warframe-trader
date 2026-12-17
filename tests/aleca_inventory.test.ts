import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vaultToInventory, ALECA_SOURCE, type InventoryLookups } from '../electron/aleca/inventory_sync';
import type { AlecaVault } from '../shared/aleca';

const vault = {
  readAt: '2026-12-17T09:00:00.000Z',
  sourceMtime: '2026-12-17T09:00:00.000Z',
  masteryRank: 20,
  platinum: 1240,
  credits: 0,
  endo: 0,
  ducats: 0,
  tradesRemaining: 22,
  relics: [
    { name: 'Neo M1', tier: 'Neo', uniqueName: 'x', intact: 50, exceptional: 1, flawless: 0, radiant: 1, total: 52, vaulted: true },
    { name: 'Lith Z9', tier: 'Lith', uniqueName: 'y', intact: 0, exceptional: 0, flawless: 0, radiant: 0, total: 0, vaulted: false }
  ],
  parts: [
    { name: 'Rubico Prime Barrel', uniqueName: 'p1', count: 2, ducats: 15, setName: 'Rubico Prime', vaulted: true },
    { name: 'Nyx Prime Systems Blueprint', uniqueName: 'p2', count: 1, ducats: 45, setName: 'Nyx Prime', vaulted: true }
  ],
  mods: [
    { name: 'Maim', uniqueName: 'm1', count: 61, bestRank: 3, maxRank: 5, rarity: 'Uncommon', type: 'Melee Mod' },
    { name: 'Primary Exhilarate', uniqueName: 'm2', count: 2, rarity: 'Legendary', type: 'Arcane Enhancement' }
  ],
  gear: [
    { name: 'Rubico Prime', uniqueName: 'g1', category: 'Primary', xp: 1, xpToMaster: 1, mastered: true, isPrime: true, masteryReq: 12, moddedSlots: 0, configs: 1 },
    { name: 'Nyx Prime', uniqueName: 'g2', category: 'Warframe', xp: 1, xpToMaster: 1, mastered: false, isPrime: true, masteryReq: 0, moddedSlots: 0, configs: 1 }
  ],
  resources: [],
  loadouts: [],
  amps: [],
  focus: {} as any,
  standing: {}
} as unknown as AlecaVault;

const catalog: Record<string, { name: string; category?: string; masteryReq?: number }> = {
  'rubico prime': { name: 'Rubico Prime', category: 'Primary', masteryReq: 12 },
  'nyx prime': { name: 'Nyx Prime', category: 'Warframes', masteryReq: 0 },
  'rubico prime barrel': { name: 'Rubico Prime Barrel', category: 'Primary' }
};
const lookups: InventoryLookups = {
  find: name => catalog[name.toLowerCase()],
  price: slug => (slug === 'rubico_prime_barrel' ? 5 : 0)
};

test('AlecaFrame vault becomes the inventory: parts, relics, mods, arcanes and gear', () => {
  const rows = vaultToInventory(vault, lookups, 'now');
  const by = (id: string) => rows.find(r => r.id === id)!;

  const barrel = by('inv_rubico_prime_barrel');
  assert.equal(barrel.quantity, 2);
  assert.equal(barrel.category, 'Primary', 'parts take their set category');
  assert.equal(barrel.isMastered, true, 'the Rubico Prime set is mastered');
  assert.equal(barrel.platPrice, 5);
  assert.equal(barrel.ducatValue, 15);
  assert.equal(barrel.isVaulted, true);
  assert.equal(barrel.sourceScreenshot, ALECA_SOURCE);

  const nyx = by('inv_nyx_prime_systems_blueprint');
  assert.equal(nyx.category, 'Warframes');
  assert.equal(nyx.isMastered, false);
  assert.equal(nyx.rarity, 'Uncommon');

  const relic = by('inv_neo_m1_relic');
  assert.equal(relic.name, 'Neo M1 Relic');
  assert.equal(relic.quantity, 52, 'all refinements counted');
  assert.ok(!rows.some(r => r.name === 'Lith Z9 Relic'), 'empty stacks are left out');

  const maim = by('inv_maim_3');
  assert.equal(maim.category, 'Mods');
  assert.equal(maim.rank, 3);
  assert.equal(maim.quantity, 61);
  assert.equal(by('inv_primary_exhilarate_0').category, 'Arcanes');

  const gun = by('inv_rubico_prime_30');
  assert.equal(gun.isMastered, true);
  assert.equal(gun.isTradeable, false, 'built gear does not trade');
  assert.equal(by('inv_nyx_prime').category, 'Warframes');
});
