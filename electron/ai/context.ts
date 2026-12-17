import fs from 'fs';
import path from 'path';
import type { InventoryItem, NotificationAlert, ScanHistoryEntry } from '@shared/types';
import type { TradeRecord, TradeStats, FarmTarget } from '@shared/trades';
import type { PriceWatcher, WatchReport } from '@shared/pricing';
import type { AdvisorReport, AlecaVault, Advice } from '@shared/aleca';

/** Everything the assistant may read, gathered fresh before each message. */
export interface VaultSnapshot {
  generatedAt: string;
  masteryRankSetting: number;
  inventory: InventoryItem[];
  trades: TradeRecord[];
  tradeStats: TradeStats;
  farmTargets: FarmTarget[];
  watchers: PriceWatcher[];
  watchReports: WatchReport[];
  alerts: NotificationAlert[];
  scanHistory: ScanHistoryEntry[];
  aleca: { vault: AlecaVault; report: AdvisorReport } | null;
}

interface FileNote {
  file: string;
  records: number;
  about: string;
  fields?: string[];
}

const VIEWS = 'dashboard, advisor, trades, explore, inventory, history, platinum-sales, baro-kiosk, mastery-vault, riven-workshop, arsenal-build, settings';

function writeJsonl(dir: string, file: string, list: unknown[], about: string, notes: FileNote[]) {
  fs.writeFileSync(path.join(dir, file), list.map(r => JSON.stringify(r)).join('\n') + (list.length ? '\n' : ''), 'utf8');
  const first = list[0];
  notes.push({ file: `data/${file}`, records: list.length, about, fields: first && typeof first === 'object' ? Object.keys(first) : undefined });
}

function writeJson(dir: string, file: string, value: unknown, about: string, notes: FileNote[]) {
  fs.writeFileSync(path.join(dir, file), JSON.stringify(value, null, 1), 'utf8');
  notes.push({ file: `data/${file}`, records: 1, about });
}

const line = (a: Advice) => `- ${a.subject}: ${a.action}${a.plat ? ` (${a.plat}p)` : ''}${a.ducats ? ` (${a.ducats} ducats)` : ''} — ${a.because}`;

/** A short brief that goes straight into the first prompt, so simple questions need no file reads. */
export function summarize(s: VaultSnapshot): string {
  const out: string[] = [];
  const v = s.aleca?.vault;
  const r = s.aleca?.report;
  if (v && r) {
    out.push(
      `Account (AlecaFrame snapshot ${v.readAt}): MR ${v.masteryRank}, ${v.platinum}p, ${v.credits.toLocaleString()} credits, ${v.endo.toLocaleString()} endo, ${v.ducats} ducats, ${v.tradesRemaining} trades left today.`,
      `Vault: ${r.summary.relicCount} relics (${r.summary.relicTypes} kinds), ${r.summary.partCount} prime parts, ${r.summary.modCount} mods, ${r.summary.gearMastered}/${r.summary.gearOwned} gear mastered.`,
      `Value: sellable backlog ≈ ${r.summary.sellableValuePlat}p, ducat bank ${r.summary.ducatBankAvailable}, relic backlog ≈ ${r.summary.relicBacklogPlat}p (prices from ${r.priceDate}).`
    );
    for (const g of r.focus.slice(0, 4)) {
      out.push(`\nFocus · ${g.title}${g.worthPlat ? ` (~${g.worthPlat}p)` : ''}:`, ...g.items.slice(0, 4).map(line));
    }
    if (r.sellForPlat.length) out.push('\nTop things to sell:', ...r.sellForPlat.slice(0, 8).map(line));
  } else {
    out.push('AlecaFrame vault: not available (AlecaFrame not installed or no snapshot yet). Only screenshot inventory is known.');
  }
  const inv = s.inventory;
  if (inv.length) {
    const qty = inv.reduce((n, i) => n + i.quantity, 0);
    const worth = inv.reduce((n, i) => n + (i.platPrice ?? 0) * i.quantity, 0);
    out.push(`\nScreenshot inventory: ${inv.length} rows, ${qty} items, ≈${Math.round(worth)}p at cached prices.`);
  }
  const t = s.tradeStats;
  out.push(
    `\nTrades: ${t.trades} logged (${t.sales} sales, ${t.purchases} buys), earned ${t.earned}p, spent ${t.spent}p, net ${t.net}p.` +
      (t.bestSale ? ` Best sale ${t.bestSale.name} ${t.bestSale.plat}p.` : '')
  );
  if (s.watchers.length) {
    out.push(`Price watches: ${s.watchers.map(w => `${w.name} ${w.side} ${w.side === 'SELL' ? '≥' : '≤'}${w.target}p${w.enabled ? '' : ' (off)'}`).join('; ')}.`);
  }
  return out.join('\n');
}

/**
 * Write the snapshot into the chat workspace as small, greppable files:
 * lists as JSON Lines (one record per line), plus CONTEXT.md describing them.
 * The CLI runs read-only with this folder as its working directory.
 */
