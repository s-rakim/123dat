/** Text cleaning: invisible characters, chatbot leftovers and AI credit lines. */

import data from "./rules.json" with { type: "json" };

export type Counts = Record<string, number>;

/** One thing that was removed, located in the text as it was given. */
export interface Mark {
  name: string;
  /** The original text of the mark, including any part of it that was kept. */
  text: string;
  /** The [start, end) offsets that were removed. */
  ranges: [number, number][];
}

/** Text plus, for each of its UTF-16 units, the offset it had in the original. */
interface Tracked {
  text: string;
  at: number[];
}

export interface StyleHit {
  line: number;
  name: string;
  text: string;
  /** An ordinary word or mark; only a crowd of them says anything. */
  weak: boolean;
  /** Offset in the text. */
  start: number;
  /** A plainer wording, "" to leave the phrase out, or null when only the writer can fix it. */
  swap: string | null;
}

interface RuleData {
  name: string;
  pattern?: string;
  words?: string[];
  keep?: number;
  until?: string;
  ignoreCase?: boolean;
  weak?: boolean;
}

interface Rule {
  name: string;
  regex: RegExp;
  keep: number;
  until: string;
  weak: boolean;
}

function toRegex({ pattern, words, ignoreCase }: RuleData, flags: string): RegExp {
  if (!words) return new RegExp(pattern!, flags + (ignoreCase ? "i" : ""));
  const any = words.join("|").replaceAll("'", "['’]");
  return new RegExp(`(?:^|[^A-Za-z0-9-])(${any})(?:[^A-Za-z0-9-]|$)`, flags + "i");
}

const compile = (rules: RuleData[], flags: string): Rule[] =>
  rules.map((r) => ({
    name: r.name,
    regex: toRegex(r, flags),
    keep: r.keep ?? 0,
    until: r.until ?? "",
    weak: r.weak ?? false,
  }));

const INLINE = compile(data.inline, "dgu");
const LINES = compile(data.lines, "u");
const STYLE = compile(data.style, "dgu");

/** Why each kind of style hit is worth a look, and what to do about it. */
export const STYLE_NOTES: ReadonlyMap<string, { why: string; fix: string }> = new Map(data.style.map((r) => [r.name, r]));

const SWAPS: ReadonlyMap<string, string> = new Map(Object.entries(data.swaps));

function findSwap(phrase: string): string | null {
  if (/ [A-Z]/.test(phrase)) return null; // Most likely a name or a title.
  phrase = phrase.toLowerCase();
  return SWAPS.get(phrase) ?? SWAPS.get(phrase.replaceAll("’", "'")) ?? null;
}

export const PROSE_EXTENSIONS: ReadonlySet<string> = new Set(data.proseExtensions);

const FLAG = 0x1f3f4;
const ZWSP = 0x200b;
const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const BOM = 0xfeff;

type Range = readonly [number, number];
const within = (c: number, ...ranges: Range[]) => ranges.some(([lo, hi]) => c >= lo && c <= hi);

const EMOJI_SINGLES = new Set([0xa9, 0xae, 0x203c, 0x2049, 0x2122, 0x2139, 0x3030, 0x303d, 0x3297, 0x3299]);
const HIDDEN_SINGLES = new Set([0x00ad, 0x180e, 0x3164, 0xffa0, BOM, 0x17b4, 0x17b5]);

const isEmoji = (c: number) => within(c, [0x1f000, 0x1faff], [0x2190, 0x2bff]) || EMOJI_SINGLES.has(c);
const isDigit = (c: number) => c >= 0x30 && c <= 0x39;
const isCjk = (c: number) => within(c, [0x3400, 0x9fff], [0xf900, 0xfaff], [0x20000, 0x323af]);
const isRtl = (c: number) =>
  within(c, [0x0590, 0x08ff], [0xfb1d, 0xfdff], [0xfe70, 0xfefc], [0x10800, 0x10fff], [0x1e800, 0x1efff]);

/** Scripts where a zero-width (non-)joiner changes how a word is written. */
const usesJoiners = (c: number) => within(c, [0x0600, 0x109f], [0x1780, 0x18af], [0xfb50, 0xfdff], [0xfe70, 0xfefc]);

/** Thai, Lao, Myanmar and Khmer mark line breaks with a zero-width space. */
const breaksWithoutSpaces = (c: number) => within(c, [0x0e00, 0x0eff], [0x1000, 0x109f], [0x1780, 0x17ff]);

const takesVariants = (c: number) =>
  isCjk(c) ||
  within(c, [0x1000, 0x109f], [0x2200, 0x22ff], [0x2a00, 0x2aff], [0x3000, 0x303f], [0xa840, 0xa87f], [0xff01, 0xff60]);

