import Tesseract from 'tesseract.js';
import { getOcrWorker, terminateOcr } from './ocr_engine';
import { parseModRank } from './mod_rank';
import fs from 'fs';
import { spatialChunker, CardChunk, ScreenDimensions, ScreenLayoutType } from './spatial_chunker';
import { hybridIndex, ScoredMatch } from './hybrid_matcher';
import { recognizeWindows, textInRect, fullText, Rect } from './windows_ocr';
import type { InventoryItem } from '@shared/types';

export interface DigUpParsedCard {
  chunkId: string;
  row: number;
  col: number;
  rawTitleText: string;
  rawBadgeText?: string;
  matchedItem: ScoredMatch;
  quantity: number;
  rank?: number;
  isMastered: boolean;
}

export interface DigUpPipelineResult {
  sourceFile: string;
  layoutType: ScreenLayoutType;
  dimensions: ScreenDimensions;
  chunksEvaluated: number;
  itemsDetected: InventoryItem[];
  cards: DigUpParsedCard[];
  latencyMs: number;
  usedAI: boolean;
}

function getImageDimensions(filePath: string): ScreenDimensions {
  try {
    const buffer = fs.readFileSync(filePath);
    // PNG
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      return { width, height };
    }
    // JPEG
    if (buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset < buffer.length - 8) {
        if (buffer[offset] === 0xff) {
          const marker = buffer[offset + 1];
          if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc9 && marker <= 0xcb)) {
            const height = buffer.readUInt16BE(offset + 5);
            const width = buffer.readUInt16BE(offset + 7);
            return { width, height };
          }
          offset += 2 + buffer.readUInt16BE(offset + 2);
        } else {
          offset++;
        }
      }
    }
  } catch (err) {
    console.warn('[DigUpPipeline] Dimension extraction fallback:', err);
  }
  return { width: 1920, height: 1080 };
}

export class DigUpMediaUnderstandingPipeline {
  public getWorker(): Promise<Tesseract.Worker> {
    return getOcrWorker();
  }

  public terminate(): Promise<void> {
    return terminateOcr();
  }

