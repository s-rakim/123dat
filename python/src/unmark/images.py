"""Metadata removal for PNG, JPEG, WebP and SVG. Pixel data is copied through untouched."""

from __future__ import annotations

import struct
import zlib
from collections import Counter
from typing import Iterator

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
EXIF_PREFIX = b"Exif\0\0"
XMP_PREFIXES = (b"http://ns.adobe.com/xap/1.0/\0", b"http://ns.adobe.com/xmp/extension/\0")

PNG_DROP = {b"tEXt": "text-chunk", b"zTXt": "text-chunk", b"tIME": "timestamp", b"caBX": "c2pa"}
WEBP_DROP = {b"XMP ": "xmp", b"C2PA": "c2pa"}


class MalformedImage(ValueError):
    """The file does not parse as the format it claims to be."""


def sniff(data: bytes) -> str | None:
    if data.startswith(PNG_MAGIC):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def clean_image(data: bytes, kind: str) -> tuple[bytes, dict[str, int]]:
    counts: Counter[str] = Counter()
    cleaner = {"png": _clean_png, "jpeg": _clean_jpeg, "webp": _clean_webp}[kind]
    return cleaner(data, counts), dict(counts)


def _orientation(tiff: bytes) -> int:
    """Read the rotation flag from an EXIF block; 1 (upright) if absent or unreadable."""
    order = {b"II*\0": "<", b"MM\0*": ">"}.get(tiff[:4])
    if order is None or len(tiff) < 8:
        return 1
    ifd = struct.unpack_from(order + "I", tiff, 4)[0]
    if ifd + 2 > len(tiff):
        return 1
    for n in range(struct.unpack_from(order + "H", tiff, ifd)[0]):
        entry = ifd + 2 + 12 * n
        if entry + 12 > len(tiff):
            break
        if struct.unpack_from(order + "H", tiff, entry)[0] == 0x0112:
            value = struct.unpack_from(order + "H", tiff, entry + 8)[0]
            return value if 1 <= value <= 8 else 1
    return 1


def _strip_exif(tiff: bytes, counts: Counter[str]) -> bytes:
    """Reduce EXIF to its rotation flag, without which photos would display sideways."""
    value = _orientation(tiff)
    kept = b"" if value == 1 else b"MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0" + bytes([value]) + b"\0" * 6
    if tiff != kept:
        counts["exif"] += 1
    return kept


def _png_chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def _clean_png(data: bytes, counts: Counter[str]) -> bytes:
    out = bytearray(PNG_MAGIC)
    pos = len(PNG_MAGIC)
    while True:
        if pos + 12 > len(data):
            raise MalformedImage("malformed PNG")
        length = struct.unpack_from(">I", data, pos)[0]
        kind = data[pos + 4 : pos + 8]
        end = pos + 12 + length
        if end > len(data):
            raise MalformedImage("malformed PNG")
        body = data[pos + 8 : end - 4]
        if kind in PNG_DROP:
            counts[PNG_DROP[kind]] += 1
        elif kind == b"iTXt":
            counts["xmp" if body.startswith(b"XML:com.adobe.xmp\0") else "text-chunk"] += 1
        elif kind == b"eXIf":
            kept = _strip_exif(body, counts)
            if kept:
                out += _png_chunk(kind, kept)
        else:
            out += data[pos:end]
        pos = end
        if kind == b"IEND":
            break
    if pos < len(data):
        counts["trailing-data"] += 1
    return bytes(out)


def _jpeg_drop_reason(marker: int, body: bytes) -> str | None:
    if marker == 0xFE:
        return "comment"
    if not 0xE0 <= marker <= 0xEF:
        return None
    if marker == 0xE0 and body.startswith((b"JFIF\0", b"JFXX\0")):
        return None
    if marker == 0xE1 and body.startswith(XMP_PREFIXES):
        return "xmp"
    if marker == 0xE2 and body.startswith(b"ICC_PROFILE\0"):
        return None
    if marker == 0xEB and body.startswith(b"JP"):
        return "c2pa"
    if marker == 0xED:
        return "iptc"
    if marker == 0xEE and body.startswith(b"Adobe"):
        return None
    return "app-data"


