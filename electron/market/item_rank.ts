import { catalog } from '../ocr/catalog';

/** Max rank of a mod or arcane (0 for everything priced without a rank). */
export function maxRankOf(nameOrSlug: string): number {
  const clean = nameOrSlug.replace(/\s*\[\d+\]\s*$/, '').trim();
  return catalog.findExact(clean)?.maxRank || catalog.findBySlug(clean)?.maxRank || 0;
}

/**
 * The rank to price an item at on warframe.market: undefined for unranked
 * items, otherwise the given rank clamped to 0..max (default R0, the rank
 * most mods are traded at).
 */
export function marketRank(nameOrSlug: string, rank?: number): number | undefined {
  const max = maxRankOf(nameOrSlug);
  if (!max) return undefined;
  return Math.max(0, Math.min(max, Math.round(rank ?? 0)));
}