/** True when c is an invisible character with no job to do where it stands. */
function isHidden(c: number, out: number[], following: number, rtl: boolean): boolean {
  const prev = out.at(-1) ?? 0;
  if (c === ZWJ) {
    const base = prev === 0xfe0f ? (out.at(-2) ?? prev) : prev;
    return !(usesJoiners(prev) || (isEmoji(base) && isEmoji(following)));
  }
  if (c === ZWNJ) return !usesJoiners(prev);
  if (c === ZWSP) return !breaksWithoutSpaces(prev);
  if (c === 0xfe0e || c === 0xfe0f) return !(isEmoji(prev) || isDigit(prev) || prev === 0x23 || prev === 0x2a);
  if (c >= 0xfe00 && c <= 0xfe02) return !takesVariants(prev);
  if (c >= 0xe0100 && c <= 0xe01ef) return !isCjk(prev);
  if (c === 0x061c || c === 0x200e || c === 0x200f || within(c, [0x202a, 0x202e], [0x2066, 0x2069])) return !rtl;
  if (c === 0x034f) return !(prev >= 0x0590 && prev <= 0x05ff);
  return (
    HIDDEN_SINGLES.has(c) ||
    within(c, [0x2060, 0x2065], [0x206a, 0x206f], [0xfe03, 0xfe0d], [0xfff9, 0xfffb], [0xe0000, 0xe007f])
  );
}

function isOddSpace(c: number, out: number[], following: number): boolean {
  if (c === 0x00a0 || c === 0x202f || c === 0x2009) {
    const prev = out.at(-1) ?? 0;
    // Thousands separators and French punctuation use these on purpose.
    const proper =
      (isDigit(prev) && isDigit(following)) || prev === 0xab || [0x3b, 0x3a, 0x21, 0x3f, 0xbb].includes(following);
    return !proper;
  }
  return c === 0x205f || (c >= 0x2000 && c <= 0x200a);
}

/** End of a regional flag emoji (black flag + tag letters), or 0 if this is not one. */
function flagEnd(cps: number[], start: number): number {
  let i = start + 1;
  while (i < cps.length && within(cps[i]!, [0xe0030, 0xe0039], [0xe0061, 0xe007a])) i++;
  const letters = i - start - 1;
  return letters >= 3 && letters <= 6 && cps[i] === 0xe007f ? i + 1 : 0;
}

const slice = (t: Tracked, start: number, end?: number): Tracked => ({
  text: t.text.slice(start, end),
  at: t.at.slice(start, end),
});

/** Notes that t.text[start, end) is going away, except for the part from keepStart to keepEnd. */
function addMark(marks: Mark[], source: string, name: string, t: Tracked, start: number, end: number, keep?: [number, number]) {
  const [keepStart, keepEnd] = keep ?? [end, end];
  const original = (from: number, to: number): [number, number] => [t.at[from]!, t.at[to - 1]! + 1];
  const [first, last] = original(start, end);
  const ranges: [number, number][] = [];
  if (keepStart > start) ranges.push(original(start, keepStart));
  if (end > keepEnd) ranges.push(original(keepEnd, end));
  marks.push({ name, text: source.slice(first, last), ranges });
}

function cleanCharacters(input: Tracked, source: string, marks: Mark[]): Tracked {
  if (/^[\x00-\x7f]*$/.test(input.text)) return input;
  const cps = Array.from(input.text, (ch) => ch.codePointAt(0)!);
  const rtl = cps.some(isRtl);
  const out: number[] = [];
  const at: number[] = [];
  let unit = 0;
  const keep = (c: number, width: number) => {
    out.push(c);
    for (let k = 0; k < width; k++) at.push(input.at[unit + k]!);
  };
  let flag = 0;
  for (let i = 0; i < cps.length; i++) {
    const c = cps[i]!;
    const width = c > 0xffff ? 2 : 1;
    const following = cps[i + 1] ?? 0;
    if (c === FLAG) flag = flagEnd(cps, i);
    if (i < flag || c < 0x80 || (c === BOM && i === 0)) {
      keep(c, width);
    } else if (isHidden(c, out, following, rtl)) {
      addMark(marks, source, "invisible", input, unit, unit + width);
    } else if (isOddSpace(c, out, following)) {
      addMark(marks, source, "odd-space", input, unit, unit + width);
      keep(0x20, width);
    } else {
      keep(c, width);
    }
    unit += width;
  }
  return { text: out.map((c) => String.fromCodePoint(c)).join(""), at };
}

function backticks(s: string, i: number): number {
  let n = 0;
  while (s[i + n] === "`") n++;
  return n;
}

