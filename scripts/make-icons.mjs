// make-icons draws the app's mark — a faceted platinum crystal in a gold Orokin ring on a dark tile —
// and writes every icon the app needs from that one drawing:
//   build/icon.ico              the exe, installer, taskbar and Start menu (16–256 px, PNG-packed)
//   build/icon.png              512 px, for electron-builder and the window icon
//   assets/icons/app.png        256 px, the BrowserWindow / notification icon
//   assets/icons/tray-{light,dark}[-alert][@Nx].png
//                               the tray glyph: monochrome like Windows' own tray icons, dark ink for
//                               a light taskbar and white for a dark one, with a gold dot when trades wait
// With --preview it also writes build/icon-preview.png, every size on light and dark, for checking by eye.
//
//   node scripts/make-icons.mjs [--preview]
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');

/* ---------- geometry (unit square, y down) ---------- */

const C = { x: 0.5, y: 0.53 }; // the crystal's centre; the ring is centred here too
const GEM = {
  tl: [0.385, 0.27], tr: [0.615, 0.27], // table
  gl: [0.235, 0.41], gr: [0.765, 0.41], // girdle ends
  g1: [0.43, 0.41], g2: [0.57, 0.41], // where the crown's facets meet the girdle
  culet: [0.5, 0.81]
};
const FACETS = [
  // crown: left, table, right — pavilion: left, middle, right (light comes from the top left)
  { pts: ['tl', 'g1', 'gl'], color: [0xa8, 0xe6, 0xfc] },
  { pts: ['tl', 'tr', 'g2', 'g1'], color: [0xe8, 0xf9, 0xff] },
  { pts: ['tr', 'gr', 'g2'], color: [0x6c, 0xcf, 0xf7] },
  { pts: ['gl', 'g1', 'culet'], color: [0x5c, 0xc8, 0xf5] },
  { pts: ['g1', 'g2', 'culet'], color: [0x2f, 0x9c, 0xd4] },
  { pts: ['g2', 'gr', 'culet'], color: [0x17, 0x62, 0x92] }
];
const EDGES = [['tl', 'g1'], ['tr', 'g2'], ['gl', 'gr'], ['g1', 'culet'], ['g2', 'culet'], ['tl', 'tr']];
const OUTLINE = ['tl', 'tr', 'gr', 'culet', 'gl'];

const scalePt = (p, k) => [C.x + (p[0] - C.x) * k, C.y + (p[1] - C.y) * k];
const gemPts = (names, k) => names.map(n => scalePt(GEM[n], k));

