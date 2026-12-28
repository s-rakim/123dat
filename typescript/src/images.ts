/** Metadata removal for PNG, JPEG, WebP and SVG. Pixel data is copied through untouched. */

import { crc32 } from "node:zlib";
import type { Counts } from "./text.ts";

export type ImageKind = "png" | "jpeg" | "webp";

/** The file does not parse as the format it claims to be. */
export class MalformedImage extends Error {}

const PNG_MAGIC = Buffer.from("\x89PNG\r\n\x1a\n", "latin1");
const EXIF_PREFIX = Buffer.from("Exif\0\0", "latin1");
const PNG_DROP: Record<string, string> = {
  tEXt: "text-chunk",
  zTXt: "text-chunk",
  tIME: "timestamp",
  caBX: "c2pa",
};
const WEBP_DROP: Record<string, string> = { "XMP ": "xmp", C2PA: "c2pa" };

const startsWith = (data: Buffer, prefix: string) => data.toString("latin1", 0, prefix.length) === prefix;
const count = (counts: Counts, name: string) => {
  counts[name] = (counts[name] ?? 0) + 1;
};

export function sniff(data: Buffer): ImageKind | null {
  if (data.subarray(0, 8).equals(PNG_MAGIC)) return "png";
  if (startsWith(data, "\xff\xd8\xff")) return "jpeg";
  if (startsWith(data, "RIFF") && data.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

export function cleanImage(data: Buffer, kind: ImageKind): { data: Buffer; counts: Counts } {
  const counts: Counts = {};
  const cleaner = { png: cleanPng, jpeg: cleanJpeg, webp: cleanWebp }[kind];
  return { data: cleaner(data, counts), counts };
}

/** Read the rotation flag from an EXIF block; 1 (upright) if absent or unreadable. */
function orientation(tiff: Buffer): number {
  const little = startsWith(tiff, "II*\0");
  if (tiff.length < 8 || !(little || startsWith(tiff, "MM\0*"))) return 1;
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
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
function stripExif(tiff: Buffer, counts: Counts): Buffer {
  const value = orientation(tiff);
  const kept =
    value === 1
      ? Buffer.alloc(0)
      : Buffer.from([
          0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0,
        ]);
  if (!tiff.equals(kept)) count(counts, "exif");
  return kept;
}

function pngChunk(kind: string, body: Buffer): Buffer {
  const typed = Buffer.concat([Buffer.from(kind, "latin1"), body]);
  const out = Buffer.alloc(typed.length + 8);
  out.writeUInt32BE(body.length, 0);
  typed.copy(out, 4);
  out.writeUInt32BE(crc32(typed), typed.length + 4);
  return out;
}

function cleanPng(data: Buffer, counts: Counts): Buffer {
  const out: Buffer[] = [PNG_MAGIC];
  let pos = PNG_MAGIC.length;
  for (let kind = ""; kind !== "IEND"; ) {
    if (pos + 12 > data.length) throw new MalformedImage("malformed PNG");
    const end = pos + 12 + data.readUInt32BE(pos);
    if (end > data.length) throw new MalformedImage("malformed PNG");
    kind = data.toString("latin1", pos + 4, pos + 8);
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
  return Buffer.concat(out);
}

function jpegDropReason(marker: number, body: Buffer): string | null {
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

function cleanJpeg(data: Buffer, counts: Counts): Buffer {
  const out: Buffer[] = [data.subarray(0, 2)];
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
    const end = pos + data.readUInt16BE(pos);
    if (end < pos + 2 || end > data.length) throw new MalformedImage("malformed JPEG");
    const body = data.subarray(pos + 2, end);
    pos = end;
    if (marker === 0xe1 && startsWith(body, "Exif\0\0")) {
      const kept = stripExif(body.subarray(6), counts);
      if (kept.length) out.push(Buffer.from([0xff, 0xe1, 0, kept.length + 8]), EXIF_PREFIX, kept);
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
  return Buffer.concat(out);
}

/** Skip compressed image data; stops at the next real marker. */
function scanEnd(data: Buffer, pos: number): number {
  for (; pos + 1 < data.length; pos++) {
    const next = data[pos + 1]!;
    if (data[pos] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return pos;
  }
  throw new MalformedImage("malformed JPEG");
}

function cleanWebp(data: Buffer, counts: Counts): Buffer {
  const total = 8 + data.readUInt32LE(4);
  if (total < 12 || total > data.length) throw new MalformedImage("malformed WebP");
  const chunks: { kind: string; body: Buffer }[] = [];
  let keptExif = false;
  for (let pos = 12; pos < total; ) {
    if (pos + 8 > total) throw new MalformedImage("malformed WebP");
    const length = data.readUInt32LE(pos + 4);
    if (pos + 8 + length > total) throw new MalformedImage("malformed WebP");
    const kind = data.toString("latin1", pos, pos + 4);
    const body = data.subarray(pos + 8, pos + 8 + length);
    pos += 8 + length + (length % 2);
    if (Object.hasOwn(WEBP_DROP, kind)) {
      count(counts, WEBP_DROP[kind]!);
    } else if (kind === "EXIF") {
      const kept = stripExif(startsWith(body, "Exif\0\0") ? body.subarray(6) : body, counts);
      if (kept.length) {
        keptExif = true;
        chunks.push({ kind, body: kept });
      }
    } else {
      chunks.push({ kind, body });
    }
  }
  const out: Buffer[] = [];
  for (let { kind, body } of chunks) {
    if (kind === "VP8X" && body.length) {
      body = Buffer.from(body);
      body[0] = (body[0]! & ~0x0c) | (keptExif ? 0x08 : 0);
    }
    const head = Buffer.alloc(8);
    head.write(kind, 0, "latin1");
    head.writeUInt32LE(body.length, 4);
    out.push(head, body, Buffer.alloc(body.length % 2));
  }
  if (total < data.length) count(counts, "trailing-data");
  const content = Buffer.concat(out);
  const riff = Buffer.from("RIFF\0\0\0\0WEBP", "latin1");
  riff.writeUInt32LE(content.length + 4, 4);
  return Buffer.concat([riff, content]);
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
