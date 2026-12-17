// Prices for the whole vault in one request.
//
// Valuing a vault means pricing thousands of items (every relic reward of every
// relic, every prime part, every mod). warframe.market's per-item endpoints are
// rate-limited to ~2/s, so that would take the better part of an hour. relics.run
// publishes a daily roll-up of warframe.market's own statistics for every traded
// item — one ~4 MB file, keyed by display name — which is the right shape for a
// whole-vault pass. The per-item market client stays the source of truth for
// anything the user is about to actually trade.
import fs from 'fs';
import path from 'path';
import os from 'os';

export interface PricePoint {
  /** Median of trades that actually closed in the last day. The realistic sale price. */
  closedMedian: number;
  /** How many trades closed that day — the honest demand signal. */
  closedVolume: number;
  /** Median of live sell listings: roughly what you pay to buy it. */
  sellMedian: number;
  /** Cheapest live sell listing. */
  sellMin: number;
  /** Median of live buy offers: roughly what you get for an instant sale. */
  buyMedian: number;
  /** Standing sell / buy orders, a demand-pressure signal when nothing closed. */
  sellOrders: number;
  buyOrders: number;
}

export interface PriceIndex {
  date: string;
  items: number;
  /** Price of an item by display name; ranked items resolve to their max rank. */
  get(name: string, rank?: 'max' | 0): PricePoint | undefined;
  /** Best guess at "what this is worth if I sell it", 0 when untracked. */
  worth(name: string, rank?: 'max' | 0): number;
  /** Best guess at "what this costs me to buy", 0 when untracked. */
  cost(name: string, rank?: 'max' | 0): number;
  /** Trades closed per day — how much people actually want it. */
  demand(name: string, rank?: 'max' | 0): number;
  has(name: string): boolean;
}

interface RawEntry {
  order_type?: string;
  mod_rank?: number | null;
  volume?: number;
  median?: number;
  min_price?: number;
  avg_price?: number;
  moving_avg?: number | null;
}

const BASE = 'https://relics.run/history';
const MAX_AGE_MS = 12 * 3_600_000;
/**
 * Give up on one day's roll-up after this long.
 *
 * Without a deadline a stalled connection hangs the caller for as long as the
 * socket stays open. The vault watcher syncs on a timer and refuses to start a
 * second sync while one is running, so a single hung request would stop the
 * account syncing at all until the app was restarted. The file is a few MB, so
 * a slow link needs room — but not an unbounded amount of it.
 */
const FETCH_TIMEOUT_MS = 45_000;

function cacheDir(): string {
  if (process.env.WFT_PRICE_CACHE) return process.env.WFT_PRICE_CACHE;
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'warframe-trader', 'data');
}

function cacheFile(): string {
  return path.join(cacheDir(), 'price_history.json');
}

