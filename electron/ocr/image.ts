import crypto from 'crypto';
import fs from 'fs';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';

/**
 * Minimal pure-JS image handling for the OCR pipeline: decode PNG/JPEG,
 * upscale (small window captures have ~8px text, below what Tesseract reads
 * well), and sample colours under text (to tell owned gold labels from the
 * grey labels of unowned items).
 */
export interface RgbaImage {
  width: number;
  height: number;
  data: Buffer; // RGBA, 4 bytes per pixel
}

export function loadImage(filePath: string): RgbaImage {
  const buf = fs.readFileSync(filePath);
  if (buf[0] === 0x89 && buf[1] === 0x50) {
    const png = PNG.sync.read(buf);
    return { width: png.width, height: png.height, data: png.data };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const img = jpeg.decode(buf, { useTArray: false, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    return { width: img.width, height: img.height, data: Buffer.from(img.data) };
  }
  throw new Error('Unsupported image format (use PNG or JPEG)');
}

/**
 * SHA-256 of the decoded pixels, so the same picture matches however it was
 * saved (a pasted copy is re-encoded); formats we can't decode hash their bytes.
 */
export function hashImage(filePath: string): string {
  const hash = crypto.createHash('sha256');
  try {
    const img = loadImage(filePath);
    hash.update(`${img.width}x${img.height}:`).update(img.data);
  } catch {
    hash.update('file:').update(fs.readFileSync(filePath));
  }
  return hash.digest('hex');
}

/** Bilinear upscale by `factor`, converted to contrast-stretched grayscale for OCR. */
export function prepareForOcr(img: RgbaImage, factor: number): RgbaImage {
  const w = Math.round(img.width * factor);
  const h = Math.round(img.height * factor);
  const out = Buffer.alloc(w * h * 4);
  const src = img.data;
  const lum = (i: number) => 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];

  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, (y + 0.5) / factor - 0.5);
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = Math.max(0, sy - y0);
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, (x + 0.5) / factor - 0.5);
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = Math.max(0, sx - x0);
      const a = lum((y0 * img.width + x0) * 4);
      const b = lum((y0 * img.width + x1) * 4);
      const c = lum((y1 * img.width + x0) * 4);
      const d = lum((y1 * img.width + x1) * 4);
      const v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
      const o = (y * w + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
  }
  stretchContrast(out);
  return { width: w, height: h, data: out };
}

/** Map the 1st–99th luminance percentile to 0–255. */
function stretchContrast(data: Buffer) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) hist[data[i]]++;
  const total = data.length / 4;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.01) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.01) { hi = v; break; } }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((data[i] - lo) * 255) / span));
    data[i] = data[i + 1] = data[i + 2] = v;
  }
}

/**
 * Keep only bright, low-saturation strokes (the game's white/cream label text)
 * as black on white. Item artwork behind labels is mostly darker or coloured,
 * so it drops out instead of breaking words.
 */
export function isolateLightText(img: RgbaImage, minLum = 150, maxSat = 0.45): RgbaImage {
  const out = Buffer.alloc(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = max ? (max - min) / max : 0;
    const v = lum >= minLum && sat <= maxSat ? 0 : 255;
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

/**
 * Keep only the game's gold label colour (warm hue, medium saturation, mid-high
 * brightness) as black on white. Silver/white artwork and the dark grid fall away.
 */
export function isolateGoldText(img: RgbaImage): RgbaImage {
  const out = Buffer.alloc(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    const warm = r >= g && g > b && (r - b) > 35;
    const v = warm && sat > 0.22 && sat < 0.75 && max > 110 ? 0 : 255;
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

/** Bilinear upscale keeping colour (no grayscale/contrast step). */
export function upscale(img: RgbaImage, factor: number): RgbaImage {
  const w = Math.round(img.width * factor);
  const h = Math.round(img.height * factor);
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.max(0, (y + 0.5) / factor - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(img.height - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, (x + 0.5) / factor - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(img.width - 1, x0 + 1), fx = sx - x0;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const a = img.data[(y0 * img.width + x0) * 4 + c], b = img.data[(y0 * img.width + x1) * 4 + c];
        const d = img.data[(y1 * img.width + x0) * 4 + c], e = img.data[(y1 * img.width + x1) * 4 + c];
        out[o + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

export function crop(img: RgbaImage, box: { x0: number; y0: number; x1: number; y1: number }): RgbaImage {
  const x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(img.width, Math.ceil(box.x1)), y1 = Math.min(img.height, Math.ceil(box.y1));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    img.data.copy(out, y * w * 4, ((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4);
  }
  return { width: w, height: h, data: out };
}

export function toPng(img: RgbaImage): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  img.data.copy(png.data);
  return PNG.sync.write(png);
}

/**
 * Average colour of the brightest pixels in a box (the text strokes, not the
 * background). Saturation tells gold/teal labels from grey ones.
 */
export function textColour(img: RgbaImage, box: { x0: number; y0: number; x1: number; y1: number }) {
  const lums: { l: number; r: number; g: number; b: number }[] = [];
  for (let y = Math.max(0, box.y0); y < Math.min(img.height, box.y1); y++) {
    for (let x = Math.max(0, box.x0); x < Math.min(img.width, box.x1); x++) {
      const i = (y * img.width + x) * 4;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      lums.push({ l: 0.299 * r + 0.587 * g + 0.114 * b, r, g, b });
    }
  }
  if (!lums.length) return { lum: 0, sat: 0 };
  lums.sort((p, q) => q.l - p.l);
  const top = lums.slice(0, Math.max(1, Math.floor(lums.length * 0.15)));
  const avg = (k: 'l' | 'r' | 'g' | 'b') => top.reduce((n, p) => n + p[k], 0) / top.length;
  const r = avg('r'), g = avg('g'), b = avg('b');
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return { lum: avg('l'), sat: max ? (max - min) / max : 0 };
}
