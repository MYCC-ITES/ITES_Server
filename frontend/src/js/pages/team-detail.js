import { api } from '../api.js';
import { enhanceCodeBlocks } from '../code-blocks.js';
import {
  escapeHtml,
  getQuery,
  renderDetailError,
  renderSections,
  setPageMeta,
  slugFromPath,
  workCard,
} from '../ui.js';

const contentEl = document.querySelector('[data-team-detail-content]');
const slug = slugFromPath('team');
const previewToken = getQuery('preview');

function render(member) {
  setPageMeta({
    title: `${member.name} · 信息技术探索者社`,
    description: `${member.name}，${member.role}。${member.bio}`,
    canonical: `https://www.mycc-ites.top/team/${member.slug}`,
  });

  const projects = member.projects || [];
  const bodyHtml =
    Array.isArray(member.body) && member.body.length
      ? renderSections(member.body)
      : `<p>${escapeHtml(member.bio)}</p>`;
  const avatar = member.avatar_url
    ? `<img class="avatar avatar-photo" src="${escapeHtml(member.avatar_url)}"${member.avatar_srcset ? ` srcset="${escapeHtml(member.avatar_srcset)}" sizes="128px"` : ''} alt="" aria-hidden="true" loading="lazy" data-avatar-fallback data-initials="${escapeHtml(member.initials)}" data-accent="${escapeHtml(member.accent)}" />`
    : `<div class="avatar avatar-${escapeHtml(member.accent)}" aria-hidden="true">${escapeHtml(member.initials)}</div>`;

  if (!contentEl) {
    return;
  }

  contentEl.innerHTML = `
    <section class="detail-hero" aria-labelledby="member-title">
      <div class="container">
        <a class="back-link" href="/team">← 返回团队成员</a>
        <div class="profile-header">
          ${avatar}
          <div>
            <p class="eyebrow">MEMBER</p>
            <h1 id="member-title">${escapeHtml(member.name)}</h1>
            <p class="detail-summary">${escapeHtml(member.role)}</p>
            <p class="profile-grade">${escapeHtml(member.grade)}</p>
            <ul class="tag-list profile-skills" aria-label="技能">
              ${(member.skills || []).map((skill) => `<li class="tag">${escapeHtml(skill)}</li>`).join('')}
            </ul>
          </div>
        </div>
      </div>
    </section>

    <section class="section" aria-label="成员简介">
      <div class="container detail-layout">
        <article class="prose">
          <h2>关于 ${escapeHtml(member.name)}</h2>
          ${bodyHtml}
        </article>
        <aside class="detail-aside">
          <div class="aside-card">
            <h2>合作与交流</h2>
            <p>想和 ${escapeHtml(member.name)} 聊聊项目或方向？欢迎通过社团联系。</p>
            <a class="btn btn-primary btn-block" href="/contact">联系社团</a>
            <a class="btn btn-ghost btn-block" href="/team">返回团队列表</a>
          </div>
        </aside>
      </div>
    </section>

    ${
      projects.length
        ? `<section class="section" aria-labelledby="member-projects-title">
            <div class="container">
              <div class="section-head">
                <div>
                  <p class="eyebrow">PROJECTS</p>
                  <h2 id="member-projects-title" class="section-title">参与项目</h2>
                </div>
              </div>
              <div class="works-grid compact">${projects.map(workCard).join('')}</div>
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
      message: '没有找到对应的成员地址。',
      backHref: '/team',
      backLabel: '返回团队列表',
    });
    return;
  }

  try {
    const member = previewToken ? await api.preview(previewToken) : await api.teamMember(slug);
    render(member);
  } catch (error) {
    renderDetailError(contentEl, {
      message: error.message,
      backHref: '/team',
      backLabel: '返回团队列表',
      retry: load,
    });
  }
}

load();
