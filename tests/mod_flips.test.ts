import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error - plain .mjs script, no type declarations
import { fusionCost, creditCost, robustMedian } from '../scripts/scan-mod-flips.mjs';

describe('Mod fusion cost (Endo from rank 0)', () => {
  // Totals straight off the wiki's "Total Fusion Cost from Mod Rank 0" table.
  test('matches the wiki table at max rank', () => {
    assert.equal(fusionCost('common', 10), 10_230);
    assert.equal(fusionCost('uncommon', 10), 20_460);
    assert.equal(fusionCost('rare', 10), 30_690);
    assert.equal(fusionCost('legendary', 10), 40_920);
  });

  test('matches the wiki table at intermediate ranks', () => {
    assert.equal(fusionCost('common', 1), 10);
    assert.equal(fusionCost('rare', 5), 930);
    assert.equal(fusionCost('uncommon', 5), 620);
    assert.equal(fusionCost('legendary', 3), 280);
  });

  test('antique mods use the 160 base', () => {
    assert.equal(fusionCost('common', 1, true), 160);
    assert.equal(fusionCost('rare', 5, true), 14_880);
  });

  test('rank 0 is free and rarity casing does not matter', () => {
    assert.equal(fusionCost('legendary', 0), 0);
    assert.equal(fusionCost('Legendary', 10), fusionCost('legendary', 10));
  });

  test('an unknown rarity falls back to rare rather than NaN', () => {
    assert.equal(fusionCost(undefined, 10), 30_690);
  });
});

describe('Mod fusion cost (Credits from rank 0)', () => {
  // Totals straight off wiki.warframe.com/w/Fusion, "Credits to rank / From Rank 0".
  test('matches the wiki table at max rank', () => {
    assert.equal(creditCost('common', 10), 494_109);
    assert.equal(creditCost('uncommon', 10), 988_218);
    assert.equal(creditCost('rare', 10), 1_482_327);
    assert.equal(creditCost('legendary', 10), 1_976_436);
  });

  test('matches the in-game Archon Intensify max-rank prompt', () => {
    // Archon mods rank up at legendary rates.
    assert.equal(creditCost('legendary', 10), 1_976_436);
  });

  test('matches the wiki table at intermediate ranks', () => {
    assert.equal(creditCost('common', 5), 14_973);
    assert.equal(creditCost('uncommon', 5), 29_946);
    assert.equal(creditCost('rare', 3), 10_143);
    assert.equal(creditCost('legendary', 1), 1_932);
  });

  test('antique mods use their own bases, not a multiple of common', () => {
    assert.equal(creditCost('common', 5, true), 155_000);
    assert.equal(creditCost('uncommon', 5, true), 310_000);
    assert.equal(creditCost('rare', 5, true), 465_000);
  });

  test('rank 0 is free and unknown rarity falls back to rare', () => {
    assert.equal(creditCost('legendary', 0), 0);
    assert.equal(creditCost(undefined, 10), 1_482_327);
  });
});

describe('Realised price from trade history', () => {
  test('throws out the wash-trade bucket that broke Ammo Drum', () => {
    // Real rank-5 history for ammo_drum: one bucket claims 50 sales at 99,999p.
    // A weighted mean gives 89,324p; maxed copies actually ask 6-10p.
    const buckets = [
      { median: 99999, volume: 50 },
      { median: 600, volume: 1 },
      { median: 500, volume: 1 },
      { median: 500, volume: 1 },
      { median: 500, volume: 1 },
      { median: 100, volume: 1 },
      { median: 9, volume: 1 }
    ];
    const { price, volume } = robustMedian(buckets, 6);
    assert.equal(price, 9);
    // The discarded bucket must not count as liquidity either.
    assert.equal(volume, 1);
  });

  test('a normal history is untouched', () => {
    const buckets = [
      { median: 95, volume: 10 },
      { median: 100, volume: 30 },
      { median: 110, volume: 10 }
    ];
    assert.deepEqual(robustMedian(buckets, 90), { price: 100, volume: 50 });
  });

  test('falls back to avg_price, and reports nothing when there is nothing', () => {
    assert.equal(robustMedian([{ avg_price: 42, volume: 3 }], 40).price, 42);
    assert.deepEqual(robustMedian([], 10), { price: null, volume: 0 });
    assert.deepEqual(robustMedian([{ median: 5000, volume: 9 }], 10), { price: null, volume: 0 });
  });

  test('without an anchor nothing is discarded', () => {
    assert.equal(robustMedian([{ median: 99999, volume: 50 }, { median: 9, volume: 1 }], null).price, 99999);
  });
});
