"""Check everything: python3 scripts/check.py [seed]

Copies rules.json into the three packages, runs each test suite, then feeds the
same random files to all three programs and compares what they print and write.
"""

import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS = {
    "python": [sys.executable, "-m", "unmark"],
    "typescript": ["node", str(ROOT / "typescript/dist/cli.js")],
    "rust": [str(ROOT / "rust/target/release" / ("unmark.exe" if os.name == "nt" else "unmark"))],
}
ENV = os.environ | {"PYTHONPATH": str(ROOT / "python/src")}
NPM = shutil.which("npm") or "npm"

FRAGMENTS = [
    "a", "b", "Z", "7", "0", ".", ",", ";", ":", "!", "?", "&", "(", ")", "[", "]", '"', "---", "`", "``", "```", "~~~", ">", " ", " ", "\t", "\n", "\n", "\n\n", "\r\n", "«", "»", "é", "é", "中", "葛", "ا", "می", "ש", "ก", "က", "ក", "क",
    "\u200b", "\u200c", "\u200d", "\u200e", "\u202e", "\u2060", "\u2066", "\ufeff", "\u00ad", "\u034f", "\u180e", "\ufe00", "\ufe0e", "\ufe0f", "\U000e0101", "\u00a0", "\u202f", "\u2009", "\u2003",
    "😀", "❤", "👩", "🏽", "🏴", "\U000e0067", "\U000e0062", "\U000e0065", "\U000e007f", "#", "∩",
    "turn0search0", "cite", "turn1news2", ":contentReference[oaicite:0]", "{index=0}", "[oaicite:3]", "【4†source】", "【", "】", "†", "[cite: 1, 2]", "[cite_start]",
    "\ue200", "\ue201", "\ue202", "\ue203", "\ue204", "\ue200cite\ue202turn0search0\ue201", '\ue200entity\ue202["city","Paris"]\ue201',
    "([oai_citation:0‡x](https://x.com))", "[attached_file:1]", '<cite index="0-1">', "</cite>", '<antArtifact id="a">', "</antArtifact>",
    "https://x.com/?a=1", "?utm_source=chatgpt.com", "&utm_source=openai", "&amp;", "&b=2", "#top", "<metadata>", "</metadata>", "<metadata/>", '<metadata x="1">',
    "\nCo-Authored-By: Claude <noreply@anthropic.com>\n", "\nGenerated with [Claude Code](https://x.com)\n", "\nClaude-Session: https://claude.ai/code/x\n",
    "CO-AUTHORED-BY: x <NOREPLY@OPENAI.COM>", "\n---\n", "delve", "Pivotal", "it's not a, it's", "it’s not just b; it’s", "great question", "—",
]


SIGNS = json.loads((ROOT / "testdata/signs.json").read_text(encoding="utf-8"))
FRAGMENTS += [f" {sign}" for signs in SIGNS["flagged"].values() for sign in signs][::3]
FRAGMENTS += [case["in"] for case in SIGNS["removed"]] + [":::", "\n:::\n", "imum", "s", "-"] * 3


def make_corpus(folder: Path, rng: random.Random) -> None:
    for n in range(4000):
        text = "".join(rng.choices(FRAGMENTS, k=rng.randint(1, 40)))
        ext = rng.choice([".md", ".md", ".md", ".py", ".svg", ""])
        (folder / f"t{n:04}{ext}").write_bytes(text.encode("utf-8"))
    images = [p for p in sorted((ROOT / "testdata/images").iterdir()) if p.suffix in (".png", ".jpg", ".webp")]
    for n in range(2000):
        source = rng.choice(images)
        data = bytearray(source.read_bytes())
        for _ in range(rng.randint(0, 3)):
            data[rng.randrange(12, min(len(data), rng.choice([80, 400, 4000])))] = rng.choice([0, 1, 0x7F, 0xD9, 0xFF, rng.randrange(256)])
        if rng.random() < 0.1:
            del data[rng.randrange(12, len(data)) :]
        (folder / f"i{n:04}{source.suffix}").write_bytes(data)


def run(command: list[str], cwd: Path) -> subprocess.CompletedProcess:
    return subprocess.run(command, cwd=cwd, env=ENV, capture_output=True)


def suite(name: str, folder: str, *commands: list[str]) -> bool:
    for command in commands:
        result = run(command, ROOT / folder)
        if result.returncode:
            print(f"{name}: FAILED {' '.join(command)}\n{(result.stdout + result.stderr).decode()[-4000:]}")
            return False
    print(f"{name}: tests pass")
    return True


def compare(seed: int) -> bool:
    with tempfile.TemporaryDirectory() as tmp:
        folders = {name: Path(tmp, name, "work") for name in TOOLS}
        original = folders["python"]
        original.mkdir(parents=True)
        make_corpus(original, random.Random(seed))
        for name in ("typescript", "rust"):
            shutil.copytree(original, folders[name])

        def clean(name: str) -> tuple:
            result = run([*TOOLS[name], "-w", "--style-all", "work"], folders[name].parent)
            files = {p.name: p.read_bytes() for p in folders[name].iterdir()}
            again = run([*TOOLS[name], "work"], folders[name].parent)
            return result.returncode, result.stdout.decode(), result.stderr.decode(), files, again.stdout.decode()

        with ThreadPoolExecutor() as pool:
            outputs = dict(zip(TOOLS, pool.map(clean, TOOLS)))

    code, out, err, files, leftover = outputs["python"]
    same = not leftover
    if leftover:
        print(f"a second run still finds marks: {leftover.splitlines()[0]}")
    for name in ("typescript", "rust"):
        other = outputs[name]
        for label, mine, theirs in (("report", out, other[1]), ("notes", err, other[2])):
            for a, b in zip(mine.splitlines() + [""], theirs.splitlines() + [""]):
                if a != b:
                    same = False
                    print(f"{name} {label} differs\n  python: {a}\n  {name}: {b}")
                    break
        wrong = [f for f in files if files[f] != other[3].get(f)]
        if wrong or code != other[0]:
            same = False
            print(f"{name}: exit {other[0]} against {code}, {len(wrong)} files differ, first {wrong[:1]}")
            if wrong:
                print(f"  python: {files[wrong[0]][:300]!r}\n  {name}: {other[3][wrong[0]][:300]!r}")
    if same:
        print(f"comparison: {len(files)} random files, identical results (seed {seed}); {err.strip().splitlines()[-1]}")
    return same


def main() -> int:
    seed = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    for package in ("python/src/unmark", "typescript/src", "rust/src"):
        shutil.copyfile(ROOT / "rules.json", ROOT / package / "rules.json")
    if not (ROOT / "typescript/node_modules").exists() and not suite("npm", "typescript", [NPM, "ci"]):
        return 1
    with ThreadPoolExecutor() as pool:
        results = [
            pool.submit(suite, "python", "python", [sys.executable, "-m", "pytest", "-q"]),
            pool.submit(suite, "typescript", "typescript", [NPM, "run", "build"], [NPM, "test"]),
            pool.submit(suite, "rust", "rust", ["cargo", "test", "-q"], ["cargo", "build", "--release", "-q"]),
        ]
    return 0 if all(r.result() for r in results) and compare(seed) else 1


if __name__ == "__main__":
    sys.exit(main())
