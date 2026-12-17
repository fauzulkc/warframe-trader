import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { decryptBlob } from '../electron/aleca/decrypt';
import { splitRelicPath, relicTier, setNameOf, reference } from '../electron/aleca/reference';
import { bestOfNValue, buildReport } from '../electron/aleca/advisor';
import type { PriceIndex, PricePoint } from '../electron/aleca/prices';
import type { AlecaVault } from '../shared/aleca';
import { arcaneCopiesForRank, arcaneRankFromCopies, arcaneProgress } from '../shared/mod_cost';
import { ARCANE_META, ARCANES_NOT_IN_DATA } from '../electron/aleca/meta';

// --- snapshot decryption -----------------------------------------------------

const KEY = Buffer.from('LEO-ALEC\tEO-ALEC', 'latin1');
const IV = Buffer.from([49, 50, 70, 71, 66, 51, 54, 45, 76, 69, 51, 45, 113, 61, 57, 0]);

function encrypt(text: string): Buffer {
  const c = crypto.createCipheriv('aes-128-cbc', KEY, IV);
  return Buffer.concat([c.update(text, 'utf-8'), c.final()]);
}

test('decryptBlob reads back what AlecaFrame would have written', () => {
  const payload = JSON.stringify({ InventoryJson: JSON.stringify({ PlayerLevel: 21 }) });
  assert.equal(decryptBlob(encrypt(payload)), payload);
});

test('decryptBlob rejects a half-written snapshot instead of returning junk', () => {
  const partial = encrypt('{"a":1}').subarray(0, 7);
  assert.throws(() => decryptBlob(partial), /whole number of AES blocks/);
});

// --- relic identity ----------------------------------------------------------

test('every refinement of a relic collapses onto the Intact path', () => {
  const base = '/Lotus/Types/Game/Projections/T1VoidProjectionLimboPrimeBBronze';
  for (const [suffix, expected] of [['Bronze', 'intact'], ['Silver', 'exceptional'], ['Gold', 'flawless'], ['Platinum', 'radiant']] as const) {
    const path = base.replace(/Bronze$/, suffix);
    assert.deepEqual(splitRelicPath(path), { base, refinement: expected });
  }
});

test('non-relic paths are not mistaken for relics', () => {
  assert.equal(splitRelicPath('/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod'), null);
  // A prime part whose name happens to end in a refinement word must not match.
  assert.equal(splitRelicPath('/Lotus/Types/Recipes/Weapons/WeaponParts/SomethingGold'), null);
});

test('relic tiers and set names come off the display name', () => {
  assert.equal(relicTier('Meso D3'), 'Meso');
  assert.equal(relicTier('Requiem I'), 'Requiem');
  assert.equal(relicTier('Something Else'), 'Other');
  assert.equal(setNameOf('Akstiletto Prime Barrel'), 'Akstiletto Prime');
  // The set itself has no parent set.
  assert.equal(setNameOf('Akstiletto Prime'), undefined);
  assert.equal(setNameOf('Braton Barrel'), undefined);
});

// --- radshare maths ----------------------------------------------------------

test('taking the best of four drops beats one drop, and never beats the jackpot', () => {
  const table = [
    { value: 0, p: 0.5001 }, // three commons worth nothing
    { value: 20, p: 0.4 }, // two uncommons
    { value: 100, p: 0.0999 } // one rare
  ];
  const solo = table.reduce((n, r) => n + r.value * r.p, 0);
  const four = bestOfNValue(table, 4);
  assert.ok(four > solo, `best-of-four ${four} should beat solo ${solo}`);
  assert.ok(four < 100, 'best-of-four cannot exceed the most valuable reward');
  // More players can only help.
  assert.ok(bestOfNValue(table, 4) >= bestOfNValue(table, 2));
  assert.equal(Math.round(bestOfNValue(table, 1) * 100) / 100, Math.round(solo * 100) / 100);
});

test('a table where nothing is worth anything is worth nothing', () => {
  assert.equal(bestOfNValue([{ value: 0, p: 1 }], 4), 0);
});

// --- the report --------------------------------------------------------------

/** A price index backed by a plain table, so tests never touch the network. */
function fakePrices(table: Record<string, Partial<PricePoint>>): PriceIndex {
  const get = (name: string): PricePoint | undefined => {
    const row = table[name];
    if (!row) return undefined;
    return { closedMedian: 0, closedVolume: 0, sellMedian: 0, sellMin: 0, buyMedian: 0, sellOrders: 0, buyOrders: 0, ...row };
  };
  return {
    date: '2026-11-24',
    items: Object.keys(table).length,
    get,
    has: name => Boolean(get(name)),
    worth: name => get(name)?.closedMedian ?? 0,
    cost: name => get(name)?.sellMedian ?? 0,
    demand: name => get(name)?.closedVolume ?? 0
  };
}

