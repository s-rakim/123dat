"""Text cleaning: invisible characters, chatbot leftovers and AI credit lines."""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path
from typing import Iterator, NamedTuple

RULES = json.loads(Path(__file__).with_name("rules.json").read_text(encoding="utf-8"))
PROSE_EXTENSIONS = frozenset(RULES["proseExtensions"])


class Rule(NamedTuple):
    name: str
    regex: re.Pattern[str]
    keep: int
    until: str
    weak: bool


class StyleHit(NamedTuple):
    line: int
    name: str
    text: str
    weak: bool
    #: A plainer wording, "" to leave the phrase out, or None when only the writer can fix it.
    swap: str | None


def _compile(section: str) -> list[Rule]:
    return [
        Rule(r["name"], _regex(r), r.get("keep", 0), r.get("until", ""), r.get("weak", False)) for r in RULES[section]
    ]


def _regex(rule: dict) -> re.Pattern[str]:
    if "words" in rule:
        words = "|".join(rule["words"]).replace("'", "['’]")
        return re.compile(f"(?:^|[^A-Za-z0-9-])({words})(?:[^A-Za-z0-9-]|$)", re.IGNORECASE)
    return re.compile(rule["pattern"], re.IGNORECASE if rule.get("ignoreCase") else 0)


INLINE = _compile("inline")
LINES = _compile("lines")
STYLE = _compile("style")
SWAPS: dict[str, str] = RULES["swaps"]

BLANK = " \t\r"
FLAG = 0x1F3F4
ZWSP, ZWNJ, ZWJ, BOM = 0x200B, 0x200C, 0x200D, 0xFEFF


def _within(c: int, *ranges: tuple[int, int]) -> bool:
    return any(lo <= c <= hi for lo, hi in ranges)


def _is_emoji(c: int) -> bool:
    return _within(c, (0x1F000, 0x1FAFF), (0x2190, 0x2BFF)) or c in (
        0xA9, 0xAE, 0x203C, 0x2049, 0x2122, 0x2139, 0x3030, 0x303D, 0x3297, 0x3299,
    )


def _is_digit(c: int) -> bool:
    return 0x30 <= c <= 0x39


def _is_cjk(c: int) -> bool:
    return _within(c, (0x3400, 0x9FFF), (0xF900, 0xFAFF), (0x20000, 0x323AF))


def _is_rtl(c: int) -> bool:
    return _within(c, (0x0590, 0x08FF), (0xFB1D, 0xFDFF), (0xFE70, 0xFEFC), (0x10800, 0x10FFF), (0x1E800, 0x1EFFF))


def _uses_joiners(c: int) -> bool:
    """Scripts where a zero-width (non-)joiner changes how a word is written."""
    return _within(c, (0x0600, 0x109F), (0x1780, 0x18AF), (0xFB50, 0xFDFF), (0xFE70, 0xFEFC))


def _breaks_without_spaces(c: int) -> bool:
    """Thai, Lao, Myanmar and Khmer mark line breaks with a zero-width space."""
    return _within(c, (0x0E00, 0x0EFF), (0x1000, 0x109F), (0x1780, 0x17FF))


def _takes_variants(c: int) -> bool:
    return _is_cjk(c) or _within(
        c, (0x1000, 0x109F), (0x2200, 0x22FF), (0x2A00, 0x2AFF), (0x3000, 0x303F), (0xA840, 0xA87F), (0xFF01, 0xFF60)
    )


