import { crop, isolateGoldText, loadImage, prepareForOcr, textColour, toPng, upscale, type RgbaImage } from './image';
import { recognizeLines, type OcrLine } from './ocr_engine';
import { hybridIndex, normalizeText, levenshteinRatio, GENERIC_COMPONENT_TOKENS } from './hybrid_matcher';
import { catalog, type CatalogItem } from './catalog';
import { parseModRank } from './mod_rank';
import { recognizeWindows, fragments, type WinOcrResult } from './windows_ocr';

type Box = { x0: number; y0: number; x1: number; y1: number };
/** A Windows label match at or above this score skips the zoomed Tesseract re-read. */
const WIN_CONFIDENT = 0.9;
const toRect =(b: Box) => ({ left: b.x0, top: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 });
/** Text Windows OCR saw inside a box, top to bottom ('' when it saw nothing there). */
const winText = (win: WinOcrResult, b: Box) => fragments(win, toRect(b)).sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0).map(f => f.text).join(' ').trim();

/**
 * Reads a Warframe grid screen (Inventory, Foundry, Void Relics) without
 * assuming where the cards are:
 *   1. upscale the capture so ~8px window text becomes readable, and run OCR
 *      in sparse-text mode at two scales (each catches words the other drops);
 *   2. join text fragments that sit under each other / next to each other into
 *      card labels, by position;
 *   3. match each label to the catalog (relics by their code, others fuzzily);
 *   4. attach the stack count, rank and "N BLUEPRINTS LEFT" that sit around
 *      the label, and drop greyed-out labels of items you don't own.
 */

export type GridScreen = 'FOUNDRY' | 'RELICS' | 'INVENTORY' | 'UNKNOWN';

export interface CardRead {
  name: string;
  item: CatalogItem;
  quantity: number;
  rank?: number;
  mastered: boolean;
  score: number;
  label: string;
  x: number; // label centre, original-image pixels
  y: number;
  top: number; // label top edge
  left: number; // label left edge
}

export interface ScreenRead {
  screen: GridScreen;
  cards: CardRead[];
  text: string; // everything read, top to bottom (for Riven / fallback parsing)
}

interface Frag extends OcrLine {
  cx: number;
  h: number;
  pass: number;
}

/** Brightest-15% luminance of relic art: owned ≈ 150, unowned ghosts ≈ 50 (measured on fixtures). */
const OWNED_ART_MIN_LUM = 95;

const RELIC_ERAS = ['Lith', 'Meso', 'Neo', 'Axi', 'Requiem'];
const NON_ITEM = /^(prime parts?|weapons?|warframes?|sell price|search|total|sell items|only sellable|exit|components|foundry|inventory|refinement|collected|radiant \d|visit varzia|select|acquire|rush|build|warframe slot|weapon slots?|not enough components|items from your|inventory to sell|preview|mastered|owned|\d+h|\d+ hours?)\b/i;

/** Which items a screen can show at all; keeps UI words ("SELECT" → Reflect) out. */
type Allow = (item: CatalogItem, name: string) => boolean;

/** Scale so small window captures reach ~3.4k px wide; full-HD captures get less. */
function scaleFor(img: RgbaImage): number[] {
  const base = Math.max(1, Math.min(6, 3400 / img.width));
  return base >= 3 ? [base, Math.max(2, base - 1)] : [base, base * 1.25];
}

/** Windows OCR's whole-screen read as one more pass (already in source pixels). */
const WIN_PASS = 2;
function winFragments(win: WinOcrResult): Frag[] {
  return fragments(win).map(f => ({ ...f, cx: (f.x0 + f.x1) / 2, h: Math.max(1, f.y1 - f.y0), pass: WIN_PASS }));
}

async function readFragments(img: RgbaImage): Promise<Frag[]> {
  const all: Frag[] = [];
  for (const [pass, scale] of scaleFor(img).entries()) {
    const lines = await recognizeLines(toPng(prepareForOcr(img, scale)), '11');
    for (const l of lines) {
      const text = l.text.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const f = { ...l, text, x0: l.x0 / scale, x1: l.x1 / scale, y0: l.y0 / scale, y1: l.y1 / scale };
      all.push({ ...f, cx: (f.x0 + f.x1) / 2, h: Math.max(1, f.y1 - f.y0), pass });
    }
  }
  return all;
}

