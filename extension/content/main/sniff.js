// Zìmù MAIN-world script for Viki and other sites: notices subtitle files (WebVTT, SRT,
// TTML) and subtitle lists (JSON with { src|url, srclang|language }) as the page loads
// them, reports them as tracks, and fetches files for the panel from page context.
(function () {
  'use strict';
  const w = window;
  if (w.__zimuMain) return;
  w.__zimuMain = true;

  const post = (msg) => { try { w.postMessage({ zimu: 'main', ...msg }, '*'); } catch (_) { /* ignore */ } };
  const key = () => location.pathname + location.search;
  const found = new Map(); // page key -> Map(url -> track)
  const SUB_URL = /\.(vtt|srt|ttml|dfxp)(\?|#|$)|[?&](format|fmt)=(vtt|srt|ttml)/i;
  const LANG_KEYS = ['srclang', 'language', 'lang', 'language_code', 'languageCode', 'locale', 'code'];

  function langFromUrl(u) {
    const m = /[/_.=-]((?:zh|yue|ja|ko|es|fr|it|pt|de|en)(?:[-_](?:hans|hant|tw|hk|cn|br|pt|mx|es))?)(?=[/._&?-]|$)/i.exec(u);
    return m ? m[1].replace('_', '-') : '';
  }

  function add(url, lang, label) {
    try {
      const abs = new URL(url, location.href).href;
      if (/preview|thumb|sprite|storyboard/i.test(abs)) return; // thumbnail tracks
      const k = key();
      const m = found.get(k) || new Map();
      if (m.has(abs)) return;
      const language = lang || langFromUrl(abs);
      m.set(abs, {
        id: `sniff:${m.size}:${language}`,
        language,
        languageDescription: label || language || `Subtitles ${m.size + 1}`,
        rawTrackType: 'subtitles',
        isForcedNarrative: false,
        formats: [{ fmt: 'sniffed', urls: [abs] }],
        imageOnly: false,
      });
      found.set(k, m);
      post({ type: 'tracks', movieId: k, tracks: [...m.values()] });
    } catch (_) { /* ignore */ }
  }

  function scanJson(v, depth) {
    if (!v || typeof v !== 'object' || depth > 6) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 200)) scanJson(x, depth + 1); return; }
    const src = v.src || v.url || v.file || v.href;
    if (typeof src === 'string' && SUB_URL.test(src)) {
      const lang = LANG_KEYS.map((k) => v[k]).find((x) => typeof x === 'string');
      add(src, lang, typeof v.label === 'string' ? v.label : (typeof v.name === 'string' ? v.name : ''));
    }
    let n = 0;
    for (const k in v) { if (++n > 200) break; const x = v[k]; if (x && typeof x === 'object') scanJson(x, depth + 1); }
  }

  function inspect(url, text) {
    try {
      if (typeof url === 'string' && SUB_URL.test(url) && !/preview|thumb|sprite|storyboard/i.test(url)) { add(url, '', ''); return; }
      if (typeof text !== 'string' || text.length < 20) return;
      const head = text.slice(0, 200).trimStart();
      if (/^WEBVTT/.test(head) && !/(\.jpg|\.png|#xywh)/.test(text.slice(0, 2000))) { add(url, '', ''); return; }
      if ((head[0] === '{' || head[0] === '[') && /\.(vtt|srt|ttml)/i.test(text)) scanJson(JSON.parse(text), 0);
    } catch (_) { /* ignore */ }
  }

  try {
    const origFetch = w.fetch;
    w.fetch = function (input) {
      const url = typeof input === 'string' ? input : input && input.url;
      const p = origFetch.apply(this, arguments);
      try {
        p.then((res) => {
          const ct = res.headers.get('content-type') || '';
          if (SUB_URL.test(url || '') || /vtt|ttml|json|srt|text\/plain/.test(ct)) res.clone().text().then((t) => inspect(url, t)).catch(() => {});
        }).catch(() => {});
      } catch (_) { /* ignore */ }
      return p;
    };
    const X = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
    if (X) {
      const origOpen = X.open;
      X.open = function (method, url) { this.__zimuUrl = String(url); return origOpen.apply(this, arguments); };
      const origSend = X.send;
      X.send = function () {
        try {
          this.addEventListener('load', function () {
            try {
              const rt = this.responseType;
              if (rt === '' || rt === 'text') inspect(this.__zimuUrl, this.responseText);
              else if (rt === 'json') { if (this.response) scanJson(this.response, 0); }
            } catch (_) { /* ignore */ }
          });
        } catch (_) { /* ignore */ }
        return origSend.apply(this, arguments);
      };
    }
  } catch (_) { /* ignore */ }

  // <track src> elements added to the page.
  setInterval(() => {
    for (const t of document.querySelectorAll('track[src]')) {
      if (t.kind === 'subtitles' || t.kind === 'captions' || !t.kind) add(t.src, t.srclang, t.label);
    }
  }, 1500);

  w.addEventListener('message', (e) => {
    if (e.source !== w || !e.data || e.data.zimu !== 'bridge') return;
    const d = e.data;
    if (d.type === 'fetch') {
      fetch(d.url, { credentials: 'include' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
        .then((text) => post({ type: 'fetchResult', id: d.id, ok: true, text }))
        .catch((err) => post({ type: 'fetchResult', id: d.id, ok: false, error: String(err) }));
    } else if (d.type === 'resend') {
      const m = found.get(key());
      if (m) post({ type: 'tracks', movieId: key(), tracks: [...m.values()] });
    }
  });
})();
