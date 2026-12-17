// Finds mods worth buying at rank 0, maxing with Endo, and reselling maxed.
//
// Fusion costs BOTH Endo and Credits, each = base * (2^rank - 1):
//   Endo base    10 / 20 / 30 / 40      (antique: 160 / 320 / 480)
//   Credit base 483 / 966 / 1449 / 1932 (antique: 5000 / 10000 / 15000)
// for common / uncommon / rare / legendary. Riven, Amalgam and Galvanized mods
// pay rare rates; Archon, Umbra and Primed mods pay legendary rates.
// (wiki.warframe.com/w/Fusion)
//
// The credits are the part people forget: maxing ANY legendary mod costs
// 1,976,436 credits, so a flip earning 75p burns ~25,000 credits per platinum.
// A rank-5 common costs 14,973 credits for a similar profit — ~700 per platinum.
// That is why this script ranks on both, and why the budget planner needs both.
//
// The trap this script exists to avoid: the lowest maxed listing is one
// seller's asking price, not proof anyone pays it. So candidates are re-checked
// against 90 days of closed trades, and the ranking uses the median a maxed
// copy actually changed hands at. A mod nobody buys is not an opportunity.
//
// Mod metadata comes from @wfcd/items offline; only prices hit the network.
//
// Run with `npm run mod-flips`. Writes reports/mod-flips.{json,md}.
//
//   npm run mod-flips -- --budget=161906 --credits=1949878
//   npm run mod-flips -- --rarity=legendary --min-volume=100
//
// Flags:
//   --budget=N       Endo on hand; adds a "what this funds" plan to the report
//   --credits=N      Credits on hand; the plan respects this too (default none)
//   --min-volume=N   maxed copies sold in 90 days to count as liquid (default 10)
//   --min-profit=N   minimum realised plat profit per flip (default 1)
//   --candidates=N   mods carried into the volume check (default 120)
//   --rarity=list    comma-separated: common,uncommon,rare,legendary
//   --top=N          rows printed and written to the report (default 30)
//   --platform=pc    pc | ps4 | xbox | switch (default pc)
//   --out=dir        report directory (default reports/)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const V1 = 'https://api.warframe.market/v1';
const V2 = 'https://api.warframe.market/v2';
const MIN_INTERVAL_MS = 450; // ~2.2 req/s, same safety margin as electron/market/client.ts
const MAX_RETRIES = 5;

// The cost curve lives in shared/ so the advisor can use it too; this file
// re-exports it to keep its own importers unchanged.
export { fusionCost, creditCost } from '../shared/mod_cost.ts';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find(a => a.startsWith(`--${name}=`));
  return hit === undefined ? fallback : hit.slice(name.length + 3);
};
const num = (name, fallback) => {
  const v = opt(name, undefined);
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`--${name} expects a number, got "${v}"`);
  return n;
};

let CONFIG;
try {
  const rarity = opt('rarity', undefined);
  CONFIG = {
    budget: num('budget', 0),
    credits: num('credits', Infinity),
    minVolume: num('min-volume', 10),
    minProfit: num('min-profit', 1),
    candidates: num('candidates', 120),
    top: num('top', 30),
    platform: opt('platform', 'pc'),
    outDir: path.resolve(ROOT, opt('out', 'reports')),
    rarities: rarity ? new Set(rarity.toLowerCase().split(',').map(s => s.trim())) : null
  };
  for (const r of CONFIG.rarities ?? []) {
    if (!RARITY_NUM[r]) throw new Error(`--rarity does not know "${r}" (common, uncommon, rare, legendary)`);
  }
} catch (err) {
  // Flag parsing runs at module scope, so report it here rather than as a raw stack.
  console.error(`[flips] ${err.message}`);
  process.exit(1);
}

const HEADERS = {
  Accept: 'application/json',
  Language: 'en',
  Platform: CONFIG.platform,
  'User-Agent': 'warframe-trader-mod-flips/1.0'
};

let lastRequest = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** One rate-limited GET, retrying 429s and transient 5xx with backoff. */
async function getJson(url) {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastRequest);
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();

    let res;
    try {
      res = await fetch(url, { headers: HEADERS });
    } catch (err) {
      if (attempt === MAX_RETRIES) throw err;
      await sleep(1000 * 2 ** attempt);
      continue;
    }

    if (res.ok) return res.json();
    if (res.status === 404) return null;
    if (res.status !== 429 && res.status < 500) throw new Error(`HTTP ${res.status} for ${url}`);
    if (attempt === MAX_RETRIES) throw new Error(`HTTP ${res.status} for ${url} after ${MAX_RETRIES} retries`);

    const retryAfter = Number(res.headers.get('retry-after'));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt);
  }
  throw new Error(`unreachable: ${url}`);
}