function classify(text: string): GridScreen {
  if (/void\s*relics|refinement|\brelic\b.*\brelic\b/i.test(text)) return 'RELICS';
  if (/foundry|blueprints?\s*left|not enough components/i.test(text)) return 'FOUNDRY';
  if (/inventory|sell price|prime parts|\[\d{1,2}\]/i.test(text)) return 'INVENTORY';
  return 'UNKNOWN';
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** One pass's fragments → label blocks (fragments stacked or adjacent under one card). */
function groupBlocks(frags: Frag[], lineH: number): Frag[][] {
  const words = frags
    .filter(f => /[a-z]{2}/i.test(f.text) && f.confidence >= 20 && !NON_ITEM.test(f.text))
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const blocks: Frag[][] = [];
  for (const f of words) {
    const home = blocks.find(b => {
      const last = b[b.length - 1];
      const bx0 = Math.min(...b.map(p => p.x0)), bx1 = Math.max(...b.map(p => p.x1));
      const sameRow = Math.abs(f.y0 - last.y0) < lineH * 0.6;
      const gapX = f.x0 > bx1 ? f.x0 - bx1 : bx0 > f.x1 ? bx0 - f.x1 : 0;
      // A label ending in a rank ("Attica [30]") is complete; the next word on the row is the next card.
      const rightmost = [...b].sort((p, q) => q.x1 - p.x1)[0];
      if (sameRow) return gapX < lineH * 1.6 && !(f.x0 > bx1 && /[\])]\s*$/.test(rightmost.text));
      const below = f.y0 - Math.max(...b.map(p => p.y1));
      const overlap = Math.min(bx1, f.x1) - Math.max(bx0, f.x0);
      const centred = Math.abs(f.cx - (bx0 + bx1) / 2) < Math.max(bx1 - bx0, f.x1 - f.x0) * 0.6;
      return below > -lineH * 0.4 && below < lineH * 0.9 && (overlap > 0 || centred);
    });
    if (home) home.push(f);
    else blocks.push([f]);
  }
  return blocks;
}

function blockText(block: Frag[], lineH: number): string {
  const rows: Frag[][] = [];
  for (const f of [...block].sort((a, b) => a.y0 - b.y0)) {
    const row = rows.find(r => Math.abs(r[0].y0 - f.y0) < lineH * 0.6);
    if (row) row.push(f);
    else rows.push([f]);
  }
  return rows.map(r => r.sort((a, b) => a.x0 - b.x0).map(f => f.text).join(' ')).join(' ');
}

// OCR swaps in relic codes: the first character is a letter, the rest digits.
const AS_LETTER: Record<string, string[]> = {
  '0': ['O'], '1': ['I', 'L'], '2': ['Z'], '5': ['S'], '6': ['G'], '8': ['B'], '4': ['A'], '€': ['C', 'E'], '£': ['E', 'L'],
  '¢': ['C'], 'c': ['C'], 'e': ['C', 'E'], 'v': ['V'], 'k': ['K'], '|': ['I', 'L'], '[': ['L'], 'u': ['V'], 'U': ['V']
};
const AS_DIGIT: Record<string, string> = {
  O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', i: '1', '|': '1', ']': '1', '[': '1', '}': '1', '!': '1',
  Z: '2', z: '2', S: '5', s: '5', B: '8', G: '6', A: '4', d: '4', T: '7', e: '2'
};
// Era words as OCR tends to mangle them.
const ERA_ALIASES: Record<string, string> = { lh: 'Lith', lt: 'Lith', lif: 'Lith', lth: 'Lith', ax: 'Axi', ad: 'Axi', neb: 'Neo', ne: 'Neo', nea: 'Neo', mes: 'Meso', mesa: 'Meso' };

function eraOf(word: string): string | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return null;
  const exact = RELIC_ERAS.find(e => e.toLowerCase() === w);
  if (exact) return exact;
  if (ERA_ALIASES[w]) return ERA_ALIASES[w];
  const close = RELIC_ERAS.find(e => w.length >= 3 && levenshteinRatio(w, e.toLowerCase()) >= 0.6);
  return close ?? null;
}

