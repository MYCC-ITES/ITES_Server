import { escapeHtml } from '../ui.js';

const ACCENT_OPTIONS = ['pink', 'teal', 'yellow', 'purple'];
const ICON_OPTIONS = ['code', 'trophy', 'share'];

function selectOptions(options) {
  return options.map((option) =>
    typeof option === 'string'
      ? { value: option, label: option }
      : { value: option.value, label: option.label },
  );
}

export const PAGE_DEFS = {
  site: {
    label: '站点信息',
    description: '页头、页脚和公开站点的基础信息。',
    viewPath: '/',
    sections: [
      {
        title: '品牌信息',
        hint: '这些内容会同步到公开页的页头与页脚。',
        fields: [
          { label: '社团名称', path: 'name', type: 'text' },
          { label: '简称', path: 'short_name', type: 'text' },
          { label: '学院', path: 'college', type: 'text' },
          { label: '学校', path: 'school', type: 'text' },
          {
            label: '标语',
            path: 'slogan',
            type: 'text',
            full: true,
            default: '创新无限 · 育才报国',
          },
          { label: '一句话介绍', path: 'description', type: 'textarea', full: true },
        ],
      },
      {
        title: '联系信息',
        hint: '页脚联系区和公开 API 会读取这些字段。',
        fields: [
          { label: '邮箱', path: 'email', type: 'text' },
          { label: 'QQ 招新群', path: 'qq_group', type: 'text' },
          { label: '地址 / 实验室', path: 'location', type: 'text', full: true },
          { label: '培训与值班说明', path: 'office_hours', type: 'text', full: true },
        ],
      },
    ],
  },
  home: {
    label: '首页',
    description: '首页首屏、信息条、特性卡片和底部 CTA。',
    viewPath: '/',
    sections: [
      {
        title: '首屏 Hero',
        hint: '首屏标题固定两行，分别对应两个标题行。',
        fields: [
          { label: '眉题', path: 'hero.eyebrow', type: 'text', full: true },
          { label: '标题第一行', path: 'hero.title_lines.0', type: 'text' },
          { label: '标题第二行', path: 'hero.title_lines.1', type: 'text' },
          { label: '副标题', path: 'hero.subtitle', type: 'textarea', full: true },
          { label: '主按钮文案', path: 'hero.primary_cta.label', type: 'text' },
          { label: '主按钮链接', path: 'hero.primary_cta.href', type: 'text' },
          { label: '次按钮文案', path: 'hero.secondary_cta.label', type: 'text' },
          { label: '次按钮链接', path: 'hero.secondary_cta.href', type: 'text' },
        ],
      },
      {
        title: '首屏数据',
        list: {
          path: 'hero.stats',
          itemLabel: '数据项',
          fields: [
            { key: 'value', label: '数值', type: 'text' },
            { key: 'label', label: '说明', type: 'text' },
          ],
        },
      },
      {
        title: '信息条',
        list: {
          path: 'chips',
          itemLabel: '信息项',
          fields: [
            { key: 'label', label: '字段名', type: 'text' },
            { key: 'value', label: '内容', type: 'text' },
          ],
        },
      },
      {
        title: '特性卡片',
        list: {
          path: 'features',
          itemLabel: '特性',
          fields: [
            { key: 'icon', label: '图标', type: 'select', options: ICON_OPTIONS },
            { key: 'accent', label: '强调色', type: 'select', options: ACCENT_OPTIONS },
            { key: 'title', label: '标题', type: 'text' },
            { key: 'description', label: '说明', type: 'textarea', full: true },
          ],
        },
      },
      {
        title: '底部 CTA',
        fields: [
          { label: '标题', path: 'cta.title', type: 'text' },
          { label: '按钮文案', path: 'cta.label', type: 'text' },
          { label: '说明', path: 'cta.description', type: 'textarea', full: true },
          { label: '按钮链接', path: 'cta.href', type: 'text' },
        ],
      },
    ],
  },
  about: {
    label: '关于我们',
    description: '关于页的页头、数据、正文、原则、时间线和 CTA。',
    viewPath: '/about',
    sections: [
      {
        title: '页头',
        fields: [
          { label: '眉题', path: 'eyebrow', type: 'text', full: true },
          { label: '标题', path: 'title', type: 'text', full: true },
          { label: '导语', path: 'lead', type: 'textarea', full: true },
        ],
      },
      {
        title: '数据',
        list: {
          path: 'stats',
          itemLabel: '数据项',
          fields: [
            { key: 'value', label: '数值', type: 'text' },
            { key: 'label', label: '说明', type: 'text' },
          ],
        },
      },
      {
        title: '正文段落',
        hint: '每段一个文本框，空段落保存时会被忽略。',
        list: {
          path: 'paragraphs',
          kind: 'string',
          itemLabel: '段落',
        },
      },
      {
        title: '做事原则',
        list: {
          path: 'values',
          itemLabel: '原则',
          fields: [
            { key: 'number', label: '序号', type: 'text' },
            { key: 'title', label: '标题', type: 'text' },
            { key: 'description', label: '说明', type: 'textarea', full: true },
          ],
        },
      },
      {
        title: '时间线',
        list: {
          path: 'timeline',
          itemLabel: '节点',
          fields: [
            { key: 'year', label: '年份', type: 'text' },
            { key: 'title', label: '标题', type: 'text' },
            { key: 'description', label: '说明', type: 'textarea', full: true },
          ],
        },
      },
      {
        title: '底部 CTA',
        fields: [
          { label: '标题', path: 'cta.title', type: 'text' },
          { label: '按钮文案', path: 'cta.label', type: 'text' },
          { label: '说明', path: 'cta.description', type: 'textarea', full: true },
          { label: '按钮链接', path: 'cta.href', type: 'text' },
        ],
      },
    ],
  },
  achievements: {
    label: '历史成绩',
    description: '成绩页的页头、数据和奖项时间线。',
    viewPath: '/achievements',
    sections: [
      {
        title: '页头',
        fields: [
          { label: '眉题', path: 'eyebrow', type: 'text', full: true },
          { label: '标题', path: 'title', type: 'text', full: true },
          { label: '导语', path: 'lead', type: 'textarea', full: true },
        ],
      },
      {
        title: '数据',
        list: {
          path: 'stats',
          itemLabel: '数据项',
          fields: [
            { key: 'value', label: '数值', type: 'text' },
            { key: 'label', label: '说明', type: 'text' },
          ],
        },
      },
      {
        title: '奖项与里程碑',
        list: {
          path: 'items',
          itemLabel: '奖项',
          fields: [
            { key: 'year', label: '年份', type: 'text' },
            { key: 'accent', label: '强调色', type: 'select', options: ACCENT_OPTIONS },
            { key: 'title', label: '赛事 / 奖项', type: 'text', full: true },
            { key: 'award', label: '获奖情况', type: 'text', full: true },
            { key: 'detail', label: '详细说明', type: 'textarea', full: true },
          ],
        },
      },
    ],
  },
  recruitment: {
    label: '招新与培养',
    description: '招新页的页头、报名说明、加入流程、培养方向、培训日程和常见问题。',
    viewPath: '/join',
    sections: [
      {
        title: '页头',
        fields: [
          { label: '眉题', path: 'eyebrow', type: 'text', full: true },
          { label: '标题', path: 'title', type: 'text', full: true },
          { label: '导语', path: 'lead', type: 'textarea', full: true },
        ],
      },
      {
        title: '报名设置',
        fields: [
          { label: '开放报名', path: 'application.open', type: 'checkbox' },
          { label: '报名时间说明', path: 'application.deadline', type: 'text' },
          { label: '报名提示', path: 'application.note', type: 'textarea', full: true },
        ],
      },
      {
        title: '加入流程',
        list: {
          path: 'process',
          itemLabel: '步骤',
          fields: [
            { key: 'step', label: '序号', type: 'text' },
            { key: 'title', label: '步骤名称', type: 'text' },
            { key: 'description', label: '说明', type: 'textarea', full: true },
          ],
        },
      },
      {
        title: '培养方向',
        list: {
          path: 'directions',
          itemLabel: '方向',
          fields: [
            { key: 'key', label: '标识', type: 'text' },
            { key: 'title', label: '方向名称', type: 'text' },
            { key: 'accent', label: '强调色', type: 'select', options: ACCENT_OPTIONS },
            { key: 'summary', label: '方向说明', type: 'textarea', full: true },
            { key: 'skills', label: '关键词（中点分隔）', type: 'text', full: true },
          ],
        },
      },
      {
        title: '培训日程',
        list: {
          path: 'schedule',
          itemLabel: '培训',
          fields: [
            { key: 'date', label: '日期 / 周次', type: 'text' },
            { key: 'time', label: '时间', type: 'text' },
            { key: 'title', label: '培训主题', type: 'text', full: true },
            { key: 'location', label: '地点', type: 'text' },
            { key: 'note', label: '补充说明', type: 'textarea', full: true },
          ],
        },
      },
      {
        title: '常见问题',
        list: {
          path: 'faq',
          itemLabel: '问题',
          fields: [
            { key: 'question', label: '问题', type: 'text', full: true },
            { key: 'answer', label: '回答', type: 'textarea', full: true },
          ],
        },
      },
    ],
  },
};

