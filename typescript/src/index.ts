/** Remove leftover AI marks and metadata from your own text and images. */

import { cleanImage, cleanSvg, sniff } from "./images.ts";
import { cleanText, PROSE_EXTENSIONS, type Counts } from "./text.ts";

export { MalformedImage } from "./images.ts";
export { cleanText, findStyle, type Counts, type StyleHit } from "./text.ts";

/** Lowercased extension with its dot. Dotfiles count as all extension: ".env" -> ".env". */
export function extension(name: string): string {
  const base = name.split(/[/\\]/).at(-1)!;
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

/** Decode UTF-8, keeping a leading BOM. Null for binary data and other encodings. */
export function decodeText(data: Uint8Array): string | null {
  if (data.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return null;
  }
}

/**
 * Clean a file's contents. Returns null when the format is not supported.
 *
 * The name decides whether text counts as prose; pass prose = true to force it.
 * Throws MalformedImage for a damaged image.
 */
export function cleanBytes(input: Uint8Array, name = "", prose = false): { data: Buffer; counts: Counts } | null {
  const data = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const kind = sniff(data);
  if (kind) return cleanImage(data, kind);
  let text = decodeText(data);
  if (text === null) return null;
  const ext = extension(name);
  let removed = 0;
  if (ext === ".svg") ({ text, removed } = cleanSvg(text));
  const result = cleanText(text, prose || PROSE_EXTENSIONS.has(ext));
  if (removed) result.counts["svg-metadata"] = removed;
  return { data: Buffer.from(result.text, "utf-8"), counts: result.counts };
}