/** Every reading of a mangled code ("Z]" → Z1, "€3" → C3/E3) that names a real relic. */
function relicCandidates(era: string, raw: string): CatalogItem[] {
  const chars = raw.replace(/[^A-Za-z0-9|€£¢\[\]}!]/g, '');
  if (!chars || chars.length > 4) return [];
  const firsts = /[A-Z]/.test(chars[0]) ? [chars[0]] : (AS_LETTER[chars[0]] ?? [chars[0].toUpperCase()]);
  const rest = chars.slice(1).replace(/./g, ch => AS_DIGIT[ch] ?? ch);
  if (!/^\d{0,3}$/.test(rest)) return [];
  return firsts
    .map(f => catalog.findExact(`${era} ${f}${rest} Relic`))
    .filter((x): x is CatalogItem => Boolean(x));
}

function matchRelic(text: string): CatalogItem | null {
  const words = text.replace(/[(){}]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const era = eraOf(words[i]);
    if (!era) continue;
    if (era === 'Requiem') {
      const named = catalog.findExact(`Requiem ${words[i + 1] ?? ''} Relic`);
      if (named) return named;
      continue;
    }
    const code = words[i + 1];
    if (!code) continue;
    const hits = relicCandidates(era, code);
    if (hits.length) return hits[0];
  }
  return null;
}
const GENERIC = new Set([...GENERIC_COMPONENT_TOKENS, 'prime', 'set', 'relic', 'and', 'of', 'the']);

/**
 * A match must share a distinctive word with what was read ("Akbolto" in
 * "Akbolto Prime Barrel"); generic part words alone ("Prime", "Receiver")
 * would otherwise match whatever item happens to score best.
 */
function sharesDistinctiveWord(query: string, name: string): boolean {
  const q = normalizeText(query).split(' ').filter(t => t.length >= 3);
  const distinctive = normalizeText(name).split(' ').filter(t => t.length >= 2 && !GENERIC.has(t));
  if (!distinctive.length) return false; // the catalog entry is itself just a generic part name
  return distinctive.some(d => q.some(t => t === d || (Math.min(t.length, d.length) >= 4 && levenshteinRatio(t, d) >= 0.7)));
}

/**
 * "Akbolto Prime Ba" reads as the set; when the words after the set name are
 * the start of one of its parts ("Ba" → Barrel, "Rec" → Receiver), use the part.
 */
function completePart(setName: string, label: string): CatalogItem | null {
  const set = catalog.getPrimeSets().find(s => s.name === setName);
  if (!set?.components) return null;
  const setWords = normalizeText(setName).split(' ');
  const rest = normalizeText(label).split(' ').filter(t => t.length >= 2 && !setWords.some(w => levenshteinRatio(w, t) >= 0.7));
  if (!rest.length) return null;
  const tail = rest.join(' ');
  let best: { item: CatalogItem; score: number } | null = null;
  for (const comp of set.components) {
    const compWords = normalizeText(comp.name).split(' ').filter(w => !setWords.includes(w));
    for (const w of compWords) {
      const score = w.startsWith(tail.slice(0, Math.min(tail.length, w.length)))
        ? Math.min(1, tail.length / 3)
        : levenshteinRatio(tail.slice(0, w.length), w);
      if (score >= 0.6 && (!best || score > best.score)) {
        const full = comp.name.includes(setName) ? comp.name : `${setName} ${comp.name}`;
        const item = catalog.findExact(full);
        if (item) best = { item, score };
      }
    }
  }
  return best?.item ?? null;
}