/** Every tradable, rankable mod that warframe.market also knows by name. */
async function buildUniverse() {
  const market = await getJson(`${V2}/items`);
  const slugByName = new Map();
  for (const it of market?.data ?? []) {
    const name = it.i18n?.en?.name;
    if (name) slugByName.set(name.toLowerCase(), it.slug);
  }
  if (!slugByName.size) throw new Error('warframe.market item list came back empty');

  const Items = require('@wfcd/items');
  const mods = [];
  for (const m of new Items()) {
    if (m.category !== 'Mods' || !m.tradable || !(m.fusionLimit > 0)) continue;
    const rarity = String(m.rarity ?? '').toLowerCase();
    if (!RARITY_NUM[rarity]) continue;
    if (CONFIG.rarities && !CONFIG.rarities.has(rarity)) continue;
    const slug = slugByName.get(m.name.toLowerCase());
    if (!slug) continue;
    mods.push({ name: m.name, slug, rarity, maxRank: m.fusionLimit, antique: /antique/i.test(m.uniqueName ?? '') });
  }
  return { mods, marketItems: slugByName.size };
}

/** Lowest live online sell price at rank 0 and at max rank. */
async function livePrices(mod) {
  const json = await getJson(`${V2}/orders/item/${mod.slug}`);
  const sells = (json?.data ?? []).filter(
    o => o.type === 'sell' && o.visible !== false && (o.user?.status === 'ingame' || o.user?.status === 'online')
  );
  const at = rank => sells.filter(o => (o.rank ?? 0) === rank).map(o => o.platinum).sort((a, b) => a - b);
  const r0 = at(0);
  const maxed = at(mod.maxRank);
  if (!r0.length || !maxed.length) return null;
  return { buy: r0[0], ask: maxed[0], r0Sellers: r0.length, maxSellers: maxed.length };
}

/**
 * Volume-weighted median of closed trades, with wash trades thrown out.
 *
 * warframe.market's history contains buckets like "median 99,999p, volume 50"
 * — Ammo Drum has one, and a weighted MEAN turns its real 9p into 89,324p.
 * A median alone does not save you when the bogus bucket carries most of the
 * volume, so prices more than 5x the lowest live asking price are dropped
 * first; the live order book is the honest anchor.
 */
export function robustMedian(buckets, anchor) {
  const rows = (buckets ?? [])
    .map(b => ({ price: b.median || b.avg_price || 0, volume: b.volume || 0 }))
    .filter(r => r.price > 0 && r.volume > 0 && (!anchor || r.price <= anchor * 5));
  if (!rows.length) return { price: null, volume: 0 };
  rows.sort((a, b) => a.price - b.price);
  const total = rows.reduce((s, r) => s + r.volume, 0);
  let acc = 0;
  for (const r of rows) {
    acc += r.volume;
    if (acc >= total / 2) return { price: Math.round(r.price), volume: total };
  }
  return { price: Math.round(rows[rows.length - 1].price), volume: total };
}

/** What maxed copies actually sold for over 90 days, and how many. */
async function realisedPrices(mod) {
  const json = await getJson(`${V1}/items/${mod.slug}/statistics`);
  const d90 = json?.payload?.statistics_closed?.['90days'] ?? [];
  const bucket = rank => d90.filter(x => (x.mod_rank ?? 0) === rank);
  const maxed = robustMedian(bucket(mod.maxRank), mod.ask);
  const r0 = robustMedian(bucket(0), mod.buy);
  return {
    maxVolume90: maxed.volume,
    maxMedian90: maxed.price,
    r0Volume90: r0.volume,
    r0Median90: r0.price
  };
}

const table = rows => {
  const head =
    '| Mod | Rarity | Buy r0 | Sells maxed | Profit | Endo | Credits | Plat/1k endo | Credits/plat | Sold/90d |\n' +
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|';
  const body = rows.map(r =>
    `| ${r.name} | ${r.rarity} | ${r.buyNow}p | ${r.sellsFor}p | +${r.profit}p |` +
    ` ${r.endo.toLocaleString('en-US')} | ${r.credits.toLocaleString('en-US')} |` +
    ` ${r.platPer1kEndo} | ${(r.creditsPerPlat ?? 0).toLocaleString('en-US')} | ${r.maxVolume90} |`
  );
  return [head, ...body].join('\n');
};

