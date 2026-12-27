import DOMPurify from 'dompurify';

const RICH_TEXT_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'span',
  'div',
  'ul',
  'ol',
  'li',
  'blockquote',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'code',
  'pre',
  'hr',
  'img',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
];

const RICH_TEXT_ATTRS = [
  'style',
  'class',
  'href',
  'title',
  'rel',
  'target',
  'src',
  'alt',
  'width',
  'height',
  'colspan',
  'rowspan',
];

const RICH_TEXT_CONFIG = {
  ALLOWED_TAGS: RICH_TEXT_TAGS,
  ALLOWED_ATTR: RICH_TEXT_ATTRS,
  ALLOW_DATA_ATTR: false,
};

const ALLOWED_CSS_PROPERTIES = new Set([
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration',
  'text-decoration-line',
  'text-decoration-style',
  'text-decoration-color',
  'color',
  'background-color',
]);

const MAX_RICH_TEXT_LENGTH = 1_500_000;
const MAX_RICH_TEXT_TAGS = 5_000;
const RICH_TEXT_LIMIT_NOTICE =
  '<p class="rich-text-limit">正文内容过大，已停止渲染以避免页面卡顿。</p>';

function sanitizeStyleAttribute(value) {
  const declarations = [];
  for (const declaration of String(value).split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 0) {
      continue;
    }
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const cssValue = declaration.slice(separator + 1).trim();
    if (!ALLOWED_CSS_PROPERTIES.has(property) || !cssValue) {
      continue;
    }
    if (/url\s*\(|expression\s*\(|@import|javascript:/i.test(cssValue)) {
      continue;
    }
    declarations.push(`${property}: ${cssValue}`);
  }
  return declarations.join('; ');
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.namespaceURI && node.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
    return;
  }
  const style = node.getAttribute?.('style');
  if (style === null || style === undefined) {
    return;
  }
  const clean = sanitizeStyleAttribute(style);
  if (clean) {
    node.setAttribute('style', clean);
  } else {
    node.removeAttribute('style');
  }
});

export function richTextTooLarge(value) {
  const text = String(value ?? '');
  if (text.length > MAX_RICH_TEXT_LENGTH) {
    return true;
  }
  const tags = text.match(/<[a-zA-Z!/]/g);
  return (tags?.length ?? 0) > MAX_RICH_TEXT_TAGS;
}

export function sanitizeHtml(value) {
  const text = String(value ?? '');
  if (richTextTooLarge(text)) {
    return RICH_TEXT_LIMIT_NOTICE;
  }
  return DOMPurify.sanitize(text, RICH_TEXT_CONFIG);
}

export function sanitizeFragment(value) {
  const text = String(value ?? '');
  if (richTextTooLarge(text)) {
    return document.createDocumentFragment();
  }
  return DOMPurify.sanitize(text, { ...RICH_TEXT_CONFIG, RETURN_DOM_FRAGMENT: true });
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return character;
    }
  });
}

export function formatDate(isoDate) {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return String(isoDate ?? '');
  }
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function dateParts(isoDate) {
  const [, month, day] = String(isoDate ?? '').split('-');
  if (!month || !day) {
    return { day: '', month: '' };
  }
  return {
    day: String(Number(day)),
    month: `${Number(month)}月`,
  };
}

