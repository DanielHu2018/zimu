# Zìmù: design spec

**Goal: the extension should look exactly like the mockups.** The source of truth, in order:

1. `mockups/tokens.css` and `mockups/panel.css`: exact colours, sizes, radii, spacing and fonts. **Copy these into the extension as they are** (`panel/panel.css`) and build the panel markup with the same class names as `mockups/*.html`. Don't re-derive values from the screenshots.
2. `mockups/watching.html`, `saved.html`, `connect.html`: the exact markup, inline SVG icons and copy. Open `mockups/index.html` to see all six screens.
3. `mockups/screenshots/*.png`: what it should look like (2× renders, 400×900 CSS px).
4. `mockups/design-canvas-source/*.dc.html`: the original design-tool files. Reference only; the plain HTML/CSS above is the same design and easier to port.

## Feel
Zen and cute, tiger-themed. Warm cream paper, persimmon/tiger orange, a round tiger-cub mascot, soft rounded shapes and plenty of breathing room. Calm, not flashy. No gradients, no emoji, no glassmorphism, no colored left-border cards.

## Colour tokens
| Token | Light | Dark | Used for |
|---|---|---|---|
| `--bg` | `#FBF5EA` | `#1A1613` | Panel background |
| `--surf` | `#F5EAD8` | `#241E19` | Now-playing card, tab track, saved cards, character tiles, steps |
| `--raised` | `#FFFDF8` | `#2D2620` | Word card, selects, active tab, round control buttons |
| `--line` | `#EADBC2` | `#3F352C` | Borders (selects, word card) |
| `--text` | `#2B211A` | `#F5ECDF` | Primary text |
| `--muted` | `#5A4A3C` | `#D2C3B0` | Secondary text, English line, icons in round buttons |
| `--dim` | `#725F4C` | `#A89886` | Labels, hints, timestamps, inactive tab |
| `--acc` | `#E9853A` | `#F0A060` | Orange fills: play button, primary buttons, switch on, mascot |
| `--acc-text` | `#9A4A08` | `#F2A866` | Orange *text*: pinyin, current time, selected word |
| `--tint` | `#FCE3CB` | `rgba(240,160,96,.16)` | Selected word, current transcript row, Save button, step numbers, highlight in saved sentence |
| `--on-acc` | `#2B211A` | `#241A12` | Text and icons on `--acc` |
| `--stripe` | `#3A2A1E` | `#2A1D14` | Mascot stripes, eyes, nose, mouth |
| `--off` | `#E2D0B4` | `#4A3F35` | Switch track (off) |
| `--shadow` | `rgba(120,80,40,.10)` | `rgba(0,0,0,.30)` | Active tab (`0 1px 2px`), word card (`0 6px 18px`) |

Mascot constants for both themes: cream `#FFF3E3` (inner ears, muzzle) and blush `#F4A98C` at 70% opacity.
**Rule:** orange used as text must be `--acc-text`, never `--acc`, because `--acc` fails contrast on cream.

## Typography
- **UI:** Nunito, weights 400/600/700/800.
- **Chinese:** Noto Serif SC, weights 400/500/700. Used for subtitle words, the card's headword, character tiles, transcript rows and saved sentences.
- **Bundle the fonts locally** (an extension should work offline and not call Google): `npm i @fontsource/nunito @fontsource/noto-serif-sc`, then copy the woff2 files and @font-face CSS into `fonts/`. Nunito latin and latin-ext is about 140 KB. Noto Serif SC at 3 weights is about 15 MB split into unicode-range chunks, which is fine for an unpacked extension, and the browser only loads the chunks it needs. (The mockups use Google Fonts links only for convenience.)

