import { api } from '../api.js';
import {
  escapeHtml,
  featureCard,
  getQuery,
  newsCard,
  renderError,
  safeHref,
  teamCard,
  workCard,
} from '../ui.js';

const featuresEl = document.querySelector('[data-home-features]');
const worksEl = document.querySelector('[data-home-works]');
const newsEl = document.querySelector('[data-home-news]');
const teamEl = document.querySelector('[data-home-team]');
const statsEl = document.querySelector('[data-home-stats]');
const chipsEl = document.querySelector('[data-home-chips]');
const previewToken = getQuery('preview');

function updateText(selector, value) {
  const element = document.querySelector(selector);
  if (element && value !== undefined && value !== null) {
    element.textContent = value;
  }
}

function updateLink(selector, cta, labelSelector) {
  const link = document.querySelector(selector);
  if (!link || !cta) {
    return;
  }
  if (cta.href) {
    link.href = safeHref(cta.href, link.getAttribute('href') || '#');
  }
  updateText(labelSelector || selector, cta.label);
}

function render(data) {
  const hero = data.hero || {};
  updateText('[data-home-hero-eyebrow]', hero.eyebrow);
  updateText('[data-home-hero-subtitle]', hero.subtitle);
  const heroLines = hero.title_lines || [];
  document.querySelectorAll('[data-home-hero-line]').forEach((element, index) => {
    if (heroLines[index] !== undefined) {
      element.textContent = heroLines[index];
    }
  });
  updateLink('[data-home-hero-primary]', hero.primary_cta, '[data-home-hero-primary-label]');
  updateLink('[data-home-hero-secondary]', hero.secondary_cta);

  if (chipsEl && Array.isArray(data.chips)) {
    chipsEl.innerHTML = data.chips
      .map(
        (chip) =>
          `<span class="chip"><span class="chip-key">${escapeHtml(chip.label)}</span> ${escapeHtml(chip.value)}</span>`,
      )
      .join('');
    chipsEl.hidden = data.chips.length === 0;
  }

  updateText('[data-home-cta-title]', data.cta?.title);
  updateText('[data-home-cta-description]', data.cta?.description);
  updateLink('[data-home-cta-link]', data.cta, '[data-home-cta-label]');

  if (featuresEl) {
    featuresEl.innerHTML = (data.features || []).map(featureCard).join('');
    featuresEl.setAttribute('aria-busy', 'false');
  }
  if (worksEl) {
    worksEl.innerHTML = (data.works || []).map(workCard).join('');
    worksEl.setAttribute('aria-busy', 'false');
  }
  if (newsEl) {
    newsEl.innerHTML = (data.news || []).map(newsCard).join('');
    newsEl.setAttribute('aria-busy', 'false');
  }
  if (teamEl) {
    teamEl.innerHTML = (data.team || []).map(teamCard).join('');
    teamEl.setAttribute('aria-busy', 'false');
  }
  if (statsEl && data.hero?.stats) {
    statsEl.innerHTML = data.hero.stats
      .map(
        (stat) =>
          `<div><dt>${escapeHtml(stat.label)}</dt><dd>${escapeHtml(stat.value)}</dd></div>`,
      )
      .join('');
  }
}

async function load() {
  try {
    let data;
    if (previewToken) {
      const result = await api.preview(previewToken);
      data = result.kind === 'pages' && result.key === 'home' ? result.data : await api.home();
    } else {
      data = await api.home();
    }
    render(data);
  } catch (error) {
    [featuresEl, worksEl, newsEl, teamEl].forEach((element) => {
      if (element) {
        renderError(element, error.message, load);
      }
    });
  }
}

load();
