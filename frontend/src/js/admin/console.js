import { escapeHtml } from '../ui.js';
import {
  pageLabel,
  pageListRowHtml,
  pageMainHtml,
  pageSettingsHtml,
  readPageData,
  renumberPageList,
} from './page-editor.js';

const state = {
  csrf: '',
  admin: null,
  publicBaseUrl: '',
  bindToken: '',
  contentKind: 'works',
  editor: null,
  activeRichBlock: null,
  viewToken: 0,
  lastHash: '',
  bypassDirty: false,
};

let closeActiveModal = null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const CONTENT_LABELS = {
  works: { list: '作品', one: '作品' },
  news: { list: '消息', one: '消息' },
  team: { list: '团队', one: '成员' },
  pages: { list: '页面', one: '页面' },
};

const STATUS_LABELS = {
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
};

const ACCOUNT_STATUS_LABELS = {
  active: '启用',
  disabled: '禁用',
};

function statusLabel(value) {
  return STATUS_LABELS[value] || value || '—';
}

function showSection(name) {
  $('[data-admin-loading]').hidden = name !== 'loading';
  $('[data-admin-bind]').hidden = name !== 'bind';
  $('[data-admin-login]').hidden = name !== 'login';
  $('[data-admin-app]').hidden = name !== 'app';
}

function setStatus(selector, message, tone = '') {
  const node = $(selector);
  if (!node) {
    return;
  }
  node.textContent = message;
  if (tone) {
    node.dataset.tone = tone;
  } else {
    delete node.dataset.tone;
  }
}

function confirmDialog({
  eyebrow = 'CONFIRM',
  title = '确认操作',
  message = '',
  confirmLabel = '确定',
  cancelLabel = '取消',
} = {}) {
  const modal = $('[data-admin-modal]');
  if (!modal) {
    return Promise.resolve(window.confirm(message || title));
  }
  if (closeActiveModal) {
    closeActiveModal(false);
  }
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const titleNode = $('[data-modal-title]', modal);
    const messageNode = $('[data-modal-message]', modal);
    const confirmNode = $('[data-modal-confirm]', modal);
    const cancelNode = $('button[data-modal-cancel]', modal);
    let settled = false;

    const close = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      modal.hidden = true;
      document.body.classList.remove('admin-modal-open');
      document.removeEventListener('keydown', onKeydown);
      closeActiveModal = null;
      if (previousFocus instanceof HTMLElement) {
        previousFocus.focus();
      }
      resolve(result);
    };

    const onKeydown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(false);
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const focusable = Array.from(
        modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled])'),
      ).filter((node) => node.offsetParent !== null);
      if (!focusable.length) {
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    $('[data-modal-eyebrow]', modal).textContent = eyebrow;
    titleNode.textContent = title;
    messageNode.textContent = message;
    confirmNode.textContent = confirmLabel;
    cancelNode.textContent = cancelLabel;
    confirmNode.onclick = () => close(true);
    cancelNode.onclick = () => close(false);
    $('.admin-modal-backdrop', modal).onclick = () => close(false);
    document.addEventListener('keydown', onKeydown);
    closeActiveModal = close;
    modal.hidden = false;
    document.body.classList.add('admin-modal-open');
    requestAnimationFrame(() => cancelNode.focus());
  });
}

function formatTime(value) {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN');
}

function b64urlToBytes(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function bytesToB64url(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeCreationOptions(publicKey) {
  return {
    ...publicKey,
    challenge: b64urlToBytes(publicKey.challenge),
    user: { ...publicKey.user, id: b64urlToBytes(publicKey.user.id) },
    excludeCredentials: (publicKey.excludeCredentials || []).map((item) => ({
      ...item,
      id: b64urlToBytes(item.id),
    })),
  };
}

function decodeRequestOptions(publicKey) {
  const { allowCredentials, ...rest } = publicKey;
  const allowed = (allowCredentials || []).map((item) => ({
    ...item,
    id: b64urlToBytes(item.id),
  }));
  return {
    ...rest,
    challenge: b64urlToBytes(publicKey.challenge),
    ...(allowed.length ? { allowCredentials: allowed } : {}),
  };
}

function serializeRegistration(credential) {
  const response = credential.response;
  return {
    id: credential.id,
    rawId: bytesToB64url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bytesToB64url(response.clientDataJSON),
      attestationObject: bytesToB64url(response.attestationObject),
      transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
    },
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
  };
}

function serializeAssertion(credential) {
  const response = credential.response;
  return {
    id: credential.id,
    rawId: bytesToB64url(credential.rawId),
    type: credential.type,
    response: {
      authenticatorData: bytesToB64url(response.authenticatorData),
      clientDataJSON: bytesToB64url(response.clientDataJSON),
      signature: bytesToB64url(response.signature),
      userHandle: response.userHandle ? bytesToB64url(response.userHandle) : null,
    },
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
  };
}

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', ...headers },
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`/api/admin${path}`, options);
  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    // Keep null and fall through to the HTTP error.
  }
  if (!response.ok || !payload?.ok) {
    const apiError = payload?.error || {};
    const error = new Error(apiError.message || `请求失败（${response.status}）`);
    error.status = response.status;
    error.code = apiError.code || 'http_error';
    throw error;
  }
  return payload.data;
}

function mutate(path, method, body) {
  return request(path, {
    method,
    body,
    headers: { 'X-CSRF-Token': state.csrf },
  });
}

function parseBindToken() {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw.startsWith('bind=')) {
    return '';
  }
  let token;
  try {
    token = decodeURIComponent(raw.slice('bind='.length));
  } catch (error) {
    // 畸形百分号编码（如被截断的邀请链接）不应让管理台停在 loading。
    window.history.replaceState({}, '', window.location.pathname + window.location.search);
    return null;
  }
  window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
  return token;
}

async function bindPasskey(token) {
  if (!window.PublicKeyCredential) {
    throw new Error('当前浏览器不支持 WebAuthn，请使用最新版 Chrome / Safari / Edge。');
  }
  const label = $('#bind-label')?.value.trim() || '通行密钥';
  setStatus('[data-bind-status]', '正在准备绑定…');
  const optionsData = await request('/webauthn/register/options', {
    method: 'POST',
    body: { token, label },
  });
  let credential;
  try {
    credential = await navigator.credentials.create({
      publicKey: decodeCreationOptions(optionsData.publicKey),
    });
  } catch (error) {
    throw new Error(`绑定被取消或失败：${error.message || error.name}`);
  }
  if (!credential) {
    throw new Error('没有拿到通行密钥，请重试。');
  }
  await request('/webauthn/register/verify', {
    method: 'POST',
    body: {
      ceremony_id: optionsData.ceremony_id,
      credential: serializeRegistration(credential),
      label,
    },
  });
  await startApp();
}

