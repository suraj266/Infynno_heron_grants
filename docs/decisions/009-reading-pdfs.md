# 9. Read PDFs with pdftotext and label rules

**Status:** Accepted, 29 December 2026

## Context

Reading must run locally with no outside service. Layouts, labels, dates and currencies vary, and each value needs an honest confidence score. PDFs come from strangers, so one could be damaged or hostile.

## Options

| Option | For | Against |
|---|---|---|
| pdf.js in Node | No extra program | We would have to rebuild lines and columns ourselves, and a bad file runs inside our process |
| A local language model | Handles unusual wording | Large download, slow without a GPU, hard to explain or test |
| **`pdftotext -layout`, then label rules** | Keeps "label: value" on one line, even in tables; runs as a separate process with a time limit | Only understands the labels we teach it |

## Decision

1. `pdftotext -layout -enc UTF-8` extracts the text, with limits on time and output size. The encoding is set because some versions default to another one, which breaks "£" and "Café".
2. For each field, a list of known labels ("Amount requested", "Funding sought", ...) finds candidates.
3. A parser checks each candidate: is it a real date, amount or email address?
4. The programme is suggested by counting keywords in the title and summary.

A PDF comes from a stranger, so the work is limited: 20 seconds for `pdftotext`, 100,000 characters of text, and 1,000 characters in a line. A PDF that needs longer isn't tried again. The application then says so, and the Officer enters the values.

**Confidence** is built from what was seen:

| Evidence | Confidence |
|---|---|
| Known label and a valid value | About 0.95 |
| Less exact label, or a value needing interpretation (such as 03/04/2027) | 0.6 to 0.8 |
| No label, but the pattern fits (such as the only email address in the text) | About 0.5 |
| Not found | 0, and left empty |

Two different candidates for the same field lower the score, and so does an amount in another currency than the round's, which also shows a warning.

## Why

Rules can be tested one by one and explained to an Officer. `sample-2.pdf` already shows why flexibility matters: "Registered charity no. 1172290" has no colon.

## Trade-offs

An unusual layout usually gives empty fields rather than wrong ones, and the Officer fills them in. The [README](../../README.md#which-pdfs-can-be-read) lists what is covered.

## How we know it works

We made 78 PDFs with other layouts, labels, dates and currencies than the samples, and read them together with 7 PDFs of the tests. Of 637 values, 598 were right, 31 wrong and 8 missing. **None of the wrong ones had a confidence of 0.7 or more**, so a high score does mean "usually right". Most of the wrong ones were programmes that were only guessed from words in the text.

These numbers are flattering, because we improved the rules with the same PDFs. The last 15 were new to the rules, and 4 of them had a wrong value on the first try, not counting the programme.
