//! Text cleaning: invisible characters, chatbot leftovers and AI credit lines.

use std::collections::HashMap;
use std::sync::LazyLock;

use regex::{Captures, Regex, RegexBuilder};
use serde::Deserialize;

use crate::Counts;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuleFile {
    prose_extensions: Vec<String>,
    inline: Vec<RuleData>,
    lines: Vec<RuleData>,
    style: Vec<RuleData>,
    swaps: HashMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuleData {
    name: String,
    #[serde(default)]
    pattern: String,
    #[serde(default)]
    words: Vec<String>,
    #[serde(default)]
    keep: usize,
    #[serde(default)]
    until: String,
    #[serde(default)]
    ignore_case: bool,
    #[serde(default)]
    weak: bool,
}

impl RuleData {
    fn regex(&self) -> Regex {
        let mut pattern = self.pattern.clone();
        if !self.words.is_empty() {
            let words = self.words.join("|").replace('\'', "['’]");
            pattern = format!("(?:^|[^A-Za-z0-9-])({words})(?:[^A-Za-z0-9-]|$)");
        }
        RegexBuilder::new(&pattern)
            .case_insensitive(self.ignore_case || !self.words.is_empty())
            .size_limit(64 << 20)
            .build()
            .expect("patterns in rules.json compile")
    }
}

struct Rule {
    name: String,
    regex: Regex,
    keep: usize,
    until: String,
    weak: bool,
}

struct Rules {
    prose_extensions: Vec<String>,
    inline: Vec<Rule>,
    lines: Vec<Rule>,
    style: Vec<Rule>,
    swaps: HashMap<String, String>,
}

static RULES: LazyLock<Rules> = LazyLock::new(|| {
    let file: RuleFile = serde_json::from_str(include_str!("rules.json")).expect("rules.json is valid");
    Rules {
        prose_extensions: file.prose_extensions,
        inline: compile(file.inline),
        lines: compile(file.lines),
        style: compile(file.style),
        swaps: file.swaps,
    }
});

fn compile(rules: Vec<RuleData>) -> Vec<Rule> {
    rules
        .into_iter()
        .map(|r| Rule { regex: r.regex(), name: r.name, keep: r.keep, until: r.until, weak: r.weak })
        .collect()
}

#[derive(Debug, PartialEq, Eq)]
pub struct StyleHit {
    pub line: usize,
    pub name: String,
    pub text: String,
    /// An ordinary word or mark; only a crowd of them says anything.
    pub weak: bool,
    /// A plainer wording, "" to leave the phrase out, or `None` when only the writer can fix it.
    pub swap: Option<&'static str>,
}

fn find_swap(phrase: &str) -> Option<&'static str> {
    // A capital inside the phrase most likely makes it a name or a title.
    if phrase.as_bytes().windows(2).any(|w| w[0] == b' ' && w[1].is_ascii_uppercase()) {
        return None;
    }
    let phrase = phrase.to_lowercase();
    let swap = RULES.swaps.get(&phrase).or_else(|| RULES.swaps.get(&phrase.replace('’', "'")));
    swap.map(String::as_str)
}

const FLAG: char = '\u{1F3F4}';
const BOM: char = '\u{FEFF}';

fn is_emoji(c: char) -> bool {
    matches!(c,
        '\u{1F000}'..='\u{1FAFF}' | '\u{2190}'..='\u{2BFF}' | '\u{A9}' | '\u{AE}' | '\u{203C}' | '\u{2049}'
        | '\u{2122}' | '\u{2139}' | '\u{3030}' | '\u{303D}' | '\u{3297}' | '\u{3299}')
}

fn is_cjk(c: char) -> bool {
    matches!(c, '\u{3400}'..='\u{9FFF}' | '\u{F900}'..='\u{FAFF}' | '\u{20000}'..='\u{323AF}')
}

fn is_rtl(c: char) -> bool {
    matches!(c,
        '\u{0590}'..='\u{08FF}' | '\u{FB1D}'..='\u{FDFF}' | '\u{FE70}'..='\u{FEFC}'
        | '\u{10800}'..='\u{10FFF}' | '\u{1E800}'..='\u{1EFFF}')
}

/// Scripts where a zero-width (non-)joiner changes how a word is written.
fn uses_joiners(c: char) -> bool {
    matches!(c,
        '\u{0600}'..='\u{109F}' | '\u{1780}'..='\u{18AF}' | '\u{FB50}'..='\u{FDFF}' | '\u{FE70}'..='\u{FEFC}')
}

/// Thai, Lao, Myanmar and Khmer mark line breaks with a zero-width space.
fn breaks_without_spaces(c: char) -> bool {
    matches!(c, '\u{0E00}'..='\u{0EFF}' | '\u{1000}'..='\u{109F}' | '\u{1780}'..='\u{17FF}')
}

fn takes_variants(c: char) -> bool {
    is_cjk(c)
        || matches!(c,
            '\u{1000}'..='\u{109F}' | '\u{2200}'..='\u{22FF}' | '\u{2A00}'..='\u{2AFF}'
            | '\u{3000}'..='\u{303F}' | '\u{A840}'..='\u{A87F}' | '\u{FF01}'..='\u{FF60}')
}