function vaultWith(overrides: Partial<AlecaVault> = {}): AlecaVault {
  return {
    readAt: '2026-11-26T00:00:00.000Z',
    sourceMtime: '2026-11-26T00:00:00.000Z',
    masteryRank: 21,
    platinum: 100,
    credits: 0,
    endo: 0,
    ducats: 0,
    tradesRemaining: 8,
    relics: [],
    parts: [],
    mods: [],
    gear: [],
    resources: [],
    loadouts: [],
    amps: [],
    focus: { pool: 0, schools: [] },
    standing: {},
    unresolved: [],
    ...overrides
  };
}

test('a cheap part with ducats is melted, a valuable one is listed', () => {
  const vault = vaultWith({
    parts: [
      { name: 'Cheap Prime Barrel', uniqueName: 'a', count: 3, ducats: 45, setName: 'Cheap Prime', vaulted: false },
      { name: 'Rich Prime Blade', uniqueName: 'b', count: 2, ducats: 15, setName: 'Rich Prime', vaulted: true }
    ],
    // Owning the sets means no copy has to be held back for crafting.
    gear: [
      { name: 'Cheap Prime', uniqueName: 'g1', category: 'Primary', xp: 450_000, xpToMaster: 450_000, mastered: true, isPrime: true, masteryReq: 0, moddedSlots: 8, configs: 1 },
      { name: 'Rich Prime', uniqueName: 'g2', category: 'Melee', xp: 450_000, xpToMaster: 450_000, mastered: true, isPrime: true, masteryReq: 0, moddedSlots: 8, configs: 1 }
    ]
  });
  const prices = fakePrices({
    'Cheap Prime Barrel': { closedMedian: 4, closedVolume: 3, sellMedian: 5 },
    'Rich Prime Blade': { closedMedian: 60, closedVolume: 40, sellMedian: 65 }
  });
  const report = buildReport(vault, prices);

  const melt = report.keepForDucats.find(a => a.subject.startsWith('Cheap Prime Barrel'));
  assert.ok(melt, 'the 4p part should be ducat fodder');
  assert.equal(melt!.ducats, 135, 'all three copies melt because the set is already built');
  assert.ok(!report.sellForPlat.some(a => a.subject.startsWith('Cheap Prime Barrel')));

  const sell = report.sellForPlat.find(a => a.subject.startsWith('Rich Prime Blade'));
  assert.ok(sell, 'the 60p part should be listed');
  assert.equal(sell!.plat, 120);
  assert.ok(!report.keepForDucats.some(a => a.subject.startsWith('Rich Prime Blade')));
  assert.equal(report.summary.sellableValuePlat, 120);
  assert.equal(report.summary.ducatBankAvailable, 135);
});

test('a low-ducat part that still sells is never melted', () => {
  // 15 ducats is about 2p at Baro's rates. Melting a part that sells for 10p
  // on a liquid market throws away 8p a copy, however cheap 10p looks.
  const vault = vaultWith({
    parts: [{ name: 'Wyrm Prime Carapace', uniqueName: 'w', count: 7, ducats: 15, setName: 'Wyrm Prime', vaulted: true }],
    gear: [
      { name: 'Wyrm Prime', uniqueName: 'g', category: 'Companion', xp: 0, xpToMaster: 900_000, mastered: false, isPrime: true, masteryReq: 0, moddedSlots: 0, configs: 1 }
    ]
  });
  const report = buildReport(vault, fakePrices({ 'Wyrm Prime Carapace': { closedMedian: 10, closedVolume: 13, sellMedian: 11 } }));
  assert.ok(!report.keepForDucats.some(a => a.subject.startsWith('Wyrm Prime Carapace')), 'should not be ducat fodder');
  const sell = report.sellForPlat.find(a => a.subject.startsWith('Wyrm Prime Carapace'));
  assert.ok(sell, 'it belongs on the sell list instead');
  assert.equal(sell!.plat, 70);
});

test('a part nobody trades is melted even when its price looks high', () => {
  const vault = vaultWith({
    parts: [{ name: 'Illiquid Prime Barrel', uniqueName: 'i', count: 2, ducats: 45, setName: 'Illiquid Prime', vaulted: true }],
    gear: [
      { name: 'Illiquid Prime', uniqueName: 'g', category: 'Primary', xp: 450_000, xpToMaster: 450_000, mastered: true, isPrime: true, masteryReq: 0, moddedSlots: 8, configs: 1 }
    ]
  });
  // A 20p sticker price means nothing at one trade a day.
  const report = buildReport(vault, fakePrices({ 'Illiquid Prime Barrel': { closedMedian: 20, closedVolume: 1 } }));
  assert.equal(report.keepForDucats.find(a => a.subject.startsWith('Illiquid Prime Barrel'))?.ducats, 90);
});

test('one copy is held back while the set is still unbuilt', () => {
  const vault = vaultWith({
    parts: [{ name: 'Unbuilt Prime Barrel', uniqueName: 'a', count: 2, ducats: 45, setName: 'Unbuilt Prime', vaulted: false }]
  });
  const report = buildReport(vault, fakePrices({ 'Unbuilt Prime Barrel': { closedMedian: 2, closedVolume: 1 } }));
  const melt = report.keepForDucats.find(a => a.subject.startsWith('Unbuilt Prime Barrel'));
  assert.equal(melt?.ducats, 45, 'only the spare copy melts');
  assert.match(melt!.because, /One copy held back/);
});

