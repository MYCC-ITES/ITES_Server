import { api } from '../api.js';
import {
  escapeHtml,
  getQuery,
  newsCard,
  renderEmpty,
  renderError,
  setQuery,
} from '../ui.js';

const listEl = document.querySelector('[data-news-list]');
const filtersEl = document.querySelector('[data-news-filters]');
const countEl = document.querySelector('[data-news-count]');

let allNews = [];
let categories = [];
let activeCategory = getQuery('category');

function renderFilters() {
  if (!filtersEl) {
    return;
  }

  const options = ['全部', ...categories];
  filtersEl.innerHTML = options
    .map((label) => {
      const value = label === '全部' ? '' : label;
      const pressed = value === activeCategory;
      return `<button class="filter-chip" type="button" data-filter="${escapeHtml(value)}" aria-pressed="${pressed}">${escapeHtml(label)}</button>`;
    })
    .join('');

  filtersEl.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      activeCategory = button.dataset.filter || '';
      setQuery('category', activeCategory);
      renderFilters();
      renderList();
    });
  });
}

function renderList() {
  if (!listEl) {
    return;
  }

  const items = activeCategory
    ? allNews.filter((item) => item.category === activeCategory)
    : allNews;

  if (countEl) {
    countEl.textContent = String(items.length);
  }

  if (!items.length) {
    renderEmpty(listEl, '这个分类下还没有消息，换个筛选条件试试。');
    return;
  }

  listEl.innerHTML = items.map(newsCard).join('');
  listEl.setAttribute('aria-busy', 'false');
}

async function load() {
  try {
    const data = await api.news();
    allNews = data.items;
    categories = data.categories;

    if (activeCategory && !categories.includes(activeCategory)) {
      activeCategory = '';
      setQuery('category', '');
    }

    renderFilters();
    renderList();
  } catch (error) {
    renderError(listEl, error.message, load);
  }
}

load();
