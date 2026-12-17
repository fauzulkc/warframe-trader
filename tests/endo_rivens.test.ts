import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error - plain .mjs script, no type declarations
import { rivenEndo } from '../scripts/scan-endo-rivens.mjs';

describe('Riven dissolve value (Endo)', () => {
  test('matches the worked example from the wiki', () => {
    // 100 * (13 - 8) + floor(22.5 * 2^0) + 200 * 0 - 7 = 515
    assert.equal(rivenEndo({ masteryRank: 13, modRank: 0, rerolls: 0 }), 515);
  });

  test('each reroll is worth 200 Endo', () => {
    const base = rivenEndo({ masteryRank: 12, modRank: 0, rerolls: 0 });
    assert.equal(rivenEndo({ masteryRank: 12, modRank: 0, rerolls: 1 }) - base, 200);
    assert.equal(rivenEndo({ masteryRank: 12, modRank: 0, rerolls: 78 }), base + 78 * 200);
  });

  test('a maxed rank-8 riven is worth 5,738 more than an unranked one', () => {
    // floor(22.5 * 2^8) - floor(22.5 * 2^0) = 5760 - 22
    const r0 = rivenEndo({ masteryRank: 16, modRank: 0, rerolls: 10 });
    const r8 = rivenEndo({ masteryRank: 16, modRank: 8, rerolls: 10 });
    assert.equal(r8 - r0, 5738);
  });

  test('MR 8 is the floor and adds nothing', () => {
    assert.equal(rivenEndo({ masteryRank: 8, modRank: 0, rerolls: 0 }), 15);
    // Defensive: a bad OCR/API read below the minimum must not go negative.
    assert.equal(rivenEndo({ masteryRank: 0, modRank: 0, rerolls: 0 }), 15);
  });

  test('defaults to an unranked, unrolled MR 8 riven when fields are missing', () => {
    assert.equal(rivenEndo({}), 15);
  });
});