export function pageLabel(key) {
  return PAGE_DEFS[key]?.label || key;
}

export function pageDescription(key) {
  return PAGE_DEFS[key]?.description || '结构化页面数据。';
}

function getValue(data, path) {
  return path.split('.').reduce((current, part) => {
    if (current == null) {
      return undefined;
    }
    return current[/^\d+$/.test(part) ? Number(part) : part];
  }, data);
}

function setValue(target, path, value) {
  const parts = path.split('.');
  let current = target;
  parts.forEach((part, index) => {
    const key = /^\d+$/.test(part) ? Number(part) : part;
    if (index === parts.length - 1) {
      current[key] = value;
      return;
    }
    if (current[key] == null) {
      current[key] = /^\d+$/.test(parts[index + 1]) ? [] : {};
    }
    current = current[key];
  });
}

function fieldControl(field, value, itemField = false) {
  const attribute = itemField ? 'data-page-item-field' : 'data-page-field';
  const name = itemField ? field.key : field.path;
  const common = `${attribute}="${escapeHtml(name)}"`;
  const label = `<span>${escapeHtml(field.label)}</span>`;
  const full = field.full ? ' full' : '';
  if (field.type === 'textarea') {
    return `<label class="page-field${full}">${label}<textarea ${common}>${escapeHtml(value ?? '')}</textarea></label>`;
  }
  if (field.type === 'select') {
    const options = selectOptions(field.options || [])
      .map(
        (option) =>
          `<option value="${escapeHtml(option.value)}" ${option.value === value ? 'selected' : ''}>${escapeHtml(option.label)}</option>`,
      )
      .join('');
    return `<label class="page-field${full}">${label}<select ${common}>${options}</select></label>`;
  }
  if (field.type === 'checkbox') {
    return `<label class="page-field page-check${full}"><input type="checkbox" ${common} ${value ? 'checked' : ''} /><span>${escapeHtml(field.label)}</span></label>`;
  }
  const type = field.type === 'number' ? 'number' : 'text';
  return `<label class="page-field${full}">${label}<input type="${type}" ${common} value="${escapeHtml(value ?? '')}" /></label>`;
}

