import { catalog } from '../ocr/catalog';
import type {
  InventoryItem,
  PrimeSet,
  BaroMeltRecommendation,
  LoosePlatSaleRecommendation,
  TradeableSpecialWeapon
} from '@shared/types';

const PRIME_PART_PATTERN = /Blueprint|Chassis|Systems|Neuroptics|Barrel|Receiver|Stock|Blade|Handle|Hilt|Guard|Grip|String|Limb|Link|Carapace|Cerebrum|Harness|Wings|Pouch|Stars|Gauntlet|Head|Disc|Ornament/;

function isLoosePrimePart(item: InventoryItem): boolean {
  return item.name.includes('Prime') && !item.name.endsWith('Set') && PRIME_PART_PATTERN.test(item.name);
}

/** Catalog ducat value, falling back to the stored value. */
function ducatsFor(item: InventoryItem): number {
  return item.ducatValue || catalog.findExact(item.name)?.ducats || 0;
}

/**
 * Complete sets that are safe to sell: you have mastered the item, or you own
 * a built copy to level. A set you have never built is your way to master it.
 */
function sellableSets(inventory: InventoryItem[]): PrimeSet[] {
  return catalog.evaluatePrimeSets(inventory).filter(s => s.isComplete && s.mastery !== 'none');
}

/**
 * Copies already earmarked for complete sets, keyed by lower-case inventory
 * name, so the same part is not also offered as a loose sale or Baro fodder.
 */
function reservedForCompleteSets(inventory: InventoryItem[]): Map<string, number> {
  const reserved = new Map<string, number>();
  for (const set of sellableSets(inventory)) {
    for (const comp of set.components) {
      let needed = comp.quantityNeeded;
      for (const variant of [`${comp.name} blueprint`, comp.name].map(n => n.toLowerCase())) {
        const owned = inventory.find(i => i.name.toLowerCase() === variant)?.quantity || 0;
        const take = Math.min(needed, owned - (reserved.get(variant) || 0));
        if (take > 0) {
          reserved.set(variant, (reserved.get(variant) || 0) + take);
          needed -= take;
        }
        if (needed <= 0) break;
      }
    }
  }
  return reserved;
}

export class TradeAdvisor {
  /**
   * Complete 4-piece Assembled Prime Sets ready to sell on Warframe.Market
   */
  public getCompleteSetsToSell(inventory: InventoryItem[]): PrimeSet[] {
    return sellableSets(inventory);
  }

  /** Complete sets held back because you have never built (or mastered) the item. */
  public getSetsKeptForMastery(inventory: InventoryItem[]): PrimeSet[] {
    return catalog.evaluatePrimeSets(inventory).filter(s => s.isComplete && s.mastery === 'none');
  }

  /**
   * Loose High-Value Prime Parts to sell for Platinum (protecting unmastered copies)
   */
  public getLooseHighValuePartsToSell(inventory: InventoryItem[]): LoosePlatSaleRecommendation[] {
    const recommendations: LoosePlatSaleRecommendation[] = [];
    const reserved = reservedForCompleteSets(inventory);

    for (const part of inventory.filter(isLoosePrimePart)) {
      const available = part.quantity - (reserved.get(part.name.toLowerCase()) || 0);
      if (available <= 0) continue;
      const isGoldRare = (ducatsFor(part) === 100);
      const isVaulted = Boolean(part.isVaulted);

      // Estimate plat price if not cached
      let estPlat = part.platPrice || 0;
      if (estPlat === 0) {
        if (isGoldRare) estPlat = 25;
        else if (isVaulted) estPlat = 15;
        else estPlat = ducatsFor(part) === 45 ? 5 : 2;
      }

      // Check if item is worth selling for Plat (>= 8p)
      if (estPlat >= 8 || isGoldRare) {
        // Mastery check: If not mastered, protect 1 copy (or 2 for dual blades like Venka/Kronen)
        const needsTwo = /venka|kronen|dual kamas|dual blades/i.test(part.name);
        const keepCount = part.isMastered ? 0 : (needsTwo ? 2 : 1);
        const sellCount = Math.max(0, available - keepCount);

        if (sellCount > 0) {
          recommendations.push({
            name: part.name,
            slug: part.slug,
            totalOwned: part.quantity,
            sellQuantity: sellCount,
            keepQuantity: keepCount,
            platPriceEach: estPlat,
            totalPlat: sellCount * estPlat,
            isGoldRare,
            reason: part.isMastered
              ? `Already mastered! Safe to sell all ${sellCount}x copies for Platinum.`
              : `Protected ${keepCount}x copy for Mastery. Safe to sell remaining ${sellCount}x extra duplicates.`,
            wtsText: `WTS [${part.name}] ${estPlat}p each`
          });
        }
      }
    }

    return recommendations.sort((a, b) => b.totalPlat - a.totalPlat);
  }

