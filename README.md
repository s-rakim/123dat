# unmark

Cleans AI leftovers out of your own text and images: invisible characters, broken citation codes, tracking links, credit lines and file metadata. The same tool in Python, TypeScript and Rust, with the same commands and the same results.

## Download

| For | File |
| --- | --- |
| Windows | [unmark-gui.exe](https://github.com/s-rakim/123dat/raw/downloads/unmark-gui.exe) |
| Android 10 and newer | [unmark.apk](https://github.com/s-rakim/123dat/raw/downloads/unmark.apk) |
| Any browser | [unmark-web.zip](https://github.com/s-rakim/123dat/raw/downloads/unmark-web.zip), unzip it and open `unmark.html` |
| Windows command line | [unmark.exe](https://github.com/s-rakim/123dat/raw/downloads/unmark.exe) |

This is [version 0.1.0](https://github.com/s-rakim/123dat/releases/tag/v0.1.0). Checksums are on the [downloads branch](https://github.com/s-rakim/123dat/tree/downloads). On Mac and Linux, use the web page, or [install](#install) the command-line tool.

## Use it

```bash
unmark notes/            # report what is there, change nothing
unmark -w notes/         # clean the files in place
unmark < in.md > out.md  # filter
unmark --style essay.md  # list words and habits that read as machine-written
```

By default it only reports, and it exits with 1 when it finds something, so it works as a CI check. `-w` overwrites files, so commit or back up first. In folders it skips hidden files, symlinks and build output such as `node_modules`.

## From AI draft to your own writing

[GUIDE.md](GUIDE.md) is the short guide the app follows: what it removes by itself, which phrases it offers a plainer wording for, and what only you can add. It is drawn from seven guides to the signs of AI writing.

## Use it in a browser

Unzip [unmark-web.zip](#download) and open `unmark.html` by double-clicking it. It is a single file and works offline. To build it yourself, run this and look in `typescript/dist`:

```bash
cd typescript && npm install
```

Paste text or drop images on the left. The middle lists what was found; click an entry to see it in your text. Many phrases come with a plainer wording, which goes in only when you pick it. The clean version is on the right, ready to copy or save.

**Check with Gemini** is optional and needs your own [Gemini API key](https://aistudio.google.com/apikey). Gemini reads the clean text and points out grammar and logic errors. It cannot rewrite anything:

- A note counts only if it quotes your text word for word. Anything else is thrown away.
- A grammar fix must be about as short as the passage it corrects, and goes in only when you press **Use fix**.
- Logic errors are pointed out without a fix.

The check sends your text to Google. On a free key, Google may use it to improve its products and people may read it. Without the check, nothing leaves the page.

## Windows app

- [unmark-gui.exe](#download) is the page above in its own window.
- [unmark.exe](#download) is the command-line tool.

Neither needs installing. They are not signed, so Windows may warn you the first time: choose **More info**, then **Run anyway**.

GitHub also builds both after every push, under **Actions**. To build the app yourself, run `npm install` in `typescript`, then `cargo build --release` in `desktop`.

## Android app

[unmark.apk](#download) is the same page as an app, for Android 10 and newer. Open it on the phone and allow the install when Android asks. Clean photos are saved to `Pictures/unmark`.

Releases are signed with one fixed key, so a new version installs over the old one. Its SHA-256 fingerprint is `a5569d52ae25882846f9cf1331569fd82a38ec444cabc5850542e50a4a147f30`. Test builds under **Actions** use a throwaway key: uninstall those before you install a release.

## Install

Pick one.

```bash
pip install ./python
```

```bash
cd typescript && npm install && npm link
```

```bash
cargo install --path rust
```

The TypeScript version needs Node 22.18 or newer, the Python version 3.10 or newer.

## What it removes

| Report name | What it is |
| --- | --- |
| `invisible` | Zero-width characters, soft hyphens, text direction marks, data hidden in tag characters or variation selectors |
| `odd-space` | Narrow, thin and non-breaking spaces, replaced with a normal space |
| `chatgpt-citation` | `:contentReference[oaicite:0]`, `turn0search0`, `【4†source】`, `oai_citation` links |
| `chatgpt-block` | The `:::writing{…}` wrapper around a pasted answer |
| `gemini-citation`, `grok-citation`, `perplexity-citation`, `claude-tag` | `[cite: 1]`, `[span_1](start_span)`, `<grok-card>`, `[web:1]`, `<antArtifact>` and similar |
| `tracking-link` | `utm_source=chatgpt.com` and the same for other chatbots. The rest of the link stays |
| `ai-credit-line` | "Generated with ..." lines and `Co-Authored-By` lines that use an AI tool's address. Human co-authors stay |
| `exif`, `xmp`, `iptc`, `c2pa`, `comment`, `text-chunk`, `timestamp`, `app-data`, `trailing-data`, `svg-metadata` | Metadata in PNG, JPEG, WebP and SVG |

It leaves alone what only looks suspicious: joiners inside emoji, Persian and Hindi words, line breaks in Thai, direction marks in Arabic and Hebrew, French spacing, and anything inside Markdown code.

In source code only the invisible characters and odd spaces are cleaned, because code may mention the other marks on purpose. `--prose` applies every rule to every text file.

### Images

Pixels are never touched or re-compressed. All metadata goes, including camera details, location and any copyright notice you added yourself. Two things stay: the colour profile, and the rotation flag that keeps phone photos upright. HDR gain maps in JPEGs are removed, so those photos display as standard range.

## What it does not remove

- **Watermarks in the word choice**, such as the ones OpenAI and Anthropic put in generated text. There is no character to delete; the pattern is the wording itself.
- **Watermarks in the pixels or sound**, such as SynthID.
- **Style.** `--style` points at words and habits and offers a plainer wording for many. Nothing is swapped unless you do it. `--style-all` adds ordinary words that only stand out in large numbers. [SIGNS.md](SIGNS.md) lists every sign, where it comes from, and the ones only a reader can catch.

Those first two exist so that people can tell what was generated, and this tool does not try to defeat them. A clean report means no leftovers were found. The wording stays exactly as it was, so an AI detector will judge the text the same as before, and it does not change any duty you have to disclose AI use.

PDF, Word, audio and video files are skipped.

## Git

To clean every commit message as you write it, save this as `.git/hooks/commit-msg` and make it executable:

```sh
#!/bin/sh
exec unmark -w -- "$1"
```

To clean messages that are already committed on the current branch:

```bash
git filter-branch --msg-filter unmark HEAD
```

This rewrites history: every commit gets a new ID, and a pushed branch needs a force push. Do it only on branches nobody else is using.

## Use it as a library

```python
from unmark import clean_text, clean_bytes
text, counts = clean_text("Blue :contentReference[oaicite:0]{index=0}.")
```

```ts
import { cleanText, cleanBytes } from "unmark";
const { text, counts } = cleanText("Blue :contentReference[oaicite:0]{index=0}.");
```

```rust
let (text, counts) = unmark::clean_text("Blue :contentReference[oaicite:0]{index=0}.", true);
```

## Add a rule

Patterns live in `rules.json`: `inline` and `lines` are removed, `style` is only pointed out. For a new word, add it to a `words` list, and to `swaps` if there is a plainer one (an empty swap means: leave it out). Add an example to `testdata/cases.json` or `testdata/signs.json`, and run:

```bash
python3 scripts/check.py
```

That copies the rules into the three packages, runs all the tests, and compares the three programs on 6,000 random files. It needs `pytest`, Node and Cargo.

GitHub runs the same checks on Linux, macOS and Windows after every push, uses the page in Chrome, and keeps the screenshots with each run under **Actions**.

Patterns have to mean the same in three regex engines, so avoid `\b`, `\w`, `\d`, `\s`, `.`, lookaheads and lookbehinds. `keep` is the number of the group to leave in place of the match.

## Publish a version

Open **Actions**, choose **Release**, then **Run workflow**, and type the version number. GitHub builds the apps, signs the Android one and attaches everything to that release, making the release if it does not exist yet.

The signing key comes from two repository secrets, `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`. Keep your own copy of the key: without it, nobody can update an installed app.
