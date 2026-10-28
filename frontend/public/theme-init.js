(function () {
  try {
    var key = 'ites-theme';
    var stored = localStorage.getItem(key);
    var dark =
      stored === 'dark' ||
      (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) {
      document.documentElement.dataset.theme = 'dark';
    }
  } catch (error) {
    // Storage or matchMedia can be unavailable in private/embedded contexts.
  }
})();
