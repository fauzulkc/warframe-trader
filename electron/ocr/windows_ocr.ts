import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';

/**
 * Windows' built-in OCR (Windows.Media.Ocr) through the bundled `wft-ocr-cli.exe`
 * (rust/crates/wft-ocr). One call recognizes the whole screenshot on-device and returns
 * word boxes; callers then read any sub-region with `textInRect` instead of re-running OCR.
 * Returns null when the binary or an English OCR language is missing, so callers fall back to Tesseract.
 */

export interface WinOcrWord {
  text: string;
  /** x, y, width, height in source-image pixels */
  rect: [number, number, number, number];
}

export interface WinOcrResult {
  lines: { text: string; words: WinOcrWord[] }[];
  width: number;
  height: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const EXE = 'wft-ocr-cli.exe';
const SCALE = 2; // best accuracy/speed trade-off on the fixtures (rust/ocr-bench/RESULTS.md)

let exePath: string | null | undefined;

function resolveExe(): string | null {
  if (exePath !== undefined) return exePath;
  const candidates = [
    process.env.WFT_OCR_CLI,
    // Packaged app: electron-builder copies the binary into resources/bin
    (process as any).resourcesPath ? path.join((process as any).resourcesPath, 'bin', EXE) : undefined,
    // Dev runs from the project root
    path.join(process.cwd(), 'rust', 'target', 'release', EXE)
  ].filter((p): p is string => Boolean(p));
  // WFT_OCR_ENGINE=tesseract forces the fallback (tests, comparisons).
  const enabled = process.platform === 'win32' && process.env.WFT_OCR_ENGINE !== 'tesseract';
  exePath = enabled ? candidates.find(p => fs.existsSync(p)) ?? null : null;
  return exePath;
}

export function windowsOcrAvailable(): boolean {
  return resolveExe() !== null;
}

// One recognize per screenshot: the grid reader and the DigUp pipeline share it.
const cache = new Map<string, Promise<WinOcrResult | null>>();
const CACHE_MAX = 8;

export function recognizeWindows(filePath: string, scale = SCALE, timeoutMs = 15000): Promise<WinOcrResult | null> {
  let mtime = 0;
  try { mtime = fs.statSync(filePath).mtimeMs; } catch { /* missing file: let the CLI report it */ }
  const key = `${path.resolve(filePath)}|${mtime}|${scale}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = runCli(filePath, scale, timeoutMs);
    cache.set(key, hit);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  }
  return hit;
}

function runCli(filePath: string, scale: number, timeoutMs: number): Promise<WinOcrResult | null> {
  const exe = resolveExe();
  if (!exe) return Promise.resolve(null);
  return new Promise(resolve => {
    execFile(exe, [filePath, String(scale)], { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        console.warn('[WindowsOCR] falling back to Tesseract:', (stderr || err.message).trim());
        return resolve(null);
      }
      try {
        resolve(JSON.parse(stdout) as WinOcrResult);
      } catch (parseErr) {
        console.warn('[WindowsOCR] bad output, falling back to Tesseract:', parseErr);
        resolve(null);
      }
    });
  });
}

/** Text of the words whose centre lies inside `rect`, one output line per OCR line. */
export function textInRect(result: WinOcrResult, rect: Rect): string {
  const out: string[] = [];
  for (const line of result.lines) {
    const words = line.words.filter(({ rect: [x, y, w, h] }) => {
      const cx = x + w / 2;
      const cy = y + h / 2;
      return cx >= rect.left && cx < rect.left + rect.width && cy >= rect.top && cy < rect.top + rect.height;
    });
    if (words.length) out.push(words.map(w => w.text).join(' '));
  }
  return out.join('\n');
}

export interface WinFragment {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Lines as Tesseract-style fragments (source pixels). Windows can join labels of
 * neighbouring cards into one line, so a line is split wherever the gap between
 * two words is wider than `gapFactor` word heights.
 */
export function fragments(result: WinOcrResult, rect?: Rect, gapFactor = 1.5): WinFragment[] {
  const out: WinFragment[] = [];
  for (const line of result.lines) {
    let words = line.words;
    if (rect) {
      words = words.filter(({ rect: [x, y, w, h] }) => {
        const cx = x + w / 2, cy = y + h / 2;
        return cx >= rect.left && cx < rect.left + rect.width && cy >= rect.top && cy < rect.top + rect.height;
      });
    }
    let run: WinOcrWord[] = [];
    const flush = () => {
      if (!run.length) return;
      out.push({
        text: run.map(w => w.text).join(' '),
        confidence: 90, // Windows OCR reports no confidence; treat every word as trusted
        x0: Math.min(...run.map(w => w.rect[0])),
        y0: Math.min(...run.map(w => w.rect[1])),
        x1: Math.max(...run.map(w => w.rect[0] + w.rect[2])),
        y1: Math.max(...run.map(w => w.rect[1] + w.rect[3]))
      });
      run = [];
    };
    for (const w of words) {
      const prev = run[run.length - 1];
      if (prev) {
        const gap = w.rect[0] - (prev.rect[0] + prev.rect[2]);
        if (gap > Math.max(prev.rect[3], w.rect[3]) * gapFactor) flush();
      }
      run.push(w);
    }
    flush();
  }
  return out;
}

/** Full-image text, line by line (the Windows equivalent of a whole-page Tesseract pass). */
export function fullText(result: WinOcrResult): string {
  return result.lines.map(l => l.text).join('\n');
}
