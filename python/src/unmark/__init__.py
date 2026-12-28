"""Remove leftover AI marks and metadata from your own text and images."""

from __future__ import annotations

from .images import MalformedImage, clean_image, clean_svg, sniff
from .text import PROSE_EXTENSIONS, StyleHit, clean_text, find_style

__all__ = ["MalformedImage", "StyleHit", "clean_bytes", "clean_text", "extension", "find_style"]


def extension(name: str) -> str:
    """Lowercased extension with its dot. Dotfiles count as all extension: '.env' -> '.env'."""
    base = name.replace("\\", "/").rsplit("/", 1)[-1]
    dot = base.rfind(".")
    return base[dot:].lower() if dot >= 0 else ""


def clean_bytes(data: bytes, name: str = "", prose: bool = False) -> tuple[bytes, dict[str, int]] | None:
    """Clean a file's contents. Returns None when the format is not supported.

    The name decides whether text counts as prose; pass prose=True to force it.
    Raises MalformedImage for a damaged image.
    """
    kind = sniff(data)
    if kind:
        return clean_image(data, kind)
    if b"\0" in data:
        return None
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    ext = extension(name)
    removed = 0
    if ext == ".svg":
        text, removed = clean_svg(text)
    text, counts = clean_text(text, prose or ext in PROSE_EXTENSIONS)
    if removed:
        counts["svg-metadata"] = removed
    return text.encode("utf-8"), counts
