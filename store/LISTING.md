# Chrome Web Store listing: Zìmù

Everything to paste into the Chrome Web Store Developer Dashboard. Upload `dist/zimu-<version>.zip`
(made by `npm run package`).

## Store listing

**Name:** Zìmù

**Short description** (max 132 characters):
Learn languages from Netflix, YouTube and Viki subtitles: tap any word, hear it, save it, quiz yourself and review.

**Category:** Education
**Language:** English

**Detailed description:**

Zìmù turns the shows you already watch into language lessons. Open the side panel on Netflix,
YouTube or Viki and the subtitles become interactive.

TAP ANY WORD
• See what it means, how it's read and how common it is (HSK level for Chinese, JLPT for Japanese)
• Pinyin, Jyutping, romaji or romanization above every word
• The show pauses while you read, and carries on when you close the card
• Hear any word or the whole line read aloud

STUDY WHILE YOU WATCH
• English translation blurred until you want to peek
• Replay a line, pause after every line, or slow the show down
• Show the subtitles right on the video, with tappable words there too
• Quiz mode: a quick listening, fill-the-gap or meaning check every few lines
• Quiz yourself on a whole episode when you finish

REMEMBER WHAT YOU LEARN
• Save words with the sentence they came from
• Review them as flashcards with spaced repetition; the toolbar icon shows how many are due
• Mark words you know so new ones stand out
• Track your streak, quiz scores and words learned
• Export a ready-made Anki deck
• Everything syncs across your Chrome browsers (optional)

LANGUAGES
Chinese (Mandarin), Cantonese, Japanese, Korean, Spanish, French, Italian, Portuguese and German.
The Chinese dictionary is built in; other languages download a dictionary the first time you use them.

PRIVATE BY DESIGN
No account, no ads, no tracking. Your words and progress stay in your browser (and your Chrome
sync, if you want). Dictionaries: CC-CEDICT, JMdict, Wiktionary and others (licences in each pack).

## Privacy practices tab

**Single purpose:** Help people learn languages from the subtitles of videos they watch, by
showing interactive subtitles with dictionary lookups, study tools and review.

**Permission justifications:**
- `sidePanel`: Zìmù's interface is a Chrome side panel next to the video.
- `storage`: saves settings, saved words, known words, progress and downloaded dictionaries in
  the browser (and optionally Chrome sync).
- `scripting`: registers the subtitle reader on other video sites only when the user turns on
  "Other video sites" and grants access.
- `alarms`: recounts every 30 minutes how many saved words are due for review, for the badge on
  the toolbar icon.
- Host permission `netflix.com`, `nflxvideo.net`, `nflxso.net`: read Netflix's subtitle tracks
  and files for the video being watched.
- Host permission `youtube.com`, `m.youtube.com`: read YouTube caption tracks.
- Host permission `viki.com`, `viki.io`: read Viki subtitle tracks.
- Host permission `github.com`, `objects.githubusercontent.com`,
  `release-assets.githubusercontent.com`: download language dictionaries from the project's
  GitHub releases.
- Optional host permission `<all_urls>`: only requested if the user turns on "Other video sites",
  to read subtitles on other video sites.
- Remote code: **No.** All code is in the package (dictionaries are data files).

**Data usage** (tick):
- Collected: none. (Website content is read locally to show subtitles and is never sent to the
  developer.)
- Certify: not sold to third parties; not used for unrelated purposes; not used for
  creditworthiness or lending.

**Privacy policy URL:**
https://github.com/DanielHu2018/zimu/blob/master/store/PRIVACY.md

## Images

- Store icon (128×128): `extension/icons/icon128.png`
- Screenshots (1280×800): `store/screenshots/*.png` (made by `node store/screenshots.mjs`
  with the repo served on port 8765)
- Small promo tile (440×280, optional): `store/promo-440x280.png`