test('missing mods that the market does not list are not offered for plat', () => {
  // Primed Sure Footed is a login reward: no farm, no trade.
  const report = buildReport(vaultWith(), fakePrices({}));
  const psf = report.missingMods.find(a => a.subject === 'Primed Sure Footed');
  assert.ok(psf);
  assert.match(psf!.action, /Login reward/);
  assert.equal(psf!.plat, undefined);
});

test('the shopping list stops at the platinum actually on the account', () => {
  const vault = vaultWith({ platinum: 60 });
  const report = buildReport(vault, fakePrices({ Adaptation: { closedMedian: 50, sellMedian: 50, closedVolume: 30 } }));
  const inBudget = report.bestBuys.filter(a => a.tags?.includes('in-budget'));
  const spent = inBudget.reduce((n, a) => n + (a.plat ?? 0), 0);
  assert.ok(spent <= 60, `in-budget picks cost ${spent}p, over the 60p held`);
  assert.ok(report.bestBuys.every(a => a.tags?.includes('in-budget') || a.tags?.includes('stretch')));
});

test('buy-to-melt only lists parts you can actually buy in bulk at a real rate', () => {
  const report = buildReport(
    vaultWith(),
    fakePrices({
      // A great rate on a part nobody stocks is not a plan.
      'Yareli Prime Blueprint': { closedMedian: 2, closedVolume: 102, sellOrders: 478 },
      'Lavos Prime Blueprint': { closedMedian: 3, closedVolume: 100, sellOrders: 381 },
      // 100 ducats for 60p is barely over break-even: not worth a trade slot.
      'Xaku Prime Blueprint': { closedMedian: 60, closedVolume: 76, sellOrders: 441 }
    })
  );
  const flips = report.ducatFlips;
  assert.ok(flips.length >= 2);
  const top = flips[0];
  assert.equal(top.subject, 'Yareli Prime Blueprint', 'the best rate leads');
  assert.equal(top.plat, 2);
  assert.equal(top.ducats, 45);
  assert.match(top.action, /22\.5 per plat/);
  assert.ok(!flips.some(a => a.subject === 'Xaku Prime Blueprint'), 'a poor rate is left out');
  // Every row says which question it answers.
  assert.ok(flips.every(a => a.tags?.includes('best-rate') || a.tags?.includes('most-per-trade')));
  // No part appears twice, however many names it is reachable under.
  assert.equal(new Set(flips.map(a => a.subject)).size, flips.length);
});

test('focus groups keep plat and ducats on one scale without mixing in spends', () => {
  const vault = vaultWith({
    platinum: 100,
    parts: [
      { name: 'Rich Prime Blade', uniqueName: 'b', count: 2, ducats: 15, setName: 'Rich Prime', vaulted: true },
      { name: 'Fodder Prime Barrel', uniqueName: 'f', count: 4, ducats: 100, setName: 'Fodder Prime', vaulted: true }
    ],
    gear: [
      { name: 'Rich Prime', uniqueName: 'g1', category: 'Melee', xp: 450_000, xpToMaster: 450_000, mastered: true, isPrime: true, masteryReq: 0, moddedSlots: 8, configs: 1 },
      { name: 'Fodder Prime', uniqueName: 'g2', category: 'Primary', xp: 450_000, xpToMaster: 450_000, mastered: true, isPrime: true, masteryReq: 0, moddedSlots: 8, configs: 1 }
    ]
  });
  const report = buildReport(
    vault,
    fakePrices({
      'Rich Prime Blade': { closedMedian: 60, closedVolume: 40, sellMedian: 65 },
      'Fodder Prime Barrel': { closedMedian: 2, closedVolume: 1 }
    })
  );

  const cash = report.focus.find(g => g.id === 'money-in');
  assert.ok(cash, 'there is something to cash in');
  // 2 blades at 60p = 120p; 4 barrels at 100 ducats = 400 ducats = 50p. Selling leads.
  assert.equal(cash!.items[0].subject, 'Rich Prime Blade ×2');
  assert.equal(cash!.worthPlat, 170, 'ducats are counted at the plat they displace');
  // A group never mixes in things that cost money rather than make it.
  assert.ok(!cash!.items.some(a => a.action.startsWith('Buy')));

  const spend = report.focus.find(g => g.id === 'money-out');
  if (spend) assert.ok(spend.items.every(a => a.tags?.includes('in-budget')), 'never suggests spending plat you do not have');

  // Every focus row is a real row from a section, not a new one invented here.
  const known = new Set([...report.sellForPlat, ...report.keepForDucats, ...report.bestBuys, ...report.relicsToRun].map(a => a.id));
  for (const g of report.focus) for (const a of g.items) assert.ok(known.has(a.id), `${a.id} should come from a section`);
});

