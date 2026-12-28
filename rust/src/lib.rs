//! Remove leftover AI marks and metadata from your own text and images.

use std::collections::BTreeMap;

mod images;
mod text;

pub use images::MalformedImage;
pub use text::{StyleHit, clean_text, find_style, is_prose_extension};

/// How many of each kind of mark were found, by name.
pub type Counts = BTreeMap<String, usize>;

/// Lowercased extension with its dot. Dotfiles count as all extension: ".env" -> ".env".
pub fn extension(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or_default();
    base.rfind('.').map_or_else(String::new, |dot| base[dot..].to_lowercase())
}

/// Clean a file's contents. Returns `Ok(None)` when the format is not supported.
///
/// The name decides whether text counts as prose; pass `prose` true to force it.
pub fn clean_bytes(data: &[u8], name: &str, prose: bool) -> Result<Option<(Vec<u8>, Counts)>, MalformedImage> {
    let mut counts = Counts::new();
    if let Some(cleaned) = images::clean_image(data, &mut counts) {
        return Ok(Some((cleaned?, counts)));
    }
    let Some(text) = decode_text(data) else { return Ok(None) };
    let ext = extension(name);
    let (text, removed) = if ext == ".svg" { images::clean_svg(text) } else { (text.to_owned(), 0) };
    let (text, mut counts) = clean_text(&text, prose || is_prose_extension(&ext));
    if removed > 0 {
        counts.insert("svg-metadata".to_owned(), removed);
    }
    Ok(Some((text.into_bytes(), counts)))
}

/// Read data as UTF-8. `None` for binary data and other encodings.
pub fn decode_text(data: &[u8]) -> Option<&str> {
    if data.contains(&0) { None } else { std::str::from_utf8(data).ok() }
}
