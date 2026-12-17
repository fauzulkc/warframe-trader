# Tauri 2 + Rust spike: results

Date: 2026-10-24. Machine: the dev box (Windows 11 26200). Everything here lives in `rust/`; nothing outside it was changed.

## Verdict

- **Disk: a huge win.** The installer is **3.0 MB instead of 77 MB** (25x smaller), and the exe is **7.0 MB instead of 180 MB**.
- **RAM: a real win, but not 10x.** Our own process drops from about 167 MB (Electron main) to about **33 MB**. The UI still runs in a Chromium engine (WebView2), so the whole app is about 400 MB working set against about 500 MB for Electron.
- **Windows OCR is better than tesseract here:** it reads 57% of item names against 16% for tesseract, it is about 3x faster, and there is nothing to bundle. It should replace tesseract, but only after the layout and matching pipeline is ported on top of it (see below).
- The Rust core is safe by construction: `unsafe_code = "forbid"` on every crate, including the Tauri shell. There is no OpenSSL (rustls only), `cargo deny` passes, and `cargo audit` passes (2 Linux-only GTK advisories are ignored, with reasons in `.cargo/audit.toml`).

## Size

| | Electron 1.2.0 (`release/1.2.0`) | Tauri spike (`target/release`) |
| --- | --- | --- |
| Installer | 80.8 MB (77.1 MiB) NSIS | **3.18 MB (3.03 MiB)** NSIS, current-user |
| Main exe | 188.8 MB (180 MiB) | **7.4 MB (7.02 MiB)**, with the UI, catalog and slug data embedded |
| Installed folder | 252 MB (`win-unpacked`) | about 7.4 MB plus the shared WebView2 runtime, which is already on every Windows 11 machine |
| OCR model and runtime | 5.2 MB `eng.traineddata` + 30 MB `tesseract.js-core` | 0 (Windows.Media.Ocr is part of the OS) |

Release profile: `opt-level="s"`, LTO, 1 codegen unit, `panic="abort"`, stripped. A clean release build takes about 15 minutes; incremental builds are much faster.

## Memory (working set, all processes in the app's process tree)

| | Processes | Total working set | Private bytes | Own (main) process |
| --- | --- | --- | --- | --- |
| Electron 1.2.0, running instance (main, GPU, utility, renderer) | 4 | **~496 MB** | ~533 MB | 167 MB |
| Tauri spike, idle (20 s after launch, Overview screen) | 7 (1 exe + 6 WebView2) | **~406 MB** | ~276 MB | **33 MB** |
| Tauri spike, active (`--selftest`: 10 live price lookups + 1 Windows OCR pass) | 7 | **~415 MB peak** | ~438 MB | **32 MB** |
| tesseract.js alone (raw OCR over the 25 fixtures, Node) | 1 | 136 MB RSS | | |

Caveats:
- The Electron numbers are from the instance that was already running (`release\1.2.0\win-unpacked`), so its uptime and screen are unknown.
- The working set of WebView2 counts shared Edge DLL pages in every process, so it overstates what Tauri really adds.
- The honest summary: the UI engine costs about the same either way; the backend goes from Node plus tesseract (about 170 MB and up) to Rust (about 33 MB).

## OCR: Windows.Media.Ocr vs tesseract.js

`cargo run --release -p wft-ocr --example ocr_bench` runs both engines on the same 25 hand-labelled fixtures in `tests/fixtures/screenshots`. The tesseract text comes from `node rust/ocr-bench/tesseract_raw.mjs`, which uses the bundled model offline. The full table is in [ocr-bench/RESULTS.md](ocr-bench/RESULTS.md).

| Engine (raw text, no preprocessing or matching) | Item names readable | Name words found | Avg time per image |
| --- | --- | --- | --- |
| tesseract.js (PSM 3, bundled eng model) | 54/335 = 16.1% | 34.4% | 1373 ms |
| Windows OCR 1x | 102/335 = 30.4% | 56.2% | 231 ms |
| **Windows OCR 2x upscale** | **191/335 = 57.0%** | **75.0%** | **416 ms** |
| Windows OCR 3x upscale | 195/335 = 58.2% | 75.4% | 617 ms |

Windows OCR engine init takes 34 ms; tesseract init takes 454 ms.

"Readable" means every word of the item's name appears in the raw text. Both engines are fully local: the image is decoded in memory and recognized on the device, and nothing goes on the network.

- **Strong:** foundry (47/51 at 2x) and weapons inventory (86/108 at 2x).
- **Weak for both engines:** relic grids (20/90 at 2x, 3/90 for tesseract), because the short codes are misread ("A1" comes out as "Al"), and prime-part grids (24/65).
- The existing TS pipeline crops and preprocesses before OCR. Its end-to-end score is 14.9% recall (`tests/fixtures/screenshots/REPORT.md`, same date), so raw Windows OCR already beats the current full pipeline.

**Good enough to replace tesseract? Yes, as the engine.** Port the layout logic (spatial chunker, hybrid matcher, relic and mod-rank parsing) to Rust on top of Windows OCR's word boxes, which `wft-ocr` already returns in source pixels. Then rerun the labelled suite end to end before deleting tesseract.