const isBlank = (line: string) => /^[ \t\r]*$/.test(line);
const dropCr = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line);

/** Tracks ``` fences line by line, telling the line that opens one from the rest. */
function fenceTracker(): (body: string) => "opens" | "inside" | "" {
  let open = 0;
  return (body) => {
    const s = body.replace(/^[ \t>]+/, "");
    const ticks = backticks(s, 0);
    const rest = s.slice(ticks);
    if (open) {
      if (ticks >= open && isBlank(rest)) open = 0;
      return "inside";
    }
    if (ticks >= 3 && !rest.includes("`")) {
      open = ticks;
      return "opens";
    }
    return "";
  };
}

/** Split a line around `inline code`. Odd entries are code, even entries are text. */
function splitCode(line: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  let i = 0;
  while (i < line.length) {
    const n = backticks(line, i);
    if (!n) {
      i++;
      continue;
    }
    let j = i + n;
    while (j < line.length) {
      const m = backticks(line, j);
      if (m === n) break;
      j += m || 1;
    }
    if (j >= line.length) {
      i += n;
      continue;
    }
    pieces.push(line.slice(start, i), line.slice(i, j + n));
    start = i = j + n;
  }
  pieces.push(line.slice(start));
  return pieces;
}

function applyInline(piece: Tracked, source: string, marks: Mark[]): Tracked {
  for (const { name, regex, keep } of INLINE) {
    const next: Tracked = { text: "", at: [] };
    let pos = 0;
    const take = (start: number, end: number) => {
      next.text += piece.text.slice(start, end);
      for (let k = start; k < end; k++) next.at.push(piece.at[k]!);
    };
    for (const m of piece.text.matchAll(regex)) {
      const end = m.index + m[0].length;
      const kept = keep ? m.indices?.[keep] : undefined;
      addMark(marks, source, name, piece, m.index, end, kept);
      take(pos, m.index);
      if (kept) take(...kept);
      pos = end;
    }
    if (pos) {
      take(pos, piece.text.length);
      piece = next;
    }
  }
  return piece;
}

function cleanProse(input: Tracked, source: string, marks: Mark[]): Tracked {
  /** Finished lines, each with the original offset of the newline after it. */
  const out: (Tracked & { newline: number })[] = [];
  const inFence = fenceTracker();
  const lastIsBlank = () => !out.length || isBlank(out.at(-1)!.text);
  const trimBlank = () => {
    while (out.length && isBlank(out.at(-1)!.text)) out.pop();
  };
  let skipBlank = false;
  let tailDropped = false;
  let until = ""; // The closing line of a block whose opening line was dropped.
  let pos = 0;
  for (const text of input.text.split("\n")) {
    const line = slice(input, pos, pos + text.length);
    const newline = input.at[pos + text.length] ?? -1;
    pos += text.length + 1;
    const body = dropCr(text);
    if (inFence(body)) {
      skipBlank = tailDropped = false;
      out.push({ ...line, newline });
      continue;
    }
    const credit = LINES.find((r) => r.regex.test(body));
    const closes = until && body.replace(/^[ \t\r]+|[ \t\r]+$/g, "") === until;
    if (credit || closes) {
      if (credit) addMark(marks, source, credit.name, line, 0, body.length);
      until = credit?.until ?? "";
      tailDropped = true;
      skipBlank = lastIsBlank();
      continue;
    }
    if (isBlank(body)) {
      if (skipBlank) continue;
    } else {
      skipBlank = tailDropped = false;
    }
    let start = 0;
    const pieces = splitCode(text).map((piece, i) => {
      const part = slice(line, start, (start += piece.length));
      return i % 2 ? part : applyInline(part, source, marks);
    });
    out.push({ text: pieces.map((p) => p.text).join(""), at: pieces.flatMap((p) => p.at), newline });
  }

  if (tailDropped) {
    trimBlank();
    // A footer's divider goes with it; a "---" heading underline stays.
    if (out.length && dropCr(out.at(-1)!.text) === "---" && (out.length === 1 || isBlank(out.at(-2)!.text))) {
      out.pop();
      trimBlank();
    }
    if (out.length && input.text.endsWith("\n")) out.push({ text: "", at: [], newline: -1 });
  }
  const at: number[] = [];
  out.forEach((line, i) => {
    for (const offset of line.at) at.push(offset);
    if (i < out.length - 1) at.push(line.newline);
  });
  return { text: out.map((line) => line.text).join("\n"), at };
}

/**
 * Clean text and say where every mark was.
 *
 * With prose = false only invisible characters and odd spaces are touched,
 * which is what you want for source code.
 */
