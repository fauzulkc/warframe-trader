// Generates electron/data/catalog.json: a slim, offline copy of @wfcd/items
// holding only the fields the OCR matcher, set evaluator and bot read.
// Run with `npm run catalog` after bumping @wfcd/items, then `npm run
// market-slugs`: new items have no warframe.market slug until that runs, and
// tests/market_slugs.test.ts fails on the gap. `npm run build` does not do it.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const Items = require('@wfcd/items');

const SKIP_CATEGORIES = new Set(['Node', 'Quests', 'Enemy', 'Fish', 'Glyphs', 'Sigils', 'Skins']);
// Crafting/resource entries are only useful to the matcher when they can be traded.
const TRADABLE_ONLY = new Set(['Components', 'Misc', 'Resources', 'Gear']);
const MAX_DROPS = 12;
const KEEP_TAGS = new Set(['Zaw', 'Kitgun']);

const slimDrops = (drops) =>
  Array.isArray(drops) && drops.length
    ? [...drops].sort((a, b) => (b.chance || 0) - (a.chance || 0)).slice(0, MAX_DROPS).map(d => ({ location: d.location, type: d.type, rarity: d.rarity, chance: d.chance }))
    : undefined;

const out = [];
for (const item of new Items()) {
  if (!item || !item.name || SKIP_CATEGORIES.has(item.category) || item.type === 'Node') continue;
  if (TRADABLE_ONLY.has(item.category) && !item.tradable) continue;
  const isRelic = item.category === 'Relics' || item.type === 'Relic';
  // Refinement variants share the same tradable identity as the Intact relic.
  if (isRelic && /\s(Exceptional|Flawless|Radiant)$/.test(item.name)) continue;
  const slim = {
    uniqueName: item.uniqueName,
    name: item.name,
    category: item.category,
    type: item.type,
    imageName: item.imageName,
    ducats: item.ducats || undefined,
    vaulted: item.vaulted || undefined,
    masteryReq: item.masteryReq || undefined,
    tradable: item.tradable,
    isPrime: item.isPrime || undefined,
    wikiaUrl: item.wikiaUrl,
    // Weapon stats for the bot's weapon intel replies
    disposition: item.disposition,
    // Riven disposition multiplier (e.g. 1.2) — scales every riven stat range
    omegaAttenuation: item.omegaAttenuation,
    criticalChance: item.criticalChance,
    criticalMultiplier: item.criticalMultiplier,
    procChance: item.procChance,
    // Mods/arcanes trade per rank; warframe.market lists rank 0 and max rank separately.
    maxRank: Array.isArray(item.levelStats) && item.levelStats.length > 1
      ? item.levelStats.length - 1
      : item.fusionLimit || undefined,
    attacks: Array.isArray(item.attacks) && item.attacks.length
      ? [{ crit_chance: item.attacks[0].crit_chance, crit_mult: item.attacks[0].crit_mult, status_chance: item.attacks[0].status_chance }]
      : undefined,
    tags: Array.isArray(item.tags) ? item.tags.filter(t => KEEP_TAGS.has(t)) : undefined,
    // Relic drop tables list every mission node; nothing reads them.
    drops: isRelic ? undefined : slimDrops(item.drops),
    components: Array.isArray(item.components) && item.name.includes('Prime')
      ? item.components.map(c => ({
          name: c.name,
          itemCount: c.itemCount,
          imageName: c.imageName,
          ducats: c.ducats || undefined,
          drops: slimDrops(c.drops)
        }))
      : undefined
  };
  if (slim.tags && !slim.tags.length) delete slim.tags;
  out.push(slim);
}

// Beginner/intermediate variants share a name with the real mod (Serration R3, R5, R10);
// keep the one with the highest max rank, which is the one players trade.
const byName = new Map();
for (const item of out) {
  // Only ranked items: other categories legitimately reuse names.
  const key = item.maxRank ? `${item.category}:${item.name}` : item.uniqueName;
  const prev = byName.get(key);
  if (!prev || (item.maxRank ?? 0) > (prev.maxRank ?? 0)) byName.set(key, item);
}
out.length = 0;
out.push(...byName.values());

// Fail loudly rather than shipping a thin catalogue.
//
// catalog.json is the file the most code reads — the OCR matcher, Explore, the
// browse index and the price lookups all resolve names through it. An empty or
// gutted one is still valid JSON, so tsc passes, electron-builder packages it
// and check:release is happy; the app then installs cleanly and silently finds
// nothing, which is far worse than a failed build.
//
// Checking here, before the write, keeps the last good catalogue in place when
// a build trips instead of replacing it with the thin one.
//
// ~4708 items today. The floor leaves room for DE retiring a batch of items
// without nagging, but not for the dedupe or a category rename eating the file.
const FLOOR = 4000;
if (out.length < FLOOR) {
  throw new Error(
    `[catalog] Only ${out.length} items built, expected at least ${FLOOR}. ` +
      `@wfcd/items has probably renamed a category, or the name dedupe above is ` +
      `collapsing too much; electron/data/catalog.json left unchanged.`
  );
}

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'electron', 'data', 'catalog.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(out));
console.log(`[catalog] Wrote ${out.length} items (${(fs.statSync(target).size / 1e6).toFixed(2)} MB) to ${target}`);
