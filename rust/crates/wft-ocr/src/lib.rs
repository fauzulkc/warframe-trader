//! Local OCR through Windows' built-in `Windows.Media.Ocr` engine (WinRT, safe bindings).
//! The image never leaves the process: bytes are decoded in memory and recognized on-device.
#![forbid(unsafe_code)]

use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum OcrError {
    #[error("Windows OCR: {0}")]
    Windows(String),
    #[error("no OCR language is installed for the current user (add English in Settings > Time & language)")]
    NoLanguage,
    #[error("OCR is only available on Windows")]
    Unsupported,
}

#[derive(Debug, Clone, Serialize)]
pub struct OcrWord {
    pub text: String,
    /// x, y, width, height in source-image pixels
    pub rect: [f32; 4],
}

#[derive(Debug, Clone, Serialize)]
pub struct OcrLine {
    pub text: String,
    pub words: Vec<OcrWord>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OcrOutput {
    pub lines: Vec<OcrLine>,
    pub width: u32,
    pub height: u32,
}

impl OcrOutput {
    pub fn text(&self) -> String {
        self.lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n")
    }
}

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform, ColorManagementMode,
        ExifOrientationMode,
    };
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    fn err(e: windows::core::Error) -> OcrError {
        OcrError::Windows(e.message().to_string())
    }

    /// A reusable engine for the user's profile languages.
    pub struct WinOcr {
        engine: OcrEngine,
    }

    impl WinOcr {
        /// Prefers en-US (Warframe item names are English), then falls back to the profile languages.
        pub fn new() -> Result<Self, OcrError> {
            let en_us = Language::CreateLanguage(&HSTRING::from("en-US"))
                .ok()
                .filter(|l| OcrEngine::IsLanguageSupported(l).unwrap_or(false))
                .and_then(|l| OcrEngine::TryCreateFromLanguage(&l).ok());
            let engine = match en_us {
                Some(e) => e,
                None => OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| OcrError::NoLanguage)?,
            };
            Ok(Self { engine })
        }

        pub fn language(&self) -> String {
            self.engine.RecognizerLanguage().and_then(|l| l.LanguageTag()).map(|t| t.to_string()).unwrap_or_default()
        }

        /// Recognize an encoded image (PNG/JPEG/BMP). `scale` > 1 upsamples first, which helps small game fonts;
        /// it is capped at the engine's maximum image dimension. Word boxes are mapped back to source pixels.
        pub fn recognize(&self, encoded: &[u8], scale: f32) -> Result<OcrOutput, OcrError> {
            let stream = InMemoryRandomAccessStream::new().map_err(err)?;
            let writer = DataWriter::CreateDataWriter(&stream).map_err(err)?;
            writer.WriteBytes(encoded).map_err(err)?;
            writer.StoreAsync().map_err(err)?.join().map_err(err)?;
            writer.FlushAsync().map_err(err)?.join().map_err(err)?;
            writer.DetachStream().map_err(err)?;
            stream.Seek(0).map_err(err)?;

            let decoder = BitmapDecoder::CreateAsync(&stream).map_err(err)?.join().map_err(err)?;
            let (w, h) = (decoder.PixelWidth().map_err(err)?, decoder.PixelHeight().map_err(err)?);
            let max_dim = OcrEngine::MaxImageDimension().map_err(err)? as f32;
            let scale = scale.max(0.1).min(max_dim / w.max(h) as f32);
            let transform = BitmapTransform::new().map_err(err)?;
            transform.SetScaledWidth((w as f32 * scale).round() as u32).map_err(err)?;
            transform.SetScaledHeight((h as f32 * scale).round() as u32).map_err(err)?;
            transform.SetInterpolationMode(BitmapInterpolationMode::Fant).map_err(err)?;
            let bitmap = decoder
                .GetSoftwareBitmapTransformedAsync(
                    BitmapPixelFormat::Bgra8,
                    BitmapAlphaMode::Premultiplied,
                    &transform,
                    ExifOrientationMode::IgnoreExifOrientation,
                    ColorManagementMode::DoNotColorManage,
                )
                .map_err(err)?
                .join()
                .map_err(err)?;

            let result = self.engine.RecognizeAsync(&bitmap).map_err(err)?.join().map_err(err)?;
            let mut lines = Vec::new();
            for line in result.Lines().map_err(err)? {
                let mut words = Vec::new();
                for word in line.Words().map_err(err)? {
                    let r = word.BoundingRect().map_err(err)?;
                    words.push(OcrWord {
                        text: word.Text().map_err(err)?.to_string(),
                        rect: [r.X / scale, r.Y / scale, r.Width / scale, r.Height / scale],
                    });
                }
                lines.push(OcrLine { text: line.Text().map_err(err)?.to_string(), words });
            }
            Ok(OcrOutput { lines, width: w, height: h })
        }
    }
}

#[cfg(windows)]
pub use imp::WinOcr;

#[cfg(not(windows))]
pub struct WinOcr;

#[cfg(not(windows))]
impl WinOcr {
    pub fn new() -> Result<Self, OcrError> {
        Err(OcrError::Unsupported)
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn reads_a_fixture_screenshot() {
        let png = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../tests/fixtures/screenshots/foundry_banshee_crop.png"))
            .expect("fixture");
        let ocr = match WinOcr::new() {
            Ok(o) => o,
            Err(OcrError::NoLanguage) => return, // machine without an OCR language: nothing to test
            Err(e) => panic!("{e}"),
        };
        let out = ocr.recognize(&png, 2.0).unwrap();
        let text = out.text().to_lowercase();
        assert!(text.contains("banshee"), "{text}");
    }
}
