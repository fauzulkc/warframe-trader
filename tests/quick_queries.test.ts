import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  parseQuickQuery,
  detectQuickQuery,
  resolveTarget,
  quickQueriesEngine,
  createQuickQueryButtons
} from '../bot/quick_queries';
import type { SquadMember } from '../bot/types';
import type { RivenEvaluation, InventoryItem } from '../shared/types';

describe('Quick Queries & Image Reply Engine Suite', () => {
  describe('1. Query Detection & Classifier', () => {
    test('Detects all 8 quick query types with question marks', () => {
      assert.strictEqual(detectQuickQuery('price?'), 'PRICE');
      assert.strictEqual(detectQuickQuery('Sell?'), 'SELL');
      assert.strictEqual(detectQuickQuery('buy?'), 'BUY');
      assert.strictEqual(detectQuickQuery('Reroll?'), 'REROLL');
      assert.strictEqual(detectQuickQuery('Keep?'), 'KEEP');
      assert.strictEqual(detectQuickQuery('Weapon?'), 'WEAPON');
      assert.strictEqual(detectQuickQuery('Weapon Price?'), 'WEAPON_PRICE');
      assert.strictEqual(detectQuickQuery('Weapon Location?'), 'WEAPON_LOCATION');
    });

    test('Detects quick queries without question marks and case-insensitively', () => {
      assert.strictEqual(detectQuickQuery('PRICE'), 'PRICE');
      assert.strictEqual(detectQuickQuery('sell'), 'SELL');
      assert.strictEqual(detectQuickQuery('BUY'), 'BUY');
      assert.strictEqual(detectQuickQuery('reroll'), 'REROLL');
      assert.strictEqual(detectQuickQuery('keep'), 'KEEP');
      assert.strictEqual(detectQuickQuery('weapon'), 'WEAPON');
      assert.strictEqual(detectQuickQuery('weapon price'), 'WEAPON_PRICE');
      assert.strictEqual(detectQuickQuery('weapon location'), 'WEAPON_LOCATION');
    });

    test('Extracts targets from compound queries', () => {
      const q1 = parseQuickQuery('price dokrahm?');
      assert.ok(q1);
      assert.strictEqual(q1.type, 'PRICE');
      assert.strictEqual(q1.target, 'dokrahm');

      const q2 = parseQuickQuery('location dokrahm');
      assert.ok(q2);
      assert.strictEqual(q2.type, 'WEAPON_LOCATION');
      assert.strictEqual(q2.target, 'dokrahm');

      const q3 = parseQuickQuery('dokrahm price?');
      assert.ok(q3);
      assert.strictEqual(q3.type, 'PRICE');
      assert.strictEqual(q3.target, 'dokrahm');

      const q4 = parseQuickQuery('price #1');
      assert.ok(q4);
      assert.strictEqual(q4.type, 'PRICE');
      assert.strictEqual(q4.target, '#1');
    });

    test('Rejects non-query casual conversation', () => {
      assert.strictEqual(parseQuickQuery('hello everyone how are you today'), null);
      assert.strictEqual(parseQuickQuery('just got a new drop in mission'), null);
      assert.strictEqual(parseQuickQuery(''), null);
    });
  });

  describe('2. Target Resolution', () => {
    const mockDokrahmRiven: RivenEvaluation = {
      id: 'riven_dokrahm',
      weaponName: 'Dokrahm',
      weaponSlug: 'dokrahm',
      rivenTitle: 'Vexi-hexacron',
      disposition: 1.2,
      masteryRank: 10,
      rerolls: 14,
      positiveStats: [
        { stat: 'Status Chance', value: 65.3, isNegative: false, tier: 'B', label: '+65.3% Status Chance' },
        { stat: 'Critical Chance', value: 115.7, isNegative: false, tier: 'S', label: '+115.7% Critical Chance' },
        { stat: 'Electricity Damage', value: 66, isNegative: false, tier: 'B', label: '+66% Electricity Damage' }
      ],
      negativeStat: {
        stat: 'Damage to Corpus',
        value: -24.5,
        isNegative: true,
        tier: 'C',
        label: '-24.5% Damage to Corpus',
        isHarmless: true,
        curseMultiplierBoost: true
      },
      rollGrade: 'S+',
      score: 90,
      verdict: 'KEEP_AND_SELL',
      estimatedPlat: { min: 84, avg: 113, max: 283 },
      explanation: 'God Roll! Excellent stat synergy with Status Chance + Critical Chance'
    };

    const mockItem: InventoryItem = {
      id: 'inv_mirage_prime_systems',
      name: 'Mirage Prime Systems',
      slug: 'mirage_prime_systems',
      category: 'Warframes',
      quantity: 3,
      platPrice: 15,
      ducatValue: 45,
      isVaulted: true,
      shortId: '6'
    };

    const mockMember: SquadMember = {
      discordId: '174630239027200001',
      username: 'fauzulchowdhury',
      displayName: 'Fauzul',
      threadId: '1563397996350275736',
      registeredAt: '2026-10-24T00:00:00Z',
      lastActive: '2026-10-24T00:00:00Z',
      inventory: [mockItem],
      rivens: [mockDokrahmRiven],
      portfolioHistory: [],
      favoriteWeapons: [],
      lastScanSlugs: ['mirage_prime_systems']
    };

    test('REROLL query strictly prioritizes Rivens', () => {
      const resolved = resolveTarget(mockMember, undefined, undefined, 'REROLL');
      assert.ok(resolved?.riven);
      assert.strictEqual(resolved.riven.weaponName, 'Dokrahm');
    });

    test('Resolves specific item by shortId', () => {
      const resolved = resolveTarget(mockMember, undefined, '6', 'PRICE');
      assert.ok(resolved?.item);
      assert.strictEqual(resolved.item.name, 'Mirage Prime Systems');
    });

    test('Resolves target by weapon name', () => {
      const resolved = resolveTarget(mockMember, undefined, 'dokrahm', 'PRICE');
      assert.ok(resolved?.riven);
      assert.strictEqual(resolved.riven.weaponName, 'Dokrahm');
    });
  });

  describe('3. Riven Quick Query Responses (Dokrahm Vexi-hexacron)', () => {
    const mockRiven: RivenEvaluation = {
      id: 'riven_dokrahm',
      weaponName: 'Dokrahm',
      weaponSlug: 'dokrahm',
      rivenTitle: 'Vexi-hexacron',
      disposition: 1.2,
      masteryRank: 10,
      rerolls: 14,
      positiveStats: [
        { stat: 'Critical Chance', value: 115.7, isNegative: false, tier: 'S', label: '+115.7% Critical Chance' }
      ],
      rollGrade: 'S+',
      score: 90,
      verdict: 'KEEP_AND_SELL',
      estimatedPlat: { min: 84, avg: 113, max: 283 }
    };

    test('PRICE: returns accurate valuation range', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('PRICE', mockRiven, 'Fauzul');
      assert.ok(embed.data.title?.includes('Price Valuation'));
      assert.ok(embed.data.title?.includes('Dokrahm'));
      assert.ok(embed.data.fields?.some(f => f.value.includes('113 Plat')));
    });

    test('SELL: generates direct trade-chat WTS copy and auction advice', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('SELL', mockRiven, 'Fauzul');
      assert.ok(embed.data.title?.includes('How & Where to Sell'));
      assert.ok(embed.data.fields?.some(f => f.value.includes('WTS [Dokrahm Vexi-hexacron] 113p')));
    });

    test('BUY: generates buyer WTB copy and Kuva flip margin', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('BUY', mockRiven, 'Fauzul');
      assert.ok(embed.data.title?.includes('Buy / Margin Flip'));
      assert.ok(embed.data.fields?.some(f => f.value.includes('WTB [Dokrahm Vexi-hexacron]')));
    });

    test('REROLL: issues warning to protect S+ God Roll', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('REROLL', mockRiven, 'Fauzul');
      assert.ok(embed.data.description?.includes('DO NOT REROLL'));
      assert.ok(embed.data.description?.includes('S+ Grade Roll'));
    });

    test('KEEP: provides arsenal vs plat verdict', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('KEEP', mockRiven, 'Fauzul');
      assert.ok(embed.data.description?.includes('KEEP_AND_SELL'));
    });

    test('WEAPON: provides weapon codex specs and 1.2x disposition', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('WEAPON', mockRiven, 'Fauzul');
      assert.ok(embed.data.title?.includes('Weapon Intel: Dokrahm'));
      assert.ok(embed.data.fields?.some(f => f.name.includes('Riven Disposition')));
    });

    test('WEAPON_PRICE: identifies Dokrahm as Ostron Modular Zaw Strike', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('WEAPON_PRICE', mockRiven, 'Fauzul');
      assert.ok(embed.data.description?.includes('Ostron Modular Zaw Strike'));
      assert.ok(embed.data.description?.includes('5,000 Ostron Standing'));
    });

    test('WEAPON_LOCATION: provides Cetus Hok acquisition steps', async () => {
      const embed = await quickQueriesEngine.handleRivenQuery('WEAPON_LOCATION', mockRiven, 'Fauzul');
      assert.ok(embed.data.description?.includes('Cetus on Earth'));
      assert.ok(embed.data.description?.includes('Hok at Hok\'s Anvil'));
    });
  });

  describe('4. Quick Action Button Generation', () => {
    test('Builds two valid action rows with all 8 quick query buttons', () => {
      const rows = createQuickQueryButtons('174630239027200001:riven:Dokrahm', true);
      assert.strictEqual(rows.length, 2);
      assert.strictEqual(rows[0].components.length, 5);
      assert.strictEqual(rows[1].components.length, 3);

      const customIds = rows.flatMap(r => r.components.map(c => (c.data as any).custom_id));
      assert.ok(customIds.includes('quick:PRICE:174630239027200001:riven:Dokrahm'));
      assert.ok(customIds.includes('quick:SELL:174630239027200001:riven:Dokrahm'));
      assert.ok(customIds.includes('quick:BUY:174630239027200001:riven:Dokrahm'));
      assert.ok(customIds.includes('quick:REROLL:174630239027200001:riven:Dokrahm'));
      assert.ok(customIds.includes('quick:KEEP:174630239027200001:riven:Dokrahm'));
      assert.ok(customIds.includes('quick:WEAPON:174630239027200001:riven:Dokrahm'));
      assert.ok(customIds.includes('quick:WEAPON_PRICE:174630239027200001:riven:Dokrahm'));
      assert.ok(customIds.includes('quick:WEAPON_LOCATION:174630239027200001:riven:Dokrahm'));
    });
  });
});
