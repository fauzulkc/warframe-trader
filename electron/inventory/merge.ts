import { getAllInventory, upsertInventoryItem, deleteInventoryItem, insertSyncEntry, getSyncLedger, deleteSyncEntry, getTrades, forgetProcessedScreensForLedger } from '../db/database';
import { catalog } from '../ocr/catalog';
import type { InventoryItem, MergeSummary, SyncChange, SyncSource, SyncRevertResult } from '@shared/types';

/**
 * Folds one screenshot's detections into the vault so the same item is never
 * tracked twice:
 *   - one identity per item: a Foundry title ("Hydroid Prime Chassis",
 *     "Banshee Prime") and the inventory card ("… Chassis Blueprint",
 *     "Banshee Prime Blueprint") are the same tradeable blueprint;
 *   - a screenshot shows the whole stack, so its count REPLACES the stored
 *     count instead of adding to it (re-scanning a page changes nothing);
 *   - an older screenshot never overwrites what a newer one recorded;
 *   - a read that missed the rank ("Tigris" vs "Tigris [30]") updates the
 *     copy you already have instead of creating a second one;
 *   - an item you sold after the screenshot was taken doesn't come back
 *     (trades date the rows they change; a sold-out row is gone, so the
 *     trade log itself says when it left).
 */

const WARFRAME_BLUEPRINT_PARTS = /\b(chassis|neuroptics|systems|harness|wings)$/i;

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const idOf = (name: string, rank?: number) => `inv_${slugOf(name)}${rank !== undefined ? `_${rank}` : ''}`;

/** The name the item trades under. */
export function canonicalName(name: string, screen?: string): string {
  const trimmed = name.trim();
  const set = catalog.getPrimeSets().find(s => s.name === trimmed);
  // On the Foundry a bare set title is the main blueprint ("BANSHEE PRIME", "1 BLUEPRINT LEFT").
  if (set && screen === 'FOUNDRY') return `${trimmed} Blueprint`;
  const entry = catalog.findExact(trimmed);
  if (entry?.setName && WARFRAME_BLUEPRINT_PARTS.test(trimmed)) {
    const setCategory = catalog.findExact(entry.setName)?.category;
    // Warframe/Archwing parts trade as blueprints; weapon and sentinel parts don't have one.
    if (setCategory === 'Warframes' || setCategory === 'Archwing') return `${trimmed} Blueprint`;
  }
  return trimmed;
}

export function canonicalize(item: InventoryItem, screen?: string): InventoryItem {
  const name = canonicalName(item.name, screen);
  if (name === item.name) return item;
  return { ...item, name, slug: slugOf(name), id: idOf(name, item.rank) };
}

const tradeKey = (name: string) => name.toLowerCase().replace(/\s+blueprint$/, '');

/** When each item last left the vault in a trade. */
function lastSoldAt(): Map<string, string> {
  const sold = new Map<string, string>();
  for (const trade of getTrades()) {
    for (const line of trade.items) {
      const outgoing = trade.kind === 'SELL' || (trade.kind === 'SWAP' && line.plat > 0);
      const key = tradeKey(line.name);
      if (outgoing && trade.at > (sold.get(key) ?? '')) sold.set(key, trade.at);
    }
  }
  return sold;
}

export interface MergeOptions {
  /** When the screenshot was taken (file time); compared with what each row last saw. */
  seenAt: string;
  screen?: string;
  /** Recorded in the sync ledger; without it the scan is not undoable (e.g. tests). */
  source?: SyncSource;
  sourceFile?: string;
}

/**
 * Once AlecaFrame owns the inventory, screenshots never write to it: a read is
 * still shown (and priced) but changes nothing. Set at startup by main.
 */
let screenshotsLocked = false;
export function lockInventoryToAleca(locked: boolean): void {
  screenshotsLocked = locked;
}

export function mergeScan(detected: InventoryItem[], options: MergeOptions): MergeSummary {
  const summary: MergeSummary = { added: [], updated: [], unchanged: [], olderSkipped: [] };
  if (screenshotsLocked) return summary;
  const vault = getAllInventory();
  const byId = new Map(vault.map(i => [i.id, i]));
  const changes: SyncChange[] = [];
  let soldAt: Map<string, string> | undefined;

  for (const raw of detected) {
    const item = canonicalize(raw, options.screen);
    const label = `${item.name}${item.rank !== undefined ? ` [${item.rank}]` : ''}`;

    let existing = byId.get(item.id);
    if (!existing) {
      // Same item stored with or without a rank (one of the two reads missed it).
      const sameName = vault.filter(v => v.name.toLowerCase() === item.name.toLowerCase());
      if (item.rank === undefined) {
        const ranked = sameName.filter(v => v.rank !== undefined);
        if (ranked.length === 1) existing = ranked[0];
      } else {
        existing = sameName.find(v => v.rank === undefined);
      }
    }

    if (!existing) {
      soldAt ??= lastSoldAt();
      const sold = soldAt.get(tradeKey(item.name));
      if (sold && sold > options.seenAt) {
        summary.olderSkipped.push(label);
        continue;
      }
    }

    if (existing?.seenAt && existing.seenAt > options.seenAt) {
      summary.olderSkipped.push(label);
      continue;
    }

    const next: InventoryItem = {
      ...(existing ?? {}),
      ...item,
      // Keep a known rank when this read missed it.
      rank: item.rank ?? existing?.rank,
      id: existing && item.rank === undefined ? existing.id : item.id,
      isMastered: Boolean(item.isMastered || existing?.isMastered),
      platPrice: item.platPrice || existing?.platPrice || 0,
      seenAt: options.seenAt,
      updatedAt: new Date().toISOString()
    };

    // The stored row had no rank and this read has one: move it to the ranked id.
    if (existing && existing.id !== next.id) {
      deleteInventoryItem(existing.id);
      byId.delete(existing.id);
    }

    upsertInventoryItem(next);
    byId.set(next.id, next);

    if (!existing) summary.added.push(label);
    else if (existing.quantity !== next.quantity || existing.rank !== next.rank) summary.updated.push(label);
    else {
      summary.unchanged.push(label);
      continue;
    }
    changes.push({ label, before: existing ?? null, after: next });
  }

  if (options.source && changes.length) {
    const id = `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    insertSyncEntry({ id, at: new Date().toISOString(), source: options.source, sourceFile: options.sourceFile ?? '', added: 0, updated: 0, changes });
    summary.ledgerId = id;
  }
  return summary;
}

/**
 * Undo one ledger entry: rows it added are removed, rows it updated go back to
 * what they were. A row a later sync (or a trade) changed again is left alone.
 */
export function revertSync(id: string): SyncRevertResult {
  const entry = getSyncLedger(500).find(e => e.id === id);
  const result: SyncRevertResult = { reverted: 0, keptNewer: [] };
  if (!entry) return result;
  const byId = new Map(getAllInventory().map(i => [i.id, i]));

  for (const change of [...entry.changes].reverse()) {
    const current = byId.get(change.after.id);
    const untouched = current && current.quantity === change.after.quantity && current.rank === change.after.rank && current.seenAt === change.after.seenAt;
    if (!untouched) {
      // Already gone (sold, deleted) counts as undone when the sync had added it.
      if (current || change.before) result.keptNewer.push(change.label);
      continue;
    }
    deleteInventoryItem(change.after.id);
    if (change.before) upsertInventoryItem(change.before);
    result.reverted++;
  }
  deleteSyncEntry(id);
  forgetProcessedScreensForLedger(id);
  return result;
}
