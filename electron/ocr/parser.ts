import fs from 'fs';
import { catalog } from './catalog';
import { parseRivenText, evaluateRiven } from './riven_parser';
import { readRivenImage } from './riven_ocr';
import { insertAlert, getProcessedScreen, saveProcessedScreen } from '../db/database';
import { hashImage } from './image';
import { canonicalize, mergeScan } from '../inventory/merge';
import { marketClient } from '../market/client';
import { marketRank } from '../market/item_rank';
import { recordScan } from '../market/scan_prices';
import type { ScreenLayoutType } from './spatial_chunker';
import { readGridScreen, type CardRead, type GridScreen, type ScreenRead } from './layout_reader';
import type { InventoryItem, MergeSummary, RivenEvaluation, ScanHistoryEntry, SyncSource } from '@shared/types';

export interface ParseResult {
  sourceFile: string;
  items: InventoryItem[];
  riven?: RivenEvaluation;
  usedAI: boolean;
  notes: string;
  layoutType?: ScreenLayoutType | GridScreen;
  /** What this screenshot changed in the vault (only when persisted). */
  merge?: MergeSummary;
  /** This scan's entry in the scan history (only when persisted). */
  history?: ScanHistoryEntry;
  /** Set when this exact picture was read before: nothing was read or changed this time. */
  duplicateOf?: { at: string; seenAt: string; sourceFile: string };
}

export interface ParseOptions {
  /** Write detected items and alerts into the local vault (default true). */
  persist?: boolean;
  /** When the screenshot was taken; defaults to the file's modified time. */
  seenAt?: string;
  /** How the screenshot arrived; recorded in the sync ledger so the change can be undone. */
  source?: SyncSource;
  /** Read it even if this exact picture was read before. */
  force?: boolean;
}

/** Cards → vault rows: same item and rank on several cards (e.g. relic refinements) add up. */
function cardsToItems(cards: CardRead[], filePath: string): InventoryItem[] {
  const byKey = new Map<string, InventoryItem>();
  for (const card of cards) {
    const slug = card.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const id = `inv_${slug}${card.rank !== undefined ? `_${card.rank}` : ''}`;
    const existing = byKey.get(id);
    if (existing) {
      existing.quantity += card.quantity;
      existing.isMastered = existing.isMastered || card.mastered;
      continue;
    }
    // The OCR card index carries no ducat values; the bundled catalog does
    // ("Nova Prime" on a foundry card is the main blueprint, not the Warframe)
    const blueprint = card.item.ducats ? undefined : catalog.findExact(`${card.name} Blueprint`);
    const ducats = card.item.ducats || catalog.findExact(card.name)?.ducats || blueprint?.ducats || 0;
    const cat = { ...card.item, ducats, tradable: blueprint ? blueprint.tradable : card.item.tradable };
    byKey.set(id, {
      id,
      name: card.name,
      slug,
      category: (cat.category as any) || 'Primary',
      quantity: Math.max(1, card.quantity),
      rank: card.rank,
      isMastered: card.mastered,
      requiredMR: cat.masteryReq || 0,
      ducatValue: cat.ducats || 0,
      platPrice: 0,
      isVaulted: Boolean(cat.vaulted),
      isTradeable: cat.tradable !== false,
      rarity: cat.ducats === 100 ? 'Rare' : cat.ducats === 45 ? 'Uncommon' : 'Common',
      sourceScreenshot: filePath,
      updatedAt: new Date().toISOString()
    });
  }
  return [...byKey.values()];
}

/**
 * Parse a screenshot entirely on this machine: bundled Tesseract model,
 * bundled item catalog, and prices from the local market cache only.
 */