function matchItem(text: string, screen: GridScreen, allow: Allow = () => true): { item: CatalogItem; name: string; score: number } | null {
  // Side-panel and button text ("SELECT ITEMS FROM YOUR INVENTORY") is never an item label.
  if (/\b(select|inventory|sell|items from|preview|total|exit)\b/i.test(text)) return null;
  const cleaned = text.replace(/\[[^\]]*\]?/g, ' ').replace(/\s+/g, ' ').trim();
  if (screen === 'RELICS' || /\b(lith|meso|neo|axi|requiem)\b/i.test(cleaned) || /\brelic\b/i.test(cleaned)) {
    const relic = matchRelic(cleaned);
    if (relic) return { item: relic, name: relic.name, score: 1 };
    if (screen === 'RELICS') return null;
  }
  const hit = hybridIndex.queryCardText(cleaned, 0.6);
  if (!hit || !sharesDistinctiveWord(cleaned, hit.matchedName)) return null;
  const item = hit.item;
  const isResource = item.type === 'Resource' || ['Resource', 'Resources', 'Misc', 'Node', 'Quests'].includes(item.category);
  if (isResource) return null;
  if (screen === 'FOUNDRY' && item.category === 'Relics') return null;
  const part = completePart(hit.matchedName, cleaned);
  if (part) return allow(part, part.name) ? { item: part, name: part.name, score: hit.score } : null;
  return allow(item, hit.matchedName) ? { item, name: hit.matchedName, score: hit.score } : null;
}

