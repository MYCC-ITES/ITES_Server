import { api } from '../api.js';
import { enhanceCodeBlocks } from '../code-blocks.js';
import { localImageUrl } from '../hero-media.js';
import {
  coverArt,
  escapeHtml,
  getQuery,
  renderDetailError,
  renderSections,
  safeHref,
  sanitizeHtml,
  setPageMeta,
  slugFromPath,
  workCard,
} from '../ui.js';

const contentEl = document.querySelector('[data-work-content]');
const slug = slugFromPath('works');
const previewToken = getQuery('preview');
const WORK_ACCENTS = new Set(['pink', 'teal', 'yellow', 'purple']);

function formatFileSize(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '大小未知';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeGallery(work) {
  return (Array.isArray(work.gallery) ? work.gallery : [])
    .map((item, index) => {
      const url = localImageUrl(item?.url);
      if (!url) {
        return null;
      }
      const fallbackAlt = `${work.title || '项目'}图片 ${index + 1}`;
      return {
        url,
        srcset: typeof item.srcset === 'string' ? item.srcset.trim() : '',
        alt: String(item.alt || fallbackAlt).trim(),
        caption: String(item.caption || '').trim(),
      };
    })
    .filter(Boolean);
}

function galleryMarkup(gallery) {
  if (!gallery.length) {
    return '';
  }
  return `<section class="work-gallery" aria-labelledby="work-gallery-title">
    <div class="work-media-heading">
      <div>
        <p class="eyebrow">PROJECT GALLERY</p>
        <h2 id="work-gallery-title">项目图集</h2>
      </div>
      <p class="work-media-count">共 ${gallery.length} 张</p>
    </div>
    <div class="work-gallery-grid${gallery.length === 1 ? ' is-single' : ''}">
      ${gallery
        .map((item, index) => {
          const srcset = item.srcset
            ? ` srcset="${escapeHtml(item.srcset)}" sizes="(max-width: 720px) 100vw, 430px"`
            : '';
          return `<figure class="work-gallery-item">
            <button
              class="work-gallery-trigger"
              type="button"
              data-gallery-open="${index}"
              aria-label="放大查看：${escapeHtml(item.alt)}"
            >
              <img
                src="${escapeHtml(item.url)}"${srcset}
                alt="${escapeHtml(item.alt)}"
                loading="lazy"
                decoding="async"
              />
              <span class="work-gallery-zoom" aria-hidden="true">查看大图</span>
            </button>
            ${item.caption ? `<figcaption>${escapeHtml(item.caption)}</figcaption>` : ''}
          </figure>`;
        })
        .join('')}
    </div>
  </section>`;
}

function normalizePlans(work) {
  const raw = Array.isArray(work.plans)
    ? work.plans
    : work.plan && typeof work.plan === 'object'
      ? [work.plan]
      : [];
  return raw
    .map((plan, index) => {
      if (!plan || typeof plan !== 'object') {
        return null;
      }
      const downloadUrl = safeHref(plan.download_url, '');
      if (!downloadUrl) {
        return null;
      }
      return {
        ...plan,
        downloadUrl,
        previewUrl: safeHref(plan.url, ''),
        fallbackTitle: raw.length > 1 ? `项目计划书 ${index + 1}` : '项目计划书',
      };
    })
    .filter(Boolean);
}

function plansMarkup(work) {
  const plans = normalizePlans(work);
  if (!plans.length) {
    return '';
  }
  return `<section class="work-plan" aria-labelledby="work-plans-title">
    <div class="work-media-heading">
      <div>
        <p class="eyebrow">PROJECT DOCUMENTS</p>
        <h2 id="work-plans-title">项目计划书</h2>
      </div>
      <p class="work-media-count">共 ${plans.length} 份</p>
    </div>
    <div class="work-plan-list">
      ${plans
        .map((plan, index) => {
          const originalName = String(plan.original_name || plan.filename || '项目计划书.pdf');
          const title = String(plan.title || plan.fallbackTitle);
          const description = String(plan.description || '').trim();
          return `<article class="work-plan-card">
            <div class="work-plan-badge" aria-hidden="true">
              <strong>PDF</strong>
              <span>${String(index + 1).padStart(2, '0')}</span>
            </div>
            <div class="work-plan-copy">
              <p class="eyebrow">PROJECT DOCUMENT</p>
              <h3>${escapeHtml(title)}</h3>
              ${description ? `<p class="work-plan-description">${escapeHtml(description)}</p>` : ''}
              <dl class="work-plan-meta">
                <div><dt>文件</dt><dd>${escapeHtml(originalName)}</dd></div>
                <div><dt>格式</dt><dd>PDF</dd></div>
                <div><dt>大小</dt><dd>${escapeHtml(formatFileSize(plan.bytes))}</dd></div>
              </dl>
            </div>
            <div class="work-plan-actions">
              <a
                class="btn btn-primary"
                href="${escapeHtml(plan.downloadUrl)}"
                download="${escapeHtml(originalName)}"
              >
                下载项目计划书
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M12 3v12m0 0 5-5m-5 5-5-5M5 21h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </a>
              ${
                plan.previewUrl
                  ? `<a class="btn btn-secondary" href="${escapeHtml(plan.previewUrl)}" target="_blank" rel="noopener">在线预览 PDF</a>`
                  : ''
              }
            </div>
          </article>`;
        })
        .join('')}
    </div>
  </section>`;
}

function galleryDialogMarkup(gallery) {
  if (!gallery.length) {
    return '';
  }
  const controlsHidden = gallery.length < 2 ? ' hidden' : '';
  return `<dialog class="work-gallery-dialog" data-gallery-dialog aria-label="作品图片查看器">
    <div class="work-gallery-dialog-shell">
      <button class="work-gallery-dialog-close" type="button" data-gallery-close aria-label="关闭图片查看器">×</button>
      <button class="work-gallery-dialog-nav work-gallery-dialog-prev" type="button" data-gallery-prev aria-label="上一张"${controlsHidden}>←</button>
      <figure class="work-gallery-dialog-figure">
        <img data-gallery-dialog-image src="" alt="" />
        <figcaption>
          <span data-gallery-dialog-caption></span>
          <span data-gallery-dialog-count></span>
        </figcaption>
      </figure>
      <button class="work-gallery-dialog-nav work-gallery-dialog-next" type="button" data-gallery-next aria-label="下一张"${controlsHidden}>→</button>
    </div>
  </dialog>`;
}

function bindGalleryDialog(gallery) {
  const dialog = contentEl?.querySelector('[data-gallery-dialog]');
  if (!dialog || !gallery.length) {
    return;
  }
  const image = dialog.querySelector('[data-gallery-dialog-image]');
  const caption = dialog.querySelector('[data-gallery-dialog-caption]');
  const count = dialog.querySelector('[data-gallery-dialog-count]');
  const previous = dialog.querySelector('[data-gallery-prev]');
  const next = dialog.querySelector('[data-gallery-next]');
  const close = dialog.querySelector('[data-gallery-close]');
  let activeIndex = 0;

  function show(index) {
    activeIndex = (index + gallery.length) % gallery.length;
    const item = gallery[activeIndex];
    image.src = item.url;
    if (item.srcset) {
      image.srcset = item.srcset;
      image.sizes = '90vw';
    } else {
      image.removeAttribute('srcset');
      image.removeAttribute('sizes');
    }
    image.alt = item.alt;
    caption.textContent = item.caption || item.alt;
    count.textContent = `${activeIndex + 1} / ${gallery.length}`;
  }

  function open(index) {
    show(index);
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function closeDialog() {
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
  }

  contentEl.querySelectorAll('[data-gallery-open]').forEach((button) => {
    button.addEventListener('click', () => {
      open(Number(button.dataset.galleryOpen) || 0);
    });
  });
  close?.addEventListener('click', closeDialog);
  previous?.addEventListener('click', () => show(activeIndex - 1));
  next?.addEventListener('click', () => show(activeIndex + 1));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      closeDialog();
    }
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      show(activeIndex - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      show(activeIndex + 1);
    }
  });
}

