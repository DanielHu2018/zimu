# Zìmù

A Chrome extension (Manifest V3) for learning Mandarin from Netflix. A side panel shows the current Chinese subtitle line; every word is clickable (pinyin, definitions, measure words, character breakdown), clicking pauses the video, and words can be saved and exported for Anki.

The design and build spec live in `zimu-handoff/` (`SPEC.md`, `DESIGN.md`, `mockups/`).

## Load it
1. `chrome://extensions` → Developer mode → **Load unpacked** → pick this folder.
2. Open a Netflix episode and click the Zìmù toolbar icon. If Netflix was already open, reload that tab once.

`data/cedict.txt` and `fonts/` are generated and committed, so no build is needed to load it. To regenerate: `npm install && npm run build`.

## Develop
- `npm test`: node tests for subtitle parsing, pinyin, segmentation, dictionary cleanup and the MAIN-world hooks.
- Preview without Netflix: open `panel/panel.html?demo` inside the extension, or serve the repo (`python -m http.server`) and open `/panel/panel.html?demo`. Params: `theme=dark`, `pinyin=on`, `english=shown|off`, `select=电影`, `tab=saved`, `saved=demo`, `connected=off`, `playing=1`, `t=<seconds>`.

## Netflix subtitle capture (differs from SPEC.md §4)
SPEC.md §4 describes Netflix's older manifest (`timedtexttracks[]` / `ttDownloadables`). In mid-2026 Netflix moved to a v4 manifest:
- Subtitle tracks are in `textTracks[]`, and their files are in `downloadables` (an array of `{ contentProfile, urls }` or a format-keyed object).
- By default only the subtitle track selected in Netflix's player gets download URLs ("partial hydration"). `content/netflix-main.js` sets `supportsPartialHydration: false` on the manifest request so every language, including English, comes with files.
- `content/netflix-main.js` reads both shapes, merges later manifests for the same title, and, if no manifest is understood, falls back to reading tracks from Netflix's player objects (`getTimedTextTrackList()` plus a bounded search for `{ trackId, urls }`).
- When capture fails, the panel console logs `[Zìmù] page script status …` (hooks installed, manifests seen, field names of any manifest it didn't recognise), and the Netflix page console logs `[Zìmù] subtitle tracks found …` on success.

## Layout
| Path | |
|---|---|
| `manifest.json`, `background.js` | MV3 manifest; toolbar click opens the side panel |
| `content/netflix-main.js` | MAIN world: requests WebVTT, reads `timedtexttracks`, seeks via Netflix's player API |
| `content/netflix-bridge.js` | Isolated world: port to the panel, playback time, play/pause, DOM-line fallback |
| `panel/` | Side panel (`panel.css` = mockup `tokens.css` + `panel.css` + a marked additions block) |
| `lib/` | `subtitles.js`, `dictionary.js`, `pinyin.js` (pure, shared by panel and tests) |
| `scripts/` | `build-dict.mjs` (CC-CEDICT → `data/cedict.txt`), `build-fonts.mjs` (@fontsource → `fonts/`) |

## Licenses
CC-CEDICT: CC BY-SA 4.0 (`data/CEDICT-LICENSE.txt`). Nunito, Noto Serif SC: SIL OFL (`fonts/LICENSE-*`).