/// True when `c` is an invisible character with no job to do where it stands.
fn is_hidden(c: char, out: &[char], following: char, rtl: bool) -> bool {
    let prev = out.last().copied().unwrap_or('\0');
    match c {
        '\u{200D}' => {
            let base = if prev == '\u{FE0F}' && out.len() > 1 { out[out.len() - 2] } else { prev };
            !(uses_joiners(prev) || (is_emoji(base) && is_emoji(following)))
        }
        '\u{200C}' => !uses_joiners(prev),
        '\u{200B}' => !breaks_without_spaces(prev),
        '\u{FE0E}' | '\u{FE0F}' => !(is_emoji(prev) || prev.is_ascii_digit() || matches!(prev, '#' | '*')),
        '\u{FE00}'..='\u{FE02}' => !takes_variants(prev),
        '\u{E0100}'..='\u{E01EF}' => !is_cjk(prev),
        '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' => !rtl,
        '\u{034F}' => !matches!(prev, '\u{0590}'..='\u{05FF}'),
        _ => matches!(c,
            '\u{00AD}' | '\u{180E}' | '\u{3164}' | '\u{FFA0}' | BOM | '\u{17B4}' | '\u{17B5}'
            | '\u{2060}'..='\u{2065}' | '\u{206A}'..='\u{206F}' | '\u{FE03}'..='\u{FE0D}'
            | '\u{FFF9}'..='\u{FFFB}' | '\u{E0000}'..='\u{E007F}'),
    }
}

fn is_odd_space(c: char, out: &[char], following: char) -> bool {
    match c {
        '\u{00A0}' | '\u{202F}' | '\u{2009}' => {
            let prev = out.last().copied().unwrap_or('\0');
            // Thousands separators and French punctuation use these on purpose.
            let proper = (prev.is_ascii_digit() && following.is_ascii_digit())
                || prev == '«'
                || matches!(following, ';' | ':' | '!' | '?' | '»');
            !proper
        }
        _ => matches!(c, '\u{205F}' | '\u{2000}'..='\u{200A}'),
    }
}

/// Length of a regional flag emoji (black flag + tag letters) at the start of `chars`.
fn flag_length(chars: &[char]) -> Option<usize> {
    if chars.first() != Some(&FLAG) {
        return None;
    }
    let letters =
        chars[1..].iter().take_while(|c| matches!(c, '\u{E0030}'..='\u{E0039}' | '\u{E0061}'..='\u{E007A}')).count();
    ((3..=6).contains(&letters) && chars.get(letters + 1) == Some(&'\u{E007F}')).then_some(letters + 2)
}

fn clean_characters(text: &str, counts: &mut Counts) -> String {
    let chars: Vec<char> = text.chars().collect();
    let rtl = chars.iter().copied().any(is_rtl);
    let mut out: Vec<char> = Vec::with_capacity(chars.len());
    let mut i = 0;
    while i < chars.len() {
        if let Some(length) = flag_length(&chars[i..]) {
            out.extend(&chars[i..i + length]);
            i += length;
            continue;
        }
        let c = chars[i];
        let following = chars.get(i + 1).copied().unwrap_or('\0');
        if c == BOM && i == 0 {
            out.push(c);
        } else if is_hidden(c, &out, following, rtl) {
            count(counts, "invisible");
        } else if is_odd_space(c, &out, following) {
            count(counts, "odd-space");
            out.push(' ');
        } else {
            out.push(c);
        }
        i += 1;
    }
    out.into_iter().collect()
}

pub(crate) fn count(counts: &mut Counts, name: &str) {
    *counts.entry(name.to_owned()).or_default() += 1;
}

fn backticks(s: &str) -> usize {
    s.bytes().take_while(|&b| b == b'`').count()
}

fn is_blank(line: &str) -> bool {
    line.chars().all(|c| matches!(c, ' ' | '\t' | '\r'))
}

fn drop_cr(line: &str) -> &str {
    line.strip_suffix('\r').unwrap_or(line)
}

/// Tracks ``` fences line by line.
#[derive(Default)]
struct FenceTracker {
    open: usize,
}

impl FenceTracker {
    /// True for every line that belongs to a fenced block, markers included.
    fn contains(&mut self, body: &str) -> bool {
        let s = body.trim_start_matches([' ', '\t', '>']);
        let ticks = backticks(s);
        let rest = &s[ticks..];
        if self.open > 0 {
            if ticks >= self.open && is_blank(rest) {
                self.open = 0;
            }
            return true;
        }
        if ticks >= 3 && !rest.contains('`') {
            self.open = ticks;
            return true;
        }
        false
    }
}

