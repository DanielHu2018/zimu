// Zìmù side panel: connection, state, rendering.
import { parseSubtitles, cueIndexAt, overlappingText, formatTime } from '../lib/subtitles.js';
import { LANGS, langById, langForTrack, guessLang } from '../lib/langs/registry.js';
import { CATEGORIES, guessFromDefs } from '../lib/langs/category.js';
import { savedFromCsv } from '../lib/csv.js';
import { SPEEDS, nextSpeed, speedLabel, createAutoPauseState, noteSeek, autoPauseStep } from '../lib/playback.js';
import { pickVoice } from '../lib/speech.js';
import { EVERY, nextKind, makeQuestion, availableKinds, isRight, shuffle } from '../lib/quiz.js';
import { bump, streak, lastDays, accuracy } from '../lib/stats.js';
import { mergeSaved, sumDays } from '../lib/sync.js';
import { buildApkg } from '../lib/apkg.js';
import { dueItems, dueCount, schedule, previewIntervals, intervalLabel, nextDue, GRADES } from '../lib/review.js';
import { platform, isDemo, MODE } from './platform.js';
import { createPackStore } from './packs.js';
import { createEngineLoader } from './engines.js';
import { createTour } from './tour.js';

const packs = createPackStore({ indexUrl: platform.packIndexUrl, storageGet: platform.storageGet, storageSet: platform.storageSet });
const engines = createEngineLoader({ dictUrl: platform.dictUrl, packs });

// The overlay page only has some of the panel's elements; missing ones resolve to a
// detached stand-in so shared render code can run unchanged.
const stubs = new Map();
const $ = (id) => document.getElementById(id) || stubs.get(id) || stubs.set(id, document.createElement('div')).get(id);
const OVERLAY = MODE === 'overlay';
// Text-to-speech state (declared early: rendering during startup reads it).
const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
let voices = [];
let speaking = null; // { u, btn } for the utterance in progress
let resumeAfterSpeech = false;
// Known/saved word lookups for marking words in the line and transcript.
let knownCache = null; // { lang, set }
let savedCache = null; // { saved, lang, set }
// The tiger's tour (declared early: render() can start it during startup).
let tour = null;
let tourResume = false;
let tourTimer = null;
// The page the on-video line is framed in (Netflix, YouTube, Viki, or another site).
const PARENT_ORIGIN = (location.ancestorOrigins && location.ancestorOrigins[0]) || '*';
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const ICON_PLAY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.9l10.6-6.8a1 1 0 0 0 0-1.7L9.5 4.3A1 1 0 0 0 8 5.2z"/></svg>';
const ICON_PAUSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';
const ICON_X = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const DOM_TRACK = 'dom';
const AUTOSCROLL_PAUSE_MS = 4000;

const S = {
  // connection
  tabId: null,
  port: null,
  gotMessage: false,
  watching: false,
  movieId: null,
  tracks: [],
  title: '',
  episode: '',
  // subtitles
  trackId: null,
  trackAuto: true, // true while the track was picked automatically
  enStatus: 'none', // none | loading | ok | missing | failed
  preferredLang: null, // remembers the user's pick across episodes
  cues: [],
  enCues: [],
  trackNotice: '',
  loadToken: 0,
  domText: '',
  domSeen: false,
  domRows: [],
  // playback
  t: 0,
  paused: true,
  hasVideo: false,
  cur: -1,
  pausedByUs: false,
  pauseSentAt: 0,
  rate: 1,
  replayIdx: -1, // cue being replayed (Replay button lit until it ends)
  quiz: null, // live check: { movie, i, kind, q, phase: playing|asking|answered, answer, right }
  quizScore: null, // { movie, right, total }
  quizCount: 0, // lines since the last check (only the view running the quiz counts)
  quizLastKind: null,
  ep: null, // episode quiz: { items: [{ i, kind, q }], n, right, answer, lastRight, playing }
  epQuizAt: 0, // when the sidebar last showed an episode quiz question (shared via storage)
  autoPause: false, // sidebar only, so the on-video line doesn't pause twice
  autoPauseSt: createAutoPauseState(),
  // ui
  tab: 'lines',
  sel: null, // { seg, sentence, english, cueStart, card }
  enRevealed: false,
  userScrollAt: 0,
  lineKey: null,
  settings: { theme: 'light', pinyin: false, english: 'blurred', lang: null, overlay: false, trackKey: null, otherSites: false },
  saved: [],
  known: {}, // lang id -> { headword: [spellings] } of words marked as known
  stats: null, // daily activity (lib/stats.js), for the Progress tab
  statsOthers: null, // the same from your other computers, summed (from background sync)
  // language
  lang: null, // registry entry for the current line's language
  engine: null, // loaded engine for S.lang
  engineStatus: '', // '' | 'loading' | 'progress:<0..1>' | 'error:<message>'
  segCache: null, // { key, segs }
};

// ================================================================ storage
async function loadStorage() {
  const got = await platform.storageGet(['settings', 'saved', 'syncStatus', 'known', 'quiz', 'epQuizAt', 'stats', 'statsOthers']);
  S.stats = got.stats || null;
  S.statsOthers = got.statsOthers || null;
  S.epQuizAt = got.epQuizAt || 0;
  if (got.quiz) { S.quiz = got.quiz.live || null; S.quizScore = got.quiz.score || null; }
  S.known = got.known && typeof got.known === 'object' ? got.known : {};
  S.syncStatus = got.syncStatus || null;
  S.settings = { ...S.settings, ...(got.settings || {}) };
  S.saved = Array.isArray(got.saved) ? got.saved : [];
  applySettings();
}
function saveSettings() {
  platform.storageSet({ settings: S.settings });
}
platform.onStorageChanged((changes) => {
  if (changes.settings && changes.settings.newValue) {
    const beforeTrack = S.settings.trackKey;
    const beforePinyin = S.settings.pinyin;
    S.settings = { ...S.settings, ...changes.settings.newValue };
    applySettings();
    if (beforePinyin !== S.settings.pinyin) renderTranscript(); // switched on the video
    // Track picked in the other view (sidebar <-> on-video line): follow it.
    if (S.settings.trackKey !== beforeTrack && S.tracks.length) {
      const next = defaultTrackId();
      if (next !== S.trackId) { S.trackId = next; S.trackAuto = false; S.sel = null; loadSubtitles(); }
    }
  }
  if (changes.epQuizAt) S.epQuizAt = changes.epQuizAt.newValue || 0;
  if (changes.stats) S.stats = changes.stats.newValue || null;
  if (changes.statsOthers) S.statsOthers = changes.statsOthers.newValue || null;
  if (changes.stats || changes.statsOthers || changes.saved || changes.known) renderProgress();
  if (changes.quiz) {
    const v = changes.quiz.newValue || {};
    S.quiz = v.live || null;
    S.quizScore = v.score || null;
    renderQuizAll();
  }
  if (changes.known) { S.known = changes.known.newValue || {}; knownCache = null; applyWordMarks(); renderKnownBtn(); }
  if (changes.syncStatus) { S.syncStatus = changes.syncStatus.newValue || null; renderSaved(); }
  if (changes.saved) {
    S.saved = changes.saved.newValue || [];
    renderSavedCount();
    renderSaved();
    renderSaveBtn();
    applyWordMarks();
  }
});

function applySettings() {
  const sysDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = S.settings.theme === 'system' ? (sysDark ? 'dark' : 'light') : S.settings.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  const other = theme === 'dark' ? 'light' : 'dark';
  $('themeBtn').setAttribute('aria-label', `Switch to ${other} theme`);
  $('themeBtn').title = `Switch to ${other} theme`;
  // No language yet (nothing selected) keeps the design's default label; an unsupported
  // language hides the toggle.
  const unsupported = !S.lang && S.trackId && S.trackId !== DOM_TRACK && S.tracks.length > 0;
  const reading = S.lang ? S.lang.reading : unsupported ? null : 'Pinyin';
  $('readingLabel').textContent = reading || '';
  $('pinyinBtn').hidden = !reading;
  $('pinyinBtn').setAttribute('aria-pressed', String(!!S.settings.pinyin));
  $('now').classList.toggle('show-pinyin', !!S.settings.pinyin && !!reading);
  $('enSel').value = S.settings.english;
  $('rows').dataset.en = S.settings.english; // transcript translations follow the English-line setting
  $('overlayBtn').setAttribute('aria-pressed', String(!!S.settings.overlay));
  if (!OVERLAY) renderOtherSites();
  renderEnglish();
  fitOverlayLine();
  fitSidebarLine();
}

// ================================================================ language engines
function langStatusName(lang) {
  return lang ? lang.name : 'language';
}

/** Make S.lang / S.engine follow the language of the current track (or on-screen text). */
function ensureEngine() {
  let lang = null;
  if (S.trackId === DOM_TRACK) lang = guessLang(S.domText, S.settings.lang);
  else lang = langForTrack(S.tracks.find((t) => t.id === S.trackId));
  if ((lang && lang.id) === (S.lang && S.lang.id)) return;
  S.lang = lang;
  S.engine = null;
  S.segCache = null;
  S.lineKey = null;
  S.sel = null;
  document.getElementById('app').dataset.script = lang ? lang.script : 'zh';
  applySettings();
  if (!lang) { S.engineStatus = ''; renderAllLangBits(); return; }
  S.engineStatus = 'loading';
  renderAllLangBits();
  engines.load(lang.id, (p) => {
    if (S.lang !== lang) return;
    S.engineStatus = `progress:${p}`;
    renderNotice();
  }).then((engine) => {
    if (S.lang !== lang) return;
    S.engine = engine;
    S.engineStatus = '';
    S.lineKey = null;
    renderAllLangBits();
  }).catch((err) => {
    if (S.lang !== lang) return;
    console.warn('[Zìmù] could not load', lang.id, err);
    S.engineStatus = `error:${err && err.message ? err.message : err}`;
    renderNotice();
  });
}

function renderAllLangBits() {
  renderLine();
  renderCard();
  renderNotice();
  if (S.engine && S.settings.pinyin) fillTranscriptReadings(); // readings need the engine
}

// ================================================================ connection
async function refreshTab() {
  let tab = null;
  try { tab = await platform.activeTab(); } catch (_) { /* ignore */ }
  if (!tab || !platform.isSupportedUrl(tab.url)) {
    disconnect();
    S.tabId = tab ? tab.id : null;
    render();
    return;
  }
  if (S.port && S.tabId === tab.id) return;
  connect(tab.id);
}

function connect(tabId) {
  disconnect();
  S.tabId = tabId;
  let port;
  try {
    port = platform.connect(tabId);
  } catch (_) {
    render();
    return;
  }
  S.port = port;
  S.gotMessage = false;
  port.onMessage.addListener((msg) => { if (S.port === port) onMessage(msg); });
  port.onDisconnect.addListener(() => {
    void (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError);
    if (S.port !== port) return;
    S.port = null;
    resetMovie();
    render();
  });
}

function disconnect() {
  if (S.port) {
    const p = S.port;
    S.port = null;
    try { p.disconnect(); } catch (_) { /* ignore */ }
  }
  S.gotMessage = false;
  resetMovie();
}

function send(msg) {
  if (!S.port) return;
  try { S.port.postMessage(msg); } catch (_) { /* port gone */ }
}

function resetMovie() {
  S.movieId = null;
  S.tracks = [];
  S.trackId = null;
  S.cues = [];
  S.enCues = [];
  S.enLoadingFor = null;
  S.enStatus = 'none';
  S.trackAuto = true;
  S.trackNotice = '';
  S.loadToken++;
  S.cur = -1;
  S.sel = null;
  S.pausedByUs = false;
  S.domText = '';
  S.domSeen = false;
  S.domRows = [];
  S.lineKey = null;
  S.title = '';
  S.episode = '';
  S.watching = false;
}

function onMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  S.gotMessage = true;
  switch (msg.type) {
    case 'state': onState(msg); break;
    case 'time': onTime(msg); break;
    case 'domline': onDomLine(msg.text || ''); break;
    case 'pageFetchResult': onPageFetchResult(msg); break;
  }
}

function sameTracks(a, b) {
  if (a.length !== b.length) return false;
  return a.every((t, i) => t.id === b[i].id && t.formats.length === b[i].formats.length && (t.formats[0]?.urls[0] || '') === (b[i].formats[0]?.urls[0] || ''));
}

function onState(msg) {
  const movieChanged = msg.movieId !== S.movieId || msg.watching !== S.watching;
  if (movieChanged) {
    const keep = { tabId: S.tabId };
    resetMovie();
    Object.assign(S, keep);
  }
  S.watching = !!msg.watching;
  S.movieId = msg.movieId;
  S.title = msg.title || '';
  S.episode = msg.episode || '';
  S.site = msg.site || 'Netflix';
  const diagKey = JSON.stringify(msg.diag);
  if (diagKey !== S.diagKey) {
    S.diagKey = diagKey;
    S.diag = msg.diag || null;
    console.info('[Zìmù] page script status', S.diag || 'not running');
  }
  const tracks = Array.isArray(msg.tracks) ? msg.tracks : [];
  if (movieChanged || !sameTracks(tracks, S.tracks)) {
    S.tracks = tracks;
    console.info('[Zìmù] tracks', tracks.map((t) => `${t.language} ${t.rawTrackType}${t.isForcedNarrative ? ' forced' : ''}: ${t.formats.map((f) => f.fmt).join(',') || (t.imageOnly ? 'images only' : 'no files')}`));
    // A fallback picked automatically (before the track list arrived) must not stick;
    // only the user's own pick of the on-screen fallback is kept.
    const keepChoice = S.trackId && (S.trackId === DOM_TRACK
      ? !S.trackAuto
      : tracks.some((t) => t.id === S.trackId));
    if (!keepChoice) { S.trackId = defaultTrackId(); S.trackAuto = true; }
    loadSubtitles();
  }
  render();
}

