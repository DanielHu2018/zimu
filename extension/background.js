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
