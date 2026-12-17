// Runs the AlecaFrame vault advisor and writes a readable report.
//
//   npm run advise              -> reports/vault-advisor.md + .json
//   npm run advise -- --offline -> reuse the cached price roll-up
//   npm run advise -- --json    -> only the JSON
import fs from 'fs';
import path from 'path';
import { runAdvisor } from '../electron/aleca';
import { KNOWLEDGE_AS_OF } from '../electron/aleca/meta';
import type { Advice, AdvisorReport } from '../shared/aleca';

const args = new Set(process.argv.slice(2));
const offline = args.has('--offline');
const jsonOnly = args.has('--json');

function table(items: Advice[], limit: number): string {
  if (!items.length) return '_Nothing to report._\n';
  const rows = items.slice(0, limit).map(a => {
    const plat = a.plat ? `${a.plat}p` : '';
    const ducats = a.ducats ? `${a.ducats}d` : '';
    return `| ${a.subject} | ${a.action} | ${plat} | ${ducats} | ${a.because.replace(/\s+/g, ' ').trim()} |`;
  });
  return ['| Item | Call | Plat | Ducats | Why |', '| --- | --- | --- | --- | --- |', ...rows].join('\n') + '\n';
}

function markdown(report: AdvisorReport): string {
  const s = report.summary;
  const L: string[] = [];
  L.push('# Vault advisor');
  L.push('');
  L.push(
    `Snapshot ${new Date(report.vaultReadAt).toLocaleString()} · prices ${report.priceDate} (${report.priceItems} items) · meta table reviewed ${KNOWLEDGE_AS_OF} · generated ${new Date(report.generatedAt).toLocaleString()}`
  );
  L.push('');
  L.push('## Where you stand');
  L.push('');
  L.push(`- **MR ${s.masteryRank}** · ${s.platinum}p · ${s.credits.toLocaleString()} credits · ${s.endo.toLocaleString()} endo · ${s.ducats} ducats`);
  L.push(`- **${s.relicCount} relics** across ${s.relicTypes} kinds · **${s.partCount} prime parts** · ${s.modCount} mods · ${s.gearOwned} items of gear (${s.gearMastered} mastered)`);
  L.push(`- Backlog worth roughly **${s.relicBacklogPlat}p** if every relic were run, **${s.sellableValuePlat}p** in parts worth listing, **${s.ducatBankAvailable} ducats** in parts that are not`);
  L.push('');

  if (report.focus.length) {
    L.push('## What to do next');
    L.push('');
    L.push(
      `_${report.focus.length} groups, because they spend different things — time, platinum, or nothing at all. Within a group the numbers compare; across them they do not._`
    );
    L.push('');
    for (const group of report.focus) {
      L.push(`### ${group.title}${group.worthPlat ? ` — ${group.worthPlat}p` : ''}`);
      L.push('');
      L.push(`_${group.why}_`);
      L.push('');
      L.push(table(group.items, group.items.length));
    }
  }

  const sections: [string, string, Advice[], number][] = [
    ['What your plat should buy', `Greedy by value per platinum against the ${s.platinum}p you hold.`, report.bestBuys, 20],
    [
      'Mods your builds are missing',
      `Essential mods you do not own, and whether plat or a grind is the shorter path. Rank-up costs are each measured against your whole ${s.endo.toLocaleString()} endo and ${s.credits.toLocaleString()} credits, so they compete — doing one leaves less for the next.`,
      report.missingMods,
      30
    ],
    ['Keep for ducats', 'Prime parts that trade for less than the ducats are worth.', report.keepForDucats, 25],
    ['Sell for plat instead', 'Parts where trade chat beats the ducat kiosk.', report.sellForPlat, 25],
    ['Buy to melt', 'Parts cheap enough that buying them for ducats beats farming them. The first group is the best rate per platinum, the second the most ducats per trade.', report.ducatFlips, 20],
    ['Relics to crack', 'Expected plat a run, and whether traces are worth spending.', report.relicsToRun, 25],
    ['Relics to focus next', 'Where more farming converts into the most plat.', report.relicsToFocus, 20],
    [
      'Your operator amp',
      'An amp is a prism, a scaffold and a brace, written as three digits. The scaffold and brace carry most of it, and both of the good ones come from the Holdfasts on the Zariman.',
      report.ampAdvice,
      10
    ],
    [
      'Focus schools',
      'What is open, what is equipped, and what has focus sitting in it that was never spent.',
      report.focusAdvice,
      10
    ],
    [
      'Arcanes: missing, and sitting at the wrong rank',
      'Arcanes rank up by fusing duplicate copies — 21 of them for rank 5 — so endo and credits buy nothing here. Fusions you can do right now come first.',
      report.arcaneGaps,
      30
    ],
    [
      'Adapters you hold but have not installed',
      'Incarnon Genesis adapters sitting in your inventory. Free, instant, and the largest upgrade any of these weapons will get.',
      report.adaptersToInstall,
      20
    ],
    ['Best weapons you already own', 'Ranked against the curated meta table, with what is still missing.', report.bestOwnedWeapons, 30],
    ['Weapons worth buying next', 'Meta weapons you do not own.', report.weaponsToBuy, 25],
    ['Warframes by content', 'What Steel Path, 1999, Zariman, Duviri and the rest actually ask for.', report.framePriorities, 40]
  ];
  for (const [title, blurb, items, limit] of sections) {
    L.push(`## ${title}`);
    L.push('');
    L.push(`_${blurb}_`);
    L.push('');
    L.push(table(items, limit));
  }

  L.push('## Why people want each relic');
  L.push('');
  L.push('_Every relic you hold, with the reward that drives demand for it._');
  L.push('');
  L.push('| Relic | Held | Intact | Radiant | Radshare | Ducats | Driver |');
  L.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const r of report.relicDemand.slice(0, 100)) {
    const d = r.driver ? `${r.driver.name} — ${r.driver.plat}p, ${r.driver.demand} trades/day (${r.driver.rarity})` : 'nothing traded';
    L.push(`| ${r.relic}${r.vaulted ? ' (vaulted)' : ''} | ${r.owned} | ${r.expectedPlat}p | ${r.expectedPlatRadiant}p | ${r.expectedPlatRadshare}p | ${r.expectedDucats} | ${d} |`);
  }
  L.push('');
  L.push('## Caveats');
  L.push('');
  for (const c of report.caveats) L.push(`- ${c}`);
  L.push('');
  return L.join('\n');
}

async function main(): Promise<void> {
  const started = Date.now();
  const { vault, report } = await runAdvisor({ offline });
  const outDir = path.join(process.cwd(), 'reports');
  fs.mkdirSync(outDir, { recursive: true });

  const jsonPath = path.join(outDir, 'vault-advisor.json');
  fs.writeFileSync(jsonPath, JSON.stringify({ vault, report }, null, 1));
  console.log(`[advisor] vault read ${vault.sourceMtime}, ${vault.relics.length} relic kinds, ${vault.parts.length} part kinds, ${vault.mods.length} mods, ${vault.gear.length} gear`);
  console.log(`[advisor] wrote ${jsonPath}`);

  if (!jsonOnly) {
    const mdPath = path.join(outDir, 'vault-advisor.md');
    fs.writeFileSync(mdPath, markdown(report));
    console.log(`[advisor] wrote ${mdPath}`);
  }
  console.log(`[advisor] done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

main().catch(err => {
  console.error(`[advisor] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
