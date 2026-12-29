import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applySwaps, cleanBytes, cleanText, extension, findStyle, inspectText, MalformedImage } from "../src/index.ts";

interface Case {
  name: string;
  in: string;
  out: string;
  prose?: boolean;
  counts: Record<string, number>;
}

const testdata = new URL("../../testdata/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, testdata));
const cases: Case[] = JSON.parse(read("cases.json").toString());
const images: Record<string, Record<string, number>> = JSON.parse(read("images/counts.json").toString());

for (const c of cases) {
  test(`text: ${c.name}`, () => {
    assert.deepEqual(cleanText(c.in, c.prose), { text: c.out, counts: c.counts });
    assert.deepEqual(cleanText(c.out, c.prose), { text: c.out, counts: {} }, "cleaning twice changed something");

    // Cutting the reported ranges out of the input must give the output, give or
    // take the blank lines and divider that go with a removed credit line.
    const { marks } = inspectText(c.in, c.prose);
    const units = c.in.split("");
    for (const mark of marks) {
      assert.ok(mark.text && c.in.includes(mark.text));
      for (const [start, end] of mark.ranges) units.fill(mark.name === "odd-space" ? " " : "", start, end);
    }
    const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
    assert.ok([tidy(c.out), `${tidy(c.out)} ---`].includes(tidy(units.join(""))), units.join(""));
  });
}

for (const [name, counts] of Object.entries(images)) {
  test(`image: ${name}`, () => {
    const expected = read(`images/${name.replace(".in.", ".out.")}`);
    const clean = (data: Buffer) => {
      const before = Uint8Array.from(data);
      const result = cleanBytes(data, name)!;
      assert.ok(data.equals(before), "the input was changed");
      return { data: Buffer.from(result.data), counts: result.counts };
    };
    assert.deepEqual(clean(read(`images/${name}`)), { data: expected, counts });
    assert.deepEqual(clean(expected), { data: expected, counts: {} }, "cleaning twice changed something");
    if (name.endsWith(".svg")) return;
    for (let size = 12; size < expected.length; size++) {
      assert.throws(() => cleanBytes(expected.subarray(0, size), name), MalformedImage);
    }
  });
}

test("unsupported files", () => {
  assert.equal(cleanBytes(Buffer.from([0, 1, 2]), "a.bin"), null);
  assert.equal(cleanBytes(Buffer.from([0xff, 0xfe, 0xfd]), "a.txt"), null);
});

test("extension", () => {
  const names = ["a/b.MD", "a.d/README", ".env", "x.tar.gz", "a.b\\c"];
  assert.deepEqual(names.map(extension), [".md", "", ".env", ".gz", ""]);
});

test("style", () => {
  for (const { in: text, hits } of JSON.parse(read("style.json").toString())) {
    assert.deepEqual(findStyle(text).map((h) => [h.line, h.name, h.text, h.weak, h.swap]), hits);
    for (const hit of findStyle(text)) assert.equal(text.slice(hit.start, hit.start + hit.text.length), hit.text);
  }
});

test("accepted swaps read well", () => {
  const all = (text: string) => applySwaps(text, findStyle(text).filter((hit) => !"“”‘’".includes(hit.text))).text;
  const pairs = {
    "It is a crucial test.": "It is an important test.",
    "An intricate plan.": "A detailed plan.",
    "It is a genuinely crucial test.": "It is an important test.",
    "It was an honestly useful day.": "It was a useful day.",
    "Ultimately, trees matter.": "Trees matter.",
    "In conclusion, we plant more.": "We plant more.",
    "Trees, ultimately, fall.": "Trees fall.",
    "We need rain, honestly.": "We need rain.",
    "It’s important to note that trees grow slowly.": "Trees grow slowly.",
    "But here's the thing: it rains.": "But it rains.",
    "In addition, they shade us.": "Also, they shade us.",
    "Utilizing water, it serves as a mill.": "Using water, it is a mill.",
    "The hall boasts an organ.": "The hall has an organ.",
    "It works. Truly.": "It works.",
    "There is plenty of room.": "There is a lot of room.",
  };
  for (const [before, after] of Object.entries(pairs)) assert.equal(all(before), after);
  const text = "A crucial day. Ultimately, it rained.";
  const { text: changed, edits } = applySwaps(text, findStyle(text));
  let rebuilt = "";
  let pos = 0;
  for (const { start, end, to } of edits) {
    rebuilt += text.slice(pos, start) + to;
    pos = end;
  }
  assert.equal(rebuilt + text.slice(pos), changed);
});

test("every sign from the sources is flagged or removed", () => {
  const { flagged, removed } = JSON.parse(read("signs.json").toString());
  for (const signs of Object.values<string[]>(flagged)) assert.deepEqual(signs.filter((sign) => !findStyle(sign).length), []);
  for (const c of removed) assert.equal(cleanText(c.in).text, c.out);
});

test("cli reports first and writes only when told", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "unmark-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const note = `${folder}/note.md`;
  writeFileSync(note, "Hi [cite: 1]\n");
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [fileURLToPath(new URL("../src/cli.ts", import.meta.url)), ...args], { encoding: "utf8" });

  const report = cli(folder);
  assert.equal(report.status, 1);
  assert.equal(report.stdout, `${note}: 1 gemini-citation\n`);
  assert.equal(readFileSync(note, "utf8"), "Hi [cite: 1]\n");
  assert.equal(cli("-w", folder).status, 0);
  assert.equal(readFileSync(note, "utf8"), "Hi\n");
  assert.equal(cli(folder).status, 0);
  assert.equal(cli(join(folder, "missing")).status, 2);
});