function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function roundRectSdf(x, y, inset, radius) {
  const hx = 0.5 - inset - radius, qx = Math.abs(x - 0.5) - hx, qy = Math.abs(y - 0.5) - hx;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const GOLD = hex('#d6b25e');
/* ---------- the app icon: a small physically-flavoured renderer ---------- */
// Every surface has a 3D normal and reflects a studio environment (a big softbox up-left, a cyan rim
// light right, a warm floor bounce). Work is in linear light; bloom and an ACES curve finish it, the way
// a game engine's post-process would. Vectors are [x right, y up, z toward the viewer].

const norm = ([x, y, z]) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => (Array.isArray(k) ? [a[0] * k[0], a[1] * k[1], a[2] * k[2]] : [a[0] * k, a[1] * k, a[2] * k]);
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = t => Math.max(0, Math.min(1, t));
const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const VIEW = [0, 0, 1];
const reflect = n => { const k = 2 * dot(n, VIEW); return [n[0] * k, n[1] * k, n[2] * k - 1]; };

const KEY = norm([-0.5, 0.7, 0.55]);
const RIM = norm([0.85, 0.15, 0.45]);
const TOP = norm([0.1, 1, 0.25]);
function env(d) {
  const y = d[1];
  let c = y > 0 ? lerp3([0.015, 0.02, 0.03], [0.09, 0.11, 0.15], y) : lerp3([0.02, 0.018, 0.015], [0.10, 0.07, 0.03], -y);
  c = add(c, mul([0.45, 0.5, 0.55], Math.exp(-Math.abs(y) * 14) * 0.6)); // horizon band
  c = add(c, mul([1, 0.98, 0.95], smooth(0.86, 0.95, dot(d, KEY)) * 7)); // key softbox
  c = add(c, mul([0.25, 0.75, 1.3], smooth(0.8, 0.94, dot(d, RIM)) * 3.2)); // cyan rim light
  c = add(c, mul([1, 0.92, 0.8], smooth(0.9, 0.98, dot(d, TOP)) * 2.5)); // overhead strip
  return c;
}
const fresnel = (n, f0) => f0 + (1 - f0) * Math.pow(1 - clamp01(dot(n, VIEW)), 5);

const GOLD_F0 = [1.0, 0.68, 0.25];
const GEM_TINT = [0.32, 0.78, 1.0];

// Gem geometry: a side-on brilliant. y down in the picture.
const T0 = [0.4, 0.275], T1 = [0.6, 0.275];
const GIRDLE_Y = 0.42, CULET = [0.5, 0.825];
const GX = [0.215, 0.32, 0.44, 0.56, 0.68, 0.785];
const g = i => [GX[i], GIRDLE_Y];
const GEM_FACETS = [
  { poly: [T0, g(0), g(1)], crown: true },
  { poly: [T0, g(1), g(2)], crown: true },
  { poly: [T0, T1, g(3), g(2)], crown: true, table: true },
  { poly: [T1, g(3), g(4)], crown: true },
  { poly: [T1, g(4), g(5)], crown: true },
  ...[0, 1, 2, 3, 4].map(i => ({ poly: [g(i), g(i + 1), CULET], crown: false }))
].map((f, i) => {
  const cx = f.poly.reduce((s, p) => s + p[0], 0) / f.poly.length;
  const n = f.table ? norm([0, 0.32, 1]) : f.crown ? norm([(cx - 0.5) * 2.2, 0.75, 1]) : norm([(cx - 0.5) * 3, -0.5, 1]);
  return { ...f, n, idx: i };
});
const GEM_OUTLINE = [T0, T1, g(5), CULET, g(0)];

// Art-directed facet tones (linear light), the way a key-art render is lit: a bright face, a deep one
// beside it, internal reflections streaking the pavilion. [top of facet, bottom of facet].
const PLAT = [0.11, 0.58, 0.91];
const DEEP = [0.004, 0.03, 0.11];
const FACET_TONES = [
  [[0.8, 1.45, 1.9], [0.25, 0.95, 1.6]], // crown left outer: catches the key light
  [[0.25, 0.9, 1.5], [0.08, 0.4, 0.85]], // crown left inner
  [[1.25, 1.75, 2.0], [0.3, 1.05, 1.7]], // table
  [[0.02, 0.1, 0.3], [0.05, 0.25, 0.55]], // crown right inner: in shadow
  [[0.3, 0.9, 1.4], [0.12, 0.55, 1.0]], // crown right outer: rim light
  [[0.12, 0.62, 1.1], [0.02, 0.12, 0.35]], // pavilion left outer
  [DEEP, [0.02, 0.15, 0.4]], // pavilion left inner
  [[0.35, 1.1, 1.7], [0.03, 0.18, 0.45]], // pavilion middle: an internal reflection
  [[0.01, 0.06, 0.2], [0.08, 0.45, 0.9]], // pavilion right inner
  [[0.04, 0.2, 0.55], [0.004, 0.02, 0.07]] // pavilion right outer
];
const HALF = norm(add(KEY, VIEW));

function shadeGem(f, x, y, scale) {
  const n = f.n;
  const ys = f.poly.map(p => p[1]);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const [hi, lo] = FACET_TONES[f.idx];
  let c = lerp3(hi, lo, clamp01((y - top) / (bottom - top)));
  // a diagonal sheen sweeping across each face so none reads as a flat fill
  c = mul(c, 0.85 + 0.3 * smooth(-0.1, 0.1, (x - 0.5) * -0.6 + (y - (top + bottom) / 2)));
  c = add(c, mul(env(reflect(n)), fresnel(n, 0.17) * 0.6));
  c = add(c, mul([1, 1, 1], Math.pow(Math.max(0, dot(n, HALF)), 60) * 1.5));
  // crisp edges: bright on the crown, a fine dark seam on the pavilion
  let edge = Infinity;
  for (let i = 0; i < f.poly.length; i++) edge = Math.min(edge, distToSegment(x, y, f.poly[i], f.poly[(i + 1) % f.poly.length]));
  const line = 1 - smooth(0, 0.0045 / scale, edge);
  c = f.crown ? add(c, mul([1.2, 1.5, 1.7], line)) : lerp3(c, add(mul(c, 0.4), mul(PLAT, 0.25)), line * 0.7);
  return c;
}

// Gold reflects the environment's brightness, not its colour, plus a hot direct highlight.
function shadeGold(n) {
  const e = env(reflect(n));
  const lum = 0.3 * e[0] + 0.6 * e[1] + 0.1 * e[2];
  const spec = Math.pow(Math.max(0, dot(n, HALF)), 30) * 4;
  const diffuse = Math.max(0, dot(n, KEY)) * 0.35;
  return add(mul(GOLD_F0, lum * 1.1 + diffuse + 0.04), mul([1, 0.85, 0.6], spec));
}

// Returns a linear-light sampler: [r, g, b, alpha].
function appShader(size) {
  const tiny = size <= 24, small = size <= 48;
  const k = tiny ? 1.34 : small ? 1.12 : 1; // gem scale about its centre
  const S = p => [C.x + (p[0] - C.x) * k, C.y + (p[1] - C.y) * k];
  const facets = GEM_FACETS.map(f => ({ ...f, poly: f.poly.map(S) }));
  const outline = GEM_OUTLINE.map(S);
  const ringR = 0.36, ringW = small ? 0.05 : 0.036;
  const inset = tiny ? 0.02 : 0.04, radius = tiny ? 0.2 : 0.225;
  const studs = [[C.x - ringR, C.y], [C.x + ringR, C.y], [C.x, C.y + ringR]];
  const studR = small ? 0.085 : 0.07;
  const bevel = 0.035;

  return (x, y) => {
    const sd = roundRectSdf(x, y, inset, radius);
    if (sd > 0) return [0, 0, 0, 0];

    // the tile: brushed dark gunmetal, lit from above, with a bevelled glossy rim
    const v = clamp01((y - inset) / (1 - 2 * inset));
    let c = lerp3([0.03, 0.04, 0.06], [0.004, 0.005, 0.008], Math.pow(v, 0.8));
    const brush = 0.5 + 0.5 * Math.sin(y * 900 + Math.sin(x * 37) * 3);
    c = mul(c, 0.94 + 0.06 * brush);
    const vig = Math.hypot(x - 0.5, y - 0.45);
    c = mul(c, 1 - smooth(0.2, 0.75, vig) * 0.6);
    // plat glow behind the stone
    const gd = Math.hypot(x - C.x, (y - C.y) * 1.1);
    c = add(c, mul([0.06, 0.32, 0.6], Math.exp(-gd * gd * 22) * (tiny ? 0.5 : 0.85)));
    if (sd > -bevel && !tiny) {
      // bevel normal leans outward toward the edge
      const e = 0.0015;
      const gx = roundRectSdf(x + e, y, inset, radius) - roundRectSdf(x - e, y, inset, radius);
      const gy = roundRectSdf(x, y + e, inset, radius) - roundRectSdf(x, y - e, inset, radius);
      const t = smooth(-bevel, 0, sd);
      const n = norm([gx / (2 * e) * t * 1.6, -gy / (2 * e) * t * 1.6, 1]);
      c = add(c, mul(env(reflect(n)), 0.07 * t));
      // a hairline of gold on the bevel's crest
      c = add(c, mul(GOLD_F0, (1 - smooth(0.0, 0.006, Math.abs(sd + bevel * 0.55))) * 0.35));
    }

    if (!tiny) {
      // contact shadow of ring and studs, offset down-right
      const ringD = Math.abs(Math.hypot(x - C.x - 0.012, y - C.y - 0.02) - ringR);
      c = mul(c, 1 - (1 - smooth(ringW * 0.3, ringW * 1.4, ringD)) * 0.7);
      // gold ring as a torus
      const dx = x - C.x, dy = y - C.y, r = Math.hypot(dx, dy);
      const t = (r - ringR) / (ringW / 2);
      if (Math.abs(t) < 1) {
        const n = norm([(dx / r) * t, (-dy / r) * t, Math.sqrt(1 - t * t)]);
        const aa = smooth(1, 0.85, Math.abs(t));
        c = lerp3(c, shadeGold(n), aa);
      }
      // studs: four-sided gold pyramids
      for (const [sx, sy] of studs) {
        const ux = x - sx, uy = y - sy;
        const m = Math.abs(ux) + Math.abs(uy);
        if (m < studR * 1.35) c = mul(c, 1 - (1 - smooth(studR * 0.8, studR * 1.35, Math.hypot(ux - 0.01, uy - 0.015) * 1.2)) * 0.6);
        if (m < studR) {
          const n = norm([Math.sign(ux) * 0.9, -Math.sign(uy) * 0.9, 1 - m / studR * 0.2]);
          c = lerp3(c, shadeGold(n), smooth(studR, studR * 0.9, m));
        }
      }
    }

    // the stone's soft drop shadow, then the stone itself
    const shadowD = distToSegmentPoly(x - 0.015, y - 0.03, outline) * (inPolygon(x - 0.015, y - 0.03, outline) ? -1 : 1);
    c = mul(c, 1 - (1 - smooth(-0.01, 0.05, shadowD)) * 0.75);
    if (inPolygon(x, y, outline)) {
      for (const f of facets) if (inPolygon(x, y, f.poly)) { c = shadeGem(f, x, y, k); break; }
    }

    // a star glint on the table's upper-left corner
    if (!tiny) {
      const [gx0, gy0] = S([0.415, 0.29]);
      const sx = (x - gx0) * size / 512, sy = (y - gy0) * size / 512;
      const ax = Math.abs(x - gx0), ay = Math.abs(y - gy0);
      const star = Math.exp(-ax * 400) * Math.exp(-ay * 22) + Math.exp(-ay * 400) * Math.exp(-ax * 22) + Math.exp(-Math.hypot(ax, ay) * 110) * 1.2;
      void sx; void sy;
      c = add(c, mul([1, 0.97, 0.9], star * 1.6));
    }
    return [...c, 1];
  };
}

const aces = x => clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));

