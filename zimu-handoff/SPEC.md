# Zìmù: build spec

A Chrome extension (Manifest V3) for learning Chinese from Netflix. While a show plays, a side panel shows the current Chinese subtitle line. Every word is clickable: clicking one pauses the video and shows pinyin, English definitions, measure words and a per-character breakdown. Words can be saved and exported to Anki.

Personal tool, desktop Chrome only. No backend, no accounts, no API keys, no paid services.

## 1. Scope

### v1 (build this)
- Netflix only (`https://www.netflix.com/watch/*`).
- Side panel with three screens, matching `mockups/` exactly:
  - **Watching** (`mockups/watching.html`): track pickers, the current line with clickable words, a pinyin toggle, a blurred English line, prev/replay/play-pause/next controls, the word card, and a scrollable transcript.
  - **Saved words** (`mockups/saved.html`): a list with the source sentence, English, episode/timestamp, remove, and "Export for Anki".
  - **Not connected** (`mockups/connect.html`): shown when the active tab isn't Netflix, or no subtitles have been detected yet.
- Light theme (default) and dark theme. Store the choice in `chrome.storage.local`.
- Offline dictionary (CC-CEDICT) bundled in the extension.

### Later (do not build yet)
- An "Explain" button that uses Chrome's built-in AI (Prompt API / Gemini Nano) to explain the line in context. Note: Chrome's docs list Chinese as unsupported, so this needs testing. See §9.
- Viki, iQIYI and YouTube support.

## 2. Project layout (suggested)

```
manifest.json
background.js                 # opens the side panel on toolbar click
content/netflix-main.js       # MAIN world: reads Netflix's subtitle tracks, seeks the player
content/netflix-bridge.js     # isolated world: talks to the side panel, reports playback time
panel/panel.html              # side panel UI (port the mockups)
panel/panel.css               # = mockups/tokens.css + mockups/panel.css
panel/panel.js                # state, rendering, port messaging
lib/subtitles.js              # WebVTT + TTML parsers, cue lookup
lib/dictionary.js             # load CC-CEDICT, lookup, segmentation
lib/pinyin.js                 # numbered pinyin -> tone marks
data/cedict.txt               # generated from cedict-json (see §6)
fonts/                        # Nunito + Noto Serif SC woff2, bundled (see DESIGN.md)
icons/icon16.png ... icon128.png   # from assets/
tests/                        # node tests for lib/*
```

Plain JS (ES modules in the panel) with no framework or build step. That keeps loading it unpacked trivial. TypeScript plus a bundler is fine if you prefer, but keep `chrome://extensions → Load unpacked` working.

## 3. manifest.json

- `manifest_version: 3`
- `permissions`: `["sidePanel", "storage"]`. Do **not** add `tabs`, because host permissions already expose Netflix tab URLs.
- `host_permissions`: `https://www.netflix.com/*`, `https://*.nflxvideo.net/*`, `https://*.nflxso.net/*`
- `side_panel.default_path`: `panel/panel.html`
- `action` with icons. `background.service_worker` calls `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`.
- Two content scripts on `https://www.netflix.com/*`, both `run_at: "document_start"`:
  - `content/netflix-main.js` with `"world": "MAIN"`
  - `content/netflix-bridge.js` (isolated world, the default)

## 4. Getting Netflix's subtitles (the critical part)

**Important:** Netflix often renders Chinese subtitles as **images** in the browser, so reading the on-screen DOM is not reliable. Get the subtitle *file* instead.

### 4.1 MAIN-world script (`netflix-main.js`)
Runs inside Netflix's page at document_start:

1. **Ask Netflix for text subtitles.** Wrap `JSON.stringify`. When the object being stringified (search up to 2–3 levels deep, objects only) contains a `profiles` array of strings that look like player profiles (`/^(playready|heaac|xheaac|ddplus|h264|hevc|vp9|av1|dfxp|simplesdh|imsc|nflx-cmisc|webvtt)/i`), push `"webvtt-lssdh-ios8"` if it's missing. That makes the manifest include WebVTT text tracks.
2. **Read the manifest.** Wrap `JSON.parse`, and also `Response.prototype.json`, which doesn't go through `JSON.parse`. Look for an object with an array `timedtexttracks`: check the value itself, `.result`, `.result[0]`, `.data`, then one level of keys. Do NOT search deeply, because Netflix parses big objects constantly.
3. For each track (skip `isNoneTrack`), extract:
   - `language` (e.g. `zh-Hans`, `zh-Hant`, `en`), `languageDescription`, `rawTrackType` (subtitles / closedcaptions), `isForcedNarrative`
   - URLs from `ttDownloadables[fmt]` for fmt in `webvtt-lssdh-ios8`, `dfxp-ls-sdh`, `simplesdh`. Handle both shapes: `downloadUrls` (object of cdnId → url) and `urls` (array of `{url}`).
   - Mark a track as `imageOnly` if it has downloadables but none of those text formats.
