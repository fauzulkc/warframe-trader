import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseRivenText, evaluateRiven } from '../electron/ocr/riven_parser';
import { hybridIndex, normalizeText } from '../electron/ocr/hybrid_matcher';
import { spatialChunker } from '../electron/ocr/spatial_chunker';
import { statRange, curseRating } from '../shared/riven';
import { readRivenImage } from '../electron/ocr/riven_ocr';
import { windowsOcrAvailable } from '../electron/ocr/windows_ocr';

describe('Foundry & Riven Parser Accuracy Suite', () => {

  describe('1. Riven Parsing & Wrapped Titles', () => {
    test('Parses wrapped Dokrahm Vexi-hexacron with faction curse correctly', () => {
      const rawOcr = `
Dokrahm Vexi-
hexacron
+65.3% Status Chance
+115.7% Critical Chance
(x2 for Heavy Attacks)
+66% # Electricity
-24.5% Damage to
Corpus
MR 10
D14
`;
      const parsed = parseRivenText(rawOcr);
      assert.equal(parsed.weaponName, 'Dokrahm', 'Must identify Zaw strike Dokrahm');
      assert.equal(parsed.rivenTitle, 'Vexi-hexacron', 'Must reconstruct hyphenated title');
      assert.equal(parsed.masteryRank, 10, 'Must extract MR 10');
      assert.equal(parsed.rerolls, 14, 'Must extract rerolls 14');
      assert.equal(parsed.positiveStats?.length, 3, 'Must extract 3 positive stats');
      assert.ok(parsed.positiveStats?.some(s => s.stat === 'Status Chance'));
      assert.ok(parsed.positiveStats?.some(s => s.stat === 'Critical Chance'));
      assert.ok(parsed.positiveStats?.some(s => s.stat === 'Electricity Damage'));
      assert.equal(parsed.negativeStat?.stat, 'Damage to Corpus', 'Must identify faction curse rather than Base Damage');
      assert.equal(parsed.negativeStat?.isHarmless, true, 'Damage to Corpus is harmless/situational');

      const evaluation = evaluateRiven(parsed);
      assert.ok(evaluation.score >= 80, 'Dokrahm CC/SC/Elec/-Corpus should be an S/S+ grade roll');
      assert.equal(evaluation.verdict, 'KEEP_AND_SELL');
    });
  });

  describe('2. Anti-Hallucination & Specific Base Name Validation', () => {
    test('Rejects headless component fragments that previously hallucinated', () => {
      // 0 PRIME SYSTEMS previously hallucinated Protea Prime Systems
      assert.equal(hybridIndex.queryCardText('0 PRIME SYSTEMS', 0.65), null);
      assert.equal(hybridIndex.queryCardText('PRIME SYSTEMS', 0.65), null);

      // ee ——— GE PRIME SYSTEM previously hallucinated Gyre Prime Systems
      assert.equal(hybridIndex.queryCardText('ee ——— GE PRIME SYSTEM', 0.65), null);
      assert.equal(hybridIndex.queryCardText('GE PRIME SYSTEM', 0.65), null);
    });

    test('Correctly identifies specific component parts rather than base frames', () => {
      const matchNeuro = hybridIndex.queryCardText('Pre HYDROID PRIME NEUROPTICS', 0.70);
      assert.ok(matchNeuro);
      assert.equal(matchNeuro.matchedName, 'Hydroid Prime Neuroptics');

      const matchLimbo = hybridIndex.queryCardText('LIMBO PRIME SYSTEMS', 0.70);
      assert.ok(matchLimbo);
      assert.equal(matchLimbo.matchedName, 'Limbo Prime Systems');

      const matchMag = hybridIndex.queryCardText('MAG PRIME SYSTEMS', 0.70);
      assert.ok(matchMag);
      assert.equal(matchMag.matchedName, 'Mag Prime Systems');

      const matchMirage = hybridIndex.queryCardText('MIRAGE PRIME SYSTEMS', 0.70);
      assert.ok(matchMirage);
      assert.equal(matchMirage.matchedName, 'Mirage Prime Systems');

      const matchNekros = hybridIndex.queryCardText('NEKROS PRIME CHASSIS', 0.70);
      assert.ok(matchNekros);
      assert.equal(matchNekros.matchedName, 'Nekros Prime Chassis');
    });

    test('Classifies windowed Warframe Foundry screens with corrupted headers', () => {
      // 872x506 aspect ratio 1.72 with header "col INDRY"
      const dims = { width: 872, height: 506 };
      assert.equal(spatialChunker.classifyLayout('col INDRY', dims), 'FOUNDRY');
      assert.equal(spatialChunker.classifyLayout('col INDRY', dims, 'Y ha FOUNDRY | BLUEPRINTS LEFT'), 'FOUNDRY');
    });
  });

  describe('4. Riven Workshop ranges & OCR card layout', () => {
    test('Stat range follows base × dispo × slot multiplier ± 10%', () => {
      // Rifle Critical Chance 149.99 base, 1.2 dispo, 3 buffs + curse (×0.9375)
      assert.deepEqual(statRange('cc', 'rifle', 1.2, 3, true, false), [151.9, 185.6]);
      // Same stat as a 2 + curse buff is stronger (×1.2375)
      assert.ok(statRange('cc', 'rifle', 1.2, 2, true, false)![0] > 185.6);
      assert.equal(statRange('ms', 'melee', 1, 3, true, false), null, 'Melee cannot roll Multishot');
      assert.equal(curseRating('zoom', 'rifle'), 'harmless');
      assert.equal(curseRating('cd', 'melee'), 'harmful');
    });

    test('Reads the bare reroll count printed beside MR and grades the roll inside its range', () => {
      const parsed = parseRivenText(`MODS ARSENAL
Rubico Crita-visican
+181.6% Critical Chance
+142.0% Critical Damage
+97.4% Multishot
-45.1% Zoom
MR 14
12`);
      assert.equal(parsed.weaponName, 'Rubico');
      assert.equal(parsed.masteryRank, 14);
      assert.equal(parsed.rerolls, 12);
      const evaluation = evaluateRiven(parsed);
      assert.equal(evaluation.rollGrade, 'S+');
      const cc = evaluation.positiveStats.find(s => s.key === 'cc')!;
      assert.ok(!cc.outOfRange && cc.rollQuality! > 0.8, 'CC 181.6 is a top roll for Rubico 3+1');
    });
  });

  // Real in-game captures (tests/fixtures/rivens). Values are checked after calibration to today's
  // max rank: Boar is a rank-0 card (×9) and all were captured before the disposition update.
  describe('5. Riven screenshots (Windows OCR)', { skip: !windowsOcrAvailable() && 'wft-ocr-cli.exe not built' }, () => {
    const cases: [string, string, string, number, number, string[], string | null][] = [
      ['phage_two_cards', 'Phage', 'Satiata', 8, 10, ['dmg', 'ms'], 'reload'],
      ['dread_kuva', 'Dread', 'Vexi-acricron', 15, 26, ['elec', 'cc', 'cd'], 'mag'],
      ['boar_unrolled_crop', 'Boar', 'Argi-vexitron', 13, 0, ['corpus', 'elec', 'grineer'], null],
      ['mutalist_modding_grid', 'Mutalist Quanta', 'Insi-cronidex', 14, 0, ['fr', 'puncture', 'sc'], null],
      ['nataruk_arsenal_crop', 'Nataruk', 'Crita-visican', 9, 45, ['cc', 'dmg', 'ms'], 'ammo']
    ];
    for (const [file, weapon, title, mr, rerolls, buffs, curse] of cases) {
      test(file, async () => {
        const { parsed } = await readRivenImage(`tests/fixtures/rivens/${file}.png`);
        assert.equal(parsed.weaponName, weapon);
        assert.equal(parsed.rivenTitle, title);
        assert.equal(parsed.masteryRank, mr);
        assert.equal(parsed.rerolls, rerolls);
        assert.deepEqual(parsed.positiveStats?.map(s => s.key), buffs);
        assert.equal(parsed.negativeStat?.key ?? null, curse);
        // Calibrated values must sit inside today's ranges.
        const evaluation = evaluateRiven(parsed);
        for (const s of [...evaluation.positiveStats, ...(evaluation.negativeStat ? [evaluation.negativeStat] : [])]) {
          assert.ok(!s.outOfRange, `${file}: ${s.key} ${s.value} outside ${s.range}`);
        }
      });
    }

    test('Picks the focused card and lists the other one on a two-card screen', async () => {
      const read = await readRivenImage('tests/fixtures/rivens/phage_two_cards.png');
      assert.equal(read.parsed.rivenTitle, 'Satiata');
      assert.deepEqual(read.others.map(o => o.rivenTitle), ['Toxi-zetitron']);
    });
  });
});
