# Zìmù: notes for Claude Code

Chrome extension (MV3) for learning languages from video subtitles: a side panel (and an optional
on-video line) shows the current subtitle line with clickable words, readings, a word card, a
transcript and saved words. Repo: https://github.com/DanielHu2018/zimu (branch `master`).
The user built it from the design handoff in `zimu-handoff/` (SPEC.md, DESIGN.md, mockups);
ask before changing the design.

## Where things are
- **Load in Chrome:** `chrome://extensions` → Load unpacked → the **`extension/`** folder (not the
  repo root). ID is pinned by the manifest `key`: `ffpbbaaipknjnkpaakjlabhpkadphdpn`.
- `extension/content/core.js` shared bridge (isolated world); site adapters in
  `extension/content/sites/` (netflix, youtube, generic, viki = generic + overrides); page-world
  scripts in `extension/content/main/` (netflix, youtube, sniff for Viki/other sites).
- `extension/panel/` side panel (`panel.js` also runs as the on-video line in
  `extension/overlay/overlay.html`, `MODE === 'overlay'`). `platform.js` wraps Chrome APIs and has a
  `?demo` mode. `packs.js` downloads language packs, `engines.js` loads a language engine.
- `extension/lib/langs/` one engine per language family (zh/yue, ja, ko, latin) + `registry.js`,
  `category.js` (word types). Chinese dictionary is bundled (`extension/data/cedict.txt`).
- Other languages are downloadable packs built by `.github/workflows/packs.yml` (monthly / on
  demand) and published to the `packs` release with `index.json` (SHA-256 per pack).
- `scripts/` builders (bundled dict/fonts/vendor, `build-packs.mjs` + `scripts/packs/*`), `tests/`.
- Small pure modules in `extension/lib/` with unit tests: `playback.js` (speed steps, pause after
  each line), `speech.js` (TTS voice pick), `sync.js` (saved-word sync merge), `levels.js`
  (HSK/JLPT/frequency tags), `review.js` (flashcard scheduler), `quiz.js` (comprehension checks).
- Quiz: the live check is shared via storage key `quiz` so sidebar and on-video line show the
  same question; only one view runs it (`quizRunner()`: the overlay when it's on, else the
  sidebar). Demo: `?demo&quizEvery=1` asks on every line (the demo episode is 6 lines).
- Tour: `panel/tour.js` + `TOUR_STEPS` in panel.js; auto-starts once (`settings.tourDone`), never
  in demo unless `?demo&tour`. Adding a panel feature? Add a tour step for it.
- Toolbar badge = saved words due (background.js, `alarms` every 30 min).
- Sync (background.js only): saved `zs:*` (60 KB), known `zk:*` (26 KB, compact text), progress
  per computer `zp:<deviceId>` (others summed into local `statsOthers`). Settings gear: theme,
  quiz frequency, badge, sync on/off, JSON backup/restore, resets, CSV export.
- Anki export = real .apkg (`lib/apkg.js` + `lib/zip.js`, sql.js vendored; manifest CSP allows
  `wasm-unsafe-eval`). Stable note guid from word+sentence so re-imports update.
- Chrome Web Store: `npm run package` -> dist/zimu-<version>.zip (drops the manifest `key`); listing text,
  permission justifications and privacy policy in `store/`; `node store/screenshots.mjs` (repo served on
  :8765) regenerates the 1280x800 screenshots and promo tile. Bump `version` in the manifest per upload.
- Cantonese tags: yue pack `freq.txt` counted from HKCanCor (`scripts/lib/levels.mjs`).
- `background.js` is an ES module; it alone mirrors saved words to `chrome.storage.sync`.
- Difficulty data: `extension/data/hsk.txt` (bundled, `npm run build:hsk`); JLPT and subtitle
  frequency ship in packs as `levels.txt` / `freq.txt` (`scripts/lib/levels.mjs`).

## Commands
- `npm test`: unit tests (some need `build/packs/*`; built by `npm run build:packs`, skipped otherwise).
- `npm run test:e2e`: loads `extension/` in Playwright's Chromium on a fake Netflix page
  (Netflix-only CORS, sidebar + on-video line together), then checks saved-word sync.
  **Run it after any panel/content change.**
- `npm run build` (bundled dict, fonts, vendor), `npm run build:packs [ids]`.
- Demo preview: serve the repo (`python -m http.server`) and open
  `/extension/panel/panel.html?demo&lang=ja&packs=local&pinyin=on` (params in README).
- Kill only your own test server (track its PID). Never `taskkill /IM python.exe`.

## Gotchas learned the hard way
- **Escaping in scripted edits:** Python/sed edits have written literal control characters
  (`\b` → backspace, `\00a0` → NUL) into source. `tests/source-hygiene.test.js` now catches this;
  prefer the Edit tool for anything with backslashes.
- Shared panel code runs in the overlay too: guard sidebar-only DOM (missing ids resolve to a
  detached stub; `.closest()` on a stub returns null and once crashed the overlay).
- Netflix: mid-2026 v4 manifest (`textTracks`/`downloadables`); `supportsPartialHydration: false`
  is set so every language has files. Never set `video.currentTime` on Netflix (seek via MAIN).
- YouTube: caption files need the player's proof-of-origin token; `main/youtube.js` reuses the
  player's own timedtext request (swapping lang/tlang/fmt). Headless Chromium gets empty captions
  unless the user agent is a normal Chrome one.
- The framed overlay can't read subtitle CDNs directly (page CORS), so it uses the bridge's
  page-fetch relay; bridge ids are bridge-wide (sidebar and overlay both number from 1).
- Overlay ↔ page messages use the real parent origin (`location.ancestorOrigins[0]`).
- `panel.js` renders during startup before later top-level `let`/`const` run: state that render
  code reads (speech, known/saved caches) must be declared near the top (TDZ errors otherwise).
- Native `<select>` menus can't be styled (the user wanted round ones): the speed control is a
  custom menu. The overlay card's `backdrop-filter` does blur the page through the iframe.

## Open items / unverified
- Viki: adapter not verified on live episodes (needs an account/region). Ask for the panel console
  `[Zìmù] tracks` line if it doesn't attach.
- "Other video sites": Chrome's <all_urls> permission prompt and dynamic registration untested
  (adapter itself tested on a fake site).
- Netflix controls `data-uia` selectors (for lifting the on-video line) unverified on real Netflix.
- Verified on real Netflix (Dec 2026): speed via `video.playbackRate`, the glass card's blur over
  the video, ignoring stale times after a seek (no line flicker), and the live quiz with the
  on-video line on (question shared between overlay and sidebar).
- JLPT / frequency tags need the packs rebuilt (packs workflow); until then only Chinese has tags.
  Cantonese has no tag source.
- Known words are local only (too big for sync storage); saved words sync (newest that fit).
- 啊 looking blue at 1x is Windows ClearType colour fringing, not a bug.
- Commit style: one commit per user-visible change, pushed to `master`, ending with the
  `Co-Authored-By` line.
