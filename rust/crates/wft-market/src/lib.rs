//! warframe.market client: rustls-only HTTPS, one request at a time about every 450 ms
//! (like `electron/market/client.ts`), and a SQLite `market_cache` with the same schema as
//! `electron/db/database.ts`, so it can share the Electron app's database file.
#![forbid(unsafe_code)]

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;
use tokio::time::Instant;

pub const BASE_URL: &str = "https://api.warframe.market/v2";
/// ~2.2 requests per second (safe below Cloudflare 3.0 limit)
pub const MIN_INTERVAL: Duration = Duration::from_millis(450);
pub const CACHE_TTL: Duration = Duration::from_secs(15 * 60);

pub const MARKET_CACHE_SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS market_cache (
      slug TEXT PRIMARY KEY,
      lowest_sell REAL DEFAULT 0,
      highest_buy REAL DEFAULT 0,
      median_48h REAL DEFAULT 0,
      volume_48h INTEGER DEFAULT 0,
      ducat_ratio REAL DEFAULT 0,
      updated_at TEXT NOT NULL
    );";

#[derive(Debug, thiserror::Error)]
pub enum MarketError {
    #[error("database: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("network: {0}")]
    Http(#[from] reqwest::Error),
    #[error("market API returned HTTP {0}")]
    Status(u16),
    #[error("slug contains characters a market slug never has: {0:?}")]
    BadSlug(String),
}

/// Same shape the renderer gets from Electron's `sync-item-price`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketItemOrders {
    pub slug: String,
    pub market_slug: String,
    pub lowest_sell_price: f64,
    pub highest_buy_price: f64,
    pub active_sellers_count: u32,
    pub updated_at: String,
    pub from_cache: bool,
}

pub struct MarketClient {
    http: reqwest::Client,
    base_url: String,
    db: Mutex<Connection>,
    last_request: tokio::sync::Mutex<Option<Instant>>,
    min_interval: Duration,
}

pub fn now_iso() -> String {
    OffsetDateTime::now_utc().format(&Rfc3339).unwrap_or_default()
}

/// Lowest online sell and highest online buy from a v2 `/orders/item/{slug}` body (or the v1 `payload.orders` shape).
pub fn summarize_orders(body: &Value) -> (f64, f64, u32) {
    let orders = body
        .get("data")
        .and_then(Value::as_array)
        .or_else(|| body.pointer("/payload/orders").and_then(Value::as_array));
    let (mut low, mut high, mut sellers) = (f64::INFINITY, 0.0_f64, 0u32);
    for o in orders.into_iter().flatten() {
        let kind = o.get("type").or_else(|| o.get("order_type")).and_then(Value::as_str);
        let visible = o.get("visible").and_then(Value::as_bool) != Some(false);
        let online = matches!(o.pointer("/user/status").and_then(Value::as_str), Some("ingame" | "online"));
        let Some(plat) = o.get("platinum").and_then(Value::as_f64) else { continue };
        if !visible || !online {
            continue;
        }
        match kind {
            Some("sell") => {
                sellers += 1;
                low = low.min(plat);
            }
            Some("buy") => high = high.max(plat),
            _ => {}
        }
    }
    (if low.is_finite() { low } else { 0.0 }, high, sellers)
}

impl MarketClient {
    pub fn open(db_path: &Path) -> Result<Self, MarketError> {
        Self::with_connection(Connection::open(db_path)?)
    }

    pub fn in_memory() -> Result<Self, MarketError> {
        Self::with_connection(Connection::open_in_memory()?)
    }

    fn with_connection(conn: Connection) -> Result<Self, MarketError> {
        conn.execute_batch(MARKET_CACHE_SCHEMA)?;
        let http = reqwest::Client::builder()
            .https_only(true)
            .timeout(Duration::from_secs(15))
            .user_agent(concat!("WarframeTraderCompanion/", env!("CARGO_PKG_VERSION"), " (rust)"))
            .build()?;
        Ok(Self {
            http,
            base_url: BASE_URL.to_string(),
            db: Mutex::new(conn),
            last_request: tokio::sync::Mutex::new(None),
            min_interval: MIN_INTERVAL,
        })
    }

    pub fn with_min_interval(mut self, d: Duration) -> Self {
        self.min_interval = d;
        self
    }

    /// Waits until at least `min_interval` has passed since the previous request started.
    /// Callers queue on the mutex in arrival order, like the Electron request queue.
    pub async fn wait_turn(&self) {
        let mut last = self.last_request.lock().await;
        if let Some(prev) = *last {
            let due = prev + self.min_interval;
            if Instant::now() < due {
                tokio::time::sleep_until(due).await;
            }
        }
        *last = Some(Instant::now());
    }

