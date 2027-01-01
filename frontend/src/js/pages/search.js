import { api } from '../api.js';
import { escapeHtml, getQuery, safeHref } from '../ui.js';

const form = document.querySelector('[data-search-form]');
const resultsEl = document.querySelector('[data-search-results]');
const summaryEl = document.querySelector('[data-search-summary]');
const paginationEl = document.querySelector('[data-search-pagination]');
const pageLabelEl = document.querySelector('[data-search-page-label]');
const resetButton = document.querySelector('[data-search-reset]');

const KIND_LABELS = {
  works: '作品',
  news: '消息',
  team: '成员',
  achievements: '成绩',
};

const state = {
  q: getQuery('q'),
  type: getQuery('type'),
  tag: getQuery('tag'),
  year: getQuery('year'),
  category: getQuery('category'),
  page: Math.max(1, Number(getQuery('page')) || 1),
  pages: 1,
};
let loadToken = 0;

function fillSelect(name, options, allLabel) {
  const select = form?.elements.namedItem(name);
  if (!(select instanceof HTMLSelectElement)) {
    return;
  }
  const current = state[name] || '';
  const values = options.map((option) =>
    typeof option === 'string' ? option : String(option.value),
  );
  if (current && !values.includes(current)) {
    values.unshift(current);
  }
  select.innerHTML = [
    `<option value="">${escapeHtml(allLabel)}</option>`,
    ...values.map((value) => {
      const option = options.find(
        (item) => (typeof item === 'string' ? item : item.value) === value,
      );
      const label = typeof option === 'object' && option?.label ? option.label : value;
      return `<option value="${escapeHtml(value)}"${value === current ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }),
  ].join('');
}

function renderFacets(facets = {}) {
  fillSelect(
    'type',
    (facets.kinds || []).map((entry) => ({
      value: entry.value,
      label: `${KIND_LABELS[entry.value] || entry.value} · ${entry.count}`,
    })),
    '全部内容',
  );
  fillSelect('tag', facets.tags || [], '全部标签');
  fillSelect('year', facets.years || [], '全部年份');
  fillSelect('category', facets.categories || [], '全部分类');
}

function renderResult(item) {
  const url = safeHref(item.url, '');
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const subtitle = item.subtitle || [item.category, item.year].filter(Boolean).join(' · ');
  return `
    <article class="card search-result">
      <div class="search-result-meta">
        <span class="badge search-kind search-kind-${escapeHtml(item.kind)}">${escapeHtml(KIND_LABELS[item.kind] || item.kind)}</span>
        <span>${escapeHtml(subtitle)}</span>
      </div>
      <h2><a href="${escapeHtml(url)}">${escapeHtml(item.title)}</a></h2>
      ${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ''}
      ${
        tags.length
          ? `<div class="search-tags">${tags
              .slice(0, 6)
              .map(
                (tag) =>
                  `<button type="button" class="tag search-tag" data-search-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`,
              )
              .join('')}</div>`
          : ''
      }
    </article>
  `;
}

function syncUrl() {
  const params = new URLSearchParams();
  Object.entries(state).forEach(([key, value]) => {
    if (key === 'pages' || value === '' || value === 1) {
      return;
    }
    params.set(key, String(value));
  });
  const search = params.toString();
  history.replaceState({}, '', `/search${search ? `?${search}` : ''}`);
}

function setLoading() {
  if (resultsEl) {
    resultsEl.setAttribute('aria-busy', 'true');
  }
}

function renderError(error) {
  if (resultsEl) {
    resultsEl.setAttribute('aria-busy', 'false');
    resultsEl.innerHTML = `
      <div class="search-empty">
        <p>${escapeHtml(error.message || '搜索失败，请稍后重试。')}</p>
        <button class="btn btn-secondary btn-sm" type="button" data-search-retry>重试</button>
      </div>
    `;
  }
  if (summaryEl) {
    summaryEl.textContent = '搜索暂时不可用。';
  }
}

function applyFormValues() {
  if (!form) {
    return;
  }
  ['q', 'type', 'tag', 'year', 'category'].forEach((name) => {
    const control = form.elements.namedItem(name);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.value = state[name] || '';
    }
  });
}

async function loadResults() {
  const token = ++loadToken;
  setLoading();
  if (summaryEl) {
    summaryEl.textContent = '正在检索…';
  }
  try {
    const data = await api.search({
      q: state.q,
      type: state.type,
      tag: state.tag,
      year: state.year,
      category: state.category,
      page: state.page,
      page_size: 12,
    });
    if (token !== loadToken) {
      return;
    }
    state.page = data.page;
    state.pages = data.pages;
    renderFacets(data.facets);
    applyFormValues();
    syncUrl();

    const filters = [
      KIND_LABELS[state.type] || '',
      state.tag ? `标签「${state.tag}」` : '',
      state.year ? `${state.year} 年` : '',
      state.category ? `分类「${state.category}」` : '',
    ].filter(Boolean);
    if (summaryEl) {
      const queryText = state.q ? `关键词「${state.q}」` : '全部内容';
      const filterText = filters.length ? `，筛选 ${filters.join(' / ')}` : '';
      summaryEl.textContent = `${queryText}${filterText}：共 ${data.total} 条结果。`;
    }
    if (resultsEl) {
      resultsEl.setAttribute('aria-busy', 'false');
      resultsEl.innerHTML = data.items.length
        ? data.items.map(renderResult).join('')
        : `<div class="search-empty">
            <p>没有找到匹配内容。可以换一个关键词，或清除部分筛选条件。</p>
            <a class="btn btn-primary btn-sm" href="/join">了解招新与培养</a>
          </div>`;
    }
    if (paginationEl && pageLabelEl) {
      paginationEl.hidden = data.pages <= 1;
      pageLabelEl.textContent = `第 ${data.page} / ${data.pages} 页`;
      const prev = paginationEl.querySelector('[data-search-page="prev"]');
      const next = paginationEl.querySelector('[data-search-page="next"]');
      if (prev) {
        prev.disabled = data.page <= 1;
      }
      if (next) {
        next.disabled = data.page >= data.pages;
      }
    }
  } catch (error) {
    if (token !== loadToken) {
      return;
    }
    renderError(error);
  }
}

function applyFormFilters() {
  if (!form) {
    return;
  }
  const formData = new FormData(form);
  state.q = String(formData.get('q') || '').trim();
  state.type = String(formData.get('type') || '');
  state.tag = String(formData.get('tag') || '');
  state.year = String(formData.get('year') || '');
  state.category = String(formData.get('category') || '');
  state.page = 1;
}

form?.addEventListener('submit', (event) => {
  event.preventDefault();
  applyFormFilters();
  loadResults();
});

form?.querySelectorAll('select').forEach((select) => {
  select.addEventListener('change', () => {
    applyFormFilters();
    loadResults();
  });
});

resetButton?.addEventListener('click', () => {
  Object.assign(state, { q: '', type: '', tag: '', year: '', category: '', page: 1 });
  applyFormValues();
  loadResults();
});

resultsEl?.addEventListener('click', (event) => {
  const tagButton = event.target.closest('[data-search-tag]');
  if (tagButton) {
    state.tag = tagButton.dataset.searchTag || '';
    state.page = 1;
    applyFormValues();
    loadResults();
    return;
  }
  if (event.target.closest('[data-search-retry]')) {
    loadResults();
  }
});

paginationEl?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-search-page]');
  if (!button) {
    return;
  }
  state.page = Math.max(
    1,
    Math.min(state.pages, state.page + (button.dataset.searchPage === 'next' ? 1 : -1)),
  );
  loadResults();
  document.getElementById('search-results-title')?.scrollIntoView({ behavior: 'smooth' });
});

applyFormValues();
loadResults();
