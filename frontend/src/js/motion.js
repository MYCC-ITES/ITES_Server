const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion() {
  return window.matchMedia?.(REDUCED_MOTION).matches === true;
}

function isInternalPageLink(link, event) {
  if (!link || event.defaultPrevented || event.button !== 0) {
    return null;
  }
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null;
  }
  if (link.hasAttribute('download') || link.dataset.noTransition !== undefined) {
    return null;
  }
  if (link.target && link.target.toLowerCase() !== '_self') {
    return null;
  }

  const href = link.getAttribute('href');
  if (!href || href.startsWith('#')) {
    return null;
  }

  let url;
  try {
    url = new URL(link.href, window.location.href);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== window.location.origin) {
    return null;
  }
  if (url.pathname === window.location.pathname && url.search === window.location.search) {
    return null;
  }
  return url;
}

function initNavigationMotion() {
  const bar = document.createElement('div');
  bar.className = 'page-transition-bar';
  bar.setAttribute('aria-hidden', 'true');
  bar.innerHTML = '<span></span><span></span><span></span>';
  document.body.append(bar);

  let resetTimer = 0;

  const clearNavigating = () => {
    window.clearTimeout(resetTimer);
    document.documentElement.classList.remove('is-navigating');
    bar.classList.remove('is-active');
  };

  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link || !isInternalPageLink(link, event)) {
      return;
    }
    if (prefersReducedMotion()) {
      return;
    }

    window.clearTimeout(resetTimer);
    document.documentElement.classList.add('is-navigating');
    bar.classList.add('is-active');
    // 网络异常或用户取消导航时，避免进度条永久停留。
    resetTimer = window.setTimeout(clearNavigating, 15000);
  });

  window.addEventListener('pageshow', clearNavigating);
}

function initScrollReveal() {
  if (
    prefersReducedMotion() ||
    !('IntersectionObserver' in window) ||
    document.body.classList.contains('admin-body')
  ) {
    return;
  }

  const sections = Array.from(document.querySelectorAll('body:not(.admin-body) main > section'));
  const viewportTrigger = window.innerHeight * 0.9;
  const pending = sections.filter((section) => {
    if (section.matches('.hero, .page-hero, .info-bar')) {
      return false;
    }
    return section.getBoundingClientRect().top > viewportTrigger;
  });
  if (!pending.length) {
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) {
          return;
        }
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    },
    {
      rootMargin: '0px 0px -8% 0px',
      threshold: 0.06,
    },
  );

  pending.forEach((section) => {
    section.classList.add('motion-reveal');
    observer.observe(section);
  });
}

export function initSiteMotion() {
  if (document.body.classList.contains('admin-body')) {
    return;
  }
  document.documentElement.classList.add('motion-ready');
  initNavigationMotion();
  initScrollReveal();
}
