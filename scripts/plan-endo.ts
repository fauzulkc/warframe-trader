// What to do with the Endo you actually have, using the mods you actually own.
//
// scan-mod-flips.mjs answers "what is worth buying and maxing". This answers the
// cheaper question: you already own 400-odd unranked mods, so which of them are
// worth spending Endo and credits on, and which are just Endo waiting to be
// dissolved? Owned copies cost nothing to acquire, so the only thing given up by
// maxing one is what it would have sold for unranked.
//
// Inventory comes from the AlecaFrame snapshot (read-only, local). Prices come
// from warframe.market, volume-checked over 90 days so a lone asking price never
// counts as a sale.
//
// Run with `npm run endo-plan`. Writes reports/endo-plan.md.
//
//   npm run endo-plan -- --keep=1 --min-volume=20
//
// Flags:
//   --keep=N         copies of each mod to keep for yourself (default 1)
//   --min-volume=N   maxed sales in 90 days to count as liquid (default 10)
//   --trades=N       trades available per day, 2 per flip (default from snapshot)
//   --candidates=N   mods carried into the volume check (default 150)
//   --top=N          rows in the report (default 30)
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { readSnapshot } from '../electron/aleca/decrypt';
// @ts-expect-error - plain .mjs script, no type declarations
import { fusionCost, creditCost, robustMedian } from './scan-mod-flips.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPathSafe(import.meta.url)), '..');
const V1 = 'https://api.warframe.market/v1';
const V2 = 'https://api.warframe.market/v2';
const MIN_INTERVAL_MS = 450;
const MAX_RETRIES = 5;

function fileURLToPathSafe(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
}

const args = process.argv.slice(2);
const num = (name: string, fallback: number): number => {
  const hit = args.find(a => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.slice(name.length + 3));
  if (!Number.isFinite(n)) throw new Error(`--${name} expects a number`);
  return n;
};

const KEEP = num('keep', 1);
const MIN_VOLUME = num('min-volume', 10);
const CANDIDATES = num('candidates', 150);
const TOP = num('top', 30);

const HEADERS = {
  Accept: 'application/json',
  Language: 'en',
  Platform: 'pc',
  'User-Agent': 'warframe-trader-endo-plan/1.0'
};

let lastRequest = 0;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function getJson(url: string): Promise<any> {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastRequest);
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    let res: Response;
    try {
      res = await fetch(url, { headers: HEADERS });
    } catch {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    if (res.status !== 429 && res.status < 500) return null;
    await sleep(1000 * 2 ** attempt);
  }
  return null;
}

export interface Owned {
  name: string;
  slug: string;
  uniqueName: string;
  rarity: string;
  maxRank: number;
  antique: boolean;
  unranked: number;
  ranked: number[];
}

/** What a uniqueName resolves to, or null when the mod is not tradable/rankable/listed. */
export type ResolveMod = (uniqueName: string) => { name: string; slug: string; rarity: string; maxRank: number } | null;

/**
 * Fold AlecaFrame's two mod collections into one owned-copies view.
 *
 * RawUpgrades are stacks of unranked copies. Upgrades are individual ranked
 * instances — but an instance can sit at lvl 0, and that is an unranked copy
 * like any other, which is why it is counted as one rather than as a rank.
 */
export function aggregateOwned(rawUpgrades: any[], upgrades: any[], resolve: ResolveMod): Owned[] {
  const owned = new Map<string, Owned>();
  const touch = (uniqueName: string): Owned | null => {
    const meta = resolve(uniqueName);
    if (!meta) return null;
    if (!owned.has(uniqueName)) {
      owned.set(uniqueName, {
        name: meta.name,
        slug: meta.slug,
        uniqueName,
        rarity: meta.rarity,
        maxRank: meta.maxRank,
        antique: /antique/i.test(uniqueName),
        unranked: 0,
        ranked: []
      });
    }
    return owned.get(uniqueName)!;
  };

  for (const stack of rawUpgrades ?? []) {
    const row = touch(stack?.ItemType);
    if (row) row.unranked += stack.ItemCount ?? 0;
  }
  for (const instance of upgrades ?? []) {
    const row = touch(instance?.ItemType);
    if (!row) continue;
    let lvl = 0;
    try {
      lvl = JSON.parse(instance.UpgradeFingerprint ?? '{}').lvl ?? 0;
    } catch {
      lvl = 0;
    }
    if (lvl === 0) row.unranked += 1;
    else row.ranked.push(lvl);
  }

  return [...owned.values()];
}