export async function readGridScreen(filePath: string): Promise<ScreenRead> {
  const img = loadImage(filePath);
  // Windows OCR when available (shared with the DigUp pipeline); Tesseract otherwise.
  // Tesseract's two scales plus Windows OCR (when available) as a third pass; label
  // regions merge and vote across all of them below.
  const [tessFrags, firstWin] = await Promise.all([readFragments(img), recognizeWindows(filePath)]);
  let win = firstWin;
  let frags = win ? [...tessFrags, ...winFragments(win)] : tessFrags;
  const sortedText = (fs: Frag[]) => [...fs].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0).map(f => f.text).join('\n');
  let text = sortedText(frags);
  const screen = classify(text);
  // Relic codes ("Lith C3") have real look-alikes, and Windows misreads them into
  // wrong-but-valid relics that outvote Tesseract: relic screens use Tesseract only.
  if (win && screen === 'RELICS') {
    win = null;
    frags = tessFrags;
    text = sortedText(frags);
  }
  const lineH = median(frags.filter(f => /[a-z]{3}/i.test(f.text)).map(f => f.h)) || 10;
  const isHeader = (re: RegExp) => frags.some(f => re.test(f.text.replace(/[^A-Za-z ]/g, '').trim()));
  const modsTab = isHeader(/^(MODS|ARCANES)$/);
  const primeTab = isHeader(/^PRIME PARTS?$/);
  const allow: Allow = (item, name) => {
    if ((item.category === 'Mods' || item.category === 'Arcanes') && !modsTab) return false;
    if (primeTab && !/\bprime\b/i.test(name)) return false;
    return true;
  };

  // Label blocks from each scale separately, merged by position into regions.
  const byPass = [...new Set(frags.map(f => f.pass))].map(p => frags.filter(f => f.pass === p));
  type Hit = CardRead & { block: Frag[]; box: { x0: number; y0: number; x1: number; y1: number }; votes: Map<string, number> };
  const regions: Hit[] = [];
  // Same card read twice: keep the better read; on a tie the more specific name
  // ("Akbolto Prime Barrel" over "Akbolto Prime") wins.
  const better = (a: { score: number; name: string }, b: { score: number; name: string }) => {
    // "Mirage Prime Neuroptics Blueprint" extends "Mirage Prime": the longer read saw more of the label.
    if (a.name.length > b.name.length && normalizeText(a.name).startsWith(normalizeText(b.name))) return a.score >= b.score - 0.2;
    if (b.name.length > a.name.length && normalizeText(b.name).startsWith(normalizeText(a.name))) return a.score > b.score + 0.2;
    return a.score > b.score + 0.05 || (Math.abs(a.score - b.score) <= 0.05 && a.name.length > b.name.length);
  };

  for (const passFrags of byPass) {
    for (const block of groupBlocks(passFrags, lineH)) {
      const label = blockText(block, lineH);
      if (!/[a-z]{3}/i.test(label)) continue;
      // The whole label first; single lines only when it fails (a block can swallow a stray word).
      let best = matchItem(label, screen, allow);
      if (!best && block.length > 1) {
        for (const f of block) {
          const m = f.text.split(' ').length >= 2 ? matchItem(f.text, screen, allow) : null;
          if (m && (!best || m.score > best.score)) best = m;
        }
      }
      if (process.env.WFT_DEBUG_LABELS) console.log(`[label] "${label}" → ${best?.name ?? '∅'}`);
      const box = {
        x0: Math.min(...block.map(f => f.x0)), x1: Math.max(...block.map(f => f.x1)),
        y0: Math.min(...block.map(f => f.y0)), y1: Math.max(...block.map(f => f.y1))
      };
      const x = (box.x0 + box.x1) / 2, y = (box.y0 + box.y1) / 2;
      const card: Hit = {
        name: best?.name ?? '', item: best?.item as CatalogItem, quantity: 1, mastered: false,
        score: best?.score ?? 0, label, x, y, top: box.y0, left: box.x0, block, box,
        votes: new Map(best ? [[best.name, 1]] : [])
      };
      const dup = regions.find(h => Math.abs(h.x - x) < lineH * 4 && Math.abs(h.y - y) < lineH * 2.5);
      if (!dup) regions.push(card);
      else {
        dup.box = { x0: Math.min(dup.box.x0, box.x0), x1: Math.max(dup.box.x1, box.x1), y0: Math.min(dup.box.y0, box.y0), y1: Math.max(dup.box.y1, box.y1) };
        if (best) dup.votes.set(best.name, (dup.votes.get(best.name) ?? 0) + 1);
        // Pieces of one wrapped label ("Mag Prime" over "Systems Blueprint") read as separate blocks: join them.
        if (screen !== 'RELICS' && dup.label !== label) {
          const joined = card.top < dup.top ? `${label} ${dup.label}` : `${dup.label} ${label}`;
          const m = matchItem(joined, screen, allow);
          if (m && m.name !== dup.name && better(m, dup) && m.name.length > dup.name.length) {
            Object.assign(dup, { name: m.name, item: m.item, score: m.score, label: joined });
            continue;
          }
        }
        if (best && (!dup.name || better(card, dup))) Object.assign(dup, { ...card, box: dup.box, votes: dup.votes });
      }
    }
  }

  // Second look: re-read every label region on its own, zoomed in further. A small
  // crop with one label gives Tesseract a clean line where the full screen was noisy.
  const zoom = Math.max(4, Math.min(8, 5200 / img.width));
  const named = regions.filter(r => r.name);
  const namedPitch = median(named.flatMap(a => {
    const right = named.filter(b => Math.abs(b.top - a.top) < lineH * 2 && b.x > a.x + lineH * 3).map(b => b.x - a.x);
    return right.length ? [Math.min(...right)] : [];
  })) || lineH * 10;
  for (const r of regions) {
    // Relic codes have look-alikes that are all real (C2/G2, P1/B1): always take a third read and vote.
    const bareSet = screen === 'INVENTORY' && catalog.getPrimeSets().some(s => s.name === r.name);
    if (r.name && r.score >= 0.97 && screen !== 'RELICS' && /\s/.test(r.name) && !bareSet) continue;
    // Long Prime part names wrap to three lines; look far enough down to see them all.
    // One card wide (neighbouring labels stay out), tall enough for three-line names.
    const half = screen === 'FOUNDRY' ? lineH * 2.5 : Math.max(lineH * 2, namedPitch * 0.48);
    const box = screen === 'FOUNDRY'
      ? { x0: r.box.x0 - half, x1: r.box.x1 + half, y0: r.box.y0 - lineH * 0.5, y1: r.box.y1 + lineH * 2.6 }
      : { x0: r.x - half, x1: r.x + half, y0: r.box.y0 - lineH * 0.5, y1: r.box.y1 + lineH * 2.6 };
    const { text, match: m } = await readLabel(img, box, zoom, screen, allow, better, win);
    if (process.env.WFT_DEBUG_LABELS) console.log(`[zoom] "${r.label}" → "${text}" → ${m?.name ?? '∅'}`);
    if (m && screen === 'RELICS') {
      r.votes.set(m.name, (r.votes.get(m.name) ?? 0) + 1.5); // the zoomed read is the clearest
      const [winner] = [...r.votes.entries()].sort((a, b) => b[1] - a[1])[0];
      if (winner !== r.name) Object.assign(r, { name: winner, item: catalog.findExact(winner)!, score: 1 });
    } else if (m && (!r.name || better(m, r))) Object.assign(r, { name: m.name, item: m.item, score: m.score, label: `${r.label} ${text}` });
  }
  const hits = regions.filter(r => r.name);

  // Grid completion: cards sit on a lattice. Columns and rows come from the cards
  // already found; every empty slot gets its own zoomed read (labels the full-screen
  // pass missed entirely).
  await fillGridGaps(regions, hits, img, screen, lineH, better, allow, win);

  // A half-read label ("Fang") on the same card as a full one ("Fang Prime Blade") is the same card.
  const cardPitch = median(hits.flatMap(a => {
    const right = hits.filter(b => Math.abs(b.top - a.top) < lineH * 2 && b.x > a.x + lineH * 3).map(b => b.x - a.x);
    return right.length ? [Math.min(...right)] : [];
  })) || lineH * 10;
  // The same card read twice (one read caught "[30]", the other didn't) is one card.
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    const twin = hits.find((g, j) => j < i && g.name === h.name && Math.abs(g.x - h.x) < cardPitch * 0.5 && Math.abs(g.top - h.top) < lineH * 3);
    if (twin) {
      if (twin.rank === undefined && h.rank !== undefined) twin.rank = h.rank;
      twin.label = `${twin.label} ${h.label}`;
      hits.splice(i, 1);
    }
  }
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    const short = normalizeText(h.name);
    const covered = hits.some(g => g !== h && normalizeText(g.name).startsWith(`${short} `) &&
      Math.abs(g.x - h.x) < cardPitch * 0.4 && Math.abs(g.top - h.top) < lineH * 3);
    if (covered) hits.splice(i, 1);
  }
  // Unowned relics keep their gold name but the relic art above it is a dark ghost
  // (with an eye icon). Owned art is bright, so compare the brightest art pixels.
  const relicPitch = median(hits.flatMap(a => {
    const right = hits.filter(b => Math.abs(b.y - a.y) < lineH && b.x > a.x + lineH * 3).map(b => b.x - a.x);
    return right.length ? [Math.min(...right)] : [];
  })) || lineH * 10;
  const owned = hits.filter(h => {
    if (screen !== 'RELICS') return true;
    const art = textColour(img, {
      x0: Math.floor(h.x - relicPitch * 0.25), x1: Math.ceil(h.x + relicPitch * 0.25),
      y0: Math.floor(h.top - relicPitch * 0.6), y1: Math.floor(h.top - lineH * 0.3)
    });
    if (process.env.WFT_DEBUG_LABELS) console.log(`[owned] ${h.name}: art lum ${art.lum.toFixed(0)}`);
    return art.lum > OWNED_ART_MIN_LUM;
  });
  await attachCounts(owned, frags, screen, lineH, img, win);

  return {
    screen,
    cards: owned.map(({ block, box, votes, ...card }) => card),
    text
  };
}
/**
 * Read one label crop twice — contrast-stretched grayscale and a gold-text-only
 * mask (artwork behind the label falls away) — and keep the better match.
 */
