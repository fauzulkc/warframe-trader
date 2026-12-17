// Foundry planner: what each masterable item is made of, what the account
// already holds toward it, and where to farm the rest.
//
// Pure functions over two inputs:
//   - RecipeData, built offline by scripts/build-recipes.mjs from @wfcd/items
//   - VaultHoldings, read from the AlecaFrame snapshot (blueprints, built
//     parts, resources, owned gear, affinity, the foundry queue)
// Both are keyed by the game's own item paths, so nothing is matched by name.
import type { VaultHoldings, VaultRelic } from './aleca';

// --- recipe data (the shape scripts/build-recipes.mjs writes) ----------------

export interface RecipeComponent {
  id: string;
  count: number;
}

export interface RecipeItem {
  name: string;
  category: string;
  type?: string;
  image?: string;
  mr?: number;
  isPrime?: boolean;
  vaulted?: boolean;
  credits?: number;
  bpCost?: number;
  /** Seconds. */
  buildTime?: number;
  wiki?: string;
  components: RecipeComponent[];
}

export interface DropRow {
  where: string;
  kind: 'relic' | 'node' | 'other';
  /** Percent per run (Intact, for relics). */
  chance: number;
  /** Relics only: percent when cracked Radiant. */
  radiant?: number;
  rarity?: string;
}

export interface RecipePart {
  name: string;
  kind: 'blueprint' | 'part' | 'resource' | 'item';
  image?: string;
  tradable?: boolean;
  ducats?: number;
  /** The game's own "Location:" line, or a Market price. */
  location?: string;
  drops?: DropRow[];
  /** For a frame part ("Rhino Chassis"), the blueprint that builds it. */
  blueprint?: string;
}

export interface RecipeData {
  items: Record<string, RecipeItem>;
  parts: Record<string, RecipePart>;
  /** Blueprint path -> what it builds (an item or a part). */
  blueprints: Record<string, string>;
  vaultedRelics: string[];
}

// --- mastery ----------------------------------------------------------------

const FRAME_LIKE = new Set(['Warframe', 'Companion', 'Archwing', 'Necramech']);
const RANK_40 = /\b(Kuva|Tenet|Coda|Paracesis)\b/;

/** Affinity to reach max rank: 900k for frames and companions, 800k for rank-40 weapons, 450k otherwise. */
export function xpToMaster(name: string, category: string): number {
  if (FRAME_LIKE.has(category)) return 900_000;
  if (RANK_40.test(name)) return 800_000;
  return 450_000;
}

/** Rank from affinity, using the game's curve (rank^2 * 1000, or *500 for weapons). */
export function rankOf(xp: number, category: string): number {
  const per = FRAME_LIKE.has(category) ? 1000 : 500;
  return Math.floor(Math.sqrt(Math.max(0, xp) / per));
}

// --- status of one recipe ---------------------------------------------------

/**
 * have      — enough built copies or resources on hand
 * craft     — the part's blueprint is held; it needs a foundry run first
 * building  — the part's blueprint is in the foundry now
 * short     — some of the resource, not enough
 * missing   — none of it, nothing toward it
 */
export type PartState = 'have' | 'craft' | 'building' | 'short' | 'missing';

export interface PartStatus {
  id: string;
  name: string;
  kind: RecipePart['kind'];
  image?: string;
  need: number;
  have: number;
  state: PartState;
  /** For frame parts: how many of the part's blueprint are held. */
  blueprintHave?: number;
}

/**
 * Where an item stands on the road to mastery, in the order it is worked:
 * mastered, owned and levelling, in the foundry, buildable, nearly, started, not started.
 */
export type ItemStage =
  | 'mastered'
  | 'level'
  | 'claim'
  | 'building'
  | 'buildable'
  | 'craft-parts'
  | 'partial'
  | 'missing';