  /**
   * Baro Ki'Teer Relay Ducat Kiosk Checklist (Guaranteed Ducat harvest without touching mastery)
   */
  public getBaroKioskChecklist(inventory: InventoryItem[]): { items: BaroMeltRecommendation[]; totalGuaranteedDucats: number } {
    const list: BaroMeltRecommendation[] = [];
    let totalGuaranteedDucats = 0;
    const reserved = reservedForCompleteSets(inventory);

    for (const part of inventory.filter(isLoosePrimePart)) {
      const available = part.quantity - (reserved.get(part.name.toLowerCase()) || 0);
      if (available <= 0) continue;
      const ducatVal = ducatsFor(part);
      if (ducatVal <= 0) continue;
      const estPlat = part.platPrice || (ducatVal === 100 ? 25 : ducatVal === 45 ? 4 : 2);
      const ratio = estPlat > 0 ? (ducatVal / estPlat) : 10;

      // Rule: Melt if ratio >= 4.5 D/p OR if low/mid plat (<= 10p) with <= 45D
      const isGoodFodder = (ratio >= 4.5 || (estPlat <= 10 && ducatVal <= 45));

      if (isGoodFodder) {
        // Protect 1 copy if unmastered
        const needsTwo = /venka|kronen|dual kamas/i.test(part.name);
        const keepCount = part.isMastered ? 0 : (needsTwo ? 2 : 1);
        const meltCount = Math.max(0, available - keepCount);

        if (meltCount > 0) {
          const ducatsEarned = meltCount * ducatVal;
          totalGuaranteedDucats += ducatsEarned;

          list.push({
            name: part.name,
            slug: part.slug,
            totalOwned: part.quantity,
            meltQuantity: meltCount,
            keepQuantity: keepCount,
            ducatValue: ducatVal,
            totalDucats: ducatsEarned,
            platValue: estPlat,
            ducatPerPlatRatio: parseFloat(ratio.toFixed(1)),
            reason: part.isMastered
              ? `Already mastered [30]. High ducat efficiency (${ratio.toFixed(1)} D/p).`
              : `Kept ${keepCount}x copy for Mastery craft. Safe to melt ${meltCount}x extra copies.`,
            isSafeToMelt: true
          });
        }
      }
    }

    return {
      items: list.sort((a, b) => b.totalDucats - a.totalDucats),
      totalGuaranteedDucats
    };
  }

  /**
   * Special Tradeable Weapons (e.g. Supra Vandal [0], Ignis Wraith, Prisma)
   */
  public getSpecialTradeableWeapons(inventory: InventoryItem[]): TradeableSpecialWeapon[] {
    // Kuva/Tenet weapons are account-bound, so they are not listed as tradeable.
    const specialKeywords = ['vandal', 'wraith', 'prisma'];
    const results: TradeableSpecialWeapon[] = [];

    const weapons = inventory.filter(i =>
      specialKeywords.some(k => i.name.toLowerCase().includes(k)) &&
      (i.category === 'Primary' || i.category === 'Secondary' || i.category === 'Melee')
    );

    for (const w of weapons) {
      const isUnranked = (w.rank === 0 || w.name.includes('[0]'));
      if (isUnranked) {
        results.push({
          name: w.name,
          rank: 0,
          isTradeable: true,
          marketPrice: w.platPrice || 0,
          warning: 'DO NOT EQUIP! Once equipped into any mission, this weapon earns XP and becomes permanently untradeable.'
        });
      } else if (w.rank === 30 || w.isMastered) {
        results.push({
          name: w.name,
          rank: 30,
          isTradeable: false,
          marketPrice: 0,
          warning: 'Personal Mastered copy in Arsenal.'
        });
      }
    }

    return results;
  }
}

export const tradeAdvisor = new TradeAdvisor();
