# External evaluation protocol (written before any system was run on these data)

Written 2026-10-28, before running the router, TF-IDF or any LLM on MASSIVE or
Hinglish-TOP. The mapping below is fixed by this file and `mapping.json`; it
is not changed after seeing results.

## Data
- MASSIVE 1.1 (FitzGerald et al., 2023; CC BY 4.0), `test` partition, locales
  en-US and hi-IN (Devanagari). Utterances written and annotated by crowd workers.
- Hinglish-TOP (Agarwal et al., 2023; Apache-2.0), human-annotated `test.tsv`,
  column `cs_query` (code-switched Hindi-English in Latin script), intent = the
  top-level `IN:` label of `cs_parse`.

## Task
Binary act-or-answer. Gold ACT = the user asks for something to be done;
gold ANSWER = the user asks for information or chats. A system's prediction is
ACT when its route is app, computer or build, and ANSWER when it is none.

## Mapping (intent -> ACT / ANSWER / excluded)
Excluded are intents whose act-or-answer status is ambiguous for a desktop
assistant: reading the user's own alarms, calendar, mail, lists, messages,
reminders or timers (an assistant may answer or open an app), statements of
musical taste, unsupported-request labels, and reminder creation, which
SMARAN.AI handles inside the chat route by design. See `mapping.json`.

## Systems and sample
- Router (full and without normalisation) and TF-IDF (retrained on set A exactly
  as in e3) on every mapped test item.
- Because the LLMs take 0.2-0.6 s per item, the three LLMs (zero-shot, the e1/e4
  prompt) and the router are compared on a stratified random sample: 250 ACT and
  250 ANSWER items per corpus, drawn with random.Random(20261028) from the mapped
  items. The router's full-set results are reported as well.
- Metrics: accuracy, false-actuation rate (ANSWER predicted ACT), missed-action
  rate (ACT predicted ANSWER), with Wilson intervals; paired McNemar and
  bootstrap against the router on the sample.

## Known limits, stated in advance
These corpora were written for phone and smart-speaker assistants (lights,
alarms, music, messages, taxis), not desktops; the router's patterns were not
designed for them and none of their items was seen during development. Results
measure transfer to human-written requests from a neighbouring domain, not
performance on real SMARAN.AI usage.