function onTime(msg) {
  const t = Number(msg.t) || 0;
  // Just after a seek the page can still report the old time: keep the target so the
  // line doesn't flick back to the previous one and forward again.
  const settling = Date.now() - (S.seekSentAt || 0) < 1000 && Math.abs(t - S.seekTarget) > 1;
  if (!settling) S.t = t;
  S.hasVideo = !!msg.hasVideo;
  const paused = !!msg.paused;
  // The user resumed playback themselves: the card's "paused for you" no longer applies.
  if (S.pausedByUs && !paused && Date.now() - S.pauseSentAt > 800) {
    S.pausedByUs = false;
    renderPausedNote();
  }
  if (paused !== S.paused) {
    S.paused = paused;
    renderPlayBtn();
  }
  const rate = Number(msg.rate);
  if (Number.isFinite(rate) && rate > 0 && rate !== S.rate) { S.rate = rate; renderStudy(); }
  renderTime();
  stepQuiz();
  stepEpClip();
  updateCurrent();
  if (S.trackId === DOM_TRACK) renderEnglish(); // fallback mode: English follows the clock
  checkReplayDone();
  stepAutoPause();
}

// Pause after each line. Only the sidebar acts, so the two views can't both pause.
// Replay stays lit until the replayed line has played to its end (or another line is chosen).
function setReplaying(idx) {
  S.replayIdx = idx;
  $('replayBtn').classList.toggle('on', idx >= 0);
}
function checkReplayDone() {
  if (S.replayIdx < 0) return;
  const c = S.cues[S.replayIdx];
  if (!c || S.cur !== S.replayIdx || S.t >= c.end - 0.05) setReplaying(-1);
}

function stepAutoPause() {
  if (OVERLAY || S.trackId === DOM_TRACK) return;
  if (!autoPauseStep(S.autoPauseSt, { on: S.autoPause, t: S.t, paused: S.paused, cues: S.cues, now: Date.now() })) return;
  send({ type: 'pause' });
  S.paused = true;
  renderPlayBtn();
}

function onDomLine(text) {
  const clean = text.replace(/\s*\n\s*/g, '\n').trim();
  if (!clean) return; // keep the last line during gaps
  const first = !S.domSeen;
  S.domSeen = true;
  if (clean !== S.domText) {
    S.domText = clean;
    const last = S.domRows[S.domRows.length - 1];
    if (!last || last.text !== clean) S.domRows.push({ start: S.t, end: S.t, text: clean });
    if (S.trackId === DOM_TRACK) {
      ensureEngine();
      renderLine();
      renderTranscript();
    }
  }
  if (first) {
    if (!S.trackId) { S.trackId = DOM_TRACK; S.trackAuto = true; renderTrackPicker(); }
    render();
  }
}

// ---------------------------------------------------------------- page fetch fallback
let fetchSeq = 0;
const fetchWaiters = new Map();
function pageFetch(url) {
  return new Promise((resolve, reject) => {
    if (!S.port) { reject(new Error('not connected')); return; }
    const id = ++fetchSeq;
    fetchWaiters.set(id, { resolve, reject });
    send({ type: 'pageFetch', id, url });
    setTimeout(() => {
      if (fetchWaiters.delete(id)) reject(new Error('timeout'));
    }, 20000);
  });
}
function onPageFetchResult(msg) {
  const w = fetchWaiters.get(msg.id);
  if (!w) return;
  fetchWaiters.delete(msg.id);
  if (msg.ok) w.resolve(msg.text); else w.reject(new Error(msg.error || 'fetch failed'));
}

// ================================================================ tracks
const isLearnable = (t) => !!langForTrack(t);
const isSimplified = (t) => /^zh-(hans|cn|sg)|^cmn-hans/i.test(t.language) || /simplified|简体/i.test(t.languageDescription || '');
const isCC = (t) => /closed/i.test(t.rawTrackType || '');

function trackScore(t) {
  return (t.isForcedNarrative ? 4 : 0) + (isSimplified(t) ? 0 : 2) + (isCC(t) ? 1 : 0);
}

// Order learnable tracks: the language you used last first, then registry order, then
// non-forced / subtitles-over-CC / simplified-Chinese.
function learnableOrder(a, b) {
  const la = langForTrack(a);
  const lb = langForTrack(b);
  const rank = (l) => (l.id === S.settings.lang ? -1 : LANGS.indexOf(l));
  return rank(la) - rank(lb) || trackScore(a) - trackScore(b);
}

const trackKeyOf = (t) => `${t.language}|${t.rawTrackType}|${t.isForcedNarrative}`;

function defaultTrackId() {
  const tracks = S.tracks;
  for (const key of [S.preferredLang, S.settings.trackKey]) {
    const same = key && tracks.find((t) => trackKeyOf(t) === key);
    if (same) return same.id;
  }
  const learnable = tracks.filter(isLearnable).sort(learnableOrder);
  const withText = learnable.filter((t) => t.formats.length);
  if (withText.length) return withText[0].id;
  if (learnable.length) return learnable[0].id;
  return DOM_TRACK;
}

function englishTrack() {
  const en = S.tracks.filter((t) => (/^en\b/i.test(t.language) || /^english/i.test(t.languageDescription || '')) && t.formats.length && !t.isForcedNarrative);
  return en.find((t) => !isCC(t)) || en[0] || null;
}

const ZH_LABELS = [
  [/^zh-(hans|cn|sg)|^cmn-hans/i, '中文（简体）'],
  [/^zh-(hant|tw)|^cmn-hant/i, '中文（繁體）'],
  [/^zh-hk/i, '中文（香港）'],
  [/^yue/i, '粵語'],
  [/^ja\b/i, '日本語'],
  [/^ko\b/i, '한국어'],
];
function trackLabel(t) {
  let label = t.languageDescription || t.language || 'Unknown';
  for (const [re, l] of ZH_LABELS) if (re.test(t.language)) { label = l; break; }
  const extras = [];
  if (isCC(t)) extras.push('CC');
  if (t.isForcedNarrative) extras.push('forced');
  if (!t.formats.length) extras.push(t.notLoaded ? 'no file' : 'images');
  return extras.length ? `${label} · ${extras.join(' · ')}` : label;
}

async function loadTrackCues(track) {
  const urls = track.formats.flatMap((f) => f.urls);
  for (const url of urls) {
    try {
      const cues = parseSubtitles(await platform.fetchText(url));
      if (cues.length) return cues;
    } catch (_) { /* try the next one */ }
  }
  for (const url of urls) {
    try {
      const cues = parseSubtitles(await pageFetch(url));
      if (cues.length) return cues;
    } catch (_) { /* try the next one */ }
  }
  throw new Error('no usable subtitle file');
}

async function loadSubtitles() {
  const token = ++S.loadToken;
  S.cues = [];
  S.cur = -1;
  S.lineKey = null;
  S.trackNotice = '';
  const track = S.tracks.find((t) => t.id === S.trackId);
  ensureEngine();

  if (S.trackId !== DOM_TRACK && track) {
    if (!track.formats.length && track.notLoaded) {
      S.trackNotice = 'Netflix didn’t send the subtitle file for this track. Choose it in the player’s own subtitle menu, or reload the tab to retry.';
    } else if (!track.formats.length) {
      S.trackNotice = 'The site only provides image subtitles for this track, so its words can’t be read. Try another track or “On-screen text (fallback)”.';
    } else {
      S.trackNotice = 'Loading subtitles…';
    }
  }
  renderAll();

  // English line (independent of the Chinese track)
  const en = englishTrack();
  if (!en) {
    const unsent = S.tracks.some((t) => /^en\b/i.test(t.language) && !t.formats.length && t.notLoaded);
    S.enStatus = unsent ? 'unsent' : S.tracks.length ? 'missing' : 'none';
  } else if (!S.enCues.length && S.enLoadingFor !== S.movieId) {
    const movieId = S.movieId;
    S.enLoadingFor = movieId;
    S.enStatus = 'loading';
    loadTrackCues(en).then((cues) => {
      if (S.movieId !== movieId) return;
      S.enCues = cues;
      S.enStatus = 'ok';
      S.lineKey = null;
      renderLine();
      renderTranscript();
    }).catch((err) => {
      if (S.movieId !== movieId) return;
      console.warn('[Zìmù] English subtitles failed to load', err);
      S.enLoadingFor = null;
      S.enStatus = 'failed';
      renderEnglish();
    });
  }

  if (S.trackId === DOM_TRACK || !track || !track.formats.length) return;
  try {
    const cues = await loadTrackCues(track);
    if (token !== S.loadToken) return;
    S.cues = cues;
    S.trackNotice = '';
  } catch (_) {
    if (token !== S.loadToken) return;
    S.trackNotice = 'Couldn’t download this subtitle track. Try another track, or reload the tab.';
  }
  S.lineKey = null;
  renderAll();
}

// ================================================================ current line
function currentLine() {
  if (S.trackId === DOM_TRACK) {
    return S.domText ? { text: S.domText, start: null, end: null, index: -1 } : null;
  }
  const held = quizHere() && S.quiz.phase !== 'playing' ? S.quiz.i : -1;
  const idx = held >= 0 ? held : S.cur;
  if (idx < 0 || !S.cues[idx]) return null;
  const c = S.cues[idx];
  return { text: c.text, start: c.start, end: c.end, index: idx };
}

function updateCurrent() {
  if (S.trackId === DOM_TRACK || !S.cues.length) return;
  const idx = cueIndexAt(S.cues, S.t + 0.001);
  if (idx === S.cur) return;
  S.cur = idx;
  maybeStartQuiz(idx);
  renderLine();
  renderTranscriptCurrent();
}

// ================================================================ rendering
function connectedView() {
  return !!(S.port && S.gotMessage && S.watching && (S.tracks.length || S.domSeen));
}

function render() {
  const connected = connectedView();
  $('hdrConnect').hidden = connected;
  $('viewConnect').hidden = connected;
  $('hdrMain').hidden = !connected;
  $('viewWatch').hidden = !connected || S.tab !== 'lines';
  $('viewSaved').hidden = !connected || S.tab !== 'saved';
  $('viewProgress').hidden = !connected || S.tab !== 'progress';
  $('tabLines').setAttribute('aria-selected', String(S.tab === 'lines'));
  $('tabSaved').setAttribute('aria-selected', String(S.tab === 'saved'));
  $('tabProgress').setAttribute('aria-selected', String(S.tab === 'progress'));
  if (S.tab === 'progress') renderProgress();
  if (connected) maybeStartTour();
  if (OVERLAY) $('app').hidden = !connected;
  if (!connected) { reportSize(); return; }
  renderHeader();
  renderTrackPicker();
  renderNotice();
  renderLine();
  renderControls();
  renderPlayBtn();
  renderTime();
  renderCard();
  renderSavedCount();
  if (S.tab === 'saved') renderSaved(); // the list is only rebuilt where it's seen
}

// Switching tabs: show the new view at once and ease it in; slower work (scrolling the
// transcript to the current line) waits a frame so the switch itself feels instant.
function switchTab(tab) {
  if (S.tab === tab) return;
  S.tab = tab;
  render();
  const view = $({ lines: 'viewWatch', saved: 'viewSaved', progress: 'viewProgress' }[tab]);
  for (const c of view.children) {
    // Opacity only: moving the view would briefly make the panel taller and flash a scrollbar.
    if (!c.hidden) motion(c, [{ opacity: 0 }, { opacity: 1 }], 160);
  }
  if (tab === 'lines') requestAnimationFrame(() => renderTranscriptCurrent(true));
  if (tab === 'saved') renderReview();
}

// Overlay: keep the subtitle on one line by shrinking its font until it fits the width.
function fitOverlayLine() {
  if (!OVERLAY) return;
  const now = document.getElementById('now');
  const line = document.getElementById('line');
  if (!now || !line) return;
  now.style.removeProperty('--ov-size');
  const base = parseFloat(getComputedStyle(now).getPropertyValue('--ov-size')) || 28;
  const gutter = parseFloat(getComputedStyle(document.getElementById('app')).getPropertyValue('--tools-gutter')) || 0;
  const avail = document.documentElement.clientWidth - 2 * gutter - 64; // side gutters + box padding
  let size = base;
  while (line.scrollWidth > avail && size > 14) {
    size -= 1;
    now.style.setProperty('--ov-size', `${size}px`);
  }
}
// Sidebar: the line box has a fixed height; shrink a line that doesn't fit.
function fitSidebarLine() {
  if (OVERLAY) return;
  const line = document.getElementById('line');
  if (!line) return;
  line.style.removeProperty('--line-scale');
  if (!line.clientHeight) return; // hidden (Saved tab): fitted again when shown
  let scale = 1;
  while (line.scrollHeight > line.clientHeight + 1 && scale > 0.5) {
    scale -= 0.05;
    line.style.setProperty('--line-scale', scale.toFixed(2));
  }
}
if (!OVERLAY) {
  window.addEventListener('resize', () => fitSidebarLine());
  document.fonts.addEventListener('loadingdone', () => fitSidebarLine());
}
// Overlay: show the reading switch while the mouse moves over the video (the bridge
// forwards mouse movement from the Netflix page) or over this frame.
function nudgeOverlayTools() {
  const app = document.getElementById('app');
  app.classList.add('show-tools');
  clearTimeout(nudgeOverlayTools.timer);
  nudgeOverlayTools.timer = setTimeout(() => app.classList.remove('show-tools'), 2500);
}
if (OVERLAY) {
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || e.origin !== PARENT_ORIGIN || !e.data) return;
    if (e.data.zimuOverlay === 'mouse') nudgeOverlayTools();
    if (e.data.zimuOverlay === 'room' && Number.isFinite(e.data.height)) { overlayRoom = e.data.height; fitOverlayCard(); }
  });
  document.addEventListener('mousemove', nudgeOverlayTools, { passive: true });
  window.addEventListener('resize', () => fitOverlayLine());
  document.fonts.addEventListener('loadingdone', () => fitOverlayLine());
}

// Overlay: the word card grows to its full height, and only scrolls if it would be taller
// than the room the page gives the frame (the bridge sends that as 'room').
let overlayRoom = 0;
function fitOverlayCard() {
  if (!OVERLAY) return;
  const card = document.getElementById('card');
  const app = document.getElementById('app');
  if (!card || !app || card.hidden || !overlayRoom) { if (card) card.style.maxHeight = ''; return; }
  card.style.maxHeight = '';
  const rest = app.getBoundingClientRect().height - card.getBoundingClientRect().height;
  card.style.maxHeight = `${Math.max(160, Math.floor(overlayRoom - rest))}px`;
}