def _is_hidden(c: int, out: list[int], following: int, rtl: bool) -> bool:
    """True when c is an invisible character with no job to do where it stands."""
    prev = out[-1] if out else 0
    if c == ZWJ:
        base = out[-2] if prev == 0xFE0F and len(out) > 1 else prev
        return not (_uses_joiners(prev) or (_is_emoji(base) and _is_emoji(following)))
    if c == ZWNJ:
        return not _uses_joiners(prev)
    if c == ZWSP:
        return not _breaks_without_spaces(prev)
    if c in (0xFE0E, 0xFE0F):
        return not (_is_emoji(prev) or _is_digit(prev) or prev in (0x23, 0x2A))
    if 0xFE00 <= c <= 0xFE02:
        return not _takes_variants(prev)
    if 0xE0100 <= c <= 0xE01EF:
        return not _is_cjk(prev)
    if c in (0x061C, 0x200E, 0x200F) or _within(c, (0x202A, 0x202E), (0x2066, 0x2069)):
        return not rtl
    if c == 0x034F:
        return not 0x0590 <= prev <= 0x05FF
    return c in (0x00AD, 0x180E, 0x3164, 0xFFA0, BOM, 0x17B4, 0x17B5) or _within(
        c, (0x2060, 0x2065), (0x206A, 0x206F), (0xFE03, 0xFE0D), (0xFFF9, 0xFFFB), (0xE0000, 0xE007F)
    )


def _is_odd_space(c: int, out: list[int], following: int) -> bool:
    if c in (0x00A0, 0x202F, 0x2009):
        prev = out[-1] if out else 0
        # Thousands separators and French punctuation use these on purpose.
        proper = (_is_digit(prev) and _is_digit(following)) or prev == 0xAB or following in (0x3B, 0x3A, 0x21, 0x3F, 0xBB)
        return not proper
    return c == 0x205F or 0x2000 <= c <= 0x200A


def _flag_end(cps: list[int], start: int) -> int:
    """End of a regional flag emoji (black flag + tag letters), or 0 if this is not one."""
    i = start + 1
    while i < len(cps) and _within(cps[i], (0xE0030, 0xE0039), (0xE0061, 0xE007A)):
        i += 1
    if 3 <= i - start - 1 <= 6 and i < len(cps) and cps[i] == 0xE007F:
        return i + 1
    return 0


def _clean_characters(text: str, counts: Counter[str]) -> str:
    if text.isascii():
        return text
    cps = [ord(ch) for ch in text]
    rtl = any(_is_rtl(c) for c in set(cps))
    out: list[int] = []
    i = 0
    while i < len(cps):
        c = cps[i]
        if c < 0x80:
            out.append(c)
            i += 1
            continue
        following = cps[i + 1] if i + 1 < len(cps) else 0
        flag_end = _flag_end(cps, i) if c == FLAG else 0
        if flag_end:
            out.extend(cps[i:flag_end])
            i = flag_end
            continue
        if c == BOM and i == 0:
            out.append(c)
        elif _is_hidden(c, out, following, rtl):
            counts["invisible"] += 1
        elif _is_odd_space(c, out, following):
            counts["odd-space"] += 1
            out.append(0x20)
        else:
            out.append(c)
        i += 1
    return "".join(map(chr, out))


def _backticks(s: str, i: int) -> int:
    n = 0
    while i + n < len(s) and s[i + n] == "`":
        n += 1
    return n


def _fence(line: str) -> tuple[int, str]:
    """Length of a ``` run opening the line (0 if under three) and what follows it."""
    s = line.lstrip(" \t>")
    n = _backticks(s, 0)
    return (n, s[n:]) if n >= 3 else (0, "")


def _split_code(line: str) -> Iterator[tuple[bool, str]]:
    """Split a line into (is_code, piece) around `inline code`."""
    start = i = 0
    while i < len(line):
        n = _backticks(line, i)
        if not n:
            i += 1
            continue
        j = i + n
        while j < len(line):
            m = _backticks(line, j)
            if m == n:
                break
            j += m or 1
        if j >= len(line):
            i += n
            continue
        yield False, line[start:i]
        yield True, line[i : j + n]
        start = i = j + n
    yield False, line[start:]


def _is_blank(line: str) -> bool:
    return not line.strip(BLANK)


