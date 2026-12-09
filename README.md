# Zìmù

A Chrome extension (Manifest V3) for learning languages from Netflix, YouTube, Viki and (opt-in) other video sites. A side panel shows the current subtitle line; every word is clickable (reading, definitions, dictionary form, character breakdown), clicking pauses the video, and words can be saved and exported for Anki.

**Languages:** Chinese (Mandarin, pinyin), Cantonese (Jyutping), Japanese (romaji), Korean (romanization), Spanish, French, Italian, Portuguese, German. Pick a subtitle track in that language in the panel; the English line comes from Netflix's English track.

The design and build spec live in `zimu-handoff/` (`SPEC.md`, `DESIGN.md`, `mockups/`).

## Load it
1. `chrome://extensions` → Developer mode → **Load unpacked** → pick the **`extension/`** folder (about 21 MB; everything else in the repo is tooling).
2. Open a Netflix episode and click the Zìmù toolbar icon. If Netflix was already open, reload that tab once.

Chinese works offline straight away (`data/cedict.txt` is bundled). Every other language downloads its dictionary pack the first time you pick a track in it, then works offline.

## Sites
Each site has a small adapter; everything else (panel, dictionaries, on-video line) is shared.

| Site | Adapter (isolated) | Page script (MAIN) | Subtitles from |
|---|---|---|---|
| Netflix | `content/sites/netflix.js` | `content/main/netflix.js` | the manifest (v4 `textTracks`, full hydration requested) |
| YouTube | `content/sites/youtube.js` | `content/main/youtube.js` | caption tracks in the player response; files fetched by reusing the player's own tokened caption request (YouTube requires its proof-of-origin token since 2025). Videos without English get YouTube's machine translation as the English line. |
| Viki | `content/sites/generic.js` + `viki.js` | `content/main/sniff.js` | subtitle files / subtitle lists noticed as the player loads them, plus `<video>` text tracks (not verified on live episodes: they need an account) |
| Other sites | `content/sites/generic.js` | `content/main/sniff.js` | the same, enabled with **Other video sites** on the Not connected screen (asks for access to all sites; registered dynamically by `background.js`) |

`content/core.js` is the shared bridge: ports to the panel and on-video line, playback, fetch relay, and placing the on-video line over the player (its own box on YouTube), lifted above each site's controls.

## On the video
Turn on **Show on video** in the panel (under the pickers) to put the clickable line on the video itself, like normal subtitles; it also works in fullscreen. Netflix's own subtitles are hidden while it's on, clicking a word opens the card above the line, and the panel keeps showing the line too, with the transcript, saved words and track settings (track, pinyin and English-line choices stay in sync both ways).
- How: `content/netflix-bridge.js` frames `overlay/overlay.html` (an extension page, listed in `web_accessible_resources`) over the bottom of the player and moves it into the fullscreen element when needed. The page runs `panel/panel.js` in overlay mode and connects to the bridge like the panel does (it finds its tab via `whoami` in `background.js`), and reports its height so the frame fits.
- While Netflix's player controls are showing, the line lifts above them (the bridge watches for the controls' `data-uia` elements every 120 ms; if Netflix renames them it falls back to lifting for 3 s after mouse movement), then drops back down.
- Switching to or from fullscreen reloads the frame (the dictionary comes from cache), so an open word card closes.

