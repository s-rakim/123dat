// Bundles the GUI into one file, dist/unmark.html, that opens straight from disk.
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const here = (path) => new URL(path, import.meta.url);
const { outputFiles } = await build({
  entryPoints: [here("app.ts").pathname.replace(/^\/(\w:)/, "$1")],
  bundle: true,
  minify: true,
  write: false,
  target: ["chrome123", "firefox120", "safari17.5"],
});
const page = readFileSync(here("index.html"), "utf8")
  .replace("/* style.css */", () => "\n" + readFileSync(here("style.css"), "utf8"))
  .replace("/* app.js */", () => outputFiles[0].text);
mkdirSync(here("../dist"), { recursive: true });
writeFileSync(here("../dist/unmark.html"), page);
console.log(`dist/unmark.html, ${Math.round(page.length / 1024)} KB`);