    /// Last known (lowest_sell, highest_buy, updated_at) for a slug, regardless of age. Never touches the network.
    pub fn cached(&self, slug: &str) -> Result<Option<(f64, f64, String)>, MarketError> {
        let db = self.db.lock().expect("db mutex");
        Ok(db
            .query_row("SELECT lowest_sell, highest_buy, updated_at FROM market_cache WHERE slug = ?1", [slug], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?)
    }

    pub fn store(&self, slug: &str, lowest_sell: f64, highest_buy: f64, updated_at: &str) -> Result<(), MarketError> {
        let db = self.db.lock().expect("db mutex");
        db.execute(
            "INSERT INTO market_cache (slug, lowest_sell, highest_buy, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(slug) DO UPDATE SET
               lowest_sell = excluded.lowest_sell,
               highest_buy = excluded.highest_buy,
               updated_at = excluded.updated_at",
            params![slug, lowest_sell, highest_buy, updated_at],
        )?;
        Ok(())
    }

    /// Live orders for an item name or slug, served from the cache when it is under 15 minutes old.
    /// `Ok(None)` means warframe.market has no listing for it.
    pub async fn item_orders(&self, name_or_slug: &str, force_refresh: bool) -> Result<Option<MarketItemOrders>, MarketError> {
        let Some(market_slug) = wft_catalog::resolve_market_slug(name_or_slug) else { return Ok(None) };
        if !market_slug.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_') {
            return Err(MarketError::BadSlug(market_slug));
        }

        if !force_refresh {
            if let Some((low, high, at)) = self.cached(&market_slug)? {
                let fresh = OffsetDateTime::parse(&at, &Rfc3339)
                    .map(|t| (OffsetDateTime::now_utc() - t).unsigned_abs() < CACHE_TTL)
                    .unwrap_or(false);
                if fresh {
                    return Ok(Some(MarketItemOrders {
                        slug: name_or_slug.to_string(),
                        market_slug,
                        lowest_sell_price: low,
                        highest_buy_price: high,
                        active_sellers_count: 1,
                        updated_at: at,
                        from_cache: true,
                    }));
                }
            }
        }

        self.wait_turn().await;
        let res = self
            .http
            .get(format!("{}/orders/item/{market_slug}", self.base_url))
            .header("Accept", "application/json")
            .header("Language", "en")
            .header("Platform", "pc")
            .send()
            .await?;
        if res.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !res.status().is_success() {
            return Err(MarketError::Status(res.status().as_u16()));
        }
        let body: Value = res.json().await?;
        let (low, high, sellers) = summarize_orders(&body);
        let at = now_iso();
        self.store(&market_slug, low, high, &at)?;
        Ok(Some(MarketItemOrders {
            slug: name_or_slug.to_string(),
            market_slug,
            lowest_sell_price: low,
            highest_buy_price: high,
            active_sellers_count: sellers,
            updated_at: at,
            from_cache: false,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn summarizes_only_visible_online_orders() {
        let body = json!({ "data": [
            { "type": "sell", "platinum": 30, "visible": true, "user": { "status": "ingame" } },
            { "type": "sell", "platinum": 12, "visible": true, "user": { "status": "offline" } },
            { "type": "sell", "platinum": 25, "user": { "status": "online" } },
            { "type": "sell", "platinum": 5, "visible": false, "user": { "status": "ingame" } },
            { "type": "buy", "platinum": 20, "visible": true, "user": { "status": "ingame" } },
            { "type": "buy", "platinum": 40, "visible": true, "user": { "status": "offline" } }
        ]});
        assert_eq!(summarize_orders(&body), (25.0, 20.0, 2));
        assert_eq!(summarize_orders(&json!({ "data": [] })), (0.0, 0.0, 0));
        let legacy = json!({ "payload": { "orders": [{ "order_type": "sell", "platinum": 9, "user": { "status": "ingame" } }] } });
        assert_eq!(summarize_orders(&legacy), (9.0, 0.0, 1));
    }

    #[tokio::test]
    async fn fresh_cache_is_served_without_network() {
        let c = MarketClient::in_memory().unwrap();
        c.store("serration", 14.0, 10.0, &now_iso()).unwrap();
        // "Serration [10]" resolves to the same listing; base_url is unreachable to prove no request is made.
        let c = MarketClient { base_url: "https://invalid.invalid".into(), ..c };
        let hit = c.item_orders("Serration [10]", false).await.unwrap().unwrap();
        assert!(hit.from_cache);
        assert_eq!((hit.market_slug.as_str(), hit.lowest_sell_price, hit.highest_buy_price), ("serration", 14.0, 10.0));
    }

    #[tokio::test]
    async fn unknown_items_resolve_to_none_without_network() {
        let c = MarketClient::in_memory().unwrap();
        assert_eq!(c.item_orders("Definitely Not An Item", false).await.unwrap(), None);
    }

    #[test]
    fn schema_matches_electron_and_upserts() {
        let c = MarketClient::in_memory().unwrap();
        c.store("a", 1.0, 2.0, "2026-01-01T00:00:00Z").unwrap();
        c.store("a", 3.0, 4.0, "2026-01-02T00:00:00Z").unwrap();
        assert_eq!(c.cached("a").unwrap(), Some((3.0, 4.0, "2026-01-02T00:00:00Z".into())));
        let db = c.db.lock().unwrap();
        let cols: Vec<String> = db
            .prepare("SELECT name FROM pragma_table_info('market_cache')")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(cols, ["slug", "lowest_sell", "highest_buy", "median_48h", "volume_48h", "ducat_ratio", "updated_at"]);
    }

    #[tokio::test(start_paused = true)]
    async fn requests_are_spaced_by_min_interval() {
        let c = std::sync::Arc::new(MarketClient::in_memory().unwrap());
        let start = Instant::now();
        let mut handles = Vec::new();
        for _ in 0..5 {
            let c = c.clone();
            handles.push(tokio::spawn(async move {
                c.wait_turn().await;
                Instant::now()
            }));
        }
        let mut times: Vec<Duration> = Vec::new();
        for h in handles {
            times.push(h.await.unwrap() - start);
        }
        times.sort();
        for w in times.windows(2) {
            assert!(w[1] - w[0] >= MIN_INTERVAL, "{times:?}");
        }
        assert!(times[4] >= MIN_INTERVAL * 4);
    }

    /// Live check against warframe.market: `cargo test -p wft-market -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn live_lookup() {
        let c = MarketClient::in_memory().unwrap();
        let got = c.item_orders("Serration", true).await.unwrap().unwrap();
        assert!(got.lowest_sell_price > 0.0, "{got:?}");
        let cached = c.item_orders("Serration", false).await.unwrap().unwrap();
        assert!(cached.from_cache);
    }
}
