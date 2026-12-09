// Zìmù site adapter: any page with an HTML5 <video> (also the base for Viki). Tracks come
// from content/main/sniff.js (subtitle files and subtitle lists the page loads) and from the
// video's own text tracks (read here). window.__zimuGenericSite(overrides) builds an adapter.
(function () {
  const pageKey = () => location.pathname + location.search;
  const mainVideo = () => {
    let best = null;
    let area = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      if (r.width * r.height > area) { best = v; area = r.width * r.height; }
    }
    return best;
  };
  const trackId = (t, i) => `tt:${i}:${t.language || ''}:${t.label || ''}`;

  function textTracks(v) {
    if (!v || !v.textTracks) return [];
    return [...v.textTracks].filter((t) => t.kind === 'subtitles' || t.kind === 'captions');
  }

  window.__zimuGenericSite = (overrides = {}) => ({
    id: 'generic',
    name: location.hostname.replace(/^www\./, ''),
    videoId() {
      const v = mainVideo();
      return v && v.getBoundingClientRect().width > 160 ? pageKey() : null;
    },
    readTitle: () => ({ title: document.title.trim(), episode: '' }),
    video: mainVideo,
    domLine() {
      // Text tracks the page is showing, else common subtitle containers.
      for (const t of textTracks(mainVideo())) {
        if (t.mode === 'showing' && t.activeCues && t.activeCues.length) {
          return [...t.activeCues].map((c) => c.text || '').join('\n').replace(/<[^>]+>/g, '');
        }
      }
      const el = document.querySelector('.vjs-text-track-display, .jw-captions, .plyr__captions, [class*="subtitle" i]:not(script)');
      return el ? (el.innerText || '') : '';
    },
    hideCss: 'video::cue { opacity: 0 !important; color: transparent !important; background: transparent !important; } .vjs-text-track-display, .jw-captions, .plyr__captions { opacity: 0 !important; }',
    controlsSelector: '.vjs-control-bar, .jw-controlbar, .plyr__controls',
    localTracks() {
      return textTracks(mainVideo()).map((t, i) => {
        if (t.mode === 'disabled') t.mode = 'hidden'; // load cues without showing them
        return {
          id: trackId(t, i),
          language: t.language || '',
          languageDescription: t.label || t.language || `Track ${i + 1}`,
          rawTrackType: t.kind === 'captions' ? 'closedcaptions' : 'subtitles',
          isForcedNarrative: false,
          formats: t.cues && t.cues.length ? [{ fmt: 'inline', urls: [`zimu-inline:${trackId(t, i)}`] }] : [],
          imageOnly: false,
          notLoaded: !(t.cues && t.cues.length),
        };
      });
    },
    inlineCues(id) {
      const t = textTracks(mainVideo()).find((x, i) => trackId(x, i) === id);
      if (!t || !t.cues) return [];
      return [...t.cues].map((c) => ({ start: c.startTime, end: c.endTime, text: String(c.text || '').replace(/<[^>]+>/g, '') }));
    },
    ...overrides,
  });

  if (!window.__zimuSite) window.__zimuSite = window.__zimuGenericSite();
})();
