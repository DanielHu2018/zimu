// Runs content/netflix-main.js in a vm context with a stubbed window and checks the hooks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const SRC = readFileSync(fileURLToPath(new URL('../extension/content/main/netflix.js', import.meta.url)), 'utf8');

function makeWindow() {
  const posted = [];
  const listeners = [];
  class Response {
    constructor(body) { this.body = body; }
    json() { return Promise.resolve(JSON.parse(this.body)); }
    text() { return Promise.resolve(this.body); }
  }
  class XMLHttpRequest {
    constructor() { this.l = []; this.responseType = ''; }
    addEventListener(type, fn) { if (type === 'load') this.l.push(fn); }
    send() {}
    respond(body, type = '') {
      this.responseType = type;
      if (type === 'json') this.response = JSON.parse(body); else this.responseText = body;
      this.l.forEach((fn) => fn.call(this));
    }
  }
  const ctx = {
    posted,
    Response,
    XMLHttpRequest,
    structuredClone,
    location: { pathname: '/watch/81234567' },
    fetch: async (url) => ({ ok: true, text: async () => `body of ${url}` }),
    addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
  };
  ctx.postMessage = (data) => {
    posted.push(data);
    // deliver to listeners like a real window (source === window)
    for (const fn of listeners) fn({ source: ctx.self, data });
  };
  vm.createContext(ctx);
  ctx.self = vm.runInContext('globalThis', ctx);
  vm.runInContext(SRC, ctx);
  return ctx;
}

const MANIFEST = {
  result: {
    movieId: 81234567,
    timedtexttracks: [
      {
        new_track_id: 'T:1', language: 'zh-Hans', languageDescription: 'Chinese (Simplified)', rawTrackType: 'subtitles',
        isForcedNarrative: false,
        ttDownloadables: {
          'webvtt-lssdh-ios8': { downloadUrls: { 1: 'https://ipv4-c001.nflxvideo.net/a.vtt', 2: 'https://ipv4-c002.nflxvideo.net/a.vtt' } },
          'dfxp-ls-sdh': { urls: [{ url: 'https://ipv4-c001.nflxvideo.net/a.xml' }] },
        },
      },
      {
        new_track_id: 'T:2', language: 'zh-Hant', languageDescription: 'Chinese (Traditional)', rawTrackType: 'subtitles',
        ttDownloadables: { 'nflx-cmisc': { downloadUrls: { 1: 'https://x/img.zip' } } },
      },
      { new_track_id: 'T:3', isNoneTrack: true, language: 'none', ttDownloadables: {} },
    ],
  },
};

test('JSON.stringify adds the webvtt profile to manifest requests', () => {
  const w = makeWindow();
  const req = { version: 2, url: '/manifest', params: { viewableId: 1, profiles: ['heaac-2-dash', 'playready-h264mpl30-dash', 'dfxp-ls-sdh'] } };
  const out = vm.runInContext('JSON.stringify', w)(req);
  assert.ok(JSON.parse(out).params.profiles.includes('webvtt-lssdh-ios8'));
  // not added twice
  vm.runInContext('JSON.stringify', w)(req);
  assert.equal(req.params.profiles.filter((p) => p === 'webvtt-lssdh-ios8').length, 1);
});

test('JSON.stringify leaves unrelated objects alone', () => {
  const w = makeWindow();
  const obj = { profiles: ['alice', 'bob'], a: { b: { c: { d: { profiles: ['h264-main'] } } } } };
  const out = JSON.parse(vm.runInContext('JSON.stringify', w)(obj));
  assert.deepEqual(out.profiles, ['alice', 'bob']);
  assert.deepEqual(out.a.b.c.d.profiles, ['h264-main']); // deeper than 3 levels
  assert.equal(vm.runInContext('JSON.stringify', w)('plain'), '"plain"');
});

test('JSON.parse of a manifest posts the tracks', () => {
  const w = makeWindow();
  const parsed = vm.runInContext('JSON.parse', w)(JSON.stringify(MANIFEST));
  assert.equal(parsed.result.movieId, 81234567); // result returned unchanged
  const msgs = w.posted.filter((m) => m.zimu === 'main' && m.type === 'tracks');
  assert.equal(msgs.length, 1);
  const { movieId, tracks } = msgs[0];
  assert.equal(movieId, '81234567');
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].language, 'zh-Hans');
  assert.deepEqual([...tracks[0].formats.map((f) => f.fmt)], ['webvtt-lssdh-ios8', 'dfxp-ls-sdh']);
  assert.equal(tracks[0].formats[0].urls.length, 2);
  assert.equal(tracks[0].imageOnly, false);
  assert.equal(tracks[1].imageOnly, true);

  // dedupe
  vm.runInContext('JSON.parse', w)(JSON.stringify(MANIFEST));
  assert.equal(w.posted.filter((m) => m.type === 'tracks').length, 1);
});