test('a set you already hold every part of is built, not bought', () => {
  // Kronen Prime's recipe wants TWO Blades, two Handles, one Blueprint and 15
  // Orokin Cells. Anything less and the foundry refuses, whatever the part
  // list looks like at a glance.
  const vault = vaultWith({
    platinum: 500,
    parts: [
      { name: 'Kronen Prime Blade', uniqueName: 'k1', count: 2, ducats: 45, setName: 'Kronen Prime', vaulted: false },
      { name: 'Kronen Prime Blueprint', uniqueName: 'k2', count: 1, ducats: 15, setName: 'Kronen Prime', vaulted: false },
      { name: 'Kronen Prime Handle', uniqueName: 'k3', count: 2, ducats: 45, setName: 'Kronen Prime', vaulted: false }
    ],
    resources: [{ name: 'Orokin Cell', uniqueName: '/Lotus/Types/Items/MiscItems/OrokinCell', count: 20 }]
  });
  const report = buildReport(vault, fakePrices({ 'Kronen Prime': { closedMedian: 110, sellMedian: 115, closedVolume: 20 } }));

  const row = report.weaponsToBuy.find(a => a.subject === 'Kronen Prime');
  assert.ok(row);
  assert.match(row!.action, /^Build it/);
  assert.ok(row!.tags?.includes('buildable'));
  assert.equal(row!.plat, undefined, 'a build is not a cost, so it must not enter the budget');
  assert.ok(!report.bestBuys.some(a => a.subject === 'Kronen Prime'), 'never offer to buy what is already in the foundry');

  const group = report.focus.find(g => g.id === 'build');
  assert.ok(group, 'free value leads the focus list');
  assert.equal(group!.items[0].subject, 'Kronen Prime');
});

test('a part of a set you have started is priced as the gap, not the set', () => {
  const vault = vaultWith({
    platinum: 500,
    parts: [
      { name: 'Kronen Prime Blade', uniqueName: 'k1', count: 2, ducats: 45, setName: 'Kronen Prime', vaulted: false },
      { name: 'Kronen Prime Blueprint', uniqueName: 'k2', count: 1, ducats: 15, setName: 'Kronen Prime', vaulted: false }
    ]
  });
  const report = buildReport(
    vault,
    fakePrices({
      'Kronen Prime': { closedMedian: 110, sellMedian: 115, closedVolume: 20 },
      'Kronen Prime Handle': { closedMedian: 10, sellMedian: 12, sellMin: 8, closedVolume: 26 }
    })
  );
  const row = report.weaponsToBuy.find(a => a.subject === 'Kronen Prime');
  assert.ok(row);
  // Two Handles wanted, none held: the row must say two, and charge for two.
  assert.match(row!.action, /Buy just the Kronen Prime Handle ×2/);
  assert.equal(row!.plat, 24, 'two handles at the 12p asking price, not one');
  assert.ok(row!.plat! < 110, 'the gap must cost less than the set or it is not advice');
  assert.ok(row!.tags?.includes('part-buy'));
  // The budget sees the gap price, not the set price.
  const buy = report.bestBuys.find(a => a.subject === 'Kronen Prime');
  assert.equal(buy?.plat, row!.plat);
});

test('a warframe part indexed under two names counts once', () => {
  // The catalog calls it "Lavos Prime Systems"; relics call the same thing
  // "Lavos Prime Systems Blueprint". Counting both doubles the gap price.
  const parts = reference().componentsOf('Lavos Prime');
  const names = parts.map(p => p.name);
  assert.ok(parts.length >= 3 && parts.length <= 5, `a frame has four parts, got ${names.join(', ')}`);
  for (const n of names) {
    if (/ Blueprint$/.test(n) && n !== 'Lavos Prime Blueprint') {
      assert.ok(!names.includes(n.replace(/ Blueprint$/, '')), `${n} is listed twice`);
    }
  }
});

test('one of a part the recipe wants two of is not holding that part', () => {
  // The bug this pins: counting kinds of part rather than copies told someone
  // holding a single Kronen Prime Blade that the set was ready to build.
  const vault = vaultWith({
    platinum: 500,
    parts: [
      { name: 'Kronen Prime Blade', uniqueName: 'k1', count: 1, ducats: 45, setName: 'Kronen Prime', vaulted: false },
      { name: 'Kronen Prime Blueprint', uniqueName: 'k2', count: 1, ducats: 15, setName: 'Kronen Prime', vaulted: false },
      { name: 'Kronen Prime Handle', uniqueName: 'k3', count: 2, ducats: 45, setName: 'Kronen Prime', vaulted: false }
    ],
    resources: [{ name: 'Orokin Cell', uniqueName: '/r/cell', count: 20 }]
  });
  const report = buildReport(
    vault,
    fakePrices({
      'Kronen Prime': { closedMedian: 110, sellMedian: 115, closedVolume: 20 },
      'Kronen Prime Blade': { closedMedian: 38, sellMedian: 40, sellMin: 36, closedVolume: 12 }
    })
  );
  const row = report.weaponsToBuy.find(a => a.subject === 'Kronen Prime');
  assert.ok(!row!.tags?.includes('buildable'), 'one of two blades is not every part');
  assert.match(row!.action, /Buy just the Kronen Prime Blade — ~40p/);
});

