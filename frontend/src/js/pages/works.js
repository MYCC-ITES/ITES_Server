import { api } from '../api.js';
import {
  escapeHtml,
  getQuery,
  renderEmpty,
  renderError,
  setQuery,
  workCard,
} from '../ui.js';

const listEl = document.querySelector('[data-works-list]');
const filtersEl = document.querySelector('[data-works-filters]');
const countEl = document.querySelector('[data-works-count]');

let allWorks = [];
let tags = [];
let activeTag = getQuery('tag');

function renderFilters() {
  if (!filtersEl) {
    return;
  }

  const options = ['全部', ...tags];
  filtersEl.innerHTML = options
    .map((label) => {
      const value = label === '全部' ? '' : label;
      const pressed = value === activeTag;
      return `<button class="filter-chip" type="button" data-filter="${escapeHtml(value)}" aria-pressed="${pressed}">${escapeHtml(label)}</button>`;
    })
    .join('');

  filtersEl.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      activeTag = button.dataset.filter || '';
      setQuery('tag', activeTag);
      renderFilters();
      renderList();
    });
  });
}

function renderList() {
  if (!listEl) {
    return;
  }

  const items = activeTag
    ? allWorks.filter((work) => (work.tags || []).includes(activeTag))
    : allWorks;

  if (countEl) {
    countEl.textContent = String(items.length);
  }

  if (!items.length) {
    renderEmpty(listEl, '这个标签下还没有作品，换个筛选条件试试。');
    return;
  }

  listEl.innerHTML = items.map(workCard).join('');
  listEl.setAttribute('aria-busy', 'false');
}

async function load() {
  try {
    const data = await api.works();
    allWorks = data.items;
    tags = data.tags;

    if (activeTag && !tags.includes(activeTag)) {
      activeTag = '';
      setQuery('tag', '');
    }

    renderFilters();
    renderList();
  } catch (error) {
    renderError(listEl, error.message, load);
  }
}

load();