function renderApp(size, ss = size <= 64 ? 8 : size <= 256 ? 4 : 3) {
  const shader = appShader(size);
  const n = size * size;
  const rgb = new Float32Array(n * 3), alpha = new Float32Array(n);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, gg = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const [cr, cg, cb, ca] = shader((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
          r += cr * ca; gg += cg * ca; b += cb * ca; a += ca;
        }
      }
      const i = py * size + px;
      rgb[i * 3] = a ? r / a : 0; rgb[i * 3 + 1] = a ? gg / a : 0; rgb[i * 3 + 2] = a ? b / a : 0;
      alpha[i] = a / (ss * ss);
    }
  }
  // bloom: blur what's brighter than white and add it back, kept inside the tile
  const bright = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) bright[i] = Math.max(0, rgb[i] - 1.4);
  const sigma = Math.max(0.6, size * 0.022);
  const blurred = gaussian(gaussian(bright, size, sigma, true), size, sigma, false);
  const png = new PNG({ width: size, height: size });
  for (let i = 0; i < n; i++) {
    for (let ch = 0; ch < 3; ch++) {
      const lin = (rgb[i * 3 + ch] + blurred[i * 3 + ch] * 0.55) * 1.0;
      png.data[i * 4 + ch] = Math.round(Math.pow(aces(lin), 1 / 2.2) * 255);
    }
    png.data[i * 4 + 3] = Math.round(alpha[i] * 255);
  }
  return png;
}

