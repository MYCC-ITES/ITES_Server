import { api } from '../api.js';
import { enhanceCodeBlocks } from '../code-blocks.js';
import { localImageUrl } from '../hero-media.js';
import {
  coverArt,
  escapeHtml,
  getQuery,
  renderDetailError,
  renderSections,
  sanitizeHtml,
  setPageMeta,
  slugFromPath,
  workCard,
} from '../ui.js';

const contentEl = document.querySelector('[data-work-content]');
const slug = slugFromPath('works');
const previewToken = getQuery('preview');
const WORK_ACCENTS = new Set(['pink', 'teal', 'yellow', 'purple']);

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

  if (!contentEl) {
    return;
  }

  contentEl.innerHTML = `
    ${heroMarkup(work)}

    <section class="section" aria-label="项目详情">
      <div class="container detail-layout">
        <article class="prose">${renderSections(work.body)}</article>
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
