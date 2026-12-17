import { getDatabase, persistDatabase } from '../db/database';
import type { MarketStatEntry, MarketOrder } from '@shared/pricing';
import { resolveMarketSlug } from './market_slugs';

export interface MarketItemOrders {
  slug: string;
  lowestSellPrice: number;
  highestBuyPrice: number;
  activeSellersCount: number;
  updatedAt: string;
}

export interface MarketItemStats {
  slug: string;
  median48h: number;
  volume48h: number;
  avgPrice: number;
  updatedAt: string;
}

/** market_cache row key: ranked items get one row per rank ("serration#r10"). */
export function marketCacheKey(itemSlug: string, rank?: number): string {
  return rank === undefined ? itemSlug : `${itemSlug}#r${rank}`;
}

export function toMarketSlug(rawSlug: string): string {
  // Official slug from the bundled warframe.market item list (scripts/build-market-slugs.mjs);
  // the heuristic below only covers names that list has never seen.
  const official = resolveMarketSlug(rawSlug);
  if (official) return official;

  let s = rawSlug
    .replace(/^inv_/, '')
    .toLowerCase()
    .trim();

  // If component blueprint (chassis, neuroptics, systems, etc.), strip _blueprint
  if (/(?:chassis|neuroptics|systems|harness|wings|barrel|receiver|stock|blade|handle|guard|hilt|grip|string|limbs|link|stars|ornament|carapace|cerebrum)_blueprint$/i.test(s)) {
    s = s.replace(/_blueprint$/, '');
  }

  // If bare prime name (e.g. "hydroid_prime"), map to set
  if (s.endsWith('_prime')) {
    s = `${s}_set`;
  }

  return s;
}

class WarframeMarketClient {
  private baseUrl = 'https://api.warframe.market/v2';
  // Statistics and riven auctions only exist on the v1 API (payload.* shape).
  private legacyUrl = 'https://api.warframe.market/v1';
  private requestQueue: (() => Promise<void>)[] = [];
  private isProcessingQueue = false;
  private lastRequestTime = 0;
  private minIntervalMs = 450; // ~2.2 requests per second (safe below Cloudflare 3.0 limit)

  constructor() {}