4. Post `{ type: 'tracks', movieId, tracks }` to the isolated script with `window.postMessage`. Use a tag field, e.g. `{ zimu: 'main', ... }`. Dedupe repeats.
5. Listen for commands from the bridge:
   - `seek(seconds)`: use Netflix's player API. **Never set `video.currentTime`, because it crashes Netflix's player.**
     ```js
     const vp = netflix.appContext.state.playerApp.getAPI().videoPlayer;
     const ids = vp.getAllPlayerSessionIds();
     const id = ids.find(s => s.startsWith('watch')) ?? ids.at(-1);
     vp.getVideoPlayerBySessionId(id).seek(ms);
     ```
   - `fetch(url)`: a fallback that fetches a subtitle URL from page context if the panel's fetch fails.
6. Wrap every hook in try/catch. A bug here must never break Netflix.

### 4.2 Isolated bridge (`netflix-bridge.js`)
- Store tracks by `movieId`. Pick the current movie from `location.pathname` (`/watch/<id>`). Netflix prefetches the next episode's manifest, so don't just use the latest one. Fall back to the most recent if no match.
- Accept a `chrome.runtime.onConnect` port named `zimu` from the side panel. Send:
  - `state` (`movieId`, tracks for that movie, title if found) on connect, on new tracks, and on URL change (Netflix is a single-page app: poll `location.href` about every 500 ms)
  - `time` (`video.currentTime`, `paused`) about every 150 ms while a port is connected
  - `domline` (text of `.player-timedtext-text-container`) as a fallback for titles where no text track exists
- Handle `pause` / `play` with `video.pause()` / `video.play()` (those are safe), `seek` by forwarding to the MAIN script, and `pageFetch` by forwarding to MAIN and replying with the result.
- Use the last `<video>` element on the page, and re-query it each tick, since Netflix replaces it.

### 4.3 Side panel connection
- On open, on `chrome.tabs.onActivated`, and on `chrome.tabs.onUpdated` (status `complete` or a URL change): find the active tab in the current window. If its URL isn't Netflix, show **Not connected**.
- Otherwise call `chrome.tabs.connect(tabId, { name: 'zimu' })`. If the port disconnects immediately (no receiver), the tab was open before the extension loaded: show **Not connected**. Its "Reload the Netflix tab" button calls `chrome.tabs.reload(tabId)`.
- Fetch subtitle files from the panel (the extension page has host permissions, so there are no CORS problems). Try each URL and format in order, then fall back to `pageFetch`.

## 5. Subtitles (`lib/subtitles.js`)
- `parseVTT(text)`: handle `WEBVTT`, `NOTE`, cue ids, `hh:mm:ss.mmm` or `mm:ss.mmm`, and cue settings after the end time. Strip tags (`<c.bg_transparent>…`) and decode entities including `&lrm;` `&rlm;` `&nbsp;` and numeric ones. Remove bidi control chars.
- `parseTTML(xml)`: `<p begin end>`, tick times (`123t` with `ttp:tickRate`, default 10,000,000), clock times, `s`/`ms`. Turn `<br/>` into a newline.
- Merge cues with identical start and end (join with a newline), then sort by start.
- `cueIndexAt(cues, t)`: binary search for the last cue with `start ≤ t`.
- **UX rule:** keep showing the most recent line during gaps between cues, so the user can still click it after it disappears from the video.
- English line: join the English cues that overlap the current Chinese cue's time range.

## 6. Dictionary (`lib/dictionary.js`, `lib/pinyin.js`)
- Data: CC-CEDICT via the npm package `cedict-json` (CC-BY-SA 4.0, about 124k entries). Add a small script, e.g. `scripts/build-dict.mjs`, that converts it to `data/cedict.txt`, one entry per line: `traditional\tsimplified\tpinyin\tdef1\tdef2…` (about 9 MB). Ship the license file with it.
- Load once in the panel. Index by simplified **and** traditional, so zh-Hant tracks work.
- Rank entries for a key: lowercase pinyin first (capitalised pinyin = proper nouns), and push "variant of…", "old variant of…" and "see …" entries down.
- **Segmentation:** bidirectional maximum matching over runs of Han characters (`/\p{Script=Han}/u`), with a max word length of about 8. Pick the result with fewer segments, then fewer single characters, then backward. Non-Han runs (punctuation, Latin) are not clickable. Iterate by code point (`Array.from`), not UTF-16 units.
- **Pinyin:** convert numbered pinyin to tone marks (`dian4 ying3` → `diàn yǐng`). Mark `a`/`e` first, then the `o` in `ou`, else the last vowel. `u:` and `v` become `ü`. Tone 5 has no mark.
- **Definition cleanup for display:**
  - `CL:部[bu4],片[pian4]` becomes the card's "Measure words: 部 bù · 片 piàn" line (and is removed from the definitions list).
  - `trad|simp[pin1 yin1]` references become `simp (pīnyīn)`.