function gaussian(src, size, sigma, horizontal) {
  const radius = Math.ceil(sigma * 3), weights = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); weights.push(w); sum += w; }
  const out = new Float32Array(src.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let acc = 0;
        for (let i = -radius; i <= radius; i++) {
          const xx = horizontal ? Math.min(size - 1, Math.max(0, x + i)) : x;
          const yy = horizontal ? y : Math.min(size - 1, Math.max(0, y + i));
          acc += src[(yy * size + xx) * 3 + ch] * weights[i + radius];
        }
        out[(y * size + x) * 3 + ch] = acc / sum;
      }
    }
  }
  return out;
}

function distToSegmentPoly(x, y, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) best = Math.min(best, distToSegment(x, y, poly[i], poly[(i + 1) % poly.length]));
  return best;
}

/* ---------- the tray glyph ---------- */

// The crystal's silhouette in one ink with the girdle cut out as one whole pixel row, so it stays crisp
// at 16 px; with alert, a gold dot in the top-right corner, cut free of the crystal.
function traySample(size, ink, alert) {
  const k = 1.4;
  const outline = gemPts(OUTLINE, k).map(([x, y]) => [x, y - 0.035]);
  const girdleRow = Math.round((scalePt(GEM.gl, k)[1] - 0.035) * size);
  const dot = { x: 0.82, y: 0.18, r: 0.15 };
  return (x, y) => {
    const dd = Math.hypot(x - dot.x, y - dot.y);
    if (alert && dd < dot.r) return [...GOLD, 255];
    if (alert && dd < dot.r + 0.08) return [0, 0, 0, 0];
    if (!inPolygon(x, y, outline)) return [0, 0, 0, 0];
    const row = y * size;
    if (row >= girdleRow && row < girdleRow + Math.max(1, Math.round(size / 16))) return [0, 0, 0, 0];
    return [...ink, 255];
  };
}