async function loginPasskey() {
  if (!window.PublicKeyCredential) {
    throw new Error('当前浏览器不支持 WebAuthn，请使用最新版 Chrome / Safari / Edge。');
  }
  setStatus('[data-login-status]', '正在等待通行密钥…');
  const handle = new URLSearchParams(window.location.search).get('handle') || '';
  const optionsData = await request('/webauthn/login/options', {
    method: 'POST',
    body: handle ? { handle } : {},
  });
  let credential;
  try {
    credential = await navigator.credentials.get({
      publicKey: decodeRequestOptions(optionsData.publicKey),
    });
  } catch (error) {
    throw new Error(`登录被取消或失败：${error.message || error.name}`);
  }
  if (!credential) {
    throw new Error('没有拿到登录凭据，请重试。');
  }
  await request('/webauthn/login/verify', {
    method: 'POST',
    body: {
      ceremony_id: optionsData.ceremony_id,
      credential: serializeAssertion(credential),
    },
  });
  await startApp();
}

function canEditContent() {
  return ['owner', 'editor'].includes(state.admin?.role);
}

function setHeader(title, eyebrow) {
  $('[data-view-title]').textContent = title;
  $('[data-view-eyebrow]').textContent = eyebrow;
}

function setActiveNav(key) {
  $$('[data-nav]').forEach((link) => {
    if (link.dataset.nav === key) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

function routeParts() {
  return window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
}

function navigate(path) {
  if (window.location.hash === `#/${path}`) {
    renderRoute();
    return;
  }
  window.location.hash = `#/${path}`;
}

async function startApp() {
  const session = await request('/session');
  state.csrf = session.csrf_token;
  state.admin = session.admin;
  state.publicBaseUrl = session.public_base_url || '';
  $('[data-admin-identity]').textContent = `${session.admin.display_name} · ${session.admin.role}`;
  $$('[data-owner]').forEach((node) => {
    node.hidden = session.admin.role !== 'owner';
  });
  $$('[data-staff]').forEach((node) => {
    node.hidden = !['owner', 'editor'].includes(session.admin.role);
  });
  showSection('app');
  if (!window.location.hash || window.location.hash === '#') {
    window.history.replaceState({}, '', '#/overview');
  }
  state.lastHash = window.location.hash || '#/overview';
  await renderRoute();
}

async function logout() {
  try {
    await mutate('/logout', 'POST', {});
  } catch (error) {
    // Session may already be gone.
  }
  state.csrf = '';
  state.admin = null;
  state.editor = null;
  showSection('login');
  setStatus('[data-login-status]', '已退出登录。', 'ok');
}

async function renderRoute() {
  if (!state.admin) {
    return;
  }
  const parts = routeParts();
  const token = ++state.viewToken;
  const root = $('[data-view-root]');
  const isEditorRoute = parts[0] === 'content' && Boolean(parts[2]);
  if (!isEditorRoute) {
    state.editor = null;
  }
  document.body.dataset.editor = isEditorRoute ? 'true' : 'false';
  root.setAttribute('aria-busy', 'true');
  setStatus('[data-view-status]', '');
  try {
    if (parts[0] === 'content') {
      const kind = parts[1] || 'works';
      if (!CONTENT_LABELS[kind]) {
        navigate('overview');
        return;
      }
      state.contentKind = kind;
      if (parts[2] === 'new' && kind === 'pages') {
        navigate('content/pages');
        return;
      }
      if (parts[2] === 'new') {
        setActiveNav(`content-${kind}`);
        await renderEditor(kind, null);
      } else if (parts[2]) {
        setActiveNav(`content-${kind}`);
        await renderEditor(kind, parts[2]);
      } else {
        setActiveNav(`content-${kind}`);
        await renderContentList(kind);
      }
    } else if (parts[0] === 'messages') {
      setActiveNav('messages');
      if (parts[1]) {
        await renderMessageDetail(parts[1]);
      } else {
        await renderMessages();
      }
    } else if (parts[0] === 'admins') {
      setActiveNav('admins');
      if (parts[2] === 'credentials') {
        await renderCredentials(parts[1]);
      } else {
        await renderAdmins();
      }
    } else if (parts[0] === 'sessions') {
      setActiveNav('sessions');
      await renderSessions();
    } else if (parts[0] === 'audit') {
      setActiveNav('audit');
      await renderAudit();
    } else {
      setActiveNav('overview');
      await renderOverview();
    }
    if (token !== state.viewToken) {
      return;
    }
    root.setAttribute('aria-busy', 'false');
    state.lastHash = window.location.hash || '#/overview';
  } catch (error) {
    if (token !== state.viewToken) {
      return;
    }
    if (error.status === 401) {
      showSection('login');
      setStatus('[data-login-status]', '登录状态已失效，请重新登录。', 'error');
      return;
    }
    root.innerHTML = `<div class="admin-empty"><p>${escapeHtml(error.message)}</p></div>`;
    root.setAttribute('aria-busy', 'false');
  }
}

async function renderOverview() {
  setHeader('概览', 'OVERVIEW');
  const [works, news, team, pages] = await Promise.all([
    request('/works'),
    request('/news'),
    request('/team'),
    request('/pages'),
  ]);
  const sessions = await request('/sessions');
  const recentAudit = state.admin.role === 'owner' ? await request('/audit') : [];
  const recentSessions = sessions.slice(0, 5);
  $('[data-view-root]').innerHTML = `
    <div class="admin-stat-grid">
      ${[
        ['作品', works.length],
        ['消息', news.length],
        ['成员', team.length],
        ['页面', pages.length],
      ]
        .map(
          ([label, value]) => `
            <div class="admin-stat">
              <strong>${escapeHtml(value)}</strong>
              <span>${escapeHtml(label)}</span>
            </div>
          `,
        )
        .join('')}
    </div>

    <div class="admin-overview-grid">
      <section class="admin-card">
        <h2>快捷入口</h2>
        <div class="admin-quick-links">
          <a class="btn btn-primary btn-sm" href="#/content/works">管理作品</a>
          <a class="btn btn-secondary btn-sm" href="#/content/news">发布消息</a>
          <a class="btn btn-secondary btn-sm" href="#/content/team">维护团队</a>
          <a class="btn btn-secondary btn-sm" href="#/content/pages">编辑页面</a>
        </div>
      </section>

      <section class="admin-card">
        <h2>最近登录</h2>
        <ul class="admin-recent">
          ${recentSessions
            .map(
              (session) => `
                <li>
                  <span>${escapeHtml(formatTime(session.created_at))}</span>
                  <span>${escapeHtml(session.ip || '—')}</span>
                </li>
              `,
            )
            .join('') || '<li>暂无记录</li>'}
        </ul>
      </section>

      ${
        state.admin.role === 'owner'
          ? `
            <section class="admin-card">
              <h2>最近操作</h2>
              <ul class="admin-recent">
                ${recentAudit
                  .slice(0, 6)
                  .map(
                    (item) => `
                      <li>
                        <span>${escapeHtml(item.action)}</span>
                        <span>${escapeHtml(formatTime(item.created_at))}</span>
                      </li>
                    `,
                  )
                  .join('') || '<li>暂无记录</li>'}
              </ul>
            </section>
          `
          : ''
      }
    </div>
  `;
}

async function renderContentList(kind) {
  setHeader(`${CONTENT_LABELS[kind].list}管理`, 'CONTENT');
  const items = kind === 'pages' ? await request('/pages') : await request(`/${kind}`);
  const editable = canEditContent();
  const rows = items
    .map((item) => {
      const id = kind === 'pages' ? item.key : item.id;
      const title =
        kind === 'pages'
          ? pageLabel(item.key)
          : kind === 'team'
            ? item.name
            : item.title;
      const meta =
        kind === 'pages'
          ? `<span class="admin-badge" data-tone="${item.has_draft ? 'warn' : 'ok'}">${item.has_draft ? '有未发布草稿' : '已发布'}</span><span class="admin-muted">${escapeHtml(item.key)}</span>`
          : `<span class="admin-badge" data-tone="${item.status === 'published' ? 'ok' : 'muted'}">${escapeHtml(statusLabel(item.status || '—'))}</span>`;
      const updated = item.updated_at ? formatTime(item.updated_at) : '—';
      return `
        <article class="admin-list-row">
          <div class="admin-list-title">${escapeHtml(title)}</div>
          <div class="admin-list-meta">
            ${meta}
            <span>v${escapeHtml(item.version ?? '—')}</span>
            <span>${escapeHtml(updated)}</span>
          </div>
          <div class="admin-actions">
            ${
              editable
                ? `<a class="btn btn-secondary btn-sm" href="#/content/${kind}/${encodeURIComponent(id)}">编辑</a>`
                : ''
            }
            ${
              editable && kind !== 'pages'
                ? `<button class="btn btn-ghost btn-sm" type="button" data-content-delete="${escapeHtml(id)}" data-kind="${kind}" data-version="${escapeHtml(item.version)}">删除</button>`
                : ''
            }
          </div>
        </article>
      `;
    })
    .join('');

  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <h2>${escapeHtml(CONTENT_LABELS[kind].list)}</h2>
        ${
          editable && kind !== 'pages'
            ? `<a class="btn btn-primary btn-sm" href="#/content/${kind}/new">新建${escapeHtml(CONTENT_LABELS[kind].one)}</a>`
            : ''
        }
      </div>
      <div class="admin-list">${rows || '<p class="admin-empty">暂无内容。</p>'}</div>
    </section>
  `;
}

function field(label, name, value, { type = 'text', full = false } = {}) {
  return `
    <label class="${full ? 'full' : ''}">
      ${escapeHtml(label)}
      <input name="${name}" type="${type}" value="${escapeHtml(value ?? '')}" />
    </label>
  `;
}

function textareaField(label, name, value, full = true) {
  return `
    <label class="${full ? 'full' : ''}">
      ${escapeHtml(label)}
      <textarea name="${name}">${escapeHtml(value ?? '')}</textarea>
    </label>
  `;
}

function selectField(label, name, value, options) {
  return `
    <label>
      ${escapeHtml(label)}
      <select name="${name}">
        ${options
          .map(
            (option) =>
              `<option value="${escapeHtml(option)}" ${option === value ? 'selected' : ''}>${escapeHtml(option)}</option>`,
          )
          .join('')}
      </select>
    </label>
  `;
}

function checkboxField(label, name, checked) {
  return `
    <label>
      <span>${escapeHtml(label)}</span>
      <input name="${name}" type="checkbox" ${checked ? 'checked' : ''} />
    </label>
  `;
}

function formatToolbarHtml() {
  return `
    <div class="editor-format-toolbar" data-format-toolbar aria-label="正文格式工具">
      <select data-format-style="fontFamily" aria-label="字体">
        <option value="">字体</option>
        <option value="Archivo, sans-serif">Archivo</option>
        <option value="PingFang SC, sans-serif">苹方</option>
        <option value="Noto Serif SC, serif">思源宋体</option>
        <option value="Georgia, serif">Georgia</option>
        <option value="ui-monospace, monospace">等宽</option>
      </select>
      <select data-format-style="fontSize" aria-label="字号">
        <option value="">字号</option>
        <option value="14px">小</option>
        <option value="16px">正文</option>
        <option value="18px">大</option>
        <option value="20px">更大</option>
        <option value="24px">标题</option>
        <option value="28px">大标题</option>
      </select>
      <select data-format-style="lineHeight" aria-label="行距">
        <option value="">行距</option>
        <option value="1.4">紧凑 1.4</option>
        <option value="1.6">标准 1.6</option>
        <option value="1.8">宽松 1.8</option>
        <option value="2">双倍 2.0</option>
        <option value="2.2">超宽 2.2</option>
      </select>
      <span class="editor-format-divider" aria-hidden="true"></span>
      <button type="button" data-format-command="bold" title="加粗"><strong>B</strong></button>
      <button type="button" data-format-command="italic" title="斜体"><em>I</em></button>
      <button type="button" data-format-command="underline" title="下划线"><u>U</u></button>
      <button type="button" data-format-command="strikeThrough" title="删除线"><s>S</s></button>
      <span class="editor-format-divider" aria-hidden="true"></span>
      <button type="button" data-format-command="insertUnorderedList" title="无序列表">• 列表</button>
      <button type="button" data-format-command="insertOrderedList" title="有序列表">1. 编号</button>
      <span class="editor-format-divider" aria-hidden="true"></span>
      <button type="button" data-format-command="justifyLeft" title="左对齐">左</button>
      <button type="button" data-format-command="justifyCenter" title="居中">中</button>
      <button type="button" data-format-command="justifyRight" title="右对齐">右</button>
      <span class="editor-format-divider" aria-hidden="true"></span>
      <button type="button" data-format-command="removeFormat" title="清除格式">清除格式</button>
    </div>
  `;
}

function blockHtml(block) {
  if (block.html) {
    return block.html;
  }
  const paragraphs = (block.paragraphs || [])
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join('');
  const bullets = block.bullets?.length
    ? `<ul>${block.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '';
  return paragraphs + bullets;
}

function renderBodyBlocks() {
  const container = $('[data-body-blocks]');
  if (!container || !state.editor) {
    return;
  }
  const blocks = state.editor.body || [];
  container.innerHTML =
    blocks
      .map(
        (block, index) => `
          <article class="editor-block" id="editor-block-${index}">
            <div class="editor-block-head">
              <strong>小节 ${index + 1}</strong>
              <div class="editor-block-tools">
                <button type="button" data-body-up="${index}" ${index === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" data-body-down="${index}" ${index === blocks.length - 1 ? 'disabled' : ''}>↓</button>
                <button type="button" data-body-remove="${index}">删除</button>
              </div>
            </div>
            <label>
              小节标题
              <input data-body-index="${index}" data-body-field="heading" value="${escapeHtml(block.heading || '')}" />
            </label>
            <div
              class="editor-rich"
              contenteditable="true"
              role="textbox"
              aria-label="小节 ${index + 1} 正文"
              aria-multiline="true"
              data-body-index="${index}"
              data-body-field="html"
              data-placeholder="在这里写正文，可使用上方工具栏设置字体、字号、行距和列表…"
            >${blockHtml(block)}</div>
          </article>
        `,
      )
      .join('') || '<p class="admin-empty">还没有正文小节，点击「添加小节」开始写。</p>';
  renderOutline();
  state.activeRichBlock = null;
  updateEditorStats();
}

function renderOutline() {
  const target = $('[data-outline]');
  if (!target || !state.editor) {
    return;
  }
  const blocks = state.editor.body || [];
  target.innerHTML =
    blocks
      .map(
        (block, index) => `
          <button type="button" class="editor-outline-item" data-outline-index="${index}">
            ${escapeHtml(block.heading || `小节 ${index + 1}`)}
          </button>
        `,
      )
      .join('') || '<p class="admin-muted">还没有小节</p>';
  const count = $('[data-outline-count]');
  if (count) {
    count.textContent = String(blocks.length);
  }
}

function updateEditorStats() {
  if (!state.editor) {
    return;
  }
  const values = [];
  const form = $('[data-editor-form]');
  if (form) {
    values.push(form.elements.title?.value || form.elements.name?.value || '');
    values.push(form.elements.summary?.value || form.elements.bio?.value || '');
  }
  (state.editor.body || []).forEach((block) => {
    values.push(block.heading || '');
    if (block.html) {
      const holder = document.createElement('div');
      holder.innerHTML = block.html;
      values.push(holder.textContent || '');
    } else {
      values.push(...(block.paragraphs || []));
      values.push(...(block.bullets || []));
    }
  });
  if (state.editor.kind === 'pages') {
    const form = $('[data-editor-form]');
    if (form) {
      values.push(...Array.from(form.querySelectorAll('input, textarea')).map((input) => input.value));
    }
  }
  const total = values.join('').replace(/\s/g, '').length;
  $$('[data-editor-stats]').forEach((node) => {
    node.textContent = String(total);
  });
}

function markEditorDirty() {
  if (!state.editor) {
    return;
  }
  state.editor.dirty = true;
  $$('[data-editor-state]').forEach((node) => {
    node.textContent = '有未保存更改';
  });
}

function editorFields(kind, item) {
  if (kind === 'works') {
    return `
      <div class="admin-editor-fields">
        ${field('slug', 'slug', item.slug)}
        ${field('年份', 'year', item.year)}
      </div>
    `;
  }
  if (kind === 'news') {
    return `
      <div class="admin-editor-fields">
        ${field('slug', 'slug', item.slug)}
        ${field('日期', 'date', item.date || new Date().toISOString().slice(0, 10), { type: 'date' })}
        ${field('分类', 'category', item.category)}
        ${field('图片路径', 'image', item.image || '')}
        ${field('图片 alt', 'image_alt', item.image_alt || '')}
        ${field('图片说明', 'image_caption', item.image_caption || '')}
      </div>
    `;
  }
  if (kind === 'team') {
    return `
      <div class="admin-editor-fields">
        ${field('slug', 'slug', item.slug)}
        ${field('角色', 'role', item.role)}
        ${field('年级 / 单位', 'grade', item.grade)}
        ${field('缩写', 'initials', item.initials)}
      </div>
    `;
  }
  return '';
}

function publishFields(kind, item) {
  const statusOptions = Object.entries(STATUS_LABELS)
    .map(
      ([value, label]) =>
        `<option value="${value}" ${value === (item.status || 'draft') ? 'selected' : ''}>${label}</option>`,
    )
    .join('');
  return `
    <label>
      状态
      <select name="status">${statusOptions}</select>
    </label>
    ${field('排序', 'sort_order', item.sort_order ?? 0, { type: 'number' })}
  `;
}

function settingsFields(kind, item) {
  const accent = field('强调色', 'accent', item.accent || 'pink');
  if (kind === 'works') {
    return `
      ${checkboxField('精选', 'featured', Boolean(item.featured))}
      ${accent}
      ${field('封面类型', 'cover', item.cover || 'grid')}
      ${field('标签（逗号分隔）', 'tags', (item.tags || []).join(', '))}
      ${textareaField('结果（每行一条）', 'results', (item.results || []).join('\n'))}
      ${textareaField(
        'meta（每行 标签: 内容）',
        'meta',
        (item.meta || []).map((entry) => `${entry.label}: ${entry.value}`).join('\n'),
      )}
    `;
  }
  if (kind === 'news') {
    return `
      ${checkboxField('精选', 'featured', Boolean(item.featured))}
      ${accent}
    `;
  }
  if (kind === 'team') {
    return `
      ${accent}
      ${field('技能（逗号分隔）', 'skills', (item.skills || []).join(', '))}
      ${field('项目 slug（逗号分隔）', 'project_slugs', (item.project_slugs || []).join(', '))}
    `;
  }
  return '';
}

async function renderEditor(kind, rawId) {
  if (!canEditContent()) {
    navigate(`content/${kind}`);
    return;
  }
  if (kind === 'pages' && !rawId) {
    navigate('content/pages');
    return;
  }
  const isNew = rawId === null;
  const loadedItem = isNew
    ? {}
    : kind === 'pages'
      ? await request(`/pages/${encodeURIComponent(rawId)}`)
      : await request(`/${kind}/${encodeURIComponent(rawId)}`);
  const item =
    kind === 'pages' && loadedItem.draft_data
      ? { ...loadedItem, data: loadedItem.draft_data }
      : loadedItem;
  const label = CONTENT_LABELS[kind];
  setHeader(isNew ? `新建${label.one}` : `编辑${label.one}`, 'EDITOR');
  state.editor = {
    kind,
    item,
    isNew,
    body: JSON.parse(JSON.stringify(item.body || [])),
  };

  const title = kind === 'team' ? item.name || '' : item.title || '';
  const summary = kind === 'team' ? item.bio || '' : item.summary || '';
  const titleName = kind === 'team' ? 'name' : 'title';
  const summaryName = kind === 'team' ? 'bio' : 'summary';
  const isPage = kind === 'pages';
  const hasBody = kind === 'works' || kind === 'news';
  const canPreview = kind === 'works' || kind === 'news' || kind === 'team';
  const hasPageDraft = isPage && Boolean(item.has_draft ?? item.draft_data);

  const main = isPage
    ? pageMainHtml(item.key, item)
    : `
      <input
        class="editor-title"
        name="${titleName}"
        value="${escapeHtml(title)}"
        placeholder="${kind === 'team' ? '成员姓名' : '标题'}"
        aria-label="${kind === 'team' ? '成员姓名' : '标题'}"
      />
      <textarea
        class="editor-summary"
        name="${summaryName}"
        placeholder="${kind === 'team' ? '成员简介' : '摘要，会显示在列表与卡片上'}"
        aria-label="摘要"
      >${escapeHtml(summary)}</textarea>
      ${editorFields(kind, item)}
      ${
        kind === 'works' || kind === 'news'
          ? `
            <section class="admin-body-section">
              <div class="admin-list-head">
                <h2>正文</h2>
                <button class="btn btn-secondary btn-sm" type="button" data-body-add>添加小节</button>
              </div>
              <div data-body-blocks></div>
            </section>
          `
          : ''
      }
    `;

  const backHref = `#/content/${kind}`;
  const saveButtons = isPage
    ? `
      <button class="btn btn-ghost btn-sm" type="button" data-page-preview>预览草稿</button>
      <button class="btn btn-ghost btn-sm" type="button" data-page-discard-draft ${hasPageDraft ? '' : 'hidden'}>丢弃草稿</button>
      <button class="btn btn-secondary btn-sm" type="button" data-page-save-draft>保存草稿</button>
      <button class="btn btn-primary btn-sm" type="button" data-page-publish>发布</button>
    `
    : `
      <button class="btn btn-secondary btn-sm" type="button" data-save-status="draft">保存草稿</button>
      <button class="btn btn-primary btn-sm" type="button" data-save-status="published">发布</button>
    `;

  $('[data-view-root]').innerHTML = `
    <form id="editor-form" data-editor-form data-kind="${kind}" data-version="${escapeHtml(item.version ?? 1)}">
      <div class="editor-shell ${hasBody ? 'has-format-toolbar' : ''}">
        <header class="editor-toolbar">
          <div class="editor-toolbar-row">
            <div class="editor-toolbar-left">
              <a class="btn btn-ghost btn-sm" href="${backHref}">← 返回</a>
              <div class="editor-toolbar-title">
                <strong>${isNew ? '新建' : '编辑'}${escapeHtml(label.one)}</strong>
                <small data-editor-state>已载入</small>
              </div>
            </div>
            <div class="editor-toolbar-actions">
              ${canPreview ? '<button class="btn btn-ghost btn-sm" type="button" data-web-preview>保存并预览</button>' : ''}
              ${saveButtons}
            </div>
          </div>
          ${hasBody ? formatToolbarHtml() : ''}
        </header>

        <div class="editor-workspace ${hasBody ? '' : 'admin-editor-no-outline'}">
          ${
            hasBody
              ? `
                <aside class="editor-outline">
                  <div class="editor-outline-head"><strong>目录</strong><span data-outline-count>0</span></div>
                  <nav data-outline aria-label="正文目录"></nav>
                </aside>
              `
              : ''
          }

          <div class="editor-canvas">${main}</div>

          <aside class="editor-settings">
            ${
              isPage
                ? pageSettingsHtml(item.key, item, state.publicBaseUrl)
                : `
                  <section class="admin-side-card">
                    <h2>发布</h2>
                    ${publishFields(kind, item)}
                  </section>
                  <section class="admin-side-card">
                    <h2>内容设置</h2>
                    ${settingsFields(kind, item)}
                  </section>
                  ${
                    isNew
                      ? ''
                      : `
                        <section class="admin-side-card danger">
                          <h2>危险操作</h2>
                          <button class="btn btn-secondary btn-sm" type="button" data-editor-delete>删除${escapeHtml(label.one)}</button>
                        </section>
                      `
                  }
                `
            }
          </aside>
        </div>

        <footer class="editor-bottom-bar">
          <div class="editor-stats"><span data-editor-stats>0</span> 字 · <span data-editor-state>已载入</span></div>
          <div class="editor-bottom-actions">
            <a class="btn btn-ghost btn-sm" href="${backHref}">返回列表</a>
            ${saveButtons}
          </div>
        </footer>
      </div>
    </form>
  `;
  renderBodyBlocks();
  renderOutline();
  updateEditorStats();
}

function readForm(form) {
  const value = (name) => form.elements[name]?.value.trim() ?? '';
  const number = (name) => Number(value(name) || 0);
  const list = (name) =>
    value(name)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  const lines = (name) =>
    value(name)
      .split('\n')
      .map((item) => item.trim())
      .filter(Boolean);
  const json = (name) => {
    try {
      return JSON.parse(value(name));
    } catch (error) {
      throw new Error(`${name} JSON 格式错误`);
    }
  };
  const kind = state.editor.kind;
  const body = state.editor.body || [];

  if (kind === 'works') {
    const meta = lines('meta').map((line) => {
      const index = line.indexOf(':');
      return index < 0
        ? { label: line, value: '' }
        : { label: line.slice(0, index).trim(), value: line.slice(index + 1).trim() };
    });
    return {
      slug: value('slug'),
      title: value('title'),
      summary: value('summary'),
      year: value('year'),
      featured: Boolean(form.elements.featured?.checked),
      cover: value('cover') || 'grid',
      accent: value('accent') || 'pink',
      status: value('status') || 'draft',
      sort_order: number('sort_order'),
      tags: list('tags'),
      body,
      meta,
      results: lines('results'),
    };
  }
  if (kind === 'news') {
    return {
      slug: value('slug'),
      title: value('title'),
      date: value('date'),
      category: value('category'),
      summary: value('summary'),
      featured: Boolean(form.elements.featured?.checked),
      accent: value('accent') || 'pink',
      status: value('status') || 'draft',
      sort_order: number('sort_order'),
      image: value('image'),
      image_alt: value('image_alt'),
      image_caption: value('image_caption'),
      body,
    };
  }
  if (kind === 'team') {
    return {
      slug: value('slug'),
      name: value('name'),
      role: value('role'),
      grade: value('grade'),
      initials: value('initials'),
      accent: value('accent') || 'pink',
      status: value('status') || 'draft',
      sort_order: number('sort_order'),
      bio: value('bio'),
      skills: list('skills'),
      project_slugs: list('project_slugs'),
    };
  }
  return {
    key: state.editor.item.key,
    version: state.editor.item.version,
    data: readPageData(form, state.editor.item.key, state.editor.item.data || {}),
  };
}

async function saveEditor(statusOverride = '', { stay = false, pageAction = 'draft' } = {}) {
  const form = $('[data-editor-form]');
  if (!form || !state.editor) {
    return null;
  }
  const kind = state.editor.kind;
  try {
    const payload = readForm(form);
    if (statusOverride) {
      payload.status = statusOverride;
    }
    if (kind === 'pages') {
      payload.action = pageAction;
    }
    const isEdit = !state.editor.isNew;
    if (isEdit) {
      payload.version = state.editor.item.version;
    }
    let path = `/${kind}`;
    if (kind === 'pages') {
      path = `/pages/${encodeURIComponent(payload.key)}`;
    } else if (isEdit) {
      path = `/${kind}/${state.editor.item.id}`;
    }
    const saved = await mutate(path, isEdit ? 'PUT' : 'POST', payload);
    if (stay) {
      const effectiveData = kind === 'pages' ? saved.draft_data ?? saved.data : saved;
      state.editor.item = { ...state.editor.item, ...saved, data: effectiveData };
      state.editor.isNew = false;
      state.editor.dirty = false;
      form.dataset.version = String(saved.version ?? 1);
      $$('[data-editor-state]').forEach((node) => {
        node.textContent = '已保存';
      });
      $$('[data-page-version]').forEach((node) => {
        node.textContent = String(saved.version ?? '—');
      });
      if (kind === 'pages') {
        $$('[data-page-status]').forEach((node) => {
          node.textContent = saved.has_draft ? '有未发布草稿' : '已发布';
        });
        $$('[data-page-draft-time]').forEach((node) => {
          node.textContent = saved.draft_updated_at
            ? formatTime(saved.draft_updated_at)
            : '—';
        });
        $$('[data-page-discard-draft]').forEach((node) => {
          node.hidden = !saved.has_draft;
        });
      }
      return saved;
    }
    state.editor.dirty = false;
    navigate(`content/${kind}`);
    return saved;
  } catch (error) {
    setStatus('[data-view-status]', error.message, 'error');
    return null;
  }
}

async function discardDraft() {
  if (!state.editor || state.editor.kind !== 'pages') {
    return;
  }
  const confirmed = await confirmDialog({
    eyebrow: 'DISCARD DRAFT',
    title: '丢弃页面草稿？',
    message: '草稿会被清除，公开页面保持不变。这个操作不会影响已发布的内容。',
    confirmLabel: '丢弃草稿',
    cancelLabel: '保留草稿',
  });
  if (!confirmed) {
    return;
  }
  try {
    await mutate(`/pages/${encodeURIComponent(state.editor.item.key)}/draft`, 'DELETE', {
      version: state.editor.item.version,
    });
    await renderRoute();
    setStatus('[data-view-status]', '页面草稿已丢弃，已恢复为公开版本。', 'ok');
  } catch (error) {
    setStatus('[data-view-status]', error.message, 'error');
  }
}

async function previewPage() {
  if (!state.editor) {
    return;
  }
  const isPage = state.editor.kind === 'pages';
  const popup = window.open('about:blank', '_blank');
  const saved = await saveEditor('', { stay: true, pageAction: 'draft' });
  if (!saved) {
    popup?.close();
    return;
  }
  try {
    const payload = isPage
      ? { kind: 'pages', key: state.editor.item.key }
      : { kind: state.editor.kind, id: state.editor.item.id };
    const result = await mutate('/preview-token', 'POST', payload);
    if (popup) {
      popup.location.replace(result.url);
    } else {
      setStatus('[data-view-status]', `预览链接：${result.url}`, 'ok');
    }
  } catch (error) {
    popup?.close();
    setStatus('[data-view-status]', error.message, 'error');
  }
}

async function deleteEditor() {
  if (!state.editor || state.editor.isNew) {
    return;
  }
  const confirmed = await confirmDialog({
    eyebrow: 'DELETE CONTENT',
    title: '删除这条内容？',
    message: '删除后公开页将不再显示这条内容，操作不可撤销。',
    confirmLabel: '删除',
  });
  if (!confirmed) {
    return;
  }
  try {
    await mutate(`/${state.editor.kind}/${state.editor.item.id}`, 'DELETE', {
      version: state.editor.item.version,
    });
    state.editor.dirty = false;
    navigate(`content/${state.editor.kind}`);
  } catch (error) {
    setStatus('[data-view-status]', error.message, 'error');
  }
}

async function renderAdmins() {
  if (state.admin.role !== 'owner') {
    navigate('overview');
    return;
  }
  setHeader('管理员', 'ADMINS');
  const admins = await request('/admins');
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <h2>管理员</h2>
        <span class="admin-muted">新管理员请先通过 sudo ites admin invite 创建</span>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>账号</th><th>角色</th><th>状态</th><th>密钥</th><th>最近登录</th><th>操作</th></tr></thead>
          <tbody>
            ${admins
              .map(
                (item) => `
                  <tr>
                    <td>${escapeHtml(item.display_name)}<br /><span class="admin-muted">${escapeHtml(item.handle)}</span></td>
                    <td>${escapeHtml(item.role)}</td>
                    <td><span class="admin-badge" data-tone="${item.status === 'active' ? 'ok' : 'muted'}">${escapeHtml(ACCOUNT_STATUS_LABELS[item.status] || item.status)}</span></td>
                    <td>${escapeHtml(item.keys)}</td>
                    <td>${escapeHtml(item.last_login_at ? formatTime(item.last_login_at) : '—')}</td>
                    <td>
                      <a class="btn btn-ghost btn-sm" href="#/admins/${encodeURIComponent(item.id)}/credentials">通行密钥</a>
                      <button class="btn btn-ghost btn-sm" type="button" data-invite-admin="${escapeHtml(item.id)}">生成绑定链接</button>
                    </td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

async function renderSessions() {
  setHeader('登录会话', 'SESSIONS');
  const sessions = await request('/sessions');
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head"><h2>我的会话</h2></div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>时间</th><th>IP</th><th>来源</th><th>操作</th></tr></thead>
          <tbody>
            ${sessions
              .map(
                (item) => `
                  <tr>
                    <td>${escapeHtml(formatTime(item.created_at))}</td>
                    <td>${escapeHtml(item.ip || '—')}</td>
                    <td>${escapeHtml(item.user_agent || '—')}</td>
                    <td>
                      ${
                        item.revoked
                          ? '<span class="admin-badge" data-tone="muted">已吊销</span>'
                          : item.current
                            ? '<span class="admin-badge" data-tone="warn">当前</span>'
                            : `<button class="btn btn-ghost btn-sm" type="button" data-revoke-session="${escapeHtml(item.id)}">吊销</button>`
                      }
                    </td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

async function renderAudit() {
  if (state.admin.role !== 'owner') {
    navigate('overview');
    return;
  }
  setHeader('审计日志', 'AUDIT');
  const items = await request('/audit');
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head"><h2>最近 100 条</h2></div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>IP</th></tr></thead>
          <tbody>
            ${items
              .map(
                (item) => `
                  <tr>
                    <td>${escapeHtml(formatTime(item.created_at))}</td>
                    <td>${escapeHtml(item.actor || '—')}</td>
                    <td>${escapeHtml(item.action)}</td>
                    <td>${escapeHtml(item.entity || '')}${item.entity_id ? ` / ${escapeHtml(item.entity_id)}` : ''}</td>
                    <td>${escapeHtml(item.ip || '—')}</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

async function renderMessages() {
  setHeader('留言', 'MESSAGES');
  const data = await request('/messages?page=1&page_size=50');
  const rows = data.items
    .map(
      (item) => `
        <article class="admin-list-row">
          <div class="admin-list-title">
            ${item.read_at ? '' : '<span class="admin-badge" data-tone="warn">未读</span> '}
            ${escapeHtml(item.subject)}
          </div>
          <div class="admin-list-meta">
            <span>${escapeHtml(item.name)} · ${escapeHtml(item.email)}</span>
            <span>${escapeHtml(formatTime(item.created_at))}</span>
            ${item.archived_at ? '<span>已归档</span>' : ''}
          </div>
          <p class="admin-muted">${escapeHtml(item.excerpt)}</p>
          <div class="admin-actions">
            <a class="btn btn-secondary btn-sm" href="#/messages/${item.id}">查看</a>
          </div>
        </article>
      `,
    )
    .join('');
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <h2>联系留言</h2>
        <span class="admin-muted">共 ${data.total} 条 · 未读 ${data.unread} 条</span>
      </div>
      <div class="admin-list">${rows || '<p class="admin-empty">暂无留言。</p>'}</div>
    </section>
  `;
}

async function renderMessageDetail(messageId) {
  setHeader('留言详情', 'MESSAGES');
  const item = await request(`/messages/${encodeURIComponent(messageId)}`);
  const status = item.archived_at ? '已归档' : item.read_at ? '已读' : '未读';
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <h2>${escapeHtml(item.subject)}</h2>
        <a class="btn btn-ghost btn-sm" href="#/messages">返回列表</a>
      </div>
      <dl class="page-meta-list">
        <div><dt>来自</dt><dd>${escapeHtml(item.name)} &lt;${escapeHtml(item.email)}&gt;</dd></div>
        <div><dt>时间</dt><dd>${escapeHtml(formatTime(item.created_at))}</dd></div>
        <div><dt>状态</dt><dd>${status}</dd></div>
      </dl>
      <div class="admin-message-body">${escapeHtml(item.message)}</div>
      <div class="admin-actions">
        ${item.read_at ? '' : '<button class="btn btn-secondary btn-sm" type="button" data-message-read>标记已读</button>'}
        <button class="btn btn-ghost btn-sm" type="button" data-message-archive="${item.archived_at ? 'false' : 'true'}">${item.archived_at ? '取消归档' : '归档'}</button>
      </div>
    </section>
  `;
}

async function renderCredentials(adminId) {
  if (state.admin.role !== 'owner') {
    navigate('overview');
    return;
  }
  setHeader('通行密钥', 'ADMINS');
  const data = await request(`/admins/${encodeURIComponent(adminId)}/credentials`);
  const rows = data.items
    .map(
      (item) => `
        <article class="admin-list-row">
          <div class="admin-list-title">${escapeHtml(item.label || '未命名密钥')}</div>
          <div class="admin-list-meta">
            <span>${escapeHtml(item.id)}</span>
            <span>创建 ${escapeHtml(formatTime(item.created_at))}</span>
            <span>最后使用 ${escapeHtml(item.last_used_at ? formatTime(item.last_used_at) : '—')}</span>
            <span>${escapeHtml((item.transports || []).join(',') || '—')}</span>
          </div>
          <div class="admin-actions">
            <button class="btn btn-secondary btn-sm" type="button" data-revoke-credential="${escapeHtml(item.id)}">吊销</button>
          </div>
        </article>
      `,
    )
    .join('');
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <h2>${escapeHtml(data.admin.display_name)} 的通行密钥</h2>
        <a class="btn btn-ghost btn-sm" href="#/admins">返回管理员</a>
      </div>
      <p class="admin-muted">吊销后该密钥立即无法登录；禁用管理员时也可以选择吊销全部密钥。</p>
      <div class="admin-list">${rows || '<p class="admin-empty">还没有通行密钥。</p>'}</div>
    </section>
  `;
}

async function handleViewClick(event) {
  const formatButton = event.target.closest('[data-format-command]');
  if (formatButton) {
    runFormatCommand(formatButton.dataset.formatCommand);
    return;
  }

  const outline = event.target.closest('[data-outline-index]');
  if (outline) {
    document
      .getElementById(`editor-block-${outline.dataset.outlineIndex}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  const savePageDraft = event.target.closest('[data-page-save-draft]');
  if (savePageDraft) {
    await saveEditor('', { stay: true, pageAction: 'draft' });
    return;
  }

  const publishPage = event.target.closest('[data-page-publish]');
  if (publishPage) {
    await saveEditor('', { stay: true, pageAction: 'publish' });
    return;
  }

  const discardPageDraft = event.target.closest('[data-page-discard-draft]');
  if (discardPageDraft) {
    await discardDraft();
    return;
  }

  if (event.target.closest('[data-page-preview]')) {
    await previewPage();
    return;
  }

  const deleteButton = event.target.closest('[data-content-delete]');
  if (deleteButton) {
    const confirmed = await confirmDialog({
      eyebrow: 'DELETE CONTENT',
      title: '删除这条内容？',
      message: '删除后公开页将不再显示这条内容，操作不可撤销。',
      confirmLabel: '删除',
    });
    if (!confirmed) {
      return;
    }
    try {
      await mutate(
        `/${deleteButton.dataset.kind}/${deleteButton.dataset.contentDelete}`,
        'DELETE',
        { version: Number(deleteButton.dataset.version) },
      );
      await renderRoute();
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const saveButton = event.target.closest('[data-save-status]');
  if (saveButton) {
    await saveEditor(saveButton.dataset.saveStatus);
    return;
  }

  if (event.target.closest('[data-web-preview]')) {
    await previewPage();
    return;
  }

  const addBody = event.target.closest('[data-body-add]');
  if (addBody && state.editor) {
    state.editor.body.push({ heading: '', paragraphs: [], bullets: [] });
    markEditorDirty();
    renderBodyBlocks();
    return;
  }

  const removeBody = event.target.closest('[data-body-remove]');
  if (removeBody && state.editor) {
    state.editor.body.splice(Number(removeBody.dataset.bodyRemove), 1);
    markEditorDirty();
    renderBodyBlocks();
    return;
  }

  const upBody = event.target.closest('[data-body-up]');
  if (upBody && state.editor) {
    const index = Number(upBody.dataset.bodyUp);
    if (index > 0) {
      [state.editor.body[index - 1], state.editor.body[index]] = [
        state.editor.body[index],
        state.editor.body[index - 1],
      ];
      markEditorDirty();
      renderBodyBlocks();
    }
    return;
  }

  const downBody = event.target.closest('[data-body-down]');
  if (downBody && state.editor) {
    const index = Number(downBody.dataset.bodyDown);
    if (index < state.editor.body.length - 1) {
      [state.editor.body[index + 1], state.editor.body[index]] = [
        state.editor.body[index],
        state.editor.body[index + 1],
      ];
      markEditorDirty();
      renderBodyBlocks();
    }
    return;
  }

  if (state.editor?.kind === 'pages') {
    const addPageItem = event.target.closest('[data-page-add]');
    if (addPageItem) {
      const container = addPageItem
        .closest('[data-page-section]')
        ?.querySelector('[data-page-list]');
      if (container) {
        const index = container.querySelectorAll(':scope > [data-page-list-item]').length;
        container.insertAdjacentHTML(
          'beforeend',
          pageListRowHtml(state.editor.item.key, addPageItem.dataset.pageAdd, '', index),
        );
        renumberPageList(container);
        markEditorDirty();
        updateEditorStats();
      }
      return;
    }

    const pageRow = event.target.closest('[data-page-list-item]');
    if (pageRow) {
      const container = pageRow.parentElement;
      if (event.target.closest('[data-page-remove]')) {
        pageRow.remove();
      } else if (event.target.closest('[data-page-up]') && pageRow.previousElementSibling) {
        container.insertBefore(pageRow, pageRow.previousElementSibling);
      } else if (event.target.closest('[data-page-down]') && pageRow.nextElementSibling) {
        container.insertBefore(pageRow.nextElementSibling, pageRow);
      } else {
        return;
      }
      renumberPageList(container);
      markEditorDirty();
      updateEditorStats();
      return;
    }
  }

  if (event.target.closest('[data-editor-delete]')) {
    await deleteEditor();
    return;
  }

  const markRead = event.target.closest('[data-message-read]');
  if (markRead) {
    try {
      await mutate(`/messages/${encodeURIComponent(window.location.hash.split('/').pop())}`, 'PATCH', {
        read: true,
      });
      await renderRoute();
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const archive = event.target.closest('[data-message-archive]');
  if (archive) {
    try {
      await mutate(`/messages/${encodeURIComponent(window.location.hash.split('/').pop())}`, 'PATCH', {
        archived: archive.dataset.messageArchive === 'true',
      });
      await renderRoute();
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const revokeCredential = event.target.closest('[data-revoke-credential]');
  if (revokeCredential) {
    const confirmed = await confirmDialog({
      eyebrow: 'REVOKE PASSKEY',
      title: '吊销这把通行密钥？',
      message: '吊销后该设备将无法再登录管理台，此操作不可撤销。',
      confirmLabel: '吊销',
    });
    if (!confirmed) {
      return;
    }
    try {
      await mutate(`/credentials/${encodeURIComponent(revokeCredential.dataset.revokeCredential)}`, 'DELETE');
      await renderRoute();
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const invite = event.target.closest('[data-invite-admin]');
  if (invite) {
    try {
      const result = await mutate('/invites', 'POST', { admin_id: invite.dataset.inviteAdmin });
      setStatus('[data-view-status]', `绑定链接（10 分钟内有效）：${result.url}`, 'ok');
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const revoke = event.target.closest('[data-revoke-session]');
  if (revoke) {
    const confirmed = await confirmDialog({
      eyebrow: 'REVOKE SESSION',
      title: '吊销这个登录会话？',
      message: '吊销后该会话需要重新使用通行密钥登录。',
      confirmLabel: '吊销',
    });
    if (!confirmed) {
      return;
    }
    try {
      await mutate(`/sessions/${encodeURIComponent(revoke.dataset.revokeSession)}`, 'DELETE');
      await renderRoute();
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
  }
}

function activeRichBlock() {
  const selection = window.getSelection();
  if (selection?.anchorNode) {
    const node = selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement;
    const block = node?.closest?.('.editor-rich');
    if (block) {
      return block;
    }
  }
  return state.activeRichBlock?.isConnected ? state.activeRichBlock : null;
}

function syncRichBlock(block) {
  if (!state.editor || !block) {
    return;
  }
  const index = Number(block.dataset.bodyIndex);
  const item = state.editor.body[index];
  if (!item) {
    return;
  }
  item.html = block.innerHTML;
  const holder = document.createElement('div');
  holder.innerHTML = block.innerHTML;
  item.paragraphs = [...holder.querySelectorAll('p')]
    .map((paragraph) => paragraph.textContent.trim())
    .filter(Boolean);
  item.bullets = [...holder.querySelectorAll('li')]
    .map((listItem) => listItem.textContent.trim())
    .filter(Boolean);
  markEditorDirty();
  updateEditorStats();
}

function applyInlineStyle(property, value) {
  const block = activeRichBlock();
  if (!block || !value) {
    setStatus('[data-view-status]', '先点一下正文，再设置字体或行距。', 'error');
    return;
  }
  const selection = window.getSelection();
  let range;
  if (selection?.rangeCount && !selection.isCollapsed && block.contains(selection.anchorNode)) {
    range = selection.getRangeAt(0);
  } else {
    range = document.createRange();
    range.selectNodeContents(block);
  }
  const span = document.createElement('span');
  span.style[property] = value;
  try {
    span.appendChild(range.extractContents());
    range.insertNode(span);
  } catch {
    setStatus('[data-view-status]', '无法应用格式，请重新选择正文。', 'error');
    return;
  }
  if (selection) {
    selection.removeAllRanges();
    const next = document.createRange();
    next.selectNodeContents(span);
    selection.addRange(next);
  }
  syncRichBlock(block);
}

function runFormatCommand(command) {
  const block = activeRichBlock();
  if (!block) {
    setStatus('[data-view-status]', '先点一下正文，再使用格式工具。', 'error');
    return;
  }
  block.focus();
  document.execCommand('styleWithCSS', false, true);
  document.execCommand(command, false, null);
  syncRichBlock(block);
}

function handleViewChange(event) {
  const styleSelect = event.target.closest('[data-format-style]');
  if (!styleSelect) {
    return;
  }
  applyInlineStyle(styleSelect.dataset.formatStyle, styleSelect.value);
  styleSelect.value = '';
}

function handleViewInput(event) {
  const target = event.target;
  const editorForm = target.closest('[data-editor-form]');
  if (editorForm && state.editor) {
    markEditorDirty();
    updateEditorStats();
  }
  if (target.matches('[data-body-field="html"]') && state.editor) {
    syncRichBlock(target);
    return;
  }
  if (target.matches('[data-body-field]') && state.editor) {
    const index = Number(target.dataset.bodyIndex);
    const fieldName = target.dataset.bodyField;
    const block = state.editor.body[index];
    if (!block) {
      return;
    }
    if (fieldName === 'heading') {
      block.heading = target.value;
      renderOutline();
    } else if (fieldName === 'paragraphs') {
      block.paragraphs = target.value
        .split(/\n\s*\n/)
        .map((item) => item.trim())
        .filter(Boolean);
    } else if (fieldName === 'bullets') {
      block.bullets = target.value
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
}

function wireEvents() {
  $('[data-bind]')?.addEventListener('click', async () => {
    try {
      await bindPasskey(state.bindToken);
    } catch (error) {
      setStatus('[data-bind-status]', error.message, 'error');
    }
  });

  $('[data-login]')?.addEventListener('click', async () => {
    try {
      await loginPasskey();
    } catch (error) {
      setStatus('[data-login-status]', error.message, 'error');
    }
  });

  $('[data-logout]')?.addEventListener('click', logout);
  $('[data-bind-login]')?.addEventListener('click', (event) => {
    event.preventDefault();
    state.bindToken = '';
    showSection('login');
    setStatus('[data-login-status]', '已有账号，请直接使用通行密钥登录。', 'ok');
  });
  $('[data-view-root]')?.addEventListener('click', handleViewClick);
  $('[data-view-root]')?.addEventListener('input', handleViewInput);
  $('[data-view-root]')?.addEventListener('change', handleViewChange);
  $('[data-view-root]')?.addEventListener('focusin', (event) => {
    const block = event.target.closest?.('.editor-rich');
    if (block) {
      state.activeRichBlock = block;
    }
  });
  $('[data-view-root]')?.addEventListener('mousedown', (event) => {
    if (event.target.closest('[data-format-command]')) {
      event.preventDefault();
    }
  });
  $('[data-view-root]')?.addEventListener('submit', (event) => {
    if (event.target.matches('[data-editor-form]')) {
      event.preventDefault();
      const isPage = state.editor?.kind === 'pages';
      saveEditor('', { stay: isPage, pageAction: 'draft' });
    }
  });
  window.addEventListener('hashchange', async () => {
    if (!state.admin) {
      return;
    }
    const nextHash = window.location.hash || '#/overview';
    if (state.editor?.dirty && !state.bypassDirty) {
      const previous = state.lastHash || '#/overview';
      window.history.replaceState({}, '', previous);
      const confirmed = await confirmDialog({
        eyebrow: 'UNSAVED CHANGES',
        title: '离开编辑页？',
        message: '当前编辑内容还没有保存，离开后修改会丢失。',
        confirmLabel: '放弃修改',
        cancelLabel: '继续编辑',
      });
      if (!confirmed) {
        return;
      }
      state.bypassDirty = true;
      window.location.hash = nextHash;
      return;
    }
    state.bypassDirty = false;
    state.lastHash = nextHash;
    await renderRoute();
  });
  window.addEventListener('beforeunload', (event) => {
    if (state.editor?.dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

async function init() {
  wireEvents();
  const token = parseBindToken();
  if (token === null) {
    showSection('login');
    setStatus('[data-login-status]', '绑定链接无效或已损坏，请重新获取邀请链接。', 'error');
    return;
  }
  if (token) {
    state.bindToken = token;
    showSection('bind');
    setStatus('[data-bind-status]', '请选择备注并点击按钮完成绑定。');
    return;
  }

  showSection('loading');
  try {
    await startApp();
  } catch (error) {
    if (error.status === 401) {
      showSection('login');
      return;
    }
    showSection('login');
    setStatus('[data-login-status]', error.message, 'error');
  }
}

init();