Things to know:
- Windows OCR needs an OCR language for the user's profile (English is standard on English Windows). `WinOcr::new()` returns a clear `NoLanguage` error when there is none.
- It is Windows-only. This only matters if the Discord bot (`bot/`) needs OCR on a non-Windows host.

## What was built

| Path | What |
| --- | --- |
| `Cargo.toml` | Workspace: `unsafe_code = "forbid"` lint for all members, size-tuned release profile |
| `deny.toml`, `.cargo/audit.toml` | Licence allow-list, bans on `openssl-sys` and `native-tls`, crates.io only, advisory policy |
| `crates/wft-catalog` | Embeds `electron/data/catalog.json` and `market_slugs.json` (`include_bytes!`) and ports `resolveMarketSlug` and `normalizeKey`. Its 9 tests port every case in `tests/market_slugs.test.ts`, including the ≥99% catalog coverage test. |
| `crates/wft-market` | reqwest + rustls client for `/v2/orders/item/{slug}`, `https_only`, 15 s timeout, one request every 450 ms or more (a FIFO async mutex, like the Electron queue). The rusqlite (bundled) `market_cache` uses the exact Electron schema with a 15-minute TTL. 5 tests, plus 1 live test (`cargo test -p wft-market -- --ignored`, which passed). |
| `crates/wft-ocr` | Safe `Windows.Media.Ocr` wrapper: in-memory decode, optional upscale (capped at the engine's max dimension), lines and words with boxes. 1 test plus the `ocr_bench` example. |
| `app/` | Tauri 2 shell. `vite.config.ts` builds the **unchanged** React UI from `../../src` (read-only, through aliases) into `app/dist`. `ui/entry.ts` installs the existing browser-preview mock API and then routes `syncItemPrice`, and a new `lookupPrice`, to the Rust command `price_lookup`. |
| `app/src-tauri` | The `price_lookup(name, force?)` command (input length checked). Strict CSP (`script-src 'self'`, `connect-src ipc:`), `freezePrototype`, a capability with only `core:default`, and no fs/shell/http/opener plugins. The `--selftest` flag drives the memory numbers above. |

Checked: `cargo test --workspace` passes (17 tests, 1 live test ignored by default), and so do `cargo deny check` and `cargo audit`. The release exe launched and rendered the full Overview screen. A `--selftest` run wrote real warframe.market prices to `%APPDATA%\app.warframetrader.desktop\market_cache.sqlite`; 8 of the 10 lookups had finished when the app was closed at 30 s.

### How to build

```powershell
cd rust; . .\env.ps1                     # cargo home, TEMP and npm cache on D: (C: was full during the spike)
cargo test --workspace
cd ..; node node_modules/vite/bin/vite.js build --config rust/app/vite.config.ts   # UI → rust/app/dist
cd rust\app; npx @tauri-apps/cli@2 build # exe + NSIS installer under rust/target/release
```

## Left to port (roughly in this order)

1. **The rest of the IPC surface.** About 40 `electronAPI` methods (`electron/preload.ts`, `electron/main.ts`) are still served by the mock: inventory, sets, loose sales, trades, settings, item details, browse index, watchers, price insight, and others.
2. **Database.** Everything else in `electron/db/database.ts` (inventory, trades, settings, history). rusqlite can open the Electron app's existing SQLite file directly, so there is a migration path with no export step.
3. **The OCR pipeline on Windows OCR:** `parser`, `spatial_chunker`, `hybrid_matcher`, `fuzzy`, `riven_parser`, `mod_rank`, `digup_pipeline` and `image` preprocessing (about 2.4k lines). Then retire tesseract.js and the 5 MB model.
4. **Screenshot watcher** (`electron/watcher.ts`, chokidar): use the `notify` crate. **Screenshot folder detection** (`electron/system/screenshot_folders.ts`).
5. **EE.log trade watcher** (`electron/trades/ee_log_watcher.ts`): `notify` plus incremental tail parsing.
6. **Tray** (`electron/tray.ts`): Tauri's `tray-icon` feature. Also single instance (`tauri-plugin-single-instance`) and notifications.
7. **Market extras:** v1 statistics (48 h median and volume), riven auctions (`de_rivens.ts`), price insights, watchers and the hourly cron (`cron.ts`, `watchers.ts`, `insights.ts`).
8. **Trade advisor** (`electron/market/trade_advisor.ts`), plus shared pricing and trade-stat logic in `shared/`. Either port it to Rust or keep it in TS in the webview.
9. **Discord.** The relay (`electron/discord/relay.ts`) and the bot (`bot/`, discord.js). The bot is a separate process and can stay on Node for now; a later port would use `serenity` or `twilight`.
10. **Packaging polish:** a real icon (the spike uses a placeholder generated from `app/src-tauri/icons/source.svg`), code signing, an updater, and a custom title bar as in Wiregent if wanted.

Known spike gaps:
- Like Electron, prices ignore mod rank. Serration shows a lowest sell of 2p and a highest buy of 20p because ranks are mixed.
- The UI still installs the mock data for everything except prices.
