import { getTheme, initTheme, toggleTheme, updateThemeControls } from './theme.js';
import { initPageHeroSettings } from './hero-media.js';
import { initSiteMotion } from './motion.js';
import './scrollbar.js';

initTheme();
initPageHeroSettings();
initSiteMotion();

const header = document.querySelector('[data-site-header]');
const menuToggle = document.querySelector('[data-menu-toggle]');
const nav = document.querySelector('[data-nav]');

function setMenu(open) {
  if (!header || !menuToggle) {
    return;
  }
  header.dataset.menuOpen = open ? 'true' : 'false';
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
}

menuToggle?.addEventListener('click', () => {
  setMenu(header?.dataset.menuOpen !== 'true');
});

nav?.addEventListener('click', (event) => {
  if (event.target.closest('a')) {
    setMenu(false);
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setMenu(false);
  }
});

window.addEventListener('resize', () => {
  if (window.innerWidth > 960) {
    setMenu(false);
  }
});

document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
  button.addEventListener('click', toggleTheme);
});
updateThemeControls(getTheme());

document.querySelectorAll('[data-year]').forEach((node) => {
  node.textContent = String(new Date().getFullYear());
});

// 头像图片加载失败时回退到首字母色块（img error 不冒泡，用捕获阶段处理）。
document.addEventListener(
  'error',
  (event) => {
    const img = event.target;
    if (
      !(img instanceof HTMLImageElement) ||
      !img.matches('img.avatar-photo[data-avatar-fallback]')
    ) {
      return;
    }
    const fallback = document.createElement('div');
    fallback.className = `avatar avatar-${img.dataset.accent || 'pink'}`;
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = img.dataset.initials || '';
    img.replaceWith(fallback);
  },
  true,
);

const adminEntry = document.querySelector('[data-admin-entry]');
const easterEntry = document.querySelector('[data-easter-entry]');

function setSiteText(selector, value) {
  if (value === undefined || value === null) {
    return;
  }
  document.querySelectorAll(selector).forEach((node) => {
    node.textContent = value;
  });
}

function applySiteInfo(data) {
  if (!data) {
    return;
  }
  setSiteText('[data-site-name]', data.name);
  setSiteText('[data-site-sub]', [data.short_name, data.college].filter(Boolean).join(' · '));
  setSiteText(
    '[data-site-tagline]',
    data.slogan ? `${data.slogan.replace(/[。.!！]$/, '')}。` : '',
  );
  setSiteText('[data-site-school]', [data.school, data.college].filter(Boolean).join(' · '));
  setSiteText('[data-site-qq]', data.qq_group);
  setSiteText('[data-site-location]', data.location);
  setSiteText('[data-site-office-hours]', data.office_hours);
  if (data.email) {
    document.querySelectorAll('[data-site-email]').forEach((node) => {
      node.textContent = data.email;
      node.setAttribute('href', `mailto:${data.email}`);
    });
  }
  if (data.name) {
    document.querySelectorAll('[data-site-brand]').forEach((node) => {
      node.setAttribute('aria-label', `${data.name}首页`);
    });
  }
}

fetch('/api/site')
  .then((response) => response.json())
  .then((payload) => {
    const data = payload?.data;
    applySiteInfo(data);
    if (adminEntry && data?.admin_url) {
      adminEntry.dataset.adminHref = `${data.admin_url.replace(/\/$/, '')}/console-9f3c2a7e`;
    }
  })
  .catch(() => {});

const previewToken = new URLSearchParams(window.location.search).get('preview');
if (previewToken) {
  fetch(`/api/preview/${encodeURIComponent(previewToken)}`)
    .then((response) => response.json())
    .then((payload) => {
      const result = payload?.data;
      if (payload?.ok && result?.kind === 'pages' && result.key === 'site') {
        applySiteInfo(result.data);
      }
    })
    .catch(() => {});
}

function bindSecretEntry(entry, resolveHref) {
  if (!entry) {
    return;
  }
  const requiredClicks = 5;
  const resetDelay = 900;
  let clickCount = 0;
  let resetTimer = 0;

  entry.addEventListener('click', () => {
    clickCount += 1;
    window.clearTimeout(resetTimer);

    if (clickCount >= requiredClicks) {
      clickCount = 0;
      const href = resolveHref(entry);
      if (href) {
        window.location.assign(href);
      }
      return;
    }

    resetTimer = window.setTimeout(() => {
      clickCount = 0;
    }, resetDelay);
  });
}

bindSecretEntry(adminEntry, (entry) => entry.dataset.adminHref);
bindSecretEntry(easterEntry, (entry) => entry.dataset.easterHref || '/easter-egg');

const path = window.location.pathname === '/' ? '/' : window.location.pathname.replace(/\/+$/, '');

document.querySelectorAll('[data-nav-link]').forEach((link) => {
  const href = link.getAttribute('href');
  if (!href) {
    return;
  }
  const isActive = href === path || (href !== '/' && path.startsWith(`${href}/`));
  if (isActive) {
    link.setAttribute('aria-current', 'page');
  }
});