function listSchema(kind, path) {
  const definition = PAGE_DEFS[kind];
  if (!definition) {
    return null;
  }
  for (const section of definition.sections) {
    if (section.list?.path === path) {
      return section.list;
    }
  }
  return null;
}

export function pageListRowHtml(kind, path, item, index) {
  const list = listSchema(kind, path);
  if (!list) {
    return '';
  }
  const title = `${list.itemLabel} ${index + 1}`;
  const body =
    list.kind === 'string'
      ? `<label class="page-field full"><span>${escapeHtml(list.itemLabel)}内容</span><textarea data-page-string>${escapeHtml(item ?? '')}</textarea></label>`
      : `<div class="page-editor-grid">${(list.fields || [])
          .map((field) => fieldControl(field, item?.[field.key], true))
          .join('')}</div>`;
  return `
    <article class="page-list-item" data-page-list-item>
      <header class="page-list-head">
        <strong data-page-item-label>${escapeHtml(title)}</strong>
        <div class="page-list-actions">
          <button type="button" data-page-up title="上移">↑</button>
          <button type="button" data-page-down title="下移">↓</button>
          <button type="button" data-page-remove>删除</button>
        </div>
      </header>
      ${body}
    </article>
  `;
}

function listSectionHtml(kind, section, data) {
  const list = section.list;
  const items = getValue(data, list.path);
  const values = Array.isArray(items) ? items : [];
  const rows = values.map((item, index) => pageListRowHtml(kind, list.path, item, index)).join('');
  return `
    <section class="page-editor-section" data-page-section>
      <header class="page-section-head">
        <div>
          <h2>${escapeHtml(section.title)} <span data-page-list-count>${values.length}</span></h2>
          ${section.hint ? `<p class="admin-muted">${escapeHtml(section.hint)}</p>` : ''}
        </div>
        <button class="btn btn-secondary btn-sm" type="button" data-page-add="${escapeHtml(list.path)}">+ 添加${escapeHtml(list.itemLabel)}</button>
      </header>
      <div class="page-list" data-page-list="${escapeHtml(list.path)}">${rows}</div>
      <p class="page-list-empty" data-page-list-empty ${values.length ? 'hidden' : ''}>还没有${escapeHtml(list.itemLabel)}，点击右上角添加。</p>
    </section>
  `;
}

function fieldsSectionHtml(section, data) {
  return `
    <section class="page-editor-section" data-page-section>
      <header class="page-section-head">
        <div>
          <h2>${escapeHtml(section.title)}</h2>
          ${section.hint ? `<p class="admin-muted">${escapeHtml(section.hint)}</p>` : ''}
        </div>
      </header>
      <div class="page-editor-grid">
        ${section.fields.map((field) => fieldControl(field, getValue(data, field.path) ?? field.default)).join('')}
      </div>
    </section>
  `;
}

