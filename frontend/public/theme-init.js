(function () {
  try {
    var key = 'ites-theme';
    var stored = localStorage.getItem(key);
    var dark =
      stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) {
      document.documentElement.dataset.theme = 'dark';
    }
  } catch (error) {
    // Storage or matchMedia can be unavailable in private/embedded contexts.
  }

  window.addEventListener('pagereveal', function (event) {
    if (!event.viewTransition) {
      return;
    }
    document.documentElement.classList.add('view-transition-active');
  });

  var pageKeyByPath = {
    '/': 'home',
    '/index.html': 'home',
    '/news': 'news',
    '/news.html': 'news',
    '/works': 'works',
    '/works.html': 'works',
    '/about': 'about',
    '/about.html': 'about',
    '/team': 'team',
    '/team.html': 'team',
    '/search': 'search',
    '/search.html': 'search',
    '/join': 'join',
    '/join.html': 'join',
  };
  var pagePath = window.location.pathname.replace(/\/+$/, '') || '/';
  if (Object.prototype.hasOwnProperty.call(pageKeyByPath, pagePath)) {
    document.documentElement.classList.add('hero-loading');
    window.setTimeout(function () {
      document.documentElement.classList.remove('hero-loading');
    }, 3500);
  }
})();
