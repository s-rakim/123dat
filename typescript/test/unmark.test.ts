import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanBytes, cleanText, extension, findStyle, MalformedImage } from "../src/index.ts";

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
  });
}

for (const [name, counts] of Object.entries(images)) {
  test(`image: ${name}`, () => {
    const expected = read(`images/${name.replace(".in.", ".out.")}`);
    assert.deepEqual(cleanBytes(read(`images/${name}`), name), { data: expected, counts });
    assert.deepEqual(cleanBytes(expected, name), { data: expected, counts: {} }, "cleaning twice changed something");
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
  const text = "We delve in.\n`delve`\n```\ndelve\n```\nIt's not a bug, it's a feature — really.\n";
  assert.deepEqual(findStyle(text), [
    { line: 1, name: "stock word", text: "delve" },
    { line: 6, name: "not X, it's Y", text: "It's not a bug, it's" },
    { line: 6, name: "em dash", text: "—" },
  ]);
});

test("cli reports first and writes only when told", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "unmark-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const note = join(folder, "note.md");
  writeFileSync(note, "Hi [cite: 1]\n");
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [new URL("../src/cli.ts", import.meta.url).pathname, ...args], { encoding: "utf8" });

  const report = cli(folder);
  assert.equal(report.status, 1);
  assert.equal(report.stdout, `${note}: 1 gemini-citation\n`);
  assert.equal(readFileSync(note, "utf8"), "Hi [cite: 1]\n");
  assert.equal(cli("-w", folder).status, 0);
  assert.equal(readFileSync(note, "utf8"), "Hi\n");
  assert.equal(cli(folder).status, 0);
  assert.equal(cli(join(folder, "missing")).status, 2);
});
