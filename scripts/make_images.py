"""Build the image fixtures in testdata/images (needs Pillow).

Each NAME.in.EXT is a clean image with marks spliced into it. NAME.out.EXT is
what cleaning must give back. Expected files are assembled here by hand, never
by running unmark, so a bug in the cleaner cannot hide in its own fixtures.
"""

import io
import json
import struct
import zlib
from pathlib import Path

from PIL import Image, ImageCms

OUT = Path(__file__).parent.parent / "testdata" / "images"
ICC = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
XMP = b'<x:xmpmeta xmlns:x="adobe:ns:meta/">trainedAlgorithmicMedia</x:xmpmeta>'
ROTATED = b"MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0"

picture = Image.new("RGB", (24, 16))
picture.putdata([(x * 10, y * 15, (x * y) % 256) for y in range(16) for x in range(24)])
counts: dict[str, dict[str, int]] = {}


def encode(fmt: str, image: Image.Image = picture, **options) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, fmt, **options)
    return buffer.getvalue()


def camera_exif(orientation: int) -> bytes:
    exif = Image.Exif()
    exif[0x010F] = "SomeCamera"
    exif[0x0112] = orientation
    exif[0x0131] = "SomeGenerator"
    return exif.tobytes().removeprefix(b"Exif\0\0")


def save(name: str, ext: str, dirty: bytes, clean: bytes, expected: dict[str, int]) -> None:
    (OUT / f"{name}.in.{ext}").write_bytes(dirty)
    (OUT / f"{name}.out.{ext}").write_bytes(clean)
    counts[f"{name}.in.{ext}"] = expected


def chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def segment(marker: int, body: bytes) -> bytes:
    return bytes([0xFF, marker]) + struct.pack(">H", len(body) + 2) + body


def riff(*chunks: tuple[bytes, bytes]) -> bytes:
    body = b"".join(k + struct.pack("<I", len(b)) + b + b"\0" * (len(b) % 2) for k, b in chunks)
    return b"RIFF" + struct.pack("<I", len(body) + 4) + b"WEBP" + body


# PNG: marks go right after the 33 bytes of signature and header chunk.
png = encode("PNG", icc_profile=ICC)
marks = (
    chunk(b"tEXt", b"parameters\0a cat, steps: 20")
    + chunk(b"iTXt", b"XML:com.adobe.xmp\0\0\0\0\0" + XMP)
    + chunk(b"caBX", b"\0\0\0\x10jumbc2pa....")
    + chunk(b"tIME", b"\x07\xea\x01\x01\0\0\0")
)
save("marks", "png", png[:33] + marks + chunk(b"eXIf", camera_exif(1)) + png[33:] + b"tail", png,
     {"text-chunk": 1, "xmp": 1, "c2pa": 1, "timestamp": 1, "exif": 1, "trailing-data": 1})
save("rotated", "png", png[:33] + chunk(b"eXIf", camera_exif(6)) + png[33:], png[:33] + chunk(b"eXIf", ROTATED) + png[33:],
     {"exif": 1})

# JPEG: marks go after the start marker and the 18-byte JFIF segment.
for name, options in {"marks": {}, "progressive": {"progressive": True}}.items():
    jpg = encode("JPEG", icc_profile=ICC, **options)
    assert jpg[2:4] == b"\xff\xe0" and jpg[4:6] == b"\0\x10"
    marks = (
        segment(0xE1, b"Exif\0\0" + camera_exif(1))
        + segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0" + XMP)
        + segment(0xE2, b"MPF\0" + b"\0" * 20)
        + segment(0xEB, b"JP\0\x01\0\0\0\x01jumbc2pa")
        + segment(0xED, b"Photoshop 3.0\0" + b"8BIM")
        + segment(0xFE, b"made by a robot")
    )
    save(name, "jpg", jpg[:20] + marks + jpg[20:] + jpg, jpg,
         {"exif": 1, "xmp": 1, "app-data": 1, "c2pa": 1, "iptc": 1, "comment": 1, "trailing-data": 1})
jpg = encode("JPEG")
save("rotated", "jpg", jpg[:20] + segment(0xE1, b"Exif\0\0" + camera_exif(6)) + jpg[20:],
     jpg[:20] + segment(0xE1, b"Exif\0\0" + ROTATED) + jpg[20:], {"exif": 1})

# WebP: header flags are 0x20 colour profile, 0x08 EXIF, 0x04 XMP.
pixels = encode("WEBP", lossless=True)[12:]
pixels = (pixels[:4], pixels[8 : 8 + struct.unpack_from("<I", pixels, 4)[0]])
size = struct.pack("<I", 23)[:3] + struct.pack("<I", 15)[:3]
header = lambda flags: (b"VP8X", bytes([flags, 0, 0, 0]) + size)
save("marks", "webp",
     riff(header(0x2C), (b"ICCP", ICC), pixels, (b"EXIF", b"Exif\0\0" + camera_exif(1)), (b"XMP ", XMP), (b"C2PA", b"jumbc2pa!")) + b"tail",
     riff(header(0x20), (b"ICCP", ICC), pixels), {"exif": 1, "xmp": 1, "c2pa": 1, "trailing-data": 1})
save("rotated", "webp", riff(header(0x08), pixels, (b"EXIF", camera_exif(6))), riff(header(0x08), pixels, (b"EXIF", ROTATED)),
     {"exif": 1})

svg = '<svg xmlns="http://www.w3.org/2000/svg">%s<metadataish/>%s<path d="M0 0"/></svg>\n'
save("marks", "svg",
     (svg % ("<metadata><c2pa:manifest>AAAA</c2pa:manifest></metadata>", '<metadata id="m"/>')).encode(),
     (svg % ("", "")).encode(), {"svg-metadata": 2})

(OUT / "counts.json").write_text(json.dumps(counts, indent=2) + "\n")
