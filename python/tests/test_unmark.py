import json
from pathlib import Path

import pytest

from unmark import MalformedImage, clean_bytes, clean_text, extension, find_style
from unmark.cli import main

TESTDATA = Path(__file__).parents[2] / "testdata"
CASES = json.loads((TESTDATA / "cases.json").read_text(encoding="utf-8"))
SIGNS = json.loads((TESTDATA / "signs.json").read_text(encoding="utf-8"))
STYLE = json.loads((TESTDATA / "style.json").read_text(encoding="utf-8"))
IMAGES = json.loads((TESTDATA / "images" / "counts.json").read_text())


def from_json(text: str) -> str:
    return text.encode("utf-16", "surrogatepass").decode("utf-16")


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_text(case):
    out, counts = clean_text(from_json(case["in"]), case.get("prose", True))
    assert out == from_json(case["out"])
    assert counts == case["counts"]
    assert clean_text(out, case.get("prose", True)) == (out, {}), "cleaning twice changed something"


@pytest.mark.parametrize("name", IMAGES)
def test_images(name):
    folder = TESTDATA / "images"
    expected = (folder / name.replace(".in.", ".out.")).read_bytes()
    assert clean_bytes((folder / name).read_bytes(), name) == (expected, IMAGES[name])
    assert clean_bytes(expected, name) == (expected, {}), "cleaning twice changed something"


@pytest.mark.parametrize("name", [n for n in IMAGES if not n.endswith(".svg")])
def test_truncated_images_are_refused(name):
    data = (TESTDATA / "images" / name.replace(".in.", ".out.")).read_bytes()
    for size in range(12, len(data)):
        with pytest.raises(MalformedImage):
            clean_bytes(data[:size], name)


def test_unsupported_files():
    assert clean_bytes(b"\0\x01\x02", "a.bin") is None
    assert clean_bytes(b"\xff\xfe\xfd", "a.txt") is None


def test_extension():
    names = ["a/b.MD", "a.d/README", ".env", "x.tar.gz", "a.b\\c"]
    assert [extension(n) for n in names] == [".md", "", ".env", ".gz", ""]


def test_style():
    for case in STYLE:
        assert [list(hit) for hit in find_style(case["in"])] == case["hits"]


@pytest.mark.parametrize("source", SIGNS["flagged"])
def test_every_sign_from_the_sources_is_flagged(source):
    assert [sign for sign in SIGNS["flagged"][source] if not find_style(sign)] == []


@pytest.mark.parametrize("case", SIGNS["removed"], ids=lambda c: c["out"])
def test_every_leftover_from_the_sources_is_removed(case):
    assert clean_text(case["in"])[0] == case["out"]


def test_cli_reports_first_and_writes_only_when_told(tmp_path, capsys):
    note = tmp_path / "note.md"
    note.write_text("Hi [cite: 1]\n")
    assert main([str(tmp_path)]) == 1
    assert note.read_text() == "Hi [cite: 1]\n"
    assert capsys.readouterr().out == f"{tmp_path}/note.md: 1 gemini-citation\n"
    assert main(["-w", str(tmp_path)]) == 0
    assert note.read_text() == "Hi\n"
    assert main([str(tmp_path)]) == 0
    assert main([str(tmp_path / "missing")]) == 2