const ICONS = {
  code: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 6 2 12l6 6M16 6l6 6-6 6M14 4l-4 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`,
  trophy: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 4h8v4a4 4 0 0 1-8 0V4Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /><path d="M8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4M12 12v6M8 20h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`,
  share: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="6" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" /><circle cx="18" cy="6" r="3" fill="none" stroke="currentColor" stroke-width="2" /><circle cx="18" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="2" /><path d="m8.5 10.5 7-3M8.5 13.5l7 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>`,
  arrow: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`,
  mail: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2" /><path d="m3 7 9 6 9-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`,
  pin: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /><circle cx="12" cy="10" r="2.5" fill="none" stroke="currentColor" stroke-width="2" /></svg>`,
  clock: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" /><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>`,
  calendar: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2" /><path d="M8 3v4M16 3v4M3 11h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>`,
};

export function icon(name) {
  return ICONS[name] || '';
}

export function coverArt(type) {
  const shared = 'aria-hidden="true" focusable="false"';

  if (type === 'rings') {
    return `<svg viewBox="0 0 400 300" ${shared}>
      <rect width="400" height="300" fill="var(--paper-2)" />
      <circle cx="200" cy="150" r="100" fill="none" stroke="var(--memphis-teal)" stroke-width="26" />
      <circle cx="200" cy="150" r="56" fill="var(--memphis-pink)" stroke="var(--line)" stroke-width="6" />
      <circle cx="200" cy="150" r="20" fill="var(--memphis-yellow)" stroke="var(--line)" stroke-width="5" />
      <path d="M20 40h60v60M380 260h-60v-60" fill="none" stroke="var(--line)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
    </svg>`;
  }

  if (type === 'squiggle') {
    return `<svg viewBox="0 0 400 300" ${shared}>
      <rect width="400" height="300" fill="var(--paper-2)" />
      <path d="M40 170q30-60 60 0t60 0 60 0 60 0 60 0" fill="none" stroke="var(--memphis-purple)" stroke-width="16" stroke-linecap="round" />
      <rect x="60" y="50" width="100" height="70" rx="8" fill="var(--memphis-yellow)" stroke="var(--line)" stroke-width="6" transform="rotate(-6 110 85)" />
      <circle cx="300" cy="90" r="46" fill="var(--memphis-pink)" stroke="var(--line)" stroke-width="6" />
      <polygon points="250,240 330,240 290,180" fill="var(--memphis-teal)" stroke="var(--line)" stroke-width="6" />
    </svg>`;
  }

  return `<svg viewBox="0 0 400 300" ${shared}>
    <rect width="400" height="300" fill="var(--paper-2)" />
    <g stroke="var(--line)" stroke-width="2" opacity="0.22">
      <path d="M0 60h400M0 120h400M0 180h400M0 240h400" />
      <path d="M60 0v300M120 0v300M180 0v300M240 0v300M300 0v300M360 0v300" />
    </g>
    <circle cx="150" cy="140" r="70" fill="var(--memphis-pink)" stroke="var(--line)" stroke-width="6" />
    <polygon points="270,70 340,200 200,200" fill="var(--memphis-yellow)" stroke="var(--line)" stroke-width="6" />
    <rect x="240" y="190" width="90" height="60" rx="8" fill="var(--memphis-teal)" stroke="var(--line)" stroke-width="6" />
    <path d="M40 250q30-30 60 0t60 0" fill="none" stroke="var(--memphis-purple)" stroke-width="8" stroke-linecap="round" />
  </svg>`;
}

export function featureCard(feature) {
  return `
    <article class="card feature-card">
      <div class="card-icon accent-${escapeHtml(feature.accent)}">${icon(feature.icon)}</div>
      <h3>${escapeHtml(feature.title)}</h3>
      <p>${escapeHtml(feature.description)}</p>
    </article>
  `;
}

export function workCard(work) {
  const cover = work.cover_image
    ? `<div class="work-cover"><img src="${escapeHtml(work.cover_image)}"${work.cover_image_srcset ? ` srcset="${escapeHtml(work.cover_image_srcset)}" sizes="(max-width: 720px) 100vw, 360px"` : ''} alt="" loading="lazy" /></div>`
    : `<div class="work-cover">${coverArt(work.cover)}</div>`;
  return `
    <a class="card work-card" href="/works/${encodeURIComponent(work.slug)}" aria-label="查看作品：${escapeHtml(work.title)}">
      ${cover}
      <div class="work-body">
        <div class="card-meta">
          <span class="badge badge-${escapeHtml(work.accent)}">${escapeHtml(work.year)}</span>
          <span class="work-tags">${(work.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}</span>
        </div>
        <h3>${escapeHtml(work.title)}</h3>
        <p>${escapeHtml(work.summary)}</p>
        <span class="card-link">查看详情 ${icon('arrow')}</span>
      </div>
    </a>
  `;
}

export function newsCard(item) {
  const { day, month } = dateParts(item.date);
  return `
    <a class="card news-card" href="/news/${encodeURIComponent(item.slug)}" aria-label="阅读消息：${escapeHtml(item.title)}">
      <time class="news-date" datetime="${escapeHtml(item.date)}">
        <span>${escapeHtml(day)}</span>
        <small>${escapeHtml(month)}</small>
      </time>
      <div class="news-body">
        <span class="badge badge-${escapeHtml(item.accent)}">${escapeHtml(item.category)}</span>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.summary)}</p>
      </div>
      <span class="card-link">阅读 ${icon('arrow')}</span>
    </a>
  `;
}

export function teamCard(member) {
  const avatar = member.avatar_url
    ? `<img class="avatar avatar-photo" src="${escapeHtml(member.avatar_url)}"${member.avatar_srcset ? ` srcset="${escapeHtml(member.avatar_srcset)}" sizes="96px"` : ''} alt="" aria-hidden="true" loading="lazy" data-avatar-fallback data-initials="${escapeHtml(member.initials)}" data-accent="${escapeHtml(member.accent)}" />`
    : `<div class="avatar avatar-${escapeHtml(member.accent)}" aria-hidden="true">${escapeHtml(member.initials)}</div>`;
  return `
    <a class="card team-card" href="/team/${encodeURIComponent(member.slug)}" aria-label="查看成员：${escapeHtml(member.name)}">
      ${avatar}
      <h3>${escapeHtml(member.name)}</h3>
      <p class="team-role">${escapeHtml(member.role)}</p>
      <p class="team-grade">${escapeHtml(member.grade)}</p>
      <ul class="tag-list" aria-label="技能">${(member.skills || []).map((skill) => `<li class="tag">${escapeHtml(skill)}</li>`).join('')}</ul>
    </a>
  `;
}

export function statCard(stat) {
  return `
    <div class="stat-card">
      <p class="stat-value">${escapeHtml(stat.value)}</p>
      <p class="stat-label">${escapeHtml(stat.label)}</p>
    </div>
  `;
}

export function renderSections(sections = []) {
  return sections
    .map((section) => {
      const bodyHtml = section.html
        ? sanitizeHtml(section.html)
        : `${(section.paragraphs || []).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('')}${
            section.bullets
              ? `<ul>${section.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
              : ''
          }`;
      return `
        <section class="prose-section">
          ${section.heading ? `<h2>${escapeHtml(section.heading)}</h2>` : ''}
          ${bodyHtml}
        </section>
      `;
    })
    .join('');
}

