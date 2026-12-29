use std::io::{self, Read, Write};
use std::path::Path;
use std::process::ExitCode;
use std::{env, fs};

use unmark::{Counts, clean_bytes, decode_text, find_style};

const USAGE: &str = "\
usage: unmark [options] [path ...]

Finds leftover AI marks and metadata in text files and images. Reports only,
unless -w is given. With no path, or \"-\", cleans stdin to stdout.

  -w, --write   change the files in place
  --prose       treat every text file as prose, source code included
  --style       also list words and habits that read as machine-written
                (never changed), with a plainer wording where there is one
  --style-all   the same, with ordinary words that only matter in numbers
  -h, --help    show this help

Exit status: 0 nothing found or everything cleaned, 1 marks found, 2 error.
";
const SKIP_DIRS: [&str; 6] = ["node_modules", "target", "dist", "build", "venv", "__pycache__"];

#[derive(Default)]
struct Options {
    write: bool,
    prose: bool,
    style: bool,
    style_all: bool,
}

#[derive(Default)]
struct Tally {
    checked: usize,
    marked: usize,
    skipped: usize,
    failed: bool,
}

fn note(message: impl std::fmt::Display) {
    eprintln!("unmark: {message}");
}

/// Files under a folder, sorted, without hidden files, symlinks or build output.
fn walk(folder: &str, files: &mut Vec<String>) -> io::Result<()> {
    let mut entries = fs::read_dir(folder)?.collect::<io::Result<Vec<_>>>()?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let name = entry.file_name().to_string_lossy().into_owned();
        let kind = entry.file_type()?;
        let path = format!("{}/{name}", folder.trim_end_matches('/'));
        if name.starts_with('.') {
            continue;
        }
        if kind.is_dir() {
            if !SKIP_DIRS.contains(&name.as_str()) {
                walk(&path, files)?;
            }
        } else if kind.is_file() {
            files.push(path);
        }
    }
    Ok(())
}

fn summary(counts: &Counts) -> String {
    counts.iter().map(|(name, n)| format!("{n} {name}")).collect::<Vec<_>>().join(", ")
}

fn process(path: &str, named: bool, options: &Options, tally: &mut Tally) -> io::Result<()> {
    let data = fs::read(path)?;
    let (cleaned, counts) = match clean_bytes(&data, path, options.prose) {
        Ok(Some(result)) => result,
        Ok(None) => {
            tally.skipped += 1;
            if named {
                note(format_args!("{path}: skipped, unsupported file type"));
            }
            return Ok(());
        }
        Err(e) => {
            note(format_args!("{path}: left alone, {e}"));
            tally.failed = true;
            return Ok(());
        }
    };
    if options.write && cleaned != data {
        fs::write(path, &cleaned)?;
    }
    tally.checked += 1;
    let mut out = io::stdout().lock();
    if !counts.is_empty() {
        tally.marked += 1;
        writeln!(out, "{path}: {}", summary(&counts))?;
    }
    if options.style {
        for hit in find_style(decode_text(&cleaned).unwrap_or_default()) {
            if options.style_all || !hit.weak {
                let advice = match hit.swap {
                    None => String::new(),
                    Some("") => " -> leave it out".to_owned(),
                    Some(swap) => format!(" -> \"{swap}\""),
                };
                writeln!(out, "{path}:{}: {}: \"{}\"{advice}", hit.line, hit.name, hit.text)?;
            }
        }
    }
    Ok(())
}

fn filter_stdin(prose: bool) -> io::Result<u8> {
    let mut data = Vec::new();
    io::stdin().read_to_end(&mut data)?;
    match clean_bytes(&data, "", prose) {
        Ok(Some((cleaned, _))) => {
            io::stdout().write_all(&cleaned)?;
            return Ok(0);
        }
        Ok(None) => note("stdin: unsupported file type"),
        Err(e) => note(format_args!("stdin: {e}")),
    }
    Ok(2)
}

fn run(args: Vec<String>) -> io::Result<u8> {
    let mut options = Options::default();
    let mut paths = Vec::new();
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--" => paths.extend(args.by_ref()),
            "-w" | "--write" => options.write = true,
            "--prose" => options.prose = true,
            "--style" => options.style = true,
            "--style-all" => (options.style, options.style_all) = (true, true),
            "-h" | "--help" => {
                print!("{USAGE}");
                return Ok(0);
            }
            a if a.starts_with('-') && a != "-" => {
                note(format_args!("unknown option {a}"));
                return Ok(2);
            }
            _ => paths.push(arg),
        }
    }

    if paths.is_empty() || paths == ["-"] {
        return filter_stdin(options.prose);
    }

    let mut tally = Tally::default();
    for given in &paths {
        let is_dir = Path::new(given).is_dir();
        let mut files = Vec::new();
        if is_dir {
            if let Err(e) = walk(given, &mut files) {
                note(format_args!("{given}: {e}"));
                tally.failed = true;
            }
        } else if Path::new(given).is_file() {
            files.push(given.clone());
        } else {
            note(format_args!("{given}: no such file"));
            tally.failed = true;
        }
        for path in &files {
            if let Err(e) = process(path, !is_dir, &options, &mut tally) {
                note(format_args!("{path}: {e}"));
                tally.failed = true;
            }
        }
    }

    let verb = if options.write { "cleaned" } else { "with marks" };
    let mut line = format!("{} checked, {} {verb}", tally.checked, tally.marked);
    if tally.skipped > 0 {
        line += &format!(", {} skipped", tally.skipped);
    }
    let pending = tally.marked > 0 && !options.write;
    if pending {
        line += "; nothing changed, use -w to clean";
    }
    note(line);
    Ok(if tally.failed { 2 } else { pending.into() })
}

fn main() -> ExitCode {
    match run(env::args().skip(1).collect()) {
        Ok(code) => code.into(),
        Err(e) => {
            note(e);
            2.into()
        }
    }
}
