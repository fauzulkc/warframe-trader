//! `wft-ocr-cli <image> [scale]`: recognizes one image with Windows OCR and prints the
//! OcrOutput (lines, words, source-pixel boxes) as JSON on stdout. Used by the Electron app.
use std::process::ExitCode;
use wft_ocr::WinOcr;

fn main() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let Some(path) = args.next() else {
        eprintln!("usage: wft-ocr-cli <image> [scale]");
        return ExitCode::from(2);
    };
    let scale: f32 = args.next().and_then(|s| s.parse().ok()).unwrap_or(2.0);
    let bytes = match std::fs::read(&path) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("{path}: {e}");
            return ExitCode::from(1);
        }
    };
    let result = WinOcr::new().and_then(|ocr| ocr.recognize(&bytes, scale));
    match result {
        Ok(out) => {
            println!("{}", serde_json::to_string(&out).expect("serialize"));
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::from(1)
        }
    }
}
