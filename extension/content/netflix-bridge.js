// Zìmù isolated-world bridge. Collects tracks from the MAIN script, reports playback
// state to the side panel over a "zimu" port, and relays play/pause/seek/fetch commands.
(function () {
  'use strict';
  if (window.__zimuBridge) return;
  window.__zimuBridge = true;

  const tracksByMovie = new Map(); // movieId -> { tracks, at }
  let latestMovie = null;
  const ports = new Set();
  // Page fetches in flight: bridge-wide id -> { port, id }. The panel and the on-video line
  // each number their own requests from 1, so the bridge must not key by their ids.
  const pendingFetch = new Map();
  let fetchSeq = 0;
  let lastHref = location.href;
  let lastDomLine = null;
  let lastTitleKey = '';
  let titleInfo = { title: '', episode: '' };
  let tickTimer = null;
  const scanCounts = new Map();
  let lastScanAt = 0;
  let mainDiag = null; // null = the MAIN-world script never reported

  const video = () => {
    const all = document.querySelectorAll('video');
    return all.length ? all[all.length - 1] : null;
  };
  const currentMovieId = () => (/\/watch\/(\d+)/.exec(location.pathname) || [])[1] || null;

  function toMain(msg) {
    window.postMessage({ zimu: 'bridge', ...msg }, '*');
  }

  function readTitle() {
    const el = document.querySelector('[data-uia="video-title"]');
    if (!el) return;
    const title = (el.querySelector('h4')?.textContent || '').trim();
    const spans = [...el.querySelectorAll('span')].map((s) => s.textContent.trim());
    let episode = '';
    for (const s of [...spans, el.textContent]) {
      const m = /S(?:eason)?\s*(\d+)\s*[:·.,]?\s*E(?:pisode)?\s*(\d+)/i.exec(s || '');
      if (m) { episode = `S${m[1]} E${m[2]}`; break; }
      const e = /^E(?:p\.?|pisode)?\s*(\d+)$/i.exec(s || '');
      if (e) { episode = `E${e[1]}`; break; }
    }
    const fallback = title || (spans.length ? '' : el.textContent.trim());
    if (title || episode || fallback) titleInfo = { title: title || fallback, episode, movieId: currentMovieId() };
  }

  function stateMessage() {
    const id = currentMovieId();
    let movieId = id;
    let entry = id ? tracksByMovie.get(id) : null;
    if (!entry && latestMovie && id) { // no exact match: fall back to the most recent manifest
      entry = tracksByMovie.get(latestMovie);
      movieId = latestMovie;
    }
    const info = titleInfo.movieId === id ? titleInfo : { title: '', episode: '' };
    return {
      type: 'state',
      watching: !!id,
      movieId,
      tracks: entry ? entry.tracks : [],
      title: info.title || '',
      episode: info.episode || '',
      href: location.href,
      diag: mainDiag,
    };
  }

  function broadcast(msg) {
    for (const p of ports) {
      try { p.postMessage(msg); } catch (_) { ports.delete(p); }
    }
  }
  const sendState = () => broadcast(stateMessage());

  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.zimu !== 'main') return;
    if (d.type === 'tracks' && Array.isArray(d.tracks)) {
      const id = String(d.movieId || '');
      tracksByMovie.set(id, { tracks: d.tracks, at: Date.now() });
      latestMovie = id;
      sendState();
    } else if (d.type === 'diag') {
      mainDiag = d.diag;
      sendState();
    } else if (d.type === 'fetchResult') {
      const req = pendingFetch.get(d.id);
      pendingFetch.delete(d.id);
      if (req) {
        try { req.port.postMessage({ type: 'pageFetchResult', id: req.id, ok: d.ok, text: d.text, error: d.error }); } catch (_) { /* gone */ }
      }
    }
  });

  function domLine() {
    const c = document.querySelector('.player-timedtext-text-container')
      || document.querySelector('.player-timedtext');
    if (!c) return '';
    return (c.innerText || c.textContent || '').trim();
  }

  function tick() {
    if (!ports.size) return;
    const v = video();
    broadcast({
      type: 'time',
      t: v ? v.currentTime : 0,
      paused: v ? v.paused : true,
      duration: v && Number.isFinite(v.duration) ? v.duration : 0,
      hasVideo: !!v,
    });
    const line = domLine();
    if (line !== lastDomLine) {
      lastDomLine = line;
      broadcast({ type: 'domline', text: line });
    }
  }

  // ---------- On-video line ("Show on video") ----------
  // An extension page framed over the bottom of the player. It connects back to this
  // bridge like the side panel does; Netflix's own subtitles are hidden while it's on.
  let overlayOn = false;
  let frame = null;
  let frameReady = false; // true once the overlay page has loaded (false while (re)loading)
  let hideStyle = null;
  const overlayHost = () => document.fullscreenElement || document.body;

  function syncOverlay() {
    const want = overlayOn && !!currentMovieId() && !!document.body;
    if (want && !frame) {
      frame = document.createElement('iframe');
      frame.src = chrome.runtime.getURL('overlay/overlay.html');
      frame.title = 'Zìmù';
      frame.setAttribute('allowtransparency', 'true');
      frameReady = false;
      frame.addEventListener('load', () => { frameReady = true; });
      Object.assign(frame.style, {
        position: 'fixed', left: '50%', bottom: '4%', transform: 'translateX(-50%)',
        width: 'min(92vw, 1100px)', height: '0px', border: '0', margin: '0', padding: '0',
        background: 'transparent', colorScheme: 'normal', zIndex: '2147483647', display: 'block',
        transition: 'bottom 0.2s ease',
      });
      overlayHost().appendChild(frame);
      hideStyle = document.createElement('style');
      hideStyle.textContent = '.player-timedtext { opacity: 0 !important; }';
      document.documentElement.appendChild(hideStyle);
    } else if (!want && frame) {
      frame.remove();
      hideStyle?.remove();
      frame = null;
      frameReady = false;
      hideStyle = null;
    }
  }

  chrome.storage.local.get('settings').then(({ settings }) => {
    overlayOn = !!(settings && settings.overlay);
    syncOverlay();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    overlayOn = !!(changes.settings.newValue && changes.settings.newValue.overlay);
    syncOverlay();
  });

  window.addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (d && d.zimuOverlay === 'size' && Number.isFinite(d.height)) {
      frame.style.height = `${Math.min(Math.max(0, d.height), Math.round(window.innerHeight * 0.85))}px`;
    }
  });

  // Mouse movement over the video shows the overlay's reading switch (throttled).
  let lastMouse = 0;
  let lastMouseMove = 0;
  document.addEventListener('mousemove', () => {
    lastMouseMove = Date.now();
    // Before the overlay page loads, the frame is still about:blank with Netflix's origin.
    if (!frame || !frameReady || !frame.contentWindow || Date.now() - lastMouse < 250) return;
    lastMouse = Date.now();
    try {
      frame.contentWindow.postMessage({ zimuOverlay: 'mouse' }, new URL(chrome.runtime.getURL('')).origin);
    } catch (_) { /* frame navigating */ }
  }, { passive: true, capture: true });

  // While Netflix's player controls are showing, lift the line above them so it doesn't
  // cover the timeline; drop back down when they hide.
  const BASE_BOTTOM = 0.04; // fraction of the viewport height
  const CONTROL_SELECTOR = [
    '[data-uia="timeline"]', '[data-uia="timeline-bar"]', '[data-uia="controls-standard"]',
    '[data-uia^="control-play-pause"]', '[data-uia="control-back10"]', '[data-uia="control-forward10"]',
    '.watch-video--bottom-controls-container',
  ].join(',');
  let controlsSeen = false; // ever found Netflix's controls by selector this session

  function isShown(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= window.innerHeight) return false;
    for (let n = el, i = 0; n && n !== document.documentElement && i < 8; n = n.parentElement, i++) {
      const cs = getComputedStyle(n);
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.05) return false;
    }
    return true;
  }

  /** Top edge (px from the viewport top) of the visible bottom controls, or null. */
  function controlsTop() {
    let top = null;
    for (const el of document.querySelectorAll(CONTROL_SELECTOR)) {
      controlsSeen = true;
      if (!isShown(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.5) continue; // only controls in the bottom half
      top = top == null ? r.top : Math.min(top, r.top);
    }
    return top;
  }

  function placeOverlay() {
    if (!frame) return;
    const vh = window.innerHeight;
    let bottom = Math.round(vh * BASE_BOTTOM);
    const top = controlsTop();
    if (top != null) bottom = Math.max(bottom, Math.round(vh - top + 12));
    else if (!controlsSeen && Date.now() - lastMouseMove < 3000) bottom = Math.max(bottom, Math.round(vh * 0.17)); // fallback
    const css = `${bottom}px`;
    if (frame.style.bottom !== css) frame.style.bottom = css;
  }
  setInterval(placeOverlay, 120);

  // Only the fullscreen element and its children are shown in fullscreen: follow it.
  document.addEventListener('fullscreenchange', () => {
    if (frame && !overlayHost().contains(frame)) {
      frameReady = false; // moving an iframe reloads it
      overlayHost().appendChild(frame);
    }
  });

  setInterval(() => {
    syncOverlay();
    if (location.href !== lastHref) {
      lastHref = location.href;
      lastDomLine = null;
      sendState();
    }
    if (!ports.size) return;
    // No manifest understood for this title yet: ask MAIN to read the player's objects
    // (every 3 s, at most 10 times per title).
    const id = currentMovieId();
    if (id && !(tracksByMovie.get(id)?.tracks.some((t) => t.formats.length))) {
      const n = scanCounts.get(id) || 0;
      if (n < 10 && Date.now() - lastScanAt > 3000) {
        scanCounts.set(id, n + 1);
        lastScanAt = Date.now();
        toMain({ type: 'scan' });
      }
    }
    readTitle();
    const key = `${titleInfo.title}|${titleInfo.episode}|${titleInfo.movieId}`;
    if (key !== lastTitleKey) {
      lastTitleKey = key;
      sendState();
    }
  }, 500);

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'zimu') return;
    ports.add(port);
    readTitle();
    port.postMessage(stateMessage());
    lastDomLine = null;
    toMain({ type: 'resend' });
    if (!tickTimer) tickTimer = setInterval(tick, 150);

    port.onMessage.addListener((msg) => {
      const v = video();
      switch (msg && msg.type) {
        case 'pause': if (v) v.pause(); break;
        case 'play': if (v) v.play().catch(() => {}); break;
        case 'seek': toMain({ type: 'seek', seconds: msg.seconds }); break;
        case 'pageFetch':
          fetchSeq += 1;
          pendingFetch.set(fetchSeq, { port, id: msg.id });
          toMain({ type: 'fetch', id: fetchSeq, url: msg.url });
          break;
        case 'getState': port.postMessage(stateMessage()); break;
      }
    });
    port.onDisconnect.addListener(() => {
      ports.delete(port);
      for (const [id, req] of pendingFetch) if (req.port === port) pendingFetch.delete(id);
      if (!ports.size && tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    });
  });
})();
