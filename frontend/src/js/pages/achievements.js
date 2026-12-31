import { api } from '../api.js';
import { escapeHtml, getQuery, renderError, statCard } from '../ui.js';

const contentEl = document.querySelector('[data-achievements-content]');
const previewToken = getQuery('preview');

function updateText(selector, value) {
  const element = document.querySelector(selector);
  if (element && value !== undefined && value !== null) {
    element.textContent = value;
  }
}

function achievementItem(item, index) {
  return `
    <li class="timeline-item" id="achievement-${index + 1}">
      <span class="timeline-year">${escapeHtml(item.year)}</span>
      <div class="timeline-card">
        <span class="badge badge-${escapeHtml(item.accent || 'pink')}">${escapeHtml(item.award)}</span>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.detail)}</p>
      </div>
    </li>
  `;
}

function render(data) {
  updateText('[data-achievements-eyebrow]', data.eyebrow);
  updateText('[data-achievements-title]', data.title);
  updateText('[data-achievements-lead]', data.lead);

  if (!contentEl) {
    return;
  }

  contentEl.innerHTML = `
    <section class="section" aria-label="成绩数据">
      <div class="container">
        <div class="stats-grid">${(data.stats || []).map(statCard).join('')}</div>
      </div>
    </section>

    <section class="section" aria-labelledby="achievements-list-title">
      <div class="container">
        <div class="section-head">
          <div>
            <p class="eyebrow">HONORS</p>
            <h2 id="achievements-list-title" class="section-title">奖项与里程碑</h2>
          </div>
          <p class="section-note">示例数据 · 可在后端 content.py 中替换</p>
        </div>
        <ol class="timeline">${(data.items || []).map(achievementItem).join('')}</ol>
      </div>
    </section>
  `;
  if (window.location.hash.startsWith('#achievement-')) {
    document.querySelector(window.location.hash)?.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center',
    });
  }
}

async function load() {
  try {
    const result = previewToken ? await api.preview(previewToken) : await api.achievements();
    render(result.kind === 'pages' ? result.data : result);
  } catch (error) {
    renderError(contentEl, error.message, load);
  }
}

load();
