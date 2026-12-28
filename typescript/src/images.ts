/** Metadata removal for PNG, JPEG, WebP and SVG. Pixel data is copied through untouched. */

import type { Counts } from "./text.ts";

export type ImageKind = "png" | "jpeg" | "webp";

/** The file does not parse as the format it claims to be. */
export class MalformedImage extends Error {}

const PNG_MAGIC = "\x89PNG\r\n\x1a\n";
const EXIF_PREFIX = "Exif\0\0";
const PNG_DROP: Record<string, string> = {
  tEXt: "text-chunk",
  zTXt: "text-chunk",
  tIME: "timestamp",
  caBX: "c2pa",
};
const WEBP_DROP: Record<string, string> = { "XMP ": "xmp", C2PA: "c2pa" };

const NOTHING = new Uint8Array(0);

const latin1 = (data: Uint8Array, start: number, end: number) => String.fromCharCode(...data.subarray(start, end));
const bytes = (text: string) => Uint8Array.from(text, (ch) => ch.charCodeAt(0));
const startsWith = (data: Uint8Array, prefix: string) => latin1(data, 0, prefix.length) === prefix;
const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function crc32(data: Uint8Array): number {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

const count = (counts: Counts, name: string) => {
  counts[name] = (counts[name] ?? 0) + 1;
};

export function sniff(data: Uint8Array): ImageKind | null {
  if (startsWith(data, PNG_MAGIC)) return "png";
  if (startsWith(data, "\xff\xd8\xff")) return "jpeg";
  if (startsWith(data, "RIFF") && latin1(data, 8, 12) === "WEBP") return "webp";
  return null;
}

export function cleanImage(data: Uint8Array, kind: ImageKind): { data: Uint8Array; counts: Counts } {
  const counts: Counts = {};
  const cleaner = { png: cleanPng, jpeg: cleanJpeg, webp: cleanWebp }[kind];
  return { data: cleaner(data, counts), counts };
}

/** Read the rotation flag from an EXIF block; 1 (upright) if absent or unreadable. */
function orientation(tiff: Uint8Array): number {
  const little = startsWith(tiff, "II*\0");
  if (tiff.length < 8 || !(little || startsWith(tiff, "MM\0*"))) return 1;
  const u16 = (at: number) => view(tiff).getUint16(at, little);
  const ifd = view(tiff).getUint32(4, little);
  if (ifd + 2 > tiff.length) return 1;
  for (let n = 0; n < u16(ifd); n++) {
    const entry = ifd + 2 + 12 * n;
    if (entry + 12 > tiff.length) break;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/** Reduce EXIF to its rotation flag, without which photos would display sideways. */
function stripExif(tiff: Uint8Array, counts: Counts): Uint8Array {
  const value = orientation(tiff);
  const kept =
    value === 1
      ? NOTHING
      : Uint8Array.from([
          0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0,
        ]);
  if (tiff.length !== kept.length || tiff.some((byte, i) => byte !== kept[i])) count(counts, "exif");
  return kept;
}

function pngChunk(kind: string, body: Uint8Array): Uint8Array {
  const typed = concat([bytes(kind), body]);
  const out = concat([new Uint8Array(4), typed, new Uint8Array(4)]);
  view(out).setUint32(0, body.length);
  view(out).setUint32(typed.length + 4, crc32(typed));
  return out;
}

function cleanPng(data: Uint8Array, counts: Counts): Uint8Array {
  const out: Uint8Array[] = [bytes(PNG_MAGIC)];
  let pos = PNG_MAGIC.length;
  for (let kind = ""; kind !== "IEND"; ) {
    if (pos + 12 > data.length) throw new MalformedImage("malformed PNG");
    const end = pos + 12 + view(data).getUint32(pos);
    if (end > data.length) throw new MalformedImage("malformed PNG");
    kind = latin1(data, pos + 4, pos + 8);
    const body = data.subarray(pos + 8, end - 4);
    const reason = Object.hasOwn(PNG_DROP, kind) ? PNG_DROP[kind]! : null;
    if (reason) {
      count(counts, reason);
    } else if (kind === "iTXt") {
      count(counts, startsWith(body, "XML:com.adobe.xmp\0") ? "xmp" : "text-chunk");
    } else if (kind === "eXIf") {
      const kept = stripExif(body, counts);
      if (kept.length) out.push(pngChunk(kind, kept));
    } else {
      out.push(data.subarray(pos, end));
    }
    pos = end;
  }
  if (pos < data.length) count(counts, "trailing-data");
  return concat(out);
}

function jpegDropReason(marker: number, body: Uint8Array): string | null {
  if (marker === 0xfe) return "comment";
  if (marker < 0xe0 || marker > 0xef) return null;
  if (marker === 0xe0 && (startsWith(body, "JFIF\0") || startsWith(body, "JFXX\0"))) return null;
  if (
    marker === 0xe1 &&
    (startsWith(body, "http://ns.adobe.com/xap/1.0/\0") || startsWith(body, "http://ns.adobe.com/xmp/extension/\0"))
  ) {
    return "xmp";
  }
  if (marker === 0xe2 && startsWith(body, "ICC_PROFILE\0")) return null;
  if (marker === 0xeb && startsWith(body, "JP")) return "c2pa";
  if (marker === 0xed) return "iptc";
  if (marker === 0xee && startsWith(body, "Adobe")) return null;
  return "app-data";
}

function cleanJpeg(data: Uint8Array, counts: Counts): Uint8Array {
  const out: Uint8Array[] = [data.subarray(0, 2)];
  let pos = 2;
  for (;;) {
    const start = pos;
    if (data[pos] !== 0xff) throw new MalformedImage("malformed JPEG");
    while (data[pos] === 0xff) pos++;
    const marker = data[pos++];
    if (marker === undefined) throw new MalformedImage("malformed JPEG");
    if (marker === 0xd9) {
      out.push(data.subarray(start, pos));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(data.subarray(start, pos));
      continue;
    }
    if (pos + 2 > data.length) throw new MalformedImage("malformed JPEG");
    const end = pos + view(data).getUint16(pos);
    if (end < pos + 2 || end > data.length) throw new MalformedImage("malformed JPEG");
    const body = data.subarray(pos + 2, end);
    pos = end;
    if (marker === 0xe1 && startsWith(body, EXIF_PREFIX)) {
      const kept = stripExif(body.subarray(6), counts);
      if (kept.length) out.push(Uint8Array.of(0xff, 0xe1, 0, kept.length + 8), bytes(EXIF_PREFIX), kept);
      continue;
    }
    const reason = jpegDropReason(marker, body);
    if (reason) {
      count(counts, reason);
      continue;
    }
    if (marker === 0xda) pos = scanEnd(data, pos);
    out.push(data.subarray(start, pos));
  }
  if (pos < data.length) count(counts, "trailing-data");
  return concat(out);
}

/** Skip compressed image data; stops at the next real marker. */
function scanEnd(data: Uint8Array, pos: number): number {
  for (; pos + 1 < data.length; pos++) {
    const next = data[pos + 1]!;
    if (data[pos] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return pos;
  }
  throw new MalformedImage("malformed JPEG");
}

function cleanWebp(data: Uint8Array, counts: Counts): Uint8Array {
  const total = 8 + view(data).getUint32(4, true);
  if (total < 12 || total > data.length) throw new MalformedImage("malformed WebP");
  const chunks: { kind: string; body: Uint8Array }[] = [];
  let keptExif = false;
  for (let pos = 12; pos < total; ) {
    if (pos + 8 > total) throw new MalformedImage("malformed WebP");
    const length = view(data).getUint32(pos + 4, true);
    if (pos + 8 + length > total) throw new MalformedImage("malformed WebP");
    const kind = latin1(data, pos, pos + 4);
    const body = data.subarray(pos + 8, pos + 8 + length);
    pos += 8 + length + (length % 2);
    if (Object.hasOwn(WEBP_DROP, kind)) {
      count(counts, WEBP_DROP[kind]!);
    } else if (kind === "EXIF") {
      const kept = stripExif(startsWith(body, EXIF_PREFIX) ? body.subarray(6) : body, counts);
      if (kept.length) {
        keptExif = true;
        chunks.push({ kind, body: kept });
      }
    } else {
      chunks.push({ kind, body });
    }
  }
  const out: Uint8Array[] = [];
  for (let { kind, body } of chunks) {
    if (kind === "VP8X" && body.length) {
      body = Uint8Array.from(body); // Not slice(): on a Node Buffer that shares memory.
      body[0] = (body[0]! & ~0x0c) | (keptExif ? 0x08 : 0);
    }
    const head = bytes(kind + "\0\0\0\0");
    view(head).setUint32(4, body.length, true);
    out.push(head, body, new Uint8Array(body.length % 2));
  }
  if (total < data.length) count(counts, "trailing-data");
  const content = concat(out);
  const riff = bytes("RIFF\0\0\0\0WEBP");
  view(riff).setUint32(4, content.length + 4, true);
  return concat([riff, content]);
}

/** Remove <metadata> elements, which is where editors and C2PA put provenance data. */
export function cleanSvg(text: string): { text: string; removed: number } {
  let out = "";
  let pos = 0;
  let removed = 0;
  for (let start; (start = text.indexOf("<metadata", pos)) >= 0; ) {
    const close = text.indexOf(">", start);
    if (close < 0) break;
    if (!/[>/ \t\r\n]/.test(text.charAt(start + 9))) {
      out += text.slice(pos, start + 9);
      pos = start + 9;
      continue;
    }
    let end = close + 1;
    if (text[close - 1] !== "/") {
      const tail = text.indexOf("</metadata>", close);
      if (tail < 0) break;
      end = tail + 11;
    }
    out += text.slice(pos, start);
    pos = end;
    removed++;
  }
  return { text: out + text.slice(pos), removed };
}