// Overlay: tell the bridge how tall the content is so it can size the frame.
function reportSize() {
  if (!OVERLAY) return;
  const app = document.getElementById('app');
  const h = app && !app.hidden ? Math.ceil(app.getBoundingClientRect().height) : 0;
  if (h !== reportSize.last) {
    reportSize.last = h;
    window.parent.postMessage({ zimuOverlay: 'size', height: h }, PARENT_ORIGIN);
  }
}
if (OVERLAY && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => reportSize()).observe(document.getElementById('app'));
}

function renderAll() {
  render();
  renderTranscript();
}

function renderHeader() {
  const site = S.site || 'Netflix';
  const sub = S.episode ? `${site} · ${S.episode}` : S.title ? `${site} · ${S.title}` : site;
  $('brandSub').textContent = sub;
  $('brandSub').title = sub; // full text when it's cut short
}

function renderTrackPicker() {
  const sel = $('trackSel');
  const learn = S.tracks.filter(isLearnable).sort(learnableOrder);
  const other = S.tracks.filter((t) => !isLearnable(t));
  const opts = [...learn, ...other].map((t) => {
    const o = el('option', null, trackLabel(t));
    o.value = t.id;
    return o;
  });
  const dom = el('option', null, 'On-screen text (fallback)');
  dom.value = DOM_TRACK;
  opts.push(dom);
  const sig = opts.map((o) => o.value + o.textContent).join('|');
  if (sel.dataset.sig !== sig) {
    sel.replaceChildren(...opts);
    sel.dataset.sig = sig;
  }
  sel.value = S.trackId || DOM_TRACK;
}

function renderNotice() {
  let text = S.trackNotice;
  const st = S.engineStatus;
  if (!text && st && S.lang) {
    const name = langStatusName(S.lang);
    if (st === 'loading') text = S.lang.bundled ? 'Loading the dictionary…' : `Getting the ${name} dictionary…`;
    else if (st.startsWith('progress:')) text = `Downloading the ${name} dictionary… ${Math.round(Number(st.slice(9)) * 100)}%`;
    else if (st.startsWith('error:')) text = `Couldn’t load the ${name} dictionary (${st.slice(6)}). Pick the track again to retry.`;
  }
  if (!text && !S.lang && currentLine() && S.trackId !== DOM_TRACK) {
    text = 'Zìmù doesn’t have a dictionary for this language yet. Pick a Chinese, Cantonese, Japanese, Korean, Spanish, French, Italian, Portuguese or German track.';
  }
  if (!text && S.trackId === DOM_TRACK && !S.domText) {
    text = 'Waiting for on-screen subtitles. Turn on subtitles in the video player.';
  } else if (!text && S.trackId === DOM_TRACK && !S.tracks.length) {
    // Reading on-screen text only: no subtitle files, so no English line and no line skipping.
    text = 'The subtitle files weren’t picked up for this video, so the English line and line skipping are off. Reload the tab to retry.';
  }
  $('trackNotice').textContent = text;
  $('trackNotice').hidden = !text;
}

function segmentsFor(line) {
  const key = `${S.engine ? S.engine.id : ''}|${line.text}`;
  if (!S.segCache || S.segCache.key !== key) S.segCache = { key, segs: S.engine.segment(line.text) };
  return S.segCache.segs;
}

const sameSeg = (a, b) => a && b && a.start === b.start && a.text === b.text;

function renderLine() {
  const line = currentLine();
  const key = `${line ? line.text : ''}|${line ? line.index : ''}|${S.engine ? S.engine.id : ''}|${quizMaskKey(line)}`;
  let boxFrom = null;
  if (key !== S.lineKey) {
    const newLine = !line || line.text !== S.lastLineText || line.index !== S.lastLineIndex;
    // On the video the box hugs the line: remember its size to ease into the new one.
    if (OVERLAY && newLine) boxFrom = overlayBoxSize();
    S.lineKey = key;
    if (!line || line.text !== S.lastLineText) S.enRevealed = false;
    S.lastLineText = line ? line.text : '';
    S.lastLineIndex = line ? line.index : null;
    const box = $('line');
    const mask = quizMask(line);
    if (!line) {
      const waiting = S.cues.length ? 'The first line will show up here.' : '';
      box.replaceChildren(...(waiting ? [el('div', 'line-empty', waiting)] : []));
    } else if (mask === 'listening') {
      box.replaceChildren(el('div', 'quiz-listen', 'Listen closely: the line is hidden'));
    } else if (!S.engine) {
      box.replaceChildren(el('span', 'punct', line.text));
    } else {
      const nodes = [];
      const segs = segmentsFor(line);
      for (const [si, seg] of segs.entries()) {
        if (seg.word) {
          const b = el('button', 'word');
          if (S.quiz && quizHere() && S.quiz.kind === 'gap' && S.quiz.q.gap === si && S.quiz.i === line.index) {
            if (mask === 'gap') { b.classList.add('gap'); b.disabled = true; b.setAttribute('aria-label', 'missing word'); }
            else b.classList.add('gap-done', S.quiz.right ? 'right' : 'wrong');
          }
          const selected = S.sel && S.sel.sentence === line.text && sameSeg(S.sel.seg, seg);
          b.setAttribute('aria-pressed', String(!!selected));
          b.append(el('span', 'py', seg.reading || ''), el('span', 'hz', seg.text));
          b.addEventListener('click', () => selectWord(seg, line));
          b.zimuSeg = seg;
          nodes.push(b);
        } else {
          seg.text.split('\n').forEach((part, i) => {
            if (i > 0) nodes.push(el('span', 'line-break'));
            if (part.trim()) nodes.push(el('span', 'punct', part.trim()));
          });
        }
      }
      box.replaceChildren(...nodes);
    }
    fitOverlayLine();
    fitSidebarLine();
    applyWordMarks();
    if (newLine && line) motion(box, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 200);
  } else {
    // Same line, different selection: update the highlight in place (no rebuild, no flicker).
    for (const b of $('line').querySelectorAll('.word')) {
      const selected = !!(S.sel && line && S.sel.sentence === line.text && sameSeg(S.sel.seg, b.zimuSeg));
      if (b.getAttribute('aria-pressed') !== String(selected)) b.setAttribute('aria-pressed', String(selected));
    }
  }
  renderEnglish();
  renderNotice();
  renderSpeakBtn();
  renderQuiz();
  if (boxFrom) easeOverlayBox(boxFrom);
}

let boxAnim = null;
function overlayBoxSize() {
  const now = document.getElementById('now');
  if (!now || !now.offsetParent) return null;
  if (boxAnim) { boxAnim.cancel(); boxAnim = null; } // measure the real size, not mid-animation
  const r = now.getBoundingClientRect();
  return { w: r.width, h: r.height };
}
function easeOverlayBox(from) {
  const now = document.getElementById('now');
  if (!now || !now.offsetParent) return;
  const r = now.getBoundingClientRect();
  if (Math.abs(r.width - from.w) < 2 && Math.abs(r.height - from.h) < 2) return;
  const a = motion(now, [
    { width: `${from.w}px`, height: `${from.h}px`, overflow: 'hidden', flexShrink: 0 },
    { width: `${r.width}px`, height: `${r.height}px`, overflow: 'hidden', flexShrink: 0 },
  ], 220);
  if (a) { boxAnim = a; a.onfinish = () => { if (boxAnim === a) boxAnim = null; }; }
}

// ---------------------------------------------------------------- motion
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');
/** Run a short Web Animation unless the user asked for reduced motion. */
function motion(node, frames, ms, opts = {}) {
  if ((calm && calm.matches) || !node.animate || !node.isConnected) return null;
  return node.animate(frames, { duration: ms, easing: 'cubic-bezier(0.2, 0, 0, 1)', ...opts });
}

function englishText() {
  const line = currentLine();
  if (!line || !S.enCues.length) return '';
  if (line.start == null) {
    // On-screen fallback has no cue timing: use the English cue at the playback time,
    // keeping it through short gaps like the Chinese line.
    const i = cueIndexAt(S.enCues, S.t);
    return i >= 0 && S.t < S.enCues[i].end + 1.5 ? S.enCues[i].text.replace(/\n/g, ' ') : '';
  }
  return overlappingText(S.enCues, line.start, line.end);
}

const EN_STATUS_TEXT = {
  missing: 'This title has no English text subtitles.',
  unsent: 'The site didn’t send the English subtitle file. Reload the tab to retry.',
  failed: 'Couldn’t load the English subtitles. Reload the tab to retry.',
};

function renderEnglish() {
  const mode = S.settings.english;
  const text = englishText();
  const btn = $('enBtn');
  if (quizMask(currentLine())) { btn.hidden = true; return; } // no hints until the check is answered
  const status = mode !== 'off' && !text && currentLine() ? EN_STATUS_TEXT[S.enStatus] : '';
  btn.hidden = mode === 'off' || (!text && !status);
  btn.disabled = !text;
  if ($('enText').textContent !== text) {
    $('enText').textContent = text;
    if (text) motion($('enText'), [{ opacity: 0 }, { opacity: 1 }], 200);
  }
  $('enText').hidden = !text;
  const revealed = mode === 'shown' || S.enRevealed;
  btn.setAttribute('aria-pressed', String(revealed));
  $('enHint').hidden = mode === 'shown' && !status;
  $('enHint').textContent = status || (S.enRevealed ? 'Tap to hide' : 'Tap to reveal English');
}

function renderControls() {
  const seekable = S.trackId !== DOM_TRACK && S.cues.length > 0;
  for (const id of ['prevBtn', 'replayBtn', 'nextBtn', 'autoPauseBtn']) $(id).disabled = !seekable;
  renderStudy();
}

function renderStudy() {
  $('autoPauseBtn').setAttribute('aria-pressed', String(S.autoPause));
  $('quizBtn').setAttribute('aria-pressed', String(!!S.settings.quiz));
  const sc = S.quizScore && S.quizScore.movie === (S.movieId || '') ? S.quizScore : null;
  $('quizScore').textContent = S.settings.quiz && sc && sc.total ? `${sc.right}/${sc.total}` : '';
  if (OVERLAY) return; // the on-video line has no study controls
  const label = speedLabel(S.rate);
  $('speedLabel').textContent = label;
  $('speedChip').classList.toggle('on', Math.abs(S.rate - 1) > 0.01);
  $('speedChip').setAttribute('aria-label', `Playback speed ${label}`);
  if (!$('speedMenu').hidden) renderSpeedMenu();
}

// ---------------------------------------------------------------- speed menu
const sameRate = (a, b) => Math.abs(a - b) < 0.01;
function renderSpeedMenu() {
  // A speed set on the site itself (e.g. 1.5×) gets its own entry so the menu shows it.
  const rates = SPEEDS.some((r) => sameRate(r, S.rate)) ? SPEEDS : [...SPEEDS, S.rate].sort((a, b) => b - a);
  $('speedMenu').replaceChildren(...rates.map((r) => {
    const b = el('button', 'speed-opt', speedLabel(r));
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(sameRate(r, S.rate)));
    b.tabIndex = -1;
    b.addEventListener('click', () => { setSpeed(r); closeSpeedMenu(true); });
    return b;
  }));
}
function openSpeedMenu() {
  const menu = $('speedMenu');
  renderSpeedMenu();
  menu.hidden = false;
  $('speedChip').setAttribute('aria-expanded', 'true');
  motion(menu, [{ opacity: 0, transform: 'translateX(-50%) translateY(-4px) scale(0.96)' }, { opacity: 1, transform: 'translateX(-50%)' }], 160);
  (menu.querySelector('[aria-selected="true"]') || menu.firstElementChild)?.focus();
}
function closeSpeedMenu(refocus) {
  const menu = $('speedMenu');
  if (menu.hidden) return;
  menu.hidden = true;
  $('speedChip').setAttribute('aria-expanded', 'false');
  if (refocus) $('speedChip').focus();
}

function toggleAutoPause() {
  S.autoPause = !S.autoPause;
  noteSeek(S.autoPauseSt, S.cues, S.t, -Infinity); // start from the line on screen now
  renderStudy();
}

function setSpeed(rate) {
  if (!S.port || !(rate > 0)) return;
  S.rate = rate;
  send({ type: 'rate', rate });
  renderStudy();
}

// ---------------------------------------------------------------- pronunciation
function loadVoices() {
  voices = synth ? synth.getVoices() : [];
  renderSpeakBtn();
}
if (synth) { loadVoices(); synth.addEventListener('voiceschanged', loadVoices); }
function voiceFor() { return S.lang ? pickVoice(voices, S.lang.tts) : null; }

function renderSpeakBtn() {
  const voice = voiceFor();
  $('speakBtn').hidden = !S.sel || !voice;
  $('speakLineBtn').hidden = !voice || !currentLine();
}

function speak(text, btn, rate, voice = voiceFor()) {
  if (!synth || !voice || !text) return false;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = rate;
  btn.classList.add('speaking');
  speaking = { u, btn };
  u.onend = u.onerror = () => {
    btn.classList.remove('speaking');
    if (speaking?.u !== u) return; // replaced by a newer utterance
    speaking = null;
    if (resumeAfterSpeech) {
      resumeAfterSpeech = false;
      if (S.paused && !S.sel) { send({ type: 'play' }); S.paused = false; renderPlayBtn(); }
    }
  };
  synth.speak(u);
  return true;
}
function stopSpeaking(btn) {
  if (synth && speaking && (!btn || speaking.btn === btn)) synth.cancel();
}

function speakWord() {
  if (!S.sel) return;
  speak(S.sel.card?.headword || S.sel.seg.text, $('speakBtn'), 0.9);
}

/** Read the whole line aloud, pausing the video meanwhile (and resuming after). Again to stop. */
function speakLine() {
  const line = currentLine();
  if (!line) return;
  if (speaking && speaking.btn === $('speakLineBtn')) { stopSpeaking(); return; }
  const wasPlaying = !S.paused && S.port;
  if (!speak(line.text.replace(/\n/g, ' '), $('speakLineBtn'), 0.85)) return;
  if (wasPlaying) {
    send({ type: 'pause' });
    S.paused = true;
    renderPlayBtn();
    resumeAfterSpeech = true;
  }
}