| Element | Size / weight / line-height |
|---|---|
| Brand "Zìmù" | 19 / 800 / 1.1 |
| Header subline, picker labels | 12 / 400–600 |
| Tabs | 13 / 700 |
| Subtitle word (hanzi) | 28 / 500 / 1.4, Noto Serif SC |
| Pinyin above words | 11 / 600 / 1.3 |
| English line | 14 / 400 / 1.45; hint 11 / 600 |
| Card headword | 34 / 700 / 1.1, Noto Serif SC; card pinyin 16 / 700 |
| Definitions | 14 / 400 / 1.45, numbered list |
| Character tile | hanzi 20 / 700; pinyin 12 / 700; meaning 12 / 400 / 1.35 |
| Section titles ("Transcript") | 14 / 800 |
| Transcript row | time 11 / 700 tabular; text 16 / 500 / 1.45 |
| Page title ("Saved words") | 22 / 800 |
| Empty-state H1 | 22 / 800; body 14 / 1.55 |

## Shape and spacing
- Radii: big cards 22 px (now-playing, word card); saved cards 20; steps 18; character tiles and transcript rows 14; selects and word buttons 12; tabs, buttons and switches are pills (999 px); round controls are circles.
- Panel side padding 14–20 px (cards use a 14 px margin, header 18 px, text sections 20 px).
- Round controls are 44 px (play 54 px). Every touch target is ≥ 32 px, and main controls are ≥ 44 px.
- The mockup frame is 400×900. The real side panel is resizable (min ~320 px wide). Make the panel fluid: full width and height, with the transcript and saved list scrolling. Long lines wrap; never cut off text.

## Components and states (see `panel.css`)
- **Word button:** transparent; hover = `--tint`; selected = `--tint` background + `--acc-text` colour. Pinyin is hidden unless `.show-pinyin` is set on the now-playing card.
- **English line:** `filter: blur(5px)` until revealed (tap toggles); the hint reads "Tap to reveal English" / "Tap to hide".
- **Switch:** 34×20 pill; off = `--off`, knob left; on = `--acc`, knob right.
- **Word card:** hidden when nothing is selected. The footer note with the paw icon ("Paused for you. Closing this resumes playback.") shows only when Zìmù paused the video.
- **Save button:** a peach pill with a heart outline. When saved, the heart fills (`aria-pressed="true"`).
- **Transcript row:** current row = `--tint` background, `--text` text, `--acc-text` time; others are `--dim`.
- **Status pill** (Not connected): grey dot + label on `--surf`. You can reuse it for "Connected" with a green dot if useful (keep it subtle).

## Icons
Inline stroke SVGs, 24×24 viewBox, stroke 2 (2.2 for small ones), round caps and joins. The exact paths are in the mockup HTML (prev, replay, play, next, heart, close, download, paw). Use `currentColor`.

## Mascot
- Logo: a 40×40 tiger cub face (`assets/tiger-logo-light.svg` / `-dark.svg`, or the inline version with `.m-*` classes in the mockups, which follows the theme automatically).
- Empty state: the sleeping cub with "z z" (`assets/tiger-sleeping-*.svg`).
- Toolbar icons: `assets/icon16/32/48/128.png`.

## Copy (use exactly)
- Tabs: "Lines", "Saved N"
- Pickers: "Subtitles", "English line" (options: Blurred / Shown / Off)
- "Pinyin", "Tap to reveal English" / "Tap to hide"
- Card: "Save", "Measure words:", "Paused for you. Closing this resumes playback."
- "Transcript", "Auto-scroll on"
- Saved: "Saved words", "N words · newest first", "Export for Anki"
- Not connected: "Not connected", "Open a Netflix episode", "Zìmù naps until something’s playing. Then every word in the subtitles becomes tappable.", steps "Go to netflix.com in this tab" / "Play a show with Chinese subtitles" / "The lines show up here as you watch", button "Reload the Netflix tab", fine print "Netflix already open from before you installed Zìmù? Reload it once so the panel can attach."

## Accessibility
Real `<button>`s with `aria-label` on icon-only ones; `aria-pressed` for toggles; `aria-current` on the current transcript row; a visible focus ring (`2px solid var(--acc)`); all text pairs above meet 4.5:1.