export function setPageMeta({ title, description, canonical } = {}) {
  if (title) {
    document.title = title;
  }

  if (description) {
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.append(meta);
    }
    meta.content = description;
  }

  if (canonical) {
    let link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.append(link);
    }
    link.href = canonical;
  }
}

export function slugFromPath(section) {
  const parts = window.location.pathname.split('/').filter(Boolean);
  const index = parts.indexOf(section);
  if (index < 0) {
    return '';
  }
  const raw = parts[index + 1] || '';
  try {
    return decodeURIComponent(raw);
  } catch (error) {
    return raw;
  }
}

export function getQuery(name) {
  return new URLSearchParams(window.location.search).get(name) || '';
}

export function safeHref(value, fallback = '#') {
  const href = String(value || '').trim();
  if (!href) {
    return fallback;
  }
  if (href.startsWith('//') || href.startsWith('/\\') || href.startsWith('\\')) {
    return fallback;
  }
  if (/^(?:https?:\/\/[^/\s]+|mailto:|\/(?!\/)|#|\?)/i.test(href)) {
    return href;
  }
  return fallback;
}

export function setQuery(name, value) {
  const params = new URLSearchParams(window.location.search);
  if (value) {
    params.set(name, value);
  } else {
    params.delete(name);
  }
  const search = params.toString();
  history.replaceState({}, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
}

export function renderError(container, message, retry) {
  if (!container) {
    return;
  }
  container.innerHTML = `
    <div class="state-card state-error" role="alert">
      <p>${escapeHtml(message)}</p>
      ${retry ? '<button class="btn btn-secondary" type="button" data-retry>重试</button>' : ''}
    </div>
  `;
  container.setAttribute('aria-busy', 'false');
  if (retry) {
    container.querySelector('[data-retry]')?.addEventListener('click', () => {
      container.setAttribute('aria-busy', 'true');
      retry();
    });
  }
}

export function renderEmpty(container, message) {
  if (!container) {
    return;
  }
  container.innerHTML = `
    <div class="state-card">
      <p>${escapeHtml(message)}</p>
    </div>
  `;
  container.setAttribute('aria-busy', 'false');
}

export function renderDetailError(container, { message, backHref, backLabel, retry }) {
  if (!container) {
    return;
  }
  container.innerHTML = `
    <section class="detail-hero" aria-label="加载失败">
      <div class="container">
        <a class="back-link" href="${escapeHtml(backHref)}">← ${escapeHtml(backLabel)}</a>
        <p class="eyebrow">ERROR</p>
        <h1>页面暂时不可用</h1>
      </div>
    </section>
    <section class="section">
      <div class="container">
        <div class="state-card state-error" role="alert">
          <p>${escapeHtml(message)}</p>
          <div class="component-row" style="justify-content: center">
            ${retry ? '<button class="btn btn-secondary" type="button" data-retry>重试</button>' : ''}
            <a class="btn btn-ghost" href="${escapeHtml(backHref)}">${escapeHtml(backLabel)}</a>
          </div>
        </div>
      </div>
    </section>
  `;
  if (retry) {
    container.querySelector('[data-retry]')?.addEventListener('click', retry);
  }
}