async function readLabel(
  img: RgbaImage, box: { x0: number; y0: number; x1: number; y1: number }, zoom: number, screen: GridScreen, allow: Allow,
  better: (a: { score: number; name: string }, b: { score: number; name: string }) => boolean,
  win: WinOcrResult | null = null
): Promise<{ text: string; match: ReturnType<typeof matchItem> }> {
  let best: { text: string; match: ReturnType<typeof matchItem> } = { text: '', match: null };
  if (win) {
    // The whole-screen Windows read already covers this box. A confident match is kept;
    // nothing read, a weak or missing match, and every relic (codes have real
    // look-alikes: C2/G2, P1/B1) also get the zoomed Tesseract reads.
    const text = winText(win, box);
    const match = text ? matchItem(text, screen, allow) : null;
    if (match && match.score >= WIN_CONFIDENT && screen !== 'RELICS') return { text, match };
    best = { text, match };
  }
  const region = crop(img, box);
  const variants = [prepareForOcr(region, zoom), isolateGoldText(upscale(region, zoom))];
  for (const v of variants) {
    const text = (await recognizeLines(toPng(v), '6')).map(l => l.text).join(' ').replace(/\s+/g, ' ').trim();
    const match = text ? matchItem(text, screen, allow) : null;
    if (!best.text) best = { text, match };
    if (match && (!best.match || better(match, best.match))) best = { text, match };
  }
  return best;
}