async function readOwned(): Promise<{ owned: Owned[]; endo: number; credits: number; trades: number }> {
  const snapshot: any = readSnapshot();
  const inv = snapshot.inventory;

  const Items = require('@wfcd/items');
  const byUnique = new Map<string, any>();
  for (const it of new Items()) if (it.category === 'Mods' && it.uniqueName) byUnique.set(it.uniqueName, it);

  const market = await getJson(`${V2}/items`);
  const slugByName = new Map<string, string>();
  for (const it of market?.data ?? []) {
    const n = it.i18n?.en?.name;
    if (n) slugByName.set(n.toLowerCase(), it.slug);
  }

  const resolve: ResolveMod = uniqueName => {
    const meta = byUnique.get(uniqueName);
    if (!meta || !meta.tradable || !(meta.fusionLimit > 0)) return null;
    const slug = slugByName.get(String(meta.name).toLowerCase());
    if (!slug) return null;
    return { name: meta.name, slug, rarity: String(meta.rarity ?? 'rare').toLowerCase(), maxRank: meta.fusionLimit };
  };

  return {
    owned: aggregateOwned(inv.RawUpgrades, inv.Upgrades, resolve),
    endo: inv.FusionPoints ?? 0,
    credits: inv.RegularCredits ?? 0,
    trades: inv.TradesRemaining ?? 0
  };
}

