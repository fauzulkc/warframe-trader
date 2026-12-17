// Finds the cheapest Endo per platinum among riven auctions on warframe.market.
//
// A riven's dissolve value ignores its stats and disposition entirely — only the
// Mastery Rank requirement, the mod rank and the reroll ("cycle") count matter:
//
//   Endo = 100 * (MR requirement - 8) + floor(22.5 * 2^modRank) + 200 * rerolls - 7
//
// (wiki.warframe.com/w/Riven_Mods). So heavily cycled junk-stat rivens nobody
// wants for their roll are the cheapest bulk Endo in the game, and this ranks
// every live listing by Endo per platinum.
//
// Riven auctions only exist on the v1 API, and it demands a weapon filter per
// query, so one pass is ~500 sequential requests (~4 min at the rate limit).
//
// Run with `npm run endo-rivens`. Writes reports/endo-rivens.{json,md}.
//
//   npm run endo-rivens -- --min-rolls=30 --max-plat=50 --online --top=40
//   npm run endo-rivens -- --weapon=vectis        (one weapon, quick check)
//
// Flags:
//   --min-rolls=N   only auctions with at least N rerolls (default 20)
//   --max-plat=N    ignore anything above N platinum (default no cap)
//   --min-endo=N    ignore listings worth less than N Endo (default 0)
//   --online        only sellers currently online/ingame (tradeable right now)
//   --top=N         rows printed and written to the markdown report (default 25)
//   --json-top=N    listings kept in the JSON report (default 1000, 0 for all)
//   --weapon=slug   scan a single weapon instead of all of them
//   --platform=pc   pc | ps4 | xbox | switch (default pc)
//   --out=dir       report directory (default reports/)
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const V1 = 'https://api.warframe.market/v1';
const V2 = 'https://api.warframe.market/v2';
const MIN_INTERVAL_MS = 450; // ~2.2 req/s, same safety margin as electron/market/client.ts
const MAX_RETRIES = 5;

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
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
  CONFIG = {
    minRolls: num('min-rolls', 20),
    maxPlat: num('max-plat', Infinity),
    minEndo: num('min-endo', 0),
    onlineOnly: flag('online'),
    top: num('top', 25),
    jsonTop: num('json-top', 1000),
    weapon: opt('weapon', undefined),
    platform: opt('platform', 'pc'),
    outDir: path.resolve(ROOT, opt('out', 'reports'))
  };
} catch (err) {
  // Flag parsing runs at module scope, so report it here rather than as a raw stack.
  console.error(`[endo] ${err.message}`);
  process.exit(1);
}

const HEADERS = {
  Accept: 'application/json',
  Language: 'en',
  Platform: CONFIG.platform,
  'User-Agent': 'warframe-trader-endo-scan/1.0'
};

/** Endo returned by dissolving a riven. Stats and disposition do not affect it. */
export const rivenEndo = ({ masteryRank, modRank, rerolls }) =>
  100 * Math.max(0, (masteryRank ?? 8) - 8) +
  Math.floor(22.5 * 2 ** (modRank ?? 0)) +
  200 * (rerolls ?? 0) -
  7;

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

