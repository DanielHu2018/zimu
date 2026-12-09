// Zìmù site adapter: Viki. Built on the generic adapter (content/sites/generic.js runs first):
// subtitle files are picked up by content/main/sniff.js as Viki's player loads them.
window.__zimuSite = window.__zimuGenericSite({
  id: 'viki',
  name: 'Viki',
  videoId: () => (/\/videos\/\d+v/.test(location.pathname) ? location.pathname + location.search : null),
  readTitle() {
    const t = document.title.replace(/\s*\|\s*Rakuten Viki.*$/, '').trim();
    const m = /^(.*?)\s*-\s*Episode\s*(\d+)/i.exec(t);
    return m ? { title: m[1], episode: `E${m[2]}` } : { title: t, episode: '' };
  },
});
