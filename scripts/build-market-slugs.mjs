// Generates electron/data/market_slugs.json: our normalized item names mapped to
// the official warframe.market slugs, so price lookups never guess a URL.
// Fetches https://api.warframe.market/v2/items ONCE per run (one request).
// Run with `npm run market-slugs` after `npm run catalog`, or when new items ship.
//   --from <file>  reuse a saved /v2/items response instead of fetching
//   --report       print hit rates and every unresolved name
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '..', 'electron', 'data');
const args = process.argv.slice(2);
const fromFile = args.includes('--from') ? args[args.indexOf('--from') + 1] : null;
const report = args.includes('--report');

// Must stay in sync with normalizeKey in electron/market/market_slugs.ts
export const normalizeKey = (s) => s
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/^inv_/, '')
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

// Same skip list the OCR catalog uses when it indexes Prime parts.
const RESOURCE_COMPONENTS = new Set(['Orokin Cell', 'Argon Crystal', 'Tellurium', 'Nitain Extract', 'Morphics', 'Control Module', 'Gallium', 'Forma']);
const RELIC = /^(Lith|Meso|Neo|Axi|Requiem)\s+([A-Za-z0-9]+)/i;

async function loadMarketItems() {
  if (fromFile) return JSON.parse(fs.readFileSync(fromFile, 'utf8')).data;
  const res = await fetch('https://api.warframe.market/v2/items', {
    headers: { Accept: 'application/json', Language: 'en', Platform: 'pc', 'User-Agent': 'WarframeTraderCompanion/1.0' }
  });
  if (!res.ok) throw new Error(`warframe.market /v2/items returned HTTP ${res.status}`);
  return (await res.json()).data;
}

const market = await loadMarketItems();
const catalog = JSON.parse(fs.readFileSync(path.join(dataDir, 'catalog.json'), 'utf8'));

const slugs = new Set(market.map(m => m.slug));
const byName = new Map(); // normalized English name -> slug
const byGameRef = new Map();
for (const m of market) {
  const en = m.i18n?.en?.name;
  if (en) byName.set(normalizeKey(en), m.slug);
  if (m.gameRef) byGameRef.set(m.gameRef, m.slug);
}

// Names the app queries, tagged by kind for the report.
const queries = new Map(); // display name -> { kind, uniqueName?, alt? }
const want = (name, kind, uniqueName, alt) => { if (!queries.has(name)) queries.set(name, { kind, uniqueName, alt }); };
const catalogNames = new Set(catalog.map(i => i?.name));
for (const item of catalog) {
  if (!item?.name) continue;
  const relic = (item.category === 'Relics' || item.type === 'Relic') && item.name.match(RELIC);
  if (relic) { if (item.tradable) want(`${relic[1]} ${relic[2]} Relic`, 'relic'); continue; }
  if (item.name.includes('Prime') && Array.isArray(item.components) && item.components.length) {
    want(`${item.name} Set`, 'set', item.uniqueName);
    for (const comp of item.components) {
      if (!comp.name || RESOURCE_COMPONENTS.has(comp.name)) continue;
      const full = comp.name.includes(item.name) ? comp.name : `${item.name} ${comp.name}`;
      // Akimbo sets list the single weapon as a part ("Akbronco Prime Bronco Prime");
      // it only trades as that weapon's set.
      const alt = catalogNames.has(comp.name) && comp.name.endsWith('Prime') ? `${comp.name} Set` : undefined;
      want(full, 'part', undefined, alt);
      want(`${full} Blueprint`, 'part', undefined, alt);
    }
  }
  if (item.tradable) want(item.name, item.category === 'Mods' ? 'mod' : item.category === 'Arcanes' ? 'arcane' : 'item', item.uniqueName);
}

