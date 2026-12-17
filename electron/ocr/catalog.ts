import { loadCatalogItems } from './catalog_data';
import { similarity, cleanOcrText } from './fuzzy';
import { getDatabase } from '../db/database';
import type { PrimeSet, InventoryItem, RelicSetSynergy, BrowseItem, ItemDetails } from '@shared/types';

export interface CatalogItem {
  uniqueName: string;
  name: string;
  category: string;
  type?: string;
  ducats?: number;
  vaulted?: boolean;
  masteryReq?: number;
  tradable?: boolean;
  tags?: string[];
  imageName?: string;
  isPrime?: boolean;
  wikiaUrl?: string;
  disposition?: number;
  /** Riven disposition multiplier (0.5 – 1.55). */
  omegaAttenuation?: number;
  criticalChance?: number;
  criticalMultiplier?: number;
  procChance?: number;
  /** Highest rank for mods and arcanes (traded at 0 or max). */
  maxRank?: number;
  /** Prime part entries: the set they belong to and the part's own icon. */
  setName?: string;
  partImageName?: string;
  drops?: {
    location: string;
    type: string;
    rarity: string;
    chance: number;
  }[];
  components?: {
    name: string;
    itemCount?: number;
    imageName?: string;
    ducats?: number;
    drops?: {
      location: string;
      type: string;
      rarity: string;
      chance: number;
    }[];
  }[];
}

class WarframeCatalog {
  private allItems: CatalogItem[] = [];
  private nameIndex: Map<string, CatalogItem> = new Map();
  private slugIndex: Map<string, CatalogItem> = new Map();
  private primeSetCatalog: Map<string, CatalogItem> = new Map();
  private partEntries: CatalogItem[] = [];
  private relicEntries: CatalogItem[] = [];
  private browseCache: BrowseItem[] | null = null;

  constructor() {
    this.init();
  }

  private init() {
    try {
      this.allItems = loadCatalogItems();

      for (const item of this.allItems) {
        if (!item || !item.name) continue;
        const lowerName = item.name.toLowerCase().trim();
        const slug = lowerName.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
        
        this.nameIndex.set(lowerName, item);
        this.slugIndex.set(slug, item);

        // Check if this is a prime set / root item
        if (item.name.includes('Prime') && Array.isArray(item.components) && item.components.length > 0) {
          // Has recipe components -> it's a Prime set!
          this.primeSetCatalog.set(item.name, item);

          // Index subcomponents (e.g. Hydroid Prime Systems, Hydroid Prime Systems Blueprint)
          for (const comp of item.components) {
            if (!comp.name || ['Orokin Cell', 'Argon Crystal', 'Tellurium', 'Nitain Extract', 'Morphics', 'Control Module', 'Gallium', 'Forma'].includes(comp.name)) {
              continue;
            }

            const fullName = comp.name.includes(item.name) ? comp.name : `${item.name} ${comp.name}`;
            const compItem: CatalogItem = {
              uniqueName: `${item.uniqueName}/${comp.name}`,
              name: fullName,
              category: item.category,
              ducats: comp.ducats,
              vaulted: item.vaulted,
              masteryReq: item.masteryReq,
              tradable: true,
              imageName: item.imageName,
              setName: item.name,
              partImageName: comp.imageName
            };
            this.partEntries.push(compItem);

            this.nameIndex.set(fullName.toLowerCase().trim(), compItem);
            this.nameIndex.set(`${fullName.toLowerCase().trim()} blueprint`, {
              ...compItem,
              name: `${fullName} Blueprint`
            });
            this.slugIndex.set(fullName.toLowerCase().replace(/[^a-z0-9]+/g, '_'), compItem);
          }
        }

        // Index canonical Relics (e.g. "Neo N8 Intact" -> index "Neo N8 Relic" and "Neo N8")
        if (item.category === 'Relics' || item.type === 'Relic') {
          const relicBaseMatch = item.name.match(/^(Lith|Meso|Neo|Axi|Requiem)\s+([A-Za-z0-9]+)/i);
          if (relicBaseMatch) {
            const era = relicBaseMatch[1];
            const code = relicBaseMatch[2];
            const baseRelicName = `${era} ${code} Relic`;
            const baseCodeName = `${era} ${code}`;
            const canonicalRelicItem: CatalogItem = {
              ...item,
              name: baseRelicName,
              category: 'Relics',
              tradable: true
            };
            if (!this.nameIndex.has(baseRelicName.toLowerCase())) this.relicEntries.push(canonicalRelicItem);
            this.nameIndex.set(baseRelicName.toLowerCase(), canonicalRelicItem);
            this.nameIndex.set(baseCodeName.toLowerCase(), canonicalRelicItem);
            this.slugIndex.set(baseRelicName.toLowerCase().replace(/[^a-z0-9]+/g, '_'), canonicalRelicItem);
          }
        }
      }
      console.log(`[Catalog] Initialized ${this.allItems.length} items and ${this.primeSetCatalog.size} Prime Sets.`);
    } catch (err) {
      console.error('[Catalog] Failed to load bundled catalog:', err);
    }
  }