test('Response.prototype.json is hooked', async () => {
  const w = makeWindow();
  const r = new w.Response(JSON.stringify({ data: MANIFEST.result }));
  // Response.json in the stub uses node's JSON.parse, so only the json hook can see it
  const v = await r.json();
  assert.equal(v.data.movieId, 81234567);
  assert.equal(w.posted.filter((m) => m.type === 'tracks').length, 1);
});

test('fetch and resend commands from the bridge', async () => {
  const w = makeWindow();
  vm.runInContext('JSON.parse', w)(JSON.stringify(MANIFEST));
  w.postMessage({ zimu: 'bridge', type: 'fetch', id: 7, url: 'https://x/a.vtt' });
  await new Promise((r) => setTimeout(r, 10));
  const res = w.posted.find((m) => m.type === 'fetchResult');
  assert.deepEqual({ id: res.id, ok: res.ok, text: res.text }, { id: 7, ok: true, text: 'body of https://x/a.vtt' });
  w.postMessage({ zimu: 'bridge', type: 'resend' });
  assert.equal(w.posted.filter((m) => m.type === 'tracks').length, 2);
});

test('seek uses the Netflix player API and survives errors', () => {
  const w = makeWindow();
  const seeks = [];
  w.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: {
    getAllPlayerSessionIds: () => ['preview-1', 'watch-2'],
    getVideoPlayerBySessionId: (id) => ({ seek: (ms) => seeks.push([id, ms]) }),
  } }) } } } };
  w.postMessage({ zimu: 'bridge', type: 'seek', seconds: 12.5 });
  assert.deepEqual(seeks, [['watch-2', 12500]]);
  delete w.netflix;
  w.postMessage({ zimu: 'bridge', type: 'seek', seconds: 1 });
  assert.ok(w.posted.some((m) => m.type === 'error' && m.where === 'seek'));
});

test('Response.prototype.text and XHR responses are inspected', async () => {
  const w = makeWindow();
  await new w.Response(JSON.stringify(MANIFEST)).text();
  assert.equal(w.posted.filter((m) => m.type === 'tracks').length, 1);

  const w2 = makeWindow();
  const x = new w2.XMLHttpRequest();
  x.send();
  x.respond(JSON.stringify(MANIFEST));
  assert.equal(w2.posted.filter((m) => m.type === 'tracks').length, 1);

  const w3 = makeWindow();
  const x3 = new w3.XMLHttpRequest();
  x3.send();
  x3.respond(JSON.stringify(MANIFEST), 'json');
  assert.equal(w3.posted.filter((m) => m.type === 'tracks').length, 1);
});

test('diagnostics report installed hooks and manifests', () => {
  const w = makeWindow();
  w.postMessage({ zimu: 'bridge', type: 'resend' });
  const d0 = w.posted.filter((m) => m.type === 'diag').at(-1).diag;
  assert.deepEqual([...d0.hooks], ['stringify', 'parse', 'response.json', 'response.text', 'xhr']);
  assert.equal(d0.manifestsSeen, 0);
  vm.runInContext('JSON.parse', w)(JSON.stringify(MANIFEST));
  const d1 = w.posted.filter((m) => m.type === 'diag').at(-1).diag;
  assert.equal(d1.tracksSent, 1);
});

const V4 = {
  version: 2,
  result: {
    movieId: 81234567,
    manifestVersion: 'v4',
    audioTracks: [{ id: 'A:1', language: 'zh' }],
    textTracks: [
      {
        id: 'T:zh', language: 'zh-Hans', languageDescription: 'Chinese (Simplified)', rawTrackType: 'subtitles', isNoneTrack: false, isForcedNarrative: false,
        downloadables: [
          { contentProfile: 'nflx-cmisc', urls: [{ url: 'https://x.nflxvideo.net/zh.zip' }] },
          { contentProfile: 'webvtt-lssdh-ios8', urls: [{ cdn_id: 1, url: 'https://x.nflxvideo.net/zh.vtt' }] },
        ],
      },
      { id: 'T:en', language: 'en', languageDescription: 'English', rawTrackType: 'subtitles', isNoneTrack: false, hydrated: false, downloadables: [] },
      { id: 'T:img', language: 'zh-Hant', rawTrackType: 'subtitles', isNoneTrack: false, downloadables: { 'nflx-cmisc': { downloadUrls: { 1: 'https://x/i.zip' } } } },
      { id: 'T:none', isNoneTrack: true, downloadables: [] },
    ],
  },
};