function renderPlayBtn() {
  const b = $('playBtn');
  b.innerHTML = S.paused ? ICON_PLAY : ICON_PAUSE;
  b.setAttribute('aria-label', S.paused ? 'Play' : 'Pause');
}

function renderTime() {
  const txt = formatTime(S.t);
  if ($('time').textContent !== txt) $('time').textContent = txt;
}

// ---------------------------------------------------------------- transcript
function transcriptRows() {
  return S.trackId === DOM_TRACK ? S.domRows : S.cues;
}

/** English for a transcript row: the English cues overlapping it (or at its time in fallback mode). */
function transcriptEnglish(c, dom) {
  if (!S.enCues.length) return '';
  if (!dom) return overlappingText(S.enCues, c.start, c.end);
  const i = cueIndexAt(S.enCues, c.start);
  return i >= 0 && c.start < S.enCues[i].end + 1.5 ? S.enCues[i].text.replace(/\n/g, ' ') : '';
}

function renderTranscript() {
  const rows = transcriptRows();
  const dom = S.trackId === DOM_TRACK;
  const box = $('rows');
  box.replaceChildren(...rows.map((c, i) => {
    const r = el('button', 'row');
    r.dataset.i = i;
    if (dom) r.disabled = true;
    else r.addEventListener('click', () => seekTo(c.start));
    const text = el('span', 'row-text');
    text.append(el('span', 'row-zh', c.text.replace(/\n/g, ' ')));
    const en = transcriptEnglish(c, dom);
    if (en) text.append(el('span', 'row-en', en));
    r.append(el('span', 'row-time', formatTime(c.start)), text);
    return r;
  }));
  S.renderedCur = null;
  renderTranscriptCurrent(true);
  fillTranscriptReadings();
}

// ---------------------------------------------------------------- transcript readings
// With the reading switch on, each transcript row shows pinyin / Jyutping / romaji over its
// words (ruby). Rows are segmented in small batches, nearest the current line first, so
// long transcripts (and kuromoji for Japanese) don't block the panel.
const showReadings = () => !OVERLAY && !!S.settings.pinyin && !!S.lang?.reading && !!S.engine;
const rowSegCache = new Map(); // `${engine}|${text}` -> segments

function rubyFor(text) {
  const key = `${S.engine.id}|${text}`;
  let segs = rowSegCache.get(key);
  if (!segs) {
    segs = S.engine.segment(text);
    if (rowSegCache.size > 4000) rowSegCache.clear();
    rowSegCache.set(key, segs);
  }
  // Each word is a small column (reading over word), like the main line, so long readings
  // don't run into their neighbours.
  const frag = document.createDocumentFragment();
  for (const s of segs) {
    if (s.word) {
      const w = el('span', 'rw');
      w.append(el('span', 'rw-py', s.reading || ''), el('span', 'rw-hz', s.text));
      w.zimuSeg = s;
      markWord(w, s);
      frag.append(w);
    } else if (s.text.trim()) {
      frag.append(el('span', 'rw-p', s.text.trim()));
    }
  }
  return frag;
}

function fillTranscriptReadings() {
  const token = (fillTranscriptReadings.token = (fillTranscriptReadings.token || 0) + 1);
  if (!showReadings()) return;
  const rows = transcriptRows();
  const box = $('rows');
  const center = Math.max(0, S.trackId === DOM_TRACK ? rows.length - 1 : S.cur);
  const order = rows.map((_, i) => i).sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
  let k = 0;
  const step = () => {
    if (token !== fillTranscriptReadings.token || !showReadings()) return;
    const end = Math.min(order.length, k + 40);
    for (; k < end; k++) {
      const i = order[k];
      const zh = box.children[i]?.querySelector('.row-zh');
      if (zh) zh.replaceChildren(rubyFor(rows[i].text.replace(/\n/g, ' ')));
    }
    if (k < order.length) setTimeout(step, 0);
  };
  step();
}

function renderTranscriptCurrent(instant = false) {
  const box = $('rows');
  const idx = S.trackId === DOM_TRACK ? S.domRows.length - 1 : S.cur;
  if (S.renderedCur === idx && !instant) return;
  const prev = box.querySelector('.row[aria-current="true"]');
  if (prev) prev.removeAttribute('aria-current');
  S.renderedCur = idx;
  const row = idx >= 0 ? box.children[idx] : null;
  if (!row) return;
  row.setAttribute('aria-current', 'true');
  if (Date.now() - S.userScrollAt > AUTOSCROLL_PAUSE_MS) scrollRowIntoView(row, instant);
}

function scrollRowIntoView(row, instant, pass = 0) {
  const box = $('rows');
  // Measured from where the row really is: rows off screen skip layout (content-visibility),
  // so their heights are estimates until they're drawn.
  const target = Math.max(0, box.scrollTop + row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3);
  box.scrollTo({ top: target, behavior: instant ? 'auto' : 'smooth' });
  // After a jump the rows around the target get drawn at their real size; correct once more.
  if (instant && pass < 2) {
    requestAnimationFrame(() => {
      const off = row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
      if (Math.abs(off) > 4 && box.scrollTop + off >= 0) scrollRowIntoView(row, true, pass + 1);
    });
  }
}

function noteUserScroll() {
  S.userScrollAt = Date.now();
  $('autoScroll').textContent = 'Auto-scroll paused';
  clearTimeout(noteUserScroll.timer);
  noteUserScroll.timer = setTimeout(() => {
    $('autoScroll').textContent = 'Auto-scroll on';
    const row = $('rows').querySelector('.row[aria-current="true"]');
    if (row) scrollRowIntoView(row, false);
  }, AUTOSCROLL_PAUSE_MS);
}

// ---------------------------------------------------------------- word card
function selectWord(seg, line) {
  const sentence = line ? line.text : S.sel?.sentence || '';
  const english = line && line.start != null ? overlappingText(S.enCues, line.start, line.end) : (S.sel?.english || '');
  const cueStart = line && line.start != null ? line.start : (S.sel?.cueStart ?? S.t);
  S.sel = { seg, sentence, english, cueStart, card: null };
  if (!S.paused && S.port) {
    send({ type: 'pause' });
    S.pausedByUs = true;
    S.pauseSentAt = Date.now();
    S.paused = true;
    renderPlayBtn();
  }
  renderLine();
  renderCard();
}

function closeCard() {
  if (!S.sel) return;
  S.sel = null;
  if (S.pausedByUs) {
    send({ type: 'play' });
    S.paused = false;
    renderPlayBtn();
  }
  S.pausedByUs = false;
  renderLine();
  renderCard();
}

function defsList(defs) {
  return defs.map((d) => el('li', null, d));
}

function labelLine(x) {
  const div = el('div', 'mw', x.label ? `${x.label} ` : '');
  div.append(el('span', null, x.value));
  return div;
}

let cardAnim = null;
let cardWordKey = '';
function renderCard() {
  const card = $('card');
  if (cardAnim) { cardAnim.cancel(); cardAnim = null; }
  const shown = !card.hidden;
  const before = shown ? card.getBoundingClientRect().height : 0;
  const key = S.sel ? `${S.sel.seg.start}|${S.sel.seg.text}|${S.sel.sentence}` : '';
  const changed = key !== cardWordKey;
  cardWordKey = key;
  if (!S.sel && shown && before) {
    // Closing: fold the card away, then hide it (unless a word was picked meanwhile).
    const a = foldCard(card, before, 0, 'forwards'); // hold the folded state until hidden
    if (a) {
      cardAnim = a;
      a.onfinish = () => {
        if (cardAnim === a) cardAnim = null;
        if (!S.sel) renderCardContent();
        a.cancel();
      };
      return;
    }
  }
  renderCardContent();
  if (card.hidden || !changed) return;
  const after = card.getBoundingClientRect().height;
  if (!shown) cardAnim = foldCard(card, 0, after);
  else {
    if (Math.abs(after - before) > 1) cardAnim = foldCard(card, before, after);
    for (const c of card.children) if (!c.hidden) motion(c, [{ opacity: 0.25 }, { opacity: 1 }], 220);
  }
  if (cardAnim) cardAnim.onfinish = () => { cardAnim = null; };
}

/** Animate the card's height between two sizes (0 = folded away, padding and margin too).
 * flexShrink 0: the card is a flex item of the panel, and overflow:hidden would let it be squashed. */