test('every part in hand but no Orokin Cells is not buildable either', () => {
  const vault = vaultWith({
    platinum: 500,
    parts: [
      { name: 'Kronen Prime Blade', uniqueName: 'k1', count: 2, ducats: 45, setName: 'Kronen Prime', vaulted: false },
      { name: 'Kronen Prime Blueprint', uniqueName: 'k2', count: 1, ducats: 15, setName: 'Kronen Prime', vaulted: false },
      { name: 'Kronen Prime Handle', uniqueName: 'k3', count: 2, ducats: 45, setName: 'Kronen Prime', vaulted: false }
    ],
    resources: [{ name: 'Orokin Cell', uniqueName: '/r/cell', count: 3 }]
  });
  const report = buildReport(vault, fakePrices({ 'Kronen Prime': { closedMedian: 110, sellMedian: 115, closedVolume: 20 } }));
  const row = report.weaponsToBuy.find(a => a.subject === 'Kronen Prime');
  assert.ok(!row!.tags?.includes('buildable'));
  assert.match(row!.action, /Orokin Cell/);
});

test('holding some of a set is not holding the set', () => {
  const vault = vaultWith({
    platinum: 500,
    parts: [{ name: 'Kronen Prime Blade', uniqueName: 'k1', count: 1, ducats: 45, setName: 'Kronen Prime', vaulted: false }]
  });
  const report = buildReport(vault, fakePrices({ 'Kronen Prime': { closedMedian: 110, sellMedian: 115, closedVolume: 20 } }));
  const row = report.weaponsToBuy.find(a => a.subject === 'Kronen Prime');
  assert.match(row!.action, /^Buy the set/);
  assert.ok(!report.focus.some(g => g.id === 'build'));
});

test('the report always says what its numbers rest on', () => {
  const report = buildReport(vaultWith(), fakePrices({}));
  assert.ok(report.caveats.length >= 3);
  assert.ok(report.caveats.some(c => c.includes('meta.ts')), 'the curated table must be disclosed');
  assert.ok(report.caveats.some(c => c.includes('2026-11-24')), 'the price date must be disclosed');
});

// --- Incarnon Genesis adapters ----------------------------------------------

test('an adapter you already hold is never advertised as a Circuit farm', () => {
  const vault = vaultWith({
    resources: [
      { name: 'Lex Incarnon Genesis', uniqueName: 'r1', count: 1 },
      { name: 'Nikana Incarnon Genesis', uniqueName: 'r2', count: 1 }
    ],
    gear: [
      // The adapter is named for the base weapon but installs on the Prime.
      { name: 'Lex Prime', uniqueName: 'g1', category: 'Secondary', xp: 450_000, xpToMaster: 450_000, mastered: true, isPrime: true, masteryReq: 0, moddedSlots: 2, configs: 1 }
    ]
  });
  const report = buildReport(vault, fakePrices({}));

  const lex = report.bestOwnedWeapons.find(a => a.subject === 'Lex Prime');
  assert.ok(lex, 'Lex Prime is owned, so it should be rated');
  assert.ok(!/needs an Incarnon Genesis adapter/.test(lex!.action + lex!.because), 'must not tell you to farm what you hold');
  assert.ok(/install it at Cavalero/i.test(lex!.action), `expected an install prompt, got: ${lex!.action}`);
  assert.ok(lex!.tags?.includes('adapter-held'));

  const install = report.adaptersToInstall.find(a => a.subject === 'Lex Incarnon Genesis');
  assert.ok(install, 'the held adapter should have its own line');
  assert.ok(install!.tags?.includes('install-now'));
  assert.ok(/Install it on Lex Prime/.test(install!.action));

  // An adapter without its weapon is still worth surfacing, but not as "install".
  const nikana = report.adaptersToInstall.find(a => a.subject === 'Nikana Incarnon Genesis');
  assert.ok(nikana, 'an adapter for an unowned weapon should still be listed');
  assert.ok(nikana!.tags?.includes('needs-weapon'));
  assert.ok(!nikana!.tags?.includes('install-now'));

  // Free and already earned, so it leads the focus list.
  const group = report.focus.find(g => g.id === 'install');
  assert.ok(group, 'held adapters should open the focus list');
  assert.equal(report.focus[0].id, 'install');
  assert.equal(group!.items.length, 1, 'only the one you can actually install');
});

