import { api } from '../api.js';
import { enhanceCodeBlocks } from '../code-blocks.js';
import {
  escapeHtml,
  formatDate,
  getQuery,
  newsCard,
  renderDetailError,
  renderSections,
  setPageMeta,
  slugFromPath,
} from '../ui.js';

const contentEl = document.querySelector('[data-news-detail-content]');
const slug = slugFromPath('news');
const previewToken = getQuery('preview');

function render(item) {
  setPageMeta({
    title: `${item.title} · 信息技术探索者社`,
    description: item.summary,
    canonical: `https://www.mycc-ites.top/news/${item.slug}`,
  });

  const related = item.related || [];
  const cover = item.image
    ? `<figure class="article-figure">
        <img src="${escapeHtml(item.image)}"${item.image_srcset ? ` srcset="${escapeHtml(item.image_srcset)}" sizes="(max-width: 960px) 100vw, 760px"` : ''} alt="${escapeHtml(item.image_alt || item.title)}" loading="lazy" />
        ${item.image_caption ? `<figcaption>${escapeHtml(item.image_caption)}</figcaption>` : ''}
      </figure>`
    : '';

  if (!contentEl) {
    return;
  }

  contentEl.innerHTML = `
    <section class="detail-hero" aria-labelledby="news-detail-title">
      <div class="container">
        <a class="back-link" href="/news">← 返回消息列表</a>
        <p class="eyebrow">${escapeHtml(item.category)} · ${escapeHtml(formatDate(item.date))}</p>
        <h1 id="news-detail-title">${escapeHtml(item.title)}</h1>
        <p class="detail-summary">${escapeHtml(item.summary)}</p>
      </div>
    </section>

    <section class="section" aria-label="消息正文">
      <div class="container detail-layout">
        <article class="prose">${cover}${renderSections(item.body)}</article>
        <aside class="detail-aside">
          <div class="aside-card">
            <h2>消息信息</h2>
            <dl>
              <div><dt>发布时间</dt><dd>${escapeHtml(formatDate(item.date))}</dd></div>
              <div><dt>分类</dt><dd>${escapeHtml(item.category)}</dd></div>
            </dl>
            <a class="btn btn-primary btn-block" href="/contact">联系我们</a>
            <a class="btn btn-ghost btn-block" href="/news">返回消息列表</a>
          </div>
        </aside>
      </div>
    </section>

    ${
      related.length
        ? `<section class="section" aria-labelledby="related-news-title">
            <div class="container">
              <div class="section-head">
                <div>
                  <p class="eyebrow">MORE UPDATES</p>
                  <h2 id="related-news-title" class="section-title">相关消息</h2>
                </div>
              </div>
              <div class="news-list">${related.map(newsCard).join('')}</div>
            </div>
          </section>`
        : ''
    }
  `;
  enhanceCodeBlocks(contentEl.querySelector('.prose'));
}

async function load() {
  if (!slug && !previewToken) {
    renderDetailError(contentEl, {
      message: '没有找到对应的消息地址。',
      backHref: '/news',
      backLabel: '返回消息列表',
    });
    return;
  }

  try {
    const item = previewToken ? await api.preview(previewToken) : await api.newsItem(slug);
    render(item);
  } catch (error) {
    renderDetailError(contentEl, {
      message: error.message,
      backHref: '/news',
      backLabel: '返回消息列表',
      retry: load,
    });
  }
}

load();