function foldCard(card, from, to, fill = 'none') {
  const cs = getComputedStyle(card);
  const open = { height: `${to || from}px`, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, opacity: 1 };
  const shut = { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', opacity: 0 };
  const frame = (h) => (h ? { ...open, height: `${h}px` } : shut);
  return motion(card, [{ ...frame(from), overflow: 'hidden', flexShrink: 0 }, { ...frame(to), overflow: 'hidden', flexShrink: 0 }], from && to ? 200 : 220, { fill });
}

function renderCardContent() {
  const card = $('card');
  if (!S.sel) { card.hidden = true; card.style.maxHeight = ''; stopSpeaking($('speakBtn')); return; }
  card.hidden = false;
  const { seg, sentence } = S.sel;

  if (!S.engine) {
    $('cardHz').textContent = seg.text;
    $('cardPy').textContent = '';
    $('cardLevel').hidden = true;
    $('cardNone').textContent = 'Loading the dictionary…';
    $('cardNone').hidden = false;
    for (const id of ['cardNotes', 'cardDefs', 'cardExtras', 'cardMore', 'cardChars', 'cardAlso']) $(id).hidden = true;
    renderSaveBtn();
    renderSpeakBtn();
    renderPausedNote();
    fitOverlayCard();
    return;
  }

  const info = S.engine.card(sentence, seg);
  S.sel.card = info;
  const [first, ...more] = info.blocks;
  $('cardHz').textContent = info.headword;
  $('cardPy').textContent = info.reading || '';
  // Japanese particles would only match unrelated words spelled with the same kana (に as 二).
  const particle = /^(助詞|助動詞)$/.test(S.sel.seg.headPos || '');
  const level = S.engine.levelOf && !particle ? S.engine.levelOf([info.headword, S.sel.seg.base, S.sel.seg.text, S.sel.seg.headReading]) : null;
  $('cardLevel').hidden = !level;
  $('cardLevel').textContent = level ? level.label : '';
  $('cardLevel').title = level ? level.title : '';
  $('cardNotes').hidden = !info.notes.length;
  $('cardNotes').replaceChildren(...info.notes.map(labelLine));
  $('cardNone').textContent = 'No dictionary entry for this word.';
  $('cardNone').hidden = info.found;
  $('cardDefs').hidden = !first;
  $('cardDefs').replaceChildren(...(first ? defsList(first.defs) : []));
  const extras = first ? first.extras : [];
  $('cardExtras').hidden = !extras.length;
  $('cardExtras').replaceChildren(...extras.map(labelLine));

  $('cardMore').hidden = !more.length;
  $('cardMore').replaceChildren(...more.map((r) => {
    const block = el('div', 'reading');
    if (r.reading) block.append(el('span', 'card-py', r.reading));
    const ol = el('ol', 'defs');
    ol.append(...defsList(r.defs));
    block.append(ol, ...r.extras.map(labelLine));
    return block;
  }));

  $('cardChars').hidden = !info.tiles.length;
  $('cardChars').replaceChildren(...info.tiles.map((c) => {
    const tile = el('div', 'char');
    const top = el('div', 'char-top');
    top.append(el('span', 'char-hz', c.text), el('span', 'char-py', c.reading));
    tile.append(top, el('div', 'char-def', c.def));
    return tile;
  }));

  $('cardAlso').hidden = !info.alternatives.length;
  $('cardAlso').replaceChildren(...(info.alternatives.length ? [el('span', null, 'Also:')] : []), ...info.alternatives.map((a) => {
    const b = el('button', 'also-word');
    b.setAttribute('aria-label', `${a.text} ${a.reading}: ${a.def}`);
    b.title = a.def;
    b.append(el('span', 'zh', a.text));
    if (a.reading) b.append(el('span', null, a.reading));
    b.addEventListener('click', () => {
      S.sel = { ...S.sel, seg: a.seg, card: null };
      renderLine();
      renderCard();
    });
    return b;
  }));

  renderSaveBtn();
  renderSpeakBtn();
  renderPausedNote();
  fitOverlayCard();
}

function renderPausedNote() {
  $('pausedNote').hidden = !S.pausedByUs;
}

// ---------------------------------------------------------------- saved words
const savedKey = (word, sentence) => `${word}\u0000${sentence}`;
function isSaved(word, sentence) {
  const k = savedKey(word, sentence);
  return S.saved.some((s) => savedKey(s.word, s.sentence) === k);
}

const selWord = () => (S.sel ? (S.sel.card ? S.sel.card.headword : S.sel.seg.text) : '');

// ---------------------------------------------------------------- live quiz
// While "Quiz" is on, about every EVERY-th line becomes a check (lib/quiz.js). The check is
// shared through storage ("quiz") so the sidebar and the on-video line show the same one and
// either can answer; only one view runs it (the on-video line when it's on, else the sidebar).
// Demo previews can ask more often (?demo&quizEvery=1) since the demo episode is short.
function quizEvery() { return (isDemo && Number(new URLSearchParams(location.search).get('quizEvery'))) || Number(S.settings.quizEvery) || EVERY; }
function quizRunner() { return !!S.settings.quiz && (OVERLAY ? !!S.settings.overlay : !S.settings.overlay); }
function quizHere() { return !!(S.quiz && S.quiz.movie === (S.movieId || '') && S.cues[S.quiz.i] && S.cues[S.quiz.i].text === S.quiz.text); }
/** What the line should hide right now: 'listening', 'gap' or ''. */
function quizMask(line) {
  if (!line || !quizHere() || S.quiz.i !== line.index || S.quiz.phase === 'answered') return '';
  return S.quiz.kind === 'meaning' ? 'meaning' : S.quiz.kind;
}
function quizMaskKey(line) { return quizHere() && line && S.quiz.i === line.index ? `${S.quiz.kind}:${S.quiz.phase}` : ''; }

function setQuiz(live, score = S.quizScore) {
  S.quiz = live;
  S.quizScore = score;
  platform.storageSet({ quiz: { live, score } });
  renderQuizAll();
}
function renderQuizAll() {
  S.lineKey = null; // masks changed: rebuild the line
  renderLine(); // also renders the question area
  renderStudy();
}

// Words and English lines from the episode to build wrong answers from.
function quizPools(idx) {
  const words = [];
  const english = [];
  const from = Math.max(0, idx - 40);
  const to = Math.min(S.cues.length, idx + 40);
  for (let k = from; k < to; k++) {
    if (k === idx) continue;
    for (const sg of segsOfText(S.cues[k].text)) if (sg.word) words.push(sg.text);
  }
  for (const c of S.enCues) english.push(c.text.replace(/\s+/g, ' ').trim());
  return { words, english };
}
function segsOfText(text) {
  if (!S.engine) return [];
  const k = `${S.engine.id}|${text}`;
  let segs = rowSegCache.get(k);
  if (!segs) { segs = S.engine.segment(text); rowSegCache.set(k, segs); }
  return segs;
}

function maybeStartQuiz(idx) {
  if (!quizRunner() || S.paused || S.sel || !S.engine || idx < 0 || S.trackId === DOM_TRACK) return;
  if (S.ep || Date.now() - S.epQuizAt < 120000) return; // an episode quiz is playing its clips
  if (quizHere()) return;
  S.quizCount++;
  if (S.quizCount < quizEvery()) return;
  const c = S.cues[idx];
  const line = { text: c.text.replace(/\n/g, ' '), english: overlappingText(S.enCues, c.start, c.end) };
  const segs = segmentsFor({ text: c.text, start: c.start, end: c.end, index: idx });
  const ctx = { line, segs, pools: quizPools(idx), known: knownSet(), saved: savedSet() };
  const kind = nextKind(S.quizLastKind, availableKinds(ctx));
  const q = kind && makeQuestion({ ...ctx, kind });
  if (!q) return; // try the next line
  S.quizCount = 0;
  S.quizLastKind = kind;
  const score = S.quizScore && S.quizScore.movie === (S.movieId || '') ? S.quizScore : { movie: S.movieId || '', right: 0, total: 0 };
  setQuiz({ movie: S.movieId || '', i: idx, text: c.text, kind, q, phase: 'playing' }, score);
}

// The view running the quiz pauses at the end of the line and asks.
function stepQuiz() {
  if (!quizRunner() || !quizHere() || S.quiz.phase !== 'playing') return;
  const c = S.cues[S.quiz.i];
  if (S.t < c.start - 0.5 || S.t >= c.end + 1.5) { setQuiz(null); return; } // jumped away
  if (!S.paused && S.t >= c.end - 0.05) {
    send({ type: 'pause' });
    S.paused = true;
    renderPlayBtn();
    setQuiz({ ...S.quiz, phase: 'asking' });
  }
}

function quizChoices() {
  if (!quizHere()) return [];
  return S.quiz.q.choices.map((ch) => ({ value: ch, label: ch }));
}
function answerQuiz(value) {
  if (!quizHere() || S.quiz.phase !== 'asking' || value == null) return;
  const right = isRight(S.quiz.q, value);
  const sc = S.quizScore || { movie: S.quiz.movie, right: 0, total: 0 };
  recordStat({ quizTotal: 1, quizRight: right ? 1 : 0 });
  const added = !right && S.quiz.kind === 'gap'
    && addMissedWord(S.quiz.i, segmentsFor({ text: S.cues[S.quiz.i].text, start: S.cues[S.quiz.i].start, end: S.cues[S.quiz.i].end, index: S.quiz.i })[S.quiz.q.gap]);
  setQuiz({ ...S.quiz, phase: 'answered', answer: value, right, added }, { movie: S.quiz.movie, right: sc.right + (right ? 1 : 0), total: sc.total + 1 });
}
function continueQuiz() {
  setQuiz(null);
  send({ type: 'play' });
  S.paused = false;
  renderPlayBtn();
}
function replayQuizLine() {
  const c = S.cues[S.quiz.i];
  setQuiz({ ...S.quiz, phase: 'playing' });
  seekTo(c.start);
  send({ type: 'play' });
  S.paused = false;
  renderPlayBtn();
}
function toggleQuizMode() {
  S.settings.quiz = !S.settings.quiz;
  saveSettings();
  S.quizCount = quizEvery() - 1; // first check on the next line
  if (!S.settings.quiz && quizHere()) setQuiz(null);
  renderStudy();
}

const QUIZ_PROMPT = {
  listening: ['Listening check', 'What did the line mean?'],
  gap: ['Fill the gap', 'Which word was missing?'],
  meaning: ['Meaning check', 'What does this line mean?'],
};
function renderQuiz() {
  const box = $('quiz');
  const on = quizHere() && currentLine() && S.quiz.i === currentLine().index;
  box.hidden = !on;
  if (!on) { box.replaceChildren(); return; }
  const { kind, q, phase } = S.quiz;
  const [title, ask] = QUIZ_PROMPT[kind];
  const head = el('div', 'quiz-head');
  head.append(el('span', 'quiz-title', title));
  const sc = S.quizScore;
  if (sc && sc.total) head.append(el('span', 'quiz-score', `${sc.right} of ${sc.total} this episode`));
  const parts = [head];
  if (phase === 'playing') {
    parts.push(el('div', 'quiz-ask', 'Answer when the line ends.'));
  } else if (phase === 'asking') {
    parts.push(el('div', 'quiz-ask', ask));
    const list = el('div', `quiz-choices quiz-${kind}`);
    quizChoices().forEach((ch, n) => {
      const b = el('button', 'quiz-choice');
      b.append(el('kbd', null, String(n + 1)), el('span', kind === 'gap' ? 'quiz-word' : null, ch.label));
      b.addEventListener('click', () => answerQuiz(ch.value));
      list.append(b);
    });
    parts.push(list);
    if (kind === 'listening') parts.push(el('div', 'quiz-hint', 'R plays it again'));
  } else {
    const res = el('div', `quiz-result ${S.quiz.right ? 'right' : 'wrong'}`);
    if (S.quiz.right) res.textContent = 'Right!';
    else {
      res.append('Not quite. It was ');
      res.append(el('strong', kind === 'gap' ? 'quiz-word' : null, q.answer));
    }
    parts.push(res);
    if (S.quiz.added) parts.push(el('div', 'quiz-hint', 'Added to Review (Saved tab).'));
    const cont = el('button', 'quiz-continue', 'Continue');
    cont.append(el('kbd', null, 'Space'));
    cont.addEventListener('click', continueQuiz);
    parts.push(cont);
  }
  box.replaceChildren(...parts);
  renderEnglish();
}

// ---------------------------------------------------------------- episode quiz
// "Quiz this episode": 10 questions from lines already watched (lib/quiz.js), in place of
// the watching view. Listening and gap questions can play their line from the video.
const EP_QUESTIONS = 10;
function buildEpisodeQuiz() {
  if (!S.engine || !S.cues.length || S.trackId === DOM_TRACK) return [];
  const watched = [];
  S.cues.forEach((c, i) => { if (c.start < S.t) watched.push(i); });
  const pool = watched.length >= 6 ? watched : S.cues.map((_, i) => i);
  const items = [];
  let last = null;
  for (const i of shuffle(pool)) {
    const c = S.cues[i];
    const line = { text: c.text.replace(/\n/g, ' '), english: overlappingText(S.enCues, c.start, c.end) };
    const ctx = { line, segs: segsOfText(c.text), pools: quizPools(i), known: knownSet(), saved: savedSet() };
    const kind = nextKind(last, availableKinds(ctx));
    const q = kind && makeQuestion({ ...ctx, kind });
    if (!q) continue;
    items.push({ i, kind, q });
    last = kind;
    if (items.length >= EP_QUESTIONS) break;
  }
  return items.sort((a, b) => a.i - b.i); // in story order
}
function openEpisodeQuiz() {
  if (!S.paused) togglePlay();
  if (quizHere()) setQuiz(null);
  S.ep = { items: buildEpisodeQuiz(), n: 0, right: 0, answer: null, lastRight: false, playing: false };
  renderEp(true);
}
function closeEpisodeQuiz() {
  if (S.ep && S.ep.playing) send({ type: 'pause' });
  S.ep = null;
  platform.storageSet({ epQuizAt: 0 });
  renderEp();
  renderTranscriptCurrent(true);
}
const epItem = () => (S.ep && S.ep.items[S.ep.n]) || null;
function epChoices(item) {
  return item.q.choices.map((ch) => ({ value: ch, label: ch }));
}
function renderEp(animate) {
  const on = !!S.ep && !OVERLAY;
  $('app').classList.toggle('ep-quiz-open', on);
  $('epQuiz').hidden = !on;
  if (!on) return;
  const item = epItem();
  $('epBody').hidden = !item;
  $('epDone').hidden = !!item;
  if (!item) {
    const n = S.ep.items.length;
    $('epProgress').textContent = '';
    $('epDoneTitle').textContent = n ? `${S.ep.right} out of ${n}` : 'Watch a little first';
    $('epDoneSub').textContent = !n ? 'The quiz uses lines you’ve already watched.'
      : S.ep.right === n ? 'Perfect. You understood every one.'
        : S.ep.right >= n * 0.7 ? 'Nicely done.' : 'Keep going: rewatching helps a lot.';
    $('epAgain').hidden = !n;
    return;
  }
  platform.storageSet({ epQuizAt: Date.now() }); // keeps the live quiz quiet during clips
  const c = S.cues[item.i];
  const answered = S.ep.answer != null;
  $('epProgress').textContent = `Question ${S.ep.n + 1} of ${S.ep.items.length}`;
  $('epCard').dataset.script = S.lang ? S.lang.script : 'zh';
  $('epKind').textContent = QUIZ_PROMPT[item.kind][0];
  // The line: hidden for listening, with a blank for gap, until answered.
  const lineBox = $('epLine');
  lineBox.lang = S.lang ? S.lang.id : 'zh';
  if (item.kind === 'listening' && !answered) {
    lineBox.replaceChildren(el('span', 'ep-hidden', 'Play the line and listen. The text appears after you answer.'));
  } else if (item.kind === 'gap') {
    lineBox.replaceChildren(...segsOfText(c.text).map((sg, k) => (k === item.q.gap ? el('span', `ep-gap${answered ? ' done' : ''}`, sg.text) : sg.text)));
  } else {
    lineBox.replaceChildren(c.text.replace(/\n/g, ' '));
  }
  $('epEn').hidden = !answered || !overlappingText(S.enCues, c.start, c.end);
  $('epEn').textContent = overlappingText(S.enCues, c.start, c.end);
  $('epPlay').hidden = item.kind === 'meaning' && !answered;
  $('epPlay').classList.toggle('playing', !!S.ep.playing);
  $('epPlayLabel').textContent = S.ep.playing ? 'Playing…' : answered ? 'Play it again' : 'Play the line';
  $('epAsk').textContent = answered ? '' : QUIZ_PROMPT[item.kind][1];
  const list = $('epChoices');
  list.className = `quiz-choices quiz-${item.kind}`;
  list.replaceChildren(...(answered ? [] : epChoices(item).map((ch, k) => {
    const b = el('button', 'quiz-choice');
    b.append(el('kbd', null, String(k + 1)), el('span', item.kind === 'gap' ? 'quiz-word' : null, ch.label));
    b.addEventListener('click', () => answerEp(ch.value));
    return b;
  })));
  const res = $('epResult');
  res.hidden = !answered;
  res.className = `quiz-result ${S.ep.lastRight ? 'right' : 'wrong'}`;
  if (answered) {
    if (S.ep.lastRight) res.textContent = 'Right!';
    else res.replaceChildren('Not quite. It was ', el('strong', item.kind === 'gap' ? 'quiz-word' : null, item.q.answer));
    if (S.ep.added) res.append(el('div', 'quiz-hint', 'Added to Review (Saved tab).'));
  }
  $('epNext').hidden = !answered;
  $('epNext').firstChild.textContent = S.ep.n + 1 < S.ep.items.length ? 'Next ' : 'See your score ';
  if (animate) motion($('epCard'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 220);
}
function answerEp(value) {
  const item = epItem();
  if (!item || S.ep.answer != null || value == null) return;
  S.ep.answer = value;
  S.ep.lastRight = isRight(item.q, value);
  if (S.ep.lastRight) S.ep.right++;
  recordStat({ quizTotal: 1, quizRight: S.ep.lastRight ? 1 : 0 });
  S.ep.added = !S.ep.lastRight && item.kind === 'gap' && addMissedWord(item.i, segsOfText(S.cues[item.i].text)[item.q.gap]);
  renderEp();
}
function nextEp() {
  if (!S.ep || S.ep.answer == null) return;
  if (S.ep.playing) { send({ type: 'pause' }); S.ep.playing = false; }
  S.ep.n++;
  S.ep.answer = null;
  renderEp(true);
}
function playEpClip() {
  const item = epItem();
  if (!item || !S.port) return;
  seekTo(S.cues[item.i].start);
  send({ type: 'play' });
  S.paused = false;
  renderPlayBtn();
  S.ep.playing = true;
  renderEp();
}
// Stop the clip at the end of its line.
function stepEpClip() {
  if (OVERLAY || !S.ep || !S.ep.playing) return;
  const item = epItem();
  const c = item && S.cues[item.i];
  if (!c || S.t < c.start - 0.5 || S.t >= c.end + 1.5) { S.ep.playing = false; renderEp(); return; }
  if (S.t >= c.end - 0.05) {
    send({ type: 'pause' });
    S.paused = true;
    renderPlayBtn();
    S.ep.playing = false;
    renderEp();
  }
}

// ---------------------------------------------------------------- known words
// Known words are stored per language as { headword: [spellings] } (older data: a flat list).
function knownEntries(lang) {
  return knownEntriesOf(S.known[lang]);
}
function knownEntriesOf(v) {
  if (Array.isArray(v)) return Object.fromEntries(v.map((f) => [f, [f]]));
  return v && typeof v === 'object' ? v : {};
}
function knownSet() {
  const lang = S.lang ? S.lang.id : 'zh';
  if (!knownCache || knownCache.lang !== lang) knownCache = { lang, set: new Set(Object.values(knownEntries(lang)).flat()) };
  return knownCache.set;
}
/** Number of known words across all languages. */
function knownCount() { return Object.keys(S.known || {}).reduce((n, lang) => n + Object.keys(knownEntries(lang)).length, 0); }
function savedSet() {
  const lang = S.lang ? S.lang.id : 'zh';
  if (!savedCache || savedCache.saved !== S.saved || savedCache.lang !== lang) {
    const set = new Set();
    for (const it of S.saved) if ((it.lang || 'zh') === lang) { set.add(it.word); if (it.surface) set.add(it.surface); }
    savedCache = { saved: S.saved, lang, set };
  }
  return savedCache.set;
}
const segForms = (seg) => [seg.text, seg.base].filter(Boolean);
function markWord(node, seg) {
  const forms = segForms(seg);
  const known = forms.some((f) => knownSet().has(f));
  node.classList.toggle('known', known);
  node.classList.toggle('saved', !known && forms.some((f) => savedSet().has(f)));
}
/** Refresh known/saved marks on the line and transcript words already on screen. */
function applyWordMarks() {
  for (const b of $('line').querySelectorAll('.word')) if (b.zimuSeg) markWord(b, b.zimuSeg);
  if (!OVERLAY) for (const w of $('rows').querySelectorAll('.rw')) if (w.zimuSeg) markWord(w, w.zimuSeg);
}
function selKnownForms() {
  return [...new Set([selWord(), ...segForms(S.sel.seg)])].filter(Boolean);
}
function renderKnownBtn() {
  const known = !!S.sel && selKnownForms().some((f) => knownSet().has(f));
  $('knownBtn').setAttribute('aria-pressed', String(known));
  $('knownBtn').setAttribute('aria-label', known ? 'Known. Click to unmark' : 'Mark as known');
}
function toggleKnown() {
  if (!S.sel) return;
  const lang = S.lang ? S.lang.id : 'zh';
  const forms = selKnownForms();
  const entries = { ...knownEntries(lang) };
  const hit = Object.keys(entries).filter((h) => entries[h].some((f) => forms.includes(f)));
  if (hit.length) hit.forEach((h) => delete entries[h]);
  else { entries[forms[0]] = forms; recordStat({ known: 1 }); }
  S.known = { ...S.known, [lang]: entries };
  knownCache = null;
  platform.storageSet({ known: S.known });
  renderKnownBtn();
  applyWordMarks();
}

function renderSaveBtn() {
  renderKnownBtn();
  const pressed = !!S.sel && isSaved(selWord(), S.sel.sentence);
  $('saveBtn').setAttribute('aria-pressed', String(pressed));
  $('saveBtn').setAttribute('aria-label', pressed ? 'Saved. Click to remove' : 'Save');
}

function savedItem({ word, seg, info, sentence, english, cueStart }) {
  const first = info?.blocks[0];
  const label = S.episode || S.title;
  const level = S.engine && S.engine.levelOf ? S.engine.levelOf([word, seg.base, seg.text, seg.headReading]) : null;
  return {
    level: level ? level.label : '',
    word,
    surface: seg.text,
    lang: S.lang ? S.lang.id : 'zh',
    category: info?.category || 'Other',
    pinyin: info ? info.reading || '' : '',
    defs: first ? first.defs.slice(0, 3) : [],
    sentence,
    english: english || '',
    where: label ? `${label} · ${formatTime(cueStart)}` : formatTime(cueStart),
    movieId: S.movieId || '',
    savedAt: Date.now(),
  };
}

function toggleSave() {
  if (!S.sel) return;
  const { sentence, english, cueStart } = S.sel;
  const text = selWord();
  const k = savedKey(text, sentence);
  let saved;
  if (isSaved(text, sentence)) {
    saved = S.saved.filter((s) => savedKey(s.word, s.sentence) !== k);
  } else {
    saved = [savedItem({ word: text, seg: S.sel.seg, info: S.sel.card, sentence, english, cueStart }), ...S.saved];
    recordStat({ saved: 1 });
  }
  S.saved = saved;
  platform.storageSet({ saved });
  renderSaveBtn();
  applyWordMarks();
  renderSavedCount();
  renderSaved();
}

/**
 * A fill-the-gap word answered wrong goes to Review: saved with its sentence, or, if it's
 * already saved, made due now. Returns true when something changed.
 */
function addMissedWord(cueIdx, seg) {
  const c = S.cues[cueIdx];
  if (!c || !seg || !S.engine) return false;
  const info = S.engine.card(c.text, seg);
  const word = info.headword || seg.text;
  const k = savedKey(word, c.text);
  const now = Date.now();
  if (S.saved.some((x) => savedKey(x.word, x.sentence) === k)) {
    S.saved = S.saved.map((x) => (savedKey(x.word, x.sentence) === k ? { ...x, due: now, updatedAt: now } : x));
  } else {
    const item = savedItem({ word, seg, info, sentence: c.text, english: overlappingText(S.enCues, c.start, c.end), cueStart: c.start });
    S.saved = [{ ...item, fromQuiz: true }, ...S.saved];
    recordStat({ saved: 1 });
  }
  platform.storageSet({ saved: S.saved });
  renderSavedCount();
  renderSaved();
  applyWordMarks();
  return true;
}

// ---------------------------------------------------------------- activity log (Progress tab)
let statsQueue = Promise.resolve();
function recordStat(counts) {
  statsQueue = statsQueue
    .then(async () => {
      const { stats } = await platform.storageGet(['stats']);
      await platform.storageSet({ stats: bump(stats, counts) });
    })
    .catch(() => {});
}

// ---------------------------------------------------------------- the tiger's tour
// Shown the first time the panel connects to a video (settings.tourDone), and from the
// shortcuts sheet. The tiger from the logo explains each part (panel/tour.js).
const q1 = (sel) => document.querySelector(sel);
const showTab = (tab) => () => { if (S.tab !== tab) { S.tab = tab; render(); if (tab === 'saved') renderReview(); } };
const TOUR_STEPS = [
  { title: 'Hi, I’m Zìmù’s tiger!', text: 'Let me show you around. It takes about a minute, and you can skip whenever you like.', before: showTab('lines') },
  { target: () => $('line'), title: 'Tap any word', text: 'This is the line being said right now. Tap a word and I’ll tell you what it means. I pause the show while you read.' },
  { target: () => $('enBtn'), title: 'Try first, then peek', text: 'The English is blurred so you can guess first. Tap it when you want to check.' },
  { target: () => $('pinyinBtn'), title: () => `${$('readingLabel').textContent || 'Readings'} on or off`, text: () => `Switch on ${($('readingLabel').textContent || 'readings').toLowerCase()} to see how every word is read, right above it.` },
  { target: () => $('overlayBtn'), title: 'Subtitles on the show', text: 'Show on video puts this line right on the picture, so you can stay on the show. You can tap words there too.' },
  { target: () => $('speakLineBtn'), title: 'Hear it again, slower', text: 'Tap my little speaker and I’ll read the whole line out loud, a bit slower than the actors.' },
  { target: () => q1('.controls'), title: 'Line by line', text: 'Jump back a line, play or pause, or skip ahead. The arrow keys and Space do the same.' },
  { target: () => q1('.study'), title: 'Study tools', text: 'Replay the line, turn on Quiz for a quick check every few lines, pause after each line, or slow the show down.' },
  {
    target: () => $('card'),
    title: 'Word cards',
    text: 'Here’s a word card: what it means, how it’s read and how common it is. Save it to review later, tick ✓ if you already know it, or tap the speaker to hear it.',
    before: () => { if (!S.sel) { const w = q1('#line .word:not(.gap)'); if (w) w.click(); } },
    after: () => { if (S.sel) closeCard(); },
  },
  { target: () => q1('.transcript'), title: 'The whole script', text: 'Every line of the episode. Tap one to jump there. “Quiz this episode” tests you on what you’ve watched so far.' },
  { target: () => q1('#viewProgress .progress'), title: 'Your progress', text: 'Your streak, quiz scores and how many words you know. I keep count for you.', before: showTab('progress') },
  { target: () => q1('#viewSaved .page-head'), title: 'Saved words', text: 'Everything you save lands here. Review turns them into flashcards, and I’ll put a number on the toolbar icon when some are due.', before: showTab('saved') },
  { target: () => $('settingsBtn'), title: 'Settings', text: 'The gear has your settings: theme, how often the quiz asks, syncing, and backups of everything.' },
  { target: () => $('keysBtn'), title: 'Shortcuts', text: 'Press ? any time for the keyboard shortcuts. You can watch this tour again from there, too.', before: showTab('lines') },
  { title: 'That’s everything!', text: 'Happy watching. I’ll be right here whenever you tap a word.', done: 'Let’s go' },
];
function startTour() {
  if (OVERLAY || (tour && tour.open)) return;
  if ($('keysDlg').open) $('keysDlg').close();
  tourResume = !S.paused && !!S.port;
  if (tourResume) togglePlay();
  tour = createTour({
    steps: TOUR_STEPS,
    mascot: q1('#themeBtn svg'),
    calm: () => !!(calm && calm.matches),
    onEnd: () => {
      S.settings.tourDone = true;
      saveSettings();
      if (S.tab !== 'lines') { S.tab = 'lines'; render(); }
      if (tourResume && S.paused) togglePlay();
    },
  });
  tour.start();
}
function maybeStartTour() {
  const forced = isDemo && new URLSearchParams(location.search).has('tour');
  if (OVERLAY || (S.settings.tourDone && !forced) || (isDemo && !forced) || tourTimer || (tour && tour.open)) return;
  tourTimer = setTimeout(() => { if (connectedView()) startTour(); else tourTimer = null; }, 900); // let the first line appear
}

// ---------------------------------------------------------------- progress tab
const DAY_FMT = { weekday: 'short', day: 'numeric', month: 'short' };
function renderProgress() {
  if (OVERLAY || S.tab !== 'progress') return;
  const st = { days: sumDays((S.stats && S.stats.days) || {}, S.statsOthers || {}) }; // every computer you use
  const n = streak(st);
  $('pStreak').textContent = String(n);
  $('pStreakLabel').textContent = n === 1 ? 'day in a row' : 'days in a row';
  const acc = accuracy(st, 7);
  $('pAcc').textContent = acc.pct == null ? '–' : `${acc.pct}%`;
  $('pAccLabel').textContent = acc.total ? `quiz, last 7 days (${acc.right} of ${acc.total})` : 'quiz accuracy: no answers yet';
  $('progressSub').textContent = S.settings.sync === false ? 'Kept on this computer' : 'All your computers, through Chrome sync';
  $('pKnown').textContent = String(knownCount());
  $('pSaved').textContent = String(S.saved.length);
  $('pDue').textContent = String(dueCount(S.saved));
  $('pLearned').textContent = String(S.saved.filter((it) => (it.interval || 0) >= 21).length);
  // 14-day activity: one bar per day, the busiest day labelled, a tooltip per bar.
  const days = lastDays(st, 14);
  const max = Math.max(1, ...days.map((d) => d.activity));
  const peak = days.reduce((b, d, i) => (d.activity > days[b].activity ? i : b), 0);
  const chart = $('pChart');
  chart.replaceChildren(...days.map((d, i) => {
    const col = el('div', 'chart-col');
    col.tabIndex = 0;
    const label = d.date.toLocaleDateString('en', DAY_FMT);
    const detail = d.activity || d.saved || d.known
      ? [d.reviews ? `${d.reviews} reviews` : '', d.quizTotal ? `${d.quizTotal} quiz (${d.quizRight || 0} right)` : '', d.saved ? `${d.saved} saved` : '', d.known ? `${d.known} known` : ''].filter(Boolean).join(', ')
      : 'nothing yet';
    col.setAttribute('aria-label', `${label}: ${detail}`);
    col.dataset.tip = `${label}|${detail}`;
    const bar = el('div', 'chart-bar');
    bar.style.height = d.activity ? `${Math.max(4, Math.round((d.activity / max) * 100))}%` : '0';
    col.append(bar);
    if (i === peak && d.activity) {
      const v = el('span', 'chart-val', String(d.activity));
      v.style.bottom = bar.style.height;
      col.append(v);
    }
    return col;
  }));
  $('pAxisFrom').textContent = days[0].date.toLocaleDateString('en', { day: 'numeric', month: 'short' });
  $('pTable').replaceChildren(...[...days].reverse().map((d) => {
    const tr = el('tr');
    tr.append(el('td', null, d.date.toLocaleDateString('en', DAY_FMT)), el('td', null, String(d.reviews || 0)),
      el('td', null, d.quizTotal ? `${d.quizRight || 0}/${d.quizTotal}` : '0'), el('td', null, String(d.saved || 0)), el('td', null, String(d.known || 0)));
    return tr;
  }));
}
function showChartTip(col) {
  const tip = $('pTip');
  if (!col || !col.dataset.tip) { tip.hidden = true; return; }
  const [day, detail] = col.dataset.tip.split('|');
  tip.replaceChildren(el('strong', null, day), document.createElement('br'), detail);
  const card = col.closest('.chart-card').getBoundingClientRect();
  const r = col.getBoundingClientRect();
  tip.hidden = false;
  const half = tip.offsetWidth / 2;
  const x = Math.min(Math.max(r.left + r.width / 2 - card.left, half + 4), card.width - half - 4); // keep inside the card
  tip.style.left = `${x}px`;
  tip.style.top = `${r.top - card.top + 14}px`;
}

function renderSavedCount() {
  $('tabSaved').textContent = `Saved ${S.saved.length}`;
}

// Fold accents/tone marks and case so "dianying" finds "diàn yǐng" and "cafe" finds "café".
const fold = (v) => String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const categoryOf = (it) => (CATEGORIES.includes(it.category) ? it.category : guessFromDefs(it.defs));

function savedMatches(it, q) {
  const hay = fold([it.word, it.surface, it.pinyin, (it.defs || []).join(' '), it.sentence, it.english, categoryOf(it), langById(it.lang || 'zh')?.name].join(' '));
  return hay.includes(q) || hay.replace(/\s+/g, '').includes(q.replace(/\s+/g, ''));
}

function savedCard(it) {
  const card = el('article', 'saved');
  card.dataset.script = (langById(it.lang || 'zh') || langById('zh')).script;
  const top = el('div', 'saved-top');
  const word = el('div', 'saved-word');
  word.append(el('span', 'saved-hz', it.word), el('span', 'saved-py', it.pinyin), el('span', 'saved-def', (it.defs || []).join('; ')));
  const rm = el('button', 'remove');
  rm.setAttribute('aria-label', 'Remove ' + it.word);
  rm.innerHTML = ICON_X;
  rm.addEventListener('click', () => removeSaved(it));
  top.append(word, rm);

  const s = el('div', 'saved-sentence');
  s.lang = it.lang || 'zh';
  const sentence = (it.sentence || '').replace(/\n/g, ' ');
  const shown = it.surface || it.word;
  const at = sentence.indexOf(shown);
  if (at >= 0) s.append(sentence.slice(0, at), el('mark', null, shown), sentence.slice(at + shown.length));
  else s.append(sentence);

  const meta = el('div', 'saved-meta');
  meta.append(el('span', null, it.english || ''), el('span', null, it.where || ''));
  card.append(top, s, meta);
  return card;
}

/** Saved words grouped by language (most recently used first), then by word type. */
function renderSaved() {
  if (OVERLAY) return; // the on-video line has no saved-words view
  const all = [...S.saved].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  const n = all.length;
  const q = fold($('savedSearch').value).trim();
  const items = q ? all.filter((it) => savedMatches(it, q)) : all;
  $('savedSub').textContent = q
    ? `${items.length} of ${n} ${n === 1 ? 'word' : 'words'}`
    : `${n} ${n === 1 ? 'word' : 'words'} · ${syncNote(n)}`;
  $('exportBtn').disabled = !n;
  const due = dueCount(S.saved);
  $('reviewCount').textContent = String(due);
  $('reviewBtn').disabled = !due;
  $('reviewBtn').title = due ? `Review ${due} ${due === 1 ? 'word' : 'words'} that are due` : 'Nothing to review right now';
  const searchBox = $('savedSearch').closest('.saved-search');
  if (searchBox) searchBox.hidden = !n;
  const list = $('savedList');
  if (!n) {
    list.replaceChildren(el('p', 'saved-empty', 'Nothing saved yet. Tap a word while you watch, then press Save.'));
    return;
  }
  if (!items.length) {
    list.replaceChildren(el('p', 'saved-empty', `No saved words match “${$('savedSearch').value.trim()}”.`));
    return;
  }
  const byLang = new Map();
  for (const it of items) {
    const lang = it.lang || 'zh';
    if (!byLang.has(lang)) byLang.set(lang, new Map());
    const cats = byLang.get(lang);
    const cat = categoryOf(it);
    if (!cats.has(cat)) cats.set(cat, []);
    cats.get(cat).push(it);
  }
  const sections = [];
  for (const [lang, cats] of byLang) {
    const section = el('section', 'saved-group');
    const count = [...cats.values()].reduce((m, l) => m + l.length, 0);
    const head = el('h2', 'saved-lang', (langById(lang) || { name: lang }).name);
    head.append(el('span', null, String(count)));
    section.append(head);
    for (const cat of CATEGORIES) {
      const list2 = cats.get(cat);
      if (!list2) continue;
      const ch = el('h3', 'saved-cat', cat);
      ch.append(el('span', null, String(list2.length)));
      section.append(ch, ...list2.map(savedCard));
    }
    sections.push(section);
  }
  list.replaceChildren(...sections);
}

// ---------------------------------------------------------------- review
// One saved word at a time: word + its sentence, then the answer, then a grade
// (lib/review.js schedules it). Words graded "Again" come back later in the session.
const itemKeyOf = (it) => savedKey(it.word, it.sentence);
function startReview() {
  const queue = dueItems(S.saved).map(itemKeyOf);
  if (!queue.length) return;
  S.review = { queue, i: 0, shown: false, done: 0 };
  renderReview(true);
}
function stopReview() {
  S.review = null;
  stopSpeaking($('reviewSpeak'));
  renderReview();
  renderSaved();
}
const reviewItem = () => (S.review ? S.saved.find((it) => itemKeyOf(it) === S.review.queue[S.review.i]) : null);
function renderReview(animate) {
  const on = !!S.review && S.tab === 'saved';
  $('review').hidden = !on;
  $('savedMain').hidden = on;
  if (!on) return;
  // Skip words removed (or re-scheduled elsewhere) while reviewing.
  while (S.review.i < S.review.queue.length && !reviewItem()) S.review.i++;
  const it = reviewItem();
  $('reviewBody').hidden = !it;
  $('reviewDone').hidden = !!it;
  if (!it) {
    const n = S.review.done;
    $('reviewDoneTitle').textContent = n ? 'All done for now' : 'Nothing to review';
    const next = nextDue(S.saved);
    $('reviewDoneSub').textContent = (n ? `${n} ${n === 1 ? 'review' : 'reviews'} done. ` : '') + (next ? `Next word is due in ${intervalLabel(next - Date.now())}.` : '');
    $('reviewProgress').textContent = '';
    return;
  }
  const left = S.review.queue.length - S.review.i;
  $('reviewProgress').textContent = `${left} to go`;
  const lang = langById(it.lang || 'zh') || langById('zh');
  $('reviewCard').dataset.script = lang.script;
  $('reviewWord').textContent = it.word;
  $('reviewWord').lang = lang.id;
  const voice = pickVoice(voices, lang.tts);
  $('reviewSpeak').hidden = !voice;
  // Sentence with the word marked, as on the saved card.
  const s = $('reviewSentence');
  const sentence = (it.sentence || '').replace(/\n/g, ' ');
  const shown = it.surface || it.word;
  const at = sentence.indexOf(shown);
  s.replaceChildren(...(at >= 0 ? [sentence.slice(0, at), el('mark', null, shown), sentence.slice(at + shown.length)] : [sentence]));
  s.lang = lang.id;
  // Answer
  $('reviewAnswer').hidden = !S.review.shown;
  $('reviewReading').textContent = it.pinyin || '';
  $('reviewDefs').replaceChildren(...(it.defs || []).map((d) => el('li', null, d)));
  $('reviewEn').textContent = it.english || '';
  $('reviewWhere').textContent = it.where || '';
  $('reviewShow').hidden = S.review.shown;
  $('reviewGrades').hidden = !S.review.shown;
  if (S.review.shown) {
    const iv = previewIntervals(it);
    for (const g of GRADES) $(`iv${g[0].toUpperCase()}${g.slice(1)}`).textContent = iv[g];
  }
  if (animate) motion($('reviewCard'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 220);
}
function showAnswer() {
  if (!S.review || S.review.shown || !reviewItem()) return;
  S.review.shown = true;
  renderReview();
  motion($('reviewAnswer'), [{ opacity: 0 }, { opacity: 1 }], 200);
}
function gradeReview(grade) {
  const it = reviewItem();
  if (!it || !S.review.shown) return;
  const next = schedule(it, grade);
  recordStat({ reviews: 1 });
  const k = itemKeyOf(it);
  S.saved = S.saved.map((x) => (itemKeyOf(x) === k ? next : x));
  platform.storageSet({ saved: S.saved });
  if (grade === 'again') S.review.queue.push(k); // see it again before the session ends
  S.review.i++;
  S.review.done++;
  S.review.shown = false;
  stopSpeaking($('reviewSpeak'));
  renderReview(true);
}

function removeSaved(item) {
  const k = savedKey(item.word, item.sentence);
  S.saved = S.saved.filter((s) => !(savedKey(s.word, s.sentence) === k && s.savedAt === item.savedAt));
  platform.storageSet({ saved: S.saved });
  renderSavedCount();
  renderSaved();
  renderSaveBtn();
}

export function savedToCsv(items) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Word', 'Reading', 'Meaning', 'Sentence', 'English', 'Where', 'Language', 'Type']];
  for (const it of items) {
    const lang = langById(it.lang || 'zh');
    rows.push([it.word, it.pinyin, (it.defs || []).join('; '), (it.sentence || '').replace(/\n/g, ' '), it.english, it.where, lang ? lang.name : '', categoryOf(it)]);
  }
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

// Import a CSV written by "Export for Anki" (e.g. from another Zìmù install). Words already
// saved (same word and sentence) are skipped.
async function importCsv(file) {
  let added = 0;
  try {
    const items = savedFromCsv(await file.text(), {
      langIdForName: (name) => LANGS.find((l) => l.name.toLowerCase() === String(name).trim().toLowerCase())?.id || null,
      categories: CATEGORIES,
    });
    const have = new Set(S.saved.map((s) => savedKey(s.word, s.sentence)));
    const fresh = items.filter((it) => !have.has(savedKey(it.word, it.sentence)) && have.add(savedKey(it.word, it.sentence)));
    added = fresh.length;
    S.saved = [...S.saved, ...fresh];
    await platform.storageSet({ saved: S.saved });
    renderSavedCount();
    renderSaved();
    flashSavedSub(added ? `Imported ${added} ${added === 1 ? 'word' : 'words'}` : 'Nothing new to import');
  } catch (err) {
    flashSavedSub(`Couldn’t import: ${err && err.message ? err.message : err}`);
  }
}

// How saved words are syncing across the user's Chrome browsers (status from background.js).
function syncNote(n) {
  const st = S.syncStatus;
  if (!n || !st) return 'by language and type';
  if (st.off) return 'by language and type';
  if (st.error) return 'not syncing right now';
  if (st.synced < st.total) return `newest ${st.synced} synced (sync space is full)`;
  return 'synced';
}

function flashSavedSub(text) {
  $('savedSub').textContent = text;
  clearTimeout(flashSavedSub.timer);
  flashSavedSub.timer = setTimeout(() => renderSaved(), 3500);
}

// ---------------------------------------------------------------- Anki deck export
let sqlReady = null;
function loadSql() {
  if (!sqlReady) {
    sqlReady = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = new URL('../vendor/sql-wasm.js', import.meta.url).href;
      sc.onload = () => self.initSqlJs({ locateFile: (f) => new URL(`../vendor/${f}`, import.meta.url).href }).then(resolve, reject);
      sc.onerror = () => reject(new Error('could not load the Anki exporter'));
      document.head.append(sc);
    });
    sqlReady.catch(() => { sqlReady = null; });
  }
  return sqlReady;
}
async function exportApkg() {
  const items = [...S.saved].sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0)); // oldest first: Anki's new-card order
  if (!items.length) return;
  const btn = $('exportBtn');
  btn.disabled = true;
  try {
    const SQL = await loadSql();
    const levelOf = (it) => {
      if (it.level) return it.level;
      if (!S.engine || !S.engine.levelOf || (S.lang && S.lang.id) !== (it.lang || 'zh')) return '';
      return S.engine.levelOf([it.word, it.surface])?.label || '';
    };
    const data = await buildApkg(items, { SQL, deckName: 'Zìmù', langName: (it) => (langById(it.lang || 'zh') || {}).name || '', levelOf });
    const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
    const a = el('a');
    a.href = url;
    a.download = `zimu-${new Date().toISOString().slice(0, 10)}.apkg`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    flashSavedSub(`Exported ${items.length} ${items.length === 1 ? 'word' : 'words'}: open the file to add them to Anki`);
  } catch (err) {
    console.warn('[Zìmù] Anki export', err);
    flashSavedSub(`Couldn’t export: ${err && err.message ? err.message : err}`);
  } finally {
    btn.disabled = !S.saved.length;
  }
}