export async function parseScreenshot(filePath: string, options: ParseOptions = {}): Promise<ParseResult> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Screenshot file not found: ${filePath}`);
  }
  const persist = options.persist !== false;
  // The same picture (a re-import, a re-paste, a rescan) is read once: skip OCR and change nothing.
  const hash = persist ? hashImage(filePath) : undefined;
  const seen = hash && !options.force ? getProcessedScreen(hash) : undefined;
  if (seen) {
    return {
      sourceFile: filePath,
      ...seen.result,
      layoutType: seen.result.layoutType as ParseResult['layoutType'],
      usedAI: false,
      notes: `Already imported ${seen.at.slice(0, 10)} — nothing changed`,
      duplicateOf: { at: seen.at, seenAt: seen.seenAt, sourceFile: seen.sourceFile }
    };
  }

  const result = await readScreenshot(filePath, options);
  result.items = result.items.map(i => canonicalize(i, result.layoutType));
  const seenAt = options.seenAt ?? fs.statSync(filePath).mtime.toISOString();
  if (persist && result.items.length) {
    // One merge per screenshot: replaces counts, never double-tracks, and an older
    // screenshot can't overwrite what a newer one recorded.
    result.merge = mergeScan(result.items, { seenAt, screen: result.layoutType, source: options.source, sourceFile: filePath });
  }
  if (persist) result.history = recordScan(result, options.source ?? 'drop');
  // Only remember pictures that read something, so a failed read can be retried.
  if (hash && result.items.length) {
    saveProcessedScreen({
      hash, at: new Date().toISOString(), seenAt, sourceFile: filePath, ledgerId: result.merge?.ledgerId,
      result: { items: result.items, notes: result.notes, layoutType: result.layoutType, riven: result.riven }
    });
  }
  return result;
}

async function readScreenshot(filePath: string, options: ParseOptions): Promise<ParseResult> {
  const persist = options.persist !== false;
  // Detected items are returned and merged by parseScreenshot, never written here.
  const saveItem = (_item: InventoryItem) => undefined;
  const saveAlert = (alert: Parameters<typeof insertAlert>[0]) => { if (persist) insertAlert(alert); };
  // Ranked items (mods/arcanes) are cached per rank; others ignore the rank.
  const cachedPrice = (slug: string, name: string, rank?: number) =>
    marketClient.getCachedLowestSell(slug, marketRank(name, rank));

  console.log(`[OCR Parser] Processing screenshot: ${filePath}`);

  // 1. Read the screen with the bundled Tesseract model: card labels + their positions
  let grid: ScreenRead | null = null;
  let rawOcrText = '';
  try {
    grid = await readGridScreen(filePath);
    rawOcrText = grid.text;
  } catch (err) {
    console.warn('[OCR Parser] Local Tesseract OCR encountered an issue:', err);
  }

  // 2. Check for Riven Mod card patterns
  const isRivenCandidate = /rerolls?|critical|damage|multishot|polarity/i.test(rawOcrText) &&
    (/(\+\d+(?:\.\d+)?%)/.test(rawOcrText) || /(-\d+(?:\.\d+)?%)/.test(rawOcrText));

  if (isRivenCandidate) {
    // Read the riven card itself (title + the stats stacked under it), not the whole screen.
    const parsedRiven = await readRivenImage(filePath).then(r => r.parsed).catch(() => parseRivenText(rawOcrText));
    if (parsedRiven.positiveStats && parsedRiven.positiveStats.length > 0) {
      const evaluation = evaluateRiven(parsedRiven);
      evaluation.screenshotUri = filePath;

      // Add to inventory as a Riven item
      const rivenInvItem: InventoryItem = {
        id: evaluation.id || `riven_${Date.now()}`,
        name: `${evaluation.weaponName} ${evaluation.rivenTitle}`,
        slug: `${evaluation.weaponSlug}_riven`,
        category: 'Riven',
        quantity: 1,
        isMastered: true,
        requiredMR: evaluation.masteryRank,
        platPrice: evaluation.estimatedPlat.avg,
        isTradeable: true,
        rarity: 'Riven',
        sourceScreenshot: filePath,
        updatedAt: new Date().toISOString()
      };

      saveItem(rivenInvItem);
      saveAlert({
        id: `alert_riven_${Date.now()}`,
        title: `Riven Parsed: ${evaluation.weaponName}`,
        message: `${evaluation.rollGrade} Roll (${evaluation.score}/100) — Verdict: ${evaluation.verdict}. Est. ~${evaluation.estimatedPlat.avg}p.`,
        type: 'SCREENSHOT_PARSED',
        targetSlug: evaluation.weaponSlug,
        timestamp: new Date().toISOString(),
        isRead: false
      });

      return {
        sourceFile: filePath,
        items: [rivenInvItem],
        riven: evaluation,
        usedAI: false,
        notes: `Deterministic Riven Card parsed: ${evaluation.weaponName} (${evaluation.rollGrade} grade)`
      };
    }
  }

  // 3. Grid screens (Inventory, Foundry, Void Relics): one item per card label
  if (grid && grid.cards.length > 0) {
    const items = cardsToItems(grid.cards, filePath);
    for (const item of items) {
      item.platPrice = cachedPrice(item.slug, item.name, item.rank);
      saveItem(item);
    }

    saveAlert({
      id: `alert_parsed_${Date.now()}`,
      title: `Screenshot Parsed: ${items.length} items`,
      message: `Detected: ${items.slice(0, 4).map(d => `${d.name} (x${d.quantity})`).join(', ')}${items.length > 4 ? '...' : ''}`,
      type: 'SCREENSHOT_PARSED',
      timestamp: new Date().toISOString(),
      isRead: false
    });

    return {
      sourceFile: filePath,
      items,
      usedAI: false,
      layoutType: grid.screen,
      notes: `Read ${items.length} items from a ${grid.screen.toLowerCase()} screen`
    };
  }

  // 4. Legacy Fallback: Full-Frame Deterministic Scan
  const detectedItems: InventoryItem[] = [];
  const lines = rawOcrText.split('\n').map(l => l.trim()).filter(l => l.length > 2);

  // Helper to record a detected item, priced from the local market cache
  const recordItem = (catItem: any, qty: number, rank?: number, isMastered?: boolean) => {
    if (catItem.maxRank) {
      // Mods/arcanes: an unprinted rank means rank 0; never "mastered"
      rank = Math.max(0, Math.min(catItem.maxRank, rank ?? 0));
      isMastered = false;
    }
    const itemId = `inv_${catItem.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}${rank !== undefined ? `_${rank}` : ''}`;
    const slug = catItem.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');

    if (detectedItems.some(it => it.id === itemId)) return;

    const livePlatPrice = cachedPrice(slug, catItem.name, rank);

    const invItem: InventoryItem = {
      id: itemId,
      name: catItem.name,
      slug: slug,
      category: (catItem.category as any) || 'Primary',
      quantity: Math.max(1, qty),
      rank: rank,
      isMastered: Boolean(isMastered || rank === 30),
      requiredMR: catItem.masteryReq || 0,
      ducatValue: catItem.ducats || 0,
      platPrice: livePlatPrice,
      isVaulted: Boolean(catItem.vaulted),
      isTradeable: catItem.tradable !== false,
      rarity: (catItem.ducats === 100 ? 'Rare' : catItem.ducats === 45 ? 'Uncommon' : 'Common'),
      sourceScreenshot: filePath,
      updatedAt: new Date().toISOString()
    };

    detectedItems.push(invItem);
    saveItem(invItem);
  };

  // Pass A: Punctuation-based segments
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const segments = line.split(/[_\/|•—\-.,;:~"'\[\]\{\}]+/).map(s => s.trim()).filter(s => s.length > 2);

    for (const segment of segments) {
      const cleaned = segment.replace(/^[^a-zA-Z]+/, '').trim();
      if (cleaned.length < 3) continue;

      let qty = 1;
      const qtyMatch = segment.match(/(?:x\s*(\d+)|\((\d+)\s*x?\)|\b(\d+)\s*x\b)/i);
      if (qtyMatch) {
        qty = parseInt(qtyMatch[1] || qtyMatch[2] || qtyMatch[3], 10);
      }

      const hasMasteredBadge = /mastered|owned/i.test(segment);
      const rankMatch = segment.match(/\[(\d+)\]/);
      const rank = rankMatch ? parseInt(rankMatch[1], 10) : undefined;

      const spaced = cleaned
        .replace(/(prime|systems|neuroptics|chassis|blueprint|blade|barrel|receiver|stock|handle|carapace|cerebrum|relic|lith|meso|neo|axi)/gi, ' $1 ')
        .replace(/\s+/g, ' ')
        .trim();

      const match = catalog.findFuzzy(spaced, 0.78) || catalog.findFuzzy(cleaned, 0.78);
      if (match && match.item) {
        recordItem(match.item, qty, rank, hasMasteredBadge);
      }
    }
  }

  // Pass B: Sliding N-Gram Scanner on cleaned line tokens for multi-card grid lines
  const cleanTokens = rawOcrText
    .replace(/[~"'\(\)\[\]\{\}\<\>|\\\/_•—\-+.,;:]/g, ' ')
    .split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length > 1);

  const usedTokenIndices = new Set<number>();
  for (let len = 5; len >= 1; len--) {
    for (let i = 0; i <= cleanTokens.length - len; i++) {
      let alreadyUsed = false;
      for (let j = i; j < i + len; j++) {
        if (usedTokenIndices.has(j)) {
          alreadyUsed = true;
          break;
        }
      }
      if (alreadyUsed) continue;

      const phrase = cleanTokens.slice(i, i + len).join(' ');
      if (len === 1 && /^(the|and|for|left|right|blueprints|hours|days|mins|edit|select|back|ready|owned|mastered)$/i.test(phrase)) {
        continue;
      }

      const minConf = len >= 3 ? 0.76 : len === 2 ? 0.82 : 0.92;
      const match = catalog.findFuzzy(phrase, minConf);

      if (match && match.item) {
        // Disallow single generic words
        if (len === 1 && ['Chassis', 'Systems', 'Neuroptics', 'Blueprint', 'Prime', 'Wrath', 'Rath', 'Steel', 'Iron', 'None', 'Mark', 'Slot'].includes(match.item.name)) {
          continue;
        }

        // Lookahead for quantity or rank
        let qty = 1;
        const nextTokens = cleanTokens.slice(i + len, i + len + 3).join(' ');
        const qtyMatch = nextTokens.match(/(?:x\s*(\d+)|\b(\d+)\s*x\b)/i);
        if (qtyMatch) {
          qty = parseInt(qtyMatch[1] || qtyMatch[2], 10);
        }

        const rankMatch = nextTokens.match(/\[(\d+)\]/);
        const rank = rankMatch ? parseInt(rankMatch[1], 10) : undefined;
        const isMastered = /mastered|owned/i.test(nextTokens);

        recordItem(match.item, qty, rank, isMastered);

        for (let j = i; j < i + len; j++) {
          usedTokenIndices.add(j);
        }
      }
    }
  }

  if (detectedItems.length > 0) {
    saveAlert({
      id: `alert_parsed_${Date.now()}`,
      title: `Screenshot Parsed: ${detectedItems.length} items`,
      message: `Detected: ${detectedItems.slice(0, 4).map(d => `${d.name} (x${d.quantity})`).join(', ')}${detectedItems.length > 4 ? '...' : ''}`,
      type: 'SCREENSHOT_PARSED',
      timestamp: new Date().toISOString(),
      isRead: false
    });
  }

  return {
    sourceFile: filePath,
    items: detectedItems,
    usedAI: false,
    notes: `Deterministic scan finished with ${detectedItems.length} items found.`
  };
}