export interface ItemPlan {
  id: string;
  name: string;
  category: string;
  image?: string;
  mr?: number;
  isPrime: boolean;
  vaulted: boolean;
  wiki?: string;
  stage: ItemStage;
  owned: boolean;
  xp: number;
  xpNeed: number;
  rank: number;
  maxRank: number;
  /** Has affinity but is no longer owned and not maxed — rebuilding finishes the mastery. */
  soldUnmastered: boolean;
  parts: PartStatus[];
  credits: number;
  /** Buildable on parts, but the build costs more credits than the account holds. */
  creditsShort: boolean;
  buildTime: number;
  /** When the item itself is in the foundry. */
  readyAt?: string;
  /** Pieces (parts, blueprints, resources) still to find, a rough "how far". */
  missingCount: number;
  /** Fraction of pieces in hand, 0..1. */
  progress: number;
}

export interface FoundryRow {
  blueprint: string;
  name: string;
  /** The item or part this completes, when it is one the planner knows. */
  builds?: string;
  itemId?: string;
  readyAt: string;
  ready: boolean;
}

export interface Plan {
  items: ItemPlan[];
  foundry: FoundryRow[];
  credits: number;
}

const EMPTY: VaultHoldings = { blueprints: {}, items: {}, gear: {}, xp: {}, foundry: [] };

function countHeld(part: RecipePart | undefined, id: string, h: VaultHoldings): number {
  if (!part) return h.items[id] ?? 0;
  if (part.kind === 'blueprint') return h.blueprints[id] ?? 0;
  if (part.kind === 'item') return h.gear[id] ?? 0;
  return h.items[id] ?? 0;
}

function partStatus(
  c: RecipeComponent,
  data: RecipeData,
  h: VaultHoldings,
  inFoundry: Map<string, number>,
  blueprintOf: Map<string, string>
): PartStatus {
  const part = data.parts[c.id];
  const have = countHeld(part, c.id, h);
  const base: PartStatus = {
    id: c.id,
    name: part?.name ?? c.id.split('/').pop() ?? c.id,
    kind: part?.kind ?? 'resource',
    image: part?.image,
    need: c.count,
    have,
    state: 'missing'
  };
  if (have >= c.count) return { ...base, state: 'have' };
  if (part?.kind === 'resource') return { ...base, state: have > 0 ? 'short' : 'missing' };
  // A weapon eaten by another recipe (Bronco Prime for Akbronco Prime) may be building itself.
  if (part?.kind === 'item') {
    const bp = blueprintOf.get(c.id);
    const building = bp ? inFoundry.get(bp) ?? 0 : 0;
    // One copy building covers one copy needed; Akbronco Prime wants two.
    if (building > 0) return { ...base, state: have + building >= c.count ? 'building' : 'short' };
  }
  if (part?.blueprint) {
    const bp = h.blueprints[part.blueprint] ?? 0;
    base.blueprintHave = bp;
    if (inFoundry.has(part.blueprint)) return { ...base, state: 'building' };
    if (bp + have >= c.count) return { ...base, state: 'craft' };
  }
  return { ...base, state: have > 0 ? 'short' : 'missing' };
}

