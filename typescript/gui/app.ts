import { applySwaps, cleanBytes, decodeText, extension, findStyle, inspectText, MalformedImage, STYLE_NOTES, type Counts, type Edit, type Mark, type StyleHit } from "../src/index.ts";
import { PROSE_EXTENSIONS } from "../src/text.ts";
import { proofread, type Note } from "./gemini.ts";

const KINDS: Record<string, [title: string, why: string]> = {
  invisible: ["Invisible characters", "Take up no space, but travel with the text"],
  "odd-space": ["Odd spaces", "Swapped for a normal space"],
  "chatgpt-citation": ["ChatGPT citations", "Broken source markers"],
  "chatgpt-block": ["ChatGPT answer box", "The wrapper around a pasted answer. The text inside stays"],
  "gemini-citation": ["Gemini citations", "Broken source markers"],
  "grok-citation": ["Grok citations", "Broken source markers"],
  "perplexity-citation": ["Perplexity citations", "Broken source markers"],
  "claude-tag": ["Claude tags", "Formatting tags. The text inside stays"],
  "tracking-link": ["Tracking in links", "Says which chatbot the link came from"],
  "ai-credit-line": ["AI credit lines", "Human co-authors stay"],
  exif: ["EXIF", "Camera, software, date and location"],
  xmp: ["XMP", "Editing history and “made with AI” labels"],
  c2pa: ["Content Credentials (C2PA)", "Signed record of how the image was made"],
  iptc: ["IPTC", "Captions, credits and copyright"],
  comment: ["Comment", "Free text stored in the file"],
  "text-chunk": ["Text chunk", "Often the prompt and settings"],
  timestamp: ["Timestamp", "When the file was last changed"],
  "app-data": ["App data", "Extra blocks added by cameras and editors"],
  "trailing-data": ["Data after the image", "Hidden behind the end of the picture"],
  "svg-metadata": ["SVG metadata", "Author, tool and provenance details"],
};

const GUIDE = "https://github.com/s-rakim/123dat/blob/main/GUIDE.md";

const HIDDEN_NAMES: Record<number, string> = {
  0x00ad: "soft hyphen", 0x200b: "zero-width space", 0x200c: "zero-width non-joiner", 0x200d: "zero-width joiner",
  0x200e: "left-to-right mark", 0x200f: "right-to-left mark", 0x2060: "word joiner", 0xfeff: "zero-width no-break space",
  0x00a0: "non-breaking space", 0x202f: "narrow no-break space", 0x2009: "thin space", 0x2002: "en space", 0x2003: "em space",
};