function exportCsv() {
  const items = [...S.saved].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  if (!items.length) return;
  const blob = new Blob([savedToCsv(items)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = `zimu-saved-words-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ================================================================ playback commands
function seekTo(seconds) {
  if (!Number.isFinite(seconds)) return;
  const target = seconds + 0.05; // land inside the cue, not on its edge
  send({ type: 'seek', seconds: target });
  if (S.replayIdx >= 0) setReplaying(-1);
  S.seekSentAt = Date.now();
  S.seekTarget = target;
  noteSeek(S.autoPauseSt, S.cues, target, Date.now());
  S.t = target;
  renderTime();
  updateCurrent();
}

function seekRelative(delta) {
  if (S.trackId === DOM_TRACK || !S.cues.length) return;
  if (delta === 0 && quizHere() && S.quiz.phase === 'asking') { replayQuizLine(); return; }
  if (quizHere()) setQuiz(null); // moving to another line drops the check
  const cur = S.cur;
  let target;
  if (delta === 0) target = Math.max(cur, 0);
  else if (delta < 0) target = Math.max(cur - 1, 0);
  else target = Math.min(cur + 1, S.cues.length - 1);
  if (cur < 0 && delta > 0) target = 0;
  seekTo(S.cues[target].start);
  if (delta === 0) setReplaying(target);
  // Studying line by line: stepping to a line should play it, not just park on it.
  if (S.autoPause && S.paused && !S.sel && S.port) {
    send({ type: 'play' });
    S.paused = false;
    renderPlayBtn();
  }
}

function togglePlay() {
  if (!S.port) return;
  if (quizHere() && S.quiz.phase !== 'playing') { continueQuiz(); return; }
  S.pausedByUs = false;
  renderPausedNote();
  if (S.paused) send({ type: 'play' }); else send({ type: 'pause' });
  S.paused = !S.paused;
  renderPlayBtn();
}

function togglePinyin() {
  S.settings.pinyin = !S.settings.pinyin;
  applySettings();
  saveSettings();
  renderTranscript();
}

// ================================================================ events
$('tabLines').addEventListener('click', () => switchTab('lines'));
$('tabSaved').addEventListener('click', () => switchTab('saved'));
$('tabProgress').addEventListener('click', () => switchTab('progress'));
for (const ev of ['pointerover', 'focusin']) $('pChart').addEventListener(ev, (e) => showChartTip(e.target.closest && e.target.closest('.chart-col')));
for (const ev of ['pointerleave', 'focusout']) $('pChart').addEventListener(ev, () => showChartTip(null));
$('reviewBtn').addEventListener('click', startReview);
$('reviewClose').addEventListener('click', stopReview);
$('reviewBack').addEventListener('click', stopReview);
$('reviewShow').addEventListener('click', showAnswer);
for (const b of document.querySelectorAll('.grade')) b.addEventListener('click', () => gradeReview(b.dataset.grade));
$('reviewSpeak').addEventListener('click', () => {
  const it = reviewItem();
  const lang = it && (langById(it.lang || 'zh') || langById('zh'));
  if (it) speak(it.word, $('reviewSpeak'), 0.9, pickVoice(voices, lang.tts));
});
if (typeof matchMedia === 'function') matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S.settings.theme === 'system') applySettings(); });
$('themeBtn').addEventListener('click', () => {
  S.settings.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applySettings();
  saveSettings();
});
$('reloadBtn').addEventListener('click', () => platform.reloadTab(S.tabId).catch(() => {}));
$('otherSitesBtn').addEventListener('click', async () => {
  const on = !S.settings.otherSites;
  if (on) {
    let granted = false;
    try { granted = await platform.requestOtherSites(); } catch (_) { granted = false; }
    if (!granted) return;
  } else {
    try { await platform.removeOtherSites(); } catch (_) { /* ignore */ }
  }
  S.settings.otherSites = on;
  saveSettings();
  renderOtherSites();
});
function renderOtherSites() {
  $('otherSitesBtn').setAttribute('aria-pressed', String(!!S.settings.otherSites));
  $('otherSitesNote').textContent = S.settings.otherSites
    ? 'On for other video sites. Reload a page with a video to attach.'
    : 'Works on Netflix, YouTube and Viki. Turn this on to try any other site with a video (Chrome will ask for access to all sites).';
}
$('trackSel').addEventListener('change', (e) => {
  S.trackId = e.target.value;
  S.trackAuto = false;
  const t = S.tracks.find((x) => x.id === S.trackId);
  S.preferredLang = t ? trackKeyOf(t) : null;
  const lang = langForTrack(t);
  if (lang) S.settings.lang = lang.id;
  S.settings.trackKey = S.preferredLang;
  saveSettings();
  S.sel = null;
  if (S.pausedByUs) { send({ type: 'play' }); S.pausedByUs = false; }
  loadSubtitles();
});
$('enSel').addEventListener('change', (e) => {
  S.settings.english = e.target.value;
  S.enRevealed = false;
  saveSettings();
  renderEnglish();
});
$('pinyinBtn').addEventListener('click', togglePinyin);
$('overlayBtn').addEventListener('click', () => {
  S.settings.overlay = !S.settings.overlay;
  applySettings();
  saveSettings();
});
$('enBtn').addEventListener('click', () => {
  if (S.settings.english !== 'blurred') return;
  S.enRevealed = !S.enRevealed;
  renderEnglish();
});
$('prevBtn').addEventListener('click', () => seekRelative(-1));
$('replayBtn').addEventListener('click', () => seekRelative(0));
$('nextBtn').addEventListener('click', () => seekRelative(1));
$('playBtn').addEventListener('click', togglePlay);
$('autoPauseBtn').addEventListener('click', toggleAutoPause);
$('quizBtn').addEventListener('click', toggleQuizMode);
$('epQuizBtn').addEventListener('click', openEpisodeQuiz);
$('epClose').addEventListener('click', closeEpisodeQuiz);
$('epBack').addEventListener('click', closeEpisodeQuiz);
$('epAgain').addEventListener('click', openEpisodeQuiz);
$('epNext').addEventListener('click', nextEp);
$('epPlay').addEventListener('click', playEpClip);
$('speedChip').addEventListener('click', () => ($('speedMenu').hidden ? openSpeedMenu() : closeSpeedMenu(false)));
$('speedMenu').addEventListener('keydown', (e) => {
  const opts = [...$('speedMenu').children];
  const i = opts.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') opts[(i + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length]?.focus();
  else if (e.key === 'Home') opts[0]?.focus();
  else if (e.key === 'End') opts.at(-1)?.focus();
  else if (e.key === 'Escape' || e.key === 'Tab') closeSpeedMenu(e.key === 'Escape');
  else if (e.key !== 'Enter' && e.key !== ' ') return;
  if (e.key !== 'Tab') e.stopPropagation(); // keep panel shortcuts (space = play) out of the menu
  if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Tab') e.preventDefault();
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest || !e.target.closest('.speed-wrap')) closeSpeedMenu(false); });
$('speakBtn').addEventListener('click', speakWord);
function showKeys() {
  const d = $('keysDlg');
  if (!d.showModal || d.open) return;
  d.showModal();
  d.focus(); // not the close button, so Space doesn't close it
  motion(d, [{ opacity: 0, transform: 'translateY(6px) scale(0.98)' }, { opacity: 1, transform: 'none' }], 180);
}
$('keysBtn').addEventListener('click', showKeys);

// ---------------------------------------------------------------- settings
function showSettings() {
  const d = $('settingsDlg');
  if (!d.showModal || d.open) return;
  renderSettings();
  d.showModal();
  d.focus();
  motion(d, [{ opacity: 0, transform: 'translateY(6px) scale(0.98)' }, { opacity: 1, transform: 'none' }], 180);
}
function renderSettings() {
  const pick = (id, v) => { for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
  pick('setTheme', S.settings.theme || 'light');
  pick('setQuizEvery', S.settings.quizEvery || EVERY);
  $('setBadge').setAttribute('aria-pressed', String(S.settings.badge !== false));
  $('setSync').setAttribute('aria-pressed', String(S.settings.sync !== false));
  const st = S.syncStatus;
  $('setSyncNote').textContent = S.settings.sync === false ? 'Off: saved words, known words and progress stay on this computer.'
    : st && st.error ? 'Not syncing right now.' : 'Saved words, known words and progress follow your Chrome profile.';
}
function setSetting(key, value) {
  S.settings[key] = value;
  applySettings();
  saveSettings();
  renderSettings();
}
for (const [id, key] of [['setTheme', 'theme'], ['setQuizEvery', 'quizEvery']]) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (b) setSetting(key, key === 'quizEvery' ? Number(b.dataset.v) : b.dataset.v);
  });
}
$('setBadge').addEventListener('click', () => setSetting('badge', S.settings.badge === false));
$('setSync').addEventListener('click', () => setSetting('sync', S.settings.sync === false));
$('settingsBtn').addEventListener('click', showSettings);
$('settingsClose').addEventListener('click', () => $('settingsDlg').close());
$('settingsDlg').addEventListener('click', (e) => {
  const r = $('settingsDlg').getBoundingClientRect();
  if (e.target === $('settingsDlg') && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) $('settingsDlg').close();
});
$('setKeysBtn').addEventListener('click', () => { $('settingsDlg').close(); showKeys(); });
$('setTourBtn').addEventListener('click', () => { $('settingsDlg').close(); startTour(); });

function dataNote(text) {
  $('dataNote').textContent = text;
  clearTimeout(dataNote.timer);
  dataNote.timer = setTimeout(() => { $('dataNote').textContent = ''; }, 5000);
}
// Destructive buttons ask for a second click instead of a browser confirm() dialog.
function confirmClick(btn, label, action) {
  if (btn.classList.contains('confirm')) {
    clearTimeout(btn.zimuTimer);
    btn.classList.remove('confirm');
    btn.textContent = label;
    action();
    return;
  }
  btn.classList.add('confirm');
  btn.textContent = 'Click again to confirm';
  btn.zimuTimer = setTimeout(() => { btn.classList.remove('confirm'); btn.textContent = label; }, 4000);
}
$('resetProgressBtn').addEventListener('click', (e) => confirmClick(e.currentTarget, 'Reset progress', () => {
  S.stats = null;
  platform.storageSet({ stats: { days: {} } });
  dataNote('Progress reset on this computer (other computers keep their own history).');
}));
$('clearKnownBtn').addEventListener('click', (e) => confirmClick(e.currentTarget, 'Clear known words', () => {
  S.known = {};
  knownCache = null;
  platform.storageSet({ known: {}, knownGone: {}, knownClearedAt: Date.now() });
  applyWordMarks();
  dataNote('Known words cleared.');
}));
$('backupBtn').addEventListener('click', async () => {
  const data = await platform.storageGet(['saved', 'known', 'stats', 'settings']);
  const blob = new Blob([JSON.stringify({ app: 'zimu', version: 1, exportedAt: new Date().toISOString(), ...data }, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = `zimu-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  dataNote('Backup downloaded.');
});
$('restoreBtn').addEventListener('click', () => $('restoreFile').click());
$('restoreFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || data.app !== 'zimu') throw new Error('not a Zìmù backup');
    // Merge rather than replace: nothing on this computer is lost.
    const cur = await platform.storageGet(['saved', 'known', 'stats']);
    const saved = mergeSaved(cur.saved || [], data.saved || []);
    const known = { ...(cur.known || {}) };
    for (const [lang, v] of Object.entries(data.known || {})) {
      const mine = knownEntriesOf(known[lang]);
      known[lang] = { ...knownEntriesOf(v), ...mine };
    }
    const days = { ...((cur.stats && cur.stats.days) || {}) };
    for (const [k, d] of Object.entries((data.stats && data.stats.days) || {})) {
      const m = { ...(days[k] || {}) };
      for (const [f2, n] of Object.entries(d)) m[f2] = Math.max(m[f2] || 0, n || 0);
      days[k] = m;
    }
    await platform.storageSet({ saved, known, stats: { days } });
    dataNote(`Restored: ${saved.length} saved words, ${Object.values(known).reduce((n, v) => n + Object.keys(knownEntriesOf(v)).length, 0)} known words.`);
  } catch (err) {
    dataNote(`Couldn’t restore: ${err && err.message ? err.message : err}`);
  }
});
$('tourBtn').addEventListener('click', startTour);
$('keysClose').addEventListener('click', () => $('keysDlg').close());
$('keysDlg').addEventListener('click', (e) => {
  // A click on the backdrop targets the dialog too, so check it landed outside the box.
  const r = $('keysDlg').getBoundingClientRect();
  if (e.target === $('keysDlg') && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) $('keysDlg').close();
});
$('speakLineBtn').addEventListener('click', speakLine);
$('closeBtn').addEventListener('click', closeCard);
$('saveBtn').addEventListener('click', toggleSave);
$('knownBtn').addEventListener('click', toggleKnown);
$('exportBtn').addEventListener('click', exportApkg);
$('csvBtn').addEventListener('click', exportCsv);
$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (f) importCsv(f);
});
$('savedSearch').addEventListener('input', () => renderSaved());

