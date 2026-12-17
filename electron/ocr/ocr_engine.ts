import Tesseract from 'tesseract.js';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

/**
 * Single shared, fully offline Tesseract worker.
 *
 * tesseract.js defaults to downloading `eng.traineddata` from the jsDelivr CDN
 * and caching it in the current working directory. We point it at the model
 * bundled with the app instead, read-only, so OCR never needs the network and
 * never writes into the install folder.
 */

const LANG = 'eng';
const MODEL_FILE = `${LANG}.traineddata`;

export function resolveTessdataDir(): string {
  const candidates = [
    process.env.WFT_TESSDATA_DIR,
    // Packaged app: electron-builder copies assets/tessdata into resources/tessdata
    (process as any).resourcesPath ? path.join((process as any).resourcesPath, 'tessdata') : undefined,
    // Dev (vite / tsx / bot) runs from the project root
    path.join(process.cwd(), 'assets', 'tessdata')
  ].filter((p): p is string => Boolean(p));

  const found = candidates.find(dir => fs.existsSync(path.join(dir, MODEL_FILE)));
  if (!found) {
    throw new Error(`[OCR] Bundled ${MODEL_FILE} not found. Looked in: ${candidates.join(', ')}`);
  }
  return found;
}

/**
 * Inside a packaged app tesseract.js lives in app.asar.unpacked (worker threads
 * cannot execute scripts from inside an asar archive), so point it there.
 */
function resolveWorkerPath(): string | undefined {
  try {
    const require = createRequire(import.meta.url);
    const pkgDir = path.dirname(require.resolve('tesseract.js/package.json'));
    const workerPath = path.join(pkgDir, 'src', 'worker-script', 'node', 'index.js');
    return workerPath.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  } catch {
    return undefined;
  }
}

let workerPromise: Promise<Tesseract.Worker> | null = null;

export function getOcrWorker(): Promise<Tesseract.Worker> {
  if (!workerPromise) {
    const langPath = resolveTessdataDir();
    const workerPath = resolveWorkerPath();
    workerPromise = Tesseract.createWorker(LANG, Tesseract.OEM.LSTM_ONLY, {
      // Inside Electron, tesseract.js treats `langPath` as a URL and tries to fetch it.
      // Its read-only cache lookup uses plain fs instead, so the bundled model is
      // served as the "cache" and nothing is ever downloaded or written.
      cachePath: langPath,
      cacheMethod: 'readOnly',
      langPath,
      gzip: false,
      errorHandler: (err: unknown) => console.error('[OCR] Worker error:', err),
      ...(workerPath ? { workerPath } : {})
    }).catch(err => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

/** Path of the bundled model, or null when it is missing. */
export function getOcrModelPath(): string | null {
  try {
    return path.join(resolveTessdataDir(), MODEL_FILE);
  } catch {
    return null;
  }
}

const RECOGNIZE_TIMEOUT_MS = 90_000;

// One job at a time: page-segmentation mode is worker state, so a layout pass
// must not interleave with another scan's default-mode pass.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  // A crashed worker never settles its jobs; fail (and recycle the worker) instead of hanging forever.
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`[OCR] Recognition timed out after ${RECOGNIZE_TIMEOUT_MS / 1000}s`)), RECOGNIZE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } catch (err) {
    await terminateOcr();
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function recognizeText(filePath: string | Buffer, rectangle?: Tesseract.Rectangle): Promise<string> {
  return exclusive(async () => {
    const worker = await getOcrWorker();
    const res = await withTimeout(worker.recognize(filePath, rectangle ? { rectangle } : {}));
    return res.data.text || '';
  });
}

export interface OcrLine {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Text lines with their boxes, read in sparse-text mode (labels scattered
 * over a grid of item cards). Boxes are in the coordinates of `image`.
 */
export function recognizeLines(image: Buffer, pageSegMode: '11' | '12' | '6' | '7' = '11', charWhitelist = ''): Promise<OcrLine[]> {
  return exclusive(async () => {
    const worker = await getOcrWorker();
    await worker.setParameters({ tessedit_pageseg_mode: pageSegMode as Tesseract.PSM, tessedit_char_whitelist: charWhitelist });
    try {
      const res = await withTimeout(worker.recognize(image, {}, { blocks: true } as Partial<Tesseract.OutputFormats>));
      const blocks = (res.data as any).blocks ?? [];
      return blocks.flatMap((b: any) => b.paragraphs.flatMap((p: any) => p.lines)).map((l: any) => ({
        text: String(l.text).trim(),
        confidence: l.confidence,
        x0: l.bbox.x0,
        y0: l.bbox.y0,
        x1: l.bbox.x1,
        y1: l.bbox.y1
      }));
    } finally {
      await worker.setParameters({ tessedit_pageseg_mode: '3' as Tesseract.PSM, tessedit_char_whitelist: '' }).catch(() => undefined);
    }
  });
}

export async function terminateOcr(): Promise<void> {
  if (!workerPromise) return;
  const pending = workerPromise;
  workerPromise = null;
  try {
    await (await pending).terminate();
  } catch {
    // worker already gone
  }
}
