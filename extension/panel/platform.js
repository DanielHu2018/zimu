// Thin wrapper over the Chrome APIs the panel uses, plus a demo stand-in so the
// panel can be previewed (and visually checked) outside Netflix: open
// panel/panel.html?demo in the extension, or serve the folder and open it directly.

import { DEFAULT_INDEX_URL } from './packs.js';

const NETFLIX = /^https:\/\/www\.netflix\.com\//;
const params = new URLSearchParams(location.search);
// ?packs=local reads packs built by `npm run build:packs` from dist-packs/ (development).
const packIndexUrl = params.get('packs') === 'local' ? new URL('../../dist-packs/index.json', import.meta.url).href : DEFAULT_INDEX_URL;
const hasChrome = typeof chrome !== 'undefined' && chrome.tabs && chrome.storage;
export const isDemo = !hasChrome || params.has('demo');
// 'overlay' when running as the on-video line inside the Netflix page, else 'panel'.
export const MODE = document.documentElement.dataset.mode === 'overlay' ? 'overlay' : 'panel';

// ---------------------------------------------------------------- Chrome
function chromePlatform() {
  let windowId = null;
  const ready = chrome.windows?.getCurrent ? chrome.windows.getCurrent().then((w) => { windowId = w.id; }).catch(() => {}) : Promise.resolve();

  return {
    // Any page we can see the URL of may have a bridge (Netflix, YouTube, Viki, or other sites
    // when enabled); connecting tells.
    isSupportedUrl: (url) => /^https?:/.test(url || ''),
    storageGet: (keys) => chrome.storage.local.get(keys),
    storageSet: (obj) => chrome.storage.local.set(obj),
    onStorageChanged(cb) {
      chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') cb(changes); });
    },
    async activeTab() {
      if (MODE === 'overlay') return chrome.runtime.sendMessage({ type: 'whoami' });
      await ready;
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return tab ? { id: tab.id, url: tab.url || '' } : null;
    },
    onTabsChanged(cb) {
      if (MODE === 'overlay') return; // the overlay lives in one tab
      chrome.tabs.onActivated.addListener((info) => { if (windowId == null || info.windowId === windowId) cb(); });
      chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
        if (!tab.active || (windowId != null && tab.windowId !== windowId)) return;
        if (change.status === 'complete' || change.url) cb();
      });
      chrome.windows?.onFocusChanged?.addListener(() => cb());
    },
    connect: (tabId) => chrome.tabs.connect(tabId, { name: 'zimu' }),
    async reloadTab(tabId) {
      const active = await this.activeTab();
      if (active && /^https?:/.test(active.url)) return chrome.tabs.reload(active.id);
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
    packIndexUrl,
    // "Other video sites" needs access to all sites; asked for only when switched on.
    requestOtherSites: () => chrome.permissions.request({ origins: ['<all_urls>'] }),
    removeOtherSites: () => chrome.permissions.remove({ origins: ['<all_urls>'] }),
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
// Other demo languages: ?demo&lang=ja (same timings as the Chinese sample).
const DEMO_LINES = {
  yue: ['你今日點解咁開心呀？', '因為我終於搵到工作喇！', '我哋聽日一齊去睇戲啦', '好呀，我請客。', '真係？咁我揀戲。', '隨便你。'],
  ja: ['今日はどうしてそんなに嬉しいの？', 'やっと仕事が見つかったから！', '明日一緒に映画を見に行こうよ', 'いいね、私がおごるよ。', '本当？じゃあ映画は私が選ぶ。', 'お好きにどうぞ。'],
  ko: ['오늘 왜 그렇게 기분이 좋아?', '드디어 일자리를 구했거든!', '내일 같이 영화 보러 가자', '좋아, 내가 살게.', '정말? 그럼 영화는 내가 고를게.', '마음대로 해.'],
  es: ['¿Por qué estás tan feliz hoy?', '¡Porque por fin encontré trabajo!', 'Vamos al cine juntos mañana', 'Vale, yo invito.', '¿En serio? Entonces elijo la película.', 'Como quieras.'],
  fr: ['Pourquoi es-tu si heureux aujourd’hui ?', 'Parce que j’ai enfin trouvé du travail !', 'Allons voir un film ensemble demain', 'D’accord, c’est moi qui invite.', 'Vraiment ? Alors je choisis le film.', 'Comme tu veux.'],
  it: ['Perché sei così felice oggi?', 'Perché finalmente ho trovato lavoro!', 'Andiamo al cinema insieme domani', 'Va bene, offro io.', 'Davvero? Allora scelgo io il film.', 'Come vuoi.'],
  pt: ['Por que você está tão feliz hoje?', 'Porque finalmente encontrei trabalho!', 'Vamos ao cinema juntos amanhã', 'Tá bom, eu pago.', 'Sério? Então eu escolho o filme.', 'Como quiser.'],
  de: ['Warum bist du heute so glücklich?', 'Weil ich endlich Arbeit gefunden habe!', 'Lass uns morgen zusammen ins Kino gehen', 'Gut, ich lade dich ein.', 'Wirklich? Dann suche ich den Film aus.', 'Wie du willst.'],
};
const DEMO_LANG_DESC = { yue: 'Cantonese', ja: 'Japanese', ko: 'Korean', es: 'Spanish', fr: 'French', it: 'Italian', pt: 'Portuguese', de: 'German' };
const DEMO_LANG_CODE = { yue: 'zh-HK' };
const demoVtt = (lines) => 'WEBVTT\n\n' + DEMO_ZH.split('\n\n').slice(1).filter((b) => b.trim())
  .map((b, i) => `${b.split('\n')[0]}\n${lines[i]}`).join('\n\n') + '\n';

const DEMO_SAVED = [
  ['电影', 'diàn yǐng', ['movie', 'film'], '我们明天一起去看电影吧', 'Let’s go see a movie together tomorrow.', 'S1 E4 · 12:09'],
  ['终于', 'zhōng yú', ['at last', 'finally'], '因为我终于找到工作了！', 'Because I finally found a job!', 'S1 E4 · 12:06'],
  ['请客', 'qǐng kè', ['to treat (sb to a meal)'], '好啊，我请客。', 'Sure, my treat.', 'S1 E4 · 12:12'],
  ['随便', 'suí biàn', ['as one wishes', 'casual'], '随便你。', 'Whatever you like.', 'S1 E4 · 12:19'],
  ['开心', 'kāi xīn', ['to feel happy', 'to rejoice'], '你今天怎么这么开心？', 'Why are you so happy today?', 'S1 E4 · 12:03'],
].map(([word, pinyin, defs, sentence, english, where], i) => ({ word, pinyin, defs, sentence, english, where, lang: 'zh', movieId: 'demo', savedAt: Date.now() - i * 60000 })).concat([
  { word: '行く', surface: '行こう', pinyin: 'iku', defs: ['to go', 'to move (towards)'], sentence: '明日一緒に映画を見に行こうよ', english: 'Let’s go see a movie together tomorrow.', where: 'E2 · 4:10', lang: 'ja', category: 'Verbs', movieId: 'demo', savedAt: Date.now() - 30000 },
  { word: '映画', pinyin: 'eiga', defs: ['movie', 'film', 'motion picture'], sentence: '明日一緒に映画を見に行こうよ', english: 'Let’s go see a movie together tomorrow.', where: 'E2 · 4:10', lang: 'ja', category: 'Nouns', movieId: 'demo', savedAt: Date.now() - 31000 },
  { word: 'ir', surface: 'Vamos', pinyin: '', defs: ['to go'], sentence: 'Vamos al cine juntos mañana', english: 'Let’s go to the cinema together tomorrow.', where: 'S1 E1 · 7:02', lang: 'es', category: 'Verbs', movieId: 'demo', savedAt: Date.now() - 500000 },
]);

function demoPlatform() {
  const store = { settings: { theme: params.get('theme') === 'dark' ? 'dark' : 'light', pinyin: params.get('pinyin') === 'on', english: params.get('english') || 'blurred', overlay: params.get('overlay') === 'on' } };
  if (params.get('saved') === 'demo') store.saved = DEMO_SAVED;
  const storageListeners = [];
  const connected = params.get('connected') !== 'off';

  return {
    isSupportedUrl: (url) => NETFLIX.test(url || ''),
    storageGet: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in store).map((k) => [k, structuredClone(store[k])])),
    storageSet: async (obj) => {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) { changes[k] = { oldValue: store[k], newValue: structuredClone(v) }; store[k] = structuredClone(v); }
      storageListeners.forEach((cb) => cb(changes));
    },
    onStorageChanged: (cb) => storageListeners.push(cb),
    activeTab: async () => ({ id: 1, url: connected ? 'https://www.netflix.com/watch/80000004' : 'https://example.com/' }),
    onTabsChanged: () => {},
    reloadTab: async () => location.reload(),
    requestOtherSites: async () => true,
    removeOtherSites: async () => {},
    connect() {
      const msgL = [];
      const discL = [];
      let t = Number(params.get('t') ?? 729.4);
      let paused = params.get('playing') !== '1';
      let rate = 1;
      let last = performance.now();
      const emit = (m) => setTimeout(() => msgL.forEach((cb) => cb(m)), 0);
      const dl = params.get('lang');
      const tracks = DEMO_LINES[dl] ? [
        { id: `demo-${dl}`, language: DEMO_LANG_CODE[dl] || dl, languageDescription: DEMO_LANG_DESC[dl], rawTrackType: 'subtitles', isForcedNarrative: false, formats: [{ fmt: 'webvtt-lssdh-ios8', urls: [`demo:${dl}`] }], imageOnly: false },
        { id: 'en', language: 'en', languageDescription: 'English', rawTrackType: 'subtitles', isForcedNarrative: false, formats: [{ fmt: 'webvtt-lssdh-ios8', urls: ['demo:en'] }], imageOnly: false },
      ] : [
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
        if (!paused) t += ((now - last) / 1000) * rate;
        last = now;
        emit({ type: 'time', t, paused, duration: 1800, hasVideo: true, rate });
      }, 150);
      return {
        postMessage(msg) {
          if (msg.type === 'pause') paused = true;
          else if (msg.type === 'play') paused = false;
          else if (msg.type === 'seek') t = msg.seconds;
          else if (msg.type === 'rate') rate = msg.rate;
        },
        onMessage: { addListener: (cb) => msgL.push(cb) },
        onDisconnect: { addListener: (cb) => discL.push(cb) },
        disconnect: () => clearInterval(timer),
      };
    },
    async fetchText(url) {
      if (url === 'demo:zh') return DEMO_ZH;
      if (url === 'demo:en') return DEMO_EN;
      const m = /^demo:(\w+)$/.exec(url);
      if (m && DEMO_LINES[m[1]]) return demoVtt(DEMO_LINES[m[1]]);
      const r = await fetch(url);
      return r.text();
    },
    dictUrl: hasChrome ? chrome.runtime.getURL('data/cedict.txt') : new URL('../data/cedict.txt', import.meta.url).href,
    packIndexUrl,
  };
}

export const platform = isDemo ? demoPlatform() : chromePlatform();