/// Split a line around `inline code`. Odd entries are code, even entries are text.
fn split_code(line: &str) -> Vec<&str> {
    let mut pieces = Vec::new();
    let mut start = 0;
    let mut i = 0;
    while let Some(offset) = line[i..].find('`') {
        i += offset;
        let n = backticks(&line[i..]);
        let mut j = i + n;
        let close = loop {
            let Some(offset) = line[j..].find('`') else { break None };
            j += offset;
            let m = backticks(&line[j..]);
            if m == n {
                break Some(j + n);
            }
            j += m;
        };
        match close {
            Some(end) => {
                pieces.extend([&line[start..i], &line[i..end]]);
                start = end;
                i = end;
            }
            None => i += n,
        }
    }
    pieces.push(&line[start..]);
    pieces
}

fn trim_blank(lines: &mut Vec<String>) {
    while lines.last().is_some_and(|l| is_blank(l)) {
        lines.pop();
    }
}

fn apply_inline(piece: &str, counts: &mut Counts) -> String {
    let mut piece = piece.to_owned();
    for rule in &RULES.inline {
        let replaced = rule.regex.replace_all(&piece, |m: &Captures| {
            count(counts, &rule.name);
            match rule.keep {
                0 => String::new(),
                group => m.get(group).map_or_else(String::new, |g| g.as_str().to_owned()),
            }
        });
        piece = replaced.into_owned();
    }
    piece
}

fn clean_prose(text: &str, counts: &mut Counts) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut fence = FenceTracker::default();
    let mut skip_blank = false;
    let mut tail_dropped = false;
    let mut until = ""; // The closing line of a block whose opening line was dropped.
    for line in text.split('\n') {
        let body = drop_cr(line);
        if fence.contains(body) {
            skip_blank = false;
            tail_dropped = false;
            out.push(line.to_owned());
            continue;
        }
        let credit = RULES.lines.iter().find(|r| r.regex.is_match(body));
        let closes = !until.is_empty() && body.trim_matches([' ', '\t', '\r']) == until;
        if credit.is_some() || closes {
            if let Some(credit) = credit {
                count(counts, &credit.name);
            }
            until = credit.map_or("", |c| &c.until);
            tail_dropped = true;
            skip_blank = out.last().is_none_or(|l| is_blank(l));
            continue;
        }
        if is_blank(body) {
            if skip_blank {
                continue;
            }
        } else {
            skip_blank = false;
            tail_dropped = false;
        }
        let pieces = split_code(line).into_iter().enumerate();
        out.push(pieces.map(|(i, p)| if i % 2 == 1 { p.to_owned() } else { apply_inline(p, counts) }).collect());
    }

    if tail_dropped {
        trim_blank(&mut out);
        // A footer's divider goes with it; a "---" heading underline stays.
        if let [before @ .., last] = &out[..]
            && drop_cr(last) == "---"
            && before.last().is_none_or(|l| is_blank(l))
        {
            out.pop();
            trim_blank(&mut out);
        }
        if !out.is_empty() && text.ends_with('\n') {
            out.push(String::new());
        }
    }
    out.join("\n")
}

/// Whether files with this extension (as given by [`crate::extension`]) hold prose.
pub fn is_prose_extension(ext: &str) -> bool {
    RULES.prose_extensions.iter().any(|e| e == ext)
}

/// Return the cleaned text and how many of each mark were removed.
///
/// With `prose` false only invisible characters and odd spaces are touched,
/// which is what you want for source code.
pub fn clean_text(text: &str, prose: bool) -> (String, Counts) {
    let mut counts = Counts::new();
    let mut text = text.to_owned();
    // Removing one mark can expose another, so repeat until a pass finds nothing.
    loop {
        let found: usize = counts.values().sum();
        text = clean_characters(&text, &mut counts);
        if prose {
            text = clean_prose(&text, &mut counts);
        }
        if counts.values().sum::<usize>() == found {
            return (text, counts);
        }
    }
}

/// List words and habits that read as machine-written. Nothing is changed.
pub fn find_style(text: &str) -> Vec<StyleHit> {
    let mut hits = Vec::new();
    let mut fence = FenceTracker::default();
    for (index, line) in text.split('\n').enumerate() {
        let was_open = fence.open > 0;
        if fence.contains(drop_cr(line)) && was_open {
            continue;
        }
        for piece in split_code(line).into_iter().step_by(2) {
            hits.extend(style_spans(piece).into_iter().map(|(start, end, rule)| StyleHit {
                line: index + 1,
                name: rule.name.clone(),
                text: piece[start..end].to_owned(),
                weak: rule.weak,
                swap: find_swap(&piece[start..end]),
            }));
        }
    }
    hits
}

fn style_spans(piece: &str) -> Vec<(usize, usize, &'static Rule)> {
    let mut found = Vec::new();
    for rule in &RULES.style {
        let mut pos = 0;
        while let Some(hit) = rule.regex.captures_at(piece, pos).and_then(|m| m.get(1)) {
            found.push((hit.start(), hit.end(), rule));
            pos = hit.end();
        }
    }
    // Where hits overlap, the longest one from the earliest start says it all.
    found.sort_by_key(|&(start, end, _)| (start, std::cmp::Reverse(end)));
    let mut last = 0;
    found.retain(|&(start, end, _)| {
        let keep = start >= last;
        if keep {
            last = end;
        }
        keep
    });
    found
}