function displayNameOfBlueprint(bp: string, data: RecipeData): { name: string; builds?: string; itemId?: string } {
  const target = data.blueprints[bp];
  if (target && data.items[target]) return { name: data.items[target].name, builds: data.items[target].name, itemId: target };
  if (target && data.parts[target]) return { name: data.parts[target].name, builds: data.parts[target].name };
  // Forma and research items: make the path readable.
  const tail = (bp.split('/').pop() ?? bp)
    .replace(/Blueprint$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return { name: tail || bp };
}

/** Every masterable item with a recipe, staged against what the account holds. */
export function buildPlan(
  data: RecipeData,
  holdings: VaultHoldings | undefined,
  opts: {
    credits?: number;
    now?: Date;
    /**
     * Owned gear from the vault. Items with no foundry recipe (Kuva and Tenet
     * weapons, quest rewards, Market-only gear) still need levelling, so they
     * join the plan as recipe-less rows.
     */
    gear?: { uniqueName: string; name: string; category: string; xp: number; xpToMaster: number; isPrime?: boolean; masteryReq?: number }[];
  } = {}
): Plan {
  const h = holdings ?? EMPTY;
  const now = opts.now ?? new Date();
  const credits = opts.credits ?? 0;

  const inFoundry = new Map<string, number>();
  for (const f of h.foundry) inFoundry.set(f.blueprint, (inFoundry.get(f.blueprint) ?? 0) + 1);
  const foundry: FoundryRow[] = h.foundry
    .map(f => ({ ...f, ...displayNameOfBlueprint(f.blueprint, data), ready: new Date(f.readyAt) <= now }))
    .sort((a, b) => a.readyAt.localeCompare(b.readyAt));
  const foundryByItem = new Map(foundry.filter(f => f.itemId).map(f => [f.itemId!, f]));
  const blueprintOf = new Map<string, string>();
  for (const [bp, target] of Object.entries(data.blueprints)) if (data.items[target]) blueprintOf.set(target, bp);

  const items: ItemPlan[] = [];
  for (const [id, item] of Object.entries(data.items)) {
    const xp = h.xp[id] ?? 0;
    const xpNeed = xpToMaster(item.name, item.category);
    const owned = (h.gear[id] ?? 0) > 0;
    const parts = item.components.map(c => partStatus(c, data, h, inFoundry, blueprintOf));
    const pending = foundryByItem.get(id);

    let stage: ItemStage;
    if (xp >= xpNeed) stage = 'mastered';
    else if (owned) stage = 'level';
    else if (pending) stage = pending.ready ? 'claim' : 'building';
    else if (parts.every(p => p.state === 'have')) stage = 'buildable';
    else if (parts.every(p => p.state === 'have' || p.state === 'craft' || p.state === 'building')) stage = 'craft-parts';
    // Started means a blueprint or part in hand; a stack of Ferrite is not a start on anything.
    else if (parts.some(p => p.kind !== 'resource' && (p.have > 0 || p.state === 'craft' || p.state === 'building'))) stage = 'partial';
    else stage = 'missing';

    // Resources count as one piece each; a 5,000-Ferrite line is not 5,000 pieces.
    const done = parts.filter(p => p.state === 'have' || p.state === 'craft' || p.state === 'building').length;
    const maxRank = FRAME_LIKE.has(item.category) ? 30 : RANK_40.test(item.name) ? 40 : 30;
    items.push({
      id,
      name: item.name,
      category: item.category,
      image: item.image,
      mr: item.mr,
      isPrime: Boolean(item.isPrime),
      vaulted: Boolean(item.vaulted),
      wiki: item.wiki,
      stage,
      owned,
      xp,
      xpNeed,
      rank: Math.min(maxRank, rankOf(xp, item.category)),
      maxRank,
      soldUnmastered: !owned && xp > 0 && xp < xpNeed,
      parts,
      credits: item.credits ?? 0,
      creditsShort: (item.credits ?? 0) > credits,
      buildTime: item.buildTime ?? 0,
      readyAt: pending?.readyAt,
      missingCount: parts.length - done,
      progress: parts.length ? done / parts.length : 0
    });
  }
  for (const g of opts.gear ?? []) {
    if (data.items[g.uniqueName]) continue;
    const xp = Math.max(g.xp, h.xp[g.uniqueName] ?? 0);
    const maxRank = FRAME_LIKE.has(g.category) ? 30 : RANK_40.test(g.name) ? 40 : 30;
    items.push({
      id: g.uniqueName,
      name: g.name,
      category: g.category,
      mr: g.masteryReq || undefined,
      isPrime: Boolean(g.isPrime),
      vaulted: false,
      stage: xp >= g.xpToMaster ? 'mastered' : 'level',
      owned: true,
      xp,
      xpNeed: g.xpToMaster,
      rank: Math.min(maxRank, rankOf(xp, g.category)),
      maxRank,
      soldUnmastered: false,
      parts: [],
      credits: 0,
      creditsShort: false,
      buildTime: 0,
      missingCount: 0,
      progress: 1
    });
  }
  return { items, foundry, credits };
}

// --- where to farm ------------------------------------------------------------

export interface SourceRow {
  where: string;
  kind: DropRow['kind'] | 'location' | 'tip';
  chance?: number;
  radiant?: number;
  rarity?: string;
  /** Average runs for one drop: 100 / chance. */
  avgRuns?: number;
  /** Runs for a 90% chance of at least one drop. */
  runs90?: number;
  /** Relics: copies of this relic the account holds (all refinements). */
  relicsOwned?: number;
  vaulted?: boolean;
}

/** Runs for a `target` chance of at least one success at `chancePct` per run. */
export function runsFor(chancePct: number, target = 0.9): number {
  const p = Math.min(1, Math.max(0, chancePct / 100));
  if (p <= 0) return Infinity;
  if (p >= 1) return 1;
  return Math.ceil(Math.log(1 - target) / Math.log(1 - p));
}

/**
 * Where the common foundry resources are best farmed, and roughly how many
 * come from one ~10-minute run with no boosters. The game's own data only
 * lists planets; these are the nodes players settle on. Rough by design.
 */
export const RESOURCE_TIPS: Record<string, { best?: string; perRun?: number; note?: string }> = {
  Ferrite: { perRun: 600 },
  Rubedo: { perRun: 300 },
  'Alloy Plate': { perRun: 600 },
  Salvage: { perRun: 600 },
  'Nano Spores': { perRun: 800 },
  'Polymer Bundle': { best: 'Uranus — Ophelia (Survival)', perRun: 500 },
  Plastids: { best: 'Uranus — Ophelia (Survival)', perRun: 300 },
  Circuits: { best: 'Ceres — Gabii (Survival, Dark Sector)', perRun: 300 },
  'Orokin Cell': { best: 'Saturn — Helene (Defense) or Ceres — Gabii (Survival)', perRun: 10 },
  'Neural Sensors': { best: 'Jupiter — Io (Defense)', perRun: 6 },
  Neurodes: { perRun: 8 },
  Morphics: { perRun: 8 },
  'Control Module': { perRun: 8 },
  Gallium: { best: 'Uranus — Ophelia (Survival)', perRun: 6 },
  'Argon Crystal': { best: 'Void — Ani (Survival)', perRun: 3, note: 'Decays: half the stack is lost each day, so farm it just before building.' },
  Tellurium: { best: 'Uranus — Ophelia (Survival)', perRun: 2 },
  Cryotic: { best: 'Pluto — Hieracon (Excavation)', perRun: 300 },
  Kuva: { best: 'Kuva Fortress — Taveuni (Survival) or Kuva Floods', perRun: 1000 },
  Oxium: { best: 'Corpus missions with Oxium Ospreys (Jupiter)', perRun: 60 },
  'Nitain Extract': { note: 'Nightwave Cred Offerings and Sabotage caches; not a mission drop.' },
  Forma: { note: 'Build from a Forma Blueprint (common relic reward, Nightwave, daily login) or buy in the Market.' }
};

/** Every known source for a part or resource, best first, with how many runs it usually takes. */
export function sourcesFor(partId: string, data: RecipeData, relics: VaultRelic[] = []): SourceRow[] {
  const part = data.parts[partId];
  if (!part) return [];
  const vaulted = new Set(data.vaultedRelics);
  const ownedRelic = new Map(relics.map(r => [r.name, r.total]));
  const out: SourceRow[] = [];

  const tip = RESOURCE_TIPS[part.name];
  if (tip?.best) out.push({ where: tip.best, kind: 'tip' });
  if (part.location) out.push({ where: part.location, kind: 'location' });

  for (const d of part.drops ?? []) {
    const row: SourceRow = {
      where: d.where,
      kind: d.kind,
      chance: d.chance,
      radiant: d.radiant,
      rarity: d.rarity,
      avgRuns: d.chance > 0 ? Math.round((100 / d.chance) * 10) / 10 : undefined,
      runs90: runsFor(d.chance)
    };
    if (d.kind === 'relic') {
      row.relicsOwned = ownedRelic.get(d.where) ?? 0;
      row.vaulted = vaulted.has(d.where);
    }
    out.push(row);
  }
  // Relics in hand first, then farmable ones, then vaulted ones only tradeable for.
  const weight = (r: SourceRow) =>
    r.kind === 'tip' ? 0 : r.kind === 'location' ? 1 : r.kind === 'relic' ? ((r.relicsOwned ?? 0) > 0 ? 2 : r.vaulted ? 5 : 3) : 3;
  return out.sort((a, b) => weight(a) - weight(b) || (b.chance ?? 0) - (a.chance ?? 0));
}

// --- reverse lookup: what is this resource or part for -----------------------

export interface UsageRow {
  itemId: string;
  name: string;
  category: string;
  stage: ItemStage;
  need: number;
}

/** Every item whose recipe uses this part or resource. */
export function usedBy(partId: string, plan: Plan): UsageRow[] {
  const out: UsageRow[] = [];
  for (const item of plan.items) {
    const p = item.parts.find(x => x.id === partId);
    if (p) out.push({ itemId: item.id, name: item.name, category: item.category, stage: item.stage, need: p.need });
  }
  return out.sort((a, b) => STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] || a.name.localeCompare(b.name));
}

