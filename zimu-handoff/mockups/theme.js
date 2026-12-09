// Mockup helper: ?theme=dark switches the theme. The real extension should
// store the choice (chrome.storage) and default to light.
(function () {
  const theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  window.goTo = (page) => { location.href = page + (theme === 'dark' ? '?theme=dark' : ''); };
})();