/** Greedy allocation of Endo and Credits, best plat-per-Endo first. */
function planBudget(rows, budget, creditBudget) {
  let left = budget;
  let creditsLeft = creditBudget;
  const plan = [];
  const creditBlocked = [];
  for (const r of rows) {
    // One flip per live rank-0 seller at most; you cannot buy copies nobody is selling.
    const count = Math.min(Math.floor(left / r.endo), Math.floor(creditsLeft / r.credits), r.r0Sellers);
    if (count < 1) {
      // Worth flagging when it is credits, not Endo, that stopped a good flip.
      if (left >= r.endo && creditsLeft < r.credits) creditBlocked.push(r);
      continue;
    }
    plan.push({
      ...r, count,
      endoSpent: count * r.endo,
      creditsSpent: count * r.credits,
      platGain: count * r.profit,
      platCost: count * r.buyNow
    });
    left -= count * r.endo;
    creditsLeft -= count * r.credits;
  }
  return { plan, endoLeft: left, creditsLeft, creditBlocked };
}

const main = async () => {
  const { mods, marketItems } = await buildUniverse();
  console.log(`[flips] ${marketItems} market items, ${mods.length} tradable rankable mods to price`);
  console.log(`[flips] ~${Math.ceil((mods.length * MIN_INTERVAL_MS) / 1000)}s for the price pass`);

  const priced = [];
  const failed = [];
  for (const [i, mod] of mods.entries()) {
    try {
      const live = await livePrices(mod);
      if (live) {
        priced.push({
          ...mod,
          ...live,
          endo: fusionCost(mod.rarity, mod.maxRank, mod.antique),
          credits: creditCost(mod.rarity, mod.maxRank, mod.antique)
        });
      }
    } catch (err) {
      failed.push(mod.slug);
      console.warn(`[flips] ${mod.slug} failed: ${err.message}`);
    }
    if ((i + 1) % 200 === 0 || i + 1 === mods.length) {
      console.log(`[flips] ${i + 1}/${mods.length} priced, ${priced.length} listed at both ranks`);
    }
  }

  // Carry the best asking-price spreads into the volume check, which is the slow part.
  // Ranking purely by spread-per-Endo would bury every legendary mod (40,920 Endo
  // each), so half the slots go to the biggest absolute spreads as well.
  const spreads = priced.filter(r => r.ask > r.buy);
  const half = Math.ceil(CONFIG.candidates / 2);
  const perEndo = [...spreads].sort((a, b) => (b.ask - b.buy) / b.endo - (a.ask - a.buy) / a.endo).slice(0, half);
  const absolute = [...spreads].sort((a, b) => b.ask - b.buy - (a.ask - a.buy)).slice(0, half);
  const picked = new Set();
  const shortlist = [...perEndo, ...absolute].filter(r => !picked.has(r.slug) && picked.add(r.slug));
  console.log(`[flips] volume-checking ${shortlist.length} candidates`);

  const checked = [];
  for (const [i, mod] of shortlist.entries()) {
    try {
      const real = await realisedPrices(mod);
      // Realised profit: what maxed copies sell for, minus what a rank-0 copy costs today.
      const sellsFor = real.maxMedian90;
      if (sellsFor == null) continue;
      const profit = sellsFor - mod.buy;
      checked.push({
        ...mod,
        ...real,
        buyNow: mod.buy,
        sellsFor,
        profit,
        platPer1kEndo: +(profit / (mod.endo / 1000)).toFixed(1),
        creditsPerPlat: profit > 0 ? Math.round(mod.credits / profit) : null
      });
    } catch (err) {
      failed.push(mod.slug);
      console.warn(`[flips] stats for ${mod.slug} failed: ${err.message}`);
    }
    if ((i + 1) % 40 === 0 || i + 1 === shortlist.length) console.log(`[flips] ${i + 1}/${shortlist.length} checked`);
  }

  const viable = checked
    .filter(r => r.maxVolume90 >= CONFIG.minVolume && r.profit >= CONFIG.minProfit)
    .sort((a, b) => b.platPer1kEndo - a.platPer1kEndo);
  const scannedAt = new Date().toISOString();

  fs.mkdirSync(CONFIG.outDir, { recursive: true });
  const jsonPath = path.join(CONFIG.outDir, 'mod-flips.json');
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({
      scannedAt,
      platform: CONFIG.platform,
      filters: { minVolume: CONFIG.minVolume, minProfit: CONFIG.minProfit, candidates: CONFIG.candidates, rarities: [...(CONFIG.rarities ?? [])] },
      modsPriced: mods.length,
      listedAtBothRanks: priced.length,
      volumeChecked: checked.length,
      failed,
      flips: viable
    })
  );

  let budgetMd = '';
  if (CONFIG.budget > 0) {
    const { plan, endoLeft, creditsLeft, creditBlocked } = planBudget(viable, CONFIG.budget, CONFIG.credits);
    const gain = plan.reduce((s, p) => s + p.platGain, 0);
    const spend = plan.reduce((s, p) => s + p.platCost, 0);
    const creditsUsed = plan.reduce((s, p) => s + p.creditsSpent, 0);
    const haveCredits = Number.isFinite(CONFIG.credits);
    budgetMd =
      `\n## What ${CONFIG.budget.toLocaleString('en-US')} Endo` +
      (haveCredits ? ` and ${CONFIG.credits.toLocaleString('en-US')} credits` : '') +
      ` funds\n\n` +
      `Best plat-per-Endo first, capped by how many rank-0 copies are actually listed.\n\n` +
      `| Mod | Copies | Endo | Credits | Plat out | Plat back |\n|---|---:|---:|---:|---:|---:|\n` +
      plan.map(p =>
        `| ${p.name} | ${p.count} | ${p.endoSpent.toLocaleString('en-US')} | ${p.creditsSpent.toLocaleString('en-US')} | ${p.platCost}p | +${p.platGain}p |`
      ).join('\n') +
      `\n\n**${spend}p spent, ${gain}p profit**, using ${(CONFIG.budget - endoLeft).toLocaleString('en-US')} Endo ` +
      `and ${creditsUsed.toLocaleString('en-US')} credits ` +
      `(${endoLeft.toLocaleString('en-US')} Endo` +
      (haveCredits ? ` and ${creditsLeft.toLocaleString('en-US')} credits` : '') +
      ` left over). Each flip is two trades.\n` +
      (creditBlocked.length
        ? `\nShort on credits, not Endo, for: ` +
          creditBlocked.slice(0, 8).map(r => `${r.name} (${r.credits.toLocaleString('en-US')})`).join(', ') + '\n'
        : '');
  }

  const mdPath = path.join(CONFIG.outDir, 'mod-flips.md');
  fs.writeFileSync(
    mdPath,
    `# Mod rank-up flips on warframe.market\n\n` +
      `Priced ${mods.length} tradable rankable mods on ${CONFIG.platform} at ${scannedAt}; ` +
      `${priced.length} were listed at both rank 0 and max rank, ${checked.length} were volume-checked, ` +
      `**${viable.length}** clear ${CONFIG.minVolume}+ maxed sales in 90 days.\n\n` +
      `"Sells maxed" is the volume-weighted median of closed trades over 90 days, not the lowest asking price — ` +
      `a lone optimistic listing is not a market. Fusion costs Endo AND credits, each \`base x (2^rank - 1)\` ` +
      `— maxing any legendary mod is 40,920 Endo and 1,976,436 credits.\n` +
      budgetMd +
      `\n## Best plat per 1,000 Endo\n\n${table(viable.slice(0, CONFIG.top))}\n\n` +
      `## Cheapest in credits per platinum earned\n\n` +
      `${table([...viable].sort((a, b) => (a.creditsPerPlat ?? Infinity) - (b.creditsPerPlat ?? Infinity)).slice(0, CONFIG.top))}\n\n` +
      `## Biggest profit per flip\n\n${table([...viable].sort((a, b) => b.profit - a.profit).slice(0, CONFIG.top))}\n` +
      (failed.length ? `\n## Failed to scan\n\n${failed.join(', ')}\n` : '')
  );

  if (!viable.length) {
    console.log('[flips] nothing cleared the volume and profit filters');
    return;
  }
  console.log(`\n[flips] ${viable.length} flips worth doing\n`);
  console.log(table(viable.slice(0, CONFIG.top)));
  console.log(`\n[flips] wrote ${path.relative(ROOT, jsonPath)} and ${path.relative(ROOT, mdPath)}`);
};

// Only scan when run as a script; importing this file (tests) just gets fusionCost.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error(`[flips] ${err.message}`);
    process.exitCode = 1;
  });
}