function metaFile(): string {
  return path.join(cacheDir(), 'price_history.meta.json');
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Download the newest daily roll-up. The file for "today" only appears once
 * relics.run has run its job, so walk back a few days and take the first hit.
 */
async function download(maxDaysBack = 5): Promise<{ date: string; text: string }> {
  const errors: string[] = [];
  for (let back = 0; back <= maxDaysBack; back++) {
    const date = ymd(new Date(Date.now() - back * 86_400_000));
    try {
      const res = await fetch(`${BASE}/price_history_${date}.json`, {
        headers: { Accept: 'application/json', 'User-Agent': 'WarframeTraderCompanion/1.4 (vault advisor)' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (res.ok) return { date, text: await res.text() };
      errors.push(`${date}: HTTP ${res.status}`);
    } catch (err) {
      errors.push(`${date}: ${(err as Error).message}`);
    }
  }
  throw new Error(`No price roll-up available in the last ${maxDaysBack} days (${errors.join('; ')}).`);
}

function normalise(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

function pick(entries: RawEntry[], type: string, rank: 'max' | 0 | 'any'): RawEntry | undefined {
  const of = entries.filter(e => e.order_type === type);
  if (!of.length) return undefined;
  const ranked = of.filter(e => typeof e.mod_rank === 'number');
  if (!ranked.length || rank === 'any') return of[0];
  if (rank === 0) return ranked.find(e => e.mod_rank === 0) ?? of[0];
  return ranked.reduce((best, e) => ((e.mod_rank ?? 0) > (best.mod_rank ?? 0) ? e : best), ranked[0]);
}

function toPoint(entries: RawEntry[], rank: 'max' | 0): PricePoint {
  const closed = pick(entries, 'closed', rank);
  const sell = pick(entries, 'sell', rank);
  const buy = pick(entries, 'buy', rank);
  return {
    closedMedian: Number(closed?.median) || 0,
    closedVolume: Number(closed?.volume) || 0,
    sellMedian: Number(sell?.median) || 0,
    sellMin: Number(sell?.min_price) || 0,
    buyMedian: Number(buy?.median) || 0,
    sellOrders: Number(sell?.volume) || 0,
    buyOrders: Number(buy?.volume) || 0
  };
}

function buildIndex(date: string, raw: Record<string, RawEntry[]>): PriceIndex {
  const byName = new Map<string, RawEntry[]>();
  for (const [name, entries] of Object.entries(raw)) {
    if (Array.isArray(entries)) byName.set(normalise(name), entries);
  }
  const memo = new Map<string, PricePoint | undefined>();

  const get = (name: string, rank: 'max' | 0 = 'max'): PricePoint | undefined => {
    const key = `${normalise(name)}#${rank}`;
    if (memo.has(key)) return memo.get(key);
    let entries = byName.get(normalise(name));
    // Prime gear trades as a set; a bare "Mirage Prime" resolves to its set price.
    if (!entries && /\bPrime$/.test(name)) entries = byName.get(normalise(`${name} Set`));
    // Relics are listed as "Lith V5 Relic".
    if (!entries && /^(Lith|Meso|Neo|Axi|Requiem)\s/.test(name)) entries = byName.get(normalise(`${name} Relic`));
    const point = entries ? toPoint(entries, rank) : undefined;
    memo.set(key, point);
    return point;
  };

  return {
    date,
    items: byName.size,
    get,
    has: name => Boolean(get(name)),
    worth: (name, rank = 'max') => {
      const p = get(name, rank);
      if (!p) return 0;
      // What a seller realistically gets: closed trades first, then undercutting
      // the live sell wall, then the standing buy offers.
      if (p.closedMedian) return p.closedMedian;
      if (p.sellMedian) return Math.round(p.sellMedian * 0.9);
      return p.buyMedian;
    },
    cost: (name, rank = 'max') => {
      const p = get(name, rank);
      if (!p) return 0;
      // What a buyer realistically pays: the cheap end of the sell wall.
      if (p.sellMin && p.sellMedian) return Math.round((p.sellMin + p.sellMedian) / 2);
      return p.sellMedian || p.closedMedian || p.buyMedian;
    },
    demand: (name, rank = 'max') => {
      const p = get(name, rank);
      if (!p) return 0;
      // Closed trades are the real signal; standing buy orders are the fallback.
      return p.closedVolume || Math.round(p.buyOrders / 100);
    }
  };
}

/** Load the price roll-up, from the on-disk cache when it is fresh enough. */
export async function loadPrices(opts: { offline?: boolean; maxAgeMs?: number } = {}): Promise<PriceIndex> {
  const maxAge = opts.maxAgeMs ?? MAX_AGE_MS;
  const file = cacheFile();
  const meta = metaFile();

  const readCache = (): PriceIndex | null => {
    try {
      const date = JSON.parse(fs.readFileSync(meta, 'utf-8')).date as string;
      return buildIndex(date, JSON.parse(fs.readFileSync(file, 'utf-8')));
    } catch {
      return null;
    }
  };

  let fresh = false;
  try {
    fresh = Date.now() - fs.statSync(file).mtimeMs < maxAge;
  } catch {
    fresh = false;
  }
  if (fresh || opts.offline) {
    const cached = readCache();
    if (cached) return cached;
    if (opts.offline) throw new Error('No cached price roll-up on disk and offline mode was requested.');
  }

  try {
    const { date, text } = await download();
    fs.mkdirSync(cacheDir(), { recursive: true });
    fs.writeFileSync(file, text);
    fs.writeFileSync(meta, JSON.stringify({ date, fetchedAt: new Date().toISOString() }));
    return buildIndex(date, JSON.parse(text));
  } catch (err) {
    // Yesterday's prices still rank today's vault; no prices at all ranks
    // nothing. A stale roll-up is worth far more than a failed sync, so fall
    // back to whatever is on disk and only throw when there is nothing.
    const stale = readCache();
    if (stale) {
      console.warn(`[Prices] Using the cached roll-up (${stale.date}): ${(err as Error).message}`);
      return stale;
    }
    throw err;
  }
}