/** Candidate normalized names to try, most specific first. */
function candidates(key) {
  const out = [key];
  // Prime parts: Warframe parts trade as "<Part> Blueprint", weapon parts without it,
  // and the app also indexes "<Set> Blueprint Blueprint". Limited to Prime names so a
  // blueprint never resolves to the built item.
  if (key.includes('_prime_')) {
    const bp = key.match(/^(.*)_blueprint$/);
    out.push(bp ? bp[1] : `${key}_blueprint`);
  }
  if (/_prime$/.test(key)) out.push(`${key}_set`);
  // Relic refinements share the Intact relic's listing ("Vanguard C1 Radiant").
  const relic = key.match(/^((?:lith|meso|neo|axi|requiem|vanguard)_[a-z0-9]+)_(?:intact|exceptional|flawless|radiant)$/);
  if (relic) out.push(`${relic[1]}_relic`);
  return out;
}

const lookup = (key) => byName.get(key) ?? (slugs.has(key) ? key : null);

function resolve(name, { kind, uniqueName, alt } = {}) {
  for (const c of candidates(normalizeKey(name))) {
    const hit = lookup(c);
    if (hit) return hit;
  }
  if (uniqueName && byGameRef.has(uniqueName)) return byGameRef.get(uniqueName);
  if (alt) return lookup(normalizeKey(alt));
  // Tradable catalog items that only ever trade as their blueprint (clan-research lenses).
  if (kind === 'item') return lookup(`${normalizeKey(name)}_blueprint`);
  return null;
}

// The pre-lookup heuristic from electron/market/client.ts, for the before/after report.
function legacyToMarketSlug(rawSlug) {
  let s = rawSlug.replace(/^inv_/, '').toLowerCase().trim();
  if (/(?:chassis|neuroptics|systems|harness|wings|barrel|receiver|stock|blade|handle|guard|hilt|grip|string|limbs|link|stars|ornament|carapace|cerebrum)_blueprint$/i.test(s)) s = s.replace(/_blueprint$/, '');
  if (s.endsWith('_prime')) s = `${s}_set`;
  return s;
}

const aliases = {};
const unresolved = [];
const stats = {};
for (const [name, q] of queries) {
  const { kind } = q;
  const st = (stats[kind] ??= { total: 0, before: 0, after: 0 });
  st.total++;
  if (slugs.has(legacyToMarketSlug(name.toLowerCase().replace(/[^a-z0-9]+/g, '_')))) st.before++;
  const slug = resolve(name, q);
  if (slug) {
    st.after++;
    const key = normalizeKey(name);
    if (key !== slug) aliases[key] = slug;
  } else unresolved.push(`${kind}: ${name}`);
}
// Every market name also resolves when it differs from its slug (e.g. "&" or diacritics).
for (const [key, slug] of byName) if (key !== slug && !(key in aliases)) aliases[key] = slug;

const sorted = Object.fromEntries(Object.entries(aliases).sort(([a], [b]) => a.localeCompare(b)));
const target = path.join(dataDir, 'market_slugs.json');
fs.writeFileSync(target, JSON.stringify({
  generatedAt: new Date().toISOString(),
  slugs: [...slugs].sort(),
  aliases: sorted,
  unlisted: unresolved.map(u => u.slice(u.indexOf(': ') + 2)).sort()
}));

const pct = (a, b) => `${((100 * a) / Math.max(b, 1)).toFixed(1)}%`;
const total = Object.values(stats).reduce((acc, s) => ({ total: acc.total + s.total, before: acc.before + s.before, after: acc.after + s.after }), { total: 0, before: 0, after: 0 });
console.log(`[market-slugs] ${slugs.size} market items, ${Object.keys(sorted).length} aliases -> ${target}`);
console.log(`[market-slugs] resolved ${total.after}/${total.total} (${pct(total.after, total.total)}), legacy heuristic ${pct(total.before, total.total)}`);
if (report) {
  for (const [kind, s] of Object.entries(stats)) console.log(`  ${kind.padEnd(7)} ${String(s.total).padStart(5)}  before ${pct(s.before, s.total).padStart(6)}  after ${pct(s.after, s.total).padStart(6)}`);
  console.log(`unresolved (${unresolved.length}):\n  ${unresolved.join('\n  ')}`);
}