test('a weapon you own with no adapter still points at the Circuit', () => {
  const vault = vaultWith({
    gear: [
      { name: 'Torid', uniqueName: 'g1', category: 'Primary', xp: 450_000, xpToMaster: 450_000, mastered: true, isPrime: false, masteryReq: 0, moddedSlots: 6, configs: 1 }
    ]
  });
  const report = buildReport(vault, fakePrices({}));
  const torid = report.bestOwnedWeapons.find(a => a.subject === 'Torid');
  assert.ok(torid);
  assert.ok(/needs an Incarnon Genesis adapter/.test(torid!.action), `expected the farm note, got: ${torid!.action}`);
  assert.equal(report.adaptersToInstall.length, 0);
  assert.ok(!report.focus.some(g => g.id === 'install'));
});

// --- what a rank-up actually costs ------------------------------------------

test('rank-up advice is priced against the endo and credits you hold', () => {
  // A rare 10-rank mod: 30,690 endo and 1,482,327 credits from scratch.
  const adaptation = {
    name: 'Adaptation',
    uniqueName: '/Lotus/Upgrades/Mods/Warframe/AvatarAdaptationMod',
    count: 1,
    bestRank: 0,
    maxRank: 10,
    rarity: 'Rare',
    type: 'Warframe Mod'
  };

  const rich = buildReport(vaultWith({ mods: [adaptation], endo: 50_000, credits: 2_000_000 }), fakePrices({}));
  const afford = rich.missingMods.find(a => a.subject === 'Adaptation');
  assert.ok(afford, 'an owned, unranked essential should still be listed');
  assert.ok(/you can afford it/.test(afford!.action), `expected an affordable call, got: ${afford!.action}`);
  assert.ok(/30,690 endo and 1,482,327 credits/.test(afford!.action));
  assert.ok(afford!.tags?.includes('affordable'));

  // Endo to spare, credits nowhere near — the real shape of a mid-game account.
  const poor = buildReport(vaultWith({ mods: [adaptation], endo: 120_000, credits: 1_342_522 }), fakePrices({}));
  const broke = poor.missingMods.find(a => a.subject === 'Adaptation');
  assert.ok(broke);
  assert.ok(broke!.tags?.includes('over-budget'));
  assert.ok(/139,805 credits/.test(broke!.action), `expected the exact shortfall, got: ${broke!.action}`);
  assert.ok(!/\d+ endo (more|short)/.test(broke!.action), 'endo is not the constraint here, so it should not be named');
  // Advice you cannot act on must not outrank advice you can.
  assert.ok(broke!.score < afford!.score);
});

test('a budget that stops short still names the rank it reaches', () => {
  const vault = vaultWith({
    mods: [
      {
        name: 'Adaptation',
        uniqueName: '/Lotus/Upgrades/Mods/Warframe/AvatarAdaptationMod',
        count: 1,
        bestRank: 0,
        maxRank: 10,
        rarity: 'Rare',
        type: 'Warframe Mod'
      }
    ],
    // Enough for rank 7 (3,810 endo / 184,023 credits), not rank 8.
    endo: 10_000,
    credits: 200_000
  });
  const advice = buildReport(vault, fakePrices({})).missingMods.find(a => a.subject === 'Adaptation');
  assert.ok(advice);
  assert.ok(/Rank it to 7\/10 now/.test(advice!.action), `expected a partial rank, got: ${advice!.action}`);
  assert.ok(advice!.tags?.includes('over-budget'));
});

// --- arcanes rank with copies, not endo --------------------------------------

test('arcane copy maths follows the 1/3/6/10/15/21 curve', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(arcaneCopiesForRank), [1, 3, 6, 10, 15, 21]);
  assert.equal(arcaneRankFromCopies(1), 0);
  assert.equal(arcaneRankFromCopies(2), 0, 'two copies is not yet a rank 1');
  assert.equal(arcaneRankFromCopies(3), 1);
  assert.equal(arcaneRankFromCopies(20), 4, 'one copy short of max is still rank 4');
  assert.equal(arcaneRankFromCopies(21), 5);
  assert.equal(arcaneRankFromCopies(99), 5, 'rank 5 is the cap');

  // A ranked arcane is one entry, so its sunk copies have to be added back.
  const held = arcaneProgress(3, 2);
  assert.equal(held.invested, 10, 'rank 3 already ate ten copies');
  assert.equal(held.spare, 1);
  assert.equal(held.effective, 11);
  assert.equal(held.toMax, 10);
});

