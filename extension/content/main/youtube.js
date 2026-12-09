// Zìmù MAIN-world script for YouTube. Reports caption tracks from the player response and
// fetches caption files for the panel. Since 2025 YouTube only serves caption files to
// requests carrying the player's proof-of-origin token, so this script watches the player's
// own caption requests and reuses one (with the language swapped) for every download.
(function () {
  'use strict';
  const w = window;
  if (w.__zimuMain) return;
  w.__zimuMain = true;

  const post = (msg) => { try { w.postMessage({ zimu: 'main', ...msg }, '*'); } catch (_) { /* ignore */ } };
  const templates = new Map(); // videoId -> a timedtext URL the player used (has pot)
  let lastKey = '';

  function noteUrl(u) {
    try {
      const url = new URL(u, location.href);
      if (!url.pathname.includes('/api/timedtext') || !url.searchParams.get('pot')) return;
      templates.set(url.searchParams.get('v'), url.href);
    } catch (_) { /* ignore */ }
  }
  try {
    const origFetch = w.fetch;
    w.fetch = function (input, init) {
      try { noteUrl(typeof input === 'string' ? input : input && input.url); } catch (_) { /* ignore */ }
      return origFetch.apply(this, arguments);
    };
    const X = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
    if (X) {
      const origOpen = X.open;
      X.open = function (method, url) {
        try { noteUrl(String(url)); } catch (_) { /* ignore */ }
        return origOpen.apply(this, arguments);
      };
    }
  } catch (_) { /* ignore */ }

  const player = () => document.getElementById('movie_player');
  const label = (n) => (n && (n.simpleText || (n.runs || []).map((r) => r.text).join(''))) || '';

  function report(force) {
    try {
      const p = player();
      const resp = p && p.getPlayerResponse ? p.getPlayerResponse() : w.ytInitialPlayerResponse;
      const videoId = resp && resp.videoDetails && resp.videoDetails.videoId;
      if (!videoId) return;
      const list = (resp.captions && resp.captions.playerCaptionsTracklistRenderer && resp.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
      const tracks = list.map((t) => ({
        id: t.vssId || `${t.languageCode}:${t.kind || ''}`,
        language: t.languageCode,
        languageDescription: label(t.name) || t.languageCode,
        rawTrackType: t.kind === 'asr' ? 'asr' : 'subtitles',
        isForcedNarrative: false,
        formats: [{ fmt: 'webvtt', urls: [`${t.baseUrl}&fmt=vtt`] }],
        imageOnly: false,
      }));
      // English line for any video: YouTube's machine translation of the best other track.
      if (!tracks.some((t) => /^en\b/i.test(t.language) && t.rawTrackType !== 'asr')) {
        const src = list.find((t) => t.kind !== 'asr' && !/^en\b/i.test(t.languageCode) && t.isTranslatable)
          || list.find((t) => t.isTranslatable && !/^en\b/i.test(t.languageCode));
        if (src) {
          tracks.push({
            id: 'tlang:en', language: 'en', languageDescription: 'English (auto-translated)', rawTrackType: 'subtitles',
            isForcedNarrative: false, formats: [{ fmt: 'webvtt', urls: [`${src.baseUrl}&fmt=vtt&tlang=en`] }], imageOnly: false,
          });
        }
      }
      const key = videoId + '|' + tracks.map((t) => t.id).join(',');
      if (!force && key === lastKey) return;
      lastKey = key;
      post({ type: 'tracks', movieId: videoId, tracks });
    } catch (_) { /* ignore */ }
  }
  setInterval(() => report(false), 1000);
  document.addEventListener('yt-navigate-finish', () => setTimeout(() => report(false), 500));

  /** Make the player request captions once, so its tokened request can be reused. Concurrent
   *  callers (Chinese track + English line) share one attempt; it retries once. */
  const inFlight = new Map();
  function ensureTemplate(videoId, lang) {
    if (templates.has(videoId)) return Promise.resolve(templates.get(videoId));
    if (!inFlight.has(videoId)) {
      const p = requestTemplate(videoId, lang).then((t) => t || requestTemplate(videoId, lang));
      inFlight.set(videoId, p);
      p.finally(() => inFlight.delete(videoId));
    }
    return inFlight.get(videoId);
  }

  async function requestTemplate(videoId, lang) {
    if (templates.has(videoId)) return templates.get(videoId);
    const p = player();
    if (!p || !p.setOption) return null;
    let before = null;
    try { before = p.getOption('captions', 'track'); } catch (_) { /* ignore */ }
    try { p.loadModule('captions'); p.setOption('captions', 'track', { languageCode: lang || 'en' }); } catch (_) { /* ignore */ }
    for (let i = 0; i < 80 && !templates.has(videoId); i++) await new Promise((r) => setTimeout(r, 100));
    // Put the user's caption setting back.
    try {
      if (before && before.languageCode) p.setOption('captions', 'track', before);
      else { p.setOption('captions', 'track', {}); p.unloadModule('captions'); }
    } catch (_) { /* ignore */ }
    return templates.get(videoId) || null;
  }

  async function fetchCaptions(u) {
    const want = new URL(u, location.href);
    if (!want.pathname.includes('/api/timedtext')) return (await fetch(u, { credentials: 'omit' })).text();
    const videoId = want.searchParams.get('v');
    const tpl = await ensureTemplate(videoId, want.searchParams.get('lang'));
    if (!tpl) throw new Error('YouTube did not provide captions');
    const url = new URL(tpl);
    for (const k of ['lang', 'kind', 'name', 'tlang']) {
      if (want.searchParams.has(k)) url.searchParams.set(k, want.searchParams.get(k)); else url.searchParams.delete(k);
    }
    url.searchParams.set('fmt', 'vtt');
    const res = await fetch(url.href, { credentials: 'include' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text();
  }

  w.addEventListener('message', (e) => {
    if (e.source !== w || !e.data || e.data.zimu !== 'bridge') return;
    const d = e.data;
    if (d.type === 'fetch') {
      fetchCaptions(d.url).then((text) => post({ type: 'fetchResult', id: d.id, ok: true, text }))
        .catch((err) => post({ type: 'fetchResult', id: d.id, ok: false, error: String(err) }));
    } else if (d.type === 'resend') {
      report(true);
    }
  });
})();