  /**
   * Process a screenshot using the DigUp Media Understanding Pattern:
   * 1. Spatial Card Chunking
   * 2. Bounded Local OCR
   * 3. Hybrid Lexical + Vector Retrieval
   * 4. Direct Canonical Slug Resolution
   */
  public async processScreenshot(filePath: string, fullOcrText?: string): Promise<DigUpPipelineResult> {
    const startTime = performance.now();
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const dims = getImageDimensions(filePath);

    // Windows OCR reads the whole screenshot once; regions are then cut from its word boxes.
    // Tesseract (one recognize per region) is the fallback when it is unavailable.
    const winOcr = await recognizeWindows(filePath);
    if (winOcr && fullOcrText === undefined) fullOcrText = fullText(winOcr);
    let worker: Tesseract.Worker | null = null;
    const readRegion = async (rectangle: Rect): Promise<string> => {
      if (winOcr) return textInRect(winOcr, rectangle);
      worker ??= await this.getWorker();
      return (await worker.recognize(filePath, { rectangle })).data.text || '';
    };

    // 1. Fast Anchor / Header Scan to classify layout template
    // Read the top 15% header strip
    const headerRect = {
      left: Math.round(0.05 * dims.width),
      top: 0,
      width: Math.round(0.90 * dims.width),
      height: Math.round(0.18 * dims.height)
    };

    let headerText = '';
    try {
      headerText = await readRegion(headerRect);
    } catch (err) {
      console.warn('[DigUpPipeline] Header OCR warning:', err);
    }

    const layoutType = spatialChunker.classifyLayout(headerText, dims, fullOcrText);
    const hasWindowTitle = headerText.toUpperCase().includes('WARFRAME') || dims.height >= 480;

    // 2. Spatial Card Chunking: Generate Card Grid Bounding Boxes
    let chunks: CardChunk[] = [];
    if (layoutType === 'FOUNDRY') {
      chunks = spatialChunker.generateFoundryChunks(dims, hasWindowTitle);
    } else {
      // Inventory Grid: 6 columns x 3 or 4 rows
      // If height < 300, it's a 2-row crop (like 161318)
      const numRows = dims.height < 320 ? 2 : dims.height < 450 ? 3 : 4;
      chunks = spatialChunker.generateInventoryChunks(dims, numRows, hasWindowTitle);
    }

    const detectedCards: DigUpParsedCard[] = [];
    const aggregatedItems = new Map<string, InventoryItem>();

    // 3. Process Isolated Card Chunks
    for (const chunk of chunks) {
      try {
        // Recognize Title Sub-region
        const rawTitle = (await readRegion(chunk.titleBox)).replace(/\n/g, ' ').trim();
        if (rawTitle.length < 2) continue;

        // Hybrid Lexical + Vector Retrieval with N-gram Fallback
        const match = hybridIndex.queryCardText(rawTitle, 0.65);
        if (!match) continue;

        // Skip non-tradable crafting materials / resources
        const isResource =
          match.item.type === 'Resource' ||
          match.item.category === 'Resource' ||
          match.item.category === 'Misc' ||
          match.item.tradable === false ||
          /^(?:rubedo|ferrite|morphics|argon\s*crystal|control\s*module|nano\s*spores|plastids|polymer\s*bundle|alloy\s*plate|circuits|gallium|neural\s*sensors|neurodes|orokin\s*cell|tellurium|cryotic|oxium|detonite\s*ampule|fieldron\s*sample|mutagen\s*sample)$/i.test(match.matchedName);
        if (isResource) continue;

        // Disallow generic single-word component noise unless high confidence
        if (['Chassis', 'Systems', 'Neuroptics', 'Blueprint', 'Prime'].includes(match.matchedName) && match.score < 0.95) {
          continue;
        }

        // Parse Quantity and Rank
        let quantity = 1;
        let rank: number | undefined;
        let isMastered = false;

        // Check if title contains rank e.g. "[30]"
        const rankMatch = rawTitle.match(/\[(\d+)\]|\((\d+)\)/);
        if (rankMatch) {
          rank = parseInt(rankMatch[1] || rankMatch[2], 10);
          if (rank === 30) isMastered = true;
        }

        // If card has badgeBox, recognize badge text (quantity / blueprint status)
        let rawBadge = '';
        if (chunk.badgeBox) {
          rawBadge = (await readRegion(chunk.badgeBox)).replace(/\n/g, ' ').trim();

          const qtyMatch = rawBadge.match(/(?:x\s*(\d+)|\b(\d+)\s*x\b|\b(\d+)\s*(?:BLUEPRINTS?|BLUEFANTS?|BLUE|LEFT))/i) ||
                           rawTitle.match(/(?:x\s*(\d+)|\b(\d+)\s*x\b)/i);
          if (qtyMatch) {
            quantity = parseInt(qtyMatch[1] || qtyMatch[2] || qtyMatch[3], 10);
          }
          if (/mastered|owned/i.test(rawBadge)) {
            isMastered = true;
          }
        }

        const catItem = match.item;
        // Mods and arcanes: the rank is part of what is traded (R0 vs max are separate listings)
        if (catItem.maxRank) {
          rank = parseModRank(`${rawTitle} ${rawBadge}`, catItem.maxRank);
          isMastered = false;
        }
        const itemId = `inv_${match.canonicalSlug}${rank !== undefined ? `_${rank}` : ''}`;

        const invItem: InventoryItem = {
          id: itemId,
          name: catItem.name,
          slug: match.canonicalSlug,
          category: (catItem.category as any) || 'Primary',
          quantity: Math.max(1, quantity),
          rank: rank,
          isMastered: Boolean(isMastered || (rank === 30 && !catItem.maxRank)),
          requiredMR: catItem.masteryReq || 0,
          ducatValue: catItem.ducats || 0,
          platPrice: 0,
          isVaulted: Boolean(catItem.vaulted),
          isTradeable: catItem.tradable !== false,
          rarity: (catItem.ducats === 100 ? 'Rare' : catItem.ducats === 45 ? 'Uncommon' : 'Common'),
          sourceScreenshot: filePath,
          updatedAt: new Date().toISOString()
        };

        detectedCards.push({
          chunkId: chunk.id,
          row: chunk.row,
          col: chunk.col,
          rawTitleText: rawTitle,
          rawBadgeText: rawBadge,
          matchedItem: match,
          quantity: invItem.quantity,
          rank: invItem.rank,
          isMastered: invItem.isMastered
        });

        // Deduplicate into aggregated inventory
        const existing = aggregatedItems.get(invItem.id);
        if (existing) {
          existing.quantity = Math.max(existing.quantity, invItem.quantity);
          if (invItem.isMastered) existing.isMastered = true;
          if (invItem.rank !== undefined) existing.rank = invItem.rank;
        } else {
          aggregatedItems.set(invItem.id, invItem);
        }
      } catch (err) {
        console.warn(`[DigUpPipeline] Error processing card ${chunk.id}:`, err);
      }
    }

    // 4. Foundry Multi-Line Scanner: Scan full OCR lines for any Prime parts spanning cards
    if (layoutType === 'FOUNDRY' && fullOcrText) {
      const lines = fullOcrText.split('\n').map(l => l.trim()).filter(l => l.length > 3);
      for (const line of lines) {
        const segments = line.split(/[_\/|•—\-]+/).map(s => s.trim()).filter(s => s.length > 3);
        for (const seg of segments) {
          const tokens = seg.split(/\s+/).filter(t => t.length > 1);
          const used = new Set<number>();
          for (let len = Math.min(tokens.length, 5); len >= 3; len--) {
            for (let i = 0; i <= tokens.length - len; i++) {
              let alreadyUsed = false;
              for (let j = i; j < i + len; j++) {
                if (used.has(j)) { alreadyUsed = true; break; }
              }
              if (alreadyUsed) continue;

              const phrase = tokens.slice(i, i + len).join(' ');
              const match = hybridIndex.queryCardText(phrase, 0.80);
              if (match && match.score >= 0.85) {
                // 1. Skip non-tradable crafting materials / resources
                const isResource =
                  match.item.type === 'Resource' ||
                  match.item.category === 'Resource' ||
                  match.item.category === 'Misc' ||
                  match.item.tradable === false ||
                  /^(?:rubedo|ferrite|morphics|argon\s*crystal|control\s*module|nano\s*spores|plastids|polymer\s*bundle|alloy\s*plate|circuits|gallium|neural\s*sensors|neurodes|orokin\s*cell|tellurium|cryotic|oxium|detonite\s*ampule|fieldron\s*sample|mutagen\s*sample)$/i.test(match.matchedName);
                if (isResource) continue;

                // 2. Skip Base Warframes if the line/segment is a component description ("Chassis component of the Valkyr Prime Warframe")
                const hasComponentInName = /chassis|systems|neuroptics|blueprint/i.test(match.matchedName);
                if (match.item.category === 'Warframes') {
                  const isComponentDescription = /component\s*of|chassis|systems|neuroptics|blueprint/i.test(seg);
                  if (!hasComponentInName && isComponentDescription) {
                    continue;
                  }
                  if (!match.item.name.includes('Prime') && !hasComponentInName) {
                    continue;
                  }
                }

                // 3. If it's a base Prime Warframe without a component suffix, check if aggregatedItems already has ANY component for it
                if (!hasComponentInName) {
                  const baseSlug = match.canonicalSlug;
                  const hasExistingComponent = Array.from(aggregatedItems.keys()).some(k => k.startsWith(`inv_${baseSlug}_`));
                  if (hasExistingComponent) {
                    continue;
                  }
                }

                for (let j = i; j < i + len; j++) used.add(j);
                const itemKey = `inv_${match.canonicalSlug}`;
                if (!aggregatedItems.has(itemKey)) {
                  aggregatedItems.set(itemKey, {
                    id: itemKey,
                    name: match.matchedName,
                    slug: match.canonicalSlug,
                    category: (match.item.category as any) || 'Primary',
                    quantity: 1,
                    isMastered: false,
                    requiredMR: match.item.masteryReq || 0,
                    ducatValue: match.item.ducats || 0,
                    platPrice: 0,
                    isVaulted: Boolean(match.item.vaulted),
                    isTradeable: match.item.tradable !== false,
                    rarity: match.item.ducats === 100 ? 'Rare' : match.item.ducats === 45 ? 'Uncommon' : 'Common',
                    sourceScreenshot: filePath,
                    updatedAt: new Date().toISOString()
                  });
                }
              }
            }
          }
        }
      }
    }

    const latencyMs = performance.now() - startTime;

    return {
      sourceFile: filePath,
      layoutType,
      dimensions: dims,
      chunksEvaluated: chunks.length,
      itemsDetected: Array.from(aggregatedItems.values()),
      cards: detectedCards,
      latencyMs,
      usedAI: false
    };
  }
}

export const digupPipeline = new DigUpMediaUnderstandingPipeline();
