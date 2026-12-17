import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../electron/ocr/catalog';
import { similarity, cleanOcrText } from '../electron/ocr/fuzzy';
import { parseRivenText, evaluateRiven } from '../electron/ocr/riven_parser';
import { tradeAdvisor } from '../electron/market/trade_advisor';
import { buildSolver } from '../electron/build/solver';
import type { InventoryItem } from '../shared/types';

describe('Warframe Trader Automated Test Suite', () => {

  test('Fuzzy Item Catalog Matching with Noisy OCR Strings', () => {
    const testCases = [
      { raw: 'Hydroid Pr1me Systems Bluepr1nt', expected: 'Hydroid Prime Systems Blueprint' },
      { raw: 'Valkyr Prime Chass1s', expected: 'Valkyr Prime Chassis Blueprint' },
      { raw: 'Pyrana Pr1me Barrel', expected: 'Pyrana Prime Barrel' },
      { raw: 'G4lvanized Ch4mber', expected: 'Galvanized Chamber' },
      { raw: 'Soma Pr1me', expected: 'Soma Prime' }
    ];

    for (const tc of testCases) {
      const match = catalog.findFuzzy(tc.raw, 0.70);
      assert.ok(match, `Expected fuzzy match for ${tc.raw}`);
      assert.ok(
        match.item.name.toLowerCase().includes(tc.expected.split(' ')[0].toLowerCase()),
        `Expected ${match.item.name} to match ${tc.expected}`
      );
      assert.ok(match.confidence >= 0.70, `Confidence was ${match.confidence}`);
    }
  });

  test('Mastery Protection: Never Liquidates Unmastered Items', () => {
    const mockInventory: InventoryItem[] = [
      // Unmastered single copy: MUST BE PROTECTED
      {
        id: '1',
        name: 'Limbo Prime Blueprint',
        slug: 'limbo_prime_blueprint',
        category: 'Warframes',
        quantity: 5,
        isMastered: false,
        requiredMR: 4,
        ducatValue: 45,
        platPrice: 5,
        isTradeable: true,
        updatedAt: ''
      },
      // Unmastered dual blade: MUST KEEP 2 COPIES
      {
        id: '2',
        name: 'Venka Prime Blades',
        slug: 'venka_prime_blades',
        category: 'Melee',
        quantity: 5,
        isMastered: false,
        requiredMR: 14,
        ducatValue: 45,
        platPrice: 10,
        isTradeable: true,
        updatedAt: ''
      },
      // Already Mastered: Safe to melt all copies
      {
        id: '3',
        name: 'Mirage Prime Systems Blueprint',
        slug: 'mirage_prime_systems_blueprint',
        category: 'Warframes',
        quantity: 3,
        isMastered: true,
        requiredMR: 8,
        ducatValue: 45,
        platPrice: 3,
        isTradeable: true,
        updatedAt: ''
      }
    ];

    const kiosk = tradeAdvisor.getBaroKioskChecklist(mockInventory);

    // Limbo: Owned 5, Keep 1, Melt 4
    const limbo = kiosk.items.find(i => i.name.includes('Limbo'));
    assert.ok(limbo, 'Limbo should be in Baro list');
    assert.equal(limbo.keepQuantity, 1, 'Should keep 1 copy of Limbo for mastery');
    assert.equal(limbo.meltQuantity, 4, 'Should melt 4 spare copies of Limbo');

    // Venka: Owned 5, Keep 2, Melt 3
    const venka = kiosk.items.find(i => i.name.includes('Venka'));
    assert.ok(venka, 'Venka should be in Baro list');
    assert.equal(venka.keepQuantity, 2, 'Should keep 2 copies of Venka Blades for dual-blade crafting');
    assert.equal(venka.meltQuantity, 3, 'Should melt 3 extra copies');

    // Mirage: Owned 3, Mastered -> Melt all 3
    const mirage = kiosk.items.find(i => i.name.includes('Mirage'));
    assert.ok(mirage, 'Mirage should be in Baro list');
    assert.equal(mirage.keepQuantity, 0, 'Should keep 0 because Mirage Prime is already mastered');
    assert.equal(mirage.meltQuantity, 3, 'Should melt all 3');
  });

  test('Tradeable Special Weapon Rank [0] Urgent Warning', () => {
    const mockInventory: InventoryItem[] = [
      {
        id: 'w1',
        name: 'Supra Vandal [0]',
        slug: 'supra_vandal',
        category: 'Primary',
        quantity: 1,
        rank: 0,
        isMastered: true,
        platPrice: 70,
        isTradeable: true,
        updatedAt: ''
      },
      {
        id: 'w2',
        name: 'Supra Vandal [30]',
        slug: 'supra_vandal_mastered',
        category: 'Primary',
        quantity: 1,
        rank: 30,
        isMastered: true,
        platPrice: 0,
        isTradeable: false,
        updatedAt: ''
      }
    ];

    const weapons = tradeAdvisor.getSpecialTradeableWeapons(mockInventory);
    const unranked = weapons.find(w => w.rank === 0);
    assert.ok(unranked, 'Unranked Supra Vandal should be detected');
    assert.equal(unranked.isTradeable, true, 'Rank 0 special weapon is tradeable');
    assert.ok(unranked.warning?.includes('DO NOT EQUIP'), 'Must have critical non-equip warning');

    const mastered = weapons.find(w => w.rank === 30);
    assert.ok(mastered, 'Rank 30 weapon should be detected');
    assert.equal(mastered.isTradeable, false, 'Mastered equipped copy is not tradeable');
  });

  test('Riven Evaluator: God Roll with Harmless Curse Boost (+25%)', () => {
    const rivenText = `Rubico Crita-visican
+142.3% Critical Chance
+128.5% Critical Damage
-34.5% Zoom
MR 14
12 Rerolls`;

    const parsed = parseRivenText(rivenText);
    assert.equal(parsed.weaponName, 'Rubico');
    assert.equal(parsed.positiveStats?.length, 2);
    assert.ok(parsed.negativeStat?.isHarmless, 'Zoom curse must be classified as harmless');

    const evalResult = evaluateRiven(parsed);
    assert.ok(['S+', 'S'].includes(evalResult.rollGrade), `Expected S or S+, got ${evalResult.rollGrade}`);
    assert.equal(evalResult.verdict, 'KEEP_AND_SELL');
    assert.ok(evalResult.estimatedPlat.avg >= 100, 'Rubico S-tier roll should be valued at 100p+');
  });

  test('Riven Evaluator: Harmful Curse Triggers Kuva Reroll Verdict', () => {
    const trashText = `Soma Magna-purata
+42.1% Impact
+38.0% Slash
-78.5% Critical Damage
MR 12
1 Reroll`;

    const parsed = parseRivenText(trashText);
    assert.ok(!parsed.negativeStat?.isHarmless, '-Critical Damage is a fatal curse');

    const evalResult = evaluateRiven(parsed);
    assert.equal(evalResult.rollGrade, 'Trash');
    assert.equal(evalResult.verdict, 'REROLL');
    assert.ok(evalResult.explanation.includes('Kuva'), 'Should recommend Kuva rerolls');
  });

  test('Arsenal Build Solver: Produces Loadouts Strictly Using Owned Mods', () => {
    const mockInventory: InventoryItem[] = [
      { id: 'm1', name: 'Vital Sense', slug: 'vital_sense', category: 'Mods', quantity: 1, rank: 5, isMastered: true, requiredMR: 0, isTradeable: true, updatedAt: '' },
      { id: 'm2', name: 'Split Chamber', slug: 'split_chamber', category: 'Mods', quantity: 1, rank: 5, isMastered: true, requiredMR: 0, isTradeable: true, updatedAt: '' },
      { id: 'm3', name: 'Serration', slug: 'serration', category: 'Mods', quantity: 1, rank: 8, isMastered: true, requiredMR: 0, isTradeable: true, updatedAt: '' }
    ];

    const recommendation = buildSolver.solveBuild('Soma Prime', mockInventory, 16);
    assert.ok(recommendation.bestEquippedNow, 'Should generate best equipped build');
    assert.ok(recommendation.bestEquippedNow.totalDrain <= 60, 'Drain should not exceed capacity');

    // Should include missing meta mods in gap analysis
    assert.ok(recommendation.onlineMetaBenchmark.missingMods.length > 0, 'Should identify missing meta mods');
    const missingChamber = recommendation.onlineMetaBenchmark.missingMods.find(m => m.name === 'Galvanized Chamber');
    assert.ok(missingChamber, 'Galvanized Chamber should be flagged as missing');
    assert.ok(missingChamber.estimatedPlatCost > 0, 'Should include platinum cost');
  });
});

