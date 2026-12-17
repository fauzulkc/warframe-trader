//! Tauri shell for the Warframe Trader spike: serves the existing React UI and answers
//! one real command, `price_lookup`, through the Rust market client.
#![forbid(unsafe_code)]

use std::sync::Arc;
use tauri::Manager;
use wft_market::{MarketClient, MarketItemOrders};

pub struct AppState {
    pub market: Arc<MarketClient>,
}

/// Longest name the UI could plausibly send; anything bigger is refused before any work.
const MAX_NAME_LEN: usize = 120;

pub async fn lookup(market: &MarketClient, name: &str, force: bool) -> Result<Option<MarketItemOrders>, String> {
    if name.trim().is_empty() || name.len() > MAX_NAME_LEN {
        return Err("item name must be 1-120 characters".into());
    }
    market.item_orders(name, force).await.map_err(|e| e.to_string())
}

/// Live warframe.market orders for an item name or slug (cached 15 minutes unless `force`).
#[tauri::command]
async fn price_lookup(state: tauri::State<'_, AppState>, name: String, force: Option<bool>) -> Result<Option<MarketItemOrders>, String> {
    lookup(&state.market, &name, force.unwrap_or(false)).await
}

/// Self-test for the spike's memory numbers: `warframe-trader.exe --selftest` runs 10 live price
/// lookups and one Windows OCR pass in-process after the window is up, then keeps running.
fn selftest(market: Arc<MarketClient>) {
    tauri::async_runtime::spawn(async move {
        let started = std::time::Instant::now();
        for name in [
            "Serration", "Hydroid Prime Systems", "Axi A1 Radiant", "Arcane Energize", "Bronco Prime Barrel",
            "Nyx Prime Neuroptics", "Lua Lens", "Neo N6", "Secura Dual Cestra", "Hydroid Prime Set",
        ] {
            let got = lookup(&market, name, true).await;
            eprintln!("[selftest] {name}: {got:?}");
        }
        let png = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/screenshots/inv_prime_parts_1.png");
        if let Ok(bytes) = std::fs::read(&png) {
            let lines = tauri::async_runtime::spawn_blocking(move || {
                wft_ocr::WinOcr::new().and_then(|o| o.recognize(&bytes, 2.0)).map(|out| out.lines.len())
            })
            .await;
            eprintln!("[selftest] ocr lines: {lines:?}");
        }
        eprintln!("[selftest] done in {:?}", started.elapsed());
    });
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let market = Arc::new(MarketClient::open(&dir.join("market_cache.sqlite"))?);
            if std::env::args().any(|a| a == "--selftest") {
                selftest(market.clone());
            }
            app.manage(AppState { market });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![price_lookup])
        .run(tauri::generate_context!())
        .expect("error while running Warframe Trader");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn rejects_empty_and_oversized_names() {
        let m = MarketClient::in_memory().unwrap();
        assert!(lookup(&m, "  ", false).await.is_err());
        assert!(lookup(&m, &"x".repeat(500), false).await.is_err());
        assert_eq!(lookup(&m, "Definitely Not An Item", false).await, Ok(None));
    }

    #[tokio::test]
    async fn serves_cached_price() {
        let m = MarketClient::in_memory().unwrap();
        let now = wft_market::now_iso();
        m.store("serration", 14.0, 10.0, &now).unwrap();
        let got = lookup(&m, "Serration", false).await.unwrap().unwrap();
        assert_eq!(got.lowest_sell_price, 14.0);
    }
}
