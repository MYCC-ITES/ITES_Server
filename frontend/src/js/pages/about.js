import { api } from '../api.js';
import { escapeHtml, getQuery, renderError, safeHref, statCard } from '../ui.js';

const contentEl = document.querySelector('[data-about-content]');
const previewToken = getQuery('preview');

function valueCard(value) {
  return `
    <article class="card feature-card">
      <div class="card-icon accent-pink">${escapeHtml(value.number)}</div>
      <h3>${escapeHtml(value.title)}</h3>
      <p>${escapeHtml(value.description)}</p>
    </article>
  `;
}

function timelineItem(item) {
  return `
    <li class="timeline-item">
      <span class="timeline-year">${escapeHtml(item.year)}</span>
      <div class="timeline-card">
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.description)}</p>
      </div>
    </li>
  `;
}

function updateText(selector, value) {
  const element = document.querySelector(selector);
  if (element && value !== undefined && value !== null) {
    element.textContent = value;
  }
}

function render(data) {
  updateText('[data-about-eyebrow]', data.eyebrow);
  updateText('[data-about-title]', data.title);
  updateText('[data-about-lead]', data.lead);
  updateText('[data-about-cta-title]', data.cta?.title);
  updateText('[data-about-cta-description]', data.cta?.description);

  const ctaLink = document.querySelector('[data-about-cta-link]');
  if (ctaLink && data.cta) {
    ctaLink.textContent = data.cta.label;
    ctaLink.href = safeHref(data.cta.href, ctaLink.getAttribute('href') || '#');
  }

  if (!contentEl) {
    return;
  }

  contentEl.innerHTML = `
    <section class="section" aria-label="社团数据">
      <div class="container">
        <div class="stats-grid">${(data.stats || []).map(statCard).join('')}</div>
      </div>
    </section>

    <section class="section" aria-labelledby="about-story-title">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="eyebrow">OUR STORY</p>
            <h2 id="about-story-title" class="section-title">我们怎么做事</h2>
          </div>
        </div>
        <div class="prose">
          ${(data.paragraphs || []).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('')}
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="about-values-title">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="eyebrow">VALUES</p>
            <h2 id="about-values-title" class="section-title">三条做事原则</h2>
          </div>
        </div>
        <div class="features-grid">${(data.values || []).map(valueCard).join('')}</div>
      </div>
    </section>

    <section class="section" aria-labelledby="about-timeline-title">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="eyebrow">TIMELINE</p>
            <h2 id="about-timeline-title" class="section-title">一路走到这里</h2>
          </div>
        </div>
        <ol class="timeline">${(data.timeline || []).map(timelineItem).join('')}</ol>
      </div>
    </section>
  `;
}

async function load() {
  try {
    const result = previewToken ? await api.preview(previewToken) : await api.about();
    render(result.kind === 'pages' ? result.data : result);
  } catch (error) {
    renderError(contentEl, error.message, load);
  }
}

load();
