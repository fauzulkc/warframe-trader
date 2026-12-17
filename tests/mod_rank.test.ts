import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseModRank, rankLabel } from '../electron/ocr/mod_rank';
import { catalog } from '../electron/ocr/catalog';

test('Mod rank: labelled, fraction, bracket and MAX forms', () => {
  assert.equal(parseModRank('Primed Continuity R10', 10), 10);
  assert.equal(parseModRank('RANK 3/10', 10), 3);
  assert.equal(parseModRank('Serration 7/10', 10), 7);
  assert.equal(parseModRank('Galvanized Chamber [5]', 10), 5);
  assert.equal(parseModRank('Arcane Energize MAXED', 5), 5);
  assert.equal(parseModRank('Rank 4', 5), 4);
});

test('Mod rank: no number printed means rank 0, values are clamped', () => {
  assert.equal(parseModRank('Primed Continuity', 10), 0);
  assert.equal(parseModRank('R15', 10), 10);
  assert.equal(parseModRank('3/5', 10), 0, 'a fraction must match the mod max rank, not any count');
  assert.equal(parseModRank('R10', 0), 0, 'unranked items never get a rank');
});

test('Mod rank: OCR digit confusions (l/I/| for 1, O for 0)', () => {
  assert.equal(parseModRank('Rl0', 10), 10);
  assert.equal(parseModRank('R1O', 10), 10);
  assert.equal(parseModRank('|0/10', 10), 10);
});

test('Trade label: R<n> below max, "max" at max', () => {
  assert.equal(rankLabel(0, 10), 'R0');
  assert.equal(rankLabel(7, 10), 'R7');
  assert.equal(rankLabel(10, 10), 'max');
  assert.equal(rankLabel(3, undefined), '');
});

test('Catalog: tradeable mods and arcanes know their max rank (real variant, not tutorial copies)', () => {
  assert.equal(catalog.findExact('Serration')?.maxRank, 10);
  assert.equal(catalog.findExact('Primed Continuity')?.maxRank, 10);
  assert.equal(catalog.findExact('Arcane Energize')?.maxRank, 5);
  assert.equal(catalog.findExact('Soma Prime')?.maxRank, undefined);
});
