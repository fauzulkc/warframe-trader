# Security rules (Rust port)

1. **No unsafe.** Every crate inherits `unsafe_code = "forbid"` from the workspace and repeats `#![forbid(unsafe_code)]` at the crate root. Windows APIs are called through the safe `windows` crate bindings only.
2. **Local only.** Screenshots, OCR, the catalog and the cache never leave the machine. The only network peer is `https://api.warframe.market` (rustls, `https_only`, 15 s timeout, about 2 requests/s or fewer). No telemetry.
3. **Small webview surface.** The CSP allows `script-src 'self'` and `connect-src ipc:` only, with `freezePrototype` on. The capability grants `core:default` and nothing else: no fs, shell, http or opener plugins. All disk and network work goes through named Rust commands that check their inputs (for example, the name length in `price_lookup`, and only `[a-z0-9_]` market slugs reach a URL).
4. **Supply chain.** `cargo deny check` (licences, bans on OpenSSL and native-tls, crates.io only) and `cargo audit` must pass. Ignored advisories are listed in `.cargo/audit.toml`, each with a reason.
5. **Data is embedded, not fetched.** The catalog and slug list are compiled in with `include_bytes!`, so a tampered file on disk cannot change them.
