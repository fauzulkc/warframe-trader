import { getDatabase, persistDatabase } from '../db/database';
import { marketClient, marketCacheKey } from './client';
import { marketRank } from './item_rank';
import { computePriceInsight, type PriceInsight } from '@shared/pricing';

/** Price insights are cached locally; one fetch costs two market requests. */
const TTL_MS = 30 * 60 * 1000;

let ready = false;
function ensureTable() {
  if (ready) return;
  getDatabase().run(`
    CREATE TABLE IF NOT EXISTS price_insights (
      key TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  ready = true;
}

export function toItemSlug(name: string): string {
  return name.toLowerCase().replace(/\s*\[\d+\]\s*$/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

const keyOf = (slug: string, rank?: number) => (rank === undefined ? slug : `${slug}#${rank}`);

export function getCachedInsight(slug: string, rank?: number): PriceInsight | null {
  ensureTable();
  const res = getDatabase().exec('SELECT json FROM price_insights WHERE key = ?', [keyOf(slug, rank)]);
  if (!res.length || !res[0].values.length) return null;
  try {
    return JSON.parse(String(res[0].values[0][0]));
  } catch {
    return null;
  }
}

const inFlight = new Map<string, Promise<PriceInsight | null>>();

/**
 * Latest market view for an item: 24h median, trend, best online orders and a
 * suggested sell/buy price. Served from the local cache when fresh.
 * Returns null only when warframe.market doesn't list the item at all.
 */
export async function getPriceInsight(nameOrSlug: string, opts: { force?: boolean; rank?: number } = {}): Promise<PriceInsight | null> {
  const slug = toItemSlug(nameOrSlug);
  // Mods and arcanes are priced per rank (default R0); everything else has none.
  const rank = marketRank(nameOrSlug, opts.rank) ?? marketRank(slug, opts.rank);
  const key = keyOf(slug, rank);
  const cached = getCachedInsight(slug, rank);
  if (!opts.force && cached && Date.now() - new Date(cached.updatedAt).getTime() < TTL_MS) return cached;

  const pending = inFlight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const snap = await marketClient.getMarketSnapshot(slug);
    if (!snap.found) return cached;
    const insight = computePriceInsight({ slug, hourly: snap.hourly, orders: snap.orders, rank });
    ensureTable();
    const db = getDatabase();
    db.run(
      'INSERT INTO price_insights (key, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at',
      [key, JSON.stringify(insight), insight.updatedAt]
    );
    // Keep the price shown elsewhere in the app (inventory, sets) in step.
    if (insight.lowestSell || insight.median24h) {
      db.run(
        `INSERT INTO market_cache (slug, lowest_sell, highest_buy, median_48h, volume_48h, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET lowest_sell = excluded.lowest_sell, highest_buy = excluded.highest_buy,
           median_48h = excluded.median_48h, volume_48h = excluded.volume_48h, updated_at = excluded.updated_at`,
        [marketCacheKey(slug, rank), insight.lowestSell || insight.median24h, insight.highestBuy, insight.median24h, insight.volume24h, insight.updatedAt]
      );
    }
    persistDatabase();
    return insight;
  })().finally(() => inFlight.delete(key));

  inFlight.set(key, job);
  return job;
}
