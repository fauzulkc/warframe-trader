// Market price insight + watcher threshold logic. Pure, shared by main and renderer.

/** One hourly (or daily) closed-trade bucket from warframe.market statistics. */
export interface MarketStatEntry {
  datetime: string;
  volume: number;
  min_price?: number;
  max_price?: number;
  avg_price?: number;
  median?: number;
  mod_rank?: number;
}

export interface MarketOrder {
  type: 'sell' | 'buy';
  platinum: number;
  quantity?: number;
  visible?: boolean;
  rank?: number;
  user?: { status?: string };
}

export type InsightConfidence = 'high' | 'medium' | 'low' | 'none';

export interface PriceInsight {
  slug: string;
  rank?: number;
  /** Volume-weighted median of trades closed in the last 24h. */
  median24h: number;
  /** Same for the 24h before that, for the trend. */
  medianPrev24h: number;
  trendPct: number;
  volume24h: number;
  lowestSell: number;
  highestBuy: number;
  onlineSellers: number;
  onlineBuyers: number;
  suggestSell: number;
  suggestBuy: number;
  confidence: InsightConfidence;
  /** 'stats' when closed trades back it, 'orders' when only live listings did. */
  basis: 'stats' | 'orders' | 'none';
  updatedAt: string;
}

const HOUR = 3_600_000;

/** Median where each price counts `weight` times. */
export function weightedMedian(points: { value: number; weight: number }[]): number {
  const pts = points.filter(p => p.value > 0 && p.weight > 0).sort((a, b) => a.value - b.value);
  const total = pts.reduce((n, p) => n + p.weight, 0);
  if (!total) return 0;
  let acc = 0;
  for (const p of pts) {
    acc += p.weight;
    if (acc >= total / 2) return p.value;
  }
  return pts[pts.length - 1].value;
}

function median(values: number[]): number {
  return weightedMedian(values.map(value => ({ value, weight: 1 })));
}

const isOnline = (o: MarketOrder) => o.visible !== false && (o.user?.status === 'ingame' || o.user?.status === 'online');

/**
 * Turns closed-trade statistics and live orders into a single price view and a
 * suggested listing price.
 *
 * Sell suggestion: start at the 24h median. If online sellers already list
 * close to it, match the cheapest one minus 1p so the listing is seen first;
 * if they list well below it, the median is stale, so follow them. Never go
 * at or under the best online buy order (a buyer would pay that instantly).
 * Buy suggestion mirrors it from the other side.
 */
