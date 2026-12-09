// Thin wrapper over the Chrome APIs the panel uses, plus a demo stand-in so the
// panel can be previewed (and visually checked) outside Netflix: open
// panel/panel.html?demo in the extension, or serve the folder and open it directly.

const NETFLIX = /^https:\/\/www\.netflix\.com\//;
const params = new URLSearchParams(location.search);
const hasChrome = typeof chrome !== 'undefined' && chrome.tabs && chrome.storage;
export const isDemo = !hasChrome || params.has('demo');

// ---------------------------------------------------------------- Chrome
function chromePlatform() {
  let windowId = null;
  const ready = chrome.windows?.getCurrent ? chrome.windows.getCurrent().then((w) => { windowId = w.id; }).catch(() => {}) : Promise.resolve();

  return {
    isNetflixUrl: (url) => NETFLIX.test(url || ''),
    storageGet: (keys) => chrome.storage.local.get(keys),
    storageSet: (obj) => chrome.storage.local.set(obj),
    onStorageChanged(cb) {
      chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') cb(changes); });
    },
    async activeTab() {
      await ready;
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return tab ? { id: tab.id, url: tab.url || '' } : null;
    },
    onTabsChanged(cb) {
      chrome.tabs.onActivated.addListener((info) => { if (windowId == null || info.windowId === windowId) cb(); });
      chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
        if (!tab.active || (windowId != null && tab.windowId !== windowId)) return;
        if (change.status === 'complete' || change.url) cb();
      });
      chrome.windows?.onFocusChanged?.addListener(() => cb());
    },
    connect: (tabId) => chrome.tabs.connect(tabId, { name: 'zimu' }),
    async reloadNetflix(tabId) {
      const active = await this.activeTab();
      if (active && NETFLIX.test(active.url)) return chrome.tabs.reload(active.id);
      const tabs = await chrome.tabs.query({ url: 'https://www.netflix.com/*', currentWindow: true });
      if (tabs.length) {
        await chrome.tabs.update(tabs[0].id, { active: true });
        return chrome.tabs.reload(tabs[0].id);
      }
      const id = tabId ?? active?.id;
      if (id != null) return chrome.tabs.update(id, { url: 'https://www.netflix.com/browse' });
      return chrome.tabs.create({ url: 'https://www.netflix.com/browse' });
    },
    async fetchText(url) {
      const r = await fetch(url, { credentials: 'omit' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    },
    dictUrl: chrome.runtime.getURL('data/cedict.txt'),
  };
}

// ---------------------------------------------------------------- Demo
const DEMO_ZH = `WEBVTT

00:12:03.000 --> 00:12:05.800
你今天怎么这么开心？

00:12:06.000 --> 00:12:08.800
因为我终于找到工作了！

00:12:09.000 --> 00:12:11.800
我们明天一起去看电影吧

00:12:12.000 --> 00:12:14.800
好啊，我请客。

00:12:15.000 --> 00:12:18.500
真的吗？那我选电影。

00:12:19.000 --> 00:12:21.000
随便你。
`;
const DEMO_EN = `WEBVTT

00:12:03.000 --> 00:12:05.800
Why are you so happy today?

00:12:06.000 --> 00:12:08.800
Because I finally found a job!

00:12:09.000 --> 00:12:11.800
Let’s go see a movie together tomorrow.

00:12:12.000 --> 00:12:14.800
Sure, my treat.

00:12:15.000 --> 00:12:18.500
Really? Then I’ll pick the movie.

00:12:19.000 --> 00:12:21.000
Whatever you like.
`;
const DEMO_SAVED = [
  ['电影', 'diàn yǐng', ['movie', 'film'], '我们明天一起去看电影吧', 'Let’s go see a movie together tomorrow.', 'S1 E4 · 12:09'],
  ['终于', 'zhōng yú', ['at last', 'finally'], '因为我终于找到工作了！', 'Because I finally found a job!', 'S1 E4 · 12:06'],
  ['请客', 'qǐng kè', ['to treat (sb to a meal)'], '好啊，我请客。', 'Sure, my treat.', 'S1 E4 · 12:12'],
  ['随便', 'suí biàn', ['as one wishes', 'casual'], '随便你。', 'Whatever you like.', 'S1 E4 · 12:19'],
  ['开心', 'kāi xīn', ['to feel happy', 'to rejoice'], '你今天怎么这么开心？', 'Why are you so happy today?', 'S1 E4 · 12:03'],
].map(([word, pinyin, defs, sentence, english, where], i) => ({ word, pinyin, defs, sentence, english, where, movieId: 'demo', savedAt: Date.now() - i * 60000 }));