const main = async () => {
  const { owned, endo, credits, trades } = await readOwned();
  const spare = owned.filter(m => m.unranked > KEEP);
  console.log(`[plan] ${endo.toLocaleString()} Endo, ${credits.toLocaleString()} credits, ${trades} trades left`);
  console.log(`[plan] ${owned.length} tradable rankable mods owned, ${spare.length} with spare unranked copies`);
  console.log(`[plan] ~${Math.ceil((spare.length * MIN_INTERVAL_MS) / 1000)}s for the price pass`);

  const priced: any[] = [];
  for (const [i, mod] of spare.entries()) {
    const json = await getJson(`${V2}/orders/item/${mod.slug}`);
    const sells = (json?.data ?? []).filter(
      (o: any) => o.type === 'sell' && o.visible !== false && (o.user?.status === 'ingame' || o.user?.status === 'online')
    );
    const at = (rank: number) =>
      sells.filter((o: any) => (o.rank ?? 0) === rank).map((o: any) => o.platinum).sort((a: number, b: number) => a - b);
    const r0 = at(0);
    const maxed = at(mod.maxRank);
    if (!maxed.length) continue;
    priced.push({
      ...mod,
      r0Ask: r0[0] ?? null,
      maxAsk: maxed[0],
      endoCost: fusionCost(mod.rarity, mod.maxRank, mod.antique),
      creditCost: creditCost(mod.rarity, mod.maxRank, mod.antique),
      spareCopies: mod.unranked - KEEP
    });
    if ((i + 1) % 100 === 0 || i + 1 === spare.length) console.log(`[plan] ${i + 1}/${spare.length} priced`);
  }

  const shortlist = priced
    .sort((a, b) => b.maxAsk - (b.r0Ask ?? 0) - (a.maxAsk - (a.r0Ask ?? 0)))
    .slice(0, CANDIDATES);
  console.log(`[plan] volume-checking ${shortlist.length}`);

  const rows: any[] = [];
  for (const [i, mod] of shortlist.entries()) {
    const js = await getJson(`${V1}/items/${mod.slug}/statistics`);
    const d90 = js?.payload?.statistics_closed?.['90days'] ?? [];
    const pick = (rank: number) => d90.filter((x: any) => (x.mod_rank ?? 0) === rank);
    // Anchored to the live order book so wash-trade buckets cannot invent a price.
    const maxed = robustMedian(pick(mod.maxRank), mod.maxAsk);
    const r0 = robustMedian(pick(0), mod.r0Ask);
    const sellsFor = maxed.price;
    if (sellsFor == null) continue;
    const forgo = r0.price ?? mod.r0Ask ?? 0;
    const gain = sellsFor - forgo;
    rows.push({
      ...mod,
      sellsFor,
      forgo,
      gain,
      maxVolume90: maxed.volume,
      platPer1kEndo: +(gain / (mod.endoCost / 1000)).toFixed(1),
      creditsPerPlat: gain > 0 ? Math.round(mod.creditCost / gain) : null
    });
    if ((i + 1) % 50 === 0 || i + 1 === shortlist.length) console.log(`[plan] ${i + 1}/${shortlist.length} checked`);
  }

  const viable = rows.filter(r => r.maxVolume90 >= MIN_VOLUME && r.gain > 0).sort((a, b) => b.gain - a.gain);

  // Greedy: best gain per flip first, bounded by Endo, credits and spare copies.
  let endoLeft = endo;
  let creditsLeft = credits;
  const plan: any[] = [];
  for (const r of viable) {
    const n = Math.min(r.spareCopies, Math.floor(endoLeft / r.endoCost), Math.floor(creditsLeft / r.creditCost));
    if (n < 1) continue;
    plan.push({ ...r, copies: n, endoSpent: n * r.endoCost, creditsSpent: n * r.creditCost, platGain: n * r.gain });
    endoLeft -= n * r.endoCost;
    creditsLeft -= n * r.creditCost;
  }
  const totalGain = plan.reduce((s, p) => s + p.platGain, 0);

  const table = (list: any[]) =>
    ['| Mod | Own | Sell maxed | Forgo r0 | Gain each | Endo | Credits | Sold/90d |', '|---|---:|---:|---:|---:|---:|---:|---:|']
      .concat(
        list.map(
          r =>
            `| ${r.name} | ${r.spareCopies} | ${r.sellsFor}p | ${r.forgo}p | +${r.gain}p |` +
            ` ${r.endoCost.toLocaleString()} | ${r.creditCost.toLocaleString()} | ${r.maxVolume90} |`
        )
      )
      .join('\n');

  const outDir = path.join(ROOT, 'reports');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'endo-plan.json'), JSON.stringify({ scannedAt: new Date().toISOString(), endo, credits, trades, owned: owned.length, viable, plan }));
  fs.writeFileSync(
    path.join(outDir, 'endo-plan.md'),
    `# Endo plan from your own vault\n\n` +
      `${endo.toLocaleString()} Endo, ${credits.toLocaleString()} credits, ${trades} trades left. ` +
      `${owned.length} tradable rankable mods owned, ${spare.length} with spare copies beyond the ${KEEP} you keep.\n\n` +
      `"Forgo r0" is what the unranked copy would have sold for — the only thing maxing it gives up.\n\n` +
      `## Max these and sell (best gain per flip)\n\n${table(viable.slice(0, TOP))}\n\n` +
      `## The plan your Endo and credits actually fund\n\n${table(plan.slice(0, TOP))}\n\n` +
      `**${plan.reduce((s, p) => s + p.copies, 0)} copies, +${totalGain}p**, using ` +
      `${(endo - endoLeft).toLocaleString()} Endo and ${(credits - creditsLeft).toLocaleString()} credits ` +
      `(${endoLeft.toLocaleString()} Endo, ${creditsLeft.toLocaleString()} credits left). ` +
      `${plan.reduce((s, p) => s + p.copies, 0)} trades — these are copies you already own, so it is one sell each, no buy.\n`
  );

  console.log(`\n[plan] ${viable.length} of your own mods worth maxing\n`);
  console.log(table(viable.slice(0, TOP)));
  console.log(
    `\n[plan] fundable now: ${plan.reduce((s, p) => s + p.copies, 0)} copies, +${totalGain}p, ` +
      `${(credits - creditsLeft).toLocaleString()} credits`
  );
  console.log('[plan] wrote reports/endo-plan.md');
};

// Only scan when run as a script; importing this file (tests) must not hit the
// network or read the vault.
// path.resolve on both sides so Windows' backslashes and the URL's forward
// slashes compare equal.
const invokedDirectly =
  !!process.argv[1] && path.resolve(fileURLToPathSafe(import.meta.url)) === path.resolve(process.argv[1]);

if (invokedDirectly) {
  main().catch(err => {
    console.error(`[plan] ${err.message}`);
    process.exitCode = 1;
  });
}