## Language packs (built in the cloud)
- `.github/workflows/packs.yml` builds the packs on GitHub Actions (monthly, or **Actions → Build language packs → Run workflow**) and publishes them to the [`packs` release](https://github.com/DanielHu2018/zimu/releases/tag/packs) with an `index.json` (file, size, SHA-256 for each pack).
- The panel (`panel/packs.js`) downloads a pack on first use, checks its SHA-256, and caches it in Cache Storage. A new build is picked up automatically (the index changes the hash).
- Pack contents (`lib/pack.js` container, gzipped):

| Pack | Data | Words split by | Reading |
|---|---|---|---|
| `yue` | CC-Canto + CC-CEDICT Cantonese readings, Noto Serif HK | longest dictionary match | Jyutping in context (to-jyutping) |
| `ja` | JMdict, KANJIDIC2, kuromoji IPADIC, Noto Serif JP | kuromoji, verbs regrouped with endings | romaji (Hepburn, from the spoken form) |
| `ko` | Wiktionary (kaikki.org) + conjugation tables, Noto Serif KR | spaces; particles and endings stripped to the lemma | Revised Romanization |
| `es` `fr` `it` `pt` `de` | Wiktionary (kaikki.org), inflected forms → lemma | letters; elisions (l'homme) split | – |

- Build locally instead: `npm run build:packs [ids...]` (downloads sources into `.data-cache/`, writes `dist-packs/` and unpacked copies in `build/packs/` used by the tests). To try them, serve the repo (`python -m http.server`) and open `/extension/panel/panel.html?demo&packs=local`.

## Develop
- `npm test`: node tests for subtitle parsing, dictionaries, every language engine (those needing a built pack skip if it isn't there) and the MAIN-world hooks.
- `npm run build` regenerates the bundled Chinese dictionary, fonts and `vendor/` (kuromoji with a small loader patch, to-jyutping).
- `npm run test:e2e` loads the unpacked extension in Chromium on a fake Netflix page and checks the on-video line end to end.
- Preview without Netflix: open `panel/panel.html?demo` inside the extension, or serve the repo (`python -m http.server`) and open `/extension/panel/panel.html?demo`. Params: `lang=yue|ja|ko|es|fr|it|pt|de`, `packs=local`, `theme=dark`, `pinyin=on`, `english=shown|off`, `select=<word>`, `tab=saved`, `saved=demo`, `connected=off`, `playing=1`, `t=<seconds>`.

## Netflix subtitle capture (differs from SPEC.md §4)
SPEC.md §4 describes Netflix's older manifest (`timedtexttracks[]` / `ttDownloadables`). In mid-2026 Netflix moved to a v4 manifest:
- Subtitle tracks are in `textTracks[]`, and their files are in `downloadables` (an array of `{ contentProfile, urls }` or a format-keyed object).
- By default only the subtitle track selected in Netflix's player gets download URLs ("partial hydration"). `content/netflix-main.js` sets `supportsPartialHydration: false` on the manifest request so every language, including English, comes with files.
- `content/netflix-main.js` reads both shapes, merges later manifests for the same title, and, if no manifest is understood, falls back to reading tracks from Netflix's player objects (`getTimedTextTrackList()` plus a bounded search for `{ trackId, urls }`).
- When capture fails, the panel console logs `[Zìmù] page script status …` (hooks installed, manifests seen, field names of any manifest it didn't recognise), and the Netflix page console logs `[Zìmù] subtitle tracks found …` on success.

## Layout
The extension is everything under `extension/` (load that folder). Its ID is pinned by the public `key` in `extension/manifest.json`, so it stays `ffpbbaaipknjnkpaakjlabhpkadphdpn` wherever the folder lives. Saved words move between installs with **Export for Anki** → **Import** on the Saved tab.

| Path (under `extension/` unless noted) | |
|---|---|
| `manifest.json`, `background.js` | MV3 manifest; toolbar click opens the side panel |
| `content/netflix-main.js` | MAIN world: requests WebVTT, reads subtitle tracks, seeks via Netflix's player API |
| `content/netflix-bridge.js` | Isolated world: port to the panel, playback time, play/pause, DOM-line fallback |
| `overlay/` | The on-video line (`overlay.html` reuses the panel's markup; `overlay.css` styles it over video) |
| `panel/` | Side panel (`panel.css` = mockup `tokens.css` + `panel.css` + a marked additions block); `packs.js` downloads packs, `engines.js` loads a language engine |
| `lib/` | Subtitles, the CEDICT core, `pack.js`, and `langs/` (registry plus one engine per language family) |
| `vendor/` | kuromoji (patched loader) and to-jyutping, copied by `scripts/vendor.mjs` |
| `scripts/`, `tests/` (repo root) | Bundled data/fonts builders, `build-packs.mjs` and `packs/*.mjs` (one converter per pack) |

## Licenses
CC-CEDICT: CC BY-SA 4.0 (`data/CEDICT-LICENSE.txt`). Nunito, Noto Serif SC/HK/JP/KR, Noto Serif: SIL OFL (`fonts/LICENSE-*`, and inside packs). kuromoji: Apache-2.0; to-jyutping: BSD-2-Clause (`vendor/`). Pack data licenses (CC-Canto/CC-CEDICT CC BY-SA, JMdict/KANJIDIC2 CC BY-SA 4.0, Wiktionary CC BY-SA 4.0 + GFDL) ship inside each pack as `LICENSE.txt`.