function demoPlatform() {
  const store = { settings: { theme: params.get('theme') === 'dark' ? 'dark' : 'light', pinyin: params.get('pinyin') === 'on', english: params.get('english') || 'blurred' } };
  if (params.get('saved') === 'demo') store.saved = DEMO_SAVED;
  const storageListeners = [];
  const connected = params.get('connected') !== 'off';

  return {
    isNetflixUrl: (url) => NETFLIX.test(url || ''),
    storageGet: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in store).map((k) => [k, structuredClone(store[k])])),
    storageSet: async (obj) => {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) { changes[k] = { oldValue: store[k], newValue: structuredClone(v) }; store[k] = structuredClone(v); }
      storageListeners.forEach((cb) => cb(changes));
    },
    onStorageChanged: (cb) => storageListeners.push(cb),
    activeTab: async () => ({ id: 1, url: connected ? 'https://www.netflix.com/watch/80000004' : 'https://example.com/' }),
    onTabsChanged: () => {},
    reloadNetflix: async () => location.reload(),
    connect() {
      const msgL = [];
      const discL = [];
      let t = Number(params.get('t') ?? 729.4);
      let paused = params.get('playing') !== '1';
      let last = performance.now();
      const emit = (m) => setTimeout(() => msgL.forEach((cb) => cb(m)), 0);
      const tracks = [
        { id: 'zh-hans', language: 'zh-Hans', languageDescription: 'Chinese (Simplified)', rawTrackType: 'subtitles', isForcedNarrative: false, formats: [{ fmt: 'webvtt-lssdh-ios8', urls: ['demo:zh'] }], imageOnly: false },
        { id: 'zh-hant', language: 'zh-Hant', languageDescription: 'Chinese (Traditional)', rawTrackType: 'subtitles', isForcedNarrative: false, formats: [], imageOnly: true },
        { id: 'en', language: 'en', languageDescription: 'English', rawTrackType: 'subtitles', isForcedNarrative: false, formats: [{ fmt: 'webvtt-lssdh-ios8', urls: ['demo:en'] }], imageOnly: false },
      ];
      const state = (list) => ({ type: 'state', watching: true, movieId: '80000004', tracks: list, title: 'Demo', episode: 'S1 E4', href: 'https://www.netflix.com/watch/80000004' });
      const noEnglish = params.get('en') === 'missing';
      const shown = noEnglish ? tracks.filter((x) => x.language !== 'en') : tracks;
      if (params.get('race') === '1') {
        // Reproduce Netflix's ordering: on-screen text arrives before the track list.
        emit(state([]));
        emit({ type: 'domline', text: '我们明天一起去看电影吧' });
        setTimeout(() => emit(state(shown)), 1000);
      } else {
        emit(state(shown));
      }
      const timer = setInterval(() => {
        const now = performance.now();
        if (!paused) t += (now - last) / 1000;
        last = now;
        emit({ type: 'time', t, paused, duration: 1800, hasVideo: true });
      }, 150);
      return {
        postMessage(msg) {
          if (msg.type === 'pause') paused = true;
          else if (msg.type === 'play') paused = false;
          else if (msg.type === 'seek') t = msg.seconds;
        },
        onMessage: { addListener: (cb) => msgL.push(cb) },
        onDisconnect: { addListener: (cb) => discL.push(cb) },
        disconnect: () => clearInterval(timer),
      };
    },
    async fetchText(url) {
      if (url === 'demo:zh') return DEMO_ZH;
      if (url === 'demo:en') return DEMO_EN;
      const r = await fetch(url);
      return r.text();
    },
    dictUrl: hasChrome ? chrome.runtime.getURL('data/cedict.txt') : new URL('../data/cedict.txt', import.meta.url).href,
  };
}

export const platform = isDemo ? demoPlatform() : chromePlatform();
