# Zìmù privacy policy

_Last updated: 9 December 2026_

Zìmù is a Chrome extension for learning languages from the subtitles of the videos you watch.
It has no servers, no accounts, no analytics and no ads. The developer does not collect,
receive, sell or share any of your data.

## What Zìmù stores, and where

Everything Zìmù keeps is stored by Chrome on your computer (`chrome.storage.local`):

- your settings (theme, quiz frequency and so on);
- words you save, with the subtitle line and English translation they came from;
- words you mark as known;
- your learning activity (reviews, quiz answers, saves per day) for the Progress tab;
- downloaded language dictionaries ("packs").

If **Sync across my Chrome browsers** is on (Settings), Chrome also stores a compact copy of your
saved words, known words and recent activity in `chrome.storage.sync`, which Chrome syncs to your
other browsers through your Google account, under Google's privacy policy. You can turn this off
in Zìmù's Settings; nothing then leaves your computer this way.

You can download a backup of everything, reset your progress, or clear known words from Settings.
Removing the extension deletes everything it stored on your computer.

## What Zìmù reads

- **Subtitles** on supported video sites (Netflix, YouTube, Viki, and other sites only if you
  turn on "Other video sites"), so it can show the current line and the transcript. Subtitle
  files are requested from the video site the same way the site's own player requests them.
  Zìmù does not read anything else on the page and does not track what you watch.

## Network requests Zìmù makes

- **Language packs** (dictionaries for languages other than Chinese) are downloaded from the
  project's GitHub releases (github.com) the first time you use a language. GitHub sees a normal
  download request.
- **Read aloud:** when you press a speaker button, Zìmù uses Chrome's text-to-speech voices.
  Some of Chrome's voices (the "Google" voices) are online voices, and Chrome sends the text being
  spoken to Google to generate the audio.

Nothing else is sent anywhere.

## Contact

Questions: open an issue at https://github.com/DanielHu2018/zimu/issues