export function inspectText(source: string, prose = true): { text: string; marks: Mark[] } {
  const marks: Mark[] = [];
  let current: Tracked = { text: source, at: Array.from({ length: source.length }, (_, i) => i) };
  // Removing one mark can expose another, so repeat until a pass finds nothing.
  for (let found = -1; marks.length !== found; ) {
    found = marks.length;
    current = cleanCharacters(current, source, marks);
    if (prose) current = cleanProse(current, source, marks);
  }
  return { text: current.text, marks };
}

/** Return the cleaned text and how many of each mark were removed. */
export function cleanText(source: string, prose = true): { text: string; counts: Counts } {
  const { text, marks } = inspectText(source, prose);
  const counts: Counts = {};
  for (const { name } of marks) counts[name] = (counts[name] ?? 0) + 1;
  return { text, counts };
}

/** List words and habits that read as machine-written. Nothing is changed. */
export function findStyle(text: string): StyleHit[] {
  const hits: StyleHit[] = [];
  const inFence = fenceTracker();
  let offset = 0;
  text.split("\n").forEach((line, index) => {
    let start = offset;
    offset += line.length + 1;
    if (inFence(dropCr(line)) === "inside") return;
    splitCode(line).forEach((piece, i) => {
      if (i % 2 === 0) {
        for (const { from, to, rule } of styleSpans(piece)) {
          const phrase = piece.slice(from, to);
          hits.push({ line: index + 1, name: rule.name, text: phrase, weak: rule.weak, start: start + from, swap: findSwap(phrase) });
        }
      }
      start += piece.length;
    });
  });
  return hits;
}

function styleSpans(piece: string): { from: number; to: number; rule: Rule }[] {
  const found: { from: number; to: number; rule: Rule }[] = [];
  for (const rule of STYLE) {
    rule.regex.lastIndex = 0;
    for (let m; (m = rule.regex.exec(piece)); ) {
      const [from, to] = m.indices![1]!;
      found.push({ from, to, rule });
      rule.regex.lastIndex = to;
    }
  }
  // Where hits overlap, the longest one from the earliest start says it all.
  found.sort((a, b) => a.from - b.from || b.to - a.to);
  let last = 0;
  return found.filter(({ from, to }) => {
    if (from < last) return false;
    last = to;
    return true;
  });
}

/** A change of wording: text[start, end) becomes `to`. */
export interface Edit {
  start: number;
  end: number;
  to: string;
}

/**
 * Put the plainer wording of the given hits into the text, mending capitals,
 * commas and "a" or "an" around them. The edits come back in reading order.
 */
export function applySwaps(text: string, hits: StyleHit[]): { text: string; edits: Edit[] } {
  const edits: Edit[] = [];
  // From the back, so that offsets stay valid and an article sees the new word after it.
  for (const hit of hits.filter((h) => h.swap !== null).sort((a, b) => b.start - a.start)) {
    const edit = swapEdit(text, hit);
    text = text.slice(0, edit.start) + edit.to + text.slice(edit.end);
    edits.unshift(edit);
  }
  return { text, edits };
}

function swapEdit(text: string, hit: StyleHit): Edit {
  let start = hit.start;
  let end = start + hit.text.length;
  let to = hit.swap!;
  const isCapital = /^\p{Lu}/u.test(hit.text);
  if (!to && isCapital && /[.!?]/.test(text.charAt(end))) {
    // The phrase was a sentence of its own, so its full stop and one space go too.
    return { start: text[start - 1] === " " ? start - 1 : start, end: end + 1, to };
  }
  if (to === "" || to === "but") {
    const pause = /[,:]/.test(text.charAt(end));
    if (pause) end++;
    // Between commas, or after the last comma, that comma goes as well.
    if (!to && text.slice(start - 2, start) === ", " && (pause || /[.!?;]/.test(text.charAt(end)))) start -= 2;
    else if (!to && text[end] === " ") end++;
    else if (!to && text[start - 1] === " ") start--;
  }
  if (isCapital) {
    if (!to) to = text.charAt(end++);
    to = to.charAt(0).toUpperCase() + to.slice(1);
  }
  const article = /(?:^|[^A-Za-z])([Aa])(n?) $/.exec(text.slice(0, start));
  const next = to || text.slice(end);
  if (article && /^[A-Za-z]/.test(next) && !!article[2] !== startsWithVowelSound(next)) {
    const from = start - (article[2] ? 2 : 1);
    to = (article[2] ? "" : "n") + " " + to;
    start = from;
  }
  return { start, end, to };
}

const startsWithVowelSound = (word: string) =>
  /^(?:[aeiou]|hour|honest|honou?r|heir)/i.test(word) && !/^(?:uni|use|usu|eu|once|one(?![a-z]))/i.test(word);