export function computePriceInsight(input: {
  slug: string;
  hourly: MarketStatEntry[];
  orders: MarketOrder[];
  rank?: number;
  now?: Date;
}): PriceInsight {
  const now = input.now ?? new Date();
  const forRank = (r?: number) => input.rank === undefined || r === undefined || r === input.rank;
  const hourly = input.hourly.filter(h => forRank(h.mod_rank));
  const orders = input.orders.filter(o => forRank(o.rank));

  const priceOf = (h: MarketStatEntry) => h.median || h.avg_price || 0;
  const window = (fromH: number, toH: number) =>
    hourly.filter(h => {
      const age = now.getTime() - new Date(h.datetime).getTime();
      return age >= fromH * HOUR && age < toH * HOUR;
    });
  const last = window(0, 24);
  const prev = window(24, 48);
  const median24h = Math.round(weightedMedian(last.map(h => ({ value: priceOf(h), weight: h.volume || 1 }))));
  const medianPrev24h = Math.round(weightedMedian(prev.map(h => ({ value: priceOf(h), weight: h.volume || 1 }))));
  const volume24h = last.reduce((n, h) => n + (h.volume || 0), 0);

  const sells = orders.filter(o => o.type === 'sell' && isOnline(o)).map(o => o.platinum).filter(p => p > 0);
  const buys = orders.filter(o => o.type === 'buy' && isOnline(o)).map(o => o.platinum).filter(p => p > 0);
  const lowestSell = sells.length ? Math.min(...sells) : 0;
  const highestBuy = buys.length ? Math.max(...buys) : 0;

  let basis: PriceInsight['basis'] = median24h ? 'stats' : 'none';
  let reference = median24h;
  if (!reference && sells.length) {
    // No trades closed in 24h: the cheapest few online listings are the market.
    reference = Math.round(median(sells.sort((a, b) => a - b).slice(0, 5)));
    basis = 'orders';
  }

  let suggestSell = reference;
  if (lowestSell && reference) {
    if (lowestSell <= reference * 1.1) suggestSell = Math.max(lowestSell - 1, Math.round(reference * 0.85));
    if (lowestSell < reference * 0.85) suggestSell = lowestSell;
  }
  if (highestBuy && suggestSell <= highestBuy) suggestSell = highestBuy + 1;

  let suggestBuy = reference ? Math.round(reference * 0.85) : 0;
  if (highestBuy && reference && highestBuy >= suggestBuy) suggestBuy = Math.min(highestBuy + 1, reference);
  if (lowestSell && suggestBuy >= lowestSell) suggestBuy = Math.max(1, lowestSell - 1);

  const confidence: InsightConfidence =
    basis === 'none' ? 'none' : basis === 'orders' || volume24h < 3 ? 'low' : volume24h < 15 ? 'medium' : 'high';

  return {
    slug: input.slug,
    rank: input.rank,
    median24h,
    medianPrev24h,
    trendPct: median24h && medianPrev24h ? Math.round(((median24h - medianPrev24h) / medianPrev24h) * 100) : 0,
    volume24h,
    lowestSell,
    highestBuy,
    onlineSellers: sells.length,
    onlineBuyers: buys.length,
    suggestSell: Math.max(0, suggestSell),
    suggestBuy: Math.max(0, suggestBuy),
    confidence,
    basis,
    updatedAt: now.toISOString()
  };
}

// ---------------------------------------------------------------------------
// Watchers
// ---------------------------------------------------------------------------

export type WatchSide = 'SELL' | 'BUY';

export interface PriceWatcher {
  id: string;
  name: string;
  slug: string;
  rank?: number;
  /** SELL: tell me when I can sell at ≥ target. BUY: when I can buy at ≤ target. */
  side: WatchSide;
  target: number;
  /** Also report when the price is within this % of the target. */
  marginPct: number;
  enabled: boolean;
  lastInsight?: PriceInsight;
  lastCheckedAt?: string;
  createdAt: string;
}

export interface WatchHit {
  watcherId: string;
  name: string;
  side: WatchSide;
  target: number;
  price: number;
  status: 'reached' | 'near';
  /** Distance from target in % (≤ 0 when reached). */
  gapPct: number;
  suggestion: number;
}

export interface WatchReport {
  id: string;
  at: string;
  checked: number;
  hits: WatchHit[];
}

/**
 * Price used to judge a watcher: what you could realistically get (SELL) or
 * pay (BUY) right now. Falls back to the 24h median.
 */
export function watchPrice(side: WatchSide, insight: PriceInsight): number {
  if (side === 'SELL') return insight.suggestSell || insight.median24h;
  return insight.lowestSell || insight.suggestBuy || insight.median24h;
}

export function watcherHit(watcher: PriceWatcher, insight: PriceInsight): WatchHit | null {
  if (!watcher.enabled || watcher.target <= 0 || insight.basis === 'none') return null;
  const price = watchPrice(watcher.side, insight);
  if (!price) return null;
  // Positive gap = still short of the target.
  const gapPct = watcher.side === 'SELL'
    ? ((watcher.target - price) / watcher.target) * 100
    : ((price - watcher.target) / watcher.target) * 100;
  const status = gapPct <= 0 ? 'reached' : gapPct <= watcher.marginPct ? 'near' : null;
  if (!status) return null;
  return {
    watcherId: watcher.id,
    name: watcher.name,
    side: watcher.side,
    target: watcher.target,
    price,
    status,
    gapPct: Math.round(gapPct * 10) / 10,
    suggestion: watcher.side === 'SELL' ? insight.suggestSell : insight.suggestBuy
  };
}