export const STAGE_ORDER: Record<ItemStage, number> = {
  claim: 0,
  buildable: 1,
  'craft-parts': 2,
  building: 3,
  partial: 4,
  level: 5,
  missing: 6,
  mastered: 7
};

/** Stages where the item still needs pieces before it can be built. */
export const NEEDS_FARMING: ItemStage[] = ['buildable', 'craft-parts', 'partial', 'missing'];

// --- the farm list: shortfalls across many targets, grouped by place ---------

export interface Shortfall {
  partId: string;
  name: string;
  kind: RecipePart['kind'];
  image?: string;
  need: number;
  have: number;
  short: number;
  /** Items in the target list this piece is for. */
  forItems: string[];
  /** Rough runs to cover the gap (resources with a per-run estimate, or 90% for a drop). */
  runs?: number;
}

export interface FarmStop {
  place: string;
  /** 'best' is the node players settle on for a resource (RESOURCE_TIPS). */
  kind: 'best' | 'planet' | 'node' | 'relic' | 'other' | 'market' | 'foundry';
  needs: Shortfall[];
  /** Relics: copies held. */
  relicsOwned?: number;
  vaulted?: boolean;
}

export interface FarmRoute {
  shortfalls: Shortfall[];
  stops: FarmStop[];
  /** Pieces with no known source in the data. */
  unknown: Shortfall[];
}