export function writeWorkspace(root: string, s: VaultSnapshot): { brief: string } {
  const dir = path.join(root, 'data');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const notes: FileNote[] = [];

  writeJsonl(dir, 'inventory.jsonl', s.inventory, 'Items read from screenshots (quantity, rank, cached platPrice, ducatValue, isMastered).', notes);
  writeJsonl(dir, 'trades.jsonl', s.trades, 'Trade history, newest first. plat is net: + received, − paid.', notes);
  writeJson(dir, 'trade_stats.json', { stats: s.tradeStats, farmTargets: s.farmTargets }, 'Totals, weekly earned/spent, top items and partners, and what is worth farming.', notes);
  writeJsonl(dir, 'price_watchers.jsonl', s.watchers, 'Price watches the user set (SELL ≥ target / BUY ≤ target) with the last market insight.', notes);
  writeJsonl(dir, 'watch_reports.jsonl', s.watchReports, 'Recent price-watch runs and which items hit their target.', notes);
  writeJsonl(dir, 'scan_history.jsonl', s.scanHistory.slice(0, 100), 'Recent hotkey/screenshot scans with the prices found.', notes);
  writeJsonl(dir, 'alerts.jsonl', s.alerts, 'App alerts.', notes);

  if (s.aleca) {
    const { vault, report } = s.aleca;
    const { relics, parts, mods, gear, resources, loadouts, amps, unresolved, ...account } = vault;
    writeJson(dir, 'account.json', account, 'Account totals from AlecaFrame: MR, platinum, credits, endo, ducats, trades left, focus, standing.', notes);
    writeJsonl(dir, 'vault_relics.jsonl', relics, 'Relics owned (AlecaFrame), by refinement.', notes);
    writeJsonl(dir, 'vault_parts.jsonl', parts, 'Prime parts and blueprints owned.', notes);
    writeJsonl(dir, 'vault_mods.jsonl', mods, 'Mods and arcanes owned, with ranks.', notes);
    writeJsonl(dir, 'vault_gear.jsonl', gear, 'Warframes, weapons, companions owned and their mastery state.', notes);
    writeJsonl(dir, 'vault_resources.jsonl', resources, 'Resources and other stackables.', notes);
    writeJsonl(dir, 'vault_loadouts.jsonl', loadouts, 'Loadout presets: the builds actually used.', notes);
    writeJsonl(dir, 'vault_amps.jsonl', amps, 'Operator amps.', notes);

    const { focus, summary, caveats, generatedAt, vaultReadAt, priceDate, priceItems, activity, relicDemand, ...sections } = report;
    writeJson(dir, 'advisor_summary.json', { generatedAt, vaultReadAt, priceDate, priceItems, summary, activity, focus, caveats }, "The Vault Advisor's summary and its top focus groups.", notes);
    writeJsonl(dir, 'advisor_relic_demand.jsonl', relicDemand, 'Per relic: expected plat per run (intact / radiant / radshare), ducats, vaulted.', notes);
    for (const [key, list] of Object.entries(sections)) {
      if (Array.isArray(list)) {
        const file = `advisor_${key.replace(/[A-Z]/g, c => '_' + c.toLowerCase())}.jsonl`;
        writeJsonl(dir, file, list, `Vault Advisor section "${key}": subject, action, because, plat/ducats, confidence.`, notes);
      }
    }
  }

  const brief = summarize(s);
  const md = [
    '# Warframe Trader — your data',
    '',
    `Snapshot written ${s.generatedAt} from the Warframe Trader desktop app. It is read-only: change nothing here.`,
    `The player's mastery rank setting is ${s.masteryRankSetting}.`,
    '',
    '## At a glance',
    '',
    brief,
    '',
    '## Files',
    '',
    'Lists are JSON Lines (one record per line), so search them by item name, e.g. grep -i "saryn prime" data/*.jsonl.',
    '',
    '| File | Records | What it is | Fields |',
    '|---|---|---|---|',
    ...notes.map(n => `| ${n.file} | ${n.records} | ${n.about} | ${n.fields?.join(', ') ?? ''} |`),
    '',
    '## Rules',
    '',
    '- Answer from these files. Quote the numbers you used; say plainly when the data does not cover something.',
    '- Platinum is "p". Prices are cached market medians and can be out of date; say so when it matters.',
    '- Never claim an action was done. Propose it with a wt-action block (below); the user applies it with one click.',
    '- Check mastery before suggesting a sale. In data/vault_gear.jsonl, mastered=true means the item is done; an item that is missing there was never built, so keep one full set (or one of each part) to build and master it, and sell only the extras. Say which it is.',
    '',
    '## Proposing actions',
    '',
    'Put each proposal in a fenced block whose language is wt-action, one JSON object per line:',
    '',
    '```wt-action',
    '{"type":"watch","name":"Saryn Prime Set","side":"SELL","target":120}',
    '{"type":"trade","kind":"SELL","name":"Saryn Prime Set","quantity":1,"plat":115}',
    '{"type":"open","name":"Saryn Prime Set"}',
    '{"type":"goto","view":"trades"}',
    '```',
    '',
    `watch = add a price watch (SELL fires at ≥ target, BUY at ≤ target; optional "rank" for mods). trade = log a finished trade. open = show an item card. goto = open a page: ${VIEWS}.`,
    ''
  ].join('\n');
  fs.writeFileSync(path.join(root, 'CONTEXT.md'), md, 'utf8');
  for (const agentFile of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) {
    fs.writeFileSync(path.join(root, agentFile), 'Read CONTEXT.md first: it describes the Warframe Trader data in ./data and how to answer.\n', 'utf8');
  }
  return { brief };
}

/** The instructions that open a new CLI session. */
export function sessionPreamble(brief: string): string {
  return [
    'You are the assistant inside the Warframe Trader desktop app, helping one Warframe player trade, farm and manage their vault.',
    'Your working directory holds a fresh read-only snapshot of their app database: CONTEXT.md explains every file in ./data.',
    'Read and search those files to answer; do not edit files or run commands. Keep answers short and concrete, lead with the answer, use small tables for lists of items.',
    'When an action would help (price watch, logging a trade, showing an item, opening a page), propose it in a ```wt-action block as described in CONTEXT.md.',
    '',
    'Current brief:',
    brief
  ].join('\n');
}

export const toWslPath = (p: string) =>
  p.replace(/^([A-Za-z]):[\\/]/, (_, d: string) => `/mnt/${d.toLowerCase()}/`).replace(/\\/g, '/');
