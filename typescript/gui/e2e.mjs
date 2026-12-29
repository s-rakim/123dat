// Drives the built page in a real browser: node gui/e2e.mjs [screenshot folder]
// PLAYWRIGHT names the package to use, CHANNEL an installed browser such as "chrome".
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const path = (name) => fileURLToPath(new URL(name, import.meta.url));
const image = (name) => path(`../../testdata/images/${name}`);

const browser = await chromium.launch({ channel: process.env.CHANNEL });
const context = await browser.newContext({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 2, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => message.type() === "error" && !message.text().includes("status of 4") && errors.push(message.text()));
const shot = (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const output = () => page.locator("#result").inputValue();
const found = () => page.locator("#found").innerText();

await page.goto(new URL("../dist/unmark.html", import.meta.url).href);
assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), "the page itself must not scroll");
await shot("gui-1-empty");

// Text: the example is cleaned, listed and highlighted.
await page.getByRole("button", { name: "Try an example" }).click();
assert.match(await output(), /^# Trail notes\n\nThe lower path floods after heavy rain\.\nAllow about 90 minutes/);
assert.doesNotMatch(await output(), /oaicite|utm_source|cite|Generated|[\u200b\u2060\u202f]/);
assert.equal(await page.locator("#total").innerText(), "10");
for (const title of ["Invisible characters", "Odd spaces", "ChatGPT citations", "Gemini citations", "Tracking in links", "AI credit lines", "Worth a second look", "AI vocabulary", "Not X but Y"]) {
  assert.ok((await found()).includes(title), title);
}
// The highlight layer must wrap exactly like the textarea above it.
const heights = await page.evaluate(() => ["source", "backdrop"].map((id) => document.getElementById(id).scrollHeight));
assert.ok(Math.abs(heights[0] - heights[1]) <= 26, `text ${heights[0]}px, highlights ${heights[1]}px`);
await shot("gui-2-text");

assert.ok((await found()).split("\n").includes("?utm_source=chatgpt.com"));

// Clicking a pattern selects it in the input, and again for the next one.
const selected = () => page.evaluate(() => { const s = document.getElementById("source"); return s.value.slice(s.selectionStart, s.selectionEnd); });
await page.getByRole("button", { name: /turn0search0/ }).click();
assert.equal((await selected()).trim(), "turn0search0");

// A phrase far down a long text is selected and scrolled into view.
// Set in one step, as a paste does it. fill() would type line by line, with an update for each.
await page.locator("#source").evaluate((area) => {
  area.value = "Plain words here.\n".repeat(300) + "A pivotal moment.\n" + "More plain words.\n".repeat(300);
  area.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.getByRole("button", { name: "a pivotal moment" }).click();
const view = await page.evaluate(() => {
  const area = document.getElementById("result");
  const line = parseFloat(getComputedStyle(area).lineHeight);
  const top = area.value.slice(0, area.selectionStart).split("\n").length * line - area.scrollTop;
  return { picked: area.value.slice(area.selectionStart, area.selectionEnd), visible: top > 0 && top < area.clientHeight };
});
assert.deepEqual(view, { picked: "A pivotal moment", visible: true });
await page.locator("#source").fill("");
await page.getByRole("button", { name: "Try an example" }).click();

// Plainer wordings go in one by one, only when picked, and come out again.
await page.locator("#source").fill("It is a crucial test. Ultimately, trees matter. We utilized water, and we utilized soil. Experts say so.");
const untouched = await output();
assert.equal(await page.locator("#source").inputValue(), untouched, "nothing may change before a pick");
await page.getByRole("button", { name: "Use “important”: crucial" }).click();
await page.getByRole("button", { name: "Leave out: Ultimately" }).click();
await page.getByRole("button", { name: "Use “used”: utilized" }).click();
assert.equal(await output(), "It is an important test. Trees matter. We used water, and we used soil. Experts say so.");
await page.getByRole("button", { name: "Copy edited text" }).waitFor();
await page.getByRole("button", { name: "experts say", exact: true }).click();
assert.equal(await page.evaluate(() => { const a = document.getElementById("result"); return a.value.slice(a.selectionStart, a.selectionEnd); }), "Experts say");
assert.match(await found(), /Name the person, the study or the paper/);
assert.match(await found(), /Only you can add this[^]*Yours run from 3 to 7 words/);
if (shots) await page.screenshot({ path: `${shots}/gui-8-plainer-wording.png` });
const undo = page.getByRole("button", { name: /^Undo/ });
while (await undo.count()) await undo.first().click();
assert.equal(await output(), untouched);

// A text with nothing to remove says so, instead of looking cleaned.
await page.locator("#source").fill("Trees are vital to life on Earth.");
assert.match(await found(), /Nothing to remove[^]*nothing was taken out/);
assert.equal(await output(), "Trees are vital to life on Earth.");
await page.getByRole("button", { name: "Copy text, unchanged" }).waitFor();
if (shots) await page.screenshot({ path: `${shots}/gui-7-nothing-to-remove.png` });
await page.locator("#source").fill("");
await page.getByRole("button", { name: "Try an example" }).click();

// Source code mode only touches hidden characters.
await page.getByLabel(/Source code/).check();
assert.match(await output(), /turn0search0/);
await page.getByLabel(/Source code/).uncheck();

// Gemini, with its replies faked here so the test needs no key.
let request, reply;
await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
  request = route.request();
  await route.fulfill({ headers: { "access-control-allow-origin": "*" }, ...reply });
});
const answers = (notes) => ({ status: 200, contentType: "application/json", body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(notes) }] } }] }) });
await page.locator("#source").fill("The path flood after rain\u200b. The walk takes 90 minutes. Bring lunch, because the walk takes ten minutes.");
await page.getByRole("button", { name: "Check with Gemini" }).click();
assert.equal(request, undefined, "nothing may be sent before there is a key");
await page.getByLabel("Gemini API key").fill("wrong");
reply = { status: 400, contentType: "application/json", body: '{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}' };
await page.getByRole("button", { name: "Check text" }).click();
await page.getByText("Gemini didn’t accept this key").waitFor();
await page.getByLabel("Gemini API key").fill("test-key");
reply = answers([
  { kind: "grammar", quote: "The path flood", problem: "“Path” is singular, so the verb needs an s.", fix: "The path floods" },
  { kind: "logic", quote: "the walk takes ten minutes", problem: "Earlier the walk takes 90 minutes.", fix: "the walk takes 90 minutes" },
  { kind: "grammar", quote: "a sentence that is not there", problem: "Made up.", fix: "x" },
]);
await page.getByRole("button", { name: "Check text" }).click();
await page.getByText("Earlier the walk takes 90 minutes.").waitFor();
assert.equal(request.headers()["x-goog-api-key"], "test-key");
assert.ok(!request.url().includes("test-key"));
assert.doesNotMatch(request.postDataJSON().contents[0].parts[0].text, /\u200b/, "Gemini gets the clean text");
assert.match(await output(), /The path flood after/, "Gemini alone must not change the text");
assert.equal(await page.getByRole("button", { name: "Use fix" }).count(), 1, "logic errors come without a fix");
assert.match(await found(), /didn’t match your text: 1/);
await page.getByRole("button", { name: "Use fix" }).click();
assert.match(await output(), /^The path floods after rain\. The walk takes 90 minutes\. Bring lunch, because the walk takes ten minutes\.$/);
await shot("gui-3-gemini-notes-with-a-stand-in-reply");
await page.getByRole("button", { name: "Undo" }).click();
assert.match(await output(), /^The path flood after/);
await page.locator("#source").press("End");
await page.locator("#source").pressSequentially(" More.");
assert.doesNotMatch(await found(), /Grammar|Logic/, "notes about old text must go");

