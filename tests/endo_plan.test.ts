import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateOwned, type ResolveMod } from '../scripts/plan-endo';

// Stands in for the @wfcd/items + warframe.market lookup: Vitality is a known
// tradable rankable mod, Flawed Burst is not tradable, Mystery is unknown.
const resolve: ResolveMod = unique =>
  unique === '/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod'
    ? { name: 'Vitality', slug: 'vitality', rarity: 'common', maxRank: 10 }
    : unique === '/Lotus/Upgrades/Mods/Antique/DaRen'
      ? { name: 'Da-Ren', slug: 'da_ren', rarity: 'common', maxRank: 5 }
      : null;

const VITALITY = '/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod';

describe('Folding the AlecaFrame vault into owned copies', () => {
  test('sums unranked stacks', () => {
    const [row] = aggregateOwned([{ ItemType: VITALITY, ItemCount: 32 }], [], resolve);
    assert.equal(row.name, 'Vitality');
    assert.equal(row.unranked, 32);
    assert.deepEqual(row.ranked, []);
  });

  test('counts a rank-0 instance as an unranked copy, not a rank', () => {
    // This is the subtle one: Upgrades holds instances, but lvl 0 means unranked.
    const [row] = aggregateOwned(
      [{ ItemType: VITALITY, ItemCount: 2 }],
      [
        { ItemType: VITALITY, UpgradeFingerprint: '{"lvl":0}' },
        { ItemType: VITALITY, UpgradeFingerprint: '{"lvl":9}' }
      ],
      resolve
    );
    assert.equal(row.unranked, 3, 'two stacked plus one lvl-0 instance');
    assert.deepEqual(row.ranked, [9]);
  });

  test('skips mods that are untradable, unrankable or unlisted', () => {
    const rows = aggregateOwned(
      [{ ItemType: '/Lotus/Upgrades/Mods/Flawed/Burst', ItemCount: 5 }, { ItemType: VITALITY, ItemCount: 1 }],
      [],
      resolve
    );
    assert.deepEqual(rows.map(r => r.name), ['Vitality']);
  });

  test('flags antique mods, which have their own fusion bases', () => {
    const [row] = aggregateOwned([{ ItemType: '/Lotus/Upgrades/Mods/Antique/DaRen', ItemCount: 1 }], [], resolve);
    assert.equal(row.antique, true);
  });

  test('survives a corrupt fingerprint and missing collections', () => {
    const [row] = aggregateOwned(
      [{ ItemType: VITALITY }],
      [{ ItemType: VITALITY, UpgradeFingerprint: 'not json' }, { ItemType: VITALITY }],
      resolve
    );
    // Missing ItemCount adds nothing; unparseable and absent fingerprints read as rank 0.
    assert.equal(row.unranked, 2);
    assert.deepEqual(row.ranked, []);
    assert.deepEqual(aggregateOwned(undefined as any, undefined as any, resolve), []);
  });
});