function firstBodyImage(body = []) {
  for (const section of body) {
    if (!section?.html) {
      continue;
    }
    const template = document.createElement('template');
    template.innerHTML = sanitizeHtml(section.html);
    const image = template.content.querySelector('img[src]');
    const url = localImageUrl(image?.getAttribute('src'));
    if (url) {
      return url;
    }
  }
  return '';
}

function workHeroArt(work) {
  return `<div class="work-hero-art-frame">${coverArt(work.cover || 'grid')}</div>`;
}

function heroMarkup(work) {
  const coverImage = localImageUrl(work.cover_image);
  const heroImage = coverImage || firstBodyImage(work.body || []);
  const srcset =
    coverImage && heroImage === coverImage && typeof work.cover_image_srcset === 'string'
      ? work.cover_image_srcset.trim()
      : '';
  const mode = heroImage ? 'photo' : 'art';
  const accent = WORK_ACCENTS.has(work.accent) ? work.accent : 'pink';

  const visual = heroImage
    ? `<div class="work-hero-visual work-hero-visual--photo">
        <img
          class="work-hero-image"
          src="${escapeHtml(heroImage)}"
          ${srcset ? `srcset="${escapeHtml(srcset)}" sizes="(max-width: 960px) 100vw, 68vw"` : ''}
          alt="${escapeHtml(work.title)}项目展示图"
          decoding="async"
          fetchpriority="high"
        />
      </div>`
    : `<div class="work-hero-visual work-hero-visual--art" aria-hidden="true">${workHeroArt(work)}</div>`;

  return `<section class="detail-hero work-hero work-hero--${mode} work-hero--${accent}" aria-labelledby="work-title">
    <div class="container work-hero-inner">
      <div class="work-hero-copy">
        <a class="back-link" href="/works">← 返回作品列表</a>
        <p class="eyebrow">CASE STUDY · ${escapeHtml(work.year)}</p>
        <h1 id="work-title">${escapeHtml(work.title)}</h1>
        <p class="detail-summary">${escapeHtml(work.summary)}</p>
        <div class="detail-meta-row">
          ${(work.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}
        </div>
      </div>
    </div>
    ${visual}
  </section>`;
}

