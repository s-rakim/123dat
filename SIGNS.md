# Signs of AI writing: what unmark does with each one

This page lists every sign described in the sources below and how the tool treats it. There are three outcomes:

- **Removed.** Broken code and hidden characters. They carry no meaning, so they can go.
- **Flagged.** Words and habits. The tool points at them and never changes them. *Weak* ones are ordinary words that only mean something in large numbers, so they are kept apart: `--style-all` on the command line, a folded section in the app.
- **Needs a reader.** No pattern can find it. Check these yourself.

What to do about each kind is in [GUIDE.md](GUIDE.md).

A few flagged phrases prove nothing. All of the sources say so, and people used every one of these words before chatbots did.

As a rough guide, the strong flags came up 1 to 4 times per 1,000 words in human writing from before ChatGPT (older Python design documents, the Perl manual, Darwin) and 38 times per 1,000 words in the AI examples quoted by Wikipedia. The second number is flattering, because those same examples helped to build the list. The weak flags came up 14 to 32 times per 1,000 words in the human texts.

`testdata/signs.json` holds 635 words and phrases from these sources and 16 pieces of broken code. All three versions are tested against every one.

## Wikipedia: Signs of AI writing

Includes its Style and Markup pages.

| Sign | Treatment |
| --- | --- |
| Emphasis on significance, legacy and broader trends | Flagged: inflated importance |
| Claims to have shaped discussions | Flagged: claims a wider debate |
| Emphasis on notability and media coverage | Flagged: source padding |
| "Identified as", "records describe" | Flagged: source padding |
| Emphasis on online presence | Flagged: source padding |
| Superficial analysis with -ing phrases | Flagged: empty commentary |
| Vague connection or association | Flagged, weak: vague link |
| Vague attribution, overgeneralised opinions | Flagged: vague source |
| Conclusions about challenges and prospects | Flagged: challenges and outlook, stock heading |
| "Awards and recognition" section | Flagged: stock heading, source padding |
| AI vocabulary, by period | Flagged: AI vocabulary, 2026 favourites |
| Avoiding "is" and "has" | Flagged: stand-in for "is" or "has". The absence of plain verbs needs a reader |
| Not just X but Y; not X but Y; Y rather than X | Flagged: not X but Y |
| Rule of three | Flagged, weak: groups of three |
| Leads that treat a title as a proper noun | Flagged where it says "refers to", otherwise needs a reader |
| Collaborative communication | Flagged: chat reply |
| Disclaimers, mid-2026 on | Flagged: corrective disclaimer |
| Disclaimers, 2024 to 2025 | Flagged: chatbot about itself |
| "Important to note" | Flagged: hedge |
| Placeholders for names, dates and links | Flagged: unfilled blank |
| Instructions in comments, reviewer notes, submission statements | Flagged: note to the editor |
| Promotional language | Flagged: advertising tone |
| Knowledge cutoff, prompt refusal | Flagged: chatbot about itself |
| Section summaries | Flagged: tidy ending |
| Em dashes | Flagged: dash |
| Title case, bold list labels, emoji before headings | Flagged under those names |
| Heavy bold, curly quotes | Flagged, weak |
| Markdown answer box (a fenced `wikitext` block) | Flagged: wrapped in a code block |
| Canned user pages | Flagged: stock heading, chat reply |
| ChatGPT: `contentReference`, `oaicite`, `oai_citation`, `turn0search0`, `attributableIndex`, `:::writing{…}`, private-use characters | Removed |
| ChatGPT: "Wikipedia+1" labels | Flagged: possible chatbot code, because it can be real text |
| Gemini: `[cite: 1]`, `[span_1](start_span)` | Removed |
| Gemini: `<mark>` tags | Flagged: possible chatbot code, because it is normal HTML |
| Gemini: bare `[1, 2]` | Needs a reader. Real papers cite this way |
| Grok: `grok-card`, `grok_render_citation_card_json` | Removed |
| DeepSeek: `【85†L261-269】` | Removed |
| DeepSeek: site names glued to the last word | Needs a reader |
| Perplexity: `[web:1]`, `[attached_file:1]` | Removed |
| Perplexity: `ppl-ai-file-upload` links | Flagged: possible chatbot code. The link is dead for everyone else |
| `utm_source=chatgpt.com`, `referrer=grok.com` and similar | Removed |
| Broken `DEFAULTSORT` and category names | Flagged: possible chatbot code |
| Broken links, invalid DOI or ISBN, DOIs for other papers, home-page-only links, books without page numbers, unused references, old access dates | Needs a reader. Open every source |
| Invented templates and categories, pre-declined drafts, misplaced tags, skipped or empty headings, needless tables | Needs a reader |
| Sudden change of style, text that stops mid-sentence, unusual variety of synonyms | Needs a reader |
| Edit summaries that boast of neutrality and sourcing | Partly flagged: source padding, chat reply |
| Comments: made-up policies, customer-service tone | Partly flagged: chat reply |
| Permissions gaming, bias, differences between models | Needs a reader |

