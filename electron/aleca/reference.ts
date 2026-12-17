// Turns Warframe's internal item paths into names, ducat values, relic drop
// tables and set membership.
//
// Two sources, layered:
//   1. electron/data/catalog.json — bundled with the app, always available.
//   2. AlecaFrame's cachedData/json — the full game item dump it downloads.
//      Richer: it carries every relic refinement variant, the complete relic
//      reward tables with warframe.market url names, and the mods the slim
//      bundled catalog drops. Optional; the resolver degrades without it.
import fs from 'fs';
import path from 'path';
import { cachedJsonDir } from './paths';
import { CURRENT_PRIME_ACCESS_SET } from './meta';
import { loadCatalogItems } from '../ocr/catalog_data';
import type { CatalogItem } from '../ocr/catalog';
import type { RelicReward } from '../../shared/aleca';

export type RelicTier = 'Lith' | 'Meso' | 'Neo' | 'Axi' | 'Requiem' | 'Other';

export interface RelicTable {
  /** Base identity without refinement, e.g. "Lith V5". */
  name: string;
  tier: RelicTier;
  /** Intact uniqueName — the canonical key for the relic. */
  uniqueName: string;
  rewards: RelicReward[];
  vaulted: boolean;
}

export interface ResolvedItem {
  name: string;
  category?: string;
  type?: string;
  ducats?: number;
  vaulted?: boolean;
  masteryReq?: number;
  isPrime?: boolean;
  maxRank?: number;
  rarity?: string;
  slug?: string;
  /** "Akstiletto Prime" for "Akstiletto Prime Barrel". */
  setName?: string;
  /** How many the recipe wants. Kronen Prime takes two Blades, not one. */
  itemCount?: number;
}

const REFINEMENTS: Record<string, keyof RelicCounts> = {
  Bronze: 'intact',
  Silver: 'exceptional',
  Gold: 'flawless',
  Platinum: 'radiant'
};

export interface RelicCounts {
  intact: number;
  exceptional: number;
  flawless: number;
  radiant: number;
}

/** Split a relic path into its Intact base path and which refinement it is. */
export function splitRelicPath(uniqueName: string): { base: string; refinement: keyof RelicCounts } | null {
  const m = /^(.*?)(Bronze|Silver|Gold|Platinum)$/.exec(uniqueName);
  if (!m || !uniqueName.includes('/Projections/')) return null;
  return { base: `${m[1]}Bronze`, refinement: REFINEMENTS[m[2]] };
}

export function relicTier(name: string): RelicTier {
  const head = name.split(' ')[0];
  if (head === 'Lith' || head === 'Meso' || head === 'Neo' || head === 'Axi' || head === 'Requiem') return head;
  return 'Other';
}

/** Drop the " Intact" / " Radiant" tail AlecaFrame's relic names carry. */
function stripRefinement(name: string): string {
  return name.replace(/\s+(Intact|Exceptional|Flawless|Radiant)$/, '').trim();
}

/** Derive the parent set from a prime part's full name. */
export function setNameOf(fullName: string): string | undefined {
  const m = /^(.*\bPrime)\b/.exec(fullName);
  if (!m) return undefined;
  const set = m[1];
  return set === fullName ? undefined : set;
}

