// Zìmù MAIN-world script. Runs inside Netflix's page at document_start.
// 1. Asks Netflix's manifest request for WebVTT text subtitles.
// 2. Reads subtitle tracks from the manifest (old "timedtexttracks" or v4 "textTracks")
//    and posts them to the bridge. Falls back to scanning the player's objects.
// 3. Seeks with Netflix's player API (never video.currentTime) and fetches URLs on request.
// Every hook is wrapped in try/catch: a bug here must never break Netflix.
(function () {
  'use strict';
  const w = globalThis;
  if (w.__zimuMain) return;
  w.__zimuMain = true;

  const TAG_MAIN = 'main';
  const TAG_BRIDGE = 'bridge';
  const WEBVTT_PROFILE = 'webvtt-lssdh-ios8';
  // Text formats we can parse, best first. imsc1.1 / dfxp / simplesdh are TTML.
  const TEXT_FORMATS = ['webvtt-lssdh-ios8', 'imsc1.1', 'dfxp-ls-sdh', 'simplesdh'];
  const TEXT_FORMAT_RE = /webvtt|imsc|dfxp|ttml|simplesdh/i;
  const PROFILE_RE = /^(playready|heaac|xheaac|ddplus|h264|hevc|vp9|av1|dfxp|simplesdh|imsc|nflx-cmisc|webvtt)/i;

  // Counters the panel logs, to tell "hooks never ran" from "no manifest seen" from "manifest not understood".
  const diag = { version: 3, stringifyHits: 0, manifestsSeen: 0, tracksSent: 0, scans: 0, scanTracks: 0, hooks: [], request: null, unrecognized: null };
  const postDiag = () => post({ type: 'diag', diag: structuredClone(diag) });

  const post = (msg) => {
    try { w.postMessage({ zimu: TAG_MAIN, ...msg }, '*'); } catch (_) { /* ignore */ }
  };

  // ---------- 1. Patch the manifest request ----------
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function patchRequest(obj, depth) {
    if (!isObj(obj)) return;
    const p = obj.profiles;
    if (Array.isArray(p) && p.length && p.every((x) => typeof x === 'string') && p.some((x) => PROFILE_RE.test(x))) {
      if (!p.includes(WEBVTT_PROFILE)) p.push(WEBVTT_PROFILE);
      // Netflix's v4 manifests only include download URLs for the selected subtitle track
      // ("partial hydration"). Ask for all of them so the English line has a file too.
      obj.supportsPartialHydration = false;
      if (obj.showAllSubDubTracks === false) obj.showAllSubDubTracks = true;
      diag.request = { manifestVersion: obj.manifestVersion ?? null, profiles: p.length };
      if (diag.stringifyHits++ === 0) postDiag();
    }
    if (depth >= 3) return;
    let n = 0;
    for (const k in obj) {
      if (++n > 64) break;
      const v = obj[k];
      if (isObj(v)) patchRequest(v, depth + 1);
    }
  }

  try {
    const origStringify = w.JSON.stringify;
    w.JSON.stringify = function zimuStringify(value, ...rest) {
      try { if (isObj(value)) patchRequest(value, 1); } catch (_) { /* ignore */ }
      return origStringify.call(this, value, ...rest);
    };
    diag.hooks.push('stringify');
  } catch (_) { /* ignore */ }

  // ---------- 2. Read the manifest (old timedtexttracks and v4 textTracks) ----------
  const sentKeys = new Set();
  const cache = new Map(); // movieId -> last payload

  function collectUrls(d) {
    if (!d) return [];
    let urls = [];
    if (typeof d === 'string') urls.push(d);
    if (isObj(d.downloadUrls)) urls = urls.concat(Object.values(d.downloadUrls));
    if (Array.isArray(d.urls)) urls = urls.concat(d.urls.map((u) => (typeof u === 'string' ? u : u && (u.url || u.href))));
    if (typeof d.url === 'string') urls.push(d.url);
    return urls.filter((u) => typeof u === 'string' && /^https?:/.test(u));
  }

  /** [[format, downloadable], ...] from either a format-keyed object or an array of entries. */
  function downloadEntries(t) {
    const dl = t.ttDownloadables || t.downloadables;
    if (Array.isArray(dl)) {
      return dl.filter(isObj).map((d) => [String(d.contentProfile || d.profile || d.format || d.type || ''), d]);
    }
    if (isObj(dl)) return Object.entries(dl);
    return [];
  }

  function normType(t) {
    const s = String(t.rawTrackType || t.trackType || t.type || '');
    return /closed|assistive|sdh|cc/i.test(s) ? 'closedcaptions' : 'subtitles';
  }

  function extractTrack(t) {
    const entries = downloadEntries(t);
    const formats = [];
    const rank = (f) => { const i = TEXT_FORMATS.indexOf(f); return i < 0 ? TEXT_FORMATS.length : i; };
    for (const [fmt, d] of entries) {
      if (!TEXT_FORMAT_RE.test(fmt)) continue;
      const urls = collectUrls(d);
      if (urls.length) formats.push({ fmt, urls });
    }
    formats.sort((a, b) => rank(a.fmt) - rank(b.fmt));
    const hasImages = entries.some(([fmt]) => /cmisc|image/i.test(fmt));
    return {
      id: String(t.new_track_id || t.trackId || t.id || `${t.language}-${normType(t)}`),
      language: t.language || t.bcp47 || t.languageCode || '',
      languageDescription: t.languageDescription || t.displayName || t.language || t.bcp47 || '',
      rawTrackType: normType(t),
      isForcedNarrative: !!(t.isForcedNarrative || t.isForced),
      formats,
      imageOnly: !formats.length && hasImages,
      notLoaded: !formats.length && !hasImages, // v4 partial hydration: Netflix sent no files for it
    };
  }

  const looksLikeTextTracks = (arr) => Array.isArray(arr) && arr.some((t) => isObj(t)
    && ('ttDownloadables' in t || 'downloadables' in t || 'isNoneTrack' in t || 'isForcedNarrative' in t));

  function tracksOf(c) {
    if (!isObj(c)) return null;
    if (looksLikeTextTracks(c.timedtexttracks)) return c.timedtexttracks;
    if (looksLikeTextTracks(c.textTracks)) return c.textTracks;
    return null;
  }

  function findManifest(v) {
    if (!isObj(v)) return null;
    const cands = [v, v.result, Array.isArray(v.result) ? v.result[0] : null, v.data, v.manifest, v.result && v.result.manifest];
    for (const c of cands) if (tracksOf(c)) return c;
    let n = 0;
    for (const k in v) {
      if (++n > 64) break;
      if (tracksOf(v[k])) return v[k];
    }
    return null;
  }

  // Later manifests for the same title may hydrate tracks the first one left empty: keep the best of both.
  function merge(prev, next) {
    if (!prev) return next;
    const byId = new Map(prev.map((t) => [t.id, t]));
    const out = next.map((t) => {
      const old = byId.get(t.id);
      byId.delete(t.id);
      return old && !t.formats.length && old.formats.length ? { ...t, formats: old.formats, imageOnly: false, notLoaded: false } : t;
    });
    return out.concat([...byId.values()]);
  }

  function publish(movieId, tracks, source) {
    const merged = merge(cache.get(movieId)?.tracks, tracks);
    const payload = { type: 'tracks', movieId, tracks: merged, source };
    cache.set(movieId, payload);
    const key = movieId + '|' + merged.map((t) => t.id + ':' + t.formats.map((f) => f.urls[0]).join(',')).join(';');
    if (sentKeys.has(key)) return;
    sentKeys.add(key);
    post(payload);
    diag.tracksSent++;
    postDiag();
    try {
      console.info('[Zìmù] subtitle tracks found for', movieId, `(${source})`,
        merged.map((t) => t.language + (t.formats.length ? '' : t.imageOnly ? ' (images)' : ' (no file)')));
    } catch (_) { /* ignore */ }
  }

  function inspect(v) {
    try {
      const m = findManifest(v);
      if (!m) return false;
      diag.manifestsSeen++;
      const movieId = String(m.movieId ?? m.viewableId ?? m.videoId ?? (/\/watch\/(\d+)/.exec(w.location?.pathname || '') || [])[1] ?? '');
      const tracks = tracksOf(m).filter((t) => isObj(t) && !t.isNoneTrack && !t.isNone).map(extractTrack);
      publish(movieId, tracks, 'manifest');
      return true;
    } catch (_) { return false; }
  }

  const origParse = w.JSON.parse;
  const maybeManifestText = (t) => typeof t === 'string' && t.length > 100 && t.includes('ownloadables')
    && (t.includes('timedtexttracks') || t.includes('textTracks'));
  const inspectText = (t) => {
    try { if (maybeManifestText(t)) inspect(origParse.call(w.JSON, t)); } catch (_) { /* not JSON */ }
  };
  // Record the shape of big manifest-like objects we did NOT understand, for debugging.
  const noteUnrecognized = (text, result) => {
    try {
      if (typeof text !== 'string' || text.length < 5000 || diag.unrecognized) return;
      if (!(text.includes('"movieId"') || text.includes('"viewableId"'))) return;
      const r = isObj(result) && isObj(result.result) ? result.result : result;
      if (!isObj(r) || !('movieId' in r || 'viewableId' in r)) return;
      diag.unrecognized = Object.keys(r).slice(0, 60);
      postDiag();
    } catch (_) { /* ignore */ }
  };

  try {
    w.JSON.parse = function zimuParse(text, ...rest) {
      const result = origParse.call(this, text, ...rest);
      try {
        if (!(maybeManifestText(text) && inspect(result))) noteUnrecognized(text, result);
      } catch (_) { /* ignore */ }
      return result;
    };
    diag.hooks.push('parse');
  } catch (_) { /* ignore */ }

  try {
    const R = w.Response && w.Response.prototype;
    if (R && typeof R.json === 'function') {
      const origJson = R.json;
      R.json = function zimuJson(...args) {
        const p = origJson.apply(this, args);
        try {
          return p.then((v) => { inspect(v); return v; });
        } catch (_) {
          return p;
        }
      };
      diag.hooks.push('response.json');
    }
    if (R && typeof R.text === 'function') {
      const origText = R.text;
      R.text = function zimuText(...args) {
        const p = origText.apply(this, args);
        try {
          return p.then((t) => { inspectText(t); return t; });
        } catch (_) {
          return p;
        }
      };
      diag.hooks.push('response.text');
    }
  } catch (_) { /* ignore */ }

  // XMLHttpRequest responses (text or json), in case the player doesn't use fetch.
  try {
    const X = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
    if (X && typeof X.send === 'function') {
      const onLoad = function () {
        try {
          const rt = this.responseType;
          if (rt === '' || rt === 'text') inspectText(this.responseText);
          else if (rt === 'json') inspect(this.response);
        } catch (_) { /* ignore */ }
      };
      const origSend = X.send;
      X.send = function zimuSend(...args) {
        try { this.addEventListener('load', onLoad); } catch (_) { /* ignore */ }
        return origSend.apply(this, args);
      };
      diag.hooks.push('xhr');
    }
  } catch (_) { /* ignore */ }

  // ---------- 2b. Fallback: read tracks from the player's own objects ----------
  // Used only when no manifest was understood. Bounded walk, on demand, never throws.
  function playerSession() {
    const vp = w.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    if (!vp) return null;
    const ids = vp.getAllPlayerSessionIds();
    const id = ids.find((s) => s.startsWith('watch')) ?? ids.at(-1);
    return id ? vp.getVideoPlayerBySessionId(id) : null;
  }

  function findUrlEntries(root, limit = 40000) {
    const found = new Map(); // trackId -> [{ fmt, urls }]
    const seen = new Set();
    const queue = [[root, 0]];
    let visited = 0;
    while (queue.length && visited < limit) {
      const [o, depth] = queue.shift();
      if (!o || typeof o !== 'object' || seen.has(o)) continue;
      seen.add(o);
      visited++;
      if (o === w || (w.Node && o instanceof w.Node) || ArrayBuffer.isView(o) || o instanceof ArrayBuffer) continue;
      try {
        if (typeof o.trackId === 'string' && Array.isArray(o.urls) && o.urls.length) {
          const fmt = String(o.profile || o.contentProfile || o.format || '');
          const urls = collectUrls(o);
          if (urls.length && (!fmt || TEXT_FORMAT_RE.test(fmt))) {
            const list = found.get(o.trackId) || [];
            list.push({ fmt: fmt || 'webvtt-lssdh-ios8', urls });
            found.set(o.trackId, list);
          }
        }
        if (depth >= 10) continue;
        const keys = Array.isArray(o) ? o.keys() : Object.keys(o);
        let n = 0;
        for (const k of keys) {
          if (++n > 400) break;
          let v;
          try { v = o[k]; } catch (_) { continue; }
          if (v && typeof v === 'object') queue.push([v, depth + 1]);
        }
      } catch (_) { /* getters may throw */ }
    }
    return found;
  }

  function scanPlayer() {
    diag.scans++;
    try {
      const player = playerSession();
      if (!player) return;
      const list = (player.getTimedTextTrackList && player.getTimedTextTrackList()) || [];
      const urlMap = findUrlEntries(player);
      const movieId = String((player.getMovieId && player.getMovieId()) || (/\/watch\/(\d+)/.exec(w.location?.pathname || '') || [])[1] || '');
      const tracks = list.filter((t) => isObj(t) && !t.isNoneTrack && !t.isNone).map((t) => {
        const id = String(t.trackId || t.id || '');
        const formats = (urlMap.get(id) || []).sort((a, b) => TEXT_FORMATS.indexOf(a.fmt) - TEXT_FORMATS.indexOf(b.fmt));
        return {
          id,
          language: t.bcp47 || t.language || '',
          languageDescription: t.displayName || t.languageDescription || t.bcp47 || '',
          rawTrackType: normType(t),
          isForcedNarrative: !!(t.isForcedNarrative || t.isForced),
          formats,
          imageOnly: !formats.length && !!t.isImageBased,
          notLoaded: !formats.length && !t.isImageBased,
        };
      });
      diag.scanTracks = tracks.length;
      if (tracks.length) publish(movieId, tracks, 'player');
      else postDiag();
    } catch (err) {
      diag.scanError = String(err).slice(0, 200);
      postDiag();
    }
  }

  // ---------- 3. Commands from the bridge ----------
  function seek(seconds) {
    const vp = w.netflix.appContext.state.playerApp.getAPI().videoPlayer;
    const ids = vp.getAllPlayerSessionIds();
    const id = ids.find((s) => s.startsWith('watch')) ?? ids.at(-1);
    vp.getVideoPlayerBySessionId(id).seek(Math.max(0, Math.round(seconds * 1000)));
  }

  w.addEventListener('message', (e) => {
    try {
      if (e.source !== w) return;
      const d = e.data;
      if (!d || d.zimu !== TAG_BRIDGE) return;
      if (d.type === 'seek' && Number.isFinite(d.seconds)) {
        try { seek(d.seconds); } catch (err) { post({ type: 'error', where: 'seek', message: String(err) }); }
      } else if (d.type === 'fetch' && typeof d.url === 'string') {
        fetch(d.url, { credentials: 'omit' })
          .then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
          .then((text) => post({ type: 'fetchResult', id: d.id, ok: true, text }))
          .catch((err) => post({ type: 'fetchResult', id: d.id, ok: false, error: String(err) }));
      } else if (d.type === 'scan') {
        scanPlayer();
      } else if (d.type === 'resend') {
        for (const payload of cache.values()) post(payload);
        postDiag();
      }
    } catch (_) { /* ignore */ }
  });
})();
