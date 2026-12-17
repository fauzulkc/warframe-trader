import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spatialChunker } from '../electron/ocr/spatial_chunker';
import { hybridIndex, normalizeText, levenshteinRatio } from '../electron/ocr/hybrid_matcher';

describe('DigUp Media Understanding Architecture Test Suite', () => {

  describe('1. Spatial Card Chunking Engine', () => {
    test('Classifies screen templates correctly', () => {
      assert.equal(spatialChunker.classifyLayout('FOUNDRY ALL RUSH 1 BLUEPRINT LEFT', { width: 780, height: 390 }), 'FOUNDRY');
      assert.equal(spatialChunker.classifyLayout('L] N o aL On ABOTERRR', { width: 780, height: 390 }), 'FOUNDRY');
      assert.equal(spatialChunker.classifyLayout('INVENTORY / SELL WEAPONS', { width: 840, height: 492 }), 'INVENTORY_GRID');
      assert.equal(spatialChunker.classifyLayout('SELECT AN ITEM REWARD LITH N8', { width: 1920, height: 1080 }), 'RELIC_REWARD');
      assert.equal(spatialChunker.classifyLayout('MOD CAPACITY DRAIN POLARITY', { width: 1920, height: 1080 }), 'MOD_INSPECT');
    });

    test('Generates precise 2x3 Foundry card chunks with isolated sub-regions', () => {
      const chunks = spatialChunker.generateFoundryChunks({ width: 780, height: 390 });
      assert.equal(chunks.length, 6, 'Foundry should produce exactly 6 spatial cards');
      
      const card00 = chunks.find(c => c.row === 0 && c.col === 0);
      assert.ok(card00, 'Card (0,0) must exist');
      assert.ok(card00.titleBox.left > card00.cardBox.left, 'Title must be offset to the right of the icon');
      assert.ok(card00.titleBox.top >= card00.cardBox.top, 'Title must be inside top card boundary');
      assert.ok(card00.badgeBox!.top > card00.titleBox.top, 'Badge box must be below title box');
    });

    test('Generates 6-column Inventory grid chunks with bottom text strips', () => {
      const chunks = spatialChunker.generateInventoryChunks({ width: 840, height: 492 }, 3);
      assert.equal(chunks.length, 18, '3 rows x 6 cols should produce 18 card chunks');

      const card = chunks[0];
      assert.ok(card.titleBox.top > card.cardBox.top, 'Inventory title strip must be anchored in bottom of card');
      assert.ok(card.iconBox!.top < card.titleBox.top, 'Icon must sit above title strip');
    });
  });

  describe('2. Hybrid Lexical + Vector Retrieval Engine', () => {
    test('Sub-millisecond Exact Lexical Hits', () => {
      // JIT warmup
      hybridIndex.query('Braton', 0.90);

      // Timed once, this asserts the machine is not busy as much as it asserts
      // the lookup is a hash hit — a GC pause alone can blow a 1ms budget. Take
      // the best of several samples: a genuine fall back to scanning the index
      // is slow every time, so the minimum still catches it.
      let best = Infinity;
      let match: ReturnType<typeof hybridIndex.query> = null;
      for (let i = 0; i < 20; i++) {
        const start = performance.now();
        match = hybridIndex.query('Torid', 0.90);
        best = Math.min(best, performance.now() - start);
      }

      assert.ok(match, 'Must find Torid');
      assert.equal(match!.matchedName, 'Torid');
      assert.equal(match!.marketSlug, 'torid');
      assert.equal(match!.score, 1.0);
      assert.ok(best < 1.0, `Exact match should be a hash hit; best of 20 took ${best.toFixed(3)}ms`);
    });

    test('Robust Vector Matching Under Severe OCR Corruption (Leetspeak, Typos, Smart Quotes)', () => {
      const noisyQueries = [
        { query: '“Tekko(30]', expected: 'Tekko', slug: 'tekko' },
        { query: 'Hydroid Pr1me Syst3ms', expected: 'Hydroid Prime Systems', slug: 'hydroid_prime_systems' },
        { query: 'Banshee Pr1me Chass1s', expected: 'Banshee Prime Chassis', slug: 'banshee_prime_chassis' },
        { query: 'G4lvanized Ch4mber', expected: 'Galvanized Chamber', slug: 'galvanized_chamber' },
        { query: 'Siva & Aegis [30]', expected: 'Silva & Aegis', slug: 'silva_and_aegis' },
        { query: 'Aerid', expected: 'Acrid', slug: 'acrid' },
        { query: '‘Sonicor [30]', expected: 'Sonicor', slug: 'sonicor' },
        { query: 'Kavasa Prime Buckle', expected: 'Kavasa Prime Buckle', slug: 'kavasa_prime_buckle' }
      ];

      for (const q of noisyQueries) {
        const match = hybridIndex.query(q.query, 0.65);
        assert.ok(match, `Expected query "${q.query}" to match ${q.expected}`);
        assert.ok(
          match.matchedName.toLowerCase().includes(q.expected.toLowerCase()),
          `Expected "${match.matchedName}" to contain "${q.expected}" for query "${q.query}"`
        );
        assert.equal(match.marketSlug, q.slug, `Expected market slug "${q.slug}", got "${match.marketSlug}"`);
      }
    });

    test('queryCardText resolves items from noisy multi-token card strings', () => {
      const noisyCards = [
        { text: 'ee g TONKKATT ee', expected: 'Tonkkatt' },
        { text: 'eee — © ToRD fi .', expected: 'Torid' },
        { text: 'J r— RTT "BANSHEE PRIME CHASSIS', expected: 'Banshee Prime Chassis' },
        { text: 'Te —— | -— rs HYDROID PRIME', expected: 'Hydroid Prime' }
      ];

      for (const card of noisyCards) {
        const match = hybridIndex.queryCardText(card.text, 0.65);
        assert.ok(match, `Expected card text "${card.text}" to match ${card.expected}`);
        assert.ok(
          match.matchedName.toLowerCase().includes(card.expected.toLowerCase()),
          `Expected "${match.matchedName}" to contain "${card.expected}"`
        );
      }
    });

    test('Rejects Random Noise, Short Substrings, and Non-Warframe Garbage', () => {
      const garbage = ['xyz123abc', 'qwe_asdf_zxcv', '¥§©®', '--- === ---', 'rat'];
      for (const g of garbage) {
        const match = hybridIndex.query(g, 0.65);
        assert.equal(match, null, `Garbage/noise string "${g}" should not match any catalog item`);
      }
    });
  });

  describe('3. Direct Canonical Slug-to-Market Resolution', () => {
    test('Maps item names to exact Warframe Market API slugs', () => {
      assert.equal(hybridIndex.toMarketSlug('Banshee Prime Chassis Blueprint'), 'banshee_prime_chassis');
      assert.equal(hybridIndex.toMarketSlug('Hydroid Prime Systems Blueprint'), 'hydroid_prime_systems');
      assert.equal(hybridIndex.toMarketSlug('Nova Prime'), 'nova_prime_set');
      assert.equal(hybridIndex.toMarketSlug('Silva & Aegis'), 'silva_and_aegis');
      assert.equal(hybridIndex.toMarketSlug('Latron Prime Blueprint'), 'latron_prime_blueprint');
      assert.equal(hybridIndex.toMarketSlug('Galvanized Chamber'), 'galvanized_chamber');
    });
  });

  describe('4. Text Normalizer and Edit Distance Edge Cases', () => {
    test('Handles unicode characters, smart quotes, leetspeak', () => {
      assert.equal(normalizeText('“TEST”'), 'test');
      assert.equal(normalizeText('‘ITEM’ [30]'), 'item');
      assert.equal(normalizeText('pr1me'), 'prime');
      assert.equal(normalizeText('chass1s'), 'chassis');
      assert.equal(normalizeText('g4lvanized'), 'galvanized');
    });

    test('Levenshtein ratio satisfies boundary invariants', () => {
      assert.equal(levenshteinRatio('same', 'same'), 1.0);
      assert.equal(levenshteinRatio('', ''), 1.0);
      assert.equal(levenshteinRatio('a', 'b'), 0.0);
      assert.ok(levenshteinRatio('aerid', 'acrid') >= 0.80);
    });
  });
});