async function fetchWeapons() {
  const json = await getJson(`${V2}/riven/weapons`);
  const rows = json?.data ?? [];
  if (!rows.length) throw new Error('riven weapon list came back empty');
  return rows
    .map(w => ({ slug: w.slug, name: w.i18n?.en?.name ?? w.slug, group: w.group }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Direct-sell auctions for one weapon, already filtered and priced in Endo. */
async function scanWeapon(weapon) {
  const url =
    `${V1}/auctions/search?type=riven&weapon_url_name=${encodeURIComponent(weapon.slug)}` +
    `&re_rolls_min=${CONFIG.minRolls}&buyout_policy=direct&sort_by=price_asc`;
  const auctions = (await getJson(url))?.payload?.auctions ?? [];

  const found = [];
  for (const a of auctions) {
    const plat = a.buyout_price;
    // Bid-only auctions have no fixed price to compare, and closed or hidden ones cannot be bought.
    if (!plat || plat <= 0 || !a.is_direct_sell || a.closed || a.visible === false) continue;
    if (plat > CONFIG.maxPlat) continue;

    const status = a.owner?.status ?? 'offline';
    if (CONFIG.onlineOnly && status !== 'online' && status !== 'ingame') continue;

    const it = a.item ?? {};
    const endo = rivenEndo({ masteryRank: it.mastery_level, modRank: it.mod_rank, rerolls: it.re_rolls });
    if (endo < CONFIG.minEndo) continue;

    found.push({
      weapon: weapon.name,
      weaponSlug: weapon.slug,
      group: weapon.group,
      rivenName: it.name,
      plat,
      endo,
      endoPerPlat: Math.round(endo / plat),
      rerolls: it.re_rolls ?? 0,
      modRank: it.mod_rank ?? 0,
      masteryRank: it.mastery_level ?? 8,
      polarity: it.polarity,
      attributes: (it.attributes ?? []).map(x => ({ stat: x.url_name, value: x.value, positive: x.positive })),
      seller: a.owner?.ingame_name,
      sellerStatus: status,
      sellerLastSeen: a.owner?.last_seen,
      listedAt: a.created,
      auctionUrl: `https://warframe.market/auction/${a.id}`
    });
  }
  return found;
}

const live = r => r.sellerStatus === 'online' || r.sellerStatus === 'ingame';
const byValue = (a, b) => b.endoPerPlat - a.endoPerPlat || b.endo - a.endo || a.plat - b.plat;

const table = rows => {
  const head =
    '| Riven | Plat | Rolls | Rank | MR | Endo | Endo/plat | Seller | Link |\n' +
    '|---|---:|---:|---:|---:|---:|---:|---|---|';
  const body = rows.map(r =>
    `| ${r.weapon} ${r.rivenName ?? ''} | ${r.plat} | ${r.rerolls} | r${r.modRank} | ${r.masteryRank} |` +
    ` ${r.endo.toLocaleString('en-US')} | ${r.endoPerPlat.toLocaleString('en-US')} |` +
    ` ${r.seller ?? '?'} (${r.sellerStatus}) | [auction](${r.auctionUrl}) |`
  );
  return [head, ...body].join('\n');
};

const main = async () => {
  const weapons = CONFIG.weapon
    ? (await fetchWeapons()).filter(w => w.slug === CONFIG.weapon)
    : await fetchWeapons();
  if (!weapons.length) throw new Error(`no riven weapon matches --weapon=${CONFIG.weapon}`);

  const scope = `${CONFIG.minRolls}+ rolls` +
    (CONFIG.maxPlat === Infinity ? '' : `, <=${CONFIG.maxPlat}p`) +
    (CONFIG.minEndo ? `, >=${CONFIG.minEndo} endo` : '') +
    (CONFIG.onlineOnly ? ', online sellers only' : '');
  console.log(`[endo] ${weapons.length} riven weapons on ${CONFIG.platform} (${scope})`);
  console.log(`[endo] ~${Math.ceil((weapons.length * MIN_INTERVAL_MS) / 1000)}s at the API rate limit`);

  const results = [];
  const failed = [];
  for (const [i, weapon] of weapons.entries()) {
    try {
      results.push(...(await scanWeapon(weapon)));
    } catch (err) {
      failed.push(weapon.slug);
      console.warn(`[endo] ${weapon.slug} failed: ${err.message}`);
    }
    if ((i + 1) % 50 === 0 || i + 1 === weapons.length) {
      console.log(`[endo] ${i + 1}/${weapons.length} weapons, ${results.length} listings`);
    }
  }

  results.sort(byValue);
  const liveRows = results.filter(live);
  const scannedAt = new Date().toISOString();

  fs.mkdirSync(CONFIG.outDir, { recursive: true });
  const jsonPath = path.join(CONFIG.outDir, 'endo-rivens.json');
  // The whole market is ~18k listings / ~18 MB, so the report keeps the best slice by default.
  const kept = CONFIG.jsonTop > 0 ? results.slice(0, CONFIG.jsonTop) : results;
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({
      scannedAt,
      platform: CONFIG.platform,
      filters: { minRolls: CONFIG.minRolls, maxPlat: CONFIG.maxPlat, minEndo: CONFIG.minEndo, onlineOnly: CONFIG.onlineOnly, weapon: CONFIG.weapon },
      weaponsScanned: weapons.length,
      failedWeapons: failed,
      totalListings: results.length,
      liveListings: liveRows.length,
      keptListings: kept.length,
      listings: kept
    })
  );

  const mdPath = path.join(CONFIG.outDir, 'endo-rivens.md');
  fs.writeFileSync(
    mdPath,
    `# Cheapest Endo on warframe.market\n\n` +
      `Scanned ${weapons.length} riven weapons on ${CONFIG.platform} at ${scannedAt} (${scope}).\n` +
      `**${results.length}** matching listings, **${liveRows.length}** from sellers who were online.\n\n` +
      `Dissolve value: \`100 x (MR - 8) + floor(22.5 x 2^rank) + 200 x rerolls - 7\`. ` +
      `Stats and disposition do not affect it; trading tax is a flat 8,000 credits.\n\n` +
      `## Best Endo per platinum\n\n${table(results.slice(0, CONFIG.top))}\n\n` +
      `## Best from sellers who were online\n\n${table(liveRows.slice(0, CONFIG.top))}\n` +
      (failed.length ? `\n## Weapons that failed to scan\n\n${failed.join(', ')}\n` : '')
  );

  if (!results.length) {
    console.log('[endo] no listings matched those filters');
    return;
  }

  const best = results[0];
  console.log(`\n[endo] ${results.length} listings, ${liveRows.length} with the seller online`);
  console.log(
    `[endo] best: ${best.weapon} ${best.rivenName ?? ''} — ${best.endo.toLocaleString('en-US')} endo for ${best.plat}p ` +
      `(${best.endoPerPlat.toLocaleString('en-US')} endo/plat) ${best.auctionUrl}`
  );
  console.log(`\n${table((CONFIG.onlineOnly ? results : liveRows.length ? liveRows : results).slice(0, CONFIG.top))}`);
  console.log(`\n[endo] wrote ${path.relative(ROOT, jsonPath)} and ${path.relative(ROOT, mdPath)}`);
};

// Only scan when run as a script; importing this file (tests) just gets rivenEndo.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error(`[endo] ${err.message}`);
    process.exitCode = 1;
  });
}
