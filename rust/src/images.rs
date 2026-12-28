//! Metadata removal for PNG, JPEG, WebP and SVG. Pixel data is copied through untouched.

use std::fmt;

use crate::Counts;
use crate::text::count;

const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
const EXIF_PREFIX: &[u8] = b"Exif\0\0";
const PNG: MalformedImage = MalformedImage("PNG");
const JPEG: MalformedImage = MalformedImage("JPEG");
const WEBP: MalformedImage = MalformedImage("WebP");

/// The file does not parse as the format it claims to be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MalformedImage(&'static str);

impl fmt::Display for MalformedImage {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "malformed {}", self.0)
    }
}

impl std::error::Error for MalformedImage {}

type Cleaned = Result<Vec<u8>, MalformedImage>;

/// Clean a PNG, JPEG or WebP. Returns `None` when the data is none of those.
pub(crate) fn clean_image(data: &[u8], counts: &mut Counts) -> Option<Cleaned> {
    if data.starts_with(PNG_MAGIC) {
        Some(clean_png(data, counts))
    } else if data.starts_with(b"\xff\xd8\xff") {
        Some(clean_jpeg(data, counts))
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        Some(clean_webp(data, counts))
    } else {
        None
    }
}

fn array<const N: usize>(data: &[u8], at: usize) -> Option<[u8; N]> {
    data.get(at..at.checked_add(N)?)?.try_into().ok()
}

/// Read the rotation flag from an EXIF block; `None` if absent or unreadable.
fn orientation(tiff: &[u8]) -> Option<u8> {
    let little = match tiff.get(..4)? {
        b"II*\0" => true,
        b"MM\0*" => false,
        _ => return None,
    };
    let u16_at = |at| array(tiff, at).map(|b| if little { u16::from_le_bytes(b) } else { u16::from_be_bytes(b) });
    let ifd = array(tiff, 4).map(|b| if little { u32::from_le_bytes(b) } else { u32::from_be_bytes(b) })? as usize;
    let complete = tiff.get(ifd.checked_add(2)?..)?.len() / 12;
    for n in 0..complete.min(u16_at(ifd)?.into()) {
        let entry = ifd + 2 + 12 * n;
        if u16_at(entry)? == 0x0112 {
            return u8::try_from(u16_at(entry + 8)?).ok().filter(|v| (1..=8).contains(v));
        }
    }
    None
}

/// Reduce EXIF to its rotation flag, without which photos would display sideways.
fn strip_exif(tiff: &[u8], counts: &mut Counts) -> Option<Vec<u8>> {
    let kept = orientation(tiff).filter(|&v| v != 1).map(|v| {
        let mut exif = b"MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0".to_vec();
        exif.push(v);
        exif.extend([0; 6]);
        exif
    });
    if tiff != kept.as_deref().unwrap_or_default() {
        count(counts, "exif");
    }
    kept
}

fn png_chunk(kind: &[u8], body: &[u8]) -> Vec<u8> {
    let mut out = (body.len() as u32).to_be_bytes().to_vec();
    out.extend(kind);
    out.extend(body);
    out.extend(crc32fast::hash(&out[4..]).to_be_bytes());
    out
}

fn clean_png(data: &[u8], counts: &mut Counts) -> Cleaned {
    let mut out = PNG_MAGIC.to_vec();
    let mut rest = &data[PNG_MAGIC.len()..];
    loop {
        let length = u32::from_be_bytes(array(rest, 0).ok_or(PNG)?) as usize;
        let (chunk, after) = rest.split_at_checked(length.checked_add(12).ok_or(PNG)?).ok_or(PNG)?;
        rest = after;
        let kind = &chunk[4..8];
        let body = &chunk[8..8 + length];
        match kind {
            b"tEXt" | b"zTXt" => count(counts, "text-chunk"),
            b"iTXt" if body.starts_with(b"XML:com.adobe.xmp\0") => count(counts, "xmp"),
            b"iTXt" => count(counts, "text-chunk"),
            b"tIME" => count(counts, "timestamp"),
            b"caBX" => count(counts, "c2pa"),
            b"eXIf" => {
                if let Some(kept) = strip_exif(body, counts) {
                    out.extend(png_chunk(kind, &kept));
                }
            }
            _ => out.extend(chunk),
        }
        if kind == b"IEND" {
            break;
        }
    }
    if !rest.is_empty() {
        count(counts, "trailing-data");
    }
    Ok(out)
}

fn jpeg_drop_reason(marker: u8, body: &[u8]) -> Option<&'static str> {
    match marker {
        0xFE => Some("comment"),
        0xE0 if body.starts_with(b"JFIF\0") || body.starts_with(b"JFXX\0") => None,
        0xE1 if body.starts_with(b"http://ns.adobe.com/xap/1.0/\0")
            || body.starts_with(b"http://ns.adobe.com/xmp/extension/\0") =>
        {
            Some("xmp")
        }
        0xE2 if body.starts_with(b"ICC_PROFILE\0") => None,
        0xEB if body.starts_with(b"JP") => Some("c2pa"),
        0xED => Some("iptc"),
        0xEE if body.starts_with(b"Adobe") => None,
        0xE0..=0xEF => Some("app-data"),
        _ => None,
    }
}