export function pageMainHtml(kind, item) {
  const definition = PAGE_DEFS[kind];
  const data = item.data || {};
  if (!definition) {
    return '<p class="admin-empty">暂不支持编辑这个页面。</p>';
  }
  const sections = definition.sections
    .map((section) =>
      section.list ? listSectionHtml(kind, section, data) : fieldsSectionHtml(section, data),
    )
    .join('');
  return `
    <div class="page-editor">
      <div class="page-editor-intro">
        <p class="eyebrow">PAGE CONTENT</p>
        <h2>${escapeHtml(definition.label)}</h2>
        <p class="admin-muted">${escapeHtml(definition.description)} 保存草稿不会影响公开页面；发布后更新。</p>
      </div>
      ${sections}
    </div>
  `;
}

export function pageSettingsHtml(_kind, item, publicBaseUrl = '') {
  const definition = PAGE_DEFS[item.key] || PAGE_DEFS.about;
  const publicUrl = publicBaseUrl
    ? `${publicBaseUrl.replace(/\/$/, '')}${definition.viewPath}`
    : definition.viewPath;
  const updated = item.updated_at
    ? new Date(item.updated_at).toLocaleString('zh-CN', { hour12: false })
    : '—';
  const draftUpdated = item.draft_updated_at
    ? new Date(item.draft_updated_at).toLocaleString('zh-CN', { hour12: false })
    : '—';
  const hasDraft = Boolean(item.has_draft ?? item.draft_data);
  return `
    <section class="admin-side-card">
      <h2>页面</h2>
      <dl class="page-meta-list">
        <div><dt>页面</dt><dd>${escapeHtml(definition.label)}</dd></div>
        <div><dt>标识</dt><dd><code>${escapeHtml(item.key)}</code></dd></div>
        <div><dt>状态</dt><dd data-page-status>${hasDraft ? '有未发布草稿' : '已发布'}</dd></div>
        <div><dt>版本</dt><dd data-page-version>${escapeHtml(item.version ?? '—')}</dd></div>
        <div><dt>公开更新</dt><dd>${escapeHtml(updated)}</dd></div>
        <div><dt>草稿更新</dt><dd data-page-draft-time>${escapeHtml(draftUpdated)}</dd></div>
      </dl>
      <a class="btn btn-ghost btn-sm btn-block" href="${publicUrl}" target="_blank" rel="noopener">查看公开页面</a>
    </section>
    <section class="admin-side-card">
      <h2>编辑说明</h2>
      <p class="admin-muted">页面数据按区块保存，列表可以增删和排序；未知字段会保留，不会因为草稿保存而丢失。</p>
    </section>
  `;
}

export function readPageData(form, kind, baseData = {}) {
  const data = JSON.parse(JSON.stringify(baseData || {}));
  const definition = PAGE_DEFS[kind];
  if (!definition) {
    return data;
  }
  definition.sections.forEach((section) => {
    if (section.list) {
      const container = form.querySelector(`[data-page-list="${section.list.path}"]`);
      if (!container) {
        return;
      }
      const rows = Array.from(container.querySelectorAll(':scope > [data-page-list-item]'));
      let items;
      if (section.list.kind === 'string') {
        items = rows
          .map((row) => row.querySelector('[data-page-string]')?.value.trim() || '')
          .filter(Boolean);
      } else {
        items = rows
          .map((row) => {
            const item = {};
            (section.list.fields || []).forEach((field) => {
              const input = row.querySelector(`[data-page-item-field="${field.key}"]`);
              if (!input) {
                return;
              }
              item[field.key] =
                field.type === 'number' ? Number(input.value || 0) : input.value.trim();
            });
            return item;
          })
          .filter((item) =>
            (section.list.fields || []).some(
              (field) => field.type !== 'select' && String(item[field.key] ?? '').trim() !== '',
            ),
          );
      }
      setValue(data, section.list.path, items);
      return;
    }
    section.fields.forEach((field) => {
      const input = form.querySelector(`[data-page-field="${field.path}"]`);
      if (!input) {
        return;
      }
      let value = field.type === 'checkbox' ? input.checked : input.value.trim();
      if (field.type === 'number') {
        value = Number(value || 0);
      }
      setValue(data, field.path, value);
    });
  });
  return data;
}

export function renumberPageList(container) {
  if (!container) {
    return;
  }
  const rows = Array.from(container.querySelectorAll(':scope > [data-page-list-item]'));
  rows.forEach((row, index) => {
    const label = row.querySelector('[data-page-item-label]');
    if (label) {
      label.textContent = label.textContent.replace(/\d+$/, String(index + 1));
    }
  });
  const section = container.closest('[data-page-section]');
  const count = section?.querySelector('[data-page-list-count]');
  if (count) {
    count.textContent = String(rows.length);
  }
  const empty = section?.querySelector('[data-page-list-empty]');
  if (empty) {
    empty.hidden = rows.length > 0;
  }
}