def _clean_prose(text: str, counts: Counter[str]) -> str:
    out: list[str] = []
    fence = 0
    skip_blank = tail_dropped = False
    until = ""  # The closing line of a block whose opening line was dropped.
    for line in text.split("\n"):
        body = line.removesuffix("\r")
        ticks, rest = _fence(body)
        if fence:
            if ticks >= fence and _is_blank(rest):
                fence = 0
            out.append(line)
            continue
        if ticks and "`" not in rest:
            fence = ticks
            skip_blank = tail_dropped = False
            out.append(line)
            continue
        credit = next((r for r in LINES if r.regex.search(body)), None)
        if credit or (until and body.strip(BLANK) == until):
            if credit:
                counts[credit.name] += 1
            until = credit.until if credit else ""
            tail_dropped = True
            skip_blank = not out or _is_blank(out[-1])
            continue
        if _is_blank(body):
            if skip_blank:
                continue
        else:
            skip_blank = tail_dropped = False
        out.append("".join(piece if code else _apply_inline(piece, counts) for code, piece in _split_code(line)))

    if tail_dropped:
        _trim_blank(out)
        # A footer's divider goes with it; a "---" heading underline stays.
        if out and out[-1].removesuffix("\r") == "---" and (len(out) == 1 or _is_blank(out[-2])):
            out.pop()
            _trim_blank(out)
        if out and text.endswith("\n"):
            out.append("")
    return "\n".join(out)


def _trim_blank(lines: list[str]) -> None:
    while lines and _is_blank(lines[-1]):
        lines.pop()


def _apply_inline(piece: str, counts: Counter[str]) -> str:
    for rule in INLINE:
        piece, n = rule.regex.subn(lambda m: (m.group(rule.keep) or "") if rule.keep else "", piece)
        if n:
            counts[rule.name] += n
    return piece


def clean_text(text: str, prose: bool = True) -> tuple[str, dict[str, int]]:
    """Return the cleaned text and how many of each mark were removed.

    With prose=False only invisible characters and odd spaces are touched, which
    is what you want for source code.
    """
    counts: Counter[str] = Counter()
    found = -1
    # Removing one mark can expose another, so repeat until a pass finds nothing.
    while counts.total() != found:
        found = counts.total()
        text = _clean_characters(text, counts)
        if prose:
            text = _clean_prose(text, counts)
    return text, dict(counts)


def find_style(text: str) -> list[StyleHit]:
    """List words and habits that read as machine-written. Nothing is changed.

    Weak hits are ordinary words and marks; only a crowd of them says anything.
    """
    hits: list[StyleHit] = []
    fence = 0
    for number, line in enumerate(text.split("\n"), 1):
        ticks, rest = _fence(line.removesuffix("\r"))
        if fence:
            if ticks >= fence and _is_blank(rest):
                fence = 0
            continue
        if ticks and "`" not in rest:
            fence = ticks  # The opening line itself is still looked at.
        for code, piece in _split_code(line):
            if not code:
                hits += [
                    StyleHit(number, rule.name, piece[start:end], rule.weak, _swap(piece[start:end]))
                    for start, end, rule in _style_spans(piece)
                ]
    return hits


def _swap(phrase: str) -> str | None:
    if re.search(" [A-Z]", phrase):
        return None  # Most likely a name or a title.
    phrase = phrase.lower()
    return SWAPS.get(phrase, SWAPS.get(phrase.replace("’", "'")))


def _style_spans(piece: str) -> list[tuple[int, int, Rule]]:
    found = []
    for order, rule in enumerate(STYLE):
        pos = 0
        while m := rule.regex.search(piece, pos):
            found.append((m.start(1), -m.end(1), order))
            pos = m.end(1)
    # Where hits overlap, the longest one from the earliest start says it all.
    spans, last = [], 0
    for start, minus_end, order in sorted(found):
        if start >= last:
            last = -minus_end
            spans.append((start, last, STYLE[order]))
    return spans