test('v4 manifest: textTracks with array or keyed downloadables', () => {
  const w = makeWindow();
  vm.runInContext('JSON.parse', w)(JSON.stringify(V4));
  const msg = w.posted.filter((m) => m.type === 'tracks').at(-1);
  assert.equal(msg.movieId, '81234567');
  const byId = Object.fromEntries(msg.tracks.map((t) => [t.id, t]));
  assert.deepEqual(Object.keys(byId), ['T:zh', 'T:en', 'T:img']);
  assert.equal(byId['T:zh'].formats[0].fmt, 'webvtt-lssdh-ios8');
  assert.equal(byId['T:zh'].formats[0].urls[0], 'https://x.nflxvideo.net/zh.vtt');
  assert.equal(byId['T:en'].notLoaded, true);
  assert.equal(byId['T:img'].imageOnly, true);
});

test('a later manifest that hydrates more tracks is merged', () => {
  const w = makeWindow();
  vm.runInContext('JSON.parse', w)(JSON.stringify(V4));
  const later = structuredClone(V4);
  later.result.textTracks[0].downloadables = [];
  later.result.textTracks[1].downloadables = [{ contentProfile: 'imsc1.1', urls: ['https://x.nflxvideo.net/en.xml'] }];
  vm.runInContext('JSON.parse', w)(JSON.stringify(later));
  const msg = w.posted.filter((m) => m.type === 'tracks').at(-1);
  const byId = Object.fromEntries(msg.tracks.map((t) => [t.id, t]));
  assert.equal(byId['T:zh'].formats[0].urls[0], 'https://x.nflxvideo.net/zh.vtt'); // kept
  assert.equal(byId['T:en'].formats[0].fmt, 'imsc1.1');
});

test('manifest request asks for full hydration', () => {
  const w = makeWindow();
  const req = { url: '/licensedManifest', params: { manifestVersion: 'v4', supportsPartialHydration: true, showAllSubDubTracks: false, profiles: ['heaac-2-dash', 'imsc1.1'] } };
  const out = JSON.parse(vm.runInContext('JSON.stringify', w)(req));
  assert.equal(out.params.supportsPartialHydration, false);
  assert.equal(out.params.showAllSubDubTracks, true);
  assert.ok(out.params.profiles.includes('webvtt-lssdh-ios8'));
});

test('unrelated JSON with a textTracks key is ignored', () => {
  const w = makeWindow();
  vm.runInContext('JSON.parse', w)(JSON.stringify({ result: { movieId: 1, textTracks: [{ kind: 'x' }], downloadables: 1, pad: 'x'.repeat(200) } }));
  assert.equal(w.posted.filter((m) => m.type === 'tracks').length, 0);
});

test('player-object fallback finds tracks and URLs', () => {
  const w = makeWindow();
  const internals = { a: { b: [{ trackId: 'T:zh', profile: 'webvtt-lssdh-ios8', urls: [{ url: 'https://x.nflxvideo.net/zh.vtt' }] }] } };
  const player = {
    getMovieId: () => 81234567,
    getTimedTextTrackList: () => [
      { trackId: 'T:zh', bcp47: 'zh-Hans', displayName: 'Chinese (Simplified)', trackType: 'PRIMARY' },
      { trackId: 'T:en', bcp47: 'en', displayName: 'English' },
      { trackId: 'T:off', isNoneTrack: true },
    ],
    _internal: internals,
  };
  w.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: {
    getAllPlayerSessionIds: () => ['watch-1'],
    getVideoPlayerBySessionId: () => player,
  } }) } } } };
  w.postMessage({ zimu: 'bridge', type: 'scan' });
  const msg = w.posted.filter((m) => m.type === 'tracks').at(-1);
  assert.equal(msg.source, 'player');
  assert.equal(msg.tracks.length, 2);
  assert.equal(msg.tracks[0].language, 'zh-Hans');
  assert.equal(msg.tracks[0].formats[0].urls[0], 'https://x.nflxvideo.net/zh.vtt');
  assert.equal(msg.tracks[1].notLoaded, true);
});