  public findExact(name: string): CatalogItem | undefined {
    return this.nameIndex.get(name.toLowerCase().trim());
  }

  public findBySlug(slug: string): CatalogItem | undefined {
    return this.slugIndex.get(slug.toLowerCase().trim());
  }

  public findFuzzy(query: string, minConfidence: number = 0.78): { item: CatalogItem; confidence: number } | null {
    const cleaned = cleanOcrText(query).toLowerCase();
    if (!cleaned) return null;

    // 1. Check exact match
    const exact = this.nameIndex.get(cleaned);
    if (exact) return { item: exact, confidence: 1.0 };

    // 2. Linear scan through names
    let bestMatch: CatalogItem | null = null;
    let highestSim = 0;

    for (const [name, item] of this.nameIndex.entries()) {
      const sim = similarity(cleaned, name);
      if (sim > highestSim) {
        highestSim = sim;
        bestMatch = item;
        if (sim === 1.0) break;
      }
    }

    if (bestMatch && highestSim >= minConfidence) {
      return { item: bestMatch, confidence: highestSim };
    }

    return null;
  }

  public getAllItems(): readonly CatalogItem[] {
    return this.allItems;
  }

  public getItemCount(): number {
    return this.allItems.length;
  }

  /**
   * Lightweight list of everything worth browsing or searching in the UI:
   * catalog items (relics collapsed to one entry) plus individual Prime parts.
   */
  public getBrowseIndex(): BrowseItem[] {
    if (this.browseCache) return this.browseCache;
    const toBrowse = (i: CatalogItem): BrowseItem => ({
      name: i.name,
      slug: i.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''),
      category: i.setName ? 'Prime Parts' : i.category,
      imageName: i.imageName,
      partImageName: i.partImageName,
      setName: i.setName,
      ducats: i.ducats,
      vaulted: Boolean(i.vaulted),
      tradable: i.tradable !== false,
      masteryReq: i.masteryReq,
      maxRank: i.maxRank
    });
    const base = this.allItems.filter(i => !(i.category === 'Relics' || i.type === 'Relic'));
    const seen = new Set<string>();
    this.browseCache = [...base, ...this.relicEntries, ...this.partEntries]
      .map(toBrowse)
      .filter(b => (seen.has(b.slug) ? false : (seen.add(b.slug), true)))
      .sort((a, b) => a.name.localeCompare(b.name));
    return this.browseCache;
  }

  /** Everything the item drawer shows, from local data only. */
  public getItemDetails(rawName: string, inventory: InventoryItem[], cachedPrice: (slug: string) => number): ItemDetails | null {
    // Inventory names carry suffixes the catalog doesn't ("… Systems Blueprint", "… Set", "[30]")
    const index = this.getBrowseIndex();
    const name = [rawName, rawName.replace(/\s*\[\d+\]$/, ''), rawName.replace(/\s+blueprint$/i, ''), rawName.replace(/\s+set$/i, '')]
      .map(n => n.trim())
      .find(n => index.some(b => b.name.toLowerCase() === n.toLowerCase())) ?? rawName;
    const browse = index.find(b => b.name.toLowerCase() === name.toLowerCase());
    const cat = this.findExact(name);
    if (!browse || !cat) return null;

    const lower = name.toLowerCase();
    const owned = inventory
      .filter(i => [lower, `${lower} blueprint`].includes(i.name.toLowerCase()))
      .reduce((n, i) => n + i.quantity, 0);

    let drops = cat.drops || [];
    if (cat.setName) {
      const set = this.primeSetCatalog.get(cat.setName);
      const comp = set?.components?.find(c => `${cat.setName} ${c.name}`.toLowerCase() === lower || c.name.toLowerCase() === lower);
      drops = comp?.drops || [];
    }

    const set = this.primeSetCatalog.get(name);
    const components = set ? this.evaluatePrimeSets(inventory).find(s => s.name === name)?.components.map(c => ({
      name: c.name, owned: c.owned, needed: c.quantityNeeded, ducats: c.ducats
    })) ?? set.components?.filter(c => c.name !== 'Orokin Cell').map(c => ({
      name: c.name.includes(name) ? c.name : `${name} ${c.name}`, owned: 0, needed: c.itemCount || 1, ducats: c.ducats || 0
    })) : undefined;

    const priceSlug = set ? `${browse.slug}_set` : browse.slug;
    return {
      item: browse,
      owned,
      cachedPrice: cachedPrice(priceSlug),
      priceSlug,
      drops: drops.slice(0, 8).map(d => ({ location: d.location, rarity: d.rarity, chance: d.chance })),
      components
    };
  }

  public getPrimeSets(): CatalogItem[] {
    return Array.from(this.primeSetCatalog.values());
  }

  /**
   * Evaluate all Prime Sets against the player's current owned inventory
   */
  public evaluatePrimeSets(ownedItems: InventoryItem[]): PrimeSet[] {
    const sets: PrimeSet[] = [];
    const ownedMap = new Map<string, number>();

    ownedItems.forEach(i => {
      ownedMap.set(i.name.toLowerCase().trim(), i.quantity);
    });

    for (const [setName, catalogItem] of this.primeSetCatalog.entries()) {
      if (!catalogItem.components || catalogItem.components.length === 0) continue;

      // Filter out crafting materials like Orokin Cells or Argon Crystals
      const primeComps = catalogItem.components.filter(c => 
        !['Orokin Cell', 'Argon Crystal', 'Tellurium', 'Nitain Extract', 'Morphics', 'Control Module', 'Gallium', 'Forma'].includes(c.name)
      );

      if (primeComps.length === 0) continue;

      let isComplete = true;
      const components = primeComps.map(c => {
        // In Warframe, components can be named "Systems" or "Hydroid Prime Systems Blueprint"
        const specificName1 = `${setName} ${c.name} Blueprint`.toLowerCase();
        const specificName2 = `${setName} ${c.name}`.toLowerCase();
        const specificName3 = `${c.name} Blueprint`.toLowerCase();
        const genericName = c.name.toLowerCase();

        const ownedCount = 
          (ownedMap.get(specificName1) || 0) +
          (ownedMap.get(specificName2) || 0) +
          (ownedMap.get(specificName3) || 0) +
          (ownedMap.get(genericName) || 0);

        const needed = c.itemCount || 1;
        if (ownedCount < needed) {
          isComplete = false;
        }

        return {
          name: c.name.includes(setName) ? c.name : `${setName} ${c.name}`,
          slug: (c.name.includes(setName) ? c.name : `${setName} ${c.name}`).toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          quantityNeeded: needed,
          owned: ownedCount,
          ducats: c.ducats || (c.name.includes('Chassis') || c.name.includes('Barrel') ? 15 : c.name.includes('Systems') ? 45 : 100),
          isGoldRare: (c.ducats === 100),
          isMastered: false
        };
      });

      // Calculate leftover duplicate components
      const leftoverComponents = components
        .filter(c => c.owned > c.quantityNeeded)
        .map(c => ({
          name: c.name,
          slug: c.slug,
          quantity: c.owned - c.quantityNeeded,
          ducats: c.ducats,
          platPrice: c.isGoldRare ? 30 : 8
        }));

      // Your own copy of the item (built gear rows from AlecaFrame are untradeable and named after the set).
      const gear = ownedItems.filter(i => i.isTradeable === false && i.name.toLowerCase() === setName.toLowerCase());
      const mastery: 'mastered' | 'owned' | 'none' = gear.some(g => g.isMastered) ? 'mastered' : gear.length ? 'owned' : 'none';

      // Find if player has any parts of this set
      const anyPartsOwned = components.some(c => c.owned > 0);
      if (anyPartsOwned) {
        sets.push({
          name: setName,
          slug: setName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          category: (catalogItem.category as any) || 'Warframes',
          components,
          isComplete,
          completeSetMarketPrice: this.estimateSetMarketPrice(setName, catalogItem.vaulted),
          isVaulted: Boolean(catalogItem.vaulted),
          isMastered: mastery === 'mastered',
          mastery,
          leftoverComponents
        });
      }
    }

    return sets.sort((a, b) => (b.isComplete ? 1 : 0) - (a.isComplete ? 1 : 0));
  }

  private estimateSetMarketPrice(setName: string, isVaulted?: boolean): number {
    try {
      const db = getDatabase();
      const setSlug = `${setName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_set`;
      const cached = db.exec('SELECT lowest_sell FROM market_cache WHERE slug = ?', [setSlug]);
      if (cached.length && cached[0].values.length && Number(cached[0].values[0][0]) > 0) {
        return Number(cached[0].values[0][0]);
      }
    } catch {}

    const knownVaultedPrices: Record<string, number> = {
      'Hydroid Prime': 85,
      'Valkyr Prime': 69,
      'Pyrana Prime': 63,
      'Nyx Prime': 65,
      'Rubico Prime': 48,
      'Limbo Prime': 100,
      'Banshee Prime': 65,
      'Mirage Prime': 70,
      'Zephyr Prime': 75,
      'Rhino Prime': 110,
      'Saryn Prime': 130
    };
    for (const [key, val] of Object.entries(knownVaultedPrices)) {
      if (setName.includes(key)) return val;
    }
    return isVaulted ? 80 : 45;
  }

  /**
   * Find Relic + Blueprint synergies (e.g. 5x Limbo Main BPs + 40x Neo L1 relics)
   */
  public findRelicSynergies(ownedItems: InventoryItem[]): RelicSetSynergy[] {
    const synergies: RelicSetSynergy[] = [];
    const sets = this.evaluatePrimeSets(ownedItems);

    const relicsOwned = ownedItems.filter(i => i.category === 'Relics' || i.name.includes('Relic'));

    for (const set of sets) {
      if (set.isComplete) continue; // Already complete!

      // Check missing parts
      const missingParts = set.components.filter(c => c.owned < c.quantityNeeded);
      if (missingParts.length === 0) continue;

      // Find if user owns relics that drop any of the missing parts
      const matchingRelics: { relicName: string; quantity: number; dropsPartName: string; rarity: 'Common' | 'Uncommon' | 'Rare' }[] = [];

      const catalogSet = this.primeSetCatalog.get(set.name);
      if (!catalogSet || !catalogSet.components) continue;

      for (const missing of missingParts) {
        const compData = catalogSet.components.find(c => c.name.toLowerCase().includes(missing.name.toLowerCase()) || missing.name.toLowerCase().includes(c.name.toLowerCase()));
        if (!compData || !compData.drops) continue;

        for (const drop of compData.drops) {
          // drop.location is e.g. "Neo L1 Relic (Radiant)" or "Neo L1 Relic"
          const cleanRelicName = drop.location.replace(/\s*\([^)]*\)/, '').trim();
          const ownedRelic = relicsOwned.find(r => r.name.toLowerCase().includes(cleanRelicName.toLowerCase()));

          if (ownedRelic && ownedRelic.quantity > 0) {
            matchingRelics.push({
              relicName: ownedRelic.name,
              quantity: ownedRelic.quantity,
              dropsPartName: missing.name,
              rarity: (drop.rarity as any) || 'Rare'
            });
          }
        }
      }

      if (matchingRelics.length > 0) {
        synergies.push({
          targetSetName: set.name,
          setMarketPrice: set.completeSetMarketPrice,
          ownedBlueprintsInFoundry: set.components.filter(c => c.owned > 0).map(c => `${c.name} (x${c.owned})`),
          relicsOwnedThatDropMissingParts: matchingRelics,
          actionPlan: `Hold loose blueprints! Crack ${matchingRelics.map(r => `${r.quantity}x ${r.relicName}`).join(', ')} to farm ${missingParts.map(m => m.name).join(', ')} and assemble a full ~${set.completeSetMarketPrice}p Set.`
        });
      }
    }

    return synergies;
  }
}

export const catalog = new WarframeCatalog();
