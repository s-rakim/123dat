use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde::Deserialize;
use unmark::{Counts, clean_bytes, clean_text, extension, find_style};

#[derive(Deserialize)]
struct Case {
    name: String,
    r#in: String,
    out: String,
    prose: Option<bool>,
    counts: Counts,
}

fn testdata(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../testdata").join(path)
}

#[test]
fn text() {
    let cases: Vec<Case> = serde_json::from_slice(&fs::read(testdata("cases.json")).unwrap()).unwrap();
    for case in cases {
        let prose = case.prose.unwrap_or(true);
        assert_eq!(clean_text(&case.r#in, prose), (case.out.clone(), case.counts), "{}", case.name);
        assert_eq!(clean_text(&case.out, prose), (case.out, Counts::new()), "cleaning twice: {}", case.name);
    }
}

#[test]
fn images() {
    let images: std::collections::BTreeMap<String, Counts> =
        serde_json::from_slice(&fs::read(testdata("images/counts.json")).unwrap()).unwrap();
    for (name, counts) in images {
        let dirty = fs::read(testdata("images").join(&name)).unwrap();
        let expected = fs::read(testdata("images").join(name.replace(".in.", ".out."))).unwrap();
        assert_eq!(clean_bytes(&dirty, &name, false), Ok(Some((expected.clone(), counts))), "{name}");
        assert_eq!(clean_bytes(&expected, &name, false), Ok(Some((expected.clone(), Counts::new()))), "twice: {name}");
        if !name.ends_with(".svg") {
            for size in 12..expected.len() {
                assert!(clean_bytes(&expected[..size], &name, false).is_err(), "{name} cut to {size}");
            }
        }
    }
}

#[test]
fn unsupported_files() {
    assert_eq!(clean_bytes(b"\0\x01\x02", "a.bin", false), Ok(None));
    assert_eq!(clean_bytes(b"\xff\xfe\xfd", "a.txt", false), Ok(None));
}

#[test]
fn extensions() {
    let names = ["a/b.MD", "a.d/README", ".env", "x.tar.gz", "a.b\\c"];
    assert_eq!(names.map(extension), [".md", "", ".env", ".gz", ""]);
}

#[derive(Deserialize)]
struct StyleCase {
    r#in: String,
    hits: Vec<(usize, String, String, bool, Option<String>)>,
}

#[test]
fn style() {
    let cases: Vec<StyleCase> = serde_json::from_slice(&fs::read(testdata("style.json")).unwrap()).unwrap();
    for case in cases {
        let hits: Vec<_> = find_style(&case.r#in)
            .into_iter()
            .map(|h| (h.line, h.name, h.text, h.weak, h.swap.map(str::to_owned)))
            .collect();
        assert_eq!(hits, case.hits);
    }
}

#[derive(Deserialize)]
struct Leftover {
    r#in: String,
    out: String,
}

#[derive(Deserialize)]
struct Signs {
    flagged: std::collections::BTreeMap<String, Vec<String>>,
    removed: Vec<Leftover>,
}

#[test]
fn every_sign_from_the_sources_is_flagged_or_removed() {
    let signs: Signs = serde_json::from_slice(&fs::read(testdata("signs.json")).unwrap()).unwrap();
    for sign in signs.flagged.values().flatten() {
        assert!(!find_style(sign).is_empty(), "{sign}");
    }
    for case in signs.removed {
        assert_eq!(clean_text(&case.r#in, true).0, case.out);
    }
}

#[test]
fn cli_reports_first_and_writes_only_when_told() {
    let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("cli");
    fs::create_dir_all(&folder).unwrap();
    let note = folder.join("note.md");
    fs::write(&note, "Hi [cite: 1]\n").unwrap();
    let cli = |args: &[&str]| -> Output { Command::new(env!("CARGO_BIN_EXE_unmark")).args(args).output().unwrap() };
    let dir = folder.to_str().unwrap();

    let report = cli(&[dir]);
    assert_eq!(report.status.code(), Some(1));
    assert_eq!(String::from_utf8(report.stdout).unwrap(), format!("{dir}/note.md: 1 gemini-citation\n"));
    assert_eq!(fs::read_to_string(&note).unwrap(), "Hi [cite: 1]\n");
    assert_eq!(cli(&["-w", dir]).status.code(), Some(0));
    assert_eq!(fs::read_to_string(&note).unwrap(), "Hi\n");
    assert_eq!(cli(&[dir]).status.code(), Some(0));
    assert_eq!(cli(&[&format!("{dir}/missing")]).status.code(), Some(2));
}
