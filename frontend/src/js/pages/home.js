import { api } from '../api.js';
import {
  escapeHtml,
  featureCard,
  newsCard,
  renderError,
  teamCard,
  workCard,
} from '../ui.js';

const featuresEl = document.querySelector('[data-home-features]');
const worksEl = document.querySelector('[data-home-works]');
const newsEl = document.querySelector('[data-home-news]');
const teamEl = document.querySelector('[data-home-team]');
const statsEl = document.querySelector('[data-home-stats]');

function render(data) {
  if (featuresEl) {
    featuresEl.innerHTML = data.features.map(featureCard).join('');
    featuresEl.setAttribute('aria-busy', 'false');
  }
  if (worksEl) {
    worksEl.innerHTML = data.works.map(workCard).join('');
    worksEl.setAttribute('aria-busy', 'false');
  }
  if (newsEl) {
    newsEl.innerHTML = data.news.map(newsCard).join('');
    newsEl.setAttribute('aria-busy', 'false');
  }
  if (teamEl) {
    teamEl.innerHTML = data.team.map(teamCard).join('');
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
    const data = await api.home();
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
