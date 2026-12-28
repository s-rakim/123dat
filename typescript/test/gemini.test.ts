import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptNotes } from "../gui/gemini.ts";

const text = "She go home. He is tall. He is tall. The shop opens at nine and closes at eight in the morning.";
const note = (quote: unknown, fix: unknown = "", kind: unknown = "grammar", problem: unknown = "Wrong.") => ({ kind, quote, problem, fix });
const fixes = (...reply: unknown[]) => acceptNotes(text, reply).notes.map((n) => n.fix);

test("a small grammar fix is offered", () => {
  assert.deepEqual(acceptNotes(text, [note("She go home", "She goes home")]), {
    notes: [{ kind: "grammar", quote: "She go home", problem: "Wrong.", fix: "She goes home" }],
    dropped: 0,
  });
});

test("a note must quote the text word for word, once", () => {
  const reply = [note("She went home"), note("she go home"), note(""), note(7), null, "x", note("She go"), note("She go")];
  const { notes, dropped } = acceptNotes(text, reply);
  assert.deepEqual(notes.map((n) => n.quote), ["She go"]);
  assert.equal(dropped, 7);
});

test("a fix cannot add material", () => {
  assert.deepEqual(fixes(note("She go home", "She goes home. As a leading expert, she always does this.")), [""]);
  assert.deepEqual(fixes(note("She go home", "She goes\nhome")), [""]);
  assert.deepEqual(fixes(note("She go home", "She go home")), [""]);
  assert.deepEqual(fixes(note("She go home", 5)), [""]);
});

test("a fix is cleaned like any other text", () => {
  assert.deepEqual(fixes(note("She go home", "She\u202fgoes\u200b home [cite: 1]")), ["She goes home"]);
});

test("a quote that occurs twice is shown without a fix", () => {
  assert.deepEqual(fixes(note("He is tall", "He's tall")), [""]);
});

test("logic errors are only pointed out", () => {
  const { notes } = acceptNotes(text, [note("closes at eight", "closes at six", "logic")]);
  assert.deepEqual([notes[0]!.kind, notes[0]!.fix], ["logic", ""]);
});

test("anything but a list is ignored", () => {
  for (const reply of [null, {}, "text", 3]) assert.deepEqual(acceptNotes(text, reply), { notes: [], dropped: 0 });
});