  private async scheduleRequest<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.requestQueue.push(async () => {
        try {
          const now = Date.now();
          const elapsed = now - this.lastRequestTime;
          if (elapsed < this.minIntervalMs) {
            await new Promise(r => setTimeout(r, this.minIntervalMs - elapsed));
          }
          this.lastRequestTime = Date.now();
          const result = await fn();
          resolve(result);
        } catch (err) {
          reject(err);
        }
      });
      this.processQueue();
    });
  }

  private async processQueue() {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    while (this.requestQueue.length > 0) {
      const task = this.requestQueue.shift();
      if (task) {
        try {
          await task();
        } catch (err) {
          console.error('[WarframeMarketClient] Request failed in queue:', err);
        }
      }
    }

    this.isProcessingQueue = false;
  }

  /**
   * Last known lowest sell price from the local SQLite cache, regardless of age.
   * Never hits the network, so screenshot parsing stays fully offline.
   */
  public getCachedLowestSell(itemSlug: string, rank?: number): number {
    try {
      const db = getDatabase();
      const cached = db.exec('SELECT lowest_sell FROM market_cache WHERE slug = ?', [marketCacheKey(itemSlug, rank)]);
      if (cached.length && cached[0].values.length) return Number(cached[0].values[0][0]) || 0;
    } catch {
      // cache unavailable
    }
    return 0;
  }

  public getQueueLength(): number {
    return this.requestQueue.length;
  }

  /**
   * Lowest online sell / highest online buy. For mods and arcanes pass the
   * rank: warframe.market lists each rank separately (R0 vs max differ by
   * 10× or more), so orders are filtered and cached per rank.
   */
  public async getItemOrders(itemSlug: string, forceRefresh = false, rank?: number): Promise<MarketItemOrders | null> {
    const db = getDatabase();
    const cacheKey = marketCacheKey(itemSlug, rank);

    // Check SQLite cache (15 min TTL)
    if (!forceRefresh) {
      const cached = db.exec('SELECT lowest_sell, highest_buy, updated_at FROM market_cache WHERE slug = ?', [cacheKey]);
      if (cached.length && cached[0].values.length) {
        const [lowSell, highBuy, updatedAt] = cached[0].values[0];
        const ageMs = Date.now() - new Date(String(updatedAt)).getTime();
        if (ageMs < 15 * 60 * 1000) { // 15 mins
          return {
            slug: itemSlug,
            lowestSellPrice: Number(lowSell),
            highestBuyPrice: Number(highBuy),
            activeSellersCount: 1,
            updatedAt: String(updatedAt)
          };
        }
      }
    }

    return this.scheduleRequest(async () => {
      try {
        const marketSlug = toMarketSlug(itemSlug);
        const url = `${this.baseUrl}/orders/item/${marketSlug}`;
        const res = await fetch(url, {
          headers: {
            'Accept': 'application/json',
            'Language': 'en',
            'Platform': 'pc',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
          }
        });

        if (!res.ok) {
          if (res.status === 404) return null;
          throw new Error(`Market API returned HTTP ${res.status}`);
        }

        const json: any = await res.json();
        const allOrders: any[] = json.data || json?.payload?.orders || [];
        const orders = rank === undefined ? allOrders : allOrders.filter(o => (o.rank ?? o.mod_rank ?? 0) === rank);

        // Filter active online sellers
        const onlineSellers = orders.filter((o: any) =>
          (o.type === 'sell' || o.order_type === 'sell') &&
          o.visible !== false &&
          (o.user?.status === 'ingame' || o.user?.status === 'online')
        );

        const onlineBuyers = orders.filter((o: any) =>
          (o.type === 'buy' || o.order_type === 'buy') &&
          o.visible !== false &&
          (o.user?.status === 'ingame' || o.user?.status === 'online')
        );

        let lowestSell = 0;
        if (onlineSellers.length > 0) {
          lowestSell = Math.min(...onlineSellers.map((o: any) => o.platinum));
        }

        let highestBuy = 0;
        if (onlineBuyers.length > 0) {
          highestBuy = Math.max(...onlineBuyers.map((o: any) => o.platinum));
        }

        const nowIso = new Date().toISOString();
        db.run(`
          INSERT INTO market_cache (slug, lowest_sell, highest_buy, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(slug) DO UPDATE SET
            lowest_sell = excluded.lowest_sell,
            highest_buy = excluded.highest_buy,
            updated_at = excluded.updated_at;
        `, [cacheKey, lowestSell, highestBuy, nowIso]);
        persistDatabase();

        return {
          slug: itemSlug,
          lowestSellPrice: lowestSell,
          highestBuyPrice: highestBuy,
          activeSellersCount: onlineSellers.length,
          updatedAt: nowIso
        };
      } catch (err) {
        console.error(`[MarketClient] Error fetching orders for ${itemSlug}:`, err);
        return null;
      }
    });
  }

  public async getItemStatistics(itemSlug: string): Promise<MarketItemStats | null> {
    return this.scheduleRequest(async () => {
      try {
        const url = `${this.legacyUrl}/items/${toMarketSlug(itemSlug)}/statistics`;
        const res = await fetch(url, {
          headers: {
            'Platform': 'pc',
            'Language': 'en',
            'User-Agent': 'WarframeTraderCompanion/1.0'
          }
        });

        if (!res.ok) return null;

        const data: any = await res.json();
        const stats48h = data?.payload?.statistics_closed?.['48hours'] || [];

        let median = 0;
        let volume = 0;
        let avg = 0;

        if (stats48h.length > 0) {
          const lastEntry = stats48h[stats48h.length - 1];
          median = lastEntry.median || lastEntry.avg_price || 0;
          volume = stats48h.reduce((acc: number, curr: any) => acc + (curr.volume || 0), 0);
          avg = lastEntry.avg_price || median;
        }

        return {
          slug: itemSlug,
          median48h: median,
          volume48h: volume,
          avgPrice: avg,
          updatedAt: new Date().toISOString()
        };
      } catch (err) {
        console.error(`[MarketClient] Error fetching stats for ${itemSlug}:`, err);
        return null;
      }
    });
  }

  /**
   * Raw closed-trade buckets (hourly for the last 48h) and live orders for one
   * item, for price insights. Both calls go through the rate-limited queue;
   * either part comes back empty rather than failing the whole lookup.
   */
  public async getMarketSnapshot(itemSlug: string): Promise<{ marketSlug: string; hourly: MarketStatEntry[]; orders: MarketOrder[]; found: boolean }> {
    const marketSlug = toMarketSlug(itemSlug);
    const headers = { 'Accept': 'application/json', 'Platform': 'pc', 'Language': 'en', 'User-Agent': 'WarframeTraderCompanion/1.2' };
    let found = false;

    const hourly = await this.scheduleRequest(async () => {
      try {
        const res = await fetch(`${this.legacyUrl}/items/${marketSlug}/statistics`, { headers });
        if (!res.ok) return [] as MarketStatEntry[];
        found = true;
        const data: any = await res.json();
        return (data?.payload?.statistics_closed?.['48hours'] || []) as MarketStatEntry[];
      } catch (err) {
        console.error(`[MarketClient] Statistics failed for ${marketSlug}:`, err);
        return [] as MarketStatEntry[];
      }
    });

    const orders = await this.scheduleRequest(async () => {
      try {
        const res = await fetch(`${this.baseUrl}/orders/item/${marketSlug}`, { headers });
        if (!res.ok) return [] as MarketOrder[];
        found = true;
        const json: any = await res.json();
        return ((json.data || []) as any[]).map(o => ({
          type: o.type || o.order_type,
          platinum: o.platinum,
          quantity: o.quantity,
          visible: o.visible,
          rank: o.rank ?? o.mod_rank,
          user: { status: o.user?.status }
        })) as MarketOrder[];
      } catch (err) {
        console.error(`[MarketClient] Orders failed for ${marketSlug}:`, err);
        return [] as MarketOrder[];
      }
    });

    return { marketSlug, hourly, orders, found };
  }

  public async searchRivenAuctions(weaponSlug: string): Promise<any[]> {
    return this.scheduleRequest(async () => {
      try {
        const url = `${this.legacyUrl}/auctions/search?type=riven&weapon_url_name=${encodeURIComponent(weaponSlug)}&sort_by=price_asc`;
        const res = await fetch(url, {
          headers: {
            'Platform': 'pc',
            'Language': 'en',
            'User-Agent': 'WarframeTraderCompanion/1.0'
          }
        });

        if (!res.ok) return [];
        const data: any = await res.json();
        return data?.payload?.auctions || [];
      } catch (err) {
        console.error(`[MarketClient] Error fetching riven auctions for ${weaponSlug}:`, err);
        return [];
      }
    });
  }
}

export const marketClient = new WarframeMarketClient();