const EXAMPLE = `# Trail notes

The lower path\u200b floods after heavy rain :contentReference[oaicite:0]{index=0}.
Allow about\u202f90\u202fminutes for the loop\u2060 and carry water turn0search0.

Read the [park guide](https://example.org/guide?utm_source=chatgpt.com#maps)
before you go. [cite_start]Dogs must stay on a lead. [cite: 2, 3]

It's not a race, it's a walk, so take the pivotal bend slowly.

Generated with [Claude Code](https://claude.com/claude-code)
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const main = document.querySelector("main")!;
const source = $<HTMLTextAreaElement>("source");
const result = $<HTMLTextAreaElement>("result");
const backdrop = $("backdrop");
const code = $<HTMLInputElement>("code");
const file = $<HTMLInputElement>("file");
const copy = $<HTMLButtonElement>("copy");
const saveAll = $<HTMLButtonElement>("save-all");
const check = $<HTMLButtonElement>("check");
const keyForm = $<HTMLFormElement>("key-form");
const key = $<HTMLInputElement>("key");

/** Set by the Android app, where a web page cannot save files by itself. */
declare const unmarkApp: { save(name: string, type: string, base64: string): void } | undefined;

interface Picture {
  name: string;
  type: string;
  before: string;
  after: string;
  sizes: [number, number];
  counts: Counts;
}
let pictures: Picture[] = [];
let problems: string[] = [];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const isImages = () => main.dataset.mode === "images";
const number = new Intl.NumberFormat("en");
const sum = (counts: Counts) => Object.values(counts).reduce((a, b) => a + b, 0);

function showTotal(total: number | null) {
  const output = $("total");
  output.textContent = total === null ? "" : total === 0 ? "None" : number.format(total);
  output.toggleAttribute("data-clean", !total);
}

function markGroup(name: string, total: number, ...rest: Node[]) {
  const [title, why] = KINDS[name] ?? [name, ""];
  return group(title, total, why, ...rest);
}

function group(title: string, total: number, why: string, ...rest: Node[]) {
  return el("div", { className: "group" }, el("h3", {}, title, el("span", {}, number.format(total))), el("p", { className: "why" }, why), ...rest);
}

// ---- Text

function label(mark: Mark): string {
  if (mark.name !== "invisible" && mark.name !== "odd-space") {
    return mark.ranges.map(([start, end]) => source.value.slice(start, end)).join("…").trim();
  }
  const point = mark.text.codePointAt(0)!;
  const hex = `U+${point.toString(16).toUpperCase().padStart(4, "0")}`;
  return HIDDEN_NAMES[point] ? `${HIDDEN_NAMES[point]} ${hex}` : hex;
}

/** Repeat the input behind the textarea with every removed range highlighted. */
function drawHighlights(text: string, marks: Mark[]) {
  const ranges = marks
    .flatMap((mark) => mark.ranges.map(([start, end]) => ({ start, end, name: mark.name })))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const nodes: (Node | string)[] = [];
  let pos = 0;
  for (const { start, end, name } of ranges) {
    if (end <= pos) continue; // Already inside a longer mark.
    const from = Math.max(start, pos);
    nodes.push(text.slice(pos, from));
    const className = name === "invisible" ? "hidden" : name === "odd-space" ? "space" : "";
    nodes.push(el("mark", { className }, text.slice(from, end)));
    pos = end;
  }
  // The extra newline gives a trailing blank line the height it has in the textarea.
  backdrop.replaceChildren(...nodes, text.slice(pos), "\n");
  backdrop.scrollTop = source.scrollTop;
}

/** Select a passage and scroll to it. */
function reveal(area: HTMLTextAreaElement, start: number, end: number) {
  area.focus({ preventScroll: true });
  area.setSelectionRange(start, end);
  // Browsers do not scroll to a selection, so measure the height of the text before it.
  const probe = el("div", { className: "probe" }, area.value.slice(0, start) + ".");
  probe.style.width = `${area.clientWidth}px`;
  document.body.append(probe);
  area.scrollTop = probe.offsetHeight - area.clientHeight / 2;
  probe.remove();
  if (matchMedia("(max-width: 60rem)").matches) area.scrollIntoView({ block: "center" });
}

/** One button per distinct text; pressing it again goes to the next place it occurs. */
function hitList<T>(hits: T[], label: (hit: T) => string, show: (hit: T) => void, action?: (hit: T) => Node | null) {
  return el(
    "ul",
    { className: "hits" },
    ...[...Map.groupBy(hits, label)].map(([text, same]) => {
      let next = 0;
      const button = el("button", { type: "button", title: `Show: ${text}` }, el("code", {}, text));
      if (same.length > 1) button.append(el("small", {}, `${same.length} times`));
      button.onclick = () => show(same[next++ % same.length]!);
      const extra = action?.(same[0]!);
      return el("li", {}, button, ...(extra ? [extra] : []));
    }),
  );
}

const showMark = (mark: Mark) => reveal(source, mark.ranges[0]![0], mark.ranges.at(-1)![1]);

/** Show a phrase in the output, or what took its place. */
function showStyle({ text, start }: StyleHit) {
  let at = start;
  let length = text.length;
  for (const edit of edits) {
    if (edit.start > start) break;
    if (edit.end > start) [at, length] = [at - start + edit.start, edit.to.length];
    else at += edit.to.length - (edit.end - edit.start);
  }
  reveal(result, at, at + length);
}

const phraseOf = (hit: StyleHit) => hit.text.toLowerCase();

/** The button that puts the plainer wording into the output, everywhere the phrase occurs. */
function swapButton(hit: StyleHit): Node | null {
  if (hit.swap === null) return null;
  const phrase = phraseOf(hit);
  const button = el("button", { type: "button", className: "swap" });
  const relabel = () => {
    const isUsed = swapped.has(phrase);
    button.textContent = isUsed ? "Undo" : hit.swap ? `Use “${hit.swap}”` : "Leave out";
    button.ariaLabel = `${button.textContent}: ${hit.text}`;
  };
  button.onclick = () => {
    if (!swapped.delete(phrase)) swapped.add(phrase);
    relabel();
    showOutput();
  };
  relabel();
  return button;
}

function styleGroups(text: string): Node[] {
  const hits = findStyle(text);
  const strong = hits.filter((hit) => !hit.weak);
  const weak = hits.filter((hit) => hit.weak);
  if (!hits.length) return [ownWords(text)];
  const list = (some: StyleHit[]) =>
    [...Map.groupBy(some, (hit) => hit.name)].map(([name, same]) =>
      group(
        name[0]!.toUpperCase() + name.slice(1),
        same.length,
        STYLE_NOTES.get(name)!.why,
        el("p", { className: "fix-tip" }, STYLE_NOTES.get(name)!.fix),
        hitList(same, phraseOf, showStyle, swapButton),
      ),
    );
  const intro = el(
    "div",
    { className: "group second-look" },
    el("h3", {}, "Worth a second look", el("span", {}, number.format(strong.length))),
    el("p", { className: "why" }, "Words and habits common in AI writing. Pick a plainer wording where one is offered, and rewrite the rest yourself. A few prove nothing, because people use them too."),
  );
  const crowd = el(
    "details",
    { className: "group" },
    el("summary", {}, `Ordinary words, only telling in numbers: ${number.format(weak.length)}`),
    ...list(weak),
  );
  return [intro, ...list(strong), ...(weak.length ? [crowd] : []), ownWords(text)];
}

/** What no list of words can do: the questions the guide asks the writer. */
function ownWords(text: string): Node {
  const sentences = text
    .replace(/^#+ .*$/gm, "")
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length)
    .filter((words) => words > 0);
  const rhythm =
    sentences.length < 4 ? "" : ` Yours run from ${Math.min(...sentences)} to ${Math.max(...sentences)} words.`;
  const questions = [
    "What is one real example? Give a name, a number or a date.",
    "What did you see, do or think yourself?",
    "Who says so? Name the person or the study.",
    "Have you opened every link and source? Chatbots invent them.",
    `Do the sentences all have the same length? Put short ones next to long ones.${rhythm}`,
    "Does the last paragraph only repeat? Then cut it.",
  ];
  return el(
    "div",
    { className: "group second-look" },
    el("h3", {}, "Only you can add this"),
    el("p", { className: "why" }, "Changing words is not enough. What makes writing yours is what only you know."),
    el("ul", { className: "questions" }, ...questions.map((question) => el("li", {}, question))),
    el("p", { className: "why" }, el("a", { href: GUIDE, target: "_blank", rel: "noreferrer" }, "Read the full guide")),
  );
}

// ---- Gemini's notes

let clean = "";
let copyLabel = "Copy clean text";
/** Phrases the user swapped for a plainer wording, and the changes that made to the text. */
const swapped = new Set<string>();
let edits: Edit[] = [];
let review: { notes: Note[]; dropped: number } | null = null;
let trouble = "";
let checking: AbortController | null = null;
/** Fixes the user accepted, quote to replacement. They survive edits elsewhere in the input. */
const accepted = new Map<string, string>();

function showOutput() {
  const changed = applySwaps(clean, findStyle(clean).filter((hit) => swapped.has(phraseOf(hit))));
  edits = changed.edits;
  let text = changed.text;
  for (const [quote, fix] of accepted) text = text.replace(quote, () => fix);
  result.value = text;
  copy.disabled = check.disabled = !text.trim();
  copyLabel = edits.length || accepted.size ? "Copy edited text" : clean !== source.value || !text.trim() ? "Copy clean text" : "Copy text, unchanged";
  copy.textContent = copyLabel;
}

function noteItem({ quote, problem, fix }: Note) {
  const show = el("button", { type: "button", className: "quote", title: "Show in output" }, quote);
  show.onclick = () => {
    const passage = accepted.get(quote) ?? quote;
    const start = result.value.indexOf(passage);
    if (start >= 0) reveal(result, start, start + passage.length);
  };
  const item = el("li", { className: "note" }, show, el("p", {}, problem));
  if (fix) {
    const use = el("button", { type: "button" });
    const relabel = () => (use.textContent = accepted.has(quote) ? "Undo" : "Use fix");
    use.onclick = () => {
      if (!accepted.delete(quote)) accepted.set(quote, fix);
      relabel();
      showOutput();
    };
    relabel();
    item.append(el("div", { className: "fix" }, el("code", {}, fix), use));
  }
  return item;
}

function noteGroups(): Node[] {
  const message = (text: string) => el("div", { className: "group" }, el("h3", {}, "Gemini"), el("p", { className: "why" }, text));
  if (trouble) return [message(trouble)];
  if (checking) return [message("Reading your text…")];
  if (!review) return [];
  const { notes, dropped } = review;
  const groups: Node[] = (["grammar", "logic"] as const).flatMap((kind) => {
    const same = notes.filter((note) => note.kind === kind);
    if (!same.length) return [];
    const [title, why] =
      kind === "grammar" ? ["Grammar", "Found by Gemini. Nothing changes until you use a fix"] : ["Logic", "Found by Gemini. Yours to decide"];
    return [el("div", { className: "group" }, el("h3", {}, title, el("span", {}, number.format(same.length))), el("p", { className: "why" }, why), el("ul", {}, ...same.map(noteItem)))];
  });
  if (!groups.length) groups.push(message("No grammar or logic errors found."));
  if (dropped) groups.push(el("p", { className: "why" }, `Ignored because they didn’t match your text: ${number.format(dropped)}`));
  return groups;
}

async function runCheck() {
  if (!key.value.trim()) {
    keyForm.hidden = false;
    key.focus();
    return;
  }
  const mine = (checking = new AbortController());
  review = null;
  trouble = "";
  keyForm.hidden = true;
  check.textContent = "Checking…";
  drawFound();
  try {
    const answer = await proofread(result.value, key.value.trim(), mine.signal);
    if (checking === mine) review = answer;
  } catch (error) {
    if (checking === mine) {
      trouble = (error as Error).message;
      if (trouble.includes("key")) keyForm.hidden = false;
    }
  }
  if (checking === mine) {
    checking = null;
    check.textContent = "Check with Gemini";
    drawFound();
  }
}

/** Notes describe the text that was sent, so they go as soon as it changes. */
function forgetReview() {
  checking?.abort();
  checking = null;
  review = null;
  trouble = "";
  check.textContent = "Check with Gemini";
}

function drawFound() {
  if (isImages()) return;
  // Newest answer first: the user just asked for it.
  $("found").replaceChildren(...noteGroups(), ...patternGroups);
}
let patternGroups: Node[] = [];

function updateText() {
  const text = source.value;
  const inspected = inspectText(text, !code.checked);
  const { marks } = inspected;
  if (inspected.text !== clean) forgetReview();
  clean = inspected.text;
  showOutput();
  $("clear").hidden = !text;
  $("example").hidden = !!text;
  drawHighlights(text, marks);
  if (!text.trim()) {
    showTotal(null);
    patternGroups = [el("p", { className: "empty" }, "Patterns found in your text are listed here.")];
    drawFound();
    return;
  }
  showTotal(marks.length);
  const groups = [...Map.groupBy(marks, (mark) => mark.name)].map(([name, same]) => markGroup(name, same.length, hitList(same, label, showMark)));
  if (!groups.length) groups.push(el("div", { className: "group" }, el("h3", {}, "Nothing to remove"), el("p", { className: "why" }, "This text has no leftovers, so nothing was taken out. AI detectors judge the wording, and that only changes when you change it.")));
  patternGroups = [...groups, ...(code.checked ? [] : styleGroups(clean))];
  drawFound();
}

// ---- Images

const mime = (name: string, data: Uint8Array) =>
  extension(name) === ".svg" ? "image/svg+xml" : data[0] === 0x89 ? "image/png" : data[0] === 0xff ? "image/jpeg" : "image/webp";

function size(bytes: number) {
  const [value, unit] = bytes < 1000 ? [bytes, "byte"] : bytes < 1e6 ? [bytes / 1000, "kilobyte"] : [bytes / 1e6, "megabyte"];
  return new Intl.NumberFormat("en", { style: "unit", unit, maximumSignificantDigits: 3 }).format(value);
}

async function save({ name, type, after }: Picture) {
  const newName = name.replace(/(\.[^.]+)?$/, "-clean$1");
  if (typeof unmarkApp === "undefined") {
    el("a", { href: after, download: newName }).click();
    return;
  }
  const reader = new FileReader();
  reader.onload = () => unmarkApp.save(newName, type, String(reader.result).split(",")[1]!);
  reader.readAsDataURL(await (await fetch(after)).blob());
}

function figure(picture: Picture, src: string, bytes: number, ...actions: Node[]) {
  return el(
    "li",
    {},
    // Shown through <img>, so scripts inside an SVG never run.
    el("img", { src, alt: "" }),
    el("div", {}, el("b", { title: picture.name }, picture.name), el("small", {}, size(bytes)), ...actions),
  );
}

function updateImages() {
  $("originals").replaceChildren(...pictures.map((p) => figure(p, p.before, p.sizes[0])));
  $("cleaned").replaceChildren(
    ...pictures.map((p) => {
      const button = el("button", { type: "button", ariaLabel: `Save ${p.name}` }, "Save");
      button.onclick = () => void save(p);
      return figure(p, p.after, p.sizes[1], button);
    }),
  );
  $("no-pictures").hidden = pictures.length > 0;
  $("clear").hidden = !pictures.length && !problems.length;
  saveAll.disabled = !pictures.length;
  const notes = problems.map((text) => el("p", { className: "empty" }, text));
  if (!pictures.length) {
    showTotal(null);
    $("found").replaceChildren(...(notes.length ? notes : [el("p", { className: "empty" }, "Metadata found in your images is listed here.")]));
    return;
  }
  showTotal(pictures.reduce((total, p) => total + sum(p.counts), 0));
  const totals: Counts = {};
  for (const { counts } of pictures) for (const name in counts) totals[name] = (totals[name] ?? 0) + counts[name]!;
  const groups = Object.entries(totals).map(([name, total]) => {
    const rows = pictures.filter((p) => p.counts[name]).map((p) => el("li", {}, el("div", {}, el("code", {}, p.name))));
    return markGroup(name, total, el("ul", { className: "hits" }, ...rows));
  });
  if (!groups.length) groups.push(el("div", {}, el("p", { className: "empty" }, "No metadata in these images.")));
  $("found").replaceChildren(...notes, ...groups);
}

function addPicture(name: string, data: Uint8Array) {
  try {
    const cleaned = cleanBytes(data, name)!;
    const type = mime(name, data);
    const url = (bytes: Uint8Array) => URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
    pictures.push({ name, type, before: url(data), after: url(cleaned.data), sizes: [data.length, cleaned.data.length], counts: cleaned.counts });
  } catch (error) {
    if (!(error instanceof MalformedImage)) throw error;
    problems.push(`${name} is damaged, so it was skipped. Try exporting it again.`);
  }
}

function clearImages() {
  for (const { before, after } of pictures) [before, after].forEach((url) => URL.revokeObjectURL(url));
  pictures = [];
  problems = [];
}

// ---- Both

function setMode(mode: "text" | "images") {
  main.dataset.mode = mode;
  document.querySelector<HTMLInputElement>(`[name=mode][value=${mode}]`)!.checked = true;
  mode === "text" ? updateText() : updateImages();
}

async function openFiles(files: Iterable<File>) {
  let text: { name: string; value: string } | null = null;
  problems = [];
  const before = pictures.length;
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer());
    const value = decodeText(data);
    const isSvg = extension(f.name) === ".svg" && value !== null;
    if (isSvg || (value === null && /^(\x89PNG|\xff\xd8\xff|RIFF....WEBP)/s.test(String.fromCharCode(...data.subarray(0, 12))))) {
      addPicture(f.name, data);
    } else if (value !== null) {
      text = { name: f.name, value };
    } else {
      problems.push(`${f.name} can’t be opened. Use a text file, PNG, JPEG, WebP or SVG.`);
    }
  }
  if (text) {
    source.value = text.value;
    accepted.clear();
    swapped.clear();
    code.checked = !PROSE_EXTENSIONS.has(extension(text.name));
  }
  setMode(text && pictures.length === before && !problems.length ? "text" : "images");
}

let timer = 0;
source.addEventListener("input", () => {
  // Short text updates at once; a long paste waits for a pause in typing.
  clearTimeout(timer);
  if (source.value.length < 20_000) updateText();
  else timer = setTimeout(updateText, 200);
});
source.addEventListener("scroll", () => (backdrop.scrollTop = source.scrollTop));
code.addEventListener("change", updateText);
$("example").onclick = () => {
  source.value = EXAMPLE;
  code.checked = false;
  updateText();
  // On a phone this would open the keyboard over the results.
  if (matchMedia("(pointer: fine)").matches) source.focus();
};
$("clear").onclick = () => {
  if (isImages()) {
    clearImages();
    updateImages();
    $("drop").focus();
  } else {
    source.value = "";
    accepted.clear();
    swapped.clear();
    updateText();
    source.focus();
  }
};
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(result.value);
    copy.textContent = "Copied";
  } catch {
    // Some browsers and app windows refuse the modern way but allow the old one.
    result.select();
    copy.textContent = document.execCommand("copy") ? "Copied" : "Selected, press Ctrl+C";
  }
  setTimeout(() => (copy.textContent = copyLabel), 2000);
};
check.onclick = runCheck;
keyForm.onsubmit = (event) => {
  event.preventDefault();
  void runCheck();
};
saveAll.onclick = () => pictures.forEach((picture) => void save(picture));
$("open").onclick = $("drop").onclick = () => file.click();
file.onchange = () => {
  void openFiles([...file.files!]);
  file.value = "";
};
for (const radio of document.querySelectorAll<HTMLInputElement>("[name=mode]")) {
  radio.addEventListener("change", () => setMode(radio.value as "text" | "images"));
}
const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
addEventListener("dragover", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  document.body.classList.add("dragging");
});
addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) document.body.classList.remove("dragging");
});
addEventListener("drop", (event) => {
  document.body.classList.remove("dragging");
  if (!hasFiles(event)) return;
  event.preventDefault();
  void openFiles([...event.dataTransfer!.files]);
});
addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])];
  if (!files.length) return;
  event.preventDefault();
  void openFiles(files);
});

setMode("text");