/* ---------- rasterising and file writing ---------- */

function render(size, sample, ss = 6) {
  const png = new PNG({ width: size, height: size });
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const [cr, cg, cb, ca] = sample((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
          r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
        }
      }
      const i = (py * size + px) * 4;
      png.data[i] = a ? Math.round(r / a) : 0;
      png.data[i + 1] = a ? Math.round(g / a) : 0;
      png.data[i + 2] = a ? Math.round(b / a) : 0;
      png.data[i + 3] = Math.round(a / (ss * ss));
    }
  }
  return png;
}

const encode = png => PNG.sync.write(png);

function write(rel, buffer) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  console.log('wrote', rel);
}

// An .ico whose entries are PNGs (Windows Vista and later read these at every size).
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(im => im.data)]);
}

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
write('build/icon.ico', ico(ICO_SIZES.map(size => ({ size, data: encode(renderApp(size)) }))));
write('build/icon.png', encode(renderApp(512)));
write('assets/icons/app.png', encode(renderApp(256)));

// Electron picks the @Nx file that matches the display's scale.
const TRAY_SCALES = [[16, ''], [20, '@1.25x'], [24, '@1.5x'], [32, '@2x']];
const INKS = { light: [0x1a, 0x1a, 0x1a], dark: [0xff, 0xff, 0xff] }; // named for the taskbar they sit on
for (const [theme, ink] of Object.entries(INKS)) {
  for (const alert of [false, true]) {
    for (const [size, suffix] of TRAY_SCALES) {
      write(`assets/icons/tray-${theme}${alert ? '-alert' : ''}${suffix}.png`, encode(render(size, traySample(size, ink, alert))));
    }
  }
}

if (process.argv.includes('--preview')) {
  const zoom = 4, cell = 256 + 16;
  const sizes = [16, 24, 32, 48, 64];
  const sheet = new PNG({ width: cell * (sizes.length + 2), height: cell * 2 });
  const backgrounds = [[0x1c, 0x1c, 0x1c], [0xee, 0xee, 0xee]];
  backgrounds.forEach((bg, row) => {
    for (let y = row * cell; y < (row + 1) * cell; y++) {
      for (let x = 0; x < sheet.width; x++) sheet.data.set([...bg, 255], (y * sheet.width + x) * 4);
    }
    const tiles = [
      ...sizes.map(s => renderApp(s)),
      render(16, traySample(16, row ? INKS.light : INKS.dark, false)),
      render(16, traySample(16, row ? INKS.light : INKS.dark, true))
    ];
    tiles.forEach((img, col) => {
      const z = Math.max(1, Math.floor(256 / img.width / (img.width > 32 ? 1 : 1)));
      const scale = Math.min(zoom * 4, z);
      for (let y = 0; y < img.height * scale; y++) {
        for (let x = 0; x < img.width * scale; x++) {
          const si = ((Math.floor(y / scale)) * img.width + Math.floor(x / scale)) * 4;
          const a = img.data[si + 3] / 255;
          if (!a) continue;
          const di = ((row * cell + 8 + y) * sheet.width + col * cell + 8 + x) * 4;
          for (let c = 0; c < 3; c++) sheet.data[di + c] = Math.round(img.data[si + c] * a + sheet.data[di + c] * (1 - a));
        }
      }
    });
  });
  write('build/icon-preview.png', encode(sheet));
}