function cluster(values: number[], tol: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const g = groups[groups.length - 1];
    if (g && v - g[g.length - 1] <= tol) g.push(v);
    else groups.push([v]);
  }
  return groups.map(g => g.reduce((n, v) => n + v, 0) / g.length);
}

async function fillGridGaps(
  regions: any[], hits: any[], img: RgbaImage, screen: GridScreen, lineH: number,
  better: (a: { score: number; name: string }, b: { score: number; name: string }) => boolean,
  allow: Allow,
  win: WinOcrResult | null
) {
  if (hits.length < 3 || screen === 'UNKNOWN') return;
  const anchorX = (h: any) => (screen === 'FOUNDRY' ? h.left : h.x);
  const xs = cluster(hits.map(anchorX), lineH * 3);
  const tops = cluster(hits.map(h => h.top), lineH * 2);
  if (xs.length < 2 && tops.length < 2) return;
  const pitchX = xs.length > 1 ? median(xs.slice(1).map((x, i) => x - xs[i])) : lineH * 12;
  const zoom = Math.max(4, Math.min(8, 5200 / img.width));

  for (const top of tops) {
    for (const x of xs) {
      const taken = hits.some(r => Math.abs(anchorX(r) - x) < pitchX * 0.3 && Math.abs(r.top - top) < lineH * 2);
      if (taken) continue;
      const box = screen === 'FOUNDRY'
        ? { x0: x - lineH, x1: x + pitchX * 0.75, y0: top - lineH * 0.4, y1: top + lineH * 1.8 }
        : { x0: x - pitchX * 0.48, x1: x + pitchX * 0.48, y0: top - lineH * 0.4, y1: top + lineH * 2.8 };
      if (box.y1 > img.height || box.x0 < 0 || box.x1 > img.width) continue;
      const { text, match: m } = await readLabel(img, box, zoom, screen, allow, better, win);
      if (process.env.WFT_DEBUG_LABELS) console.log(`[gap] ${Math.round(x)},${Math.round(top)} "${text}" → ${m?.name ?? '∅'}`);
      if (!m) continue;
      const card = {
        name: m.name, item: m.item, quantity: 1, mastered: false, score: m.score, label: text,
        x: screen === 'FOUNDRY' ? x + pitchX * 0.3 : x, y: top + lineH, top, left: screen === 'FOUNDRY' ? x : x - pitchX * 0.3,
        block: [], box, votes: new Map([[m.name, 1]])
      };
      const near = hits.find(h => Math.abs(anchorX(h) - x) < pitchX * 0.3 && Math.abs(h.top - top) < lineH * 2);
      if (near) { if (better(card, near)) Object.assign(near, card); }
      else hits.push(card);
    }
  }
}

