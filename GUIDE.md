# From AI draft to your own writing

This is the guide unmark follows. It says what the app takes out by itself, what it helps you reword, and what only you can add. It is drawn from the sources at the end; the letters in brackets say which.

The aim is better writing. One of the sources puts it as "refinement, not deception" [A], and that is the line here too: the app is not built to beat AI detectors, and using it does not make a text yours. Your own examples and opinions do. If a school, a publisher or a client asks whether you used AI, tell them.

## Step 1: Remove

The app does this by itself, because none of it carries meaning.

| Take out | Looks like | Source |
| --- | --- | --- |
| Hidden characters | Zero-width spaces, word joiners, text hidden in emoji | |
| Odd spaces | Narrow or non-breaking spaces where a normal one belongs | |
| Broken citations | `:contentReference[oaicite:0]`, `turn0search0`, `[cite: 1]`, `[span_1](start_span)`, `【4†source】`, `[web:1]`, `<grok-card>` | [W] [G] |
| Answer wrappers | `:::writing{variant="document" id="68427"}` | [W] |
| Link tracking | `utm_source=chatgpt.com`, `referrer=grok.com` | [W] [G] |
| AI credit lines | "Generated with …", an AI tool as co-author | |
| Image metadata | Camera, location, "made with AI" labels, content credentials | [M] |

## Step 2: Reword

The app marks these. Where a plainer wording exists it offers one, and you decide. Nothing changes until you pick it.

**Swap the word**

| Instead of | Write | Source |
| --- | --- | --- |
| utilize, leverage, harness | use | [W] [Z] [A] |
| serves as, stands as | is | [W] [G] |
| boasts, features a, offers a | has | [W] |
| crucial, pivotal, vital | important, or say what happens without it | [W] [Z] |
| delve into | look at | [W] [E] [A] [H] |
| foster, enhance, facilitate, bolster | encourage, improve, help, support | [W] [Z] [A] |
| showcase, underscore, highlight | show | [W] [G] |
| navigate | deal with | [Z] [H] |
| robust, seamless, meticulous, vibrant | strong, smooth, careful, lively | [W] [G] |
| authored, relocated, attempted, passed away | wrote, moved, tried, died | [W] |
| roughly, plenty of | about, a lot of, or best of all the number | [Z] |
| rather than, for instance | instead of, for example | [Z] |
| furthermore, moreover, additionally | also, or nothing | [E] [Z] |

**Leave it out**

| Cut | Why | Source |
| --- | --- | --- |
| genuinely, truly, honestly, simply, essentially | The sentence says the same without them | [Z] |
| "It's important to note that …" | Just note it | [W] [G] [A] |
| "In conclusion", "In summary", "Overall" | Repeats what was said | [W] [G] [E] [Z] |
| "I hope this helps", "Certainly!", "Let me know if …" | The chatbot was talking to you | [W] [G] [Z] |
| "As an AI language model", "As of my last update" | The chatbot was talking about itself | [W] [G] [H] |

**Rewrite the sentence.** No swap can fix these, so the app says what to do instead.

| Pattern | Do this | Before | After | Source |
| --- | --- | --- | --- | --- |
| Not X but Y | Just say Y | It's not just a library, it's a lifeline. | For three families on our street, the library is the only place with internet. | [W] [G] [H] [Z] |
| Empty -ing ending | Stop earlier, or give the fact | The library opened in 1962, highlighting its importance to the town. | The library opened in 1962. | [W] [G] [E] [A] |
| Inflated importance | Say what happened | It plays a pivotal role in the community. | 400 people a week walk in. | [W] [G] [E] |
| Vague source | Name them | Experts say demand is growing. | The head librarian told me loans doubled last year. | [W] [G] [E] [Z] |
| Stock opening | Start one sentence later | In today's fast-paced world, libraries matter. | Libraries matter. | [E] [H] |
| Bright ending after "despite" | Name the real problem | Despite these challenges, the future is bright. | It closes in June unless the council pays for the roof. | [W] [G] [E] |
| Brochure words | Say what you'd see | Nestled in the heart of the city, a hidden gem. | It is two rooms above the bakery on Mill Street. | [W] [G] [E] |
| Groups of three by habit | Keep what matters | It is warm, welcoming, and vibrant. | It is warm. | [W] [G] [E] [H] [Z] |
| Title Case Headings, bold labels, emoji bullets | Plain headings, plain sentences | **Key Benefits:** | What people use it for | [W] [G] [E] [Z] |

The names and numbers in the "after" column are made up for this guide. In your own text they have to be real.

## Step 3: Make it yours

This is the part that matters most, and no app can do it. One of the sources measured it: "Changing words alone won't do it" [Z]. The app ends with these questions for that reason.

1. **What is one real example?** Give a name, a number or a date. AI writes "a small business might save time" because it has nothing specific to say [Z].
2. **What did you see, do or think yourself?** Three of the sources name the missing personal voice as a sign [E] [A] [H].
3. **Who says so?** Name the person or the study [W] [Z].
4. **Have you opened every link and source?** Chatbots invent books, articles and page numbers [W] [G].
5. **Do the sentences all have the same length?** People put short ones next to long ones [A] [Z]. Starting with And, But or So is fine [Z].
6. **Does the last paragraph only repeat?** Then cut it [W] [E] [Z].

Read it aloud at the end. Where you would never say it that way, change it.

## What is not a sign

Wikipedia warns that false accusations do harm, and that spotting AI by style alone is harder than it seems [W]. These prove nothing:

- Good grammar, or a formal tone [W] [Z]
- One or two words from the lists above. People used them first [W] [E]
- An em dash or two. Newer models often avoid them [W] [Z]
- Curly quotes. Word, Macs and iPhones make them too [W]
- A transition word here and there [W] [Z]
- An AI detector's score on its own. They make mistakes too [W] [Z]

## Sources

- [W] [Wikipedia: Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing)
- [G] [softaworks/agent-toolkit: signs-of-ai-writing.md](https://github.com/softaworks/agent-toolkit/blob/main/skills/writing-clearly-and-concisely/signs-of-ai-writing.md)
- [E] [ETBI Digital Library: Signs of AI Writing](https://library.etbi.ie/sources2/aisigns)
- [A] [The Augmented Educator: The Ten Telltale Signs of AI-Generated Text](https://www.theaugmentededucator.com/p/the-ten-telltale-signs-of-ai-generated) (signs 1 to 5; the rest is behind a paywall)
- [H] [Hunting the Muse: How to spot when writing is AI](https://huntingthemuse.net/library/how-to-tell-if-writing-is-ai)
- [Z] [Zavus: Signs of AI writing](https://zavus.ai/guides/signs-of-ai-writing/) and [What to write instead](https://zavus.ai/guides/ai-words-to-avoid/)
- [M] [AIIM: Understanding AI Marks](https://info.aiim.org/aiim-blog/understanding-ai-marks-watermarking-provenance-and-what-they-mean-for-information-management)

Rows without a letter come from this project's own testing. [SIGNS.md](SIGNS.md) goes through every sign in every source, one by one.