- **Card contents** (see the mockup): the word, pinyin, numbered definitions (cap at about 6), measure words if any, and for multi-character words a 2-column grid of character tiles (character, pinyin, first 2–3 meanings). If the clicked segment has several readings (different pinyin), show each as its own block. Also list other dictionary words starting at the same position (shorter or longer). That covers mis-segmentation.

## 7. Panel behaviour
- **Click a word:** select it (peach highlight), show the card, and pause the video if it's playing. Remember that *we* paused it.
- **Close the card** (× or Esc): hide it, and resume playback if we paused it.
- **Pinyin switch:** shows pinyin above every word. Persist it.
- **English line:** the "English line" picker offers Blurred (tap to reveal, the default), Shown and Off. Persist it.
- **Controls:** Previous line = seek to the previous cue's start; Replay = seek to the current cue's start; Play/Pause toggles (the icon reflects state); Next = the next cue's start. Disable seek controls in DOM-fallback mode.
- **Transcript:** all cues, with the current one highlighted (`aria-current`). Clicking a row seeks to it. Auto-scroll keeps the current row in view, and pauses for about 4 s after the user scrolls manually. Words in transcript rows don't need to be clickable in v1.
- **Subtitles picker:** lists Chinese tracks first (language starting `zh`, `yue` or `cmn`, or a label containing "Chinese"/中文), then the others, plus "On-screen text (fallback)". Default to the first Chinese track with text formats, preferring `zh-Hans` and non-forced subtitles over CC. If the chosen track is image-only, show an inline message saying Netflix only provides image subtitles for that track.
- **Header:** the subtitle line shows "Netflix · S1 E4" when the title or episode can be found (`[data-uia="video-title"]`), otherwise "Netflix".
- **Saved:** `chrome.storage.local` holds `{ word, pinyin, defs (first 3), sentence, english, where (episode label + mm:ss), movieId, savedAt }`. "Saved N" in the tab shows the count. Remove deletes one. Export downloads a CSV (Word, Pinyin, Meaning, Sentence, English, Where) with a UTF-8 BOM so Anki and Excel read the Chinese correctly. Save on the card toggles, and its heart fills when saved.
- **Keyboard** (when the panel has focus): Space play/pause, ←/→ previous/next line, R replay, P pinyin, Esc close card.
- **Theme:** light default. Add a small control for switching (e.g. in a settings menu or by clicking the logo). This control isn't in the mockups, so keep it unobtrusive and in the same style.

## 8. Testing
- Node tests (`node --test`) for: VTT and TTML parsing (tags, entities, tick times, merging), `cueIndexAt`, pinyin conversion (including `lü4`, `nu:3`, `r5`), segmentation (e.g. 我们明天一起去看电影吧 → 我们/明天/一起/去/看/电影/吧), and definition cleanup.
- A test for the MAIN-world hooks: in a browser page (Playwright) or with a stubbed `window`, check that `JSON.stringify` of a fake manifest request gains the webvtt profile, and that `JSON.parse` of a fake manifest posts the expected tracks.
- **Visual check:** open `mockups/index.html` beside the real panel. Spacing, colours, radii and type should match `mockups/screenshots/` in both themes.
- Manual on Netflix: try several titles with Chinese subtitles, including one that was open before the extension was installed (it should show Not connected until you reload). Switch episodes without reloading and check the transcript changes.

## 9. Later: "Explain" button (Prompt API)
Leave room in the card's action row for it. When you build it: feature-detect `LanguageModel`, check `LanguageModel.availability()` with the same options as `create()`, start the download only on a user click, and send the Chinese line, the word, its CC-CEDICT definitions and the English line. Ask for a short English explanation. Stream it with `promptStreaming()`. Chinese isn't an officially supported language, so handle `NotSupportedError` gracefully. It needs a desktop with 22 GB free disk space and more than 4 GB of GPU memory (or 16 GB RAM with 4+ CPU cores).
