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
