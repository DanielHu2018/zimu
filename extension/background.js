import { mergeSaved, mergeGone, tombstones, packSync, unpackSync, PREFIX, KPREFIX, SPREFIX, MAX_DEVICES, knownToList, listToKnown, mergeKnown, knownDiff, packKnown, unpackKnown, encodeDays, decodeDays, sumDays } from './lib/sync.js';
import { dueCount } from './lib/review.js';
// Open the side panel when the toolbar icon is clicked.
const enable = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
chrome.runtime.onInstalled.addListener(enable);
chrome.runtime.onStartup.addListener(enable);
enable();

// The on-video overlay is an extension page inside the Netflix tab; it asks which tab it
// is in so it can connect to that tab's bridge like the side panel does.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'whoami') {
    sendResponse(sender.tab ? { id: sender.tab.id, url: sender.tab.url || '' } : null);
  }
});

// "Other video sites": with the optional <all_urls> permission granted, run the generic
// adapter on every other page (it only activates where there's a large <video>).
const GENERIC_IDS = ['zimu-generic-main', 'zimu-generic'];
const KNOWN = ['https://www.netflix.com/*', 'https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.viki.com/*'];

async function syncGeneric() {
  const { settings } = await chrome.storage.local.get('settings');
  const granted = await chrome.permissions.contains({ origins: ['<all_urls>'] });
  const want = !!(settings && settings.otherSites) && granted;
  const existing = (await chrome.scripting.getRegisteredContentScripts({ ids: GENERIC_IDS })).map((s) => s.id);
  if (want && existing.length < GENERIC_IDS.length) {
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing });
    await chrome.scripting.registerContentScripts([
      { id: 'zimu-generic-main', matches: ['<all_urls>'], excludeMatches: KNOWN, js: ['content/main/sniff.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: true },
      { id: 'zimu-generic', matches: ['<all_urls>'], excludeMatches: KNOWN, js: ['content/sites/generic.js', 'content/core.js'], runAt: 'document_start', persistAcrossSessions: true },
    ]);
  } else if (!want && existing.length) {
    await chrome.scripting.unregisterContentScripts({ ids: existing });
  }
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.settings) syncGeneric().catch(() => {}); });
chrome.permissions.onAdded.addListener(() => syncGeneric().catch(() => {}));
chrome.permissions.onRemoved.addListener(() => syncGeneric().catch(() => {}));
chrome.runtime.onInstalled.addListener(() => syncGeneric().catch(() => {}));

// ---------------------------------------------------------------- saved-word sync
// Mirror saved words into chrome.storage.sync and merge what other browsers wrote
// (see lib/sync.js). Only this worker touches sync storage, so the side panel and the
// on-video line can't race each other.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let syncTimer = null;
let syncing = Promise.resolve();
// Run sync jobs one at a time; a burst of changes collapses into one run.
function scheduleSync(delay = 1500) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncing = syncing.then(syncAll).catch((e) => console.warn('[Zìmù] sync', e)); }, delay);
}

async function syncAll() {
  await syncSaved();
  const { settings } = await chrome.storage.local.get('settings');
  if (settings && settings.sync === false) return;
  await syncKnown();
  await syncStats();
}

// Write only the sync keys under `prefix` that changed, and drop the ones no longer used.
async function writeSync(prefix, items, current) {
  const writes = Object.fromEntries(Object.entries(items).filter(([k, v]) => !same(current[k], v)));
  const stale = Object.keys(current).filter((k) => k.startsWith(prefix) && !(k in items));
  if (Object.keys(writes).length) await chrome.storage.sync.set(writes);
  if (stale.length) await chrome.storage.sync.remove(stale);
}

// Known words: union of every computer's, with unmarked words remembered (lib/sync.js).
let suppressKnown = false;
async function syncKnown() {
  const L = await chrome.storage.local.get(['known', 'knownAt', 'knownGone', 'knownClearedAt']);
  const current = await chrome.storage.sync.get(null);
  const remote = unpackKnown(current);
  const gone = mergeGone(L.knownGone || {}, remote.gone);
  const clearedAt = Math.max(L.knownClearedAt || 0, remote.clearedAt || 0);
  const merged = mergeKnown(knownToList(L.known, L.knownAt), remote.list, gone, clearedAt);
  const { known, knownAt } = listToKnown(merged);
  if (!same(known, L.known || {})) {
    suppressKnown = true; // the merge itself, not the user unmarking words
    await chrome.storage.local.set({ known, knownAt });
  } else if (!same(knownAt, L.knownAt || {})) await chrome.storage.local.set({ knownAt });
  if (!same(gone, L.knownGone || {}) || clearedAt !== (L.knownClearedAt || 0)) await chrome.storage.local.set({ knownGone: gone, knownClearedAt: clearedAt });
  await writeSync(KPREFIX, packKnown(merged, gone, clearedAt).items, current);
}

