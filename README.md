# trilium-fsrs

Spaced-repetition flashcards **inside [TriliumNext](https://github.com/TriliumNext/Trilium)**, scheduled with [FSRS](https://github.com/open-spaced-repetition/free-spaced-repetition-scheduler) (the scheduler Anki uses). Write cards in ordinary notes, study them on a page in Trilium, and keep everything (cards, review history, settings) in your own Trilium database.

<p align="center">
  <img src="img/flashcard_demo.gif" alt="Trilium Flashcards demo" width="800">
</p>

- **FSRS-6 scheduling** through [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2, pinned and hash-verified at build and load time
- **Cards written in notes:** `Question :: Answer`, cloze deletions, multi-line cards, images
- **2 or 4 answer buttons** (Forgot / Remembered, or Again / Hard / Good / Easy)
- **Statistics:** streak, retention, review heatmap, card maturity, workload forecast
- **Settings tab:** every scheduling parameter, editable without touching code
- **Load balancer** (always on) modelled on Anki's, so reviews don't pile up on one day
- **Weight optimizer** that fits FSRS to your own review history
- Uses Trilium's theme variables, so it follows your light or dark theme

> **Status:** developed and tested against a simulated Trilium page (jsdom) and simulated learners, not yet against a large real-world Trilium library. Please open an issue if something misbehaves in your install.

## Install

### 1. Allow backend scripts

The review page reads your notes and saves review state through Trilium's backend, which needs backend scripting enabled. The setting is **off by default**.

- **Desktop app:** open **Options → Security** and enable backend scripting.
- **Docker / Podman / server:** set `TRILIUM_SECURITY_BACKEND_SCRIPTING_ENABLED=true` (or the matching config option) on the Trilium service, then recreate the container:

```yaml
services:
  trilium:
    image: docker.io/triliumnext/trilium:latest
    environment:
      - TRILIUM_SECURITY_BACKEND_SCRIPTING_ENABLED=true
```

Backend scripts run code on the machine hosting Trilium. Only enable this if everyone who can log in to your Trilium is trusted, and use a strong password. If backend scripting is disabled, the Flashcards page shows an inline message instead of failing.

### 2. Import the package

1. Download `trilium-fsrs.zip` from the [latest release](../../releases/latest) (or from the artifacts of a [workflow run](../../actions)).
2. In Trilium, right-click a note in the tree and choose **Import into note**.
3. Pick `trilium-fsrs.zip` and **untick "Safe import"**. With it ticked, Trilium disables the `renderNote` relation and the page will not render.
4. Open the new **Flashcards** note.

You get this tree:

```
Flashcards        render note (the review page) and the folder for everything below
 ├─ Review UI     HTML code note with the styles and page skeleton
 │   └─ review.js JS frontend code note: the app
 ├─ srs-state     JSON code note with your review history and every card's FSRS state
 ├─ srs-settings  JSON code note with your settings
 ├─ ts-fsrs       code note with the ts-fsrs library   (#fcLib=ts-fsrs)
 ├─ dompurify     code note with DOMPurify             (#fcLib=dompurify)
 ├─ optimizer     code note with the weight optimizer  (#fcLib=optimizer)
 ├─ Examples      folder with a sample note for each card format
 └─ About and licenses   text note with the source link, bundled versions/hashes, notices and license text
```

Don't rename the labels (`#srsState`, `#srsSettings`, `#fcLib=…`) and don't move the notes out of `Flashcards`. Each library note is verified against a SHA-256 pin compiled into `review.js` before it is executed; a modified or missing library is rejected with a clear error. `About and licenses` is only informational and can be deleted.

The examples under `Examples` are not labelled `#flashcards`, so they don't show up as cards. When no cards exist, the Flashcards page lists them as a starting point; open an example, add `#flashcards` to its Owned Attributes (or copy its text into a `#flashcards` note) and reload the page.

The helper notes are **archived**, so they stay out of your way: with Trilium's _Hide archived notes_ option on (toggle it with **Ctrl+H**) the `Flashcards` note shows no children. Turn the option off to see them, for example to look at `srs-settings` or to edit the code. The scripts still find archived notes.

## Writing cards

Add the label **`#flashcards`** to any text note that holds cards (open the note's _Owned Attributes_ tab and type `#flashcards`). Any number of notes can have it.

| You write                                                                                               | You get                                             |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `What is TCP? :: A transport protocol`                                                                  | one card (keep the spaces around `::`)              |
| `The capital of {{c1::France}} is {{c2::Paris::city}}`                                                  | two cloze cards; the second shows the hint `[city]` |
| three paragraphs: `Q`, then `::`, then `A`                                                              | one card, question and answer each one paragraph    |
| several paragraphs, a line with only `?`, then more paragraphs, ended by a horizontal line or a heading | one card with a multi-paragraph question and answer |

Details:

- Text, bold, lists, code and **images** all work on both sides of a card. Use Trilium's own formatting.
- Lines separated by Shift+Enter count as separate lines.
- Code blocks are ignored, and so is `::` inside inline code (`` `std::vector` `` is safe). `C++ ::` at the end of a line is not a card either.
- A sentence with `::` in the middle of it **is** read as a card. Keep prose that contains `::` in notes without `#flashcards`.
- A card is identified by the text of its question. If you edit the question, it becomes a new card and starts from scratch. Identical questions in the same note get separate identities; literal text that looks like a duplicate suffix (for example `Q#2`) is still a distinct card.
- A list or Shift+Enter block can mix cards and ordinary lines: each line that contains a card becomes one, and the remaining lines are ignored.
- Only notes under the open `Flashcards` tree are read. Hidden notes are included, so hiding a card note does not delete its card state.
- Cloze cards from one line are _siblings_; the scheduler keeps them apart (see [Load balancer](#load-balancer)).

## Studying

Open **Flashcards**. The top bar shows three counts, like Anki: new (blue), learning (red) and due for review (green); the current card's kind is underlined. Click the note title to jump to the card's source note.

| Key                                | Action                                      |
| ---------------------------------- | ------------------------------------------- |
| `Space`                            | show the answer; after that, grade **Good** |
| `1`, `2` (`3`, `4` with 4 buttons) | grade the card (see below)                  |

**2 buttons** (default): `1` Forgot, `2` Remembered. Forgot is FSRS _Again_; Remembered is _Good_.

**4 buttons:** `1` Again, `2` Hard, `3` Good, `4` Easy. Each button shows the interval it would give. Use Hard when you recalled it but only after a struggle, Easy when it was instant, and Again when you could not recall it or got it wrong. Most reviews should be Good; consistency matters more than precision. Switch any time in _Settings → Answer buttons_.

## Statistics

The **Statistics** tab shows: reviews and time today, current streak, 30-day retention, total cards, a one-year review heatmap, card maturity (new / learning / young under 21 days / mature), reviews of the last 30 days split into remembered and forgotten, and how many cards fall due over the next 30 days.

## Settings

The **Settings** tab keeps everything in the `srs-settings` note; no code editing needed. Changes are saved automatically as soon as you leave a field or pick an option, and an invalid value is reported instead of saved. _Restore defaults_ resets everything.

| Setting                 | Default  | Meaning                                                                                 |
| ----------------------- | -------- | --------------------------------------------------------------------------------------- |
| Buttons                 | 2        | 2 (Forgot / Remembered) or 4 (Again / Hard / Good / Easy)                               |
| New cards per day       | 20       | unseen cards introduced each day                                                        |
| Maximum reviews per day | 0        | 0 = no limit                                                                            |
| Desired retention       | 0.90     | chance of remembering a card when it comes due (0.70 – 0.99); higher means more reviews |
| Maximum interval        | 36500    | days                                                                                    |
| Learning steps          | `1m 10m` | delays for a new card                                                                   |
| Relearning steps        | `10m`    | delays after forgetting a review card                                                   |
| FSRS weights            | empty    | 21 numbers; empty uses the defaults                                                     |

FSRS's own guidance is to keep learning and relearning steps short enough to finish on the same day (a single step such as `10m` is the documented good case, and `1d` steps are discouraged).

## Load balancer

The load balancer is always on. It moves each newly scheduled review inside its normal fuzz range (about ±15% for short intervals down to ±5% beyond 20 days) to a quieter day. It follows the logic of Anki's built-in load balancer:

- picks a day at random with weight `(1 / cards due)^2.15 × (1 / interval)^3` (an empty day has weight 1), so quiet and slightly earlier days are favoured
- avoids days near other cloze cards from the same line
- leaves intervals over 90 days to plain fuzz
- never makes an interval shorter than the previous one when that fits inside the fuzz range

In a deck simulation (800 cards, 300 days, 6 seeds) it cut the day-to-day spread of reviews from 7.8 to 4.5 and the peak day from 33 to 25, with retention unchanged. It is a port, not Anki's code running, so expect small differences.

## Optimizing the weights

FSRS ships with default weights fitted to many learners. **Settings → Optimize weights** fits them to _your_ history. It unlocks at **1000 usable reviews** (reviews of a card at least one day after its previous review), and only runs when you press the button.

How it works: it follows the training procedure of the official FSRS-6 optimizer (`fsrs-rs`): pretraining of the initial stabilities, outlier filtering, Adam with a cosine learning-rate schedule, recency weighting and an L2 pull toward the initial weights. To decide whether the result is worth using, it runs **5-fold cross-validation**: every card is held out once, and the new weights are only offered if they predict those held-out reviews better than your current weights by at least 1.5 standard errors. **Use these weights** then saves them as your FSRS weights.

Good to know:

- Gradients come from finite differences, not the analytic ones the official optimizer uses, so results are close but not identical.
- On simulated learners it matched the official optimizer's held-out log loss to within about 0.002, but it has not been compared on real review data.
- Gains are often small. Expect "not clearly better" fairly often, especially with fewer than a few thousand reviews.
- Hard and Easy weights (`w1`, `w3`, `w15`, `w16`) stay put until you have at least 30 relevant reviews.
- Before each run the optimizer checks its memory model against the installed ts-fsrs and refuses to run if they disagree.

## Your data

Everything is in two JSON notes. `srs-state` holds `cards` (the FSRS state of each card), `logs` (every review: card, time, grade, previous state, seconds taken) and a revision counter used to detect concurrent saves. `srs-settings` holds your settings. Keeping them apart means a reset or restore of one doesn't touch the other. Nothing leaves your Trilium. Back it up like any other note: `srs-state` keeps a bounded revision history (`#versioningLimit=20`) and **Settings → Export backup** downloads a JSON snapshot of state and settings. Card state is pruned on load for cards that no longer exist (for example after removing `#flashcards` from a note, deleting it, or editing a question), so re-adding a card later starts fresh; pruning is skipped with a warning if any `#flashcards` note could not be read (for example a protected note while locked). If `srs-state`, `srs-settings` or a library note is protected and the protected session is locked, the page refuses to start with a clear message and changes nothing. Review logs are append-only for the weight optimizer, so the state note will grow over time; there is no automatic pruning of `logs` (remove old entries manually only if you accept losing that history for optimization/statistics).

Saves use a compare-and-swap on the state revision counter and also check that the state content still matches the snapshot the page last loaded or saved (ignoring JSON formatting and key order). If the state note changed elsewhere, even without bumping `rev`, the page shows a conflict banner with a reload hint instead of overwriting the newer data. Card HTML is sanitized as passive formatting: scripts, forms, buttons, inputs, event handlers, inline styles and `data-*` attributes are stripped, and only the plugin's `fc-cloze` classes are kept, so note content cannot trigger the review or settings controls.

## Updating

Importing the zip again creates a second `Flashcards` tree with empty `srs-state` and `srs-settings` notes. To keep your history and settings, copy the content of your old `srs-state` and `srs-settings` notes into the new ones, then delete the old tree. Alternatively, replace the code/library notes from the new package **all together** (`Review UI`, `review.js`, `optimizer`, `ts-fsrs`, `dompurify`): `review.js` contains the SHA-256 pins for every library, so a half-updated library set is rejected rather than executed.

## Building from source

Requirements: Python 3 and network access (the build downloads exact pinned `ts-fsrs` and `DOMPurify` UMD bundles from jsDelivr; Node 20+ for the test suite).

```bash
python3 build.py            # fetch/verify pinned libraries and write trilium-fsrs.zip
python3 build.py --offline  # verify and reuse cached src/ts-fsrs.js and src/dompurify.js
node --check src/review.js
node --check src/optimizer.js
node tests/model-check.cjs
npm ci
npm test
```

Pinned libraries (SHA-256 is verified before caching, before building, and again in the browser before execution):

| Library                    | Version   | SHA-256                                                                     |
| -------------------------- | --------- | --------------------------------------------------------------------------- |
| `ts-fsrs`                  | 5.4.2     | `59b7444121d0aae5bb969097ed95df38eff4a4f878e459703c63720f6b6a176b`          |
| `dompurify`                | 3.5.2     | `4393b00a2550753ce7ea2b54034f88d9a0759242af9d28c4315823ee52aaf4f9`          |
| `optimizer.js` (this repo) | 1.0.0rc-3 | hash injected into `review.js` and recorded in the About note at build time |

`build.py` writes a Trilium ZIP export (`!!!meta.json` format 2) with fixed note IDs, the labels, and the `~renderNote` relation already set. It injects the pinned versions and SHA-256 hashes into `review.js` when writing the zip (the source file keeps placeholders). To add another external library, add a pinned entry to `PACKAGES` in `build.py`, give it a `#fcLib` note, and add its pin to `review.js`.

Layout:

```
src/review.js       the app (parser, FSRS scheduling, load balancer, review/statistics/settings UI)
src/review-ui.html  page skeleton and CSS (uses Trilium theme variables)
src/optimizer.js    FSRS-6 weight optimizer
src/srs-state.json  empty state
src/srs-settings.json empty settings
build.py            builds the importable zip and verifies pinned hashes
tests/              model check and jsdom regression suite
```

### CI

`.github/workflows/build.yml` builds the package on every push and pull request with exact pinned library versions, runs the model check and the jsdom test suite (`npm ci` + `npm test`), verifies the archive layout plus library hashes/versions and that no build placeholders remain, and uploads `trilium-fsrs.zip` as a workflow artifact. Actions are pinned to commit SHAs. Pushing a tag such as `v1.0.0` also publishes it as a GitHub release.

## Credits

- [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2 (MIT), bundled into the package at build time.
- [DOMPurify](https://github.com/cure53/DOMPurify) 3.5.2 (MPL-2.0 OR Apache-2.0), bundled for card HTML sanitization.
- The FSRS algorithm and the official optimizer, [fsrs-rs](https://github.com/open-spaced-repetition/fsrs-rs) (BSD-3-Clause): the weight optimizer is a JavaScript re-implementation of its FSRS-6 training procedure.
- [Anki](https://github.com/ankitects/anki) (AGPL-3.0-or-later): the load balancer, fuzz ranges and sibling handling are ported from its scheduler.

The full notices are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and inside the package.

## License

Copyright (C) 2026 dnx04. Licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). This matches the license of the Anki scheduler code the load balancer is ported from.

In short: you may use, study, modify and share this project, but if you distribute a modified version, or let others use one over a network, you must make the corresponding source available under the same license (see section 13 of the license). Third-party components keep their own licenses, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
