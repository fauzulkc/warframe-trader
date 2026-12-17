import fs from 'fs';
import os from 'os';
import path from 'path';
import { recognizeWindows, fragments, fullText, type WinFragment } from './windows_ocr';
import { recognizeText } from './ocr_engine';
import { loadImage, upscale, crop, toPng, prepareForOcr, type RgbaImage } from './image';
import { parseRivenText, matchRivenTitle, type ParsedRiven } from './riven_parser';

/**
 * Reads riven cards from a screenshot. A screen can hold several cards (the reroll screen shows the
 * old and new roll, the mod grid shows neighbours) and unrelated text, so instead of parsing the whole
 * page top to bottom we find each riven title and keep only the text stacked under it in the same column.
 */

export interface RivenRead {
  /** Text of the chosen card, title first. */
  text: string;
  parsed: ParsedRiven;
  /** Other cards found on the same screen, best first. */
  others: ParsedRiven[];
}

interface Block {
  text: string;
  /** Title text height in OCR pixels; the focused card is drawn largest. */
  lineHeight: number;
  box: { x0: number; x1: number; bottom: number };
}

// Windows OCR wants text ~20px tall; cropped cards and thumbnails are enlarged to this width first.
const MIN_OCR_WIDTH = 1600;

function writeTemp(img: RgbaImage): string {
  const file = path.join(os.tmpdir(), `wft_riven_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);
  fs.writeFileSync(file, toPng(img));
  return file;
}

function cardBlocks(frags: WinFragment[]): Block[] {
  const sorted = [...frags].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const used = new Set<WinFragment>();
  const titles: { text: string; frags: WinFragment[] }[] = [];

  for (const f of sorted) {
    if (used.has(f)) continue;
    const h = f.y1 - f.y0;
    let text = f.text;
    const parts = [f];
    // Long titles wrap after the hyphen: "Mutalist Quanta Insi-" / "cronidex"
    if (/-$/.test(text)) {
      const next = sorted.find(g => g !== f && g.y0 >= f.y1 - h * 0.3 && g.y0 < f.y1 + h * 1.2 && g.x0 < f.x1 && g.x1 > f.x0);
      if (next) {
        text += next.text;
        parts.push(next);
      }
    }
    if (matchRivenTitle(text)) {
      titles.push({ text, frags: parts });
      parts.forEach(p => used.add(p));
    }
  }

  return titles.map(({ text, frags: parts }) => {
    const h = parts[0].y1 - parts[0].y0;
    const x0 = Math.min(...parts.map(p => p.x0));
    const x1 = Math.max(...parts.map(p => p.x1));
    const cx = (x0 + x1) / 2;
    const half = Math.max((x1 - x0) / 2, h * 3) * 1.3;
    let bottom = Math.max(...parts.map(p => p.y1));

    const column: WinFragment[] = [];
    for (const g of sorted) {
      if (used.has(g) || g.y0 < bottom - h * 0.3) continue;
      const gcx = (g.x0 + g.x1) / 2;
      if (gcx < cx - half || gcx > cx + half) continue;
      const gh = g.y1 - g.y0;
      if (gh > h * 2.2 || gh < h * 0.35) continue;
      if (g.y0 - bottom > h * 2.2) break;
      column.push(g);
      bottom = Math.max(bottom, g.y1);
    }

    // Fragments on one row ("MR 8" … "↻10") become one line, left to right.
    const rows: WinFragment[][] = [];
    for (const g of column) {
      const row = rows.find(r => Math.abs((r[0].y0 + r[0].y1) / 2 - (g.y0 + g.y1) / 2) < h * 0.5);
      if (row) row.push(g);
      else rows.push([g]);
    }
    const lines = rows.map(r => r.sort((a, b) => a.x0 - b.x0).map(g => g.text).join(' '));
    // Bottom of the last stat line: the MR row (when read at all) comes after it.
    const statRows = rows.filter(r => r.some(g => /[a-z]{3}/i.test(g.text) && !/\bMR\b/.test(g.text)));
    const statBottom = statRows.length ? Math.max(...statRows[statRows.length - 1].map(g => g.y1)) : bottom;
    return { text: [text, ...lines].join('\n'), lineHeight: h, box: { x0: cx - half, x1: cx + half, bottom: statBottom } };
  });
}

const score = (p: ParsedRiven, block: Block) =>
  ((p.positiveStats?.length ?? 0) + (p.negativeStat ? 1 : 0)) * 10 + (p.mrFound ? 3 : 0) + block.lineHeight / 10;

export async function readRivenImage(filePath: string): Promise<RivenRead> {
  let img: RgbaImage | null = null;
  try {
    img = loadImage(filePath);
  } catch {
    // Formats loadImage can't decode go to the OCR engine as they are.
  }
  const temps: string[] = [];
  let ocrImg = img;
  let ocrPath = filePath;
  if (img && img.width < MIN_OCR_WIDTH) {
    // Past 3× the letters blur and Windows OCR starts dropping short lines ("x1.06 Damage to Grineer").
    ocrImg = upscale(img, Math.min(3, Math.ceil(MIN_OCR_WIDTH / img.width)));
    ocrPath = writeTemp(ocrImg);
    temps.push(ocrPath);
  }

  try {
    const win = await recognizeWindows(ocrPath);
    if (!win) {
      const text = await recognizeText(ocrPath);
      return { text, parsed: parseRivenText(text), others: [] };
    }
    const blocks = cardBlocks(fragments(win));
    if (!blocks.length) {
      const text = fullText(win);
      return { text, parsed: parseRivenText(text), others: [] };
    }

    const reads = blocks.map(block => ({ block, text: block.text, parsed: parseRivenText(block.text) }));
    reads.sort((a, b) => score(b.parsed, b.block) - score(a.parsed, a.block));

    // The MR / reroll row sits on the card's frame art and is often missed: read that strip again, enlarged.
    const best = reads[0];
    if (!best.parsed.mrFound && ocrImg && best.parsed.positiveStats?.length) {
      const { x0, x1, bottom } = best.block.box;
      const h = best.block.lineHeight;
      const strip = prepareForOcr(crop(ocrImg, { x0, x1, y0: bottom, y1: bottom + h * 3.5 }), Math.max(1, Math.min(3, Math.round(75 / h))));
      const stripPath = writeTemp(strip);
      temps.push(stripPath);
      const stripOcr = await recognizeWindows(stripPath);
      if (process.env.WFT_RIVEN_DEBUG) console.log('[riven strip]', { x0, x1, bottom, h }, stripOcr && fullText(stripOcr));
      if (stripOcr) {
        const text = `${best.text}\n${fullText(stripOcr)}`;
        const reparsed = parseRivenText(text);
        if (reparsed.mrFound) Object.assign(best, { text, parsed: reparsed });
      }
    }

    return { text: best.text, parsed: best.parsed, others: reads.slice(1).filter(r => r.parsed.positiveStats?.length).map(r => r.parsed) };
  } finally {
    for (const t of temps) fs.rm(t, () => undefined);
  }
}
