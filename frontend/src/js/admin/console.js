import { escapeHtml } from '../ui.js';

const state = {
  csrf: '',
  admin: null,
  bindToken: '',
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function showSection(name) {
  $('[data-admin-loading]').hidden = name !== 'loading';
  $('[data-admin-bind]').hidden = name !== 'bind';
  $('[data-admin-login]').hidden = name !== 'login';
  $('[data-admin-dashboard]').hidden = name !== 'dashboard';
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

function formatTime(value) {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN');
}

function b64urlToBytes(value) {
  const normalized = String(value || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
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
    headers: {
      Accept: 'application/json',
      ...headers,
    },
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
    // Fall through to the HTTP error below.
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
  const token = decodeURIComponent(raw.slice('bind='.length));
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

  const result = await request('/webauthn/register/verify', {
    method: 'POST',
    body: {
      ceremony_id: optionsData.ceremony_id,
      credential: serializeRegistration(credential),
      label,
    },
  });
  state.csrf = result.csrf_token;
  state.admin = result.admin;
  await enterDashboard();
}

async function loginPasskey() {
  if (!window.PublicKeyCredential) {
    throw new Error('当前浏览器不支持 WebAuthn，请使用最新版 Chrome / Safari / Edge。');
  }
  setStatus('[data-login-status]', '正在等待通行密钥…');
  // 正常流程不传 handle，使用发现式凭据；query 参数仅用于自动化/排障。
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

  const result = await request('/webauthn/login/verify', {
    method: 'POST',
    body: {
      ceremony_id: optionsData.ceremony_id,
      credential: serializeAssertion(credential),
    },
  });
  state.csrf = result.csrf_token;
  state.admin = result.admin;
  await enterDashboard();
}

function renderSessionInfo(session) {
  const target = $('[data-admin-session]');
  if (!target) {
    return;
  }
  const items = [
    ['管理员', `${session.admin.display_name}（${session.admin.handle}）`],
    ['角色', session.admin.role],
    ['会话 ID', session.session.id],
    ['建立时间', formatTime(session.session.created_at)],
    ['空闲截止', formatTime(session.session.idle_expires_at)],
    ['绝对截止', formatTime(session.session.absolute_expires_at)],
  ];
  target.innerHTML = items
    .map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`)
    .join('');
}

function renderSessions(items) {
  const target = $('[data-admin-sessions]');
  if (!target) {
    return;
  }
  target.innerHTML = items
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
                  : `<button class="btn btn-ghost btn-sm" type="button" data-revoke="${escapeHtml(item.id)}">吊销</button>`
            }
          </td>
        </tr>
      `,
    )
    .join('');
}

function renderAdmins(items) {
  const target = $('[data-admin-admins]');
  if (!target) {
    return;
  }
  target.innerHTML = items
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.display_name)}<br /><span class="admin-muted">${escapeHtml(item.handle)}</span></td>
          <td>${escapeHtml(item.role)}</td>
          <td><span class="admin-badge" data-tone="${item.status === 'active' ? 'ok' : 'muted'}">${escapeHtml(item.status)}</span></td>
          <td>${escapeHtml(item.keys)}</td>
          <td>${escapeHtml(item.active_sessions)}</td>
          <td>${escapeHtml(item.last_login_at ? formatTime(item.last_login_at) : '—')}</td>
        </tr>
      `,
    )
    .join('');
}

function renderAudit(items) {
  const target = $('[data-admin-audit]');
  if (!target) {
    return;
  }
  target.innerHTML = items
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
    .join('');
}

async function loadDashboard() {
  setStatus('[data-dashboard-status]', '正在加载…');
  const session = await request('/session');
  state.csrf = session.csrf_token;
  state.admin = session.admin;
  $('[data-admin-identity]').textContent = `${session.admin.display_name} · ${session.admin.role}`;
  renderSessionInfo(session);

  const sessions = await request('/sessions');
  renderSessions(sessions);

  const isOwner = session.admin.role === 'owner';
  $('[data-admin-admins-card]').hidden = !isOwner;
  $('[data-admin-audit-card]').hidden = !isOwner;
  if (isOwner) {
    const [admins, audit] = await Promise.all([request('/admins'), request('/audit')]);
    renderAdmins(admins);
    renderAudit(audit);
  }
  setStatus('[data-dashboard-status]', '');
}

async function enterDashboard() {
  showSection('dashboard');
  try {
    await loadDashboard();
  } catch (error) {
    if (error.status === 401) {
      showSection('login');
      setStatus('[data-login-status]', '登录状态已失效，请重新登录。', 'error');
      return;
    }
    setStatus('[data-dashboard-status]', error.message, 'error');
  }
}

async function logout() {
  try {
    await mutate('/logout', 'POST', {});
  } catch (error) {
    // Session may already be gone; still return to the login screen.
  }
  state.csrf = '';
  state.admin = null;
  showSection('login');
  setStatus('[data-login-status]', '已退出登录。', 'ok');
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
  $('[data-refresh]')?.addEventListener('click', () => {
    enterDashboard();
  });

  $('[data-admin-sessions]')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-revoke]');
    if (!button) {
      return;
    }
    if (!window.confirm('确定要吊销这个会话吗？')) {
      return;
    }
    try {
      await mutate(`/sessions/${encodeURIComponent(button.dataset.revoke)}`, 'DELETE');
      await loadDashboard();
    } catch (error) {
      setStatus('[data-dashboard-status]', error.message, 'error');
    }
  });
}

async function init() {
  wireEvents();
  const token = parseBindToken();
  if (token) {
    state.bindToken = token;
    showSection('bind');
    setStatus('[data-bind-status]', '请选择备注并点击按钮完成绑定。');
    return;
  }

  showSection('loading');
  try {
    await request('/session');
    await enterDashboard();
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
