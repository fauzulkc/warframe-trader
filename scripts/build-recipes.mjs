// Generates electron/data/recipes.json: every masterable item's foundry recipe,
// and where each part and resource in those recipes comes from.
//
// Two halves, keyed by the game's own item paths (the same paths the
// AlecaFrame snapshot stores, so owned counts line up without name matching):
//   items  — masterable item -> blueprint, parts, resources, credits, build time
//   parts  — part or resource -> display name, kind, drop table / location text
// plus `blueprints`, which maps a blueprint path back to what it builds, so a
// row in the foundry queue can be named and tied to its item.
//
// Run with `npm run recipes` after bumping @wfcd/items. `npm run build` runs it.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const Items = require('@wfcd/items');

const MAX_DROPS = 8;
const MAX_RELICS = 10;

const all = [...new Items()];
const byPath = new Map(all.map(i => [i.uniqueName, i]));
// The package does not export its data folder, so read the files beside its entry point.
const dataDir = path.join(path.dirname(require.resolve('@wfcd/items')), 'data', 'json');
const readData = file => JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf-8'));
const componentsJson = readData('Components.json');
const componentByPath = new Map(componentsJson.map(c => [c.uniqueName, c]));

const CATEGORY = {
  Warframes: 'Warframe',
  Primary: 'Primary',
  Secondary: 'Secondary',
  Melee: 'Melee',
  Archwing: 'Archwing',
  'Arch-Gun': 'Arch-Gun',
  'Arch-Melee': 'Arch-Melee',
  Sentinels: 'Companion',
  Pets: 'Companion',
  Misc: 'Other'
};

