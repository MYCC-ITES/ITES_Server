import { api } from '../api.js';
import { renderError, teamCard } from '../ui.js';

const listEl = document.querySelector('[data-team-list]');
const countEl = document.querySelector('[data-team-count]');

async function load() {
  try {
    const team = await api.team();
    if (countEl) {
      countEl.textContent = String(team.length);
    }
    if (listEl) {
      listEl.innerHTML = team.map(teamCard).join('');
      listEl.setAttribute('aria-busy', 'false');
    }
  } catch (error) {
    renderError(listEl, error.message, load);
  }
}

load();