fn clean_jpeg(data: &[u8], counts: &mut Counts) -> Cleaned {
    let mut out = data[..2].to_vec();
    let mut pos = 2;
    loop {
        let start = pos;
        if data.get(pos) != Some(&0xFF) {
            return Err(JPEG);
        }
        pos += data[pos..].iter().take_while(|&&b| b == 0xFF).count();
        let marker = *data.get(pos).ok_or(JPEG)?;
        pos += 1;
        if marker == 0xD9 {
            out.extend(&data[start..pos]);
            break;
        }
        if matches!(marker, 0x01 | 0xD0..=0xD7) {
            out.extend(&data[start..pos]);
            continue;
        }
        let length = u16::from_be_bytes(array(data, pos).ok_or(JPEG)?) as usize;
        let body = data.get(pos + 2..pos + length).ok_or(JPEG)?;
        pos += length;
        if marker == 0xE1
            && let Some(tiff) = body.strip_prefix(EXIF_PREFIX)
        {
            if let Some(kept) = strip_exif(tiff, counts) {
                out.extend([0xFF, 0xE1, 0, kept.len() as u8 + 8]);
                out.extend(EXIF_PREFIX);
                out.extend(kept);
            }
            continue;
        }
        if let Some(reason) = jpeg_drop_reason(marker, body) {
            count(counts, reason);
            continue;
        }
        if marker == 0xDA {
            pos = scan_end(data, pos).ok_or(JPEG)?;
        }
        out.extend(&data[start..pos]);
    }
    if pos < data.len() {
        count(counts, "trailing-data");
    }
    Ok(out)
}

/// Skip compressed image data; returns the position of the next real marker.
fn scan_end(data: &[u8], pos: usize) -> Option<usize> {
    let is_marker = |w: &[u8]| w[0] == 0xFF && !matches!(w[1], 0x00 | 0xFF | 0xD0..=0xD7);
    data[pos..].windows(2).position(is_marker).map(|n| pos + n)
}

fn clean_webp(data: &[u8], counts: &mut Counts) -> Cleaned {
    let total = (u32::from_le_bytes(array(data, 4).ok_or(WEBP)?) as usize).checked_add(8).ok_or(WEBP)?;
    let content = data.get(12..total).ok_or(WEBP)?;
    let mut chunks: Vec<(&[u8], Vec<u8>)> = Vec::new();
    let mut kept_exif = false;
    let mut pos = 0;
    while pos < content.len() {
        let length = u32::from_le_bytes(array(content, pos + 4).ok_or(WEBP)?) as usize;
        let end = (pos + 8).checked_add(length).ok_or(WEBP)?;
        let body = content.get(pos + 8..end).ok_or(WEBP)?;
        let kind = &content[pos..pos + 4];
        pos = end + length % 2;
        match kind {
            b"XMP " => count(counts, "xmp"),
            b"C2PA" => count(counts, "c2pa"),
            b"EXIF" => {
                if let Some(kept) = strip_exif(body.strip_prefix(EXIF_PREFIX).unwrap_or(body), counts) {
                    kept_exif = true;
                    chunks.push((kind, kept));
                }
            }
            _ => chunks.push((kind, body.to_vec())),
        }
    }
    let mut out = b"RIFF\0\0\0\0WEBP".to_vec();
    for (kind, mut body) in chunks {
        if kind == b"VP8X"
            && let Some(flags) = body.first_mut()
        {
            *flags = *flags & !0x0C | if kept_exif { 0x08 } else { 0 };
        }
        out.extend(kind);
        out.extend((body.len() as u32).to_le_bytes());
        out.extend(&body);
        out.extend(vec![0; body.len() % 2]);
    }
    let size = (out.len() as u32 - 8).to_le_bytes();
    out[4..8].copy_from_slice(&size);
    if total < data.len() {
        count(counts, "trailing-data");
    }
    Ok(out)
}

/// Remove `<metadata>` elements, which is where editors and C2PA put provenance data.
pub(crate) fn clean_svg(text: &str) -> (String, usize) {
    const OPEN: &str = "<metadata";
    const CLOSE: &str = "</metadata>";
    let mut out = String::with_capacity(text.len());
    let mut pos = 0;
    let mut removed = 0;
    while let Some(start) = text[pos..].find(OPEN).map(|n| pos + n) {
        let after = start + OPEN.len();
        let Some(close) = text[start..].find('>').map(|n| start + n) else { break };
        if !text[after..].starts_with(['>', '/', ' ', '\t', '\r', '\n']) {
            out.push_str(&text[pos..after]);
            pos = after;
            continue;
        }
        let end = if text[..close].ends_with('/') {
            close + 1
        } else {
            let Some(tail) = text[close..].find(CLOSE) else { break };
            close + tail + CLOSE.len()
        };
        out.push_str(&text[pos..start]);
        pos = end;
        removed += 1;
    }
    out.push_str(&text[pos..]);
    (out, removed)
}
