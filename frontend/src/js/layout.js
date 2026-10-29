import { getTheme, initTheme, toggleTheme, updateThemeControls } from './theme.js';

initTheme();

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

const adminEntry = document.querySelector('[data-admin-entry]');

if (adminEntry) {
  const requiredClicks = 5;
  const resetDelay = 900;
  let clickCount = 0;
  let resetTimer = 0;

  // 管理台可能部署在独立子域；以后端配置为准，静态路径仅作兜底。
  fetch('/api/site')
    .then((response) => response.json())
    .then((payload) => {
      const base = payload?.data?.admin_url;
      if (base) {
        adminEntry.dataset.adminHref = `${base.replace(/\/$/, '')}/console-9f3c2a7e`;
      }
    })
    .catch(() => {});

  adminEntry.addEventListener('click', () => {
    clickCount += 1;
    window.clearTimeout(resetTimer);

    if (clickCount >= requiredClicks) {
      clickCount = 0;
      const adminHref = adminEntry.dataset.adminHref;
      if (adminHref) {
        window.location.assign(adminHref);
      }
      return;
    }

    resetTimer = window.setTimeout(() => {
      clickCount = 0;
    }, resetDelay);
  });
}

const path =
  window.location.pathname === '/' ? '/' : window.location.pathname.replace(/\/+$/, '');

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