/** "Venus/Fossa (Assassination)" -> node; "Axi A17 Relic (Radiant)" -> relic; anything else -> other. */
function classifyDrop(location) {
  const relic = /^(Lith|Meso|Neo|Axi|Requiem)\s+\S+\s+Relic(?:\s+\((\w+)\))?$/.exec(location);
  if (relic) {
    return { kind: 'relic', relic: location.replace(/\s+Relic.*$/, ''), refinement: relic[2] ?? 'Intact' };
  }
  if (/^[A-Z][\w' -]+\/[^/]+/.test(location)) return { kind: 'node' };
  return { kind: 'other' };
}

/**
 * Drop table for a part, smallest useful shape.
 * Relics are folded to one row each with the Intact and Radiant chance, since
 * that pair is what decides whether to crack it as-is or refine first.
 */
function slimDrops(drops) {
  if (!Array.isArray(drops) || !drops.length) return undefined;
  const relics = new Map();
  const other = [];
  for (const d of drops) {
    if (!d?.location || !(d.chance > 0)) continue;
    // PvP rewards are not anyone's farm.
    if (/\(Conclave\)/.test(d.location)) continue;
    const c = classifyDrop(d.location);
    if (c.kind === 'relic') {
      const row = relics.get(c.relic) ?? { where: c.relic, kind: 'relic', chance: 0, radiant: 0, rarity: d.rarity };
      if (c.refinement === 'Intact') {
        row.chance = d.chance;
        row.rarity = d.rarity;
      }
      if (c.refinement === 'Radiant') row.radiant = d.chance;
      relics.set(c.relic, row);
    } else {
      other.push({ where: d.location, kind: c.kind, chance: d.chance, rarity: d.rarity });
    }
  }
  const relicRows = [...relics.values()]
    .map(r => ({ ...r, chance: r.chance || r.radiant }))
    .sort((a, b) => b.chance - a.chance)
    .slice(0, MAX_RELICS);
  other.sort((a, b) => b.chance - a.chance);
  // Many enemies share one rate; the same location twice is noise.
  const seen = new Set();
  const otherRows = other.filter(r => (seen.has(r.where) ? false : (seen.add(r.where), true))).slice(0, MAX_DROPS);
  const out = [...otherRows, ...relicRows];
  return out.length ? out : undefined;
}

/** The "Location: ..." line the game's own description gives most resources. */
function locationOf(description) {
  const m = /Location:\s*([^\n]+)/i.exec(description ?? '');
  return m ? m[1].trim().replace(/\.$/, '') : undefined;
}

/** Where a resource with no location line and no drop table comes from, by its kind. */
function inferLocation(name, uniqueName) {
  if (/Alloy$/.test(name) || /AlloyA?B?Item$/.test(uniqueName)) return 'Refined from mined ore at the open-world hubs (Cetus, Fortuna, Necralisk)';
  if (/\/Gems\//.test(uniqueName)) return 'Mining in the open worlds (Plains of Eidolon, Orb Vallis, Cambion Drift)';
  if (/\/Fish\//.test(uniqueName)) return 'Cut from fish caught in the open worlds';
  if (/\/Plants\//.test(uniqueName)) return 'Gathered from plants in the open worlds';
  if (/\/ClanTech\//.test(uniqueName)) return 'Clan Dojo research — replicate the blueprint in the Dojo lab';
  if (/InfestedMicroplanet\/Resources\/Mechs\//.test(uniqueName)) return 'Deimos — Cambion Drift Isolation Vaults and the Necraloid';
  return undefined;
}

const parts = {};
const blueprints = {};
const items = {};

function partName(c, parent) {
  if (!c?.name) return undefined;
  if (c.name === 'Blueprint') return `${parent.name} Blueprint`;
  // Component rows carry a bare "Barrel"; the full name needs the parent.
  return c.name.startsWith(parent.name) ? c.name : `${parent.name} ${c.name}`;
}

function addPart(compPath, parent) {
  if (parts[compPath]) return;
  const asItem = byPath.get(compPath);
  const asComponent = componentByPath.get(compPath);

  // Another masterable weapon or frame used as an ingredient (Akbronco Prime eats two Bronco Primes).
  if (asItem && asItem.masterable) {
    parts[compPath] = { name: asItem.name, kind: 'item', image: asItem.imageName };
    return;
  }
  const isBlueprint = /Blueprint$/.test(compPath);
  if ((asComponent && compPath.includes('/Recipes/')) || isBlueprint) {
    const row = {
      name: partName(asComponent ?? asItem ?? { name: 'Blueprint' }, parent) ?? compPath.split('/').pop(),
      kind: isBlueprint ? 'blueprint' : 'part',
      image: (asComponent ?? asItem)?.imageName,
      tradable: (asComponent ?? asItem)?.tradable || undefined,
      ducats: asComponent?.primeSellingPrice || undefined,
      drops: slimDrops((asComponent ?? asItem)?.drops)
    };
    if (!row.drops) row.location = inferLocation(row.name, compPath);
    // A frame's "Chassis" is built from its own blueprint; the drop is that blueprint.
    if (/Component$/.test(compPath)) {
      const bp = compPath.replace(/Component$/, 'Blueprint');
      row.blueprint = bp;
      blueprints[bp] = compPath;
    }
    parts[compPath] = row;
    return;
  }
  // Resources, Forma, Orokin Cells and the like.
  const res = asItem ?? asComponent;
  const name = res?.name ?? compPath.split('/').pop();
  const location = locationOf(res?.description);
  let drops = slimDrops(res?.drops);
  // With a planet list to go on, only the few best extra sources are worth showing.
  if (location && drops) drops = drops.slice(0, 3);
  parts[compPath] = {
    name,
    kind: 'resource',
    image: res?.imageName,
    tradable: res?.tradable || undefined,
    location: location ?? (drops ? undefined : inferLocation(name, compPath)),
    drops
  };
}

for (const item of all) {
  if (!item?.masterable || !Array.isArray(item.components) || !item.components.length) continue;
  if (!item.uniqueName || !item.name) continue;
  // The recipe lists Bronco Prime twice for Akbronco Prime; fold repeats into a count.
  const counts = new Map();
  for (const c of item.components) {
    if (!c?.uniqueName) continue;
    counts.set(c.uniqueName, (counts.get(c.uniqueName) ?? 0) + (c.itemCount || 1));
    addPart(c.uniqueName, item);
  }
  const components = [...counts].map(([id, count]) => ({ id, count }));
  for (const { id } of components) {
    if (/Blueprint$/.test(id) && parts[id]?.kind === 'blueprint') blueprints[id] = item.uniqueName;
  }
  items[item.uniqueName] = {
    name: item.name,
    category: CATEGORY[item.category] ?? item.category,
    type: item.type,
    image: item.imageName,
    mr: item.masteryReq || undefined,
    isPrime: item.isPrime || undefined,
    vaulted: item.vaulted || undefined,
    credits: item.buildPrice || undefined,
    // The Market sells the main blueprint for credits on many items.
    bpCost: item.bpCost || undefined,
    buildTime: item.buildTime || undefined,
    wiki: item.wikiaUrl,
    components
  };
}

// A main blueprint with no drop table is usually a Market purchase.
for (const item of Object.values(items)) {
  if (!item.bpCost) continue;
  for (const { id } of item.components) {
    const p = parts[id];
    if (p?.kind === 'blueprint' && !p.drops && !p.location) p.location = `Market — ${item.bpCost.toLocaleString('en-US')} credits`;
  }
}

// Relics no longer in the drop tables cannot be farmed, only traded for.
const relics = readData('Relics.json');
const vaultedRelics = [
  ...new Set(
    relics
      .filter(r => r.vaulted && /\sIntact$/.test(r.name))
      .map(r => r.name.replace(/\s+Relic\s+Intact$|\s+Intact$/, '').replace(/\s+Relic$/, ''))
  )
].sort();

// Floors sized just under today's output (694 items, 1772 parts, 1065
// blueprints, 804 vaulted relics, Dec 2026). If @wfcd/items renames a category
// or reshapes the paths filtered on above, this script would otherwise write a
// thin file and exit 0, and the Foundry Planner would ship showing nothing.
// Checked before the write, so a trip leaves the existing recipes.json alone.
// RECIPES_FLOOR_SCALE lets a test force a trip without editing this file.
const scale = Number(process.env.RECIPES_FLOOR_SCALE) || 1;
const FLOORS = { items: 600, parts: 1500, blueprints: 900, vaultedRelics: 500 };
const counts = {
  items: Object.keys(items).length,
  parts: Object.keys(parts).length,
  blueprints: Object.keys(blueprints).length,
  vaultedRelics: vaultedRelics.length
};
const thin = Object.entries(FLOORS).filter(([k, floor]) => counts[k] < floor * scale);
// A canary the planner's own tests rely on: Rhino with its blueprint-built parts.
const rhino = items['/Lotus/Powersuits/Rhino/Rhino'];
if (!rhino || !rhino.components.some(c => parts[c.id]?.blueprint)) thin.push(['Rhino recipe', 'present with blueprint-built parts']);
if (thin.length) {
  throw new Error(
    `[recipes] Refusing to write a thin recipes.json — ${thin
      .map(([k, floor]) => `${k}: ${counts[k] ?? 'missing'} (floor ${typeof floor === 'number' ? floor * scale : floor})`)
      .join(', ')}. @wfcd/items may have changed shape; the existing file is left as it was.`
  );
}

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'electron', 'data', 'recipes.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify({ items, parts, blueprints, vaultedRelics }));
console.log(
  `[recipes] ${Object.keys(items).length} items, ${Object.keys(parts).length} parts, ` +
    `${vaultedRelics.length} vaulted relics (${(fs.statSync(target).size / 1e6).toFixed(2)} MB) -> ${target}`
);
