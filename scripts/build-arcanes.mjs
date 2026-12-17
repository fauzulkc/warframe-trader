// Generates electron/data/arcanes.json: the arcane facts the advisor needs,
// pulled from @wfcd/items so effect text and rank counts are data rather than
// something hand-typed into meta.ts and left to rot.
//
// What stays curated in meta.ts is judgement only — which arcanes are worth a
// slot, and how much. Everything checkable lives here.
//
// Run with `npm run arcanes` after bumping @wfcd/items.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const Items = require('@wfcd/items');

/** "Primary Arcane" -> "primary". Anything else is not a slot we advise on. */
const SLOT_OF = {
  'Primary Arcane': 'primary',
  'Secondary Arcane': 'secondary',
  'Melee Arcane': 'melee',
  'Warframe Arcane': 'warframe'
};
const MAX_DROPS = 4;

/**
 * Effect text as the game writes it, minus the markup.
 *
 * DE colour-codes damage types inline (`<DT_FREEZE_COLOR>Cold`), and splits
 * the condition from the effect with a newline. Both are noise in a table.
 */
const clean = (text) =>
  String(text ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\\n|\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The stat lines for one rank, joined.
 *
 * Some arcanes repeat a clause across entries — Primary Merciless carries
 * "+30% Reload Speed" both as part of its first line and again on its own —
 * so a plain join prints it twice. Anything already contained in a line kept
 * earlier is dropped.
 */
const statsAt = (item, rank) => {
  const level = item.levelStats?.[rank];
  if (!level || !Array.isArray(level.stats)) return undefined;
  const parts = [];
  for (const raw of level.stats) {
    const text = clean(raw);
    if (!text || parts.some(p => p.includes(text))) continue;
    // A new line may itself subsume one already kept, so drop those.
    for (let i = parts.length - 1; i >= 0; i--) if (text.includes(parts[i])) parts.splice(i, 1);
    parts.push(text);
  }
  return parts.join(' ') || undefined;
};

const out = [];
for (const item of new Items({ category: ['Arcanes'] })) {
  const slot = SLOT_OF[item.type];
  if (!slot || !item.name) continue;
  // levelStats is one entry per rank including rank 0, so the cap is one less.
  const maxRank = Array.isArray(item.levelStats) && item.levelStats.length > 1 ? item.levelStats.length - 1 : 0;
  if (!maxRank) continue;

  const drops = [...(item.drops ?? [])]
    .sort((a, b) => (b.chance || 0) - (a.chance || 0))
    .slice(0, MAX_DROPS)
    .map(d => ({ location: d.location, chance: d.chance }));

  out.push({
    name: item.name,
    uniqueName: item.uniqueName,
    slot,
    rarity: item.rarity,
    maxRank,
    // What the arcane does at full rank, and at the rank an unfused copy sits
    // at — the pair is the argument for ranking it.
    effect: statsAt(item, maxRank),
    effectAtZero: statsAt(item, 0),
    drops: drops.length ? drops : undefined
  });
}

out.sort((a, b) => a.name.localeCompare(b.name));

// Fail loudly rather than shipping a thin file.
//
// Everything above is a filter over the @wfcd/items catalogue, keyed on the
// category name and on levelStats having more than one entry. If a later
// release renames the category or reshapes those stats, every item drops out
// and this writes `[]` — and `[]` is valid JSON, so tsc passes, electron-builder
// packages it, check:release is happy, and the first sign of trouble is a user
// opening the advisor to an empty arcane table.
//
// The floor is well under the 120 this finds today but far above what a partial
// reshape would leave, so losing most of the catalogue trips it too.
const FLOOR = 100;
if (out.length < FLOOR) {
  throw new Error(
    `[arcanes] Only ${out.length} arcanes built, expected at least ${FLOOR}. ` +
      `@wfcd/items has probably renamed the Arcanes category or reshaped levelStats; ` +
      `electron/data/arcanes.json left unchanged.`
  );
}

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'electron', 'data', 'arcanes.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(out, null, 1));
console.log(`[arcanes] Wrote ${out.length} arcanes to ${target}`);
