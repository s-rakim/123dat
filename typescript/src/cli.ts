#!/usr/bin/env node
import { lstatSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { cleanBytes, decodeText, findStyle, MalformedImage, type Counts } from "./index.ts";

const USAGE = `\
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
`;
const SKIP_DIRS = new Set(["node_modules", "target", "dist", "build", "venv", "__pycache__"]);

const print = (line: string) => process.stdout.write(line + "\n");
const note = (message: string) => process.stderr.write(`unmark: ${message}\n`);

/** Files under a folder, sorted, without hidden files, symlinks or build output. */
function* walk(folder: string): Generator<string> {
  for (const name of readdirSync(folder).sort()) {
    if (name.startsWith(".")) continue;
    const path = folder.replace(/\/+$/, "") + "/" + name;
    const info = lstatSync(path);
    if (info.isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(path);
    } else if (info.isFile()) {
      yield path;
    }
  }
}

const summary = (counts: Counts) =>
  Object.keys(counts)
    .sort()
    .map((name) => `${counts[name]} ${name}`)
    .join(", ");

const advice = (swap: string | null) => (swap === null ? "" : swap ? ` -> "${swap}"` : " -> leave it out");

function reason(error: unknown): string {
  if (error instanceof MalformedImage) return `left alone, ${error.message}`;
  if (error instanceof Error && "code" in error) return String(error.code);
  throw error;
}

function filterStdin(prose: boolean): number {
  try {
    const result = cleanBytes(readFileSync(0), "", prose);
    if (result) {
      process.stdout.write(result.data);
      return 0;
    }
    note("stdin: unsupported file type");
  } catch (error) {
    if (!(error instanceof MalformedImage)) throw error;
    note(`stdin: ${error.message}`);
  }
  return 2;
}

function main(args: string[]): number {
  let write = false;
  let prose = false;
  let style = false;
  let styleAll = false;
  const paths: string[] = [];
  for (const [i, arg] of args.entries()) {
    if (arg === "--") {
      paths.push(...args.slice(i + 1));
      break;
    }
    if (arg === "-w" || arg === "--write") write = true;
    else if (arg === "--prose") prose = true;
    else if (arg === "--style") style = true;
    else if (arg === "--style-all") style = styleAll = true;
    else if (arg === "-h" || arg === "--help") {
      process.stdout.write(USAGE);
      return 0;
    } else if (arg.startsWith("-") && arg !== "-") {
      note(`unknown option ${arg}`);
      return 2;
    } else paths.push(arg);
  }

  if (!paths.length || (paths.length === 1 && paths[0] === "-")) return filterStdin(prose);

  let checked = 0;
  let marked = 0;
  let skipped = 0;
  let failed = false;
  for (const given of paths) {
    const info = statSync(given, { throwIfNoEntry: false });
    if (!info?.isFile() && !info?.isDirectory()) {
      note(`${given}: no such file`);
      failed = true;
      continue;
    }
    for (const path of info.isDirectory() ? walk(given) : [given]) {
      let result;
      try {
        const data = readFileSync(path);
        result = cleanBytes(data, path, prose);
        if (!result) {
          skipped++;
          if (info.isFile()) note(`${path}: skipped, unsupported file type`);
          continue;
        }
        if (write && !data.equals(result.data)) writeFileSync(path, result.data);
      } catch (error) {
        note(`${path}: ${reason(error)}`);
        failed = true;
        continue;
      }
      checked++;
      if (Object.keys(result.counts).length) {
        marked++;
        print(`${path}: ${summary(result.counts)}`);
      }
      if (style) {
        for (const hit of findStyle(decodeText(result.data) ?? "")) {
          if (styleAll || !hit.weak) print(`${path}:${hit.line}: ${hit.name}: "${hit.text}"${advice(hit.swap)}`);
        }
      }
    }
  }

  let line = `${checked} checked, ${marked} ${write ? "cleaned" : "with marks"}`;
  if (skipped) line += `, ${skipped} skipped`;
  if (marked && !write) line += "; nothing changed, use -w to clean";
  note(line);
  return failed ? 2 : marked && !write ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