test('spare arcane copies are surfaced as a free fusion, not a farm', () => {
  const vault = vaultWith({
    mods: [
      // Three unranked copies fuse straight into a rank 1.
      { name: 'Primary Frostbite', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryFrostbite', count: 3, bestRank: 0, maxRank: 5, rarity: 'Rare', type: 'Arcane' },
      // A single copy has nothing to fuse with.
      { name: 'Secondary Encumber', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/SecondaryEncumber', count: 1, bestRank: 0, maxRank: 5, rarity: 'Rare', type: 'Arcane' }
    ]
  });
  const report = buildReport(vault, fakePrices({}));

  const frostbite = report.arcaneGaps.find(a => a.subject === 'Primary Frostbite');
  assert.ok(frostbite, 'an owned, unranked arcane should be listed');
  assert.ok(/3 copies makes rank 1\/5/.test(frostbite!.action), `expected a fusion call, got: ${frostbite!.action}`);
  assert.ok(frostbite!.tags?.includes('fuse-now'));
  // Copies, never a credit bill — that is the whole point of the section.
  assert.ok(/endo and credits do nothing here/.test(frostbite!.because));
  assert.ok(/drops from/.test(frostbite!.because), 'it should say where more copies come from');
  // Effect text is read from the generated data, not typed into meta.ts.
  assert.ok(/Critical Damage/.test(frostbite!.because), `expected the real effect, got: ${frostbite!.because}`);

  const encumber = report.arcaneGaps.find(a => a.subject === 'Secondary Encumber');
  assert.ok(encumber);
  assert.ok(/20 more copies for rank 5/.test(encumber!.action), `expected a copy count, got: ${encumber!.action}`);
  assert.ok(encumber!.tags?.includes('needs-copies'));
  // A free fusion outranks a twenty-copy farm.
  assert.ok(frostbite!.score > encumber!.score);

  const group = report.focus.find(g => g.id === 'fuse');
  assert.ok(group, 'a fusable arcane belongs in the focus list');
  assert.equal(group!.items.length, 1, 'only the one with spare copies');
});

test('a maxed arcane is not a gap, and an unowned one says where it drops', () => {
  const vault = vaultWith({
    mods: [
      { name: 'Primary Merciless', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryMerciless', count: 2, bestRank: 5, maxRank: 5, rarity: 'Rare', type: 'Arcane' }
    ]
  });
  const report = buildReport(vault, fakePrices({}));
  assert.ok(!report.arcaneGaps.some(a => a.subject === 'Primary Merciless'), 'a maxed arcane is done');
  assert.ok(!report.focus.some(g => g.id === 'fuse'));

  const influence = report.arcaneGaps.find(a => a.subject === 'Melee Influence');
  assert.ok(influence, 'an arcane you do not own at all should still be named');
  assert.ok(/Don't own it/.test(influence!.action));
  assert.ok(/drops from/.test(influence!.action), `expected a drop location, got: ${influence!.action}`);
  assert.ok(/21 copies/.test(influence!.because), 'the real size of the farm should be stated up front');
});

test('the curated arcane list and the generated data stay in step', () => {
  // A rename upstream would otherwise drop an arcane silently.
  assert.deepEqual(ARCANES_NOT_IN_DATA, [], 'every curated arcane must exist in electron/data/arcanes.json');
  assert.ok(ARCANE_META.length >= 18, `expected the full shortlist, got ${ARCANE_META.length}`);
  for (const a of ARCANE_META) {
    assert.equal(a.maxRank, 5, `${a.name} should cap at rank 5`);
    assert.ok(a.effect, `${a.name} should carry its rank 5 effect from data`);
    assert.ok(a.bestSource, `${a.name} should carry a drop location from data`);
    // The duplicate-clause bug the generator had: "+30% Reload Speed" twice.
    const clauses = a.effect!.match(/\+[\d.]+% [A-Z][a-z]+(?: [A-Z][a-z]+)?/g) ?? [];
    assert.equal(new Set(clauses).size, clauses.length, `${a.name} repeats a stat clause: ${a.effect}`);
  }
});

// --- operator amps and focus schools ----------------------------------------

test('an amp is named from its parts, and a better one is called a build', () => {
  const vault = vaultWith({
    amps: [
      { name: '000', prism: 'Mote Prism', scaffold: 'Mote Scaffold', brace: 'Mote Brace', digits: [0, 0, 0], xp: 752_215, complete: true },
      { name: '223', prism: 'Shwaak Prism', scaffold: 'Shraksun Scaffold', brace: 'Lohrin Brace', digits: [2, 2, 3], xp: 3_222_682, complete: true }
    ]
  });
  const report = buildReport(vault, fakePrices({}));

  const best = report.ampAdvice.find(a => a.subject === 'Amp 223');
  assert.ok(best, 'the built amp should be reported');
  assert.ok(/Shwaak Prism, Shraksun Scaffold, Lohrin Brace/.test(best!.action));
  // The tutorial amp is not an amp for this purpose.
  assert.ok(!report.ampAdvice.some(a => a.subject === 'Amp 000'));
  assert.ok(/only amp you have built/.test(best!.because), `expected the Mote to be excluded from the count, got: ${best!.because}`);

  const upgrade = report.ampAdvice.find(a => a.subject === 'Amp 177');
  assert.ok(upgrade, 'a stronger amp should be offered');
  assert.ok(upgrade!.tags?.includes('build'));
  // Go-and-do beats already-have.
  assert.ok(upgrade!.score > best!.score);
});

test('an amp that is already the best one is not offered as an upgrade', () => {
  const vault = vaultWith({
    amps: [{ name: '777', prism: 'Rahn Prism', scaffold: 'Phahd Scaffold', brace: 'Anspatha Brace', digits: [7, 7, 7], xp: 1, complete: true }]
  });
  const report = buildReport(vault, fakePrices({}));
  assert.ok(report.ampAdvice.some(a => a.subject === 'Amp 777' && a.tags?.includes('owned')));
  assert.ok(!report.ampAdvice.some(a => a.tags?.includes('build')), 'nothing beats a 777, so nothing should be suggested');
});

test('amp quality weights the scaffold and brace above the prism', () => {
  // 127 and 223: the plain digit sums are 10 and 7, but what matters is that
  // the 7 brace outweighs two prism steps either way.
  const with223 = vaultWith({
    amps: [{ name: '223', prism: 'Shwaak Prism', scaffold: 'Shraksun Scaffold', brace: 'Lohrin Brace', digits: [2, 2, 3], xp: 1, complete: true }]
  });
  const offered = buildReport(with223, fakePrices({})).ampAdvice.filter(a => a.tags?.includes('build'));
  assert.deepEqual(offered.map(a => a.subject).sort(), ['Amp 177', 'Amp 777'], 'both Holdfasts amps beat a 223');
});

test('a focus school with XP and no nodes is called out as unopened', () => {
  const vault = vaultWith({
    focus: {
      active: 'Zenurik',
      pool: 0,
      schools: [
        { name: 'Zenurik', xp: 619_085, nodes: 11, rankedNodes: 10, unlocked: true },
        { name: 'Unairu', xp: 5_858, nodes: 0, rankedNodes: 0, unlocked: false },
        { name: 'Madurai', xp: 211_123, nodes: 11, rankedNodes: 3, unlocked: true }
      ]
    }
  });
  const report = buildReport(vault, fakePrices({}));

  const unairu = report.focusAdvice.find(a => a.subject === 'Unairu');
  assert.ok(unairu);
  assert.ok(/Unopened — 5,858 focus already poured in/.test(unairu!.action), `got: ${unairu!.action}`);
  assert.ok(unairu!.tags?.includes('unopened'));

  const zenurik = report.focusAdvice.find(a => a.subject === 'Zenurik');
  assert.ok(zenurik);
  assert.ok(/Equipped — 11 nodes unlocked, 10 of them ranked up/.test(zenurik!.action), `got: ${zenurik!.action}`);
  assert.ok(zenurik!.tags?.includes('equipped'));
  // An unopened school that matters outranks one already working.
  assert.ok(unairu!.score > zenurik!.score);

  // A school the account has never seen at all still gets named.
  const vazarin = report.focusAdvice.find(a => a.subject === 'Vazarin');
  assert.ok(vazarin);
  assert.ok(/no nodes and no focus in it/.test(vazarin!.action), `got: ${vazarin!.action}`);
});

// --- amp advice against the standing actually banked --------------------------

test('an amp you cannot pay for is a standing farm, not a build', () => {
  // Plenty of Quills standing, nothing with the Holdfasts — the common shape
  // for a long-played account that never went to the Zariman.
  const amps = [
    { name: '223', prism: 'Shwaak Prism', scaffold: 'Shraksun Scaffold', brace: 'Lohrin Brace', digits: [2, 2, 3], xp: 1, complete: true }
  ];
  const broke = buildReport(vaultWith({ amps, standing: { QuillsSyndicate: 335_000 } }), fakePrices({}));

  const amp177 = broke.ampAdvice.find(a => a.subject === 'Amp 177');
  assert.ok(amp177);
  assert.equal(amp177!.action, 'Earn standing first — the Holdfasts, Zariman');
  assert.ok(amp177!.tags?.includes('needs-standing'));
  // Both vendors named, each with the balance actually banked.
  assert.ok(/1 from the Quills, Cetus — 335,000 standing banked/.test(amp177!.because), `got: ${amp177!.because}`);
  assert.ok(/7 from the Holdfasts, Zariman — no standing banked, and not joined/.test(amp177!.because), `got: ${amp177!.because}`);

  // With the standing in hand it becomes a build instead.
  const funded = buildReport(
    vaultWith({ amps, standing: { QuillsSyndicate: 335_000, ZarimanSyndicate: 120_000 } }),
    fakePrices({})
  ).ampAdvice.find(a => a.subject === 'Amp 177');
  assert.ok(funded);
  assert.equal(funded!.action, 'Build it — a straight upgrade on your 223, and the standing is already banked');
  assert.ok(funded!.tags?.includes('can-afford'));
  // Affordable advice outranks a farm.
  assert.ok(funded!.score > amp177!.score);
});

test('a vendor owed more than one digit of an amp is named once', () => {
  const amp = buildReport(vaultWith({ amps: [], standing: {} }), fakePrices({})).ampAdvice.find(a => a.subject === 'Amp 777');
  assert.ok(amp);
  // All three digits of a 777 come from one vendor, so it is one entry, not three.
  assert.equal((amp!.because.match(/the Holdfasts, Zariman/g) ?? []).length, 1, `got: ${amp!.because}`);
  assert.ok(/Parts: 7 from the Holdfasts, Zariman — no standing banked/.test(amp!.because), `got: ${amp!.because}`);
});