test('a complete set is offered for sale only once you have built or mastered the item', () => {
  const part = (name: string): InventoryItem => ({ id: name, name, slug: name.toLowerCase().replace(/ /g, '_'), category: 'Secondary', quantity: 1, isMastered: false, requiredMR: 0, isTradeable: true });
  const parts = ['Pyrana Prime Blueprint', 'Pyrana Prime Barrel', 'Pyrana Prime Receiver'].map(part);
  const gear = (mastered: boolean): InventoryItem => ({ id: 'g', name: 'Pyrana Prime', slug: 'pyrana_prime', category: 'Secondary', quantity: 1, rank: mastered ? 30 : undefined, isMastered: mastered, requiredMR: 0, isTradeable: false });
  const sells = (inv: InventoryItem[]) => tradeAdvisor.getCompleteSetsToSell(inv).some(s => s.name === 'Pyrana Prime');
  const held = (inv: InventoryItem[]) => tradeAdvisor.getSetsKeptForMastery(inv).some(s => s.name === 'Pyrana Prime');

  assert.equal(sells(parts), false, 'never built: keep the set to master it');
  assert.equal(held(parts), true);
  assert.equal(sells([...parts, gear(true)]), true, 'mastered: safe to sell');
  assert.equal(sells([...parts, gear(false)]), true, 'built and levelling: the parts are spare');
  assert.equal(held([...parts, gear(true)]), false);
});