/** Stack counts ("x34", "✓ 2"), ranks ("[30]", mod ranks) and Foundry "N BLUEPRINTS LEFT". */
async function attachCounts(cards: CardRead[], frags: Frag[], screen: GridScreen, lineH: number, img: RgbaImage, win: WinOcrResult | null) {
  // Read a small region: Windows text first, a zoomed Tesseract pass when it has no usable answer.
  const readSmall = async (box: Box, ok: (text: string) => boolean, whitelist = '') => {
    if (win) {
      const text = winText(win, box);
      if (ok(text)) return text;
    }
    const lines = await recognizeLines(toPng(prepareForOcr(crop(img, box), Math.max(4, Math.min(8, 5200 / img.width)))), '6', whitelist);
    return lines.map(l => l.text).join(' ');
  };
  const pitchX = median(cards.flatMap(a => {
    const right = cards.filter(b => Math.abs(b.y - a.y) < lineH && b.x > a.x + lineH * 3).map(b => b.x - a.x);
    return right.length ? [Math.min(...right)] : [];
  })) || lineH * 10;
  const pitchY = median(cards.flatMap(a => {
    const down = cards.filter(b => Math.abs(b.x - a.x) < pitchX * 0.4 && b.y > a.y + lineH * 2).map(b => b.y - a.y);
    return down.length ? [Math.min(...down)] : [];
  })) || lineH * 10;

  for (const card of cards) {
    const rank = card.label.match(/\[(\d{1,2})\]?/);
    if (card.item.maxRank) {
      card.rank = parseModRank(card.label, card.item.maxRank);
    } else if (rank) {
      card.rank = Number(rank[1]);
      card.mastered = card.rank === 30;
    }

    if (screen === 'FOUNDRY') {
      const left = frags
        .map(f => ({ f, m: f.text.match(/(\d{1,3})\s*B\w*\s*(?:L\w*)?$/i) ?? f.text.match(/(\d{1,3})\s*BLUE/i) }))
        .filter(({ f, m }) => m && /blue|left|bluep/i.test(f.text) && f.y0 > card.y && f.y0 - card.y < pitchY * 0.95 &&
          f.cx > card.x - pitchX * 0.75 && f.cx < card.x + pitchX * 0.75)
        .sort((a, b) => (a.f.y0 - card.y) - (b.f.y0 - card.y));
      // Read the "N BLUEPRINTS LEFT" line under the title on its own.
      const stripText = await readSmall({
        // Start right of the build-time text ("12 HOURS") so its letters don't swallow the count.
        x0: card.left + pitchX * 0.06, x1: card.left + pitchX * 0.66,
        y0: card.top + pitchY * 0.42, y1: card.top + pitchY * 0.8
      }, t => /\bBLUEPRINTS?\b/i.test(t));
      // "4 BLUEPRINTS LEFT" — the number must sit right before the word (material counts like
      // "218651/1250" share the line); OCR often turns a lone 1 into I or l.
      const counted = stripText.match(/(?:^|\s)([0-9Il|]{1,3})\s*BL?U?E?P?R?I?N?T(S)?\b/i) ?? stripText.match(/(?:^|\s)([0-9Il|]{1,3})\s*BLUE\w*/i);
      const n = counted ? counted[1].replace(/[Il|]/g, '1') : /\bBLUEPRINT\s+LEFT/i.test(stripText) ? '1' : left[0]?.m?.[1];
      if (process.env.WFT_DEBUG_LABELS) console.log(`[left] ${card.name}: "${stripText}" | frags: ${left.map(x => x.f.text).join(' | ') || '∅'}`);
      if (n) card.quantity = Number(n);
      card.mastered = frags.some(f => /mastered/i.test(f.text) && Math.abs(f.y0 - card.y) < pitchY * 0.6 && Math.abs(f.cx - card.x) < pitchX * 0.6);
      continue;
    }

    // Weapons and Warframes never stack; only parts, blueprints, relics, mods and arcanes carry a count.
    const stackable = Boolean(card.item.setName) || /blueprint|relic/i.test(card.name) ||
      ['Relics', 'Mods', 'Arcanes', 'Misc', 'Resources', 'Components', 'Fish'].includes(card.item.category);
    if (!stackable) continue;

    // Grid badge: a small "x34" / "✓ 2" in the card's top-left corner. Read that
    // corner on its own with a digits-only whitelist; stray digits elsewhere are ignored.
    const BADGE = /(?:^|[xX\s])(\d{1,3})\b/;
    const badgeText = await readSmall({
      x0: card.x - pitchX * 0.52, x1: card.x - pitchX * 0.1,
      y0: card.top - pitchY * 0.7, y1: card.top - pitchY * 0.36
    }, t => BADGE.test(t), 'xX0123456789');
    const digits = badgeText.match(BADGE);
    if (process.env.WFT_DEBUG_LABELS) console.log(`[badge] ${card.name}: "${badgeText}"`);
    if (digits) {
      const n = Number(digits[1]);
      if (n > 1 && n < 1000) card.quantity = n;
    }
  }
}
