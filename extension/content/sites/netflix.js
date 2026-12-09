// Zìmù site adapter: Netflix. Tracks come from content/main/netflix.js (manifest hooks).
window.__zimuSite = {
  id: 'netflix',
  name: 'Netflix',
  videoId: () => (/\/watch\/(\d+)/.exec(location.pathname) || [])[1] || null,
  readTitle() {
    const el = document.querySelector('[data-uia="video-title"]');
    if (!el) return null;
    const title = (el.querySelector('h4')?.textContent || '').trim();
    const spans = [...el.querySelectorAll('span')].map((s) => s.textContent.trim());
    let episode = '';
    for (const s of [...spans, el.textContent]) {
      const m = /S(?:eason)?\s*(\d+)\s*[:·.,]?\s*E(?:pisode)?\s*(\d+)/i.exec(s || '');
      if (m) { episode = `S${m[1]} E${m[2]}`; break; }
      const e = /^E(?:p\.?|pisode)?\s*(\d+)$/i.exec(s || '');
      if (e) { episode = `E${e[1]}`; break; }
    }
    return { title: title || (spans.length ? '' : el.textContent.trim()), episode };
  },
  domLine() {
    const c = document.querySelector('.player-timedtext-text-container') || document.querySelector('.player-timedtext');
    return c ? (c.innerText || c.textContent || '') : '';
  },
  // Never set video.currentTime on Netflix (it crashes the player): seek through its API in MAIN.
  seek: (seconds, toMain) => toMain({ type: 'seek', seconds }),
  hideCss: '.player-timedtext { opacity: 0 !important; }',
  controlsSelector: [
    '[data-uia="timeline"]', '[data-uia="timeline-bar"]', '[data-uia="controls-standard"]',
    '[data-uia^="control-play-pause"]', '[data-uia="control-back10"]', '[data-uia="control-forward10"]',
    '.watch-video--bottom-controls-container',
  ].join(','),
  wantsScan: true,
};
