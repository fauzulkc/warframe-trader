//! Raw-OCR comparison on the labelled fixtures in tests/fixtures/screenshots.
//!   cargo run --release -p wft-ocr --example ocr_bench
//! Scores Windows OCR (scale 1x, 2x, 3x) and, if rust/ocr-bench/tesseract_raw.json exists
//! (from `node ocr-bench/tesseract_raw.mjs`), tesseract.js on the same images with the same scoring:
//! an expected item counts as "readable" when every word of its name appears in the OCR text.
//! Writes rust/ocr-bench/RESULTS.md.
use regex::Regex;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::time::Instant;
use wft_ocr::WinOcr;

/// Port of normalizeName in tests/screenshot_accuracy.ts.
fn normalize_name(name: &str) -> String {
    let s = name.to_lowercase();
    let s = Regex::new(r"\s*\[\d+\]\s*").unwrap().replace_all(&s, " ");
    let s = s.replace('&', "and");
    let s = Regex::new(r"\s+(blueprint|relic|set)\b").unwrap().replace_all(&s, "");
    let s = Regex::new(r"\s+(intact|exceptional|flawless|radiant)\b").unwrap().replace_all(&s, "");
    let s = Regex::new(r"[^a-z0-9]+").unwrap().replace_all(&s, " ");
    s.trim().to_string()
}

fn words(text: &str) -> HashSet<String> {
    let s = Regex::new(r"[^a-z0-9]+").unwrap().replace_all(&text.to_lowercase(), " ").to_string();
    s.split_whitespace().map(str::to_string).collect()
}

#[derive(Default, Clone, Copy)]
struct Score {
    items: usize,
    readable: usize,
    words: usize,
    words_found: usize,
    ms: f64,
}

fn score(expected: &[String], text: &str) -> Score {
    let bag = words(text);
    let mut s = Score::default();
    for name in expected {
        let ws: Vec<&str> = name.split_whitespace().collect();
        let found = ws.iter().filter(|w| bag.contains(**w)).count();
        s.items += 1;
        s.words += ws.len();
        s.words_found += found;
        if found == ws.len() {
            s.readable += 1;
        }
    }
    s
}

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let dir = root.join("tests/fixtures/screenshots");
    let bench_dir = root.join("rust/ocr-bench");
    let expected: Value = serde_json::from_slice(&std::fs::read(dir.join("expected.json")).unwrap()).unwrap();
    let tess: Option<Value> = std::fs::read(bench_dir.join("tesseract_raw.json")).ok().map(|b| serde_json::from_slice(&b).unwrap());

    let t0 = Instant::now();
    let ocr = WinOcr::new().expect("Windows OCR engine");
    let init_ms = t0.elapsed().as_secs_f64() * 1000.0;
    println!("Windows OCR language: {} (engine init {init_ms:.0} ms)", ocr.language());

    let scales = [1.0_f32, 2.0, 3.0];
    let mut engines: BTreeMap<String, Score> = BTreeMap::new();
    let mut rows = Vec::new();
    for case in expected["cases"].as_array().unwrap() {
        let file = case["file"].as_str().unwrap();
        let names: Vec<String> = case["items"].as_array().unwrap().iter().map(|i| normalize_name(i[0].as_str().unwrap())).collect();
        let png = std::fs::read(dir.join(file)).unwrap();
        let mut cells = vec![file.to_string(), names.len().to_string()];

        if let Some(t) = tess.as_ref().and_then(|t| t.get(file)) {
            let mut s = score(&names, t["text"].as_str().unwrap_or(""));
            s.ms = t["ms"].as_f64().unwrap_or(0.0);
            cells.push(format!("{}/{} · {:.0} ms", s.readable, s.items, s.ms));
            add(engines.entry("tesseract.js (raw, PSM 3)".into()).or_default(), s);
        } else {
            cells.push("—".into());
        }
        for &scale in &scales {
            let t = Instant::now();
            let out = ocr.recognize(&png, scale).expect("recognize");
            let mut s = score(&names, &out.text());
            s.ms = t.elapsed().as_secs_f64() * 1000.0;
            cells.push(format!("{}/{} · {:.0} ms", s.readable, s.items, s.ms));
            add(engines.entry(format!("Windows OCR {scale}x")).or_default(), s);
            if scale == 2.0 {
                std::fs::create_dir_all(bench_dir.join("windows_text")).ok();
                std::fs::write(bench_dir.join("windows_text").join(format!("{file}.txt")), out.text()).ok();
            }
        }
        println!("{}", cells.join(" | "));
        rows.push(format!("| {} |", cells.join(" | ")));
    }

    let mut md = vec![
        "# Raw OCR comparison".to_string(),
        String::new(),
        format!("{} labelled screenshots from tests/fixtures/screenshots. \"Readable\" = every word of the item's name appears in the engine's raw text (no catalog matching, no preprocessing, no layout logic). Times are per image on this machine, after engine init (Windows OCR init {init_ms:.0} ms).", rows.len()),
        String::new(),
        "| Engine | Items readable | Name words found | Avg ms/image |".into(),
        "| --- | --- | --- | --- |".into(),
    ];
    for (name, s) in &engines {
        let n = rows.len().max(1) as f64;
        md.push(format!(
            "| {name} | {}/{} = **{:.1}%** | {}/{} = {:.1}% | {:.0} |",
            s.readable,
            s.items,
            100.0 * s.readable as f64 / s.items.max(1) as f64,
            s.words_found,
            s.words,
            100.0 * s.words_found as f64 / s.words.max(1) as f64,
            s.ms / n
        ));
    }
    md.push(String::new());
    md.push("| Screenshot | Items | tesseract.js | Win 1x | Win 2x | Win 3x |".into());
    md.push("| --- | --- | --- | --- | --- | --- |".into());
    md.extend(rows);
    std::fs::create_dir_all(&bench_dir).ok();
    std::fs::write(bench_dir.join("RESULTS.md"), md.join("\n") + "\n").unwrap();
    println!("\nwrote {}", bench_dir.join("RESULTS.md").display());
}

fn add(acc: &mut Score, s: Score) {
    acc.items += s.items;
    acc.readable += s.readable;
    acc.words += s.words;
    acc.words_found += s.words_found;
    acc.ms += s.ms;
}