function render(work) {
  setPageMeta({
    title: `${work.title} · 信息技术探索者社`,
    description: work.summary,
    canonical: `https://www.mycc-ites.top/works/${work.slug}`,
  });

  const related = work.related || [];
  const meta = work.meta || [];
  const results = work.results || [];
  const gallery = normalizeGallery(work);

  if (!contentEl) {
    return;
  }

  contentEl.innerHTML = `
    ${heroMarkup(work)}

    <section class="section" aria-label="项目详情">
      <div class="container detail-layout">
        <article class="prose">
          ${renderSections(work.body)}
          ${galleryMarkup(gallery)}
          ${plansMarkup(work)}
        </article>
        <aside class="detail-aside">
          <div class="aside-card">
            <h2>项目信息</h2>
            <dl>
              ${meta
                .map(
                  (item) =>
                    `<div><dt>${escapeHtml(item.label)}</dt><dd>${escapeHtml(item.value)}</dd></div>`,
                )
                .join('')}
            </dl>
            <h2>成果</h2>
            <ul class="result-list">
              ${results.map((result) => `<li>${escapeHtml(result)}</li>`).join('')}
            </ul>
            <a class="btn btn-primary btn-block" href="/contact">聊聊类似项目</a>
            <a class="btn btn-ghost btn-block" href="/works">返回作品列表</a>
          </div>
        </aside>
      </div>
    </section>

    ${galleryDialogMarkup(gallery)}

    ${
      related.length
        ? `<section class="section" aria-labelledby="related-title">
            <div class="container">
              <div class="section-head">
                <div>
                  <p class="eyebrow">KEEP EXPLORING</p>
                  <h2 id="related-title" class="section-title">相关作品</h2>
                </div>
              </div>
              <div class="works-grid compact">${related.map(workCard).join('')}</div>
            </div>
          </section>`
        : ''
    }
  `;
  enhanceCodeBlocks(contentEl.querySelector('.prose'));
  bindGalleryDialog(gallery);

  const heroImage = contentEl.querySelector('.work-hero-image');
  if (heroImage) {
    heroImage.addEventListener(
      'error',
      () => {
        const hero = heroImage.closest('.work-hero');
        const visual = heroImage.closest('.work-hero-visual');
        if (!hero || !visual) {
          return;
        }
        hero.classList.remove('work-hero--photo');
        hero.classList.add('work-hero--art');
        visual.className = 'work-hero-visual work-hero-visual--art';
        visual.setAttribute('aria-hidden', 'true');
        visual.innerHTML = workHeroArt(work);
      },
      { once: true },
    );
  }
}

async function load() {
  if (!slug && !previewToken) {
    renderDetailError(contentEl, {
      message: '没有找到对应的作品地址。',
      backHref: '/works',
      backLabel: '返回作品列表',
    });
    return;
  }

  try {
    const work = previewToken ? await api.preview(previewToken) : await api.work(slug);
    render(work);
  } catch (error) {
    renderDetailError(contentEl, {
      message: error.message,
      backHref: '/works',
      backLabel: '返回作品列表',
      retry: load,
    });
  }
}

load();