// Progress: each computer syncs its own recent days; the panel adds the others' up.
async function syncStats() {
  const L = await chrome.storage.local.get(['stats', 'deviceId', 'statsOthers']);
  let id = L.deviceId;
  if (!id) {
    id = Math.random().toString(36).slice(2, 10);
    await chrome.storage.local.set({ deviceId: id });
  }
  const key = SPREFIX + id;
  const current = await chrome.storage.sync.get(null);
  const d = encodeDays((L.stats && L.stats.days) || {});
  if (!current[key] || current[key].d !== d) await chrome.storage.sync.set({ [key]: { u: Date.now(), d } });
  const others = Object.entries(current).filter(([k, v]) => k.startsWith(SPREFIX) && k !== key && v && typeof v.d === 'string')
    .sort((a, b) => (b[1].u || 0) - (a[1].u || 0));
  const stale = others.slice(MAX_DEVICES - 1).map(([k]) => k); // keep the most recent computers
  if (stale.length) await chrome.storage.sync.remove(stale);
  const sum = sumDays(...others.slice(0, MAX_DEVICES - 1).map(([, v]) => decodeDays(v.d)));
  if (!same(sum, L.statsOthers || {})) await chrome.storage.local.set({ statsOthers: sum });
}

async function syncSaved() {
  const local = await chrome.storage.local.get(['saved', 'savedGone', 'settings']);
  if (local.settings && local.settings.sync === false) {
    await chrome.storage.local.set({ syncStatus: { synced: 0, total: (local.saved || []).length, error: '', off: true } });
    return;
  }
  const remote = unpackSync(await chrome.storage.sync.get(null));
  const localSaved = Array.isArray(local.saved) ? local.saved : [];
  const gone = mergeGone(local.savedGone || {}, remote.gone);
  const merged = mergeSaved(localSaved, remote.saved, gone);
  if (!same(merged, localSaved)) {
    suppressTombstones = true; // this write is the merge itself, not a user deletion
    await chrome.storage.local.set({ saved: merged });
  }
  if (!same(gone, local.savedGone || {})) await chrome.storage.local.set({ savedGone: gone });
  // Write only the sync keys that changed (sync storage has write-rate limits).
  const { items, synced, total } = packSync(merged, gone);
  const current = await chrome.storage.sync.get(null);
  const writes = Object.fromEntries(Object.entries(items).filter(([k, v]) => !same(current[k], v)));
  const stale = Object.keys(current).filter((k) => k.startsWith(PREFIX) && !(k in items));
  let error = '';
  try {
    if (Object.keys(writes).length) await chrome.storage.sync.set(writes);
    if (stale.length) await chrome.storage.sync.remove(stale);
  } catch (e) {
    error = String(e && e.message || e);
  }
  const status = { synced: error ? 0 : synced, total, error };
  const prev = (await chrome.storage.local.get('syncStatus')).syncStatus;
  if (!same(prev, status)) await chrome.storage.local.set({ syncStatus: status });
}

let suppressTombstones = false;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.saved) {
    if (suppressTombstones) suppressTombstones = false;
    else {
      // A word removed here: remember it, so the merge doesn't bring it back from sync.
      const gone = tombstones(changes.saved.oldValue, changes.saved.newValue);
      if (Object.keys(gone).length) {
        chrome.storage.local.get('savedGone').then(({ savedGone }) => chrome.storage.local.set({ savedGone: mergeGone(savedGone || {}, gone) }));
      }
    }
    scheduleSync();
  }
  if (area === 'sync' && Object.keys(changes).some((k) => k.startsWith(PREFIX) || k.startsWith(KPREFIX) || k.startsWith(SPREFIX))) scheduleSync();
  if (area === 'local' && changes.known) {
    if (suppressKnown) suppressKnown = false;
    else if (!changes.knownClearedAt) {
      // Unmarked here: remember it so other computers drop it; marked: note when.
      const { removed, added } = knownDiff(changes.known.oldValue, changes.known.newValue);
      if (removed.length || added.length) {
        chrome.storage.local.get(['knownGone', 'knownAt']).then(({ knownGone, knownAt }) => {
          const now = Date.now();
          const g = { ...(knownGone || {}) };
          const at = { ...(knownAt || {}) };
          for (const k of removed) { g[k] = now; delete at[k]; }
          for (const k of added) { at[k] = now; delete g[k]; }
          return chrome.storage.local.set({ knownGone: mergeGone(g, {}), knownAt: at });
        });
      }
    }
    scheduleSync();
  }
  if (area === 'local' && changes.stats) scheduleSync(4000);
  if (area === 'local' && changes.settings && (changes.settings.oldValue || {}).sync !== (changes.settings.newValue || {}).sync) scheduleSync(0);
});
chrome.runtime.onStartup.addListener(() => scheduleSync(0));
chrome.runtime.onInstalled.addListener(() => scheduleSync(0));
scheduleSync(3000);

// ---------------------------------------------------------------- review reminder badge
// The toolbar icon shows how many saved words are due for review (like an unread count).
// Recounted when saved words change and every 30 minutes, as words come due over time.
async function updateBadge() {
  const { saved, settings } = await chrome.storage.local.get(['saved', 'settings']);
  const n = settings && settings.badge === false ? 0 : dueCount(Array.isArray(saved) ? saved : []);
  await chrome.action.setBadgeText({ text: n ? (n > 99 ? '99+' : String(n)) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#E9853A' });
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: '#2B211A' });
  await chrome.action.setTitle({ title: n ? `Open Zìmù: ${n} ${n === 1 ? 'word' : 'words'} to review` : 'Open Zìmù' });
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes.saved || changes.settings)) updateBadge().catch(() => {}); });
chrome.alarms.create('zimu-badge', { periodInMinutes: 30 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'zimu-badge') updateBadge().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => updateBadge().catch(() => {}));
updateBadge().catch(() => {});