## GitHub: softaworks/agent-toolkit, signs-of-ai-writing.md

An earlier copy of the Wikipedia guide. Everything above applies. It also adds:

| Sign | Treatment |
| --- | --- |
| Drift to the average: vague praise replaces specific facts | Needs a reader |
| Outlines of negatives ("no…, no…, just…") | Flagged: not X but Y |
| False ranges ("from X to Y") | Flagged at the start of a sentence, otherwise needs a reader |
| Elegant variation | Needs a reader |
| Subject lines pasted into the text | Needs a reader |

## ETBI Digital Library: Signs of AI Writing, with its overused words list

| Sign | Treatment |
| --- | --- |
| All words and phrases on the linked list | Flagged: convoluted phrase, advertising tone, stock opening and others. Everyday ones are weak: transition, hedging word, everyday word |
| Transitions, hedges, question openings, summaries, "Despite…" endings, parallelisms, vague opinions, long prepositional phrases | Flagged |
| Oxford comma | Flagged, weak: groups of three |
| Numbered and bulleted lists | Flagged where each item starts with a bold label |
| Repetition, no personal touch, editorialising, American spelling | Needs a reader |

## The Augmented Educator: The Ten Telltale Signs of AI-Generated Text

Only signs 1 to 5 can be read without a subscription.

| Sign | Treatment |
| --- | --- |
| Transitions and hedging | Flagged: hedge; weak: transition |
| Sentence templates ("From X to Y", ", revealing…") | Flagged: false range, empty commentary |
| Sentences and paragraphs of the same shape | Needs a reader |
| Formal vocabulary | Flagged: AI vocabulary |
| No personal voice | Needs a reader |
| Em dashes | Flagged: dash |

## Hunting the Muse: 6 elements of a robot's style

| Sign | Treatment |
| --- | --- |
| Em dashes, semicolons, middle dots | Flagged: dash, dots as separators; weak: semicolon |
| Forced sass ("Here's the thing", "Hot take") | Flagged: stock opening |
| Buzzwords | Flagged: AI vocabulary, 2026 favourites |
| Ideas that "land", "shift" or "live" somewhere | Needs a reader. The words are too common to flag |
| Clichés | Flagged: stock opening |
| Formulaic structures | Flagged: not X but Y, groups of three |
| "As a large-scale language model" | Flagged: chatbot about itself |

## Zavus: the 2026 list

| Sign | Treatment |
| --- | --- |
| 2026 words (genuinely, roughly, honestly…) | Flagged: 2026 favourites; weak: everyday word |
| "Here's", "whether you're" | Flagged: stock opening |
| "Rather than", "should not be confused with" | Flagged: not X but Y, corrective disclaimer |
| Upbeat closers | Flagged: chat reply |
| Experts say, studies show | Flagged: vague source |
| Even sentence length, too many colons | Needs a reader |
| Generic examples without names, numbers or dates | Needs a reader |

## AIIM: Understanding AI Marks

This article explains marks and the rules on them, not writing style.

| Mark | Treatment |
| --- | --- |
| Signed metadata (C2PA) | Removed from images, with all other metadata |
| Watermarks in words, pixels or sound | Left alone. See the README |

## Sources

- [Wikipedia: Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing), with [Style](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing/Style) and [Markup](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing/Markup), CC BY-SA 4.0
- [softaworks/agent-toolkit: signs-of-ai-writing.md](https://github.com/softaworks/agent-toolkit/blob/main/skills/writing-clearly-and-concisely/signs-of-ai-writing.md)
- [ETBI Digital Library: Signs of AI Writing](https://library.etbi.ie/sources2/aisigns)
- [The Augmented Educator: The Ten Telltale Signs of AI-Generated Text](https://www.theaugmentededucator.com/p/the-ten-telltale-signs-of-ai-generated)
- [Hunting the Muse: How to spot when writing is AI](https://huntingthemuse.net/library/how-to-tell-if-writing-is-ai)
- [Zavus: Signs of AI writing](https://zavus.ai/guides/signs-of-ai-writing/)
- [AIIM: Understanding AI Marks](https://info.aiim.org/aiim-blog/understanding-ai-marks-watermarking-provenance-and-what-they-mean-for-information-management)

Read in December 2026. The Wikipedia and Zavus lists are updated often.
