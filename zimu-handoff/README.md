# Zìmù: handoff for Claude Code

Everything needed to build **Zìmù**, a Chrome extension that turns Netflix's Chinese subtitles into a clickable side panel for learning Mandarin.

## What's here
| Path | What it is |
|---|---|
| `SPEC.md` | What to build and how: architecture, Netflix subtitle details, dictionary, behaviour, tests |
| `DESIGN.md` | The visual spec: tokens, type, spacing, components, copy |
| `mockups/index.html` | All six screens (3 screens × light/dark). Open in a browser |
| `mockups/watching.html`, `saved.html`, `connect.html` | Reference screens in plain HTML/CSS. Add `?theme=dark`. The watching screen is clickable |
| `mockups/tokens.css`, `mockups/panel.css` | Exact styles. Copy these into the extension |
| `mockups/screenshots/` | 2× renders of every screen and state |
| `mockups/design-canvas-source/` | Original design-tool files (reference only) |
| `assets/` | Mascot SVGs (light/dark), paw icon, toolbar icons (16/32/48/128 PNG) |

## How to start
Put this folder in the repo (e.g. as `docs/zimu/`), then give Claude Code this prompt:

> Read `docs/zimu/README.md`, `docs/zimu/SPEC.md` and `docs/zimu/DESIGN.md`, and look at `docs/zimu/mockups/` and its screenshots. Build the Zìmù Chrome extension (v1 scope in SPEC.md §1) in this repo. The side panel must look exactly like the mockups: copy `mockups/tokens.css` and `mockups/panel.css` into the extension and reuse the mockup markup and class names. Bundle the fonts locally as DESIGN.md says. Start with the subtitle pipeline (SPEC §4–5) and the dictionary (§6) with tests, then the panel UI, then saved words. Ask me before changing the design.

## Order of work
1. Manifest, background, empty side panel that opens from the toolbar.
2. MAIN-world hook + bridge: log the Netflix track list and the current time in the panel.
3. Subtitle parsing, current line, transcript.
4. Dictionary, segmentation, pinyin, and the word card (pause on click, resume on close).
5. Pickers, English line, pinyin toggle, controls, keyboard shortcuts.
6. Saved words, CSV export, theme switch.
7. Visual pass against `mockups/screenshots/` in both themes.

## Loading it in Chrome
`chrome://extensions` → turn on Developer mode → **Load unpacked** → pick the extension folder. Open a Netflix episode, then click the Zìmù toolbar icon. If Netflix was already open, reload that tab once.

## Licenses
- CC-CEDICT dictionary data: CC BY-SA 4.0 (ship its license with `data/`).
- Nunito and Noto Serif SC: SIL Open Font License.
- Mascot and icons: original to this project.