/** "Venus, Ceres, and the Kuva Fortress" -> ["Venus", "Ceres", "Kuva Fortress"]. */
export function splitPlaces(location: string): string[] {
  return location
    .split(/,\s*(?:and\s+)?|\s+and\s+/)
    .map(s => s.replace(/^the\s+/i, '').trim())
    .filter(Boolean);
}

/** "Venus/Fossa (Assassination)" -> "Venus — Fossa (Assassination)"; bounty rotations are dropped. */
function placeOfNode(where: string): string {
  return where.replace(/,\s*Rotation\s+\w+$/i, '').replace('/', ' — ');
}

/**
 * Everything the targets still need, netted against holdings once (a stack of
 * Orokin Cells is only spent once, however many recipes want it), then grouped
 * by where to go, so the place that covers the most gaps comes first.
 */
export function farmRoute(
  targets: ItemPlan[],
  data: RecipeData,
  holdings: VaultHoldings | undefined,
  relics: VaultRelic[] = []
): FarmRoute {
  const h = holdings ?? EMPTY;
  const need = new Map<string, { need: number; forItems: Set<string> }>();
  for (const item of targets) {
    for (const p of item.parts) {
      // A part whose blueprint is held or building is covered by a foundry run, not a farm.
      if (p.state === 'have' || p.state === 'craft' || p.state === 'building') {
        if (data.parts[p.id]?.kind !== 'resource') continue;
      }
      const row = need.get(p.id) ?? { need: 0, forItems: new Set<string>() };
      row.need += p.need;
      row.forItems.add(item.name);
      need.set(p.id, row);
    }
  }

  // Weapons a recipe eats count the copies already building.
  const building = new Map<string, number>();
  for (const f of h.foundry) {
    const target = data.blueprints[f.blueprint];
    if (target) building.set(target, (building.get(target) ?? 0) + 1);
  }

  const shortfalls: Shortfall[] = [];
  for (const [id, row] of need) {
    const part = data.parts[id];
    const have = countHeld(part, id, h) + (part?.kind === 'item' ? building.get(id) ?? 0 : 0);
    const short = row.need - have;
    if (short <= 0) continue;
    const tip = part ? RESOURCE_TIPS[part.name] : undefined;
    const best = part?.drops?.[0];
    shortfalls.push({
      partId: id,
      name: part?.name ?? id,
      kind: part?.kind ?? 'resource',
      image: part?.image,
      need: row.need,
      have,
      short,
      forItems: [...row.forItems].sort(),
      runs:
        part?.kind === 'resource'
          ? tip?.perRun
            ? Math.ceil(short / tip.perRun)
            : undefined
          : best
            ? runsFor(best.chance) * short
            : undefined
    });
  }
  shortfalls.sort((a, b) => b.forItems.length - a.forItems.length || a.name.localeCompare(b.name));

  const vaulted = new Set(data.vaultedRelics);
  const ownedRelic = new Map(relics.map(r => [r.name, r.total]));
  const stops = new Map<string, FarmStop>();
  const addStop = (place: string, kind: FarmStop['kind'], s: Shortfall, extra: Partial<FarmStop> = {}) => {
    const key = `${kind}:${place}`;
    const stop = stops.get(key) ?? { place, kind, needs: [], ...extra };
    if (!stop.needs.some(n => n.partId === s.partId)) stop.needs.push(s);
    stops.set(key, stop);
  };
  const unknown: Shortfall[] = [];

  for (const s of shortfalls) {
    const part = data.parts[s.partId];
    if (part?.kind === 'item') {
      // Not a drop: it is another item to build first, with its own recipe.
      addStop('Foundry', 'foundry', s);
      continue;
    }
    let placed = false;
    const tip = part ? RESOURCE_TIPS[part.name] : undefined;
    if (tip?.best) {
      addStop(tip.best, 'best', s);
      placed = true;
    }
    if (part?.location) {
      if (/^Market/.test(part.location)) addStop('Market', 'market', s);
      else for (const place of splitPlaces(part.location)) addStop(place, PLANETS.has(place) ? 'planet' : 'other', s);
      placed = true;
    }
    // Resources with a planet list need no node-by-node table; parts do.
    if (part?.kind !== 'resource' || !part.location) {
      for (const d of (part?.drops ?? []).slice(0, 4)) {
        if (d.kind === 'relic') {
          addStop(d.where, 'relic', s, { relicsOwned: ownedRelic.get(d.where) ?? 0, vaulted: vaulted.has(d.where) });
        } else {
          addStop(d.kind === 'node' ? placeOfNode(d.where) : d.where, d.kind === 'node' ? 'node' : 'other', s);
        }
        placed = true;
      }
    }
    if (!placed) unknown.push(s);
  }

  // A stop that fills more gaps is worth more of the evening. Relics you hold
  // are free to crack; vaulted relics you do not hold are a trade, not a farm.
  const score = (s: FarmStop) =>
    s.needs.length * 10 +
    (s.kind === 'best' ? 8 : 0) +
    (s.kind === 'relic' ? ((s.relicsOwned ?? 0) > 0 ? 5 : s.vaulted ? -20 : 0) : 0);
  return {
    shortfalls,
    stops: [...stops.values()].sort((a, b) => score(b) - score(a) || a.place.localeCompare(b.place)),
    unknown
  };
}

export const PLANETS = new Set([
  'Mercury', 'Venus', 'Earth', 'Lua', 'Mars', 'Phobos', 'Deimos', 'Ceres', 'Jupiter', 'Europa',
  'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Eris', 'Eris Mortem', 'Sedna', 'Void', 'Kuva Fortress', 'Zariman'
]);