function readAlecaJson(file: string): any[] | null {
  try {
    const p = path.join(cachedJsonDir(), file);
    if (!fs.existsSync(p)) return null;
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export class Reference {
  private byPath = new Map<string, ResolvedItem>();
  private relicsByPath = new Map<string, RelicTable>();
  /** Lowercased display name -> resolved item, for vaulted/ducat lookups by name. */
  private byName = new Map<string, ResolvedItem>();
  /** The raw catalog row for each prime set, which keeps the full recipe. */
  private catalogSets = new Map<string, CatalogItem>();
  private _usedAlecaData = false;

  constructor() {
    this.loadBundledCatalog();
    this.loadAlecaItemData();
    this.buildRelicTables();
  }

  get usedAlecaData(): boolean {
    return this._usedAlecaData;
  }

  get relicCount(): number {
    return this.relicsByPath.size;
  }

  private put(uniqueName: string, item: ResolvedItem, overwrite = false): void {
    if (!overwrite && this.byPath.has(uniqueName)) {
      // Fill in blanks on an existing entry rather than replacing a better name.
      const prev = this.byPath.get(uniqueName)!;
      if ((!prev.name || prev.name.length < item.name.length) && item.name) prev.name = item.name;
      prev.ducats ??= item.ducats;
      prev.vaulted ??= item.vaulted;
      prev.slug ??= item.slug;
      prev.rarity ??= item.rarity;
      prev.maxRank ??= item.maxRank;
      prev.category ??= item.category;
      prev.type ??= item.type;
      prev.setName ??= item.setName;
      return;
    }
    this.byPath.set(uniqueName, item);
    const key = item.name.toLowerCase();
    if (item.name && !this.byName.has(key)) this.byName.set(key, item);
  }

  private loadBundledCatalog(): void {
    const items = loadCatalogItems() as CatalogItem[];
    for (const c of items) {
      if (!c?.uniqueName) continue;
      this.put(c.uniqueName, {
        name: c.name,
        category: c.category,
        type: c.type,
        ducats: c.ducats,
        vaulted: c.vaulted,
        masteryReq: c.masteryReq,
        isPrime: c.isPrime,
        maxRank: c.maxRank,
        setName: c.setName
      });
      // Prime sets list their components with per-part ducat values; the bundled
      // catalog's own component rows are named just "Barrel"/"Blueprint", so take
      // the set name from here and give parts a usable full name.
      if (Array.isArray(c.components) && c.name) {
        this.catalogSets.set(c.name.toLowerCase(), c);
        for (const comp of c.components) {
          if (!comp?.name) continue;
          const full = comp.name.startsWith(c.name) ? comp.name : `${c.name} ${comp.name}`;
          const key = full.toLowerCase();
          if (!this.byName.has(key)) {
            this.byName.set(key, {
              name: full,
              category: 'Components',
              itemCount: comp.itemCount,
              ducats: comp.ducats,
              vaulted: c.vaulted,
              setName: c.name
            });
          }
        }
      }
    }
  }

  /**
   * Name lookup that tolerates the two naming conventions in play: a relic calls
   * a warframe part "Nyx Prime Systems Blueprint" while the item catalog lists
   * the same thing as "Nyx Prime Systems", and helmets are "Neuroptics" in one
   * and "Helmet" in the other.
   */
  private findByNameVariants(name: string): ResolvedItem | undefined {
    const variants = [
      name,
      name.replace(/\s+Blueprint$/, ''),
      `${name} Blueprint`,
      name.replace(/\bNeuroptics\b/, 'Helmet'),
      name.replace(/\bNeuroptics\b/, 'Helmet').replace(/\s+Blueprint$/, '')
    ];
    for (const v of variants) {
      const hit = this.byName.get(v.toLowerCase());
      if (hit) return hit;
    }
    return undefined;
  }

  /** AlecaFrame's own item dump: full names for every path, including refinements. */
  private loadAlecaItemData(): void {
    const files = ['Relics.json', 'Mods.json', 'Components.json', 'Warframes.json', 'Primary.json', 'Secondary.json', 'Melee.json', 'Arcanes.json', 'Sentinels.json', 'SentinelWeapons.json', 'Misc.json', 'Resources.json', 'Gear.json', 'Pets.json', 'Archwing.json', 'Arch-Gun.json', 'Arch-Melee.json', 'Railjack.json'];
    for (const file of files) {
      const rows = readAlecaJson(file);
      if (!rows) continue;
      this._usedAlecaData = true;
      for (const r of rows) {
        if (!r?.uniqueName || !r?.name) continue;
        this.put(r.uniqueName, {
          name: r.name,
          category: r.category,
          type: r.type,
          ducats: r.ducats,
          vaulted: r.vaulted,
          masteryReq: r.masteryReq,
          isPrime: r.isPrime,
          maxRank: Array.isArray(r.levelStats) && r.levelStats.length > 1 ? r.levelStats.length - 1 : r.fusionLimit,
          rarity: r.rarity,
          slug: r.warframeMarket?.urlName
        });
      }
    }
  }

  /**
   * Relic reward tables. AlecaFrame's Relics.json carries every refinement
   * variant with its own reward chances plus the market url name of each
   * reward, which is exactly what the relic valuation needs.
   */
  private buildRelicTables(): void {
    const rows = readAlecaJson('Relics.json');
    if (!rows) return;
    for (const r of rows) {
      if (!r?.uniqueName || !r?.name || !Array.isArray(r.rewards)) continue;
      // Only index the Intact table: refinement only moves chances between the
      // same rewards, and we model refinement ourselves.
      const split = splitRelicPath(r.uniqueName);
      if (!split || split.refinement !== 'intact') continue;
      const base = stripRefinement(r.name);
      const rewards: RelicReward[] = r.rewards
        .filter((rw: any) => rw?.item?.name)
        .map((rw: any) => {
          const name: string = rw.item.name;
          const byPath = this.byPath.get(rw.item.uniqueName);
          // Ducats are only recorded on the catalog's component rows, which are
          // named differently, so fall back through the naming variants.
          const resolved = byPath?.ducats ? byPath : this.findByNameVariants(name) ?? byPath;
          return {
            name,
            uniqueName: rw.item.uniqueName,
            slug: rw.item.warframeMarket?.urlName,
            rarity: rw.rarity ?? 'Common',
            chance: Number(rw.chance) || 0,
            ducats: resolved?.ducats ?? 0
          } satisfies RelicReward;
        });
      // Give the part paths their proper full names, which the bundled catalog lacks.
      for (const rw of rewards) {
        this.put(rw.uniqueName, {
          name: rw.name,
          category: 'Components',
          ducats: rw.ducats || undefined,
          slug: rw.slug,
          setName: setNameOf(rw.name)
        });
      }
      const flagged = Boolean(this.byPath.get(r.uniqueName)?.vaulted ?? this.byName.get(`${base} intact`.toLowerCase())?.vaulted);
      this.relicsByPath.set(split.base, {
        name: base,
        tier: relicTier(base),
        uniqueName: split.base,
        rewards,
        vaulted: this.dropsACurrentPrimeAccessSet(rewards) ? false : flagged || this.dropsAVaultedSet(rewards)
      });
    }
  }

  resolve(uniqueName: string): ResolvedItem | undefined {
    const direct = this.byPath.get(uniqueName);
    if (direct) return direct;
    const relic = splitRelicPath(uniqueName);
    if (relic) {
      const table = this.relicsByPath.get(relic.base);
      if (table) return { name: table.name, category: 'Relics', vaulted: table.vaulted };
    }
    return undefined;
  }

  byDisplayName(name: string): ResolvedItem | undefined {
    return this.findByNameVariants(name);
  }

  relicTable(baseUniqueName: string): RelicTable | undefined {
    return this.relicsByPath.get(baseUniqueName);
  }

  /**
   * A relic that can drop a part of a vaulted set must itself be vaulted —
   * otherwise the set would still be farmable and would not be vaulted at all.
   *
   * Both data sources lag on this. When Update 45 vaulted Lavos, Cedo and Dual
   * Zoren Prime (2026-12-09), neither @wfcd/items nor AlecaFrame's own dump
   * vaulted the relics carrying their parts, so Meso D9, Lith C15 and Axi D6
   * still read as in rotation and the advisor told you to grow those stacks
   * "before it vaults". Deriving relic status from set status fixes that
   * without a hard-coded list, and corrects the next vaulting too.
   *
   * It only ever adds vaulted, never clears it: a relic whose set has since
   * been unvaulted (any Prime Legends set) keeps whatever the sources say, so
   * the old Mag Prime relics stay vaulted while the new Perita ones do not.
   */
  /**
   * The mirror, and the reason it is not the general rule: a relic that drops a
   * part of a set in Prime Access right now is certainly not vaulted, but a
   * relic dropping any other unvaulted set may well be — every old Mag Prime
   * relic is vaulted while Mag Prime itself is unvaulted through Prime Legends,
   * because new relics replaced the old ones. So this only trusts the narrow,
   * dated list of sets currently on sale.
   */
  private dropsACurrentPrimeAccessSet(rewards: RelicReward[]): boolean {
    return rewards.some(rw => {
      const set = setNameOf(rw.name);
      return set ? CURRENT_PRIME_ACCESS_SET.has(set.toLowerCase()) : false;
    });
  }

  private dropsAVaultedSet(rewards: RelicReward[]): boolean {
    return rewards.some(rw => {
      const set = setNameOf(rw.name);
      return set ? this.isSetVaulted(set) : false;
    });
  }

  /** Is this named set currently vaulted (so relics for it stop dropping)? */
  isSetVaulted(setName: string): boolean {
    return Boolean(this.byName.get(setName.toLowerCase())?.vaulted);
  }

  /**
   * Every prime component that is worth ducats, owned or not — the shopping
   * universe for "what can I buy cheaply and melt". Components are indexed by
   * display name rather than path, because that is the name both the relic
   * tables and the market use.
   */
  ducatParts(): ResolvedItem[] {
    const out: ResolvedItem[] = [];
    // One item can be reachable under more than one key (a relic's name for a
    // part and the catalog's), so the same object can come back twice.
    const seen = new Set<string>();
    for (const item of this.byName.values()) {
      if (item.category !== 'Components' || (item.ducats ?? 0) <= 0) continue;
      const key = item.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }

  /**
   * The tradeable parts a prime set is built from, by set name. Raw resources
   * (Orokin Cells and the like) are excluded: every prime *part* is worth
   * ducats, and nothing else in the recipe is, which makes that the test.
   */
  componentsOf(setName: string): ResolvedItem[] {
    const key = setName.toLowerCase();
    const parts = this.ducatParts().filter(p => (p.setName ?? '').toLowerCase() === key);
    // A warframe part is indexed under both "Lavos Prime Systems" and
    // "Lavos Prime Systems Blueprint" — the catalog's name and the relic's.
    // They are one component, so fold them together. The set's own main
    // blueprint is the exception: strip its suffix and you get the set name.
    const canonical = (name: string) => {
      const stripped = name.replace(/\s+Blueprint$/i, '');
      return (stripped.toLowerCase() === key ? name : stripped).toLowerCase();
    };
    const byPart = new Map<string, ResolvedItem>();
    for (const p of parts) {
      const id = canonical(p.name);
      const seen = byPart.get(id);
      // Prefer the shorter spelling; it is the one the market lists.
      if (!seen || p.name.length < seen.name.length) byPart.set(id, p);
    }
    return [...byPart.values()];
  }

  /**
   * The raw resources a set's recipe wants, as {name, count}. These are the
   * recipe entries that are not tradeable parts, so they carry no ducat value
   * — Orokin Cells, Argon Crystals and the like.
   */
  resourcesOf(setName: string): { name: string; count: number }[] {
    const item = this.catalogSets.get(setName.toLowerCase());
    if (!item?.components) return [];
    return item.components
      .filter(c => c?.name && !c.ducats)
      .map(c => ({ name: c.name, count: c.itemCount ?? 1 }));
  }

  /** Every prime set the catalog knows, for "which sets can I finish" style advice. */
  primeSets(): ResolvedItem[] {
    const out: ResolvedItem[] = [];
    for (const item of this.byPath.values()) {
      if (item.isPrime && (item.category === 'Warframes' || item.category === 'Primary' || item.category === 'Secondary' || item.category === 'Melee')) out.push(item);
    }
    return out;
  }
}

let cached: Reference | null = null;

export function reference(): Reference {
  if (!cached) cached = new Reference();
  return cached;
}

export function resetReference(): void {
  cached = null;
}
