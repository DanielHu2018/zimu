// Zìmù site adapter: YouTube. Tracks come from content/main/youtube.js (player response +
// the player's own caption requests, which carry the token YouTube now requires).
window.__zimuSite = {
  id: 'youtube',
  name: 'YouTube',
  videoId() {
    if (location.pathname === '/watch') return new URLSearchParams(location.search).get('v');
    const m = /^\/(?:shorts|live|embed)\/([\w-]{6,})/.exec(location.pathname);
    return m ? m[1] : null;
  },
  readTitle() {
    const h = document.querySelector('ytd-watch-metadata h1, h1.ytd-watch-metadata, #title h1');
    const title = (h?.textContent || document.title.replace(/ - YouTube$/, '')).trim();
    return title ? { title, episode: '' } : null;
  },
  video: () => document.querySelector('#movie_player video.html5-main-video') || document.querySelector('#movie_player video') || document.querySelector('video'),
  playerRect: () => document.querySelector('#movie_player')?.getBoundingClientRect() || null,
  domLine: () => [...document.querySelectorAll('.ytp-caption-segment')].map((s) => s.textContent).join(' '),
  hideCss: '.ytp-caption-window-container { opacity: 0 !important; }',
  controlsSelector: '.ytp-chrome-bottom',
};
