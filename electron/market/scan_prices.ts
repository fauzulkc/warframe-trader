import path from 'path';
import { getAllInventory, saveScanHistory, upsertInventoryItem } from '../db/database';
import { marketClient } from './client';
import { marketRank } from './item_rank';
import type { ParseResult } from '../ocr/parser';
import type { ScanHistoryEntry, ScanHistoryItem, SyncSource } from '@shared/types';

/** Live lookups per scan; a full grid beyond this keeps its cached prices (the API allows ~2 calls/s). */
const MAX_LIVE_LOOKUPS = 40;

const totalOf = (items: ScanHistoryItem[]) =>
  items.reduce((sum, i) => sum + (i.tradeable ? i.plat * i.quantity : 0), 0);

/** Record a scan in the history with the prices it was read with (local cache). */
export function recordScan(result: ParseResult, source: SyncSource): ScanHistoryEntry {
  const items: ScanHistoryItem[] = result.items.map(i => ({
    name: i.name,
    quantity: i.quantity,
    rank: i.rank,
    plat: i.platPrice || 0,
    ducats: i.ducatValue || undefined,
    tradeable: i.isTradeable !== false
  }));
  const at = new Date().toISOString();
  const entry: ScanHistoryEntry = {
    id: `scan_${Date.now()}_${path.basename(result.sourceFile)}`,
    at,
    source,
    sourceFile: result.sourceFile,
    screen: typeof result.layoutType === 'string' ? result.layoutType : undefined,
    items,
    totalPlat: totalOf(items),
    prices: 'cached',
    riven: result.riven
      ? { weapon: result.riven.weaponName, grade: result.riven.rollGrade, avg: result.riven.estimatedPlat.avg }
      : undefined
  };
  saveScanHistory(entry);
  return entry;
}

/**
 * Fetch current warframe.market prices for everything a scan read, write them into
 * the scan's result, its history entry and the matching vault rows, and return the
 * updated entry. Rivens keep their own estimate.
 */
export async function refreshScanPrices(result: ParseResult, entry: ScanHistoryEntry): Promise<ScanHistoryEntry> {
  const targets = result.items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.isTradeable !== false && item.slug && item.category !== 'Riven')
    .slice(0, MAX_LIVE_LOOKUPS);
  if (!targets.length) return entry;

  // The client queues and rate-limits these; issuing them together just fills the queue.
  const orders = await Promise.all(
    targets.map(({ item }) => marketClient.getItemOrders(item.slug, true, marketRank(item.name, item.rank)).catch(() => null))
  );

  const vault = new Map(getAllInventory().map(i => [i.id, i]));
  const now = new Date().toISOString();
  let gotAny = false;
  targets.forEach(({ item, idx }, n) => {
    const o = orders[n];
    if (!o) return;
    gotAny = true;
    item.platPrice = o.lowestSellPrice;
    entry.items[idx] = { ...entry.items[idx], plat: o.lowestSellPrice, buy: o.highestBuyPrice || undefined };
    const row = vault.get(item.id);
    if (row && o.lowestSellPrice > 0) upsertInventoryItem({ ...row, platPrice: o.lowestSellPrice, updatedAt: now });
  });
  if (!gotAny) return entry; // offline: keep the cached answer

  const updated: ScanHistoryEntry = { ...entry, items: [...entry.items], totalPlat: totalOf(entry.items), prices: 'live', pricedAt: now };
  saveScanHistory(updated);
  return updated;
}

/** "Soma Prime Set 95p · Ash Prime Systems 12p" — the most valuable items first. */
export function describeValue(entry: ScanHistoryEntry, max = 3): string {
  if (entry.riven) return `${entry.riven.weapon} riven (${entry.riven.grade}) ~${entry.riven.avg}p`;
  const top = entry.items
    .filter(i => i.tradeable && i.plat > 0)
    .sort((a, b) => b.plat - a.plat)
    .slice(0, max)
    .map(i => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ''} ${i.plat}p`);
  if (!top.length) return entry.items.length ? 'No market price found' : 'No items recognised';
  return `${entry.totalPlat}p total — ${top.join(' · ')}`;
}
