import type { AlecaVault } from '@shared/aleca';
import type { InventoryItem } from '@shared/types';

/**
 * AlecaFrame is the only source of the inventory: every sync rebuilds the
 * inventory table from the vault snapshot (prime parts, relics, mods and
 * arcanes, owned gear). Screenshot reads were too unreliable to trust.
 */

export const ALECA_SOURCE = 'AlecaFrame';

/** What the sync needs from the item catalog and the price cache. */
export interface InventoryLookups {
  /** Catalog entry by exact name. */
  find: (name: string) => { name: string; category?: string; masteryReq?: number; ducats?: number; vaulted?: boolean; tradable?: boolean } | undefined;
  /** Cached lowest sell price, 0 when unknown. */
  price: (slug: string, name: string, rank?: number) => number;
}

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const idOf = (name: string, rank?: number) => `inv_${slugOf(name)}${rank !== undefined ? `_${rank}` : ''}`;

const rarityFromDucats = (ducats: number) => (ducats >= 100 ? 'Rare' : ducats >= 45 ? 'Uncommon' : 'Common');

/** AlecaFrame gear category → the inventory's category names. */
const GEAR_CATEGORY: Record<string, string> = {
  Warframe: 'Warframes',
  Warframes: 'Warframes',
  Primary: 'Primary',
  Secondary: 'Secondary',
  Melee: 'Melee',
  Sentinel: 'Sentinels',
  Sentinels: 'Sentinels',
  SentinelWeapon: 'Sentinels',
  Companion: 'Pets',
  Pet: 'Pets',
  Pets: 'Pets',
  Archwing: 'Archwing',
  ArchGun: 'Arch-Gun',
  ArchMelee: 'Arch-Melee',
  Amp: 'Amps'
};

export function vaultToInventory(vault: AlecaVault, lookups: InventoryLookups, now = new Date().toISOString()): InventoryItem[] {
  const rows = new Map<string, InventoryItem>();
  const masteredSets = new Set(vault.gear.filter(g => g.mastered).map(g => g.name.toLowerCase()));
  const add = (item: InventoryItem) => {
    const prev = rows.get(item.id);
    if (prev) prev.quantity += item.quantity;
    else rows.set(item.id, item);
  };
  const base = { sourceScreenshot: ALECA_SOURCE, updatedAt: now, seenAt: vault.readAt };

  // Prime parts and blueprints: what sells and what melts for ducats.
  for (const p of vault.parts) {
    if (p.count <= 0) continue;
    const cat = lookups.find(p.name);
    const set = p.setName ? lookups.find(p.setName) : undefined;
    const ducats = p.ducats || cat?.ducats || 0;
    const slug = slugOf(p.name);
    add({
      ...base,
      id: idOf(p.name),
      name: cat?.name ?? p.name,
      slug,
      category: set?.category || cat?.category || 'Prime Parts',
      quantity: p.count,
      isMastered: Boolean(p.setName && masteredSets.has(p.setName.toLowerCase())),
      requiredMR: set?.masteryReq ?? cat?.masteryReq ?? 0,
      ducatValue: ducats,
      platPrice: lookups.price(slug, p.name),
      isVaulted: p.vaulted,
      isTradeable: cat?.tradable !== false,
      rarity: rarityFromDucats(ducats)
    });
  }

  // Relics, all refinements together.
  for (const r of vault.relics) {
    if (r.total <= 0) continue;
    const name = /relic$/i.test(r.name) ? r.name : `${r.name} Relic`;
    const slug = slugOf(name);
    add({
      ...base,
      id: idOf(name),
      name,
      slug,
      category: 'Relics',
      quantity: r.total,
      isMastered: false,
      requiredMR: 0,
      ducatValue: 0,
      platPrice: lookups.price(slug, name),
      isVaulted: r.vaulted,
      isTradeable: true,
      rarity: 'Relic'
    });
  }

  // Mods and arcanes, at the best rank held.
  for (const m of vault.mods) {
    if (m.count <= 0) continue;
    const cat = lookups.find(m.name);
    const isArcane = /arcane/i.test(m.type ?? '') || cat?.category === 'Arcanes';
    const rank = m.bestRank ?? 0;
    const slug = slugOf(m.name);
    add({
      ...base,
      id: idOf(m.name, rank),
      name: cat?.name ?? m.name,
      slug,
      category: isArcane ? 'Arcanes' : 'Mods',
      quantity: m.count,
      rank,
      isMastered: false,
      requiredMR: 0,
      ducatValue: 0,
      platPrice: lookups.price(slug, m.name, rank),
      isVaulted: Boolean(cat?.vaulted),
      isTradeable: cat?.tradable !== false,
      rarity: m.rarity || 'Common'
    });
  }

  // Gear you own: built warframes, weapons and companions (not tradeable once built).
  for (const g of vault.gear) {
    const cat = lookups.find(g.name);
    const rank = g.mastered ? 30 : undefined;
    add({
      ...base,
      id: idOf(g.name, rank),
      name: cat?.name ?? g.name,
      slug: slugOf(g.name),
      category: GEAR_CATEGORY[g.category] ?? cat?.category ?? g.category,
      quantity: 1,
      rank,
      isMastered: g.mastered,
      requiredMR: g.masteryReq || cat?.masteryReq || 0,
      ducatValue: 0,
      platPrice: 0,
      isVaulted: Boolean(cat?.vaulted),
      isTradeable: false,
      rarity: 'Common'
    });
  }

  return [...rows.values()];
}
