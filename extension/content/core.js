// Zìmù bridge (isolated world), shared by every site. The site adapter loaded before this
// file (content/sites/*.js) sets window.__zimuSite. The bridge collects tracks from the
// site's MAIN-world script, reports playback to the side panel and the on-video line over
// "zimu" ports, relays play/pause/seek/rate/fetch, and places the on-video line over the player.
//
// Adapter interface (all optional except id, name, videoId):
//   id, name                  site id and display name ("Netflix")
//   videoId()                 id of the video being watched, or null when not watching
//   readTitle()               { title, episode } or null
//   video()                   the <video> element (default: the last one on the page)
//   playerRect()              area to place the on-video line over (default: the video's box)
//   domLine()                 subtitle text currently drawn by the site (fallback mode)
//   seek(seconds, toMain)     default: video.currentTime = seconds
//   hideCss                   CSS that hides the site's own subtitles while the line is on video
//   controlsSelector          the site's player controls (the line lifts above them)
//   wantsScan                 ask MAIN to scan the player when no tracks were found (Netflix)
//   localTracks()             extra tracks read in this world (e.g. video.textTracks)
//   inlineCues(trackId)       cues for a local track: [{ start, end, text }]
(function () {
  'use strict';
  if (window.__zimuBridge) return;
  const site = window.__zimuSite;
  if (!site) return;
  window.__zimuBridge = true;

  const tracksByMovie = new Map(); // video id -> { tracks, at }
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
  let lastLocalKey = '';
  let tickTimer = null;
  const scanCounts = new Map();
  let lastScanAt = 0;
  let mainDiag = null; // null = the MAIN-world script never reported

  const video = () => {
    if (site.video) return site.video();
    const all = document.querySelectorAll('video');
    return all.length ? all[all.length - 1] : null;
  };
  const currentId = () => { try { return site.videoId(); } catch (_) { return null; } };

  function toMain(msg) {
    window.postMessage({ zimu: 'bridge', ...msg }, '*');
  }

  function readTitle() {
    try {
      const t = site.readTitle && site.readTitle();
      if (t && (t.title || t.episode)) titleInfo = { title: t.title || '', episode: t.episode || '', movieId: currentId() };
    } catch (_) { /* ignore */ }
  }

  function localTracks() {
    try { return (site.localTracks && site.localTracks()) || []; } catch (_) { return []; }
  }

  function stateMessage() {
    const id = currentId();
    let movieId = id;
    let entry = id ? tracksByMovie.get(id) : null;
    if (!entry && latestMovie && id && site.id === 'netflix') { // Netflix: fall back to the most recent manifest
      entry = tracksByMovie.get(latestMovie);
      movieId = latestMovie;
    }
    const info = titleInfo.movieId === id ? titleInfo : { title: '', episode: '' };
    const tracks = [...(entry ? entry.tracks : [])];
    for (const t of localTracks()) if (!tracks.some((x) => x.id === t.id)) tracks.push(t);
    return {
      type: 'state',
      site: site.name,
      watching: !!id,
      movieId,
      tracks,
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
    try { return ((site.domLine && site.domLine()) || '').trim(); } catch (_) { return ''; }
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
      rate: v ? v.playbackRate : 1,
    });
    const line = domLine();
    if (line !== lastDomLine) {
      lastDomLine = line;
      broadcast({ type: 'domline', text: line });
    }
  }

  // Local (inline) tracks are fetched through pageFetch with a zimu-inline: URL.
  function inlineVtt(trackId) {
    const cues = (site.inlineCues && site.inlineCues(trackId)) || [];
    const ts = (s) => {
      const ms = Math.max(0, Math.round(s * 1000));
      const h = Math.floor(ms / 3600000);
      const m = Math.floor((ms % 3600000) / 60000);
      const sec = Math.floor((ms % 60000) / 1000);
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
    };
    return 'WEBVTT\n\n' + cues.map((c) => `${ts(c.start)} --> ${ts(c.end)}\n${c.text}`).join('\n\n') + '\n';
  }

  // ---------- On-video line ("Show on video") ----------
  // An extension page framed over the bottom of the player. It connects back to this
  // bridge like the side panel does; the site's own subtitles are hidden while it's on.
  let overlayOn = false;
  let frame = null;
  let frameReady = false; // true once the overlay page has loaded (false while (re)loading)
  let hideStyle = null;
  const overlayHost = () => document.fullscreenElement || document.body;

  function syncOverlay() {
    const want = overlayOn && !!currentId() && !!document.body;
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
      if (site.hideCss) {
        hideStyle = document.createElement('style');
        hideStyle.textContent = site.hideCss;
        document.documentElement.appendChild(hideStyle);
      }
      placeOverlay();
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
      frame.style.height = `${Math.min(Math.max(0, d.height), overlayRoom())}px`;
      sendRoom();
    }
  });
  // The tallest the frame may grow. The overlay sizes the word card to fit inside it.
  const overlayRoom = () => Math.round(window.innerHeight * 0.85);
  function sendRoom() {
    if (!frame || !frameReady || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ zimuOverlay: 'room', height: overlayRoom() }, new URL(chrome.runtime.getURL('')).origin);
    } catch (_) { /* frame navigating */ }
  }
  window.addEventListener('resize', sendRoom, { passive: true });

  // Mouse movement over the video shows the overlay's reading switch (throttled).
  let lastMouse = 0;
  let lastMouseMove = 0;
  document.addEventListener('mousemove', () => {
    lastMouseMove = Date.now();
    // Before the overlay page loads, the frame is still about:blank with the site's origin.
    if (!frame || !frameReady || !frame.contentWindow || Date.now() - lastMouse < 250) return;
    lastMouse = Date.now();
    try {
      frame.contentWindow.postMessage({ zimuOverlay: 'mouse' }, new URL(chrome.runtime.getURL('')).origin);
    } catch (_) { /* frame navigating */ }
  }, { passive: true, capture: true });

  // Place the line over the player (its own box on YouTube; the whole window on Netflix),
  // lifted above the site's controls while they show.
  const BASE_BOTTOM = 0.04; // fraction of the player height
  let controlsSeen = false; // ever found the site's controls by selector this session

  function isShown(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= window.innerHeight) return false;
    for (let n = el, i = 0; n && n !== document.documentElement && i < 8; n = n.parentElement, i++) {
      const cs = getComputedStyle(n);
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.05) return false;
    }
    return true;
  }

  /** Top edge (px from the viewport top) of the visible bottom controls inside rect, or null. */
  function controlsTop(rect) {
    if (!site.controlsSelector) return null;
    let top = null;
    for (const el of document.querySelectorAll(site.controlsSelector)) {
      controlsSeen = true;
      if (!isShown(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.top < rect.top + rect.height * 0.5 || r.top > rect.bottom) continue; // bottom half of the player
      top = top == null ? r.top : Math.min(top, r.top);
    }
    return top;
  }

  function playerRect() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (document.fullscreenElement) return { left: 0, top: 0, width: vw, height: vh, bottom: vh };
    let r = null;
    try { r = site.playerRect && site.playerRect(); } catch (_) { r = null; }
    if (!r) { const v = video(); r = v ? v.getBoundingClientRect() : null; }
    if (!r || r.width < 50 || r.height < 50) return { left: 0, top: 0, width: vw, height: vh, bottom: vh };
    return { left: r.left, top: r.top, width: r.width, height: r.height, bottom: r.bottom };
  }

  function placeOverlay() {
    if (!frame) return;
    const vh = window.innerHeight;
    const rect = playerRect();
    let bottom = Math.round(vh - rect.bottom + rect.height * BASE_BOTTOM);
    const top = controlsTop(rect);
    if (top != null) bottom = Math.max(bottom, Math.round(vh - top + 12));
    else if (!controlsSeen && Date.now() - lastMouseMove < 3000) bottom = Math.max(bottom, Math.round(vh - rect.bottom + rect.height * 0.17)); // fallback
    const css = {
      bottom: `${bottom}px`,
      left: `${Math.round(rect.left + rect.width / 2)}px`,
      width: `${Math.round(Math.min(rect.width * 0.92, 1100))}px`,
    };
    for (const [k, v] of Object.entries(css)) if (frame.style[k] !== v) frame.style[k] = v;
  }
  setInterval(placeOverlay, 120);
  window.addEventListener('scroll', () => placeOverlay(), { passive: true });
  window.addEventListener('resize', () => placeOverlay(), { passive: true });

  // Only the fullscreen element and its children are shown in fullscreen: follow it.
  document.addEventListener('fullscreenchange', () => {
    if (frame && !overlayHost().contains(frame)) {
      frameReady = false; // moving an iframe reloads it
      overlayHost().appendChild(frame);
    }
    placeOverlay();
  });

  setInterval(() => {
    syncOverlay();
    if (location.href !== lastHref) {
      lastHref = location.href;
      lastDomLine = null;
      sendState();
    }
    if (!ports.size) return;
    const id = currentId();
    // No tracks understood for this video yet: ask MAIN to scan the player (every 3 s, at most 10 times).
    if (site.wantsScan && id && !(tracksByMovie.get(id)?.tracks.some((t) => t.formats.length))) {
      const n = scanCounts.get(id) || 0;
      if (n < 10 && Date.now() - lastScanAt > 3000) {
        scanCounts.set(id, n + 1);
        lastScanAt = Date.now();
        toMain({ type: 'scan' });
      }
    }
    const localKey = localTracks().map((t) => t.id + ':' + t.formats.length).join(',');
    if (localKey !== lastLocalKey) { lastLocalKey = localKey; sendState(); }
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
        case 'rate': if (v && msg.rate >= 0.25 && msg.rate <= 2) v.playbackRate = msg.rate; break;
        case 'seek':
          if (site.seek) site.seek(msg.seconds, toMain);
          else if (v && Number.isFinite(msg.seconds)) v.currentTime = Math.max(0, msg.seconds);
          break;
        case 'pageFetch':
          if (typeof msg.url === 'string' && msg.url.startsWith('zimu-inline:')) {
            const text = inlineVtt(msg.url.slice('zimu-inline:'.length));
            try { port.postMessage({ type: 'pageFetchResult', id: msg.id, ok: true, text }); } catch (_) { /* gone */ }
            break;
          }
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
