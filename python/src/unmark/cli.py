from __future__ import annotations

import os
import sys
from typing import Iterator

from . import MalformedImage, clean_bytes, find_style

USAGE = """\
usage: unmark [options] [path ...]

Finds leftover AI marks and metadata in text files and images. Reports only,
unless -w is given. With no path, or "-", cleans stdin to stdout.

  -w, --write   change the files in place
  --prose       treat every text file as prose, source code included
  --style       also list words and habits that read as machine-written
                (never changed), with a plainer wording where there is one
  --style-all   the same, with ordinary words that only matter in numbers
  -h, --help    show this help

Exit status: 0 nothing found or everything cleaned, 1 marks found, 2 error.
"""
SKIP_DIRS = {"node_modules", "target", "dist", "build", "venv", "__pycache__"}


def _walk(folder: str) -> Iterator[str]:
    """Files under a folder, sorted, without hidden files, symlinks or build output."""
    for name in sorted(os.listdir(folder)):
        path = folder.rstrip("/") + "/" + name
        if name.startswith(".") or os.path.islink(path):
            continue
        if os.path.isdir(path):
            if name not in SKIP_DIRS:
                yield from _walk(path)
        elif os.path.isfile(path):
            yield path


def _summary(counts: dict[str, int]) -> str:
    return ", ".join(f"{counts[name]} {name}" for name in sorted(counts))


def _note(message: str) -> None:
    print(f"unmark: {message}", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")  # Windows defaults to a legacy code page.
    write = prose = style = style_all = False
    paths: list[str] = []
    for i, arg in enumerate(args):
        if arg == "--":
            paths += args[i + 1 :]
            break
        if arg in ("-w", "--write"):
            write = True
        elif arg == "--prose":
            prose = True
        elif arg == "--style":
            style = True
        elif arg == "--style-all":
            style = style_all = True
        elif arg in ("-h", "--help"):
            sys.stdout.write(USAGE)
            return 0
        elif arg.startswith("-") and arg != "-":
            _note(f"unknown option {arg}")
            return 2
        else:
            paths.append(arg)

    if not paths or paths == ["-"]:
        return _filter_stdin(prose)

    checked = marked = skipped = 0
    failed = False
    for given in paths:
        is_dir = os.path.isdir(given)
        if not is_dir and not os.path.isfile(given):
            _note(f"{given}: no such file")
            failed = True
            continue
        for path in _walk(given) if is_dir else [given]:
            try:
                with open(path, "rb") as f:
                    data = f.read()
                result = clean_bytes(data, path, prose)
                if result is None:
                    skipped += 1
                    if not is_dir:
                        _note(f"{path}: skipped, unsupported file type")
                    continue
                cleaned, counts = result
                if write and cleaned != data:
                    with open(path, "wb") as f:
                        f.write(cleaned)
            except MalformedImage as e:
                _note(f"{path}: left alone, {e}")
                failed = True
                continue
            except OSError as e:
                _note(f"{path}: {e.strerror}")
                failed = True
                continue
            checked += 1
            if counts:
                marked += 1
                print(f"{path}: {_summary(counts)}")
            if style:
                _print_style(path, cleaned, style_all)

    line = f"{checked} checked, {marked} {'cleaned' if write else 'with marks'}"
    if skipped:
        line += f", {skipped} skipped"
    if marked and not write:
        line += "; nothing changed, use -w to clean"
    _note(line)
    return 2 if failed else 1 if marked and not write else 0


def _filter_stdin(prose: bool) -> int:
    data = sys.stdin.buffer.read()
    try:
        result = clean_bytes(data, "", prose)
    except MalformedImage as e:
        _note(f"stdin: {e}")
        return 2
    if result is None:
        _note("stdin: unsupported file type")
        return 2
    sys.stdout.buffer.write(result[0])
    return 0


def _print_style(path: str, data: bytes, weak: bool) -> None:
    if b"\0" in data:
        return
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return
    for hit in find_style(text):
        if weak or not hit.weak:
            print(f'{path}:{hit.line}: {hit.name}: "{hit.text}"{_advice(hit.swap)}')


def _advice(swap: str | None) -> str:
    return "" if swap is None else f' -> "{swap}"' if swap else " -> leave it out"