def _clean_jpeg(data: bytes, counts: Counter[str]) -> bytes:
    out = bytearray(data[:2])
    pos = 2
    while True:
        start = pos
        if pos >= len(data) or data[pos] != 0xFF:
            raise MalformedImage("malformed JPEG")
        while pos < len(data) and data[pos] == 0xFF:
            pos += 1
        if pos >= len(data):
            raise MalformedImage("malformed JPEG")
        marker = data[pos]
        pos += 1
        if marker == 0xD9:
            out += data[start:pos]
            break
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:
            out += data[start:pos]
            continue
        if pos + 2 > len(data):
            raise MalformedImage("malformed JPEG")
        end = pos + struct.unpack_from(">H", data, pos)[0]
        if end < pos + 2 or end > len(data):
            raise MalformedImage("malformed JPEG")
        body = data[pos + 2 : end]
        pos = end
        if marker == 0xE1 and body.startswith(EXIF_PREFIX):
            kept = _strip_exif(body[6:], counts)
            if kept:
                out += b"\xff\xe1" + struct.pack(">H", len(kept) + 8) + EXIF_PREFIX + kept
            continue
        reason = _jpeg_drop_reason(marker, body)
        if reason:
            counts[reason] += 1
            continue
        if marker == 0xDA:
            pos = _scan_end(data, pos)
        out += data[start:pos]
    if pos < len(data):
        counts["trailing-data"] += 1
    return bytes(out)


def _scan_end(data: bytes, pos: int) -> int:
    """Skip compressed image data; stops at the next real marker."""
    while pos + 1 < len(data):
        if data[pos] == 0xFF and data[pos + 1] not in (0x00, 0xFF) and not 0xD0 <= data[pos + 1] <= 0xD7:
            return pos
        pos += 1
    raise MalformedImage("malformed JPEG")


def _webp_chunks(data: bytes, end: int) -> Iterator[tuple[bytes, bytes]]:
    pos = 12
    while pos < end:
        if pos + 8 > end:
            raise MalformedImage("malformed WebP")
        length = struct.unpack_from("<I", data, pos + 4)[0]
        if pos + 8 + length > end:
            raise MalformedImage("malformed WebP")
        yield data[pos : pos + 4], data[pos + 8 : pos + 8 + length]
        pos += 8 + length + length % 2


def _clean_webp(data: bytes, counts: Counter[str]) -> bytes:
    end = 8 + struct.unpack_from("<I", data, 4)[0]
    if end < 12 or end > len(data):
        raise MalformedImage("malformed WebP")
    chunks: list[tuple[bytes, bytes]] = []
    kept_exif = False
    for kind, body in _webp_chunks(data, end):
        if kind in WEBP_DROP:
            counts[WEBP_DROP[kind]] += 1
        elif kind == b"EXIF":
            kept = _strip_exif(body.removeprefix(EXIF_PREFIX), counts)
            if kept:
                kept_exif = True
                chunks.append((kind, kept))
        else:
            chunks.append((kind, body))
    out = bytearray()
    for kind, body in chunks:
        if kind == b"VP8X" and body:
            flags = body[0] & ~0x0C | (0x08 if kept_exif else 0)
            body = bytes([flags]) + body[1:]
        out += kind + struct.pack("<I", len(body)) + body + b"\0" * (len(body) % 2)
    if end < len(data):
        counts["trailing-data"] += 1
    return b"RIFF" + struct.pack("<I", len(out) + 4) + b"WEBP" + bytes(out)


def clean_svg(text: str) -> tuple[str, int]:
    """Remove <metadata> elements, which is where editors and C2PA put provenance data."""
    out: list[str] = []
    pos = removed = 0
    while (start := text.find("<metadata", pos)) >= 0:
        after = text[start + 9 : start + 10]
        close = text.find(">", start)
        if close < 0:
            break
        if after not in (">", "/", " ", "\t", "\r", "\n"):
            out.append(text[pos : start + 9])
            pos = start + 9
            continue
        if text[close - 1] == "/":
            end = close + 1
        else:
            tail = text.find("</metadata>", close)
            if tail < 0:
                break
            end = tail + 11
        out.append(text[pos:start])
        pos = end
        removed += 1
    out.append(text[pos:])
    return "".join(out), removed
