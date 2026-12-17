# Nomuk · Evidence lab

A tutor sees a learner get one of five fraction problems right. Is the difficulty specific to adding fractions with unlike denominators, or does it start earlier? Nomuk checks the underlying skills and shows the evidence for its interpretation.

**[Open the interactive demo](https://abp2204.github.io/nomuk-evidence/)** · [Watch the recorded walkthrough](media/walkthrough.mp4)

[![Nomuk showing one correct target answer, four incorrect answers and a proposed six-question prerequisite check](media/evidence-lab.png)](https://abp2204.github.io/nomuk-evidence/)

## Try the three records

Keep the target score fixed and switch the prerequisite evidence. Each selection runs the scoring engine in your browser using synthetic attempts.

| Prerequisite record | What the tutor sees |
| --- | --- |
| No checks yet | The cause is open. The engine proposes six problems across like-denominator addition and fraction comparison. |
| All eight checks passed | The two prerequisite skills held up. The target errors still need an explanation. |
| All eight checks missed | Both prerequisite skills also showed errors. The engine flags a prerequisite gap within this record. |

**Inspect the engine output** reveals the attempt counts, prerequisite signals and root-cause status behind the interpretation. “Confirmed” is the engine's rule for a strong target pattern plus failed prerequisite checks. It describes this synthetic record. A tutor still needs to hear the learner's reasoning. The two post-check follow-ups in the interface are labeled examples written for the demo.

## Engineering choices

The engine joins graded attempts to problems by ID, groups them by subskill and checks related prerequisites. It keeps the observed performance, prerequisite evidence and interpretation in separate fields. That separation lets a tutor see “four misses” without automatically inferring a cause. A pure function makes the decision reproducible on the same input.

- [Read the scoring function](engine/evidencePatterns.ts) and [the skill relationships](engine/drillSets.ts).
- [Inspect the three fixture inputs](fixtures/) and [the browser adapter](src/model.js). The fixtures contain attempts, problems and sessions. They contain no saved engine answers.
- [See the regression test](tests/evidence.test.mjs) for the invariant across all three cases.

This is a standalone extraction from Nomuk. The scoring logic and synthetic inputs come from revision `2c0addd7ee3ebd1fd47f26faccab852512f47b80`. The fixture inputs correspond to cases `C-01`, `A-01` and `B-01`. The public edition includes the scoring dependencies and a browser interface built for this comparison. It contains no learner records, accounts, database connections or API keys.

## Run locally

Download or clone this repository and open **index.html** in a browser. The checked-in bundle, fixtures and fonts run offline. You can also serve the directory with `python3 -m http.server 8000` and open `http://localhost:8000`.

To change the interface or engine, use Node.js 20 or later and run the following in the repository root.

```sh
npm ci
npm test
npm run build
```

The build writes `app.bundle.js`. Hosting the repository root on any static web server runs the same demo. The local DM Sans and DM Serif Text files include their SIL Open Font Licenses in [fonts/](fonts/).

## Next improvements

- **Larger skill graph.** Extend the prerequisite relationships beyond fractions to the rest of upper elementary and middle school number sense.
- **Learner explanations as evidence.** Let a tutor attach the learner's spoken or written reasoning to an attempt and show it next to the engine's interpretation.
- **Adaptive follow-up.** Choose the next prerequisite check from the answers so far instead of a fixed set of six.
- **Tutor session summary.** Produce a short handoff after each session with what was checked, what held up and what to try next.