// Images: metadata goes, the saved file is exactly what the other versions produce.
await page.locator("#file").setInputFiles(["marks.in.jpg", "marks.in.png", "rotated.in.webp", "marks.in.svg"].map(image));
await page.getByRole("button", { name: "Save marks.in.png" }).waitFor();
assert.match(await found(), /Content Credentials/);
for (const name of ["marks.in.jpg", "marks.in.png", "rotated.in.webp", "marks.in.svg"]) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: `Save ${name}` }).click()]);
  assert.equal(download.suggestedFilename(), name.replace(/\.(\w+)$/, "-clean.$1"));
  assert.ok(readFileSync(await download.path()).equals(readFileSync(image(name.replace(".in.", ".out.")))), name);
}
await page.getByRole("button", { name: "Clear" }).click();
await page.locator("#file").setInputFiles([{ name: "broken.png", mimeType: "image/png", buffer: readFileSync(image("marks.out.png")).subarray(0, 90) }]);
await page.getByText("broken.png is damaged").waitFor();
await page.getByRole("button", { name: "Clear" }).click();
await page.locator("#file").setInputFiles(path("../../testdata/demo/photo.jpg"));
await page.getByRole("button", { name: "Save photo.jpg" }).waitFor();
await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
await shot("gui-4-image");

// A dropped text file switches back to text.
await page.locator("#file").setInputFiles(path("../../testdata/demo/draft.md"));
await page.waitForFunction(() => document.getElementById("result").value.startsWith("# Trail notes")); // Reading a file takes a moment.

// Narrow screens and dark mode.
await page.setViewportSize({ width: 375, height: 812 });
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375), "no sideways scrolling");
if (shots) await page.screenshot({ path: `${shots}/gui-5-phone.png`, fullPage: true });
await page.setViewportSize({ width: 1360, height: 820 });
await page.emulateMedia({ colorScheme: "dark" });
await shot("gui-6-dark");

assert.deepEqual(errors, []);
await browser.close();
console.log("gui: all checks pass");