const rowsBox = $('rows');
for (const ev of ['wheel', 'touchmove', 'pointerdown']) rowsBox.addEventListener(ev, noteUserScroll, { passive: true });
rowsBox.addEventListener('keydown', (e) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) noteUserScroll(); });

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = e.target && e.target.tagName;
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (S.ep && S.tab === 'lines' && !OVERLAY) {
    // Episode quiz keys: 1-4 answer, Space plays the line (or goes on once answered), Esc stops.
    const k = Number(e.key);
    if (e.key === 'Escape') { e.preventDefault(); closeEpisodeQuiz(); return; }
    if (k >= 1 && k <= 4 && epItem() && S.ep.answer == null) { e.preventDefault(); answerEp(epChoices(epItem())[k - 1]?.value); return; }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!epItem()) closeEpisodeQuiz();
      else if (S.ep.answer != null) nextEp();
      else if (epItem().kind !== 'meaning') playEpClip();
      return;
    }
    if (e.key !== '?') return; // other shortcuts are off during the quiz
  }
  if (S.review && S.tab === 'saved' && connectedView()) {
    // Review keys: Space/Enter show the answer, 1-4 grade, Esc stops.
    const g = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' }[e.key];
    if (e.key === 'Escape') { e.preventDefault(); stopReview(); return; }
    if ((e.key === ' ' || e.key === 'Enter') && !S.review.shown) { e.preventDefault(); showAnswer(); return; }
    if (g && S.review.shown) { e.preventDefault(); gradeReview(g); return; }
    if (e.key === ' ') { e.preventDefault(); return; }
  }
  if ($('settingsDlg').open) return; // Esc closes it natively
  if ($('keysDlg').open) { if (e.key === '?') { e.preventDefault(); $('keysDlg').close(); } return; } // Esc closes it natively
  if (e.key === '?' && !OVERLAY) { e.preventDefault(); showKeys(); return; }
  if (e.key === 'Escape') { if (S.sel) { e.preventDefault(); closeCard(); } return; }
  if (!connectedView() || S.tab !== 'lines') return;
  switch (e.key) {
    case ' ': e.preventDefault(); if (!(quizHere() && S.quiz.phase === 'asking')) togglePlay(); break;
    case '1': case '2': case '3': case '4':
      if (quizHere() && S.quiz.phase === 'asking') { e.preventDefault(); answerQuiz(quizChoices()[Number(e.key) - 1]?.value); }
      break;
    case 'q': case 'Q': if (!OVERLAY) { e.preventDefault(); toggleQuizMode(); } break;
    case 'ArrowLeft': e.preventDefault(); seekRelative(-1); break;
    case 'ArrowRight': e.preventDefault(); seekRelative(1); break;
    case 'r': case 'R': e.preventDefault(); seekRelative(0); break;
    case 'a': case 'A': if (!OVERLAY && S.cues.length && S.trackId !== DOM_TRACK) { e.preventDefault(); toggleAutoPause(); } break;
    case 's': case 'S': if (!OVERLAY) { e.preventDefault(); setSpeed(nextSpeed(S.rate)); } break;
    case 'v': case 'V': if (S.sel) { e.preventDefault(); speakWord(); } break;
    case 'k': case 'K': if (S.sel) { e.preventDefault(); toggleKnown(); } break;
    case 'l': case 'L': e.preventDefault(); speakLine(); break;
    case 'p': case 'P': if (S.lang && S.lang.reading) { e.preventDefault(); togglePinyin(); } break;
  }
});

// ================================================================ start
platform.onTabsChanged(() => refreshTab());
await loadStorage();
render();
refreshTab();

if (isDemo) {
  // Demo helpers for previews and visual checks: ?demo&select=电影 opens the card on that word.
  const p = new URLSearchParams(location.search);
  if (p.get('tab') === 'saved') { S.tab = 'saved'; render(); }
  const want = p.get('select');
  if (want) {
    const timer = setInterval(() => {
      const line = currentLine();
      if (!S.engine || !line) return;
      const seg = segmentsFor(line).find((s) => s.word && s.text === want);
      clearInterval(timer);
      if (seg) {
        selectWord(seg, line);
        if (p.get('paused') !== 'off') { S.pausedByUs = true; renderPausedNote(); }
      }
    }, 100);
  }
}
