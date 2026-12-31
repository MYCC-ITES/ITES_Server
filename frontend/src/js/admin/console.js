import {
  cacheHeroSettings,
  DEFAULT_HERO_ZOOM,
  heroImageLayout,
  heroMaskStops,
  HERO_ZOOM_MAX,
  HERO_ZOOM_MIN,
  normalizeHeroFit,
  normalizeMaskWidth,
  normalizeZoom,
} from '../hero-media.js';
import { escapeHtml, richTextTooLarge, sanitizeFragment } from '../ui.js';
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
  gallerySort: 'uploaded-desc',
  heroEditorKey: 'home',
  heroPreviewTheme: 'light',
  editor: null,
  assistantFiles: [],
  assistantBusy: false,
  assistantConfig: {
    configured: true,
    maxFiles: 4,
    maxFileBytes: 10 * 1024 * 1024,
    maxTotalBytes: 20 * 1024 * 1024,
  },
  docRange: null,
  selectedImage: null,
  viewToken: 0,
  lastHash: '',
  bypassDirty: false,
  messages: {
    page: 1,
    pageSize: 20,
    status: 'inbox',
    query: '',
    selected: new Set(),
  },
  recruitment: {
    page: 1,
    status: '',
    query: '',
  },
  easterEgg: {
    page: null,
    galleryItems: [],
    galleryLimit: 100,
    builtinPhotos: [],
  },
};

let closeActiveModal = null;
let editorToolbarObserver = null;
let heroDrag = null;
let assistantRunToken = 0;
let assistantProgressTimer = 0;
let assistantProgressState = null;
let assistantUploadStartedAt = 0;
let assistantRetryJobId = '';
let assistantPdfLoader = null;
let adminViewAnimationTimer = 0;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const CONTENT_LABELS = {
  works: { list: '作品', one: '作品' },
  news: { list: '消息', one: '消息' },
  team: { list: '团队', one: '成员' },
  pages: { list: '页面', one: '页面' },
};

const HERO_PAGE_LABELS = {
  home: {
    label: '主页',
    path: '/',
    defaultImage: '/media/activity-2026-07.jpg',
    eyebrow: 'EST. 2023 · 人工智能学院 · 信息技术探索者社',
    title: '创新无限，育才报国',
    titleLines: ['创新无限', '育才报国'],
    lead: '信息技术探索者社成立于 2023 年 9 月，以「创新无限·育才报国」为定位，带学生从基础培训走向嵌入式、智能汽车、人工智能与物联网的真实项目。',
  },
  news: {
    label: '最新消息页',
    path: '/news',
    defaultImage: '/media/welcome-2026-09.jpg',
    eyebrow: 'LATEST NEWS',
    title: '社团正在发生什么',
    lead: '2026 迎新会、2025 年度总结、技能培训、嵌入式选题评估与科博会参观。所有消息都保留完整正文与相关链接。',
  },
  works: {
    label: '优秀作品页',
    path: '/works',
    defaultImage: '/media/activity-2026-07.jpg',
    eyebrow: 'SELECTED WORK',
    title: '做出来，再讲清楚',
    lead: '从嵌入式竞赛到高通边缘智能，5 个项目覆盖边缘 AI、物联网、精密制造与智能零售。每个项目都保留了背景、做法与结果。',
  },
  about: {
    label: '关于我们页',
    path: '/about',
    defaultImage: '/media/activity-2026-07-02.jpg',
    eyebrow: 'ABOUT ITES',
    title: '从培训，到赛场，再到真实项目',
    lead: '人工智能学院信息技术探索者社成立于 2023 年 9 月，以「创新无限·育才报国」为定位，围绕嵌入式系统、智能汽车、人工智能与物联网开展培训、竞赛和项目实践。',
  },
  team: {
    label: '核心成员页',
    path: '/team',
    defaultImage: '/media/activity-2026-07.jpg',
    eyebrow: 'THE PEOPLE',
    title: '一起把事做完的人',
    lead: '6 位核心成员与 1 位指导教师，覆盖嵌入式、硬件、AI、前端与项目管理。不同专业的人凑在一起，把一个问题拆成可以交付的步骤。',
  },
  search: {
    label: '站内搜索页',
    path: '/search',
    defaultImage: '/media/activity-2026-07-02.jpg',
    eyebrow: 'SEARCH ITES',
    title: '找作品、消息、成员与成绩',
    lead: '输入关键词，或按内容类型、技术标签、年份和分类筛选，快速定位社团的项目、动态、成员与竞赛成果。',
  },
  join: {
    label: '招新培养页',
    path: '/join',
    defaultImage: '/media/welcome-2026-09.jpg',
    eyebrow: 'JOIN & GROW',
    title: '从零基础，到把想法做成作品',
    lead: '不设技术门槛，先看学习意愿与行动力。报名后完成基础培训、任务考核和组队实践，逐步进入嵌入式、智能车、人工智能、物联网等竞赛与项目方向。',
  },
};

const PAGE_USAGE_LABELS = {
  ...Object.fromEntries(Object.entries(HERO_PAGE_LABELS).map(([key, value]) => [key, value.label])),
  site: '站点信息',
  achievements: '历史成绩页',
  recruitment: '招新页面',
  easter_egg: '彩蛋页',
};

const GALLERY_SORT_OPTIONS = [
  ['uploaded-desc', '上传时间：最新优先'],
  ['uploaded-asc', '上传时间：最早优先'],
  ['size-desc', '文件大小：从大到小'],
  ['size-asc', '文件大小：从小到大'],
  ['name-asc', '文件名称：A → Z'],
  ['name-desc', '文件名称：Z → A'],
];

const WORK_GALLERY_LIMIT = 12;
const WORK_PLANS_LIMIT = 12;
const EASTER_EGG_PHOTO_LIMIT = 12;
const ASSISTANT_MAX_FILES = 4;
const ASSISTANT_MAX_FILE_BYTES = 10 * 1024 * 1024;
const ASSISTANT_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const ASSISTANT_ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.html,.htm';
const ASSISTANT_EXTENSIONS = new Set(
  ASSISTANT_ACCEPT.split(',').map((extension) => extension.trim().toLowerCase()),
);
const ASSISTANT_TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.html', '.htm']);
const ASSISTANT_STEPS = ['上传文件', '解析文件', 'OCGA 生成', '整理字段'];
const ASSISTANT_STAGE_INDEX = {
  uploading: 1,
  queued: 1,
  extracting: 2,
  generating: 3,
  finalizing: 4,
  succeeded: 4,
};
const ASSISTANT_DOCX_XML_LIMIT = 30 * 1024 * 1024;

const STATUS_LABELS = {
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
};

const ACCOUNT_STATUS_LABELS = {
  active: '启用',
  disabled: '禁用',
};

const MESSAGE_STATUS_LABELS = {
  inbox: '收件箱',
  unread: '未读',
  read: '已读',
  archived: '已归档',
  all: '全部',
};

const NOTIFICATION_STATUS_LABELS = {
  pending: '邮件待发送',
  sending: '邮件发送中',
  retry: '邮件等待重试',
  sent: '邮件已发送',
  failed: '邮件发送失败',
  disabled: '邮件通知未启用',
};

const RECRUITMENT_STATUS_LABELS = {
  submitted: '已提交',
  reviewing: '初审中',
  interview: '待交流 / 面试',
  admitted: '已通过',
  waitlisted: '候补',
  rejected: '未通过',
  withdrawn: '已撤回',
};

function statusLabel(value) {
  return STATUS_LABELS[value] || value || '—';
}

function publicStateLabel(status, hasDraft = false) {
  const label = statusLabel(status);
  return hasDraft ? `${label} · 有未发布草稿` : label;
}

function showSection(name) {
  $('[data-admin-loading]').hidden = name !== 'loading';
  $('[data-admin-bind]').hidden = name !== 'bind';
  $('[data-admin-login]').hidden = name !== 'login';
  $('[data-admin-app]').hidden = name !== 'app';
}

function updateUnreadBadge(count) {
  const badge = $('[data-unread-badge]');
  if (!badge) {
    return;
  }
  const value = Math.max(0, Number(count) || 0);
  badge.textContent = value > 99 ? '99+' : String(value);
  badge.hidden = value === 0;
  const link = badge.closest('a');
  link?.setAttribute('aria-label', value > 0 ? `留言，${value} 条未读` : '留言');
}

function replayAdminViewEnter(root) {
  if (!root || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true) {
    return;
  }
  window.clearTimeout(adminViewAnimationTimer);
  root.classList.remove('admin-view-enter');
  void root.offsetWidth;
  root.classList.add('admin-view-enter');
  adminViewAnimationTimer = window.setTimeout(() => {
    root.classList.remove('admin-view-enter');
  }, 260);
}

async function refreshUnreadBadge() {
  if (!['owner', 'editor'].includes(state.admin?.role)) {
    updateUnreadBadge(0);
    return;
  }
  try {
    const data = await request('/messages?status=unread&page=1&page_size=1');
    updateUnreadBadge(data.unread);
  } catch {
    updateUnreadBadge(0);
  }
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

function syncEditorChromeOffset() {
  const shell = $('.editor-shell');
  const toolbar = $('.editor-toolbar');
  if (!shell || !toolbar) {
    return;
  }
  const height = Math.ceil(toolbar.getBoundingClientRect().height);
  if (height) {
    shell.style.setProperty('--editor-chrome-offset', `${height}px`);
  }
  scheduleOutlineActive();
}

function observeEditorToolbar() {
  editorToolbarObserver?.disconnect();
  editorToolbarObserver = null;
  const toolbar = $('.editor-toolbar');
  if (!toolbar) {
    return;
  }
  if (typeof ResizeObserver === 'function') {
    editorToolbarObserver = new ResizeObserver(syncEditorChromeOffset);
    editorToolbarObserver.observe(toolbar);
  }
  syncEditorChromeOffset();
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
  const normalized = String(value || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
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

function adminResponseError(payload, status, fallbackMessage = '请求失败') {
  const apiError = payload?.error || {};
  const error = new Error(apiError.message || `${fallbackMessage}（${status}）`);
  error.status = status;
  error.code = apiError.code || 'http_error';
  return error;
}

async function parseAdminResponse(response, fallbackMessage = '请求失败') {
  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    // Keep null and fall through to the HTTP error.
  }
  if (!response.ok || !payload?.ok) {
    throw adminResponseError(payload, response.status, fallbackMessage);
  }
  return payload.data;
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
  return parseAdminResponse(response);
}

function uploadAssistantForm(formData, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/admin/content-assistant/preprocess');
    xhr.withCredentials = true;
    xhr.timeout = 180_000;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-CSRF-Token', state.csrf);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(event.loaded, event.total);
      }
    });
    xhr.addEventListener('load', () => {
      let payload = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch (error) {
        // Fall through to the HTTP error.
      }
      if (xhr.status < 200 || xhr.status >= 300 || !payload?.ok) {
        reject(adminResponseError(payload, xhr.status, '预处理任务创建失败'));
        return;
      }
      resolve(payload.data);
    });
    xhr.addEventListener('error', () => {
      const error = new Error('上传连接中断');
      error.code = 'network_error';
      reject(error);
    });
    xhr.addEventListener('abort', () => {
      const error = new Error('上传已中止');
      error.code = 'upload_aborted';
      error.status = 499;
      reject(error);
    });
    xhr.addEventListener('timeout', () => {
      const error = new Error('上传超时（180 秒），请检查网络后重试');
      error.code = 'upload_timeout';
      error.terminal = true;
      reject(error);
    });
    xhr.send(formData);
  });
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
    throw new Error(`绑定被取消或失败：${error.message || error.name}`, { cause: error });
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
    throw new Error(`登录被取消或失败：${error.message || error.name}`, { cause: error });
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
  const assistant = session.assistant || {};
  state.assistantConfig = {
    configured: assistant.configured !== false,
    maxFiles: Math.max(1, Number(assistant.max_files) || ASSISTANT_MAX_FILES),
    maxFileBytes: Math.max(1, Number(assistant.max_file_bytes) || ASSISTANT_MAX_FILE_BYTES),
    maxTotalBytes: Math.max(1, Number(assistant.max_total_bytes) || ASSISTANT_MAX_TOTAL_BYTES),
  };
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
  await refreshUnreadBadge();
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
  state.assistantFiles = [];
  state.assistantBusy = false;
  assistantRunToken += 1;
  resetAssistantProgress();
  state.messages.selected.clear();
  updateUnreadBadge(0);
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
    state.assistantFiles = [];
    state.assistantBusy = false;
    assistantRunToken += 1;
    resetAssistantProgress();
    hideEditorImage();
    editorToolbarObserver?.disconnect();
    editorToolbarObserver = null;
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
    } else if (parts[0] === 'gallery') {
      setActiveNav('gallery');
      await renderGallery();
    } else if (parts[0] === 'easter-egg') {
      setActiveNav('easter-egg');
      await renderEasterEgg();
    } else if (parts[0] === 'recruitment') {
      setActiveNav('recruitment');
      if (parts[1]) {
        await renderRecruitmentApplication(parts[1]);
      } else {
        await renderRecruitmentApplications();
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
    replayAdminViewEnter(root);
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
    replayAdminViewEnter(root);
  }
}

async function renderOverview() {
  setHeader('概览', 'OVERVIEW');
  await refreshUnreadBadge();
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
          ${
            recentSessions
              .map(
                (session) => `
                <li>
                  <span>${escapeHtml(formatTime(session.created_at))}</span>
                  <span>${escapeHtml(session.ip || '—')}</span>
                </li>
              `,
              )
              .join('') || '<li>暂无记录</li>'
          }
        </ul>
      </section>

      ${
        state.admin.role === 'owner'
          ? `
            <section class="admin-card">
              <h2>最近操作</h2>
              <ul class="admin-recent">
                ${
                  recentAudit
                    .slice(0, 6)
                    .map(
                      (item) => `
                      <li>
                        <span>${escapeHtml(item.action)}</span>
                        <span>${escapeHtml(formatTime(item.created_at))}</span>
                      </li>
                    `,
                    )
                    .join('') || '<li>暂无记录</li>'
                }
              </ul>
            </section>
          `
          : ''
      }
    </div>
  `;
}

function formatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function clampPosition(value, fallback) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(100, Math.max(0, Math.round(number)));
}

function heroPosition(hero) {
  return {
    x: clampPosition(hero?.position_x, 50),
    y: clampPosition(hero?.position_y, 45),
    maskWidth: normalizeMaskWidth(hero?.mask_width),
    zoom: normalizeZoom(hero?.zoom),
    fit: normalizeHeroFit(hero?.fit_mode),
  };
}

function heroDefaultPosition(hero) {
  const defaults = hero?.defaults || {};
  return {
    x: clampPosition(defaults.position_x, 50),
    y: clampPosition(defaults.position_y, 45),
    maskWidth: normalizeMaskWidth(defaults.mask_width),
    zoom: normalizeZoom(defaults.zoom),
    fit: normalizeHeroFit(defaults.fit_mode),
    isCustom: defaults.is_custom === true,
  };
}

function studioDefaultsFromSurface(surface) {
  return {
    x: clampPosition(surface?.dataset.defaultX, 50),
    y: clampPosition(surface?.dataset.defaultY, 45),
    maskWidth: normalizeMaskWidth(surface?.dataset.defaultMask),
    zoom: normalizeZoom(surface?.dataset.defaultZoom),
    fit: normalizeHeroFit(surface?.dataset.defaultFit),
    isCustom: surface?.dataset.defaultCustom === '1',
  };
}

function heroPreviewHtml(hero, key) {
  const conf = HERO_PAGE_LABELS[key];
  const media = hero?.url ? hero : { url: conf.defaultImage, alt: `${conf.label}默认背景` };
  const position = heroPosition(hero);
  const srcset = media.srcset
    ? ` srcset="${escapeHtml(media.srcset)}" sizes="(max-width: 820px) 100vw, 240px"`
    : '';
  return `<img src="${escapeHtml(media.url)}"${srcset} alt="${escapeHtml(media.alt || `${conf.label}背景图`)}" loading="lazy" style="object-position:${position.x}% ${position.y}%" />`;
}

function studioImageLayout(surface, image, position) {
  return heroImageLayout({
    containerWidth: surface?.clientWidth || 0,
    containerHeight: surface?.clientHeight || 0,
    imageWidth: image?.naturalWidth || Number(image?.dataset.imageWidth) || 0,
    imageHeight: image?.naturalHeight || Number(image?.dataset.imageHeight) || 0,
    positionX: position.x,
    positionY: position.y,
    zoom: position.zoom,
    fit: position.fit,
  });
}

function syncStudioLayout() {
  const stage = $('[data-hero-studio-stage]');
  if (!stage) {
    return;
  }
  const stageWidth = stage.clientWidth;
  const viewportWidth = Math.max(320, window.innerWidth || 1440);
  const layoutWidth = Math.max(320, document.documentElement.clientWidth || viewportWidth);
  if (!stageWidth) {
    return;
  }
  const key = stage.dataset.heroStudioStage || 'home';
  const isHome = key === 'home';
  const scale = stageWidth / layoutWidth;
  const heroHeight = isHome
    ? Math.min(680, Math.max(560, viewportWidth * 0.46))
    : Math.min(560, Math.max(440, viewportWidth * 0.4));
  const containerWidth = Math.min(layoutWidth - 48, 1200);
  const containerLeft = Math.max(24, (layoutWidth - containerWidth) / 2);
  const copyWidth = Math.min(
    containerWidth,
    isHome
      ? Math.min(680, Math.max(480, viewportWidth * 0.48))
      : Math.min(640, Math.max(460, viewportWidth * 0.46)),
  );
  const titleSize = isHome
    ? Math.min(72, Math.max(40, viewportWidth * 0.06))
    : Math.min(70.4, Math.max(38.4, viewportWidth * 0.05));
  const leadSize = isHome ? 18 : Math.min(18.4, Math.max(16, viewportWidth * 0.0135));
  const titleGap = isHome ? 24 : 20;

  stage.style.setProperty('--studio-hero-aspect', (layoutWidth / heroHeight).toFixed(4));
  stage.style.setProperty('--studio-copy-left', `${(containerLeft * scale).toFixed(2)}px`);
  stage.style.setProperty('--studio-copy-width', `${(copyWidth * scale).toFixed(2)}px`);
  stage.style.setProperty('--studio-title-size', `${Math.max(20, titleSize * scale).toFixed(2)}px`);
  stage.style.setProperty('--studio-lead-size', `${Math.max(10, leadSize * scale).toFixed(2)}px`);
  stage.style.setProperty('--studio-eyebrow-size', `${Math.max(9, 13 * scale).toFixed(2)}px`);
  stage.style.setProperty('--studio-title-gap', `${Math.max(8, titleGap * scale).toFixed(2)}px`);
  stage.style.setProperty('--studio-eyebrow-gap', `${Math.max(8, 16 * scale).toFixed(2)}px`);
  const surface = stage.querySelector('[data-hero-drag-surface]');
  if (surface) {
    applyStudioPosition(
      surface,
      surface.dataset.positionX,
      surface.dataset.positionY,
      surface.dataset.maskWidth,
      surface.dataset.zoom,
    );
  }
}

function applyStudioPosition(surface, x, y, maskWidth, zoom, fitMode) {
  const currentMask = normalizeMaskWidth(surface?.dataset.maskWidth);
  const currentZoom = normalizeZoom(surface?.dataset.zoom);
  const currentFit = normalizeHeroFit(surface?.dataset.fitMode);
  const position = {
    x: clampPosition(x, 50),
    y: clampPosition(y, 45),
    maskWidth: normalizeMaskWidth(maskWidth, currentMask),
    zoom: normalizeZoom(zoom, currentZoom),
    fit: normalizeHeroFit(fitMode, currentFit),
  };
  if (surface) {
    surface.dataset.positionX = String(position.x);
    surface.dataset.positionY = String(position.y);
    surface.dataset.maskWidth = String(position.maskWidth);
    surface.dataset.zoom = String(position.zoom);
    surface.dataset.fitMode = position.fit;
    const image = surface.querySelector('[data-hero-studio-image]');
    if (image) {
      const layout = studioImageLayout(surface, image, position);
      if (layout) {
        image.style.setProperty('--studio-image-width', `${layout.widthPct.toFixed(2)}%`);
        image.style.setProperty('--studio-image-height', `${layout.heightPct.toFixed(2)}%`);
        image.style.setProperty('--studio-image-left', `${layout.leftPct.toFixed(2)}%`);
        image.style.setProperty('--studio-image-top', `${layout.topPct.toFixed(2)}%`);
      } else {
        image.style.removeProperty('--studio-image-width');
        image.style.removeProperty('--studio-image-height');
        image.style.removeProperty('--studio-image-left');
        image.style.removeProperty('--studio-image-top');
      }
    }
    const stage = surface.closest('.hero-studio-stage');
    const mask = stage?.querySelector('.hero-studio-mask');
    if (mask) {
      const stops = heroMaskStops(position.maskWidth);
      mask.style.setProperty('--studio-mask-solid-stop', `${stops.solid.toFixed(2)}%`);
      mask.style.setProperty('--studio-mask-strong-stop', `${stops.strong.toFixed(2)}%`);
      mask.style.setProperty('--studio-mask-soft-stop', `${stops.soft.toFixed(2)}%`);
      mask.style.setProperty('--studio-mask-faint-stop', `${stops.faint.toFixed(2)}%`);
      mask.style.setProperty('--studio-mask-end', `${stops.end.toFixed(2)}%`);
    }
    const handle = stage?.querySelector('[data-hero-mask-handle]');
    if (handle) {
      handle.style.left = `${position.maskWidth}%`;
      handle.setAttribute('aria-valuenow', String(position.maskWidth));
      handle.setAttribute('aria-valuetext', `渐变范围 ${position.maskWidth}%`);
    }
    const readout = surface
      .closest('.hero-studio-preview')
      ?.querySelector('[data-hero-position-readout]');
    if (readout) {
      readout.textContent = `水平 ${position.x}% · 垂直 ${position.y}% · 渐变 ${position.maskWidth}% · 缩放 ${position.zoom}% · ${position.fit === 'contain' ? '完整适配' : '铺满裁切'}`;
    }
    const zoomInput = surface
      .closest('.hero-studio-preview')
      ?.querySelector('[data-hero-zoom-input]');
    if (zoomInput) {
      zoomInput.value = String(position.zoom);
    }
    const zoomReadout = surface
      .closest('.hero-studio-preview')
      ?.querySelector('[data-hero-zoom-readout]');
    if (zoomReadout) {
      zoomReadout.textContent = `${position.zoom}%`;
    }
    surface
      .closest('.hero-studio-preview')
      ?.querySelectorAll('[data-hero-fit-mode]')
      .forEach((button) => {
        const active = button.dataset.heroFitMode === position.fit;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
  }
  return position;
}

async function persistStudioPosition(
  key,
  mediaId,
  x,
  y,
  maskWidth,
  zoom,
  fitMode,
  { announce = true } = {},
) {
  if (!key) {
    return null;
  }
  const normalizedMediaId = Number(mediaId);
  const payloadMediaId =
    Number.isFinite(normalizedMediaId) && normalizedMediaId > 0 ? normalizedMediaId : null;
  try {
    const result = await mutate(`/heroes/${encodeURIComponent(key)}`, 'PUT', {
      media_id: payloadMediaId,
      position_x: clampPosition(x, 50),
      position_y: clampPosition(y, 45),
      mask_width: normalizeMaskWidth(maskWidth),
      zoom: normalizeZoom(zoom),
      fit_mode: normalizeHeroFit(fitMode),
    });
    cacheHeroSettings(result.heroes || {});
    if (announce) {
      setStatus(
        '[data-view-status]',
        `已保存${HERO_PAGE_LABELS[key]?.label || key}的背景构图。`,
        'ok',
      );
    }
    return result;
  } catch (error) {
    setStatus('[data-view-status]', error.message, 'error');
    throw error;
  }
}

async function applyHeroSelection(key, mediaId) {
  try {
    const defaults = studioDefaultsFromSurface($('[data-hero-drag-surface]'));
    const payload = { media_id: mediaId };
    if (defaults.isCustom) {
      Object.assign(payload, {
        position_x: defaults.x,
        position_y: defaults.y,
        mask_width: defaults.maskWidth,
        zoom: defaults.zoom,
        fit_mode: defaults.fit,
      });
    } else {
      Object.assign(payload, {
        fit_mode: 'contain',
        zoom: HERO_ZOOM_MIN,
        position_x: 100,
      });
    }
    const result = await mutate(`/heroes/${encodeURIComponent(key)}`, 'PUT', payload);
    cacheHeroSettings(result.heroes || {});
    await renderGallery();
    setStatus(
      '[data-view-status]',
      defaults.isCustom
        ? `已更新${HERO_PAGE_LABELS[key]?.label || key}的背景图，并应用默认构图。`
        : `已更新${HERO_PAGE_LABELS[key]?.label || key}的背景图，并自动适配为完整显示。`,
      'ok',
    );
  } catch (error) {
    setStatus('[data-view-status]', error.message, 'error');
  }
}

function startHeroDrag(event) {
  if (event.button !== 0) {
    return;
  }
  const surface = event.target.closest('[data-hero-drag-surface]');
  const image = surface?.querySelector('[data-hero-studio-image]');
  const rect = surface?.getBoundingClientRect();
  if (!surface || !image || !rect?.width || !rect?.height) {
    return;
  }
  const mediaId = Number(surface.dataset.mediaId || 0) || null;
  const startX = clampPosition(surface.dataset.positionX, 50);
  const startY = clampPosition(surface.dataset.positionY, 45);
  const zoom = normalizeZoom(surface.dataset.zoom);
  const fit = normalizeHeroFit(surface.dataset.fitMode);
  const layout = studioImageLayout(surface, image, {
    x: startX,
    y: startY,
    zoom,
    fit,
  });
  heroDrag = {
    mode: 'image',
    surface,
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startX,
    startY,
    maskWidth: normalizeMaskWidth(surface.dataset.maskWidth),
    zoom,
    fit,
    spanX: layout ? (Math.abs(layout.widthPct - 100) / 100) * rect.width : 0,
    spanY: layout ? (Math.abs(layout.heightPct - 100) / 100) * rect.height : 0,
    directionX: layout && layout.widthPct < 100 ? 1 : -1,
    directionY: layout && layout.heightPct < 100 ? 1 : -1,
    width: rect.width,
    height: rect.height,
    key: surface.dataset.heroDragSurface,
    mediaId,
    x: startX,
    y: startY,
    moved: false,
  };
  surface.classList.add('is-dragging');
  surface.setPointerCapture?.(event.pointerId);
  event.preventDefault();
}

function moveHeroDrag(event) {
  if (!heroDrag || event.pointerId !== heroDrag.pointerId) {
    return;
  }
  if (heroDrag.mode === 'mask') {
    const delta = ((event.clientX - heroDrag.startClientX) / heroDrag.width) * 100;
    if (Math.abs(delta) > 0.5) {
      heroDrag.moved = true;
    }
    const position = applyStudioPosition(
      heroDrag.surface,
      heroDrag.surface.dataset.positionX,
      heroDrag.surface.dataset.positionY,
      heroDrag.startMask + delta,
      heroDrag.zoom,
      heroDrag.fit,
    );
    heroDrag.maskWidth = position.maskWidth;
    return;
  }
  const deltaX =
    heroDrag.spanX > 0.01 ? ((event.clientX - heroDrag.startClientX) / heroDrag.spanX) * 100 : 0;
  const deltaY =
    heroDrag.spanY > 0.01 ? ((event.clientY - heroDrag.startClientY) / heroDrag.spanY) * 100 : 0;
  if (Math.abs(deltaX) + Math.abs(deltaY) > 0.2) {
    heroDrag.moved = true;
  }
  const position = applyStudioPosition(
    heroDrag.surface,
    heroDrag.startX + heroDrag.directionX * deltaX,
    heroDrag.startY + heroDrag.directionY * deltaY,
    heroDrag.maskWidth,
    heroDrag.zoom,
    heroDrag.fit,
  );
  heroDrag.x = position.x;
  heroDrag.y = position.y;
  heroDrag.zoom = position.zoom;
}

function endHeroDrag(event) {
  if (!heroDrag || (event.pointerId !== undefined && event.pointerId !== heroDrag.pointerId)) {
    return;
  }
  const drag = heroDrag;
  heroDrag = null;
  const captureTarget = drag.handle || drag.surface;
  captureTarget?.classList.remove('is-dragging');
  try {
    captureTarget?.releasePointerCapture?.(drag.pointerId);
  } catch {
    // Pointer capture may already have been released by the browser.
  }
  if (drag.moved) {
    persistStudioPosition(
      drag.key,
      drag.mediaId,
      drag.surface.dataset.positionX,
      drag.surface.dataset.positionY,
      drag.surface.dataset.maskWidth,
      drag.surface.dataset.zoom,
      drag.surface.dataset.fitMode,
    ).catch(() => {});
  }
}

function startHeroMaskDrag(event) {
  if (event.button !== 0) {
    return;
  }
  const handle = event.target.closest('[data-hero-mask-handle]');
  const stage = handle?.closest('.hero-studio-stage');
  const surface = stage?.querySelector('[data-hero-drag-surface]');
  const rect = stage?.getBoundingClientRect();
  if (!handle || !surface || !rect?.width) {
    return;
  }
  const mediaId = Number(surface.dataset.mediaId || 0) || null;
  const startMask = normalizeMaskWidth(surface.dataset.maskWidth);
  heroDrag = {
    mode: 'mask',
    handle,
    surface,
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startMask,
    maskWidth: startMask,
    zoom: normalizeZoom(surface.dataset.zoom),
    width: rect.width,
    key: surface.dataset.heroDragSurface,
    mediaId,
    moved: false,
  };
  handle.classList.add('is-dragging');
  handle.setPointerCapture?.(event.pointerId);
  event.preventDefault();
  event.stopPropagation();
}

function handleHeroStudioKeydown(event) {
  const surface = event.target.closest('[data-hero-drag-surface]');
  if (!surface || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    return;
  }
  event.preventDefault();
  const step = event.shiftKey ? 5 : 2;
  let x = clampPosition(surface.dataset.positionX, 50);
  let y = clampPosition(surface.dataset.positionY, 45);
  if (event.key === 'ArrowLeft') {
    x -= step;
  } else if (event.key === 'ArrowRight') {
    x += step;
  } else if (event.key === 'ArrowUp') {
    y -= step;
  } else if (event.key === 'ArrowDown') {
    y += step;
  }
  applyStudioPosition(
    surface,
    x,
    y,
    surface.dataset.maskWidth,
    surface.dataset.zoom,
    surface.dataset.fitMode,
  );
  surface.dataset.positionDirty = '1';
}

function handleHeroStudioKeyup(event) {
  const surface = event.target.closest('[data-hero-drag-surface]');
  if (
    !surface ||
    !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) ||
    surface.dataset.positionDirty !== '1'
  ) {
    return;
  }
  surface.dataset.positionDirty = '0';
  const mediaId = Number(surface.dataset.mediaId || 0) || null;
  persistStudioPosition(
    surface.dataset.heroDragSurface,
    mediaId,
    surface.dataset.positionX,
    surface.dataset.positionY,
    surface.dataset.maskWidth,
    surface.dataset.zoom,
    surface.dataset.fitMode,
  ).catch(() => {});
}

function handleHeroMaskKeydown(event) {
  const handle = event.target.closest('[data-hero-mask-handle]');
  if (!handle || !['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    return;
  }
  const stage = handle.closest('.hero-studio-stage');
  const surface = stage?.querySelector('[data-hero-drag-surface]');
  if (!surface) {
    return;
  }
  event.preventDefault();
  const step = event.shiftKey ? 5 : 2;
  const current = normalizeMaskWidth(surface.dataset.maskWidth);
  const next = normalizeMaskWidth(current + (event.key === 'ArrowRight' ? step : -step));
  applyStudioPosition(
    surface,
    surface.dataset.positionX,
    surface.dataset.positionY,
    next,
    surface.dataset.zoom,
    surface.dataset.fitMode,
  );
  handle.dataset.maskDirty = '1';
}

function handleHeroMaskKeyup(event) {
  const handle = event.target.closest('[data-hero-mask-handle]');
  if (
    !handle ||
    !['ArrowLeft', 'ArrowRight'].includes(event.key) ||
    handle.dataset.maskDirty !== '1'
  ) {
    return;
  }
  handle.dataset.maskDirty = '0';
  const stage = handle.closest('.hero-studio-stage');
  const surface = stage?.querySelector('[data-hero-drag-surface]');
  if (!surface) {
    return;
  }
  const mediaId = Number(surface.dataset.mediaId || 0) || null;
  persistStudioPosition(
    surface.dataset.heroDragSurface,
    mediaId,
    surface.dataset.positionX,
    surface.dataset.positionY,
    surface.dataset.maskWidth,
    surface.dataset.zoom,
    surface.dataset.fitMode,
  ).catch(() => {});
}

function bindHeroStudio() {
  const surface = $('[data-hero-drag-surface]');
  if (!surface) {
    return;
  }
  surface.addEventListener('pointerdown', startHeroDrag);
  surface.addEventListener('keydown', handleHeroStudioKeydown);
  surface.addEventListener('keyup', handleHeroStudioKeyup);
  const handle = $('[data-hero-mask-handle]');
  if (handle) {
    handle.addEventListener('pointerdown', startHeroMaskDrag);
    handle.addEventListener('keydown', handleHeroMaskKeydown);
    handle.addEventListener('keyup', handleHeroMaskKeyup);
  }
  const image = surface.querySelector('[data-hero-studio-image]');
  image?.addEventListener('load', () => {
    if (!surface.isConnected) {
      return;
    }
    applyStudioPosition(
      surface,
      surface.dataset.positionX,
      surface.dataset.positionY,
      surface.dataset.maskWidth,
      surface.dataset.zoom,
      surface.dataset.fitMode,
    );
  });
  syncStudioLayout();
}

function sortGalleryItems(items, sort) {
  const sorted = [...items];
  const compareText = (left, right) =>
    String(left || '').localeCompare(String(right || ''), 'zh-CN', {
      numeric: true,
      sensitivity: 'base',
    });
  sorted.sort((left, right) => {
    let result;
    if (sort === 'size-desc' || sort === 'size-asc') {
      result = (Number(left.bytes) || 0) - (Number(right.bytes) || 0);
      if (sort === 'size-desc') {
        result = -result;
      }
    } else if (sort === 'name-asc' || sort === 'name-desc') {
      result = compareText(
        left.original_name || left.filename,
        right.original_name || right.filename,
      );
      if (sort === 'name-desc') {
        result = -result;
      }
    } else {
      result = compareText(left.created_at, right.created_at);
      if (sort !== 'uploaded-asc') {
        result = -result;
      }
    }
    return result || Number(right.id) - Number(left.id);
  });
  return sorted;
}

function normalizeEasterPhoto(item) {
  const url = String(item?.url || '').trim();
  if (!url.startsWith('/media/') && !url.startsWith('/uploads/')) {
    return null;
  }
  const rawMediaId = item?.media_id;
  return {
    media_id:
      rawMediaId === null || rawMediaId === undefined || rawMediaId === ''
        ? ''
        : String(rawMediaId),
    url,
    srcset: String(item?.srcset || '').trim(),
    width: Number(item?.width) || 0,
    height: Number(item?.height) || 0,
    alt: String(item?.alt || '').trim(),
    caption: String(item?.caption || '').trim(),
    note: String(item?.note || '').trim(),
  };
}

function easterFieldMarkup(
  config,
  key,
  label,
  { textarea = false, full = false, maxLength = 200, required = true } = {},
) {
  const value = String(config[key] ?? '');
  const className = `page-field${full ? ' full' : ''}`;
  const attributes = `data-easter-field="${escapeHtml(key)}" maxlength="${maxLength}" ${required ? 'required' : ''}`;
  if (textarea) {
    return `<label class="${className}"><span>${escapeHtml(label)}</span><textarea ${attributes} rows="3">${escapeHtml(value)}</textarea></label>`;
  }
  return `<label class="${className}"><span>${escapeHtml(label)}</span><input type="text" ${attributes} value="${escapeHtml(value)}" /></label>`;
}

function easterPhotoItemMarkup(photo, index) {
  const caption = photo.caption || `彩蛋照片 ${index + 1}`;
  const alt = photo.alt || caption;
  const srcset = photo.srcset ? ` srcset="${escapeHtml(photo.srcset)}" sizes="180px"` : '';
  return `
    <article
      class="easter-photo-editor-item"
      data-easter-photo-item
      data-media-id="${escapeHtml(photo.media_id || '')}"
      data-url="${escapeHtml(photo.url)}"
      data-srcset="${escapeHtml(photo.srcset || '')}"
      data-width="${photo.width || 0}"
      data-height="${photo.height || 0}"
    >
      <div class="easter-photo-editor-preview">
        <img src="${escapeHtml(photo.url)}"${srcset} alt="" loading="lazy" />
        <span data-easter-photo-index>照片 ${index + 1}</span>
      </div>
      <div class="easter-photo-editor-fields">
        <label class="page-field">
          <span>照片标题</span>
          <input
            type="text"
            data-easter-photo-caption
            maxlength="80"
            value="${escapeHtml(caption)}"
            required
          />
        </label>
        <label class="page-field">
          <span>替代文本</span>
          <input
            type="text"
            data-easter-photo-alt
            maxlength="200"
            value="${escapeHtml(alt)}"
          />
        </label>
        <label class="page-field full">
          <span>照片说明</span>
          <textarea data-easter-photo-note maxlength="300" rows="2">${escapeHtml(photo.note || '')}</textarea>
        </label>
      </div>
      <div class="easter-photo-editor-actions">
        <button type="button" data-easter-photo-action="up" title="上移">↑</button>
        <button type="button" data-easter-photo-action="down" title="下移">↓</button>
        <button type="button" data-easter-photo-action="remove" title="移除">删除</button>
      </div>
    </article>
  `;
}

function easterPickerItemMarkup(item, { builtin = false } = {}) {
  const mediaId = builtin ? '' : String(item.id || '');
  const name = builtin
    ? item.caption || '内置照片'
    : item.original_name || item.filename || `图库照片 ${item.id}`;
  const alt = builtin ? item.alt || name : item.original_name || name;
  const srcset = item.srcset ? ` srcset="${escapeHtml(item.srcset)}" sizes="180px"` : '';
  return `
    <button
      class="easter-picker-item"
      type="button"
      data-easter-pick
      data-media-id="${escapeHtml(mediaId)}"
      data-url="${escapeHtml(item.url)}"
      data-srcset="${escapeHtml(item.srcset || '')}"
      data-width="${Number(item.width) || 0}"
      data-height="${Number(item.height) || 0}"
      data-name="${escapeHtml(name)}"
      data-alt="${escapeHtml(alt)}"
      title="${escapeHtml(name)}"
    >
      <img src="${escapeHtml(item.url)}"${srcset} alt="" loading="lazy" />
      <span class="easter-picker-name">${escapeHtml(name)}</span>
      <small data-easter-picker-state>点击添加</small>
    </button>
  `;
}

function easterPhotoSelected(mediaId, url) {
  return $$('[data-easter-photo-item]').some((item) => {
    if (mediaId) {
      return item.dataset.mediaId === String(mediaId);
    }
    return item.dataset.url === url;
  });
}

function syncEasterPhotoUi() {
  const items = $$('[data-easter-photo-item]');
  const count = items.length;
  $$('[data-easter-photo-count]').forEach((node) => {
    node.textContent = String(count);
  });
  $$('[data-easter-pick]').forEach((button) => {
    const selected = easterPhotoSelected(button.dataset.mediaId || '', button.dataset.url || '');
    button.disabled = selected;
    button.classList.toggle('is-selected', selected);
    const stateLabel = button.querySelector('[data-easter-picker-state]');
    if (stateLabel) {
      stateLabel.textContent = selected ? '已添加' : '点击添加';
    }
  });
  const empty = $('[data-easter-photo-empty]');
  if (empty) {
    empty.hidden = count > 0;
  }
  const uploadInput = $('[data-easter-upload-input]');
  if (uploadInput) {
    uploadInput.disabled = count >= EASTER_EGG_PHOTO_LIMIT;
  }
}

function renumberEasterPhotos() {
  const list = $('[data-easter-photo-list]');
  if (list) {
    $$('[data-easter-photo-item]', list).forEach((item, index) => {
      const label = item.querySelector('[data-easter-photo-index]');
      if (label) {
        label.textContent = `照片 ${index + 1}`;
      }
    });
  }
  syncEasterPhotoUi();
}

function appendEasterPhoto(photo, { focus = false } = {}) {
  const list = $('[data-easter-photo-list]');
  const normalized = normalizeEasterPhoto(photo);
  if (!list || !normalized) {
    return false;
  }
  const currentCount = $$('[data-easter-photo-item]', list).length;
  if (currentCount >= EASTER_EGG_PHOTO_LIMIT) {
    return false;
  }
  if (easterPhotoSelected(normalized.media_id, normalized.url)) {
    return false;
  }
  list.insertAdjacentHTML('beforeend', easterPhotoItemMarkup(normalized, currentCount));
  renumberEasterPhotos();
  if (focus) {
    list.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  return true;
}

function appendEasterGalleryItem(media) {
  const picker = $('[data-easter-gallery-picker]');
  if (!picker || !media?.id || !media?.url) {
    return;
  }
  const mediaId = String(media.id);
  if ($$('[data-easter-pick]', picker).some((button) => button.dataset.mediaId === mediaId)) {
    return;
  }
  picker.querySelector('[data-easter-picker-empty]')?.remove();
  picker.insertAdjacentHTML('beforeend', easterPickerItemMarkup(media));
  const total = $('[data-easter-gallery-total]');
  if (total) {
    const next = Number(total.dataset.count || 0) + 1;
    total.dataset.count = String(next);
    total.textContent = `图库 ${next} / ${Number(total.dataset.limit || 0) || next}`;
  }
  syncEasterPhotoUi();
}

async function renderEasterEgg() {
  setHeader('彩蛋页设置', 'EASTER EGG');
  const data = await request('/easter-egg');
  const page = data.page || null;
  if (!page) {
    throw new Error('彩蛋页配置不存在');
  }
  const gallery = data.gallery || {};
  const galleryItems = sortGalleryItems(
    Array.isArray(gallery.items) ? gallery.items : [],
    'uploaded-desc',
  );
  const builtinPhotos = Array.isArray(data.builtin_photos) ? data.builtin_photos : [];
  const galleryLimit = Number(gallery.limit) || 100;
  state.easterEgg = {
    page,
    galleryItems,
    galleryLimit,
    builtinPhotos,
  };
  const config = page.draft_data || page.data || {};
  const photos = (Array.isArray(config.photos) ? config.photos : [])
    .map(normalizeEasterPhoto)
    .filter(Boolean);
  const hasDraft = Boolean(page.has_draft);
  const galleryPicker = galleryItems.length
    ? galleryItems.map((item) => easterPickerItemMarkup(item)).join('')
    : '<p class="easter-picker-empty" data-easter-picker-empty>图库中还没有上传照片，可在上方直接上传。</p>';
  const builtinPicker = builtinPhotos
    .map((item) => easterPickerItemMarkup(item, { builtin: true }))
    .join('');

  $('[data-view-root]').innerHTML = `
    <form data-easter-form>
      <section class="admin-card">
        <div class="admin-list-head">
          <div>
            <p class="eyebrow">EASTER EGG STUDIO</p>
            <h2>彩蛋页设置</h2>
            <p class="admin-muted">编辑隐藏彩蛋页的文案与照片墙。保存草稿不会影响公开页面，发布后立即生效。</p>
          </div>
          <div class="admin-actions">
            <a class="btn btn-ghost btn-sm" href="/easter-egg" target="_blank" rel="noopener">打开彩蛋页</a>
            <button class="btn btn-ghost btn-sm" type="button" data-easter-discard-draft ${hasDraft ? '' : 'hidden'}>丢弃草稿</button>
            <button class="btn btn-ghost btn-sm" type="button" data-easter-preview>预览草稿</button>
            <button class="btn btn-secondary btn-sm" type="button" data-easter-save="draft">保存草稿</button>
            <button class="btn btn-primary btn-sm" type="button" data-easter-save="publish">发布</button>
          </div>
        </div>
        <div class="easter-editor-meta">
          <span class="admin-badge" data-tone="${hasDraft ? 'warn' : 'ok'}">${hasDraft ? '有未发布草稿' : '已发布'}</span>
          <span class="admin-muted">版本 ${escapeHtml(page.version ?? '—')}</span>
          <span class="admin-muted">公开更新：${escapeHtml(formatTime(page.updated_at))}</span>
          <span class="admin-muted">草稿更新：${escapeHtml(formatTime(page.draft_updated_at))}</span>
        </div>
      </section>

      <section class="admin-card">
        <h2>首屏文案</h2>
        <div class="page-editor-grid">
          ${easterFieldMarkup(config, 'eyebrow', '顶部眉题', { maxLength: 80 })}
          ${easterFieldMarkup(config, 'title', '主标题前半段', { maxLength: 80 })}
          ${easterFieldMarkup(config, 'title_highlight', '高亮标题', { maxLength: 80 })}
          ${easterFieldMarkup(config, 'hero_primary_label', '照片墙按钮', { maxLength: 40 })}
          ${easterFieldMarkup(config, 'shuffle_label', '随机排列按钮', { maxLength: 40 })}
          ${easterFieldMarkup(config, 'lead', '首屏说明', {
            textarea: true,
            full: true,
            maxLength: 1200,
          })}
        </div>
      </section>

      <section class="admin-card">
        <h2>印章与照片墙</h2>
        <div class="page-editor-grid">
          ${easterFieldMarkup(config, 'stamp_top', '印章顶部', { maxLength: 80 })}
          ${easterFieldMarkup(config, 'stamp_number', '印章数字', { maxLength: 16 })}
          ${easterFieldMarkup(config, 'stamp_bottom', '印章底部', { maxLength: 80, full: true })}
          ${easterFieldMarkup(config, 'wall_eyebrow', '照片墙眉题', { maxLength: 80 })}
          ${easterFieldMarkup(config, 'wall_title', '照片墙标题', { maxLength: 120 })}
          ${easterFieldMarkup(config, 'wall_note', '照片墙提示', {
            textarea: true,
            full: true,
            maxLength: 240,
            required: false,
          })}
        </div>
      </section>

      <section class="admin-card">
        <h2>结尾区域</h2>
        <div class="page-editor-grid">
          ${easterFieldMarkup(config, 'outro_eyebrow', '结尾眉题', { maxLength: 80 })}
          ${easterFieldMarkup(config, 'outro_title', '结尾标题', { maxLength: 160 })}
          ${easterFieldMarkup(config, 'outro_note', '结尾说明', {
            textarea: true,
            full: true,
            maxLength: 400,
            required: false,
          })}
          ${easterFieldMarkup(config, 'outro_button', '返回主页按钮', {
            maxLength: 60,
            full: true,
          })}
        </div>
      </section>

      <section class="admin-card">
        <div class="admin-list-head">
          <div>
            <h2>彩蛋照片 <span class="admin-badge" data-tone="muted"><span data-easter-photo-count>${photos.length}</span> / ${EASTER_EGG_PHOTO_LIMIT}</span></h2>
            <p class="admin-muted">照片可来自图库上传图片或站点内置图片。调整顺序、标题和说明后，保存或发布即可生效。</p>
          </div>
          <div class="admin-actions">
            <label class="btn btn-secondary btn-sm easter-upload-button">
              <span>上传并添加照片</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                data-easter-upload-input
              />
            </label>
            <a class="btn btn-ghost btn-sm" href="#/gallery">打开图库</a>
          </div>
        </div>
        <p class="gallery-upload-status" data-easter-upload-status role="status"></p>
        <div class="easter-photo-editor-list" data-easter-photo-list>
          ${photos.map(easterPhotoItemMarkup).join('')}
        </div>
        <p class="easter-editor-empty" data-easter-photo-empty ${photos.length ? 'hidden' : ''}>
          还没有彩蛋照片，可从下方图库选择或直接上传。
        </p>
      </section>

      <section class="admin-card">
        <div class="admin-list-head">
          <div>
            <h2>从图库选择照片</h2>
            <p class="admin-muted">已添加的照片会显示“已添加”，移除后可再次选择。</p>
          </div>
        </div>
        <div class="easter-picker-section">
          <h3>
            图库上传照片
            <span
              class="admin-badge"
              data-tone="muted"
              data-easter-gallery-total
              data-count="${galleryItems.length}"
              data-limit="${galleryLimit}"
            >图库 ${galleryItems.length} / ${galleryLimit}</span>
          </h3>
          <div class="easter-picker-grid" data-easter-gallery-picker>${galleryPicker}</div>
        </div>
        <div class="easter-picker-section">
          <h3>站点内置照片</h3>
          <div class="easter-picker-grid">${builtinPicker}</div>
        </div>
      </section>
    </form>
  `;
  renumberEasterPhotos();
}

function readEasterEggFormData() {
  const form = $('[data-easter-form]');
  if (!form) {
    throw new Error('彩蛋页表单不存在');
  }
  const data = {};
  $$('[data-easter-field]', form).forEach((input) => {
    data[input.dataset.easterField] = input.value.trim();
  });
  data.photos = $$('[data-easter-photo-item]', form).map((item) => ({
    media_id: item.dataset.mediaId ? Number(item.dataset.mediaId) : null,
    url: item.dataset.url || '',
    srcset: item.dataset.srcset || '',
    width: Number(item.dataset.width) || 0,
    height: Number(item.dataset.height) || 0,
    caption: item.querySelector('[data-easter-photo-caption]')?.value.trim() || '',
    alt: item.querySelector('[data-easter-photo-alt]')?.value.trim() || '',
    note: item.querySelector('[data-easter-photo-note]')?.value.trim() || '',
  }));
  return data;
}

async function persistEasterEgg(action) {
  if (!state.easterEgg.page) {
    throw new Error('彩蛋页配置尚未加载');
  }
  return mutate('/easter-egg', 'PUT', {
    data: readEasterEggFormData(),
    version: state.easterEgg.page.version,
    action,
  });
}

async function saveEasterEggView(action) {
  const form = $('[data-easter-form]');
  if (form && !form.reportValidity()) {
    setStatus('[data-view-status]', '请检查彩蛋页表单中的必填项。', 'error');
    return null;
  }
  try {
    const item = await persistEasterEgg(action);
    state.easterEgg.page = item;
    await renderEasterEgg();
    setStatus(
      '[data-view-status]',
      action === 'publish' ? '彩蛋页已发布。' : '彩蛋页草稿已保存。',
      'ok',
    );
    return item;
  } catch (error) {
    setStatus('[data-view-status]', error.message, 'error');
    return null;
  }
}

async function discardEasterEggDraft() {
  const confirmed = await confirmDialog({
    eyebrow: 'DISCARD DRAFT',
    title: '丢弃彩蛋页未发布草稿？',
    message: '编辑区将恢复为当前线上版本，公开彩蛋页不会受到影响。',
    confirmLabel: '丢弃草稿',
    cancelLabel: '继续编辑',
  });
  if (!confirmed) {
    return;
  }
  try {
    await mutate('/easter-egg/draft', 'DELETE', {
      version: state.easterEgg.page?.version,
    });
    await renderEasterEgg();
    setStatus('[data-view-status]', '彩蛋页草稿已丢弃，已恢复为线上版本。', 'ok');
  } catch (error) {
    setStatus('[data-view-status]', error.message, 'error');
  }
}

async function previewEasterEgg() {
  const form = $('[data-easter-form]');
  if (form && !form.reportValidity()) {
    setStatus('[data-view-status]', '请检查彩蛋页表单中的必填项。', 'error');
    return;
  }
  const popup = window.open('about:blank', '_blank');
  try {
    const item = await persistEasterEgg('draft');
    state.easterEgg.page = item;
    const result = await mutate('/preview-token', 'POST', {
      kind: 'pages',
      key: 'easter_egg',
    });
    await renderEasterEgg();
    if (popup) {
      popup.location.replace(result.url);
      setStatus('[data-view-status]', '已保存草稿并在新标签页打开预览。', 'ok');
    } else {
      setStatus('[data-view-status]', `预览链接：${result.url}`, 'ok');
    }
  } catch (error) {
    popup?.close();
    setStatus('[data-view-status]', error.message, 'error');
  }
}

async function handleEasterEggUpload(input) {
  const files = Array.from(input.files || []);
  input.value = '';
  if (!files.length) {
    return;
  }
  const status = $('[data-easter-upload-status]');
  const failures = [];
  let added = 0;
  input.disabled = true;
  try {
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const currentCount = $$('[data-easter-photo-item]').length;
      if (currentCount >= EASTER_EGG_PHOTO_LIMIT) {
        failures.push(`${file.name}（已达到 ${EASTER_EGG_PHOTO_LIMIT} 张上限）`);
        break;
      }
      if (status) {
        status.dataset.tone = '';
        status.textContent = `正在上传 ${index + 1} / ${files.length}：${file.name}`;
      }
      try {
        const media = await uploadMediaFile(file);
        appendEasterGalleryItem(media);
        const originalName = String(media.original_name || media.filename || '彩蛋照片');
        const caption =
          originalName
            .replace(/\.[^.]+$/, '')
            .trim()
            .slice(0, 80) || '彩蛋照片';
        const appended = appendEasterPhoto(
          {
            media_id: media.id,
            url: media.url,
            srcset: media.srcset || '',
            width: media.width,
            height: media.height,
            alt: media.original_name || caption,
            caption,
            note: '',
          },
          { focus: true },
        );
        if (appended) {
          added += 1;
        } else {
          failures.push(`${file.name}（已在彩蛋照片中）`);
        }
      } catch (error) {
        failures.push(`${file.name}（${error.message}）`);
      }
    }
    const summary = added
      ? `已上传并添加 ${added} 张照片${failures.length ? `；未添加：${summarizeMessages(failures)}` : ''}。记得保存或发布。`
      : `没有照片被添加${failures.length ? `：${summarizeMessages(failures)}` : ''}。`;
    if (status) {
      status.textContent = summary;
      status.dataset.tone = failures.length ? 'error' : 'ok';
    }
    setStatus('[data-view-status]', summary, failures.length ? 'error' : 'ok');
  } finally {
    syncEasterPhotoUi();
  }
}

async function renderGallery() {
  setHeader('图库与页面背景', 'MEDIA LIBRARY');
  const data = await request('/gallery');
  const items = Array.isArray(data.items) ? data.items : [];
  const heroes = data.heroes || {};
  const limit = Number(data.limit) || 100;
  const remaining = Math.max(0, limit - items.length);
  const sortedItems = sortGalleryItems(items, state.gallerySort);
  const sortOptions = GALLERY_SORT_OPTIONS.map(
    ([value, label]) =>
      `<option value="${value}"${state.gallerySort === value ? ' selected' : ''}>${escapeHtml(label)}</option>`,
  ).join('');

  if (!HERO_PAGE_LABELS[state.heroEditorKey]) {
    state.heroEditorKey = 'home';
  }
  const studioKey = state.heroEditorKey;
  const studioConf = HERO_PAGE_LABELS[studioKey];
  const studioHero = heroes[studioKey] || null;
  const studioPosition = heroPosition(studioHero);
  const studioDefaults = heroDefaultPosition(studioHero);
  const studioStops = heroMaskStops(studioPosition.maskWidth);
  const studioHasHero = Boolean(studioHero?.url);
  const studioMediaId = studioHero?.id ? String(studioHero.id) : '';

  const studioTabs = Object.entries(HERO_PAGE_LABELS)
    .map(([key, conf]) => {
      const hero = heroes[key];
      const active = key === studioKey;
      return `
        <button
          class="hero-studio-tab${active ? ' is-active' : ''}"
          type="button"
          role="tab"
          aria-selected="${active}"
          data-hero-studio-tab="${key}"
        >
          ${heroPreviewHtml(hero, key)}
          <span>
            <strong>${escapeHtml(conf.label)}</strong>
            <small>${hero?.url ? '图库背景' : '默认背景'}</small>
          </span>
        </button>
      `;
    })
    .join('');

  const defaultPicker = `
    <button
      class="hero-picker-item${studioHasHero ? '' : ' is-active'}"
      type="button"
      data-hero-pick=""
      title="使用站点默认背景"
    >
      <img src="${escapeHtml(studioConf.defaultImage)}" alt="" loading="lazy" />
      <span>使用默认图</span>
    </button>
  `;
  const galleryPicker = sortedItems
    .map((item) => {
      const active = studioHasHero && String(studioHero.id) === String(item.id);
      const srcset = item.srcset ? ` srcset="${escapeHtml(item.srcset)}" sizes="160px"` : '';
      return `
        <button
          class="hero-picker-item${active ? ' is-active' : ''}"
          type="button"
          data-hero-pick="${item.id}"
          title="${escapeHtml(item.original_name || item.filename)}"
        >
          <img src="${escapeHtml(item.url)}"${srcset} alt="" loading="lazy" />
          <span>${escapeHtml(item.original_name || item.filename)}</span>
        </button>
      `;
    })
    .join('');

  const stageImage = studioHero?.url || studioConf.defaultImage;
  const stageSrcset = studioHero?.srcset
    ? ` srcset="${escapeHtml(studioHero.srcset)}" sizes="(max-width: 1080px) 100vw, 70vw"`
    : '';
  const studioCurrentLabel = studioHasHero
    ? `当前背景：${escapeHtml(studioHero.original_name || studioHero.filename)}`
    : '当前使用站点默认图';
  const studioTitle = Array.isArray(studioConf.titleLines)
    ? studioConf.titleLines
        .map((line, index) =>
          index === 1
            ? `<span class="hero-studio-highlight">${escapeHtml(line)}</span>`
            : `<span>${escapeHtml(line)}</span>`,
        )
        .join('')
    : escapeHtml(studioConf.title);

  const galleryCards = sortedItems
    .map((item) => {
      const usage = [];
      if (item.used_by_content) {
        usage.push('正文 / 封面');
      }
      for (const key of item.used_pages || []) {
        usage.push(PAGE_USAGE_LABELS[key] || key);
      }
      const usageBadge = usage.length
        ? `<span class="admin-badge" data-tone="warn">使用中：${escapeHtml(usage.join('、'))}</span>`
        : '<span class="admin-badge" data-tone="muted">未使用</span>';
      const srcset = item.srcset
        ? ` srcset="${escapeHtml(item.srcset)}" sizes="(max-width: 640px) 50vw, 220px"`
        : '';
      const dimensions = item.width && item.height ? `${item.width}×${item.height}` : '尺寸未知';
      return `
        <article class="gallery-item">
          <div class="gallery-thumb">
            <img src="${escapeHtml(item.url)}"${srcset} alt="${escapeHtml(item.original_name || '图库图片')}" loading="lazy" />
          </div>
          <div class="gallery-item-body">
            <div class="gallery-item-title" title="${escapeHtml(item.original_name || item.filename)}">${escapeHtml(item.original_name || item.filename)}</div>
            <div class="admin-muted">${dimensions} · ${formatBytes(item.bytes)}</div>
            <div class="gallery-item-usage">${usageBadge}</div>
            <form class="gallery-rename-form" data-gallery-rename-form="${item.id}" hidden>
              <input
                type="text"
                name="original_name"
                maxlength="120"
                value="${escapeHtml(item.original_name || item.filename)}"
                aria-label="图片名称"
                required
              />
              <div class="gallery-rename-actions">
                <button class="btn btn-primary btn-sm" type="submit">保存</button>
                <button class="btn btn-ghost btn-sm" type="button" data-gallery-rename-cancel>取消</button>
              </div>
            </form>
          </div>
          <div class="gallery-item-actions">
            <button class="btn btn-ghost btn-sm" type="button" data-gallery-rename="${item.id}">改名</button>
            <button
              class="btn btn-ghost btn-sm"
              type="button"
              data-gallery-delete="${item.id}"
              ${item.in_use ? 'disabled title="正在被内容或页面背景使用，请先解除引用"' : ''}
            >删除</button>
          </div>
        </article>
      `;
    })
    .join('');

  $('[data-view-root]').innerHTML = `
    <section class="admin-card hero-studio-card">
      <div class="admin-list-head">
        <div>
          <p class="eyebrow">VISUAL HERO EDITOR</p>
          <h2>整体页面背景配置</h2>
          <p class="admin-muted">先选择页面，再在左侧大图预览中直接拖动背景图调整构图，拖动粉色竖线调整左侧渐变范围。未设置自定义默认时，更换背景图会自动完整适配；点击「设为默认」后，更换背景图和「恢复默认」都会使用该页面的默认构图。右侧可点击缩略图切换背景图，方向键可微调，按住 Shift 每次移动 5%。</p>
        </div>
        <span class="admin-badge" data-tone="ok">图库 ${items.length} / ${limit}</span>
      </div>
      <div class="hero-studio-tabs" role="tablist" aria-label="选择要配置的页面">${studioTabs}</div>
      <div class="hero-studio-grid">
        <div class="hero-studio-preview">
          <div
            class="hero-studio-stage"
            data-hero-studio-stage="${studioKey}"
            data-preview-theme="${state.heroPreviewTheme}"
          >
            <div
              class="hero-studio-backdrop is-draggable"
              data-hero-drag-surface="${studioKey}"
              data-media-id="${studioMediaId}"
              data-position-x="${studioPosition.x}"
              data-position-y="${studioPosition.y}"
              data-mask-width="${studioPosition.maskWidth}"
              data-zoom="${studioPosition.zoom}"
              data-fit-mode="${studioPosition.fit}"
              data-default-x="${studioDefaults.x}"
              data-default-y="${studioDefaults.y}"
              data-default-mask="${studioDefaults.maskWidth}"
              data-default-zoom="${studioDefaults.zoom}"
              data-default-fit="${studioDefaults.fit}"
              data-default-custom="${studioDefaults.isCustom ? '1' : '0'}"
              tabindex="0"
              role="group"
              aria-label="拖动或使用方向键调整背景图位置"
            >
              <img
                data-hero-studio-image
                src="${escapeHtml(stageImage)}"
                ${stageSrcset}
                alt=""
                data-image-width="${studioHero?.width || ''}"
                data-image-height="${studioHero?.height || ''}"
                draggable="false"
              />
            </div>
            <div
              class="hero-studio-mask"
              aria-hidden="true"
              style="--studio-mask-solid-stop:${studioStops.solid.toFixed(2)}%;--studio-mask-strong-stop:${studioStops.strong.toFixed(2)}%;--studio-mask-soft-stop:${studioStops.soft.toFixed(2)}%;--studio-mask-faint-stop:${studioStops.faint.toFixed(2)}%;--studio-mask-end:${studioStops.end.toFixed(2)}%"
            ></div>
            <div class="hero-studio-copy" aria-hidden="true">
              <p class="eyebrow">${escapeHtml(studioConf.eyebrow)}</p>
              <h3>${studioTitle}</h3>
              <p>${escapeHtml(studioConf.lead)}</p>
            </div>
            <div
              class="hero-studio-mask-handle"
              data-hero-mask-handle
              role="slider"
              tabindex="0"
              aria-label="调整左侧渐变范围"
              aria-orientation="horizontal"
              aria-valuemin="25"
              aria-valuemax="95"
              aria-valuenow="${studioPosition.maskWidth}"
              aria-valuetext="渐变范围 ${studioPosition.maskWidth}%"
              title="拖动调整左侧渐变范围"
              style="left:${studioPosition.maskWidth}%"
            ></div>
            <span class="hero-studio-hint">拖动图片调整构图 · 拖动竖线调整渐变</span>
          </div>
          <div class="hero-studio-toolbar">
            <div class="hero-studio-meta">
              <span class="admin-badge" data-tone="${studioHasHero ? 'ok' : 'muted'}">${studioHasHero ? '图库背景' : '默认背景'}</span>
              <span class="hero-studio-current">${studioCurrentLabel}</span>
              <span class="hero-studio-readout" data-hero-position-readout>水平 ${studioPosition.x}% · 垂直 ${studioPosition.y}% · 渐变 ${studioPosition.maskWidth}% · 缩放 ${studioPosition.zoom}% · ${studioPosition.fit === 'contain' ? '完整适配' : '铺满裁切'}</span>
            </div>
            <div class="hero-studio-fit" role="group" aria-label="背景适配方式">
              <button
                class="hero-studio-fit-btn${studioPosition.fit === 'contain' ? ' is-active' : ''}"
                type="button"
                data-hero-fit-mode="contain"
                aria-pressed="${studioPosition.fit === 'contain'}"
                title="以 100% 显示整张图片，不裁切"
              >完整适配</button>
              <button
                class="hero-studio-fit-btn${studioPosition.fit === 'cover' ? ' is-active' : ''}"
                type="button"
                data-hero-fit-mode="cover"
                aria-pressed="${studioPosition.fit === 'cover'}"
                title="铺满整个抬头页，必要时裁切边缘"
              >铺满裁切</button>
            </div>
            <label class="hero-studio-zoom">
              <span>图片缩放</span>
              <input
                type="range"
                min="${HERO_ZOOM_MIN}"
                max="${HERO_ZOOM_MAX}"
                step="1"
                value="${studioPosition.zoom}"
                data-hero-zoom-input
                aria-label="图片缩放，100% 为无额外放大"
              />
              <output data-hero-zoom-readout>${studioPosition.zoom}%</output>
            </label>
            <div class="admin-actions">
              <button class="btn btn-ghost btn-sm" type="button" data-hero-preview-theme>预览：${state.heroPreviewTheme === 'dark' ? '深色' : '浅色'}</button>
              <a class="btn btn-secondary btn-sm" href="${escapeHtml(studioConf.path)}" target="_blank" rel="noopener">打开页面</a>
              <button class="btn btn-secondary btn-sm" type="button" data-hero-position-save>保存构图</button>
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                data-hero-default-save
                title="将当前水平、垂直、渐变、缩放与适配方式设为${studioConf.label}的默认构图"
              >设为默认</button>
              <button
                class="btn btn-ghost btn-sm"
                type="button"
                data-hero-position-reset
                title="${studioDefaults.isCustom ? '恢复管理台设定的自定义默认构图' : '恢复系统默认构图'}"
              >恢复默认</button>
            </div>
          </div>
        </div>
        <aside class="hero-studio-picker" aria-label="选择背景图片">
          <div>
            <h3>选择背景图</h3>
            <p class="admin-muted">${
              studioHasHero
                ? '点击其它缩略图可直接替换当前页面背景。'
                : '当前使用默认图，可点击图库图片替换；默认图也可以调整构图和渐变范围。'
            }</p>
          </div>
          <div class="hero-studio-picker-grid">${defaultPicker}${galleryPicker}</div>
        </aside>
      </div>
    </section>

    <section class="admin-card">
      <div class="admin-list-head">
        <div>
          <h2>图库</h2>
          <p class="admin-muted">最多保存 ${limit} 张图片，当前还可新增 ${remaining} 张。支持 PNG / JPEG / WebP，单张不超过 2MB；上传后自动转 WebP、去重并生成响应式变体。</p>
        </div>
        <label class="gallery-sort-label">
          排序方式
          <select data-gallery-sort>${sortOptions}</select>
        </label>
      </div>
      <form class="gallery-upload-form" data-gallery-upload>
        <input type="file" name="files" accept="image/png,image/jpeg,image/webp" multiple data-gallery-file-input />
        <button class="btn btn-primary btn-sm" type="submit" ${remaining === 0 ? 'disabled' : ''}>上传到图库</button>
      </form>
      <progress class="gallery-upload-progress" data-gallery-upload-progress max="1" value="0" hidden></progress>
      <p class="gallery-upload-status" data-gallery-upload-status role="status"></p>
      <p class="admin-muted gallery-upload-hint">正文、封面和页面背景共用这份媒体库；正在使用的图片需要先解除引用才能删除。</p>
      <div class="gallery-grid">${galleryCards || '<p class="admin-empty">图库还是空的，先上传几张社团活动或项目照片。</p>'}</div>
    </section>
  `;
  bindHeroStudio();
}

const GALLERY_MAX_BYTES = 2 * 1024 * 1024;
const GALLERY_MAX_PIXELS = 24_000_000;

async function detectGalleryFormat(file) {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (
    header.length >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  ) {
    return 'png';
  }
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'jpeg';
  }
  if (
    header.length >= 12 &&
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return 'webp';
  }
  return '';
}

function loadGalleryImageFromUrl(url, release) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve({
        image,
        url,
        width: image.naturalWidth,
        height: image.naturalHeight,
        release,
      });
    };
    image.onerror = () => {
      release();
      reject(new Error('图片无法解码或已损坏'));
    };
    image.src = url;
  });
}

function readGalleryFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('图片无法读取'));
    reader.readAsDataURL(file);
  });
}

async function loadGalleryImage(file) {
  try {
    const url = URL.createObjectURL(file);
    return await loadGalleryImageFromUrl(url, () => URL.revokeObjectURL(url));
  } catch {
    const dataUrl = await readGalleryFileAsDataUrl(file);
    return loadGalleryImageFromUrl(dataUrl, () => {});
  }
}

async function inspectGalleryFile(file) {
  if (!file || !file.size) {
    return { kind: 'invalid', reason: '文件为空' };
  }
  const format = await detectGalleryFormat(file).catch(() => '');
  if (!format) {
    return { kind: 'invalid', reason: '格式不支持，仅支持 PNG / JPEG / WebP' };
  }
  try {
    const loaded = await loadGalleryImage(file);
    const { width, height } = loaded;
    loaded.release();
    if (!width || !height) {
      return { kind: 'invalid', reason: '图片尺寸无效' };
    }
    const oversized = file.size > GALLERY_MAX_BYTES;
    if (!oversized && width * height > GALLERY_MAX_PIXELS) {
      return { kind: 'invalid', reason: '像素超过 2400 万' };
    }
    return {
      kind: oversized ? 'oversize' : 'ok',
      width,
      height,
      format,
    };
  } catch (error) {
    return { kind: 'invalid', reason: error.message || '图片无法解码或已损坏' };
  }
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
}

async function compressGalleryFile(file) {
  const loaded = await loadGalleryImage(file);
  try {
    const scale = Math.min(1, 1920 / Math.max(loaded.width, loaded.height));
    let width = Math.max(1, Math.round(loaded.width * scale));
    let height = Math.max(1, Math.round(loaded.height * scale));
    let quality = 0.86;

    for (let attempt = 0; attempt < 16; attempt += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) {
        return null;
      }
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(loaded.image, 0, 0, width, height);

      let blob = await canvasToBlob(canvas, 'image/webp', quality);
      if (!blob || blob.type !== 'image/webp') {
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      }
      if (!blob) {
        return null;
      }
      if (blob.size <= GALLERY_MAX_BYTES) {
        return blob;
      }

      if (quality > 0.58) {
        quality = Math.max(0.54, quality - 0.08);
      } else {
        width = Math.max(1, Math.round(width * 0.82));
        height = Math.max(1, Math.round(height * 0.82));
        quality = 0.76;
      }
    }
    return null;
  } finally {
    loaded.release();
  }
}

function summarizeMessages(messages, max = 3) {
  if (!messages.length) {
    return '';
  }
  const shown = messages.slice(0, max).join('；');
  return messages.length > max ? `${shown}；另有 ${messages.length - max} 项` : shown;
}

async function uploadGalleryFiles(form) {
  const input = form.querySelector('[data-gallery-file-input]');
  const files = Array.from(input?.files || []);
  if (!files.length) {
    setStatus('[data-view-status]', '请先选择要上传的图片。', 'error');
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  const progress = $('[data-gallery-upload-progress]');
  const uploadStatus = $('[data-gallery-upload-status]');
  const sortSelect = $('[data-gallery-sort]');
  const originalLabel = button?.textContent || '上传到图库';
  input.disabled = true;
  if (sortSelect) {
    sortSelect.disabled = true;
  }
  if (button) {
    button.disabled = true;
    button.textContent = '上传中…';
  }
  if (progress) {
    progress.hidden = false;
    progress.max = files.length;
    progress.value = 0;
  }

  let uploaded = 0;
  let compressed = 0;
  let skippedOversize = 0;
  const failures = [];
  const invalidFiles = [];
  try {
    const inspections = [];
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const progressText = `正在检查 ${index + 1} / ${files.length}：${file.name}`;
      if (uploadStatus) {
        uploadStatus.dataset.tone = '';
        uploadStatus.textContent = progressText;
      }
      setStatus('[data-view-status]', progressText);
      const inspection = await inspectGalleryFile(file);
      inspections.push(inspection);
      if (inspection.kind === 'invalid') {
        invalidFiles.push({ file, reason: inspection.reason });
      }
      if (progress) {
        progress.value = index + 1;
      }
    }

    const oversized = files
      .map((file, index) => ({ file, inspection: inspections[index] }))
      .filter((item) => item.inspection.kind === 'oversize');
    let compressOversized = false;
    if (oversized.length) {
      const oversizedNames = summarizeMessages(
        oversized.map((item) => `${item.file.name}（${formatBytes(item.file.size)}）`),
      );
      if (uploadStatus) {
        uploadStatus.dataset.tone = '';
        uploadStatus.textContent = `检测到 ${oversized.length} 张超过 2MB 的图片，等待选择处理方式…`;
      }
      compressOversized = await confirmDialog({
        eyebrow: 'OVERSIZE IMAGES',
        title: `发现 ${oversized.length} 张超过 2MB 的图片`,
        message: `${oversizedNames}。选择“压缩并上传”会自动降低分辨率并压缩到 2MB 以下；选择“跳过超限图”将只上传其余合规图片。`,
        confirmLabel: '压缩并上传',
        cancelLabel: '跳过超限图',
      });
      if (!compressOversized) {
        skippedOversize = oversized.length;
      }
    }

    if (progress) {
      progress.value = 0;
      progress.max = files.length;
    }
    let limitReachedAt = -1;
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const inspection = inspections[index];
      if (inspection.kind === 'invalid') {
        if (progress) {
          progress.value = index + 1;
        }
        continue;
      }
      if (inspection.kind === 'oversize' && !compressOversized) {
        if (progress) {
          progress.value = index + 1;
        }
        continue;
      }

      const actionText =
        inspection.kind === 'oversize'
          ? `正在压缩并上传 ${index + 1} / ${files.length}：${file.name}`
          : `正在上传 ${index + 1} / ${files.length}：${file.name}`;
      if (uploadStatus) {
        uploadStatus.dataset.tone = '';
        uploadStatus.textContent = actionText;
      }
      setStatus('[data-view-status]', actionText);
      try {
        let uploadFile = file;
        let didCompress = false;
        if (inspection.kind === 'oversize') {
          const blob = await compressGalleryFile(file);
          if (!blob) {
            throw new Error('自动压缩后仍超过 2MB');
          }
          const extension = blob.type === 'image/webp' ? '.webp' : '.jpg';
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
          uploadFile = new File([blob], `${baseName}${extension}`, {
            type: blob.type,
            lastModified: Date.now(),
          });
          didCompress = true;
        }
        await uploadMediaFile(uploadFile);
        uploaded += 1;
        if (didCompress) {
          compressed += 1;
        }
      } catch (error) {
        failures.push(`${file.name}（${error.message}）`);
        if (error.code === 'gallery_limit_reached') {
          limitReachedAt = index;
          break;
        }
      }
      if (progress) {
        progress.value = index + 1;
      }
    }

    if (limitReachedAt >= 0) {
      for (let index = limitReachedAt + 1; index < files.length; index += 1) {
        const inspection = inspections[index];
        if (inspection.kind === 'invalid') {
          continue;
        }
        if (inspection.kind === 'oversize' && !compressOversized) {
          continue;
        }
        failures.push(`${files[index].name}（图库已达上限）`);
      }
    }

    const summaryParts = [
      `成功 ${uploaded} 张${compressed ? `（其中自动压缩 ${compressed} 张）` : ''}`,
    ];
    if (skippedOversize) {
      summaryParts.push(`按选择跳过超限 ${skippedOversize} 张`);
    }
    if (invalidFiles.length) {
      summaryParts.push(
        `不合规不予上传 ${invalidFiles.length} 张：${summarizeMessages(
          invalidFiles.map((item) => `${item.file.name}（${item.reason}）`),
        )}`,
      );
    }
    if (failures.length) {
      summaryParts.push(`失败 ${failures.length} 张：${summarizeMessages(failures)}`);
    }
    const summary = `批量处理完成：${summaryParts.join('；')}`;
    const hasError = invalidFiles.length > 0 || failures.length > 0;
    await renderGallery();
    const finalStatus = $('[data-gallery-upload-status]');
    if (finalStatus) {
      finalStatus.textContent = summary;
      finalStatus.dataset.tone = hasError ? 'error' : skippedOversize ? '' : 'ok';
    }
    setStatus('[data-view-status]', summary, hasError ? 'error' : skippedOversize ? '' : 'ok');
  } catch (error) {
    if (uploaded) {
      await renderGallery();
      const finalStatus = $('[data-gallery-upload-status]');
      if (finalStatus) {
        finalStatus.textContent = `已上传 ${uploaded} 张，后续处理中断：${error.message}`;
        finalStatus.dataset.tone = 'error';
      }
    }
    setStatus('[data-view-status]', error.message, 'error');
  } finally {
    if (input?.isConnected) {
      input.disabled = false;
      input.value = '';
    }
    if (button?.isConnected) {
      button.disabled = false;
      button.textContent = originalLabel;
    }
    if (sortSelect?.isConnected) {
      sortSelect.disabled = false;
    }
  }
}

async function renderContentList(kind) {
  setHeader(`${CONTENT_LABELS[kind].list}管理`, 'CONTENT');
  const items = kind === 'pages' ? await request('/pages') : await request(`/${kind}`);
  const editable = canEditContent();
  const rows = items
    .map((item) => {
      const id = kind === 'pages' ? item.key : item.id;
      const title =
        kind === 'pages' ? pageLabel(item.key) : kind === 'team' ? item.name : item.title;
      const meta =
        kind === 'pages'
          ? `<span class="admin-badge" data-tone="${item.has_draft ? 'warn' : 'ok'}">${item.has_draft ? '有未发布草稿' : '已发布'}</span><span class="admin-muted">${escapeHtml(item.key)}</span>`
          : `<span class="admin-badge" data-tone="${item.status === 'published' ? 'ok' : 'muted'}">${escapeHtml(statusLabel(item.status || '—'))}</span>${
              item.has_draft ? '<span class="admin-badge" data-tone="warn">有未发布草稿</span>' : ''
            }`;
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

function checkboxField(label, name, checked) {
  return `
    <label>
      <span>${escapeHtml(label)}</span>
      <input name="${name}" type="checkbox" ${checked ? 'checked' : ''} />
    </label>
  `;
}

const EDITOR_ICONS = {
  undo: '<path d="M9 14 4 9l5-5M4 9h9a7 7 0 1 1 0 14h-1"/>',
  redo: '<path d="m15 14 5-5-5-5M20 9h-9a7 7 0 1 0 0 14h1"/>',
  bold: '<path d="M7 4h5a4 4 0 0 1 0 8H7zM7 12h6a4 4 0 0 1 0 8H7z"/>',
  italic: '<path d="M10 4h8M6 20h8M14 4l-4 16"/>',
  underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>',
  strike: '<path d="M4 12h16M8 7a4 3 0 0 1 8 0c0 2-2 3-4 3M8 17a4 3 0 0 0 8 0c0-1-.3-1.6-1-2"/>',
  'code-inline': '<path d="m9 8-4 4 4 4M15 8l4 4-4 4"/>',
  color: '<path d="M5 19 12 5l7 14M8 14h8M4 22h16"/>',
  highlight: '<path d="m9 11-5 5v4h4l5-5M14 4l6 6-7 7-6-6z"/>',
  ul: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  ol: '<path d="M10 6h11M10 12h11M10 18h11M5 4v4M3 8h4M3 12h3l-3 3h3M4 18h2v3H4"/>',
  indent: '<path d="M3 6h18M3 12h10M3 18h18M20 9l3 3-3 3"/>',
  outdent: '<path d="M3 6h18M11 12h10M3 18h18M7 9l-3 3 3 3"/>',
  'align-left': '<path d="M4 6h16M4 12h10M4 18h16"/>',
  'align-center': '<path d="M4 6h16M7 12h10M4 18h16"/>',
  'align-right': '<path d="M4 6h16M10 12h10M4 18h16"/>',
  justify: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
  quote:
    '<path d="M8 12H5a3 3 0 0 1 3-3V7a5 5 0 0 0-5 5v5h5v-5ZM19 12h-3a3 3 0 0 1 3-3V7a5 5 0 0 0-5 5v5h5v-5Z"/>',
  'code-block': '<path d="M8 6 3 12l5 6M16 6l5 6-5 6"/>',
  hr: '<path d="M4 12h16"/>',
  table: '<path d="M4 5h16v14H4zM4 10h16M4 15h16M9 5v14M15 5v14"/>',
  image: '<path d="M4 5h16v14H4zM4 15l4-4 3 3 3-3 6 6M15 9h.01"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>',
  font: '<path d="M5 20 11 5h2l6 15M8 14h8"/>',
  clear: '<path d="m6 6 12 12M18 6 6 18"/>',
};

const TOGGLE_COMMANDS = new Set([
  'bold',
  'italic',
  'underline',
  'strikeThrough',
  'insertUnorderedList',
  'insertOrderedList',
  'justifyLeft',
  'justifyCenter',
  'justifyRight',
  'justifyFull',
]);

function editorIcon(name) {
  return `<svg class="editor-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${EDITOR_ICONS[name] || ''}</svg>`;
}

function editorToolButton(label, icon, { command = '', action = '', title = label } = {}) {
  const attribute = command
    ? `data-format-command="${escapeHtml(command)}"`
    : `data-tool-action="${escapeHtml(action)}"`;
  const pressed =
    TOGGLE_COMMANDS.has(command) || ['quote', 'code-block'].includes(action)
      ? ' aria-pressed="false"'
      : '';
  return `<button type="button" class="editor-tool-btn" ${attribute} title="${escapeHtml(title)}" aria-label="${escapeHtml(label)}"${pressed}>${editorIcon(icon)}<span class="editor-tool-label">${escapeHtml(label)}</span></button>`;
}

function editorPopover(key, label, icon, body, title = label) {
  return `
    <details class="editor-tool-popover" data-editor-popover="${escapeHtml(key)}">
      <summary class="editor-tool-btn" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${editorIcon(icon)}<span class="editor-tool-label">${escapeHtml(label)}</span></summary>
      <div class="editor-popover-panel">${body}</div>
    </details>
  `;
}

function colorSwatch(attribute, value, label) {
  return `<button type="button" class="editor-swatch" ${attribute}="${escapeHtml(value)}" style="--swatch:${escapeHtml(value)}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"></button>`;
}

function formatToolbarHtml() {
  const optionalTools = [
    editorToolButton('增加缩进', 'indent', { command: 'indent' }),
    editorToolButton('减少缩进', 'outdent', { command: 'outdent' }),
    editorToolButton('分割线', 'hr', { action: 'hr' }),
    editorToolButton('清除格式', 'clear', { command: 'removeFormat' }),
  ].join('');
  const textColors = [
    ['#111111', '黑色'],
    ['#e74c3c', '红色'],
    ['#e67e22', '橙色'],
    ['#27ae60', '绿色'],
    ['#2980b9', '蓝色'],
    ['#8e44ad', '紫色'],
    ['#ffffff', '白色'],
  ];
  const highlights = [
    ['#fff3cd', '浅黄色'],
    ['#d4edda', '浅绿色'],
    ['#d1ecf1', '浅蓝色'],
    ['#f8d7da', '浅红色'],
    ['#e2d9f3', '浅紫色'],
    ['#ffe9b8', '米黄色'],
  ];
  const fontOptions = [
    ['Archivo, sans-serif', 'Archivo'],
    ['PingFang SC, sans-serif', '苹方'],
    ['Noto Serif SC, serif', '思源宋体'],
    ['Georgia, serif', 'Georgia'],
    ['ui-monospace, monospace', '等宽'],
  ]
    .map(([value, label]) => `<option value="${value}">${label}</option>`)
    .join('');
  const sizeOptions = [
    ['14px', '小'],
    ['16px', '正文'],
    ['18px', '大'],
    ['20px', '更大'],
    ['24px', '标题'],
    ['28px', '大标题'],
  ]
    .map(([value, label]) => `<option value="${value}">${label}</option>`)
    .join('');
  const lineHeightOptions = [
    ['1.4', '紧凑 1.4'],
    ['1.6', '标准 1.6'],
    ['1.8', '宽松 1.8'],
    ['2', '双倍 2.0'],
    ['2.2', '超宽 2.2'],
  ]
    .map(([value, label]) => `<option value="${value}">${label}</option>`)
    .join('');
  const colorPanel = `
    <strong class="editor-popover-title">文字颜色</strong>
    <div class="editor-swatches">${textColors.map(([value, label]) => colorSwatch('data-format-color', value, label)).join('')}</div>
  `;
  const highlightPanel = `
    <strong class="editor-popover-title">背景高亮</strong>
    <div class="editor-swatches">${highlights.map(([value, label]) => colorSwatch('data-format-highlight', value, label)).join('')}</div>
  `;
  const fontPanel = `
    <div class="editor-popover-field"><span>字体</span><select data-format-style="fontFamily"><option value="">默认</option>${fontOptions}</select></div>
    <div class="editor-popover-field"><span>字号</span><select data-format-style="fontSize"><option value="">默认</option>${sizeOptions}</select></div>
    <div class="editor-popover-field"><span>行距</span><select data-format-style="lineHeight"><option value="">默认</option>${lineHeightOptions}</select></div>
  `;
  const linkPanel = `
    <strong class="editor-popover-title">插入链接</strong>
    <label class="editor-popover-field"><span>链接地址</span><input data-link-href placeholder="https:// 或 /works" /></label>
    <label class="editor-popover-field"><span>链接文字</span><input data-link-text placeholder="选中文字时可留空" /></label>
    <button type="button" class="btn btn-primary btn-sm" data-tool-action="link-insert">插入链接</button>
  `;
  const imagePanel = `
    <strong class="editor-popover-title">插入图片</strong>
    <label class="editor-popover-field"><span>图片地址</span><input data-image-src placeholder="/media/example.jpg" /></label>
    <label class="editor-popover-field"><span>图片描述</span><input data-image-alt placeholder="用于无障碍与图片说明" /></label>
    <label class="editor-popover-field"><span>显示宽度</span><input data-image-width type="number" min="80" max="2000" placeholder="自适应" /></label>
    <button type="button" class="btn btn-primary btn-sm" data-tool-action="image-insert">插入图片</button>
  `;
  const tablePanel = `
    <strong class="editor-popover-title">插入表格</strong>
    <div class="editor-table-size">
      <label class="editor-popover-field"><span>行数</span><input data-table-rows type="number" min="2" max="20" value="3" /></label>
      <label class="editor-popover-field"><span>列数</span><input data-table-cols type="number" min="1" max="10" value="3" /></label>
    </div>
    <button type="button" class="btn btn-primary btn-sm" data-tool-action="table-insert">插入表格</button>
    <p class="editor-popover-hint">光标在表格内时：</p>
    <div class="editor-table-actions">
      <button type="button" data-tool-action="table-row-before">上方加行</button>
      <button type="button" data-tool-action="table-row-after">下方加行</button>
      <button type="button" data-tool-action="table-col-before">左侧加列</button>
      <button type="button" data-tool-action="table-col-after">右侧加列</button>
      <button type="button" data-tool-action="table-row-delete">删除当前行</button>
      <button type="button" data-tool-action="table-col-delete">删除当前列</button>
      <button type="button" class="danger" data-tool-action="table-delete">删除表格</button>
    </div>
  `;
  const codePanel = `
    <strong class="editor-popover-title">插入代码块</strong>
    <label class="editor-popover-field"><span>代码类型</span>
      <select data-code-language>
        <option value="text">纯文本</option>
        <option value="bash">Bash</option>
        <option value="powershell">PowerShell</option>
        <option value="python">Python</option>
        <option value="javascript">JavaScript</option>
        <option value="typescript">TypeScript</option>
        <option value="java">Java</option>
        <option value="html">HTML</option>
        <option value="css">CSS</option>
        <option value="json">JSON</option>
        <option value="sql">SQL</option>
        <option value="mermaid">Mermaid</option>
      </select>
    </label>
    <button type="button" class="btn btn-primary btn-sm" data-tool-action="code-block-insert">插入代码块</button>
    <p class="editor-popover-hint">公开页会显示类型与复制按钮；Mermaid 默认渲染为图表，可切换源码。</p>
  `;

  return `
    <div class="editor-format-toolbar" data-format-toolbar aria-label="正文格式工具">
      <div class="editor-tool-group" role="group" aria-label="历史">
        ${editorToolButton('撤销', 'undo', { command: 'undo' })}
        ${editorToolButton('重做', 'redo', { command: 'redo' })}
      </div>
      <span class="editor-format-divider" aria-hidden="true"></span>
      <select class="editor-block-select" data-format-block aria-label="段落格式">
        <option value="p">正文</option>
        <option value="h2">标题 2</option>
        <option value="h3">标题 3</option>
        <option value="h4">标题 4</option>
        <option value="h5">标题 5</option>
        <option value="h6">标题 6</option>
      </select>
      <div class="editor-tool-group" role="group" aria-label="文字样式">
        ${editorToolButton('加粗', 'bold', { command: 'bold' })}
        ${editorToolButton('斜体', 'italic', { command: 'italic' })}
        ${editorToolButton('下划线', 'underline', { command: 'underline' })}
        ${editorToolButton('删除线', 'strike', { command: 'strikeThrough' })}
        ${editorToolButton('行内', 'code-inline', { action: 'inline-code', title: '行内代码' })}
      </div>
      <div class="editor-tool-group" role="group" aria-label="颜色">
        ${editorPopover('color', '颜色', 'color', colorPanel)}
        ${editorPopover('highlight', '背景', 'highlight', highlightPanel)}
        ${editorPopover('font', '字号', 'font', fontPanel, '字体与字号')}
      </div>
      <span class="editor-format-divider" aria-hidden="true"></span>
      <div class="editor-tool-group" role="group" aria-label="列表">
        ${editorToolButton('无序', 'ul', { command: 'insertUnorderedList', title: '无序列表' })}
        ${editorToolButton('有序', 'ol', { command: 'insertOrderedList', title: '有序列表' })}
      </div>
      <div class="editor-tool-group" role="group" aria-label="对齐">
        ${editorToolButton('左对齐', 'align-left', { command: 'justifyLeft' })}
        ${editorToolButton('居中', 'align-center', { command: 'justifyCenter' })}
        ${editorToolButton('右对齐', 'align-right', { command: 'justifyRight' })}
        ${editorToolButton('两端', 'justify', { command: 'justifyFull', title: '两端对齐' })}
      </div>
      <span class="editor-format-divider" aria-hidden="true"></span>
      <div class="editor-tool-group" role="group" aria-label="插入">
        ${editorPopover('link', '链接', 'link', linkPanel)}
        ${editorToolButton('引用', 'quote', { action: 'quote' })}
        ${editorPopover('code', '代码块', 'code-block', codePanel, '代码块')}
        ${editorPopover('table', '表格', 'table', tablePanel)}
        ${editorPopover('image', '图片', 'image', imagePanel)}
      </div>
      <details class="editor-tool-more">
        <summary class="editor-tool-btn" title="更多工具" aria-label="更多工具">${editorIcon('more')}<span class="editor-tool-label">更多</span></summary>
        <div class="editor-more-menu">
          <p class="editor-more-title">更多格式</p>
          ${optionalTools}
        </div>
      </details>
    </div>
  `;
}

function emptyParagraph() {
  const paragraph = document.createElement('p');
  paragraph.append(document.createElement('br'));
  return paragraph;
}

function appendBlockBody(fragment, block) {
  if (block.html) {
    if (richTextTooLarge(block.html)) {
      const notice = document.createElement('p');
      notice.className = 'rich-text-limit';
      notice.textContent = '正文内容过大，已停止可视化渲染。';
      fragment.append(notice);
      return;
    }
    const content = sanitizeFragment(block.html);
    if (content.childNodes.length) {
      fragment.append(content);
      return;
    }
  } else {
    let hasContent = false;
    for (const paragraph of block.paragraphs || []) {
      const node = document.createElement('p');
      node.textContent = paragraph;
      fragment.append(node);
      hasContent = true;
    }
    if (block.bullets?.length) {
      const list = document.createElement('ul');
      for (const item of block.bullets) {
        const bullet = document.createElement('li');
        bullet.textContent = item;
        list.append(bullet);
      }
      fragment.append(list);
      hasContent = true;
    }
    if (hasContent) {
      return;
    }
  }
  fragment.append(emptyParagraph());
}

function docFragment(blocks) {
  const fragment = document.createDocumentFragment();
  for (const block of blocks || []) {
    if (block.heading) {
      const heading = document.createElement('h2');
      heading.className = 'editor-doc-heading';
      heading.textContent = block.heading;
      fragment.append(heading);
    }
    appendBlockBody(fragment, block);
  }
  if (!fragment.childNodes.length) {
    fragment.append(emptyParagraph());
  }
  return fragment;
}

function normalizeDocStructure(doc) {
  const blockTags = new Set([
    'P',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'UL',
    'OL',
    'PRE',
    'TABLE',
    'DIV',
    'BLOCKQUOTE',
    'HR',
  ]);
  Array.from(doc.querySelectorAll('p')).forEach((paragraph) => {
    const blocks = Array.from(paragraph.children).filter((child) => blockTags.has(child.tagName));
    if (!blocks.length) {
      return;
    }
    let reference = paragraph;
    blocks.forEach((block) => {
      reference.after(block);
      reference = block;
    });
    if (!paragraph.textContent.trim() && !paragraph.querySelector('br, img')) {
      paragraph.remove();
    }
  });
  Array.from(doc.querySelectorAll('ul > ul, ul > ol, ol > ul, ol > ol')).forEach((list) => {
    const previous = list.previousElementSibling;
    if (previous?.tagName === 'LI') {
      previous.append(list);
    }
  });
}

function normalizeImageWidths(doc) {
  if (!doc) {
    return;
  }
  doc.querySelectorAll('img').forEach((image) => {
    const rect = image.getBoundingClientRect();
    if (!rect.width) {
      return;
    }
    const width = Number(image.getAttribute('width'));
    if (!Number.isFinite(width) || width <= 0 || width > rect.width + 1) {
      image.setAttribute('width', String(Math.round(rect.width)));
    }
  });
}

function parseDocBlocks(doc) {
  const blocks = [];
  let current = null;
  const pushBlock = (heading = '') => {
    current = { heading, nodes: [] };
    blocks.push(current);
    return current;
  };
  pushBlock();
  Array.from(doc.childNodes).forEach((node) => {
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'H2') {
      const heading = node.textContent.trim();
      if (current.heading || current.nodes.length) {
        pushBlock(heading);
      } else {
        current.heading = heading;
      }
      return;
    }
    if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) {
      return;
    }
    current.nodes.push(node);
  });
  return blocks
    .map(({ heading, nodes }) => {
      const holder = document.createElement('div');
      nodes.forEach((node) => holder.appendChild(node.cloneNode(true)));
      const paragraphs = Array.from(holder.querySelectorAll('p'))
        .map((paragraph) => paragraph.textContent.trim())
        .filter(Boolean);
      const hasStructuralContent = Boolean(
        holder.querySelector('img, table, hr, pre, blockquote, ul, ol'),
      );
      const hasContent =
        Boolean(holder.textContent.trim()) || hasStructuralContent || paragraphs.length > 0;
      const block = { heading, paragraphs: [], bullets: [] };
      if (hasContent) {
        block.html = holder.innerHTML;
      }
      return block;
    })
    .filter((block) => block.heading || block.html || block.bullets.length);
}

function bodyOverflow() {
  return (state.editor?.body || []).some((block) => block.html && richTextTooLarge(block.html));
}

function renderBodyDoc() {
  if (!state.editor) {
    return;
  }
  const doc = $('[data-editor-doc]');
  const overflow = bodyOverflow();
  if (doc) {
    doc.replaceChildren(docFragment(state.editor.body));
    doc.querySelectorAll('img').forEach((image) => {
      image.draggable = false;
    });
    state.docRange = null;
  }
  hideEditorImage();
  outlineSignature = '';
  renderOutline();
  updateEditorStats();
  if (overflow) {
    $('[data-editor-form]')
      ?.querySelectorAll(
        '[data-save-action], [data-page-save-draft], [data-page-publish], [data-web-preview]',
      )
      .forEach((button) => {
        button.disabled = true;
      });
    setStatus('[data-editor-state]', '正文过大，已停止可视化渲染；请拆分后再编辑。', 'error');
  }
}

function docHeadings() {
  const doc = $('[data-editor-doc]');
  return doc ? Array.from(doc.querySelectorAll('h2, h3, h4, h5, h6')) : [];
}

function renderOutline() {
  const target = $('[data-outline]');
  if (!target || !state.editor) {
    return;
  }
  const headings = docHeadings();
  const signature = headings
    .map((heading) => `${heading.tagName}:${heading.textContent.trim()}`)
    .join('|');
  if (signature === outlineSignature) {
    updateOutlineActive();
    return;
  }
  outlineSignature = signature;
  target.innerHTML =
    headings
      .map((heading, index) => {
        heading.dataset.outlineTarget = String(index);
        const level = Number(heading.tagName.slice(1));
        const label = heading.textContent.trim() || `标题 ${level}`;
        return `<button type="button" class="editor-outline-item editor-outline-level-${level}" data-outline-target="${index}" title="${escapeHtml(label)}">${escapeHtml(label)}</button>`;
      })
      .join('') || '<p class="admin-muted editor-outline-empty">正文中还没有标题</p>';
  const count = $('[data-outline-count]');
  if (count) {
    count.textContent = String(headings.length);
  }
  updateOutlineActive();
}

let outlineTimer = 0;
let outlineSignature = '';

function scheduleOutline() {
  window.clearTimeout(outlineTimer);
  outlineTimer = window.setTimeout(renderOutline, 300);
}

let outlineFrame = 0;

function updateOutlineActive() {
  const target = $('[data-outline]');
  const doc = $('[data-editor-doc]');
  if (!target || !doc) {
    return;
  }
  const toolbar = $('.editor-toolbar');
  const offset = (toolbar?.getBoundingClientRect().bottom || 0) + 120;
  const headings = Array.from(doc.querySelectorAll('h2, h3, h4, h5, h6'));
  let active = headings.length ? 0 : -1;
  headings.forEach((heading, index) => {
    if (heading.getBoundingClientRect().top <= offset) {
      active = index;
    }
  });
  const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8;
  if (atBottom && headings.length) {
    active = headings.length - 1;
  }
  $$('.editor-outline-item', target).forEach((item, index) => {
    if (index === active) {
      item.setAttribute('aria-current', 'true');
    } else {
      item.removeAttribute('aria-current');
    }
  });
}

function scheduleOutlineActive() {
  window.cancelAnimationFrame(outlineFrame);
  outlineFrame = window.requestAnimationFrame(updateOutlineActive);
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
  const doc = $('[data-editor-doc]');
  if (doc) {
    values.push(doc.textContent || '');
  }
  if (state.editor.kind === 'pages') {
    const pageEditor = form?.querySelector('.page-editor');
    if (pageEditor) {
      values.push(
        ...Array.from(pageEditor.querySelectorAll('input, textarea')).map((input) => input.value),
      );
    }
  }
  const total = values.join('').replace(/\s/g, '').length;
  $$('[data-editor-stats]').forEach((node) => {
    node.textContent = String(total);
  });
}

let statsTimer = 0;

function scheduleStats() {
  window.clearTimeout(statsTimer);
  statsTimer = window.setTimeout(updateEditorStats, 200);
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

function imageUploadField({ label, name, value, help }) {
  const url = value || '';
  return `
    <div class="admin-avatar-field full" data-image-field="${name}">
      <span class="admin-avatar-label">${escapeHtml(label)}</span>
      <div class="admin-avatar-row">
        <div class="admin-avatar-preview" data-image-preview>
          ${url ? `<img src="${escapeHtml(url)}" alt="当前图片预览" />` : '<span>暂无图片</span>'}
        </div>
        <div class="admin-avatar-actions">
          <input type="hidden" name="${name}" value="${escapeHtml(url)}" />
          <input type="file" accept="image/png,image/jpeg,image/webp" data-image-input />
          <p class="admin-muted">${escapeHtml(help)}</p>
          <button class="btn btn-secondary btn-sm" type="button" data-image-clear ${url ? '' : 'hidden'}>移除图片</button>
        </div>
      </div>
    </div>
  `;
}

function workGalleryItemMarkup(item, index) {
  const url = String(item?.url || '');
  return `
    <article
      class="work-gallery-admin-item"
      data-work-gallery-item
      data-gallery-url="${escapeHtml(url)}"
    >
      <div class="work-gallery-admin-thumb">
        <img src="${escapeHtml(url)}" alt="" loading="lazy" />
        <span>${index + 1}</span>
      </div>
      <div class="work-gallery-admin-fields">
        <label>
          <span>图片替代文本</span>
          <input
            type="text"
            maxlength="300"
            data-work-gallery-alt
            value="${escapeHtml(item?.alt || '')}"
            placeholder="例如：智能小车在实验室赛道调试"
          />
        </label>
        <label>
          <span>图注（可选）</span>
          <input
            type="text"
            maxlength="300"
            data-work-gallery-caption
            value="${escapeHtml(item?.caption || '')}"
            placeholder="显示在图片下方"
          />
        </label>
      </div>
      <div class="work-gallery-admin-actions">
        <button type="button" data-work-gallery-action="up" title="上移" aria-label="上移第 ${index + 1} 张图片">↑</button>
        <button type="button" data-work-gallery-action="down" title="下移" aria-label="下移第 ${index + 1} 张图片">↓</button>
        <button type="button" data-work-gallery-action="remove" class="danger" aria-label="移除第 ${index + 1} 张图片">移除</button>
      </div>
    </article>
  `;
}

function workGalleryEditorHtml(item) {
  const gallery = Array.isArray(item.gallery)
    ? item.gallery.filter((entry) => entry && typeof entry.url === 'string' && entry.url)
    : [];
  return `
    <section class="work-media-panel" data-work-gallery-editor>
      <header class="work-media-panel-head">
        <div>
          <p class="eyebrow">PROJECT GALLERY</p>
          <h3>作品图片集 <span data-work-gallery-count>${gallery.length}</span></h3>
          <p class="admin-muted">最多 ${WORK_GALLERY_LIMIT} 张，展示在正文介绍末尾；支持 PNG / JPEG / WebP，超过 2MB 时可选择降分辨率上传或取消。</p>
        </div>
        <label class="work-admin-upload-button">
          <span>+ 上传图片</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            data-work-gallery-input
          />
        </label>
      </header>
      <div class="work-gallery-admin-grid" data-work-gallery-list>
        ${gallery.map((entry, index) => workGalleryItemMarkup(entry, index)).join('')}
      </div>
      <p class="page-list-empty" data-work-gallery-empty ${gallery.length ? 'hidden' : ''}>
        还没有作品图片，点击右上角上传；封面图可以单独保留，也可以在这里再次添加。
      </p>
      <p class="work-media-panel-status" data-work-gallery-status role="status"></p>
    </section>
  `;
}

function workPlanItemMarkup(plan, index) {
  const url = typeof plan?.url === 'string' ? plan.url : '';
  const filename = String(plan?.filename || '');
  const originalName = String(plan?.original_name || filename);
  const previewUrl = url.startsWith('/uploads/') || url.startsWith('/media/') ? url : '';
  const title = String(plan?.title || '项目计划书');
  return `
    <article
      class="work-plan-admin-item"
      data-work-plan-item
      data-plan-url="${escapeHtml(url)}"
      data-plan-filename="${escapeHtml(filename)}"
      data-plan-original-name="${escapeHtml(originalName)}"
      data-plan-bytes="${escapeHtml(plan?.bytes || 0)}"
    >
      <div class="work-plan-admin-card">
        <div class="work-plan-admin-badge" aria-hidden="true">
          <strong>PDF</strong>
          <span>${String(index + 1).padStart(2, '0')}</span>
        </div>
        <div class="work-plan-admin-file">
          <strong>${escapeHtml(originalName)}</strong>
          <span>${escapeHtml(filename)} · ${escapeHtml(formatBytes(plan?.bytes))}</span>
        </div>
        <div class="work-plan-admin-actions">
          ${
            previewUrl
              ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(previewUrl)}" target="_blank" rel="noopener">预览</a>`
              : ''
          }
          <button
            type="button"
            data-work-plan-action="up"
            title="上移"
            aria-label="上移第 ${index + 1} 份项目计划书"
          >↑</button>
          <button
            type="button"
            data-work-plan-action="down"
            title="下移"
            aria-label="下移第 ${index + 1} 份项目计划书"
          >↓</button>
          <button
            type="button"
            class="danger"
            data-work-plan-action="remove"
            aria-label="移除第 ${index + 1} 份项目计划书"
          >移除</button>
        </div>
      </div>
      <div class="work-plan-admin-fields">
        <label>
          <span>展示标题</span>
          <input
            type="text"
            maxlength="120"
            data-work-plan-title
            value="${escapeHtml(title)}"
            placeholder="项目计划书"
          />
        </label>
        <label>
          <span>文件说明（可选）</span>
          <textarea
            maxlength="1000"
            data-work-plan-description
            placeholder="说明这份文档包含哪些内容"
          >${escapeHtml(plan?.description || '')}</textarea>
        </label>
      </div>
    </article>
  `;
}

function createWorkGalleryItem(item, index) {
  const url = String(item?.url || '');
  const article = document.createElement('article');
  article.className = 'work-gallery-admin-item';
  article.dataset.workGalleryItem = '';
  article.dataset.galleryUrl = url;

  const thumb = document.createElement('div');
  thumb.className = 'work-gallery-admin-thumb';
  const image = document.createElement('img');
  image.src = url;
  image.alt = '';
  image.loading = 'lazy';
  const number = document.createElement('span');
  number.textContent = String(index + 1);
  thumb.append(image, number);

  const fields = document.createElement('div');
  fields.className = 'work-gallery-admin-fields';
  const createTextField = (labelText, dataKey, value, placeholder) => {
    const label = document.createElement('label');
    const caption = document.createElement('span');
    caption.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 300;
    input.dataset[dataKey] = '';
    input.value = String(value || '');
    input.placeholder = placeholder;
    label.append(caption, input);
    return label;
  };
  fields.append(
    createTextField('图片替代文本', 'workGalleryAlt', item?.alt, '例如：智能小车在实验室赛道调试'),
    createTextField('图注（可选）', 'workGalleryCaption', item?.caption, '显示在图片下方'),
  );

  const actions = document.createElement('div');
  actions.className = 'work-gallery-admin-actions';
  const createAction = (action, text, title, label, danger = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.workGalleryAction = action;
    button.title = title;
    button.setAttribute('aria-label', label);
    if (danger) {
      button.className = 'danger';
    }
    button.textContent = text;
    return button;
  };
  actions.append(
    createAction('up', '↑', '上移', `上移第 ${index + 1} 张图片`),
    createAction('down', '↓', '下移', `下移第 ${index + 1} 张图片`),
    createAction('remove', '移除', '移除', `移除第 ${index + 1} 张图片`, true),
  );

  article.append(thumb, fields, actions);
  return article;
}

function createWorkPlanItem(plan, index) {
  const url = String(plan?.url || '');
  const filename = String(plan?.filename || '');
  const originalName = String(plan?.original_name || filename);
  const previewUrl = url.startsWith('/uploads/') || url.startsWith('/media/') ? url : '';
  const article = document.createElement('article');
  article.className = 'work-plan-admin-item';
  article.dataset.workPlanItem = '';
  article.dataset.planUrl = url;
  article.dataset.planFilename = filename;
  article.dataset.planOriginalName = originalName;
  article.dataset.planBytes = String(plan?.bytes || 0);

  const card = document.createElement('div');
  card.className = 'work-plan-admin-card';
  const badge = document.createElement('div');
  badge.className = 'work-plan-admin-badge';
  badge.setAttribute('aria-hidden', 'true');
  const badgeTitle = document.createElement('strong');
  badgeTitle.textContent = 'PDF';
  const badgeNumber = document.createElement('span');
  badgeNumber.textContent = String(index + 1).padStart(2, '0');
  badge.append(badgeTitle, badgeNumber);

  const file = document.createElement('div');
  file.className = 'work-plan-admin-file';
  const fileName = document.createElement('strong');
  fileName.textContent = originalName;
  const fileMeta = document.createElement('span');
  fileMeta.textContent = `${filename} · ${formatBytes(plan?.bytes)}`;
  file.append(fileName, fileMeta);

  const actions = document.createElement('div');
  actions.className = 'work-plan-admin-actions';
  if (previewUrl) {
    const preview = document.createElement('a');
    preview.className = 'btn btn-ghost btn-sm';
    preview.href = previewUrl;
    preview.target = '_blank';
    preview.rel = 'noopener';
    preview.textContent = '预览';
    actions.append(preview);
  }
  const createAction = (action, text, title, label, danger = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.workPlanAction = action;
    button.title = title;
    button.setAttribute('aria-label', label);
    if (danger) {
      button.className = 'danger';
    }
    button.textContent = text;
    return button;
  };
  actions.append(
    createAction('up', '↑', '上移', `上移第 ${index + 1} 份项目计划书`),
    createAction('down', '↓', '下移', `下移第 ${index + 1} 份项目计划书`),
    createAction('remove', '移除', '移除', `移除第 ${index + 1} 份项目计划书`, true),
  );
  card.append(badge, file, actions);

  const fields = document.createElement('div');
  fields.className = 'work-plan-admin-fields';
  const titleLabel = document.createElement('label');
  const titleCaption = document.createElement('span');
  titleCaption.textContent = '展示标题';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.maxLength = 120;
  titleInput.dataset.workPlanTitle = '';
  titleInput.value = String(plan?.title || '项目计划书');
  titleInput.placeholder = '项目计划书';
  titleLabel.append(titleCaption, titleInput);

  const descriptionLabel = document.createElement('label');
  const descriptionCaption = document.createElement('span');
  descriptionCaption.textContent = '文件说明（可选）';
  const descriptionInput = document.createElement('textarea');
  descriptionInput.maxLength = 1000;
  descriptionInput.dataset.workPlanDescription = '';
  descriptionInput.placeholder = '说明这份文档包含哪些内容';
  descriptionInput.value = String(plan?.description || '');
  descriptionLabel.append(descriptionCaption, descriptionInput);
  fields.append(titleLabel, descriptionLabel);

  article.append(card, fields);
  return article;
}

function workPlansEditorHtml(item) {
  const plans = Array.isArray(item.plans)
    ? item.plans.filter((entry) => entry && typeof entry.url === 'string' && entry.url)
    : item.plan && typeof item.plan === 'object' && item.plan.url
      ? [item.plan]
      : [];
  return `
    <section class="work-media-panel" data-work-plan-editor>
      <header class="work-media-panel-head">
        <div>
          <p class="eyebrow">PROJECT DOCUMENTS</p>
          <h3>项目计划书与文档 <span data-work-plan-count>${plans.length}</span></h3>
          <p class="admin-muted">最多 ${WORK_PLANS_LIMIT} 份 PDF，展示在作品介绍最下方；可分别设置展示标题和说明。</p>
        </div>
        <label class="work-admin-upload-button">
          <span>+ 添加 PDF</span>
          <input
            type="file"
            accept="application/pdf,.pdf"
            multiple
            data-work-plan-input
          />
        </label>
      </header>
      <div class="work-plan-admin-list" data-work-plan-list>
        ${plans.map((plan, index) => workPlanItemMarkup(plan, index)).join('')}
      </div>
      <p class="page-list-empty" data-work-plan-empty ${plans.length ? 'hidden' : ''}>
        还没有项目计划书，点击右上角可一次选择多个 PDF。
      </p>
      <p class="work-media-panel-status" data-work-plan-status role="status"></p>
      <p class="admin-muted">每份文件不超过 10MB；下载时由服务器强制作为附件返回，同一文件不会重复占用空间。</p>
    </section>
  `;
}

function workMediaEditorHtml(item) {
  return `
    <div class="work-media-editor" data-work-media-editor>
      ${workGalleryEditorHtml(item)}
      ${workPlansEditorHtml(item)}
    </div>
  `;
}

function updateWorkGalleryUi(busy = false) {
  const editor = $('[data-work-gallery-editor]');
  if (!editor) {
    return;
  }
  const list = editor.querySelector('[data-work-gallery-list]');
  const items = list ? $$('[data-work-gallery-item]', list) : [];
  const count = editor.querySelector('[data-work-gallery-count]');
  const empty = editor.querySelector('[data-work-gallery-empty]');
  const input = editor.querySelector('[data-work-gallery-input]');
  if (count) {
    count.textContent = String(items.length);
  }
  if (empty) {
    empty.hidden = items.length > 0;
  }
  if (input) {
    input.disabled = busy || items.length >= WORK_GALLERY_LIMIT;
    input
      .closest('.work-admin-upload-button')
      ?.classList.toggle('is-disabled', items.length >= WORK_GALLERY_LIMIT);
  }
  items.forEach((item, index) => {
    const number = item.querySelector('.work-gallery-admin-thumb span');
    if (number) {
      number.textContent = String(index + 1);
    }
    const up = item.querySelector('[data-work-gallery-action="up"]');
    const down = item.querySelector('[data-work-gallery-action="down"]');
    if (up) {
      up.disabled = index === 0;
    }
    if (down) {
      down.disabled = index === items.length - 1;
    }
  });
}

function updateWorkPlanUi(busy = false) {
  const editor = $('[data-work-plan-editor]');
  if (!editor) {
    return;
  }
  const list = editor.querySelector('[data-work-plan-list]');
  const items = list ? $$('[data-work-plan-item]', list) : [];
  const count = editor.querySelector('[data-work-plan-count]');
  const empty = editor.querySelector('[data-work-plan-empty]');
  const input = editor.querySelector('[data-work-plan-input]');
  if (count) {
    count.textContent = String(items.length);
  }
  if (empty) {
    empty.hidden = items.length > 0;
  }
  if (input) {
    input.disabled = busy || items.length >= WORK_PLANS_LIMIT;
    input
      .closest('.work-admin-upload-button')
      ?.classList.toggle('is-disabled', items.length >= WORK_PLANS_LIMIT);
  }
  items.forEach((item, index) => {
    const number = item.querySelector('.work-plan-admin-badge span');
    if (number) {
      number.textContent = String(index + 1).padStart(2, '0');
    }
    const up = item.querySelector('[data-work-plan-action="up"]');
    const down = item.querySelector('[data-work-plan-action="down"]');
    if (up) {
      up.disabled = index === 0;
    }
    if (down) {
      down.disabled = index === items.length - 1;
    }
  });
}

function editorFields(kind, item) {
  if (kind === 'works') {
    return `
      <div class="admin-editor-fields">
        ${field('slug', 'slug', item.slug)}
        ${field('年份', 'year', item.year)}
        ${imageUploadField({
          label: '封面图片',
          name: 'cover_image',
          value: item.cover_image || '',
          help: '用于作品卡片与详情页顶部主视觉；PNG / JPEG / WebP，小于 2MB；未设置时使用对应几何封面与渐变蒙版。',
        })}
      </div>
    `;
  }
  if (kind === 'news') {
    return `
      <div class="admin-editor-fields">
        ${field('slug', 'slug', item.slug)}
        ${field('日期', 'date', item.date || new Date().toISOString().slice(0, 10), { type: 'date' })}
        ${field('分类', 'category', item.category)}
        ${imageUploadField({
          label: '封面图片',
          name: 'image',
          value: item.image || '',
          help: 'PNG / JPEG / WebP，小于 2MB；上传后自动转为 WebP 并清理元数据。',
        })}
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
        ${imageUploadField({
          label: '头像图片',
          name: 'avatar_url',
          value: item.avatar_url || '',
          help: 'PNG / JPEG / WebP，小于 2MB；上传后自动转为 WebP 并清理元数据。未设置时使用缩写色块。',
        })}
      </div>
    `;
  }
  return '';
}

function publishFields(kind, item) {
  const publicStatus = item.status || 'draft';
  return `
    <p class="admin-muted">公开页状态</p>
    <p><span class="admin-badge" data-tone="${publicStatus === 'published' ? 'ok' : 'muted'}" data-public-state>${escapeHtml(publicStateLabel(publicStatus, Boolean(item.has_draft)))}</span></p>
    ${field('排序', 'sort_order', item.sort_order ?? 0, { type: 'number' })}
    ${
      item.id && publicStatus === 'published'
        ? `<button class="btn btn-secondary btn-sm btn-block" type="button" data-content-archive>下架已发布内容</button>
           <p class="admin-muted">下架只会隐藏线上版本，当前未发布的工作草稿会保留。</p>`
        : ''
    }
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

function assistantCardHtml() {
  const limits = state.assistantConfig;
  return `
    <section class="admin-side-card assistant-card" data-assistant-card aria-label="内容预处理助手">
      <div class="assistant-card-heading">
        <div>
          <p class="eyebrow">OCGA PREPROCESS</p>
          <h2>内容预处理助手</h2>
        </div>
        <span class="assistant-pill">仅回填表单</span>
      </div>
      <p class="admin-muted assistant-copy">上传项目计划书、人员简介或公众号文章，PDF 与 DOCX 会先在本机提取文字；助手生成后由你检查修改。</p>
      ${
        limits.configured
          ? ''
          : '<p class="assistant-status" data-tone="error">服务端尚未配置 OCGA_API_KEY，请完成配置并重启后刷新本页。</p>'
      }
      <label class="assistant-upload">
        <input type="file" multiple accept="${ASSISTANT_ACCEPT}" data-assistant-files />
        <strong>选择参考文件</strong>
        <span>PDF / DOCX / TXT / MD / HTML</span>
      </label>
      <p class="assistant-limit">最多 ${limits.maxFiles} 个 · 单文件 ≤${formatBytes(limits.maxFileBytes)} · 总计 ≤${formatBytes(limits.maxTotalBytes)}</p>
      <div class="assistant-file-head">
        <span>已选文件</span>
        <span data-assistant-file-count>0</span>
      </div>
      <div class="assistant-file-list" data-assistant-file-list></div>
      <label class="assistant-instructions">
        <span>补充要求（可选）</span>
        <textarea
          data-assistant-instructions
          maxlength="1000"
          placeholder="例如：突出项目成果；语气简洁正式；日期沿用原内容。"
        ></textarea>
      </label>
      <button class="btn btn-primary btn-sm btn-block" type="button" data-assistant-run disabled>生成预处理草稿</button>
      <div class="assistant-progress" data-assistant-progress hidden>
        <div class="assistant-progress-head">
          <span data-assistant-progress-step>准备中</span>
          <strong data-assistant-progress-percent>0%</strong>
        </div>
        <div
          class="assistant-progress-track"
          data-assistant-progress-track
          role="progressbar"
          aria-label="内容预处理进度"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow="0"
        >
          <span class="assistant-progress-bar" data-assistant-progress-bar></span>
        </div>
        <div class="assistant-progress-steps" data-assistant-progress-steps></div>
        <p class="assistant-progress-detail" data-assistant-progress-detail></p>
        <p class="assistant-progress-meta" data-assistant-progress-meta></p>
        <button
          class="btn btn-secondary btn-sm btn-block"
          type="button"
          data-assistant-retry
          hidden
        >重新生成（无需重新上传）</button>
      </div>
      <p class="assistant-status" data-assistant-status role="status"></p>
      <div class="assistant-notes" data-assistant-notes hidden></div>
      <p class="assistant-disclaimer">文件内容会发送至服务端配置的 OCGA 中转站接口。生成结果不会自动保存或发布，请人工核对事实、姓名与数据。</p>
    </section>
  `;
}

function assistantFileKey(file) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function renderAssistantFiles() {
  const list = $('[data-assistant-file-list]');
  if (!list) {
    return;
  }
  const count = $('[data-assistant-file-count]');
  if (count) {
    count.textContent = String(state.assistantFiles.length);
  }
  list.innerHTML = state.assistantFiles.length
    ? state.assistantFiles
        .map(
          (file, index) => `
            <div class="assistant-file-row">
              <div class="assistant-file-copy">
                <strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong>
                <span>${escapeHtml(formatBytes(file.size))}</span>
              </div>
              <button
                type="button"
                data-assistant-remove="${index}"
                ${state.assistantBusy ? 'disabled' : ''}
              >移除</button>
            </div>
          `,
        )
        .join('')
    : '<p class="admin-muted assistant-file-empty">尚未选择文件。</p>';

  const input = $('[data-assistant-files]');
  if (input) {
    input.disabled = state.assistantBusy || !state.assistantConfig.configured;
  }
  const run = $('[data-assistant-run]');
  if (run) {
    run.disabled =
      !state.assistantConfig.configured || state.assistantBusy || state.assistantFiles.length === 0;
    run.textContent = state.assistantBusy ? '正在生成预处理内容…' : '生成预处理草稿';
  }
  $('[data-assistant-card]')?.setAttribute('aria-busy', state.assistantBusy ? 'true' : 'false');
}

function setAssistantBusy(busy) {
  state.assistantBusy = Boolean(busy);
  renderAssistantFiles();
}

function stopAssistantProgressTimer() {
  if (assistantProgressTimer) {
    window.clearInterval(assistantProgressTimer);
    assistantProgressTimer = 0;
  }
}

function resetAssistantProgress() {
  stopAssistantProgressTimer();
  assistantProgressState = null;
  assistantRetryJobId = '';
  const box = $('[data-assistant-progress]');
  if (box) {
    box.hidden = true;
    box.classList.remove('is-active', 'is-error', 'is-done');
  }
  const retry = $('[data-assistant-retry]');
  if (retry) {
    retry.hidden = true;
  }
}

function updateAssistantProgressMeta() {
  if (!assistantProgressState) {
    return;
  }
  const meta = $('[data-assistant-progress-meta]');
  if (!meta) {
    return;
  }
  const parts = [];
  if (assistantProgressState.jobId) {
    parts.push(`任务 ${assistantProgressState.jobId.slice(0, 8)}`);
  }
  const elapsed = Math.max(0, Math.floor((Date.now() - assistantProgressState.startedAt) / 1000));
  parts.push(`已耗时 ${elapsed} 秒`);
  meta.textContent = parts.join(' · ');
}

function renderAssistantProgress() {
  const progress = assistantProgressState;
  const box = $('[data-assistant-progress]');
  if (!progress || !box) {
    return;
  }
  box.hidden = false;
  box.classList.toggle('is-active', progress.tone === 'active');
  box.classList.toggle('is-error', progress.tone === 'error');
  box.classList.toggle('is-done', progress.tone === 'done');

  const percent = Math.max(0, Math.min(100, Number(progress.progress) || 0));
  const stepIndex = ASSISTANT_STAGE_INDEX[progress.stage] || 1;
  const percentNode = $('[data-assistant-progress-percent]');
  if (percentNode) {
    percentNode.textContent = `${Math.round(percent)}%`;
  }
  const stepNode = $('[data-assistant-progress-step]');
  if (stepNode) {
    if (progress.tone === 'error') {
      stepNode.textContent = `处理失败 · ${ASSISTANT_STEPS[stepIndex - 1]}`;
    } else if (progress.tone === 'done') {
      stepNode.textContent = '处理完成';
    } else {
      stepNode.textContent = `步骤 ${stepIndex}/4 · ${ASSISTANT_STEPS[stepIndex - 1]}`;
    }
  }

  const track = $('[data-assistant-progress-track]');
  if (track) {
    track.setAttribute('aria-valuenow', String(Math.round(percent)));
  }
  const bar = $('[data-assistant-progress-bar]');
  if (bar) {
    bar.style.width = `${percent}%`;
  }
  const steps = $('[data-assistant-progress-steps]');
  if (steps) {
    steps.innerHTML = ASSISTANT_STEPS.map((label, index) => {
      const number = index + 1;
      let className = '';
      if (progress.tone === 'done' || number < stepIndex) {
        className = 'is-done';
      } else if (number === stepIndex) {
        className =
          progress.tone === 'error'
            ? 'is-error'
            : progress.tone === 'done'
              ? 'is-done'
              : 'is-active';
      }
      const marker = className === 'is-done' ? '✓' : String(number);
      return `<span class="${className}"><b>${marker}</b>${escapeHtml(label)}</span>`;
    }).join('');
  }
  const detail = $('[data-assistant-progress-detail]');
  if (detail) {
    detail.textContent = progress.message || '正在处理，请稍候…';
  }
  const retry = $('[data-assistant-retry]');
  if (retry) {
    retry.hidden = !assistantRetryJobId || progress.tone !== 'error';
    retry.disabled = state.assistantBusy;
  }
  updateAssistantProgressMeta();

  const run = $('[data-assistant-run]');
  if (run && state.assistantBusy && progress.tone === 'active') {
    run.textContent = `处理中 ${Math.round(percent)}%…`;
  }
}

function startAssistantProgress({
  stage = 'uploading',
  progress = 2,
  message = '正在上传文件并创建任务…',
  jobId = '',
} = {}) {
  stopAssistantProgressTimer();
  assistantRetryJobId = '';
  assistantUploadStartedAt = Date.now();
  assistantProgressState = {
    stage,
    progress,
    message,
    tone: 'active',
    jobId,
    startedAt: Date.now(),
  };
  renderAssistantProgress();
  assistantProgressTimer = window.setInterval(updateAssistantProgressMeta, 1000);
}

function formatWaitDuration(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  if (total < 60) {
    return `${total} 秒`;
  }
  return `${Math.floor(total / 60)} 分 ${total % 60} 秒`;
}

function updateAssistantUploadProgress(loaded, total) {
  if (!assistantProgressState) {
    return;
  }
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeLoaded = Math.min(safeTotal || Number(loaded) || 0, Number(loaded) || 0);
  const ratio = safeTotal ? Math.min(1, safeLoaded / safeTotal) : 0;
  const elapsed = Math.max(0.2, (Date.now() - assistantUploadStartedAt) / 1000);
  const speed = safeLoaded > 0 ? safeLoaded / elapsed : 0;
  const parts = [
    `正在上传 ${formatBytes(safeLoaded)} / ${formatBytes(safeTotal)}（${Math.round(ratio * 100)}%）`,
  ];
  if (speed > 0) {
    parts.push(`${formatBytes(speed)}/s`);
    if (safeLoaded < safeTotal) {
      parts.push(`约剩 ${formatWaitDuration((safeTotal - safeLoaded) / speed)}`);
    }
  }
  updateAssistantProgress({
    stage: 'uploading',
    progress: 2 + ratio * 28,
    message: parts.join(' · '),
    tone: 'active',
  });
}

function updateAssistantProgress({
  stage,
  progress,
  message,
  tone = 'active',
  jobId = '',
  terminal = false,
}) {
  const previous = assistantProgressState || {
    stage: 'uploading',
    progress: 0,
    message: '',
    tone: 'active',
    jobId: '',
    startedAt: Date.now(),
  };
  assistantProgressState = {
    stage: stage || previous.stage,
    progress: Math.max(
      Number(previous.progress) || 0,
      Math.max(0, Math.min(100, Number(progress) || 0)),
    ),
    message: message || previous.message || '正在处理，请稍候…',
    tone,
    jobId: jobId || previous.jobId || '',
    startedAt: previous.startedAt || Date.now(),
  };
  if (terminal || tone === 'error' || tone === 'done') {
    stopAssistantProgressTimer();
  } else if (!assistantProgressTimer) {
    assistantProgressTimer = window.setInterval(updateAssistantProgressMeta, 1000);
  }
  renderAssistantProgress();
}

function failAssistantProgress(message) {
  const current = assistantProgressState || {
    stage: 'uploading',
    progress: 0,
    jobId: '',
    startedAt: Date.now(),
  };
  assistantProgressState = {
    ...current,
    tone: 'error',
    message,
  };
  stopAssistantProgressTimer();
  renderAssistantProgress();
}

function assistantFailureMessage(error, jobId = '') {
  const message = String(error?.message || '').trim();
  if (error?.terminal) {
    return message || '预处理失败，请稍后重试。';
  }
  if (
    !error?.status &&
    (error?.code === 'network_error' ||
      /failed to fetch|networkerror|load failed|network request failed|fetch|连接中断/i.test(
        message,
      ))
  ) {
    return jobId
      ? `连接中断，但后台任务可能仍在运行（任务 ${jobId.slice(0, 8)}）。请检查网络后重试。`
      : '与服务器的连接中断，请检查网络后重试。';
  }
  if (error?.status === 413) {
    return '上传文件过大，请减少文件数量或大小后重试。';
  }
  if (error?.status === 504) {
    return '服务器处理超时，请稍后重试。';
  }
  return message || '预处理失败，请稍后重试。';
}

async function fetchAssistantJob(jobId, isCurrent) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (!isCurrent()) {
      return null;
    }
    try {
      return await request(`/content-assistant/jobs/${encodeURIComponent(jobId)}`);
    } catch (error) {
      lastError = error;
      if (error?.status && error.status < 500) {
        throw error;
      }
      if (attempt >= 3 || !isCurrent()) {
        break;
      }
      const status = $('[data-assistant-status]');
      if (status) {
        status.textContent = `进度查询暂时失败，正在重试（${attempt}/3）…`;
        status.dataset.tone = 'error';
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
  }
  throw lastError || new Error('无法查询预处理进度');
}

async function pollAssistantJob(jobId, isCurrent) {
  while (isCurrent()) {
    const job = await fetchAssistantJob(jobId, isCurrent);
    if (!isCurrent() || !job) {
      return null;
    }
    if (job.status === 'succeeded') {
      updateAssistantProgress({
        stage: 'succeeded',
        progress: 100,
        message: job.message || '预处理完成，结果已生成',
        tone: 'done',
        jobId,
        terminal: true,
      });
      return job;
    }
    if (job.status === 'failed') {
      const error = new Error(job.error?.message || '内容预处理失败，请稍后重试。');
      error.code = job.error?.code || 'assistant_failed';
      error.terminal = true;
      error.canRetry = Boolean(job.can_retry);
      error.jobId = jobId;
      throw error;
    }
    updateAssistantProgress({
      stage: job.stage,
      progress: job.progress,
      message: job.message || '正在处理，请稍候…',
      tone: 'active',
      jobId,
    });
    const status = $('[data-assistant-status]');
    if (status) {
      status.textContent = `${job.message || '正在处理…'} 进度 ${job.progress}%`;
      status.dataset.tone = '';
    }
    await new Promise((resolve) => window.setTimeout(resolve, 900));
  }
  return null;
}

function addAssistantFiles(files) {
  if (state.assistantBusy || !files.length) {
    return;
  }
  const rejected = [];
  const candidates = [...state.assistantFiles];
  const seen = new Set(candidates.map(assistantFileKey));
  const { maxFiles, maxFileBytes, maxTotalBytes } = state.assistantConfig;
  let totalBytes = candidates.reduce((sum, file) => sum + file.size, 0);
  let added = 0;

  files.forEach((file) => {
    const dot = file.name.lastIndexOf('.');
    const extension = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
    if (!ASSISTANT_EXTENSIONS.has(extension)) {
      rejected.push(`${file.name}（格式不支持）`);
      return;
    }
    if (!file.size) {
      rejected.push(`${file.name}（空文件）`);
      return;
    }
    if (file.size > maxFileBytes) {
      rejected.push(`${file.name}（超过 ${formatBytes(maxFileBytes)}）`);
      return;
    }
    if (candidates.length >= maxFiles) {
      rejected.push(`${file.name}（超过 ${maxFiles} 个上限）`);
      return;
    }
    if (totalBytes + file.size > maxTotalBytes) {
      rejected.push(`${file.name}（总计超过 ${formatBytes(maxTotalBytes)}）`);
      return;
    }
    const key = assistantFileKey(file);
    if (seen.has(key)) {
      rejected.push(`${file.name}（已选择）`);
      return;
    }
    seen.add(key);
    candidates.push(file);
    totalBytes += file.size;
    added += 1;
  });

  state.assistantFiles = candidates;
  renderAssistantFiles();
  const status = $('[data-assistant-status]');
  if (status) {
    if (rejected.length) {
      status.textContent = `${added ? `已添加 ${added} 个文件；` : ''}未添加：${rejected.join('、')}`;
      status.dataset.tone = 'error';
    } else if (added) {
      const totalSize = state.assistantFiles.reduce((sum, file) => sum + file.size, 0);
      const hasLocalDocument = state.assistantFiles.some((file) =>
        /\.(pdf|docx)$/i.test(file.name),
      );
      status.textContent = `已选择 ${state.assistantFiles.length} 个参考文件（${formatBytes(totalSize)}）。${
        totalSize >= 8 * 1024 * 1024 ? '文件较大，上传耗时取决于当前网络速度。' : ''
      }${hasLocalDocument ? 'PDF / DOCX 会先在本机提取文字，仅上传提取结果。' : ''}`;
      status.dataset.tone = '';
    }
  }
}

async function compressAssistantTextFile(file) {
  const name = String(file?.name || '');
  const dot = name.lastIndexOf('.');
  const extension = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  if (
    !ASSISTANT_TEXT_EXTENSIONS.has(extension) ||
    file.size < 128 * 1024 ||
    typeof CompressionStream === 'undefined'
  ) {
    return file;
  }
  try {
    const compressedStream = file.stream().pipeThrough(new CompressionStream('gzip'));
    const blob = await new Response(compressedStream).blob();
    if (blob.size >= file.size * 0.92) {
      return file;
    }
    return new File([blob], name, {
      type: 'application/gzip',
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}

function loadAssistantPdfJs() {
  if (!assistantPdfLoader) {
    assistantPdfLoader = Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ])
      .then(([pdfjs, worker]) => {
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        return pdfjs;
      })
      .catch((error) => {
        assistantPdfLoader = null;
        throw error;
      });
  }
  return assistantPdfLoader;
}

function assistantTerminalError(message) {
  const error = new Error(message);
  error.terminal = true;
  return error;
}

async function extractAssistantPdfText(file) {
  const pdfjs = await loadAssistantPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    useSystemFonts: true,
  });
  let pdfDocument;
  try {
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    if (error?.name === 'PasswordException') {
      throw assistantTerminalError(`${file.name} 已加密，请解除密码保护后重试。`);
    }
    await loadingTask.destroy();
    throw error;
  }

  try {
    const pages = [];
    const maxPages = Math.min(pdfDocument.numPages, 400);
    let totalChars = 0;
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => (typeof item.str === 'string' ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) {
        pages.push(pageText);
        totalChars += pageText.length;
      }
      if (totalChars >= 80_000) {
        break;
      }
    }
    return pages.join('\n\n').slice(0, 80_000).trim();
  } finally {
    await loadingTask.destroy();
  }
}

function extractDocxParagraphText(paragraph) {
  let text = '';
  for (const node of paragraph.getElementsByTagName('*')) {
    if (node.localName === 't') {
      text += node.textContent || '';
    } else if (node.localName === 'tab') {
      text += '\t';
    } else if (node.localName === 'br' || node.localName === 'cr') {
      text += '\n';
    }
  }
  return text.trim();
}

async function extractAssistantDocxText(file) {
  const { unzipSync, strFromU8 } = await import('fflate');
  let archive;
  let oversized = false;
  try {
    archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => {
        if (entry.name !== 'word/document.xml') {
          return false;
        }
        if (entry.originalSize > ASSISTANT_DOCX_XML_LIMIT) {
          oversized = true;
          return false;
        }
        return true;
      },
    });
  } catch (error) {
    throw assistantTerminalError(`${file.name} 不是有效的 DOCX 文件或文件已损坏。`);
  }
  if (oversized) {
    throw assistantTerminalError(`${file.name} 的 DOCX 正文超过 30MB 上限，无法在浏览器中解析。`);
  }
  const documentBytes = archive['word/document.xml'];
  if (!documentBytes) {
    throw assistantTerminalError(`${file.name} 缺少 DOCX 正文内容。`);
  }
  if (documentBytes.byteLength > ASSISTANT_DOCX_XML_LIMIT) {
    throw assistantTerminalError(`${file.name} 的 DOCX 正文超过 30MB 上限，无法在浏览器中解析。`);
  }
  const xml = new DOMParser().parseFromString(strFromU8(documentBytes), 'application/xml');
  if (xml.getElementsByTagName('parsererror').length) {
    throw assistantTerminalError(`${file.name} 的 DOCX 正文 XML 无法解析。`);
  }
  const wordNamespace =
    xml.documentElement?.namespaceURI ||
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const body = xml.getElementsByTagNameNS(wordNamespace, 'body')[0];
  if (!body) {
    throw assistantTerminalError(`${file.name} 缺少 DOCX 正文内容。`);
  }

  const lines = [];
  for (const child of Array.from(body.children)) {
    if (child.localName === 'p') {
      const text = extractDocxParagraphText(child);
      if (!text) {
        continue;
      }
      const style = child.getElementsByTagNameNS(wordNamespace, 'pStyle')[0];
      const styleName =
        style?.getAttributeNS(wordNamespace, 'val') || style?.getAttribute('w:val') || '';
      const headingMatch = styleName.match(/(?:heading|标题)\s*([1-6])/i);
      if (headingMatch) {
        lines.push(`${'#'.repeat(Number(headingMatch[1]))} ${text}`);
      } else if (styleName.toLowerCase() === 'title') {
        lines.push(`# ${text}`);
      } else if (child.getElementsByTagNameNS(wordNamespace, 'numPr').length) {
        lines.push(`- ${text}`);
      } else {
        lines.push(text);
      }
    } else if (child.localName === 'tbl') {
      for (const row of Array.from(child.children)) {
        if (row.localName !== 'tr') {
          continue;
        }
        const cells = Array.from(row.children)
          .filter((cell) => cell.localName === 'tc')
          .map((cell) =>
            Array.from(cell.getElementsByTagNameNS(wordNamespace, 'p'))
              .map((paragraph) => extractDocxParagraphText(paragraph))
              .filter(Boolean)
              .join(' '),
          );
        if (cells.some(Boolean)) {
          lines.push(cells.join(' | '));
        }
      }
    }
  }
  return lines.join('\n').slice(0, 100_000).trim();
}

async function prepareAssistantUploadFiles(files) {
  const prepared = [];
  let localExtracted = 0;
  let localOriginalBytes = 0;
  let localTextBytes = 0;
  let localFallback = 0;
  let compressedText = 0;

  for (const file of files) {
    const name = String(file?.name || '');
    const dot = name.lastIndexOf('.');
    const extension = dot >= 0 ? name.slice(dot).toLowerCase() : '';
    if (extension === '.pdf' || extension === '.docx') {
      try {
        const text =
          extension === '.pdf'
            ? await extractAssistantPdfText(file)
            : await extractAssistantDocxText(file);
        if (!text) {
          throw assistantTerminalError(
            extension === '.pdf'
              ? `${file.name} 未提取到可复制文字，可能是扫描版 PDF；请先 OCR 或改传 DOCX / TXT。`
              : `${file.name} 未提取到正文内容，请检查文档后重试。`,
          );
        }
        const extracted = new File([text], file.name, {
          type: 'text/x-extracted',
          lastModified: file.lastModified,
        });
        prepared.push(extracted);
        localExtracted += 1;
        localOriginalBytes += file.size;
        localTextBytes += extracted.size;
        continue;
      } catch (error) {
        if (error?.terminal) {
          throw error;
        }
        if (file.size > 2 * 1024 * 1024) {
          throw assistantTerminalError(
            `${file.name} 无法在浏览器中提取文字，且原文件较大；请刷新管理台后重试，或转换为 TXT 后上传。`,
          );
        }
        localFallback += 1;
        prepared.push(file);
        continue;
      }
    }
    const compressed = await compressAssistantTextFile(file);
    if (compressed !== file) {
      compressedText += 1;
    }
    prepared.push(compressed);
  }

  const notes = [];
  if (localExtracted) {
    notes.push(
      `已在本机提取 ${localExtracted} 个 PDF / DOCX 的文字（${formatBytes(localOriginalBytes)} → ${formatBytes(localTextBytes)}）`,
    );
  }
  if (localFallback) {
    notes.push(`${localFallback} 个文件无法在本机解析，将上传不超过 2MB 的原文件`);
  }
  if (compressedText) {
    notes.push(`${compressedText} 个文本文件已压缩后上传`);
  }
  return {
    files: prepared,
    notice: notes.length ? `${notes.join('；')}。` : '',
  };
}

function syncEditorDocument() {
  const doc = $('[data-editor-doc]');
  if (!doc || !state.editor) {
    return true;
  }
  if (bodyOverflow()) {
    return false;
  }
  normalizeDocStructure(doc);
  normalizeImageWidths(doc);
  state.editor.body = parseDocBlocks(doc);
  return true;
}

function compactAssistantContext(context, isPage) {
  const encoder = new TextEncoder();
  if (encoder.encode(JSON.stringify(context)).length <= 180 * 1024) {
    return context;
  }
  if (!isPage && Array.isArray(context.body)) {
    const compact = {
      ...context,
      body: context.body.slice(0, 30).map((block) => ({
        heading: block?.heading || '',
        paragraphs: Array.isArray(block?.paragraphs) ? block.paragraphs.slice(0, 20) : [],
        bullets: Array.isArray(block?.bullets) ? block.bullets.slice(0, 20) : [],
        html: String(block?.html || '')
          .replace(/<img\b[^>]*>/gi, '')
          .slice(0, 8000),
      })),
    };
    if (encoder.encode(JSON.stringify(compact)).length <= 190 * 1024) {
      return compact;
    }
  }
  throw new Error('当前表单内容过大，请先保存草稿或精简正文后再使用预处理助手。');
}

function collectAssistantContext(form) {
  const payload = readForm(form);
  const isPage = state.editor.kind === 'pages';
  return compactAssistantContext(isPage ? payload.data : payload, isPage);
}

function assistantFormHasContent(form) {
  if (state.editor?.item?.id != null || state.editor?.kind === 'pages') {
    return true;
  }
  if (!form) {
    return false;
  }
  const hasField = ['title', 'name', 'slug', 'summary', 'bio'].some((name) =>
    Boolean(form.querySelector(`[name="${name}"]`)?.value.trim()),
  );
  return hasField || Boolean($('[data-editor-doc]')?.textContent.trim());
}

function assistantSummary(payload) {
  const files = Array.isArray(payload?.files) ? payload.files : [];
  const characters = files.reduce(
    (sum, file) => sum + (Number(file.included_characters ?? file.characters) || 0),
    0,
  );
  const parts = [`已分析 ${files.length} 个文件`];
  if (characters) {
    parts.push(`共 ${characters} 字`);
  }
  if (payload?.model) {
    parts.push(`模型 ${payload.model}`);
  }
  return `${parts.join(' · ')}。`;
}

function renderAssistantNotes(notes) {
  const box = $('[data-assistant-notes]');
  if (!box) {
    return;
  }
  const items = Array.isArray(notes)
    ? notes.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
  box.hidden = items.length === 0;
  box.innerHTML = items.length
    ? `<strong>生成说明</strong><ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '';
}

function applyAssistantResult(payload) {
  const result = payload?.result;
  if (!result || typeof result !== 'object' || !state.editor) {
    throw new Error('预处理结果格式不完整，请重试。');
  }
  const kind = state.editor.kind;
  if (kind === 'pages') {
    state.editor.item.data = result;
    const canvas = $('.editor-canvas');
    if (canvas) {
      canvas.innerHTML = pageMainHtml(state.editor.item.key, state.editor.item);
    }
    const settings = $('[data-page-settings]');
    if (settings) {
      settings.innerHTML = pageSettingsHtml(
        state.editor.item.key,
        state.editor.item,
        state.publicBaseUrl,
      );
    }
    markEditorDirty();
    updateEditorStats();
    return;
  }

  const form = $('[data-editor-form]');
  if (!form) {
    return;
  }
  const setValue = (name, value) => {
    const control = form.querySelector(`[name="${name}"]`);
    if (!control) {
      return;
    }
    if (control.type === 'checkbox') {
      control.checked = Boolean(value);
    } else {
      control.value = value ?? '';
    }
  };
  const setImage = (name, url) => {
    const imageField = form.querySelector(`[data-image-field="${name}"]`);
    if (imageField) {
      setImageFieldValue(imageField, url || '');
    }
  };

  if (kind === 'works') {
    setValue('slug', result.slug);
    setValue('title', result.title);
    setValue('summary', result.summary);
    setValue('year', result.year);
    setValue('featured', result.featured);
    setValue('cover', result.cover || 'grid');
    setValue('accent', result.accent || 'pink');
    setValue('sort_order', result.sort_order ?? 0);
    setValue('tags', (result.tags || []).join(', '));
    setValue('results', (result.results || []).join('\n'));
    setValue(
      'meta',
      (result.meta || []).map((entry) => `${entry.label}: ${entry.value}`).join('\n'),
    );
    setImage('cover_image', result.cover_image);
  } else if (kind === 'news') {
    setValue('slug', result.slug);
    setValue('title', result.title);
    setValue('date', result.date);
    setValue('category', result.category);
    setValue('summary', result.summary);
    setValue('featured', result.featured);
    setValue('accent', result.accent || 'pink');
    setValue('sort_order', result.sort_order ?? 0);
    setValue('image_alt', result.image_alt || '');
    setValue('image_caption', result.image_caption || '');
    setImage('image', result.image);
  } else if (kind === 'team') {
    setValue('slug', result.slug);
    setValue('name', result.name);
    setValue('role', result.role);
    setValue('grade', result.grade);
    setValue('initials', result.initials);
    setValue('accent', result.accent || 'pink');
    setValue('sort_order', result.sort_order ?? 0);
    setValue('skills', (result.skills || []).join(', '));
    setValue('project_slugs', (result.project_slugs || []).join(', '));
    setImage('avatar_url', result.avatar_url);
    setValue('bio', result.bio);
  }

  if (kind === 'works' || kind === 'news' || kind === 'team') {
    state.editor.body = Array.isArray(result.body) ? result.body : [];
    renderBodyDoc();
  } else {
    updateEditorStats();
  }
  markEditorDirty();
}

async function completeAssistantJob(jobId, form, isCurrent, status) {
  const completed = await pollAssistantJob(jobId, isCurrent);
  if (!isCurrent() || !completed) {
    return false;
  }
  const payload = completed.data;
  if (!payload || typeof payload !== 'object') {
    throw new Error('预处理结果格式不完整，请重试。');
  }
  if (status) {
    status.textContent = `预处理已完成，等待确认回填。${assistantSummary(payload)}`;
    status.dataset.tone = 'ok';
  }

  let apply = true;
  if (assistantFormHasContent(form)) {
    apply = await confirmDialog({
      eyebrow: 'APPLY PREPROCESS',
      title: '回填预处理结果？',
      message:
        '生成结果会替换当前编辑区中的对应文字内容，但不会自动保存或发布。请确认是否回填并继续人工检查。',
      confirmLabel: '回填并检查',
      cancelLabel: '暂不回填',
    });
  }
  if (!isCurrent()) {
    return false;
  }
  renderAssistantNotes(payload.notes);
  if (!apply) {
    if (status) {
      status.textContent = `预处理结果已生成，但尚未回填。${assistantSummary(payload)}`;
      status.dataset.tone = 'ok';
    }
    return true;
  }
  updateAssistantProgress({
    stage: 'finalizing',
    progress: 98,
    message: '正在把预处理结果回填到当前表单…',
    jobId,
  });
  applyAssistantResult(payload);
  updateAssistantProgress({
    stage: 'succeeded',
    progress: 100,
    message: '预处理完成，结果已回填到编辑器',
    tone: 'done',
    jobId,
    terminal: true,
  });
  if (status) {
    status.textContent = `已回填至编辑器，请人工检查修改后保存草稿或发布。${assistantSummary(payload)}`;
    status.dataset.tone = 'ok';
  }
  return true;
}

async function runAssistantPreprocess() {
  if (!state.editor || state.assistantBusy) {
    return;
  }
  const editor = state.editor;
  const viewToken = state.viewToken;
  const runToken = ++assistantRunToken;
  const isCurrent = () =>
    runToken === assistantRunToken && viewToken === state.viewToken && state.editor === editor;
  const status = $('[data-assistant-status]');
  if (!state.assistantConfig.configured) {
    if (status) {
      status.textContent = '服务端尚未配置 OCGA_API_KEY，暂时无法使用预处理助手。';
      status.dataset.tone = 'error';
    }
    return;
  }
  if (!state.assistantFiles.length) {
    if (status) {
      status.textContent = '请先选择至少一个参考文件。';
      status.dataset.tone = 'error';
    }
    return;
  }
  const form = $('[data-editor-form]');
  if (!form) {
    return;
  }
  if (!syncEditorDocument()) {
    if (status) {
      status.textContent = '正文过大，已停止预处理；请拆分后再编辑。';
      status.dataset.tone = 'error';
    }
    return;
  }

  let jobId = '';
  setAssistantBusy(true);
  renderAssistantNotes([]);
  startAssistantProgress({
    stage: 'uploading',
    progress: 2,
    message: '正在准备文件（PDF / DOCX 将先在本机提取文字）…',
  });
  if (status) {
    status.textContent = '正在准备参考文件…';
    status.dataset.tone = '';
  }
  try {
    const context = collectAssistantContext(form);
    const formData = new FormData();
    formData.append('kind', state.editor.kind);
    if (state.editor.kind === 'pages') {
      formData.append('page_key', state.editor.item.key);
    } else if (state.editor.item?.id != null) {
      formData.append('entity_id', String(state.editor.item.id));
    }
    formData.append('context', JSON.stringify(context));
    formData.append(
      'instructions',
      $('[data-assistant-instructions]')?.value.trim().slice(0, 1000) || '',
    );
    const prepared = await prepareAssistantUploadFiles(state.assistantFiles);
    if (!isCurrent()) {
      return;
    }
    if (prepared.notice) {
      updateAssistantProgress({
        stage: 'uploading',
        progress: 4,
        message: prepared.notice,
      });
      if (status) {
        status.textContent = prepared.notice;
        status.dataset.tone = '';
      }
    }
    prepared.files.forEach((file) => formData.append('files', file, file.name));

    assistantUploadStartedAt = Date.now();
    const queued = await uploadAssistantForm(formData, {
      onProgress: updateAssistantUploadProgress,
    });
    if (!isCurrent()) {
      return;
    }
    jobId = String(queued?.job_id || '');
    if (!jobId) {
      throw new Error('服务端未返回任务编号，请重试。');
    }
    updateAssistantProgress({
      stage: queued.stage || 'queued',
      progress: queued.progress ?? 3,
      message: queued.message || '文件已上传，正在准备解析',
      jobId,
    });
    if (status) {
      status.textContent = queued.message || '文件已上传，正在准备解析…';
      status.dataset.tone = '';
    }

    await completeAssistantJob(jobId, form, isCurrent, status);
  } catch (error) {
    if (isCurrent()) {
      const message = assistantFailureMessage(error, jobId);
      assistantRetryJobId = error?.canRetry && jobId ? jobId : '';
      failAssistantProgress(message);
      if (status) {
        status.textContent = message;
        status.dataset.tone = 'error';
      }
    }
  } finally {
    if (isCurrent()) {
      setAssistantBusy(false);
      renderAssistantProgress();
    }
  }
}

async function retryAssistantPreprocess() {
  if (!state.editor || state.assistantBusy || !assistantRetryJobId) {
    return;
  }
  const jobId = assistantRetryJobId;
  const editor = state.editor;
  const viewToken = state.viewToken;
  const runToken = ++assistantRunToken;
  const isCurrent = () =>
    runToken === assistantRunToken && viewToken === state.viewToken && state.editor === editor;
  const status = $('[data-assistant-status]');
  const form = $('[data-editor-form]');
  if (!form) {
    return;
  }

  setAssistantBusy(true);
  renderAssistantNotes([]);
  startAssistantProgress({
    stage: 'generating',
    progress: 55,
    message: '正在使用已解析文件重新生成（无需重新上传）…',
    jobId,
  });
  if (status) {
    status.textContent = '正在使用已解析文件重新生成（无需重新上传）…';
    status.dataset.tone = '';
  }
  try {
    const queued = await mutate(
      `/content-assistant/jobs/${encodeURIComponent(jobId)}/retry`,
      'POST',
      {},
    );
    if (!isCurrent()) {
      return;
    }
    updateAssistantProgress({
      stage: queued?.stage || 'generating',
      progress: queued?.progress ?? 56,
      message: queued?.message || '正在重新请求 OCGA 生成内容',
      jobId,
    });
    await completeAssistantJob(jobId, form, isCurrent, status);
  } catch (error) {
    if (isCurrent()) {
      const message = assistantFailureMessage(error, jobId);
      assistantRetryJobId = error?.canRetry && jobId ? jobId : '';
      failAssistantProgress(message);
      if (status) {
        status.textContent = message;
        status.dataset.tone = 'error';
      }
    }
  } finally {
    if (isCurrent()) {
      setAssistantBusy(false);
      renderAssistantProgress();
    }
  }
}

async function renderEditor(kind, rawId) {
  hideEditorImage();
  if (!canEditContent()) {
    navigate(`content/${kind}`);
    return;
  }
  if (kind === 'pages' && !rawId) {
    navigate('content/pages');
    return;
  }
  assistantRunToken += 1;
  resetAssistantProgress();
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
  state.assistantFiles = [];
  state.assistantBusy = false;

  const title = kind === 'team' ? item.name || '' : item.title || '';
  const summary = kind === 'team' ? item.bio || '' : item.summary || '';
  const titleName = kind === 'team' ? 'name' : 'title';
  const summaryName = kind === 'team' ? 'bio' : 'summary';
  const isPage = kind === 'pages';
  const hasBody = kind === 'works' || kind === 'news' || kind === 'team';
  const canPreview = kind === 'works' || kind === 'news' || kind === 'team';
  const hasPageDraft = isPage && Boolean(item.has_draft ?? item.draft_data);
  const hasContentDraft = !isPage && Boolean(item.has_draft);
  const infoTitle = kind === 'team' ? '成员信息' : '文章信息';

  const main = isPage
    ? pageMainHtml(item.key, item)
    : `
      <div class="editor-document">
        <input
          class="editor-title"
          name="${titleName}"
          value="${escapeHtml(title)}"
          placeholder="${kind === 'team' ? '成员姓名' : '输入标题'}"
          aria-label="${kind === 'team' ? '成员姓名' : '标题'}"
        />
        <textarea
          class="editor-summary"
          name="${summaryName}"
          placeholder="${kind === 'team' ? '成员摘要，会显示在团队卡片和页面描述中' : '摘要，会显示在列表与卡片上'}"
          aria-label="摘要"
        >${escapeHtml(summary)}</textarea>
        ${
          hasBody
            ? `
                <div
                  class="editor-doc"
                  data-editor-doc
                  contenteditable="true"
                  role="textbox"
                  aria-multiline="true"
                  aria-label="${kind === 'team' ? '成员介绍正文' : '正文'}"
                ></div>
              `
            : ''
        }
        ${kind === 'works' ? workMediaEditorHtml(item) : ''}
      </div>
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
      <button class="btn btn-ghost btn-sm" type="button" data-content-discard-draft ${hasContentDraft ? '' : 'hidden'}>丢弃草稿</button>
      <button class="btn btn-secondary btn-sm" type="button" data-save-action="draft">保存草稿</button>
      <button class="btn btn-primary btn-sm" type="button" data-save-action="publish">发布</button>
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
              <button class="btn btn-ghost btn-sm assistant-toolbar-trigger" type="button" data-assistant-focus>AI 预处理</button>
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
            ${assistantCardHtml()}
            ${
              isPage
                ? `<div class="page-settings-group" data-page-settings>${pageSettingsHtml(item.key, item, state.publicBaseUrl)}</div>`
                : `
                  <section class="admin-side-card">
                    <h2>${infoTitle}</h2>
                    ${editorFields(kind, item)}
                  </section>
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
  renderBodyDoc();
  renderAssistantFiles();
  if (kind === 'works') {
    updateWorkGalleryUi();
    updateWorkPlanUi();
  }
  observeEditorToolbar();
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
  const kind = state.editor.kind;
  const body = state.editor.body || [];

  if (kind === 'works') {
    const meta = lines('meta').map((line) => {
      const index = line.indexOf(':');
      return index < 0
        ? { label: line, value: '' }
        : { label: line.slice(0, index).trim(), value: line.slice(index + 1).trim() };
    });
    const gallery = $$('[data-work-gallery-item]', form)
      .map((item) => ({
        url: item.dataset.galleryUrl || '',
        alt: item.querySelector('[data-work-gallery-alt]')?.value.trim() || '',
        caption: item.querySelector('[data-work-gallery-caption]')?.value.trim() || '',
      }))
      .filter((item) => item.url);
    const plans = $$('[data-work-plan-item]', form)
      .map((item, index) => ({
        url: item.dataset.planUrl || '',
        filename: item.dataset.planFilename || '',
        original_name: item.dataset.planOriginalName || item.dataset.planFilename || '',
        bytes: Number(item.dataset.planBytes || 0),
        title:
          item.querySelector('[data-work-plan-title]')?.value.trim() || `项目计划书 ${index + 1}`,
        description: item.querySelector('[data-work-plan-description]')?.value.trim() || '',
      }))
      .filter((item) => item.url && item.filename);
    return {
      slug: value('slug'),
      title: value('title'),
      summary: value('summary'),
      year: value('year'),
      featured: Boolean(form.elements.featured?.checked),
      cover: value('cover') || 'grid',
      cover_image: value('cover_image'),
      gallery,
      plan: plans[0] || {},
      plans,
      accent: value('accent') || 'pink',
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
      avatar_url: value('avatar_url'),
      accent: value('accent') || 'pink',
      sort_order: number('sort_order'),
      bio: value('bio'),
      body,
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

async function saveEditor(action = '', { stay = false, pageAction = 'draft' } = {}) {
  const form = $('[data-editor-form]');
  if (!form || !state.editor) {
    return null;
  }
  if (!syncEditorDocument()) {
    setStatus('[data-view-status]', '正文过大，已停止保存；请拆分后再编辑。', 'error');
    return null;
  }
  const kind = state.editor.kind;
  try {
    const payload = readForm(form);
    if (kind === 'pages') {
      payload.action = pageAction;
    } else {
      payload.action = action || 'draft';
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
      const wasNew = state.editor.isNew;
      const effectiveData = kind === 'pages' ? (saved.draft_data ?? saved.data) : saved;
      state.editor.item = { ...state.editor.item, ...saved, data: effectiveData };
      state.editor.isNew = false;
      state.editor.dirty = false;
      form.dataset.version = String(saved.version ?? 1);
      $$('[data-editor-state]').forEach((node) => {
        node.textContent = '已保存';
      });
      if (wasNew && kind !== 'pages') {
        const nextHash = `#/content/${kind}/${saved.id}`;
        window.history.replaceState({}, '', nextHash);
        state.lastHash = nextHash;
        setHeader(`编辑${CONTENT_LABELS[kind].one}`, 'EDITOR');
        const titleNode = $('.editor-toolbar-title strong');
        if (titleNode) {
          titleNode.textContent = `编辑${CONTENT_LABELS[kind].one}`;
        }
      }
      $$('[data-page-version]').forEach((node) => {
        node.textContent = String(saved.version ?? '—');
      });
      if (kind === 'pages') {
        $$('[data-page-status]').forEach((node) => {
          node.textContent = saved.has_draft ? '有未发布草稿' : '已发布';
        });
        $$('[data-page-draft-time]').forEach((node) => {
          node.textContent = saved.draft_updated_at ? formatTime(saved.draft_updated_at) : '—';
        });
        $$('[data-page-discard-draft]').forEach((node) => {
          node.hidden = !saved.has_draft;
        });
      } else {
        $$('[data-public-state]').forEach((node) => {
          node.textContent = publicStateLabel(saved.status, Boolean(saved.has_draft));
          node.dataset.tone = saved.status === 'published' ? 'ok' : 'muted';
        });
        $$('[data-content-discard-draft]').forEach((node) => {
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

async function discardContentDraft() {
  if (!state.editor || state.editor.kind === 'pages' || state.editor.isNew) {
    return;
  }
  const confirmed = await confirmDialog({
    eyebrow: 'DISCARD DRAFT',
    title: '丢弃未发布草稿？',
    message: '工作草稿会被清除，编辑区恢复为当前线上版本，公开内容保持不变。',
    confirmLabel: '丢弃草稿',
    cancelLabel: '保留草稿',
  });
  if (!confirmed) {
    return;
  }
  try {
    await mutate(`/${state.editor.kind}/${state.editor.item.id}/draft`, 'DELETE', {
      version: state.editor.item.version,
    });
    state.editor.dirty = false;
    await renderRoute();
    setStatus('[data-view-status]', '未发布草稿已丢弃，已恢复为当前线上版本。', 'ok');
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
  const saved = await saveEditor('draft', { stay: true, pageAction: 'draft' });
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

function recruitmentStatusBadge(status) {
  const tone =
    status === 'admitted'
      ? 'ok'
      : ['rejected', 'withdrawn'].includes(status)
        ? 'error'
        : status === 'waitlisted'
          ? 'muted'
          : 'warn';
  return `<span class="admin-badge" data-tone="${tone}">${escapeHtml(RECRUITMENT_STATUS_LABELS[status] || status)}</span>`;
}

async function renderRecruitmentApplications() {
  setHeader('招新申请', 'RECRUITMENT');
  const filters = state.recruitment;
  const params = new URLSearchParams({
    page: String(filters.page),
    page_size: '20',
  });
  if (filters.status) {
    params.set('status', filters.status);
  }
  if (filters.query) {
    params.set('q', filters.query);
  }
  const data = await request(`/recruitment/applications?${params.toString()}`);
  filters.page = data.page;
  filters.status = data.status;
  filters.query = data.query;
  const totalCount = Object.values(data.status_counts || {}).reduce(
    (sum, count) => sum + Number(count || 0),
    0,
  );
  const statusOptions = [
    ['', `全部状态 · ${totalCount}`],
    ...Object.entries(RECRUITMENT_STATUS_LABELS).map(([value, label]) => [
      value,
      `${label} · ${data.status_counts?.[value] || 0}`,
    ]),
  ]
    .map(
      ([value, label]) =>
        `<option value="${escapeHtml(value)}"${value === filters.status ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    )
    .join('');
  const rows = data.items
    .map(
      (item) => `
        <article class="admin-list-row">
          <div>
            <div class="admin-list-title">
              ${recruitmentStatusBadge(item.status)}
              ${escapeHtml(item.name)}
              <span class="admin-muted">${escapeHtml(item.application_no)}</span>
            </div>
            <div class="admin-list-meta">
              <span>${escapeHtml(item.direction)}</span>
              <span>${escapeHtml(item.grade)} · ${escapeHtml(item.major)}</span>
              <span>${escapeHtml(formatTime(item.created_at))}</span>
            </div>
            <p class="admin-muted">${escapeHtml(item.skills || item.motivation.slice(0, 120))}</p>
          </div>
          <div class="admin-actions">
            <a class="btn btn-secondary btn-sm" href="#/recruitment/${item.id}">查看</a>
          </div>
        </article>
      `,
    )
    .join('');
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <div>
          <h2>报名记录</h2>
          <span class="admin-muted">共 ${data.total} 条 · 公开页内容可在“页面 → 招新与培养”中编辑</span>
        </div>
        <form class="message-search" data-recruitment-search>
          <input
            type="search"
            name="q"
            value="${escapeHtml(filters.query)}"
            maxlength="100"
            placeholder="搜索编号、姓名、邮箱、专业或方向"
            aria-label="搜索报名记录"
          />
          <select name="status" aria-label="报名状态">${statusOptions}</select>
          <button class="btn btn-secondary btn-sm" type="submit">筛选</button>
        </form>
      </div>
      <div class="admin-list">
        ${rows || '<p class="admin-empty">当前条件下没有报名记录。</p>'}
      </div>
      <div class="admin-pagination">
        <button class="btn btn-ghost btn-sm" type="button" data-recruitment-page="${data.page - 1}" ${data.page > 1 ? '' : 'disabled'}>上一页</button>
        <span class="admin-muted">第 ${data.page} / ${data.pages} 页</span>
        <button class="btn btn-ghost btn-sm" type="button" data-recruitment-page="${data.page + 1}" ${data.page < data.pages ? '' : 'disabled'}>下一页</button>
      </div>
    </section>
  `;
}

async function renderRecruitmentApplication(applicationId) {
  setHeader('报名详情', 'RECRUITMENT');
  const item = await request(`/recruitment/applications/${encodeURIComponent(applicationId)}`);
  const options = Object.entries(RECRUITMENT_STATUS_LABELS)
    .map(
      ([value, label]) =>
        `<option value="${escapeHtml(value)}"${value === item.status ? ' selected' : ''}>${escapeHtml(label)}</option>`,
    )
    .join('');
  const timeline = (item.events || [])
    .map(
      (event) => `
        <li class="recruitment-event">
          ${recruitmentStatusBadge(event.status)}
          <div>
            <strong>${escapeHtml(event.note || '状态已更新')}</strong>
            <small>${escapeHtml(formatTime(event.created_at))}${event.actor ? ` · ${escapeHtml(event.actor)}` : ''}</small>
          </div>
        </li>
      `,
    )
    .join('');
  const replyAddress = String(item.email || '')
    .split('@')
    .map((part) => encodeURIComponent(part))
    .join('@');
  const replyHref = `mailto:${replyAddress}?subject=${encodeURIComponent(`招新报名：${item.application_no}`)}`;
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <div>
          <div class="admin-list-title">
            ${recruitmentStatusBadge(item.status)}
            ${escapeHtml(item.name)}
          </div>
          <span class="admin-muted">${escapeHtml(item.application_no)}</span>
        </div>
        <a class="btn btn-ghost btn-sm" href="#/recruitment">返回列表</a>
      </div>
      <dl class="page-meta-list">
        <div><dt>邮箱</dt><dd>${escapeHtml(item.email)}</dd></div>
        <div><dt>手机号</dt><dd>${escapeHtml(item.phone || '—')}</dd></div>
        <div><dt>学号</dt><dd>${escapeHtml(item.student_id || '—')}</dd></div>
        <div><dt>年级 / 专业</dt><dd>${escapeHtml(item.grade)} · ${escapeHtml(item.major)}</dd></div>
        <div><dt>意向方向</dt><dd>${escapeHtml(item.direction)}</dd></div>
        <div><dt>提交时间</dt><dd>${escapeHtml(formatTime(item.created_at))}</dd></div>
      </dl>
      <div class="recruitment-detail-grid">
        <div>
          <h3>已有基础</h3>
          <p>${escapeHtml(item.skills || '未填写')}</p>
        </div>
        <div>
          <h3>报名说明</h3>
          <div class="admin-message-body">${escapeHtml(item.motivation)}</div>
        </div>
      </div>
      <div class="recruitment-status-editor">
        <h3>更新审核进度</h3>
        <div class="admin-editor-fields">
          <label class="page-field">
            <span>状态</span>
            <select data-recruitment-status>${options}</select>
          </label>
          <label class="page-field full">
            <span>进度说明</span>
            <textarea data-recruitment-note maxlength="1000" placeholder="填写给报名人查看的进度说明">${escapeHtml(item.status_note || '')}</textarea>
          </label>
        </div>
        <div class="admin-actions">
          <button class="btn btn-primary btn-sm" type="button" data-recruitment-update="${item.id}">保存进度</button>
          <a class="btn btn-secondary btn-sm" href="${replyHref}">邮件回复</a>
        </div>
      </div>
      <div class="recruitment-event-block">
        <h3>进度记录</h3>
        <ol class="recruitment-events">${timeline}</ol>
      </div>
    </section>
  `;
}

async function renderMessages() {
  setHeader('留言', 'MESSAGES');
  const messageState = state.messages;
  const params = new URLSearchParams({
    page: String(messageState.page),
    page_size: String(messageState.pageSize),
    status: messageState.status,
  });
  if (messageState.query) {
    params.set('q', messageState.query);
  }
  const data = await request(`/messages?${params.toString()}`);
  messageState.page = data.page;
  messageState.status = data.status;
  messageState.query = data.q;
  updateUnreadBadge(data.unread);
  const currentIds = new Set(data.items.map((item) => item.id));
  messageState.selected = new Set(
    [...messageState.selected].filter((messageId) => currentIds.has(messageId)),
  );
  const selectedCount = messageState.selected.size;
  const allSelected = data.items.length > 0 && selectedCount === data.items.length;
  const rows = data.items
    .map(
      (item) => `
        <article class="admin-message-row${messageState.selected.has(item.id) ? ' is-selected' : ''}">
          <input
            class="admin-message-check"
            type="checkbox"
            data-message-select="${item.id}"
            aria-label="选择留言：${escapeHtml(item.subject)}"
            ${messageState.selected.has(item.id) ? 'checked' : ''}
          />
          <div class="admin-message-main">
            <div class="admin-list-title">
              ${item.read_at ? '' : '<span class="admin-badge" data-tone="warn">未读</span> '}
              ${escapeHtml(item.subject)}
            </div>
            <div class="admin-list-meta">
              <span>${escapeHtml(item.name)} · ${escapeHtml(item.email)}</span>
              <span>${escapeHtml(formatTime(item.created_at))}</span>
              ${item.archived_at ? '<span>已归档</span>' : ''}
              ${
                item.notification
                  ? `<span class="admin-badge" data-tone="${notificationTone(item.notification)}">${escapeHtml(notificationLabel(item.notification))}</span>`
                  : ''
              }
            </div>
            <p class="admin-muted">${escapeHtml(item.excerpt)}</p>
          </div>
          <div class="admin-actions">
            <a class="btn btn-secondary btn-sm" href="#/messages/${item.id}">查看</a>
          </div>
        </article>
      `,
    )
    .join('');
  const statusOptions = Object.entries(MESSAGE_STATUS_LABELS)
    .map(
      ([value, label]) =>
        `<option value="${value}" ${value === messageState.status ? 'selected' : ''}>${label}</option>`,
    )
    .join('');
  $('[data-view-root]').innerHTML = `
    <section class="admin-card">
      <div class="admin-list-head">
        <div>
          <h2>联系留言</h2>
          <span class="admin-muted">共 ${data.total} 条 · 未读 ${data.unread} 条</span>
        </div>
        <form class="message-search" data-message-search>
          <input
            type="search"
            name="q"
            value="${escapeHtml(messageState.query)}"
            maxlength="100"
            placeholder="搜索姓名、邮箱、主题或正文"
            aria-label="搜索留言"
          />
          <select name="status" aria-label="留言状态">${statusOptions}</select>
          <button class="btn btn-secondary btn-sm" type="submit">筛选</button>
        </form>
      </div>
      <div class="message-bulk-bar">
        <label class="message-select-all">
          <input type="checkbox" data-message-select-all ${allSelected ? 'checked' : ''} ${data.items.length ? '' : 'disabled'} />
          全选本页
        </label>
        <span class="admin-muted" data-message-selected-count>已选 ${selectedCount} 条</span>
        <div class="admin-actions">
          <button class="btn btn-ghost btn-sm" type="button" data-message-bulk="read" data-message-value="true" ${selectedCount ? '' : 'disabled'}>标为已读</button>
          <button class="btn btn-ghost btn-sm" type="button" data-message-bulk="read" data-message-value="false" ${selectedCount ? '' : 'disabled'}>标为未读</button>
          <button class="btn btn-ghost btn-sm" type="button" data-message-bulk="archived" data-message-value="true" ${selectedCount ? '' : 'disabled'}>归档</button>
          <button class="btn btn-ghost btn-sm" type="button" data-message-bulk="archived" data-message-value="false" ${selectedCount ? '' : 'disabled'}>取消归档</button>
        </div>
      </div>
      <div class="admin-list">${rows || '<p class="admin-empty">当前筛选条件下没有留言。</p>'}</div>
      <div class="admin-pagination">
        <button class="btn btn-ghost btn-sm" type="button" data-message-page="${data.page - 1}" ${data.page > 1 ? '' : 'disabled'}>上一页</button>
        <span class="admin-muted">第 ${data.page} / ${data.pages} 页</span>
        <button class="btn btn-ghost btn-sm" type="button" data-message-page="${data.page + 1}" ${data.page < data.pages ? '' : 'disabled'}>下一页</button>
      </div>
    </section>
  `;
}

async function renderMessageDetail(messageId) {
  setHeader('留言详情', 'MESSAGES');
  const item = await request(`/messages/${encodeURIComponent(messageId)}`);
  const status = item.archived_at ? '已归档' : item.read_at ? '已读' : '未读';
  const notification = item.notification;
  const notificationStatus = notification ? notificationLabel(notification) : '无通知记录';
  const notificationMeta = notification
    ? `${notification.attempts}/${notification.max_attempts} 次尝试${
        notification.sent_at
          ? ` · 发送于 ${formatTime(notification.sent_at)}`
          : notification.next_attempt_at
            ? ` · 下次 ${formatTime(notification.next_attempt_at)}`
            : ''
      }`
    : '';
  const notificationCanRetry =
    !notification || ['failed', 'disabled'].includes(notification.status);
  const replyHref = `mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent(`回复：${item.subject}`)}`;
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
        <div>
          <dt>邮件通知</dt>
          <dd>
            ${notification ? `<span class="admin-badge" data-tone="${notificationTone(notification)}">${escapeHtml(notificationStatus)}</span> ` : ''}
            ${escapeHtml(notificationMeta)}
            ${notification?.last_error ? `<br /><small class="admin-muted">${escapeHtml(notification.last_error)}</small>` : ''}
          </dd>
        </div>
      </dl>
      <div class="admin-message-body">${escapeHtml(item.message)}</div>
      <div class="admin-actions">
        <a class="btn btn-primary btn-sm" href="${replyHref}">邮件回复</a>
        ${
          notificationCanRetry
            ? `<button class="btn btn-secondary btn-sm" type="button" data-message-notify-retry="${item.id}">${notification ? '重新发送通知' : '发送邮件通知'}</button>`
            : ''
        }
        <button class="btn btn-secondary btn-sm" type="button" data-message-read="${item.read_at ? 'false' : 'true'}">${item.read_at ? '标记未读' : '标记已读'}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-message-archive="${item.archived_at ? 'false' : 'true'}">${item.archived_at ? '取消归档' : '归档'}</button>
      </div>
    </section>
  `;
}

function notificationLabel(notification) {
  const label = NOTIFICATION_STATUS_LABELS[notification.status] || notification.status;
  if (notification.status === 'retry' && notification.attempts > 0) {
    return `${label} ${notification.attempts}/${notification.max_attempts}`;
  }
  return label;
}

function notificationTone(notification) {
  if (notification.status === 'sent') {
    return 'ok';
  }
  if (notification.status === 'failed') {
    return 'error';
  }
  return ['pending', 'sending', 'retry'].includes(notification.status) ? 'warn' : 'muted';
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
  const easterSaveButton = event.target.closest('[data-easter-save]');
  if (easterSaveButton) {
    await saveEasterEggView(easterSaveButton.dataset.easterSave || 'draft');
    return;
  }

  if (event.target.closest('[data-easter-preview]')) {
    await previewEasterEgg();
    return;
  }

  if (event.target.closest('[data-easter-discard-draft]')) {
    await discardEasterEggDraft();
    return;
  }

  const easterPick = event.target.closest('[data-easter-pick]');
  if (easterPick) {
    const mediaId = easterPick.dataset.mediaId || '';
    const url = easterPick.dataset.url || '';
    if ($$('[data-easter-photo-item]').length >= EASTER_EGG_PHOTO_LIMIT) {
      setStatus('[data-view-status]', `彩蛋页最多保存 ${EASTER_EGG_PHOTO_LIMIT} 张照片。`, 'error');
      return;
    }
    if (easterPhotoSelected(mediaId, url)) {
      return;
    }
    const name = String(easterPick.dataset.name || '彩蛋照片').slice(0, 80);
    const added = appendEasterPhoto(
      {
        media_id: mediaId || null,
        url,
        srcset: easterPick.dataset.srcset || '',
        width: Number(easterPick.dataset.width) || 0,
        height: Number(easterPick.dataset.height) || 0,
        alt: easterPick.dataset.alt || name,
        caption: name,
        note: '',
      },
      { focus: true },
    );
    if (added) {
      setStatus('[data-view-status]', '照片已加入彩蛋页，保存或发布后生效。', 'ok');
    }
    return;
  }

  const easterPhotoAction = event.target.closest('[data-easter-photo-action]');
  if (easterPhotoAction) {
    const item = easterPhotoAction.closest('[data-easter-photo-item]');
    const list = item?.parentElement;
    if (!item || !list) {
      return;
    }
    const action = easterPhotoAction.dataset.easterPhotoAction;
    if (action === 'remove') {
      item.remove();
    } else if (action === 'up' && item.previousElementSibling) {
      list.insertBefore(item, item.previousElementSibling);
    } else if (action === 'down' && item.nextElementSibling) {
      list.insertBefore(item.nextElementSibling, item);
    } else {
      return;
    }
    renumberEasterPhotos();
    return;
  }

  const assistantFocus = event.target.closest('[data-assistant-focus]');
  if (assistantFocus) {
    const card = $('[data-assistant-card]');
    card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (state.assistantFiles.length || state.assistantBusy) {
      $('[data-assistant-run]')?.focus({ preventScroll: true });
    } else {
      $('[data-assistant-files]')?.click();
    }
    return;
  }

  const assistantRemove = event.target.closest('[data-assistant-remove]');
  if (assistantRemove) {
    if (state.assistantBusy) {
      return;
    }
    const index = Number(assistantRemove.dataset.assistantRemove);
    if (Number.isInteger(index) && index >= 0 && index < state.assistantFiles.length) {
      state.assistantFiles.splice(index, 1);
      renderAssistantFiles();
      const status = $('[data-assistant-status]');
      if (status) {
        status.textContent = state.assistantFiles.length
          ? `已移除 1 个文件，当前共 ${state.assistantFiles.length} 个。`
          : '已移除全部参考文件。';
        status.dataset.tone = '';
      }
    }
    return;
  }

  const assistantRun = event.target.closest('[data-assistant-run]');
  if (assistantRun) {
    await runAssistantPreprocess();
    return;
  }

  const assistantRetryButton = event.target.closest('[data-assistant-retry]');
  if (assistantRetryButton) {
    await retryAssistantPreprocess();
    return;
  }

  const previewThemeButton = event.target.closest('[data-hero-preview-theme]');
  if (previewThemeButton) {
    state.heroPreviewTheme = state.heroPreviewTheme === 'dark' ? 'light' : 'dark';
    const stage = $('[data-hero-studio-stage]');
    if (stage) {
      stage.dataset.previewTheme = state.heroPreviewTheme;
    }
    previewThemeButton.textContent = `预览：${state.heroPreviewTheme === 'dark' ? '深色' : '浅色'}`;
    return;
  }

  const studioTab = event.target.closest('[data-hero-studio-tab]');
  if (studioTab) {
    state.heroEditorKey = studioTab.dataset.heroStudioTab || 'home';
    await renderGallery();
    return;
  }

  const heroPick = event.target.closest('[data-hero-pick]');
  if (heroPick) {
    const mediaId = heroPick.dataset.heroPick ? Number(heroPick.dataset.heroPick) : null;
    await applyHeroSelection(state.heroEditorKey, mediaId);
    return;
  }

  const heroFitButton = event.target.closest('[data-hero-fit-mode]');
  if (heroFitButton) {
    const surface = $('[data-hero-drag-surface]');
    if (surface) {
      const fitMode = normalizeHeroFit(heroFitButton.dataset.heroFitMode);
      const zoom = fitMode === 'contain' ? HERO_ZOOM_MIN : DEFAULT_HERO_ZOOM;
      const mediaId = Number(surface.dataset.mediaId || 0) || null;
      const x =
        fitMode === 'contain' && normalizeHeroFit(surface.dataset.fitMode) !== 'contain'
          ? 100
          : surface.dataset.positionX;
      applyStudioPosition(
        surface,
        x,
        surface.dataset.positionY,
        surface.dataset.maskWidth,
        zoom,
        fitMode,
      );
      persistStudioPosition(
        surface.dataset.heroDragSurface,
        mediaId,
        x,
        surface.dataset.positionY,
        surface.dataset.maskWidth,
        zoom,
        fitMode,
      ).catch(() => {});
    }
    return;
  }

  const saveHeroPositionButton = event.target.closest('[data-hero-position-save]');
  if (saveHeroPositionButton) {
    const surface = $('[data-hero-drag-surface]');
    const mediaId = Number(surface?.dataset.mediaId || 0) || null;
    if (surface) {
      saveHeroPositionButton.disabled = true;
      try {
        await persistStudioPosition(
          surface.dataset.heroDragSurface,
          mediaId,
          surface.dataset.positionX,
          surface.dataset.positionY,
          surface.dataset.maskWidth,
          surface.dataset.zoom,
          surface.dataset.fitMode,
        );
      } catch {
        // persistStudioPosition has already shown the error.
      } finally {
        if (saveHeroPositionButton.isConnected) {
          saveHeroPositionButton.disabled = false;
        }
      }
    }
    return;
  }

  const saveHeroDefaultButton = event.target.closest('[data-hero-default-save]');
  if (saveHeroDefaultButton) {
    const surface = $('[data-hero-drag-surface]');
    if (surface) {
      saveHeroDefaultButton.disabled = true;
      try {
        const result = await mutate(
          `/heroes/${encodeURIComponent(surface.dataset.heroDragSurface)}/default`,
          'PUT',
          {
            position_x: clampPosition(surface.dataset.positionX, 50),
            position_y: clampPosition(surface.dataset.positionY, 45),
            mask_width: normalizeMaskWidth(surface.dataset.maskWidth),
            zoom: normalizeZoom(surface.dataset.zoom),
            fit_mode: normalizeHeroFit(surface.dataset.fitMode),
          },
        );
        cacheHeroSettings(result.heroes || {});
        await renderGallery();
        setStatus(
          '[data-view-status]',
          `已将当前构图设为${HERO_PAGE_LABELS[surface.dataset.heroDragSurface]?.label || surface.dataset.heroDragSurface}的默认构图。`,
          'ok',
        );
      } catch (error) {
        setStatus('[data-view-status]', error.message, 'error');
        if (saveHeroDefaultButton.isConnected) {
          saveHeroDefaultButton.disabled = false;
        }
      }
    }
    return;
  }

  const resetHeroPosition = event.target.closest('[data-hero-position-reset]');
  if (resetHeroPosition) {
    const surface = $('[data-hero-drag-surface]');
    const mediaId = Number(surface?.dataset.mediaId || 0) || null;
    if (surface) {
      resetHeroPosition.disabled = true;
      const defaults = studioDefaultsFromSurface(surface);
      applyStudioPosition(
        surface,
        defaults.x,
        defaults.y,
        defaults.maskWidth,
        defaults.zoom,
        defaults.fit,
      );
      try {
        await persistStudioPosition(
          surface.dataset.heroDragSurface,
          mediaId,
          defaults.x,
          defaults.y,
          defaults.maskWidth,
          defaults.zoom,
          defaults.fit,
          { announce: false },
        );
        setStatus(
          '[data-view-status]',
          `已恢复${HERO_PAGE_LABELS[surface.dataset.heroDragSurface]?.label || surface.dataset.heroDragSurface}的${defaults.isCustom ? '自定义' : '系统'}默认构图。`,
          'ok',
        );
      } catch {
        // persistStudioPosition has already shown the error.
      } finally {
        if (resetHeroPosition.isConnected) {
          resetHeroPosition.disabled = false;
        }
      }
    }
    return;
  }

  const galleryRename = event.target.closest('[data-gallery-rename]');
  if (galleryRename) {
    const item = galleryRename.closest('.gallery-item');
    const form = item?.querySelector('[data-gallery-rename-form]');
    if (form) {
      form.hidden = false;
      galleryRename.hidden = true;
      const input = form.querySelector('input[name="original_name"]');
      input?.focus();
      input?.select();
    }
    return;
  }

  const renameCancel = event.target.closest('[data-gallery-rename-cancel]');
  if (renameCancel) {
    const item = renameCancel.closest('.gallery-item');
    const form = item?.querySelector('[data-gallery-rename-form]');
    const renameButton = item?.querySelector('[data-gallery-rename]');
    if (form) {
      form.hidden = true;
    }
    if (renameButton) {
      renameButton.hidden = false;
    }
    return;
  }

  const galleryDelete = event.target.closest('[data-gallery-delete]');
  if (galleryDelete) {
    const confirmed = await confirmDialog({
      eyebrow: 'DELETE MEDIA',
      title: '从图库删除这张图片？',
      message: '删除后无法恢复；如果图片仍被正文、封面或页面背景使用，系统会阻止删除。',
      confirmLabel: '删除',
    });
    if (!confirmed) {
      return;
    }
    try {
      await mutate(`/gallery/${encodeURIComponent(galleryDelete.dataset.galleryDelete)}`, 'DELETE');
      await renderGallery();
      setStatus('[data-view-status]', '已从图库删除图片。', 'ok');
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const formatButton = event.target.closest('[data-format-command]');
  if (formatButton) {
    runFormatCommand(formatButton.dataset.formatCommand);
    updateToolbarState();
    return;
  }

  const toolAction = event.target.closest('[data-tool-action]');
  if (toolAction) {
    runToolAction(toolAction.dataset.toolAction);
    updateToolbarState();
    return;
  }

  const textColor = event.target.closest('[data-format-color]');
  if (textColor) {
    applyInlineStyle('color', textColor.dataset.formatColor);
    closeEditorPopovers();
    updateToolbarState();
    return;
  }

  const highlightColor = event.target.closest('[data-format-highlight]');
  if (highlightColor) {
    applyInlineStyle('backgroundColor', highlightColor.dataset.formatHighlight);
    closeEditorPopovers();
    updateToolbarState();
    return;
  }

  const toolbarSummary = event.target.closest('.editor-toolbar summary');
  if (toolbarSummary) {
    closeEditorPopovers(toolbarSummary.parentElement);
    return;
  }

  const image = event.target.closest('[data-editor-doc] img');
  if (image) {
    selectEditorImage(image);
    return;
  }

  const workGalleryAction = event.target.closest('[data-work-gallery-action]');
  if (workGalleryAction) {
    const item = workGalleryAction.closest('[data-work-gallery-item]');
    const list = item?.parentElement;
    if (!item || !list) {
      return;
    }
    const action = workGalleryAction.dataset.workGalleryAction;
    if (action === 'remove') {
      item.remove();
    } else if (action === 'up' && item.previousElementSibling) {
      list.insertBefore(item, item.previousElementSibling);
    } else if (action === 'down' && item.nextElementSibling) {
      list.insertBefore(item.nextElementSibling, item);
    } else {
      return;
    }
    updateWorkGalleryUi();
    markEditorDirty();
    return;
  }

  const workPlanAction = event.target.closest('[data-work-plan-action]');
  if (workPlanAction) {
    const item = workPlanAction.closest('[data-work-plan-item]');
    const list = item?.parentElement;
    if (!item || !list) {
      return;
    }
    const action = workPlanAction.dataset.workPlanAction;
    if (action === 'remove') {
      item.remove();
    } else if (action === 'up' && item.previousElementSibling) {
      list.insertBefore(item, item.previousElementSibling);
    } else if (action === 'down' && item.nextElementSibling) {
      list.insertBefore(item.nextElementSibling, item);
    } else {
      return;
    }
    updateWorkPlanUi();
    markEditorDirty();
    return;
  }

  const imageClear = event.target.closest('[data-image-clear]');
  if (imageClear) {
    const field = imageClear.closest('[data-image-field]');
    if (field) {
      setImageFieldValue(field, '');
    }
    return;
  }

  const outline = event.target.closest('[data-outline-target]');
  if (outline) {
    const target = $(`[data-editor-doc] [data-outline-target="${outline.dataset.outlineTarget}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  const archiveButton = event.target.closest('[data-content-archive]');
  if (archiveButton) {
    const confirmed = await confirmDialog({
      eyebrow: 'UNPUBLISH CONTENT',
      title: '下架已发布内容？',
      message: '下架后公开页会立即停止显示该内容；未发布的工作草稿会保留，之后可以重新发布。',
      confirmLabel: '下架',
      cancelLabel: '取消',
    });
    if (!confirmed) {
      return;
    }
    await saveEditor('archive');
    return;
  }

  if (event.target.closest('[data-content-discard-draft]')) {
    await discardContentDraft();
    return;
  }

  const saveButton = event.target.closest('[data-save-action]');
  if (saveButton) {
    const action = saveButton.dataset.saveAction;
    await saveEditor(action, { stay: action === 'draft' });
    return;
  }

  if (event.target.closest('[data-web-preview]')) {
    await previewPage();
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

  const recruitmentPage = event.target.closest('[data-recruitment-page]');
  if (recruitmentPage) {
    state.recruitment.page = Math.max(1, Number(recruitmentPage.dataset.recruitmentPage) || 1);
    await renderRoute();
    return;
  }

  const recruitmentUpdate = event.target.closest('[data-recruitment-update]');
  if (recruitmentUpdate) {
    const editor = recruitmentUpdate.closest('.recruitment-status-editor');
    const statusControl = editor?.querySelector('[data-recruitment-status]');
    const noteControl = editor?.querySelector('[data-recruitment-note]');
    const status = statusControl instanceof HTMLSelectElement ? statusControl.value : '';
    const note = noteControl instanceof HTMLTextAreaElement ? noteControl.value.trim() : '';
    recruitmentUpdate.disabled = true;
    try {
      await mutate(
        `/recruitment/applications/${encodeURIComponent(recruitmentUpdate.dataset.recruitmentUpdate || '')}`,
        'PATCH',
        { status, note },
      );
      await renderRoute();
      setStatus('[data-view-status]', '报名进度已更新。', 'ok');
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
      if (recruitmentUpdate.isConnected) {
        recruitmentUpdate.disabled = false;
      }
    }
    return;
  }

  const messageBulk = event.target.closest('[data-message-bulk]');
  if (messageBulk) {
    const ids = [...state.messages.selected];
    if (!ids.length) {
      return;
    }
    const field = messageBulk.dataset.messageBulk;
    const value = messageBulk.dataset.messageValue === 'true';
    try {
      await mutate('/messages/bulk', 'PATCH', { ids, [field]: value });
      state.messages.selected.clear();
      await renderRoute();
      setStatus('[data-view-status]', `已更新 ${ids.length} 条留言。`, 'ok');
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const messagePage = event.target.closest('[data-message-page]');
  if (messagePage) {
    state.messages.page = Math.max(1, Number(messagePage.dataset.messagePage) || 1);
    state.messages.selected.clear();
    await renderRoute();
    return;
  }

  const markRead = event.target.closest('[data-message-read]');
  if (markRead) {
    try {
      await mutate(
        `/messages/${encodeURIComponent(window.location.hash.split('/').pop())}`,
        'PATCH',
        {
          read: markRead.dataset.messageRead === 'true',
        },
      );
      await renderRoute();
      await refreshUnreadBadge();
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
    }
    return;
  }

  const retryNotification = event.target.closest('[data-message-notify-retry]');
  if (retryNotification) {
    retryNotification.disabled = true;
    try {
      await mutate(
        `/messages/${encodeURIComponent(retryNotification.dataset.messageNotifyRetry)}/notification/retry`,
        'POST',
        {},
      );
      await renderRoute();
      setStatus('[data-view-status]', '邮件通知已重新加入发送队列。', 'ok');
    } catch (error) {
      setStatus('[data-view-status]', error.message, 'error');
      if (retryNotification.isConnected) {
        retryNotification.disabled = false;
      }
    }
    return;
  }

  const archive = event.target.closest('[data-message-archive]');
  if (archive) {
    try {
      await mutate(
        `/messages/${encodeURIComponent(window.location.hash.split('/').pop())}`,
        'PATCH',
        {
          archived: archive.dataset.messageArchive === 'true',
        },
      );
      await renderRoute();
      await refreshUnreadBadge();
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
      await mutate(
        `/credentials/${encodeURIComponent(revokeCredential.dataset.revokeCredential)}`,
        'DELETE',
      );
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

function activeDoc() {
  const doc = $('[data-editor-doc]');
  return doc && state.editor ? doc : null;
}

function docSelectionInside(doc) {
  const selection = window.getSelection();
  return Boolean(
    selection?.rangeCount &&
    selection.anchorNode &&
    doc.contains(selection.anchorNode) &&
    (!selection.focusNode || doc.contains(selection.focusNode)),
  );
}

function rememberDocRange() {
  const doc = activeDoc();
  if (!doc || !docSelectionInside(doc)) {
    return;
  }
  state.docRange = window.getSelection().getRangeAt(0).cloneRange();
}

function restoreDocSelection() {
  const doc = activeDoc();
  if (!doc) {
    return false;
  }
  const wasInside = docSelectionInside(doc);
  doc.focus();
  const selection = window.getSelection();
  if (wasInside && docSelectionInside(doc)) {
    return true;
  }
  if (state.docRange && doc.contains(state.docRange.commonAncestorContainer)) {
    selection.removeAllRanges();
    selection.addRange(state.docRange);
    return true;
  }
  return false;
}

function closestDocElement(selector) {
  const doc = activeDoc();
  if (!doc) {
    return null;
  }
  const selection = window.getSelection();
  const anchor = selection?.anchorNode || state.docRange?.startContainer || null;
  if (!anchor) {
    return null;
  }
  const node = anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement;
  const element = node?.closest?.(selector);
  if (!element || !doc.contains(element)) {
    return null;
  }
  return element;
}

function closestDocBlock() {
  const doc = activeDoc();
  const block = closestDocElement('p, h2, h3, h4, h5, h6, blockquote, pre, li, div, th, td');
  if (!block || block === doc) {
    return null;
  }
  return block;
}

function syncDocFromDom() {
  if (!state.editor) {
    return;
  }
  const doc = activeDoc();
  if (!doc) {
    return;
  }
  const selection = window.getSelection();
  const savedRange =
    selection?.rangeCount && doc.contains(selection.anchorNode)
      ? selection.getRangeAt(0).cloneRange()
      : null;
  normalizeDocStructure(doc);
  if (savedRange && doc.contains(savedRange.commonAncestorContainer)) {
    selection.removeAllRanges();
    selection.addRange(savedRange);
    state.docRange = savedRange;
  }
  state.editor.body = parseDocBlocks(doc);
  markEditorDirty();
  scheduleStats();
  scheduleOutline();
  if (state.selectedImage) {
    if (state.selectedImage.isConnected && doc.contains(state.selectedImage)) {
      updateImageOverlay();
    } else {
      hideEditorImage();
    }
  }
}

function ensureImageOverlay() {
  let overlay = document.querySelector('[data-image-overlay]');
  if (overlay) {
    return overlay;
  }
  overlay = document.createElement('div');
  overlay.className = 'editor-image-overlay';
  overlay.dataset.imageOverlay = '';
  overlay.hidden = true;
  overlay.innerHTML = `
    <span class="editor-image-size" data-image-size></span>
    <span class="editor-image-move-hint">拖动移动</span>
    ${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
      .map(
        (handle) =>
          `<span class="editor-image-handle editor-image-handle-${handle}" data-image-handle="${handle}" title="拖动调整大小"></span>`,
      )
      .join('')}
  `;
  overlay.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    if (event.target.closest('[data-image-handle]')) {
      startImageResize(event, event.target.closest('[data-image-handle]').dataset.imageHandle);
    } else {
      startImageMove(event);
    }
  });
  document.body.append(overlay);
  return overlay;
}

function ensureImageDropIndicator() {
  let indicator = document.querySelector('[data-image-drop]');
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.className = 'editor-image-drop';
    indicator.dataset.imageDrop = '';
    indicator.hidden = true;
    document.body.append(indicator);
  }
  return indicator;
}

function selectEditorImage(image) {
  if (!image || !image.isConnected) {
    return;
  }
  const doc = activeDoc();
  if (!doc || !doc.contains(image)) {
    return;
  }
  state.selectedImage = image;
  image.draggable = false;
  if (!image.complete) {
    image.addEventListener('load', updateImageOverlay, { once: true });
    image.addEventListener('error', updateImageOverlay, { once: true });
  }
  ensureImageOverlay();
  updateImageOverlay();
}

function hideEditorImage() {
  state.selectedImage = null;
  const overlay = document.querySelector('[data-image-overlay]');
  if (overlay) {
    overlay.hidden = true;
  }
  const indicator = document.querySelector('[data-image-drop]');
  if (indicator) {
    indicator.hidden = true;
  }
}

function updateImageOverlay() {
  const image = state.selectedImage;
  const overlay = document.querySelector('[data-image-overlay]');
  if (!overlay) {
    return;
  }
  if (!image || !image.isConnected) {
    overlay.hidden = true;
    return;
  }
  const rect = image.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    overlay.hidden = true;
    return;
  }
  overlay.hidden = false;
  overlay.style.left = `${rect.left}px`;
  overlay.style.top = `${rect.top}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  const size = overlay.querySelector('[data-image-size]');
  if (size) {
    size.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
  }
}

function startImageResize(event, handle) {
  const image = state.selectedImage;
  if (!image) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const rect = image.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    return;
  }
  const doc = activeDoc();
  const startX = event.clientX;
  const startY = event.clientY;
  const startWidth = rect.width;
  const ratio = rect.width / rect.height;
  const maxWidth = Math.max(40, doc?.clientWidth || rect.width);
  image.classList.add('is-resizing');

  const onMove = (moveEvent) => {
    const dx = moveEvent.clientX - startX;
    const dy = moveEvent.clientY - startY;
    let delta = 0;
    if (handle.includes('e')) {
      delta += dx;
    }
    if (handle.includes('w')) {
      delta -= dx;
    }
    if (handle.includes('s')) {
      delta += dy * ratio;
    }
    if (handle.includes('n')) {
      delta -= dy * ratio;
    }
    if (handle.length === 2) {
      delta /= 2;
    }
    const width = Math.min(maxWidth, Math.max(40, startWidth + delta));
    image.setAttribute('width', String(Math.round(width)));
    image.removeAttribute('height');
    updateImageOverlay();
  };

  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    image.classList.remove('is-resizing');
    markEditorDirty();
    syncDocFromDom();
    selectEditorImage(image);
  };

  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}

function findImageDropTarget(doc, image, clientY) {
  if (!doc) {
    return null;
  }
  const candidates = Array.from(doc.children).filter((node) => {
    if (node === image || node.contains(image)) {
      return false;
    }
    return node.getBoundingClientRect().height > 0;
  });
  if (!candidates.length) {
    return null;
  }
  for (const node of candidates) {
    const rect = node.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      return { node, before: true, y: rect.top };
    }
  }
  const last = candidates[candidates.length - 1];
  return { node: last, before: false, y: last.getBoundingClientRect().bottom };
}

function startImageMove(event) {
  const image = state.selectedImage;
  const doc = activeDoc();
  if (!image || !doc) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const startX = event.clientX;
  const startY = event.clientY;
  const indicator = ensureImageDropIndicator();
  let started = false;
  let dropTarget = null;

  const showIndicator = (target) => {
    if (!target) {
      indicator.hidden = true;
      return;
    }
    const rect = doc.getBoundingClientRect();
    indicator.hidden = false;
    indicator.style.left = `${rect.left}px`;
    indicator.style.top = `${target.y}px`;
    indicator.style.width = `${rect.width}px`;
  };

  const onMove = (moveEvent) => {
    if (!started) {
      if (Math.abs(moveEvent.clientX - startX) < 5 && Math.abs(moveEvent.clientY - startY) < 5) {
        return;
      }
      started = true;
      image.classList.add('is-dragging');
      document.body.classList.add('editor-image-dragging');
    }
    dropTarget = findImageDropTarget(doc, image, moveEvent.clientY);
    showIndicator(dropTarget);
  };

  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    indicator.hidden = true;
    document.body.classList.remove('editor-image-dragging');
    image.classList.remove('is-dragging');
    if (!started || !dropTarget) {
      return;
    }
    if (dropTarget.before) {
      dropTarget.node.before(image);
    } else {
      dropTarget.node.after(image);
    }
    normalizeDocStructure(doc);
    syncDocFromDom();
    selectEditorImage(image);
    image.scrollIntoView({ block: 'nearest' });
  };

  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片解码失败'));
    image.src = source;
  });
}

async function compressPastedImage(file) {
  if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) {
    return '';
  }
  const source = await readFileAsDataUrl(file);
  const image = await loadImageElement(source);
  const maxSide = 1280;
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const preserveAlpha = /^image\/(png|gif|webp)$/i.test(file.type);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    return '';
  }
  if (!preserveAlpha) {
    context.fillStyle = '#fff9ee';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(image, 0, 0, width, height);
  if (preserveAlpha) {
    const webp = canvas.toDataURL('image/webp', 0.85);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
  }
  return canvas.toDataURL('image/jpeg', 0.82);
}

const PASTE_ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'DEL',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'A',
  'CODE',
  'PRE',
  'HR',
  'IMG',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
  'TH',
  'TD',
  'CAPTION',
  'COLGROUP',
  'COL',
]);

function keepPasteAttribute(tag, name) {
  const attribute = name.toLowerCase();
  if (tag === 'A') {
    return attribute === 'href' || attribute === 'title';
  }
  if (tag === 'IMG') {
    return ['src', 'alt', 'width', 'height'].includes(attribute);
  }
  if (tag === 'TD' || tag === 'TH') {
    return attribute === 'colspan' || attribute === 'rowspan';
  }
  return false;
}

function cleanPastedHtml(raw) {
  const template = document.createElement('template');
  template.content.append(sanitizeFragment(raw));
  template.content
    .querySelectorAll('style, meta, link, xml, script, iframe, object, embed')
    .forEach((node) => node.remove());

  const removeComments = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        removeComments(child);
      }
    });
  };
  removeComments(template.content);

  const unwrapDisallowed = (node) => {
    [...node.children].forEach((child) => {
      unwrapDisallowed(child);
      if (!PASTE_ALLOWED_TAGS.has(child.tagName)) {
        child.replaceWith(...child.childNodes);
      }
    });
  };
  unwrapDisallowed(template.content);

  template.content.querySelectorAll('*').forEach((element) => {
    [...element.attributes].forEach((attribute) => {
      if (!keepPasteAttribute(element.tagName, attribute.name)) {
        element.removeAttribute(attribute.name);
      }
    });
    if (element.tagName === 'IMG') {
      const src = element.getAttribute('src') || '';
      if (!/^(https?:\/\/|\/(?!\/)|data:image\/(?:png|jpe?g|gif|webp);base64,)/i.test(src)) {
        element.remove();
      }
    } else if (element.tagName === 'A') {
      const href = element.getAttribute('href') || '';
      if (href && !/^(https?:\/\/|mailto:|\/(?!\/)|#|\?)/i.test(href)) {
        element.removeAttribute('href');
      }
    }
  });

  template.content.querySelectorAll('p').forEach((paragraph) => {
    if (!paragraph.textContent.trim() && !paragraph.querySelector('img, br')) {
      paragraph.remove();
    }
  });

  return template.innerHTML.trim();
}

async function handleEditorPaste(event) {
  if (!state.editor || !event.target.closest?.('[data-editor-doc]')) {
    return;
  }
  const clipboard = event.clipboardData;
  const files = Array.from(clipboard?.items || [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter(Boolean);

  if (!files.length) {
    // 非图片粘贴：清洗 Word / 网页带来的 HTML，只保留站内允许的结构。
    const html = clipboard?.getData('text/html') || '';
    if (!html) {
      return;
    }
    const cleaned = cleanPastedHtml(html);
    if (!cleaned) {
      return;
    }
    event.preventDefault();
    if (!restoreDocSelection()) {
      return;
    }
    document.execCommand('insertHTML', false, cleaned);
    syncDocFromDom();
    return;
  }

  event.preventDefault();
  if (!restoreDocSelection()) {
    return;
  }
  const selection = window.getSelection();
  const pasteRange =
    selection?.rangeCount && activeDoc()?.contains(selection.anchorNode)
      ? selection.getRangeAt(0).cloneRange()
      : null;

  let processed;
  try {
    processed = (await Promise.all(files.map((file) => compressPastedImage(file)))).filter(Boolean);
  } catch {
    processed = [];
  }
  if (!processed.length) {
    setStatus('[data-view-status]', '粘贴的图片处理失败。', 'error');
    return;
  }

  const doc = activeDoc();
  if (!doc) {
    return;
  }
  let inserted = false;
  processed.forEach((source) => {
    if (!inserted && pasteRange && doc.contains(pasteRange.commonAncestorContainer)) {
      state.docRange = pasteRange.cloneRange();
    }
    const root = insertBlockHtml(`<img src="${source}" alt="粘贴的图片"><p><br></p>`);
    if (!root) {
      return;
    }
    inserted = true;
    placeCaretInElement(root.nextElementSibling || root, true);
  });
  if (!inserted) {
    return;
  }
  syncDocFromDom();
  const images = doc.querySelectorAll('img');
  if (images.length) {
    selectEditorImage(images[images.length - 1]);
  }
}

function applyInlineStyle(property, value) {
  const doc = activeDoc();
  if (!doc || !value) {
    return;
  }
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先点一下正文，再设置文字样式。', 'error');
    return;
  }
  const selection = window.getSelection();
  let range = selection.rangeCount ? selection.getRangeAt(0) : null;
  let collapsed = true;
  if (!range || range.collapsed) {
    const block = closestDocBlock();
    if (!block) {
      setStatus('[data-view-status]', '先把光标放进正文，再设置文字样式。', 'error');
      return;
    }
    range = document.createRange();
    range.selectNodeContents(block);
  } else {
    collapsed = false;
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
  const next = document.createRange();
  next.selectNodeContents(span);
  if (collapsed) {
    next.collapse(false);
  }
  selection.removeAllRanges();
  selection.addRange(next);
  state.docRange = next.cloneRange();
  setStatus('[data-view-status]', '');
  syncDocFromDom();
}

function applyBlockFormat(value) {
  if (!value) {
    return;
  }
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进正文，再切换段落格式。', 'error');
    return;
  }
  document.execCommand('formatBlock', false, value);
  rememberDocRange();
  setStatus('[data-view-status]', '');
  syncDocFromDom();
  updateToolbarState();
}

function runFormatCommand(command) {
  const doc = activeDoc();
  if (!doc) {
    return;
  }
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先点一下正文，再使用格式工具。', 'error');
    return;
  }
  document.execCommand('styleWithCSS', false, true);
  document.execCommand(command, false, null);
  rememberDocRange();
  setStatus('[data-view-status]', '');
  syncDocFromDom();
  updateToolbarState();
}

function closeEditorPopovers(except = null) {
  $$('.editor-toolbar details[open]').forEach((details) => {
    if (details !== except) {
      details.open = false;
    }
  });
}

function placeCaretInElement(element, atStart = true) {
  if (!element) {
    return;
  }
  const doc = activeDoc();
  doc?.focus();
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(atStart);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  state.docRange = range.cloneRange();
}

function insertBlockHtml(html) {
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进正文，再插入内容。', 'error');
    return null;
  }
  const doc = activeDoc();
  const markerId = `m${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  document.execCommand('insertHTML', false, `<span data-block-marker="${markerId}"></span>`);
  const marker = doc.querySelector(`[data-block-marker="${markerId}"]`);
  if (!marker) {
    setStatus('[data-view-status]', '插入失败，请重新放置光标后再试。', 'error');
    return null;
  }
  let anchor = marker.closest('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, th, td');
  if (anchor?.closest('li')) {
    anchor = anchor.closest('ul, ol');
  }
  if (anchor?.closest('table')) {
    anchor = anchor.closest('table');
  }
  const fragment = document.createRange().createContextualFragment(html);
  const root = fragment.firstElementChild;
  if (anchor && anchor !== doc && doc.contains(anchor)) {
    anchor.after(fragment);
  } else {
    doc.append(fragment);
  }
  marker.remove();
  return root;
}

function toggleInlineCode() {
  const doc = activeDoc();
  if (!doc) {
    return;
  }
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进正文，再设置行内代码。', 'error');
    return;
  }
  const selection = window.getSelection();
  const existing = closestDocElement('code');
  if (existing && !existing.closest('pre')) {
    const parent = existing.parentNode;
    let lastNode = null;
    while (existing.firstChild) {
      lastNode = existing.firstChild;
      parent.insertBefore(lastNode, existing);
    }
    existing.remove();
    const range = document.createRange();
    if (lastNode) {
      range.setStartAfter(lastNode);
    } else {
      range.setStart(parent, 0);
    }
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    state.docRange = range.cloneRange();
    closeEditorPopovers();
    syncDocFromDom();
    return;
  }
  if (!selection.rangeCount || selection.isCollapsed) {
    setStatus('[data-view-status]', '先选中要设为行内代码的文字。', 'error');
    return;
  }
  const range = selection.getRangeAt(0);
  const code = document.createElement('code');
  try {
    code.appendChild(range.extractContents());
    range.insertNode(code);
  } catch {
    setStatus('[data-view-status]', '无法设置行内代码，请重新选择文字。', 'error');
    return;
  }
  const next = document.createRange();
  next.selectNodeContents(code);
  selection.removeAllRanges();
  selection.addRange(next);
  state.docRange = next.cloneRange();
  closeEditorPopovers();
  syncDocFromDom();
}

function toggleBlockquote() {
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进正文，再设置引用。', 'error');
    return;
  }
  const blockquote = closestDocElement('blockquote');
  if (blockquote) {
    const parent = blockquote.parentNode;
    let lastNode = null;
    while (blockquote.firstChild) {
      lastNode = blockquote.firstChild;
      parent.insertBefore(lastNode, blockquote);
    }
    blockquote.remove();
    const selection = window.getSelection();
    const range = document.createRange();
    if (lastNode) {
      range.setStartAfter(lastNode);
    } else {
      range.setStart(parent, 0);
    }
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    state.docRange = range.cloneRange();
    closeEditorPopovers();
    syncDocFromDom();
    return;
  }
  applyBlockFormat('blockquote');
}

function codePlaceholder(language) {
  switch (language) {
    case 'mermaid':
      return 'flowchart TD\n    A[开始] --> B[结束]';
    case 'python':
    case 'bash':
    case 'powershell':
      return '# 在这里输入代码';
    case 'html':
      return '<!-- 在这里输入代码 -->';
    case 'css':
      return '/* 在这里输入代码 */';
    default:
      return '// 在这里输入代码';
  }
}

function insertCodeBlock() {
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进正文，再插入代码块。', 'error');
    return;
  }
  const language =
    String($('[data-code-language]')?.value || 'text')
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '') || 'text';
  const selection = window.getSelection();
  const selected = selection && !selection.isCollapsed ? selection.toString() : '';
  const code = selected || codePlaceholder(language);
  const root = insertBlockHtml(
    `<pre><code class="language-${escapeHtml(language)}">${escapeHtml(code)}</code></pre><p><br></p>`,
  );
  if (!root) {
    return;
  }
  const codeElement = root.querySelector('code') || root;
  closeEditorPopovers();
  placeCaretInElement(codeElement, false);
  syncDocFromDom();
}

function insertHorizontalRule() {
  const root = insertBlockHtml('<hr><p><br></p>');
  if (!root) {
    return;
  }
  closeEditorPopovers();
  placeCaretInElement(root.nextElementSibling || root, true);
  syncDocFromDom();
}

function insertTable() {
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进正文，再插入表格。', 'error');
    return;
  }
  const rowsInput = $('[data-table-rows]');
  const colsInput = $('[data-table-cols]');
  const rows = Math.min(20, Math.max(2, Number(rowsInput?.value) || 3));
  const cols = Math.min(10, Math.max(1, Number(colsInput?.value) || 3));
  const head = Array.from({ length: cols }, (_, index) => `<th>列 ${index + 1}</th>`).join('');
  const body = Array.from(
    { length: rows - 1 },
    () => `<tr>${Array.from({ length: cols }, () => '<td><br></td>').join('')}</tr>`,
  ).join('');
  const root = insertBlockHtml(
    `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table><p><br></p>`,
  );
  if (!root) {
    return;
  }
  closeEditorPopovers();
  placeCaretInElement(root.querySelector('th, td'), true);
  syncDocFromDom();
}

function replaceTableWithParagraph(table) {
  const paragraph = document.createElement('p');
  paragraph.innerHTML = '<br>';
  table.after(paragraph);
  table.remove();
  return paragraph;
}

function tableAction(action) {
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进表格，再操作行列。', 'error');
    return;
  }
  const cell = closestDocElement('th, td');
  if (!cell) {
    setStatus('[data-view-status]', '请先把光标放进表格里。', 'error');
    return;
  }
  const table = cell.closest('table');
  const row = cell.closest('tr');
  const columnIndex = Array.from(row.children).indexOf(cell);
  let focusCell = null;

  const clearCell = (node) => {
    node.innerHTML = '<br>';
    return node;
  };
  const cloneRow = () => {
    const newRow = row.cloneNode(true);
    Array.from(newRow.children).forEach(clearCell);
    return newRow;
  };

  if (action === 'row-before') {
    const newRow = cloneRow();
    row.before(newRow);
    focusCell = newRow.children[columnIndex];
  } else if (action === 'row-after') {
    let newRow;
    if (row.parentElement.tagName === 'THEAD') {
      newRow = document.createElement('tr');
      Array.from(row.children).forEach(() => {
        const cell = document.createElement('td');
        cell.innerHTML = '<br>';
        newRow.append(cell);
      });
      let tbody = table.tBodies[0];
      if (!tbody) {
        tbody = document.createElement('tbody');
        table.append(tbody);
      }
      if (tbody.rows.length) {
        tbody.rows[0].before(newRow);
      } else {
        tbody.append(newRow);
      }
    } else {
      newRow = cloneRow();
      row.after(newRow);
    }
    focusCell = newRow.children[columnIndex];
  } else if (action === 'col-before' || action === 'col-after') {
    const after = action === 'col-after';
    Array.from(table.rows).forEach((tableRow) => {
      const reference = tableRow.children[columnIndex];
      if (!reference) {
        return;
      }
      const newCell = clearCell(document.createElement(reference.tagName));
      if (after) {
        reference.after(newCell);
      } else {
        reference.before(newCell);
      }
      if (tableRow === row) {
        focusCell = newCell;
      }
    });
  } else if (action === 'row-delete') {
    if (table.rows.length <= 1) {
      focusCell = replaceTableWithParagraph(table);
    } else {
      const nextRow = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      focusCell = nextRow?.children[columnIndex] || nextRow?.children[0] || null;
    }
  } else if (action === 'col-delete') {
    const maxColumns = Math.max(
      ...Array.from(table.rows).map((tableRow) => tableRow.children.length),
    );
    if (maxColumns <= 1) {
      focusCell = replaceTableWithParagraph(table);
    } else {
      focusCell = row.children[columnIndex + 1] || row.children[columnIndex - 1] || null;
      Array.from(table.rows).forEach((tableRow) => {
        tableRow.children[columnIndex]?.remove();
      });
    }
  } else if (action === 'table-delete') {
    focusCell = replaceTableWithParagraph(table);
  }

  closeEditorPopovers();
  if (focusCell) {
    placeCaretInElement(focusCell, true);
  }
  syncDocFromDom();
}

function insertImage() {
  const srcInput = $('[data-image-src]');
  const altInput = $('[data-image-alt]');
  const widthInput = $('[data-image-width]');
  const src = srcInput?.value.trim() || '';
  if (!/^\/(?!\/)/.test(src)) {
    setStatus(
      '[data-view-status]',
      '图片地址必须是 / 开头的站内路径（例如 /media/example.jpg）。',
      'error',
    );
    return;
  }
  const alt = altInput?.value.trim() || '';
  const widthValue = Number(widthInput?.value);
  const width =
    Number.isFinite(widthValue) && widthValue >= 80 ? Math.min(2000, Math.round(widthValue)) : 0;
  const root = insertBlockHtml(
    `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${width ? ` width="${width}"` : ''}><p><br></p>`,
  );
  if (!root) {
    return;
  }
  closeEditorPopovers();
  placeCaretInElement(root.nextElementSibling || root, true);
  syncDocFromDom();
}

function insertLinkFromPanel() {
  const href = $('[data-link-href]')?.value.trim() || '';
  const text = $('[data-link-text]')?.value.trim() || '';
  if (!/^(https?:\/\/|mailto:|\/(?!\/))/i.test(href)) {
    setStatus(
      '[data-view-status]',
      '链接地址必须是 http(s)://、mailto: 或 / 开头的站内路径。',
      'error',
    );
    return;
  }
  if (!restoreDocSelection()) {
    setStatus('[data-view-status]', '先把光标放进正文，再插入链接。', 'error');
    return;
  }
  const selection = window.getSelection();
  if (text || !selection || selection.isCollapsed) {
    const label = text || href;
    document.execCommand(
      'insertHTML',
      false,
      `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`,
    );
  } else {
    document.execCommand('createLink', false, href);
  }
  rememberDocRange();
  closeEditorPopovers();
  setStatus('[data-view-status]', '');
  syncDocFromDom();
}

function runToolAction(action) {
  switch (action) {
    case 'inline-code':
      toggleInlineCode();
      break;
    case 'quote':
      toggleBlockquote();
      break;
    case 'code-block':
      insertCodeBlock();
      break;
    case 'code-block-insert':
      insertCodeBlock();
      break;
    case 'hr':
      insertHorizontalRule();
      break;
    case 'table-insert':
      insertTable();
      break;
    case 'table-row-before':
      tableAction('row-before');
      break;
    case 'table-row-after':
      tableAction('row-after');
      break;
    case 'table-col-before':
      tableAction('col-before');
      break;
    case 'table-col-after':
      tableAction('col-after');
      break;
    case 'table-row-delete':
      tableAction('row-delete');
      break;
    case 'table-col-delete':
      tableAction('col-delete');
      break;
    case 'table-delete':
      tableAction('table-delete');
      break;
    case 'image-insert':
      insertImage();
      break;
    case 'link-insert':
      insertLinkFromPanel();
      break;
    default:
      break;
  }
}

function updateToolbarState() {
  const doc = activeDoc();
  if (!doc || !docSelectionInside(doc)) {
    return;
  }
  const block = closestDocBlock();
  const tag = block?.tagName.toLowerCase() || 'p';
  const blockSelect = $('[data-format-block]');
  if (blockSelect) {
    blockSelect.value = ['h2', 'h3', 'h4', 'h5', 'h6'].includes(tag) ? tag : 'p';
  }
  const commands = [
    'bold',
    'italic',
    'underline',
    'strikeThrough',
    'insertUnorderedList',
    'insertOrderedList',
    'justifyLeft',
    'justifyCenter',
    'justifyRight',
    'justifyFull',
  ];
  const states = {};
  commands.forEach((command) => {
    try {
      states[command] = document.queryCommandState(command);
    } catch {
      states[command] = false;
    }
  });
  $$('[data-format-command]').forEach((button) => {
    const command = button.dataset.formatCommand;
    if (command in states) {
      button.setAttribute('aria-pressed', String(Boolean(states[command])));
    }
  });
  const inQuote = Boolean(block?.closest('blockquote'));
  const inCodeBlock = Boolean(block?.closest('pre'));
  $$('[data-tool-action="quote"]').forEach((button) => {
    button.setAttribute('aria-pressed', String(inQuote));
  });
  const codeSummary = $('[data-editor-popover="code"] summary');
  if (codeSummary) {
    codeSummary.setAttribute('aria-pressed', String(inCodeBlock));
  }
  $$('[data-tool-action="code-block"]').forEach((button) => {
    button.setAttribute('aria-pressed', String(inCodeBlock));
  });
}

function handleDocKeydown(event) {
  if (!state.editor) {
    return;
  }
  const pre = event.target.closest?.('pre');
  if (!pre) {
    return;
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    document.execCommand('insertHTML', false, '<br>');
    rememberDocRange();
    syncDocFromDom();
    return;
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    document.execCommand('insertText', false, '  ');
    rememberDocRange();
    syncDocFromDom();
  }
}

function setImageBusy(busy) {
  document
    .querySelectorAll(
      '[data-image-input], [data-work-gallery-input], [data-work-plan-input], [data-save-action], [data-web-preview]',
    )
    .forEach((element) => {
      const galleryEditor = element.closest('[data-work-gallery-editor]');
      const galleryCount = galleryEditor
        ? galleryEditor.querySelectorAll('[data-work-gallery-item]').length
        : 0;
      const planEditor = element.closest('[data-work-plan-editor]');
      const planCount = planEditor
        ? planEditor.querySelectorAll('[data-work-plan-item]').length
        : 0;
      element.disabled =
        busy ||
        (element.matches('[data-work-gallery-input]') && galleryCount >= WORK_GALLERY_LIMIT) ||
        (element.matches('[data-work-plan-input]') && planCount >= WORK_PLANS_LIMIT);
    });
}

async function uploadMediaFile(file) {
  const form = new FormData();
  form.append('file', file);
  const response = await fetch('/api/admin/uploads', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-CSRF-Token': state.csrf },
    body: form,
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    // Fall through to the HTTP error.
  }
  if (!response.ok || !payload?.ok) {
    const message = payload?.error?.message || `上传失败（${response.status}）`;
    const error = new Error(message);
    error.code = payload?.error?.code || 'upload_failed';
    throw error;
  }
  return payload.data;
}

async function uploadImage(file) {
  return (await uploadMediaFile(file)).url;
}

async function uploadWorkPlanFile(file) {
  const form = new FormData();
  form.append('file', file);
  const response = await fetch('/api/admin/work-plan', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-CSRF-Token': state.csrf },
    body: form,
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    // Fall through to the HTTP error.
  }
  if (!response.ok || !payload?.ok) {
    const error = new Error(payload?.error?.message || `项目计划书上传失败（${response.status}）`);
    error.code = payload?.error?.code || 'upload_failed';
    throw error;
  }
  return payload.data;
}

function setImageFieldValue(field, url) {
  const input = field.querySelector('input[type="hidden"]');
  if (input) {
    input.value = url;
  }
  const preview = field.querySelector('[data-image-preview]');
  if (preview) {
    preview.innerHTML = url
      ? `<img src="${escapeHtml(url)}" alt="图片预览" />`
      : '<span>暂无图片</span>';
  }
  const clear = field.querySelector('[data-image-clear]');
  if (clear) {
    clear.hidden = !url;
  }
  markEditorDirty();
}

async function handleViewChange(event) {
  const easterUpload = event.target.closest('[data-easter-upload-input]');
  if (easterUpload) {
    await handleEasterEggUpload(easterUpload);
    return;
  }

  const assistantFilesInput = event.target.closest('[data-assistant-files]');
  if (assistantFilesInput) {
    const files = Array.from(assistantFilesInput.files || []);
    assistantFilesInput.value = '';
    addAssistantFiles(files);
    return;
  }

  const workGalleryInput = event.target.closest('[data-work-gallery-input]');
  if (workGalleryInput) {
    const editor = workGalleryInput.closest('[data-work-gallery-editor]');
    const list = editor?.querySelector('[data-work-gallery-list]');
    const status = editor?.querySelector('[data-work-gallery-status]');
    const files = Array.from(workGalleryInput.files || []);
    workGalleryInput.value = '';
    if (!editor || !list || !files.length) {
      return;
    }
    let added = 0;
    let compressed = 0;
    let skippedOversize = 0;
    const failures = [];
    const invalidFiles = [];
    setImageBusy(true);
    editor.querySelector('.work-admin-upload-button')?.classList.add('is-busy');
    try {
      const remaining = Math.max(
        0,
        WORK_GALLERY_LIMIT - $$('[data-work-gallery-item]', list).length,
      );
      const candidates = files.slice(0, remaining);
      files.slice(remaining).forEach((file) => {
        failures.push(`${file.name}（已达到 ${WORK_GALLERY_LIMIT} 张上限）`);
      });
      if (!candidates.length) {
        if (status) {
          status.textContent = `作品图片集已达到 ${WORK_GALLERY_LIMIT} 张上限。`;
          status.dataset.tone = 'error';
        }
        return;
      }

      const inspected = [];
      for (let index = 0; index < candidates.length; index += 1) {
        const file = candidates[index];
        if (status) {
          status.dataset.tone = '';
          status.textContent = `正在检查 ${index + 1} / ${candidates.length}：${file.name}`;
        }
        const inspection = await inspectGalleryFile(file);
        inspected.push({ file, inspection });
        if (inspection.kind === 'invalid') {
          invalidFiles.push({ file, reason: inspection.reason });
        }
      }

      const oversized = inspected.filter((item) => item.inspection.kind === 'oversize');
      let compressOversized = false;
      if (oversized.length) {
        if (status) {
          status.dataset.tone = '';
          status.textContent = `检测到 ${oversized.length} 张超过 2MB 的图片，等待选择处理方式…`;
        }
        compressOversized = await confirmDialog({
          eyebrow: 'OVERSIZE IMAGES',
          title: `发现 ${oversized.length} 张超过 2MB 的图片`,
          message: `${summarizeMessages(
            oversized.map((item) => `${item.file.name}（${formatBytes(item.file.size)}）`),
          )}。选择“降分辨率并上传”会自动缩小尺寸并压缩到 2MB 以下；选择“取消上传超限图片”将只跳过这些超限图片，其余合规图片继续上传。`,
          confirmLabel: '降分辨率并上传',
          cancelLabel: '取消上传超限图片',
        });
        if (!compressOversized) {
          skippedOversize = oversized.length;
        }
      }

      for (let index = 0; index < inspected.length; index += 1) {
        const { file, inspection } = inspected[index];
        if (inspection.kind === 'invalid') {
          continue;
        }
        if (inspection.kind === 'oversize' && !compressOversized) {
          continue;
        }
        if (status) {
          status.dataset.tone = '';
          status.textContent =
            inspection.kind === 'oversize'
              ? `正在压缩并上传 ${index + 1} / ${inspected.length}：${file.name}`
              : `正在上传 ${index + 1} / ${inspected.length}：${file.name}`;
        }
        try {
          let uploadFile = file;
          let didCompress = false;
          if (inspection.kind === 'oversize') {
            const blob = await compressGalleryFile(file);
            if (!blob) {
              throw new Error('自动压缩后仍超过 2MB');
            }
            const extension = blob.type === 'image/webp' ? '.webp' : '.jpg';
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
            uploadFile = new File([blob], `${baseName}${extension}`, {
              type: blob.type,
              lastModified: Date.now(),
            });
            didCompress = true;
          }
          const uploaded = await uploadMediaFile(uploadFile);
          const currentCount = $$('[data-work-gallery-item]', list).length;
          list.append(
            createWorkGalleryItem({ url: uploaded.url, alt: '', caption: '' }, currentCount),
          );
          added += 1;
          if (didCompress) {
            compressed += 1;
          }
          updateWorkGalleryUi(true);
        } catch (error) {
          failures.push(`${file.name}（${error.message}）`);
        }
      }
      if (added) {
        markEditorDirty();
      }
      if (status) {
        const summaryParts = [
          `成功 ${added} 张${compressed ? `（其中自动压缩 ${compressed} 张）` : ''}`,
        ];
        if (skippedOversize) {
          summaryParts.push(`已取消上传超限 ${skippedOversize} 张`);
        }
        if (invalidFiles.length) {
          summaryParts.push(
            `不合规不予上传 ${invalidFiles.length} 张：${summarizeMessages(
              invalidFiles.map((item) => `${item.file.name}（${item.reason}）`),
            )}`,
          );
        }
        if (failures.length) {
          summaryParts.push(`失败 ${failures.length} 张：${summarizeMessages(failures)}`);
        }
        status.textContent = `批量处理完成：${summaryParts.join('；')}`;
        status.dataset.tone = invalidFiles.length || failures.length ? 'error' : 'ok';
      }
    } finally {
      setImageBusy(false);
      updateWorkGalleryUi();
      editor.querySelector('.work-admin-upload-button')?.classList.remove('is-busy');
    }
    return;
  }

  const workPlanInput = event.target.closest('[data-work-plan-input]');
  if (workPlanInput) {
    const editor = workPlanInput.closest('[data-work-plan-editor]');
    const list = editor?.querySelector('[data-work-plan-list]');
    const status = editor?.querySelector('[data-work-plan-status]');
    const files = Array.from(workPlanInput.files || []);
    workPlanInput.value = '';
    if (!editor || !list || !files.length) {
      return;
    }
    let added = 0;
    const failures = [];
    setImageBusy(true);
    editor.querySelector('.work-admin-upload-button')?.classList.add('is-busy');
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const currentCount = $$('[data-work-plan-item]', list).length;
        if (currentCount >= WORK_PLANS_LIMIT) {
          failures.push(`已达到 ${WORK_PLANS_LIMIT} 份上限`);
          break;
        }
        if (file.size > 10 * 1024 * 1024) {
          failures.push(`${file.name}（超过 10MB）`);
          continue;
        }
        if (status) {
          status.dataset.tone = '';
          status.textContent = `正在上传并校验 ${index + 1} / ${files.length}：${file.name}`;
        }
        try {
          const uploaded = await uploadWorkPlanFile(file);
          if (
            $$('[data-work-plan-item]', list).some((item) => item.dataset.planUrl === uploaded.url)
          ) {
            failures.push(`${file.name}（列表中已存在）`);
            continue;
          }
          const originalName = String(
            uploaded.original_name || uploaded.filename || '项目计划书.pdf',
          );
          const defaultTitle =
            originalName
              .replace(/\.pdf$/i, '')
              .trim()
              .slice(0, 120) || `项目计划书 ${currentCount + 1}`;
          list.append(
            createWorkPlanItem(
              {
                ...uploaded,
                title: defaultTitle,
                description: '',
              },
              currentCount,
            ),
          );
          added += 1;
          updateWorkPlanUi(true);
        } catch (error) {
          failures.push(`${file.name}（${error.message}）`);
        }
      }
      if (added) {
        markEditorDirty();
      }
      if (status) {
        const summary = added
          ? `已添加 ${added} 份项目计划书${failures.length ? `；未上传：${summarizeMessages(failures)}` : ''}`
          : `没有文件被添加：${summarizeMessages(failures)}`;
        status.textContent = summary;
        status.dataset.tone = failures.length ? 'error' : 'ok';
      }
    } finally {
      setImageBusy(false);
      updateWorkPlanUi();
      editor.querySelector('.work-admin-upload-button')?.classList.remove('is-busy');
    }
    return;
  }

  const zoomInput = event.target.closest('[data-hero-zoom-input]');
  if (zoomInput) {
    const surface = $('[data-hero-drag-surface]');
    if (surface) {
      const mediaId = Number(surface.dataset.mediaId || 0) || null;
      persistStudioPosition(
        surface.dataset.heroDragSurface,
        mediaId,
        surface.dataset.positionX,
        surface.dataset.positionY,
        surface.dataset.maskWidth,
        surface.dataset.zoom,
        surface.dataset.fitMode,
      ).catch(() => {});
    }
    return;
  }

  const gallerySort = event.target.closest('[data-gallery-sort]');
  if (gallerySort) {
    state.gallerySort = gallerySort.value;
    renderGallery().catch((error) => {
      setStatus('[data-view-status]', error.message, 'error');
    });
    return;
  }

  const messageCheck = event.target.closest('[data-message-select]');
  if (messageCheck) {
    const messageId = Number(messageCheck.dataset.messageSelect);
    if (messageCheck.checked) {
      state.messages.selected.add(messageId);
    } else {
      state.messages.selected.delete(messageId);
    }
    messageCheck
      .closest('.admin-message-row')
      ?.classList.toggle('is-selected', messageCheck.checked);
    const selectedCount = state.messages.selected.size;
    const selectedLabel = $('[data-message-selected-count]');
    if (selectedLabel) {
      selectedLabel.textContent = `已选 ${selectedCount} 条`;
    }
    $$('[data-message-bulk]').forEach((button) => {
      button.disabled = selectedCount === 0;
    });
    const selectAll = $('[data-message-select-all]');
    if (selectAll) {
      const checks = $$('[data-message-select]');
      selectAll.checked = checks.length > 0 && checks.every((checkbox) => checkbox.checked);
    }
    return;
  }

  const selectAll = event.target.closest('[data-message-select-all]');
  if (selectAll) {
    $$('[data-message-select]').forEach((checkbox) => {
      checkbox.checked = selectAll.checked;
      const messageId = Number(checkbox.dataset.messageSelect);
      if (selectAll.checked) {
        state.messages.selected.add(messageId);
      } else {
        state.messages.selected.delete(messageId);
      }
      checkbox.closest('.admin-message-row')?.classList.toggle('is-selected', selectAll.checked);
    });
    const selectedCount = state.messages.selected.size;
    const selectedLabel = $('[data-message-selected-count]');
    if (selectedLabel) {
      selectedLabel.textContent = `已选 ${selectedCount} 条`;
    }
    $$('[data-message-bulk]').forEach((button) => {
      button.disabled = selectedCount === 0;
    });
    return;
  }

  const imageInput = event.target.closest('[data-image-input]');
  if (imageInput) {
    const field = imageInput.closest('[data-image-field]');
    const file = imageInput.files?.[0];
    imageInput.value = '';
    if (file && field) {
      setImageBusy(true);
      uploadImage(file)
        .then((url) => {
          setImageFieldValue(field, url);
          setStatus('[data-view-status]', '图片已上传。', 'ok');
        })
        .catch((error) => {
          setStatus('[data-view-status]', error.message, 'error');
        })
        .finally(() => {
          setImageBusy(false);
        });
    }
    return;
  }

  const blockSelect = event.target.closest('[data-format-block]');
  if (blockSelect) {
    applyBlockFormat(blockSelect.value);
    updateToolbarState();
    return;
  }
  const styleSelect = event.target.closest('[data-format-style]');
  if (!styleSelect) {
    return;
  }
  applyInlineStyle(styleSelect.dataset.formatStyle, styleSelect.value);
  styleSelect.value = '';
}

function handleViewInput(event) {
  const target = event.target;
  if (target.closest('[data-assistant-card]')) {
    return;
  }
  const zoomInput = target.closest('[data-hero-zoom-input]');
  if (zoomInput) {
    const surface = $('[data-hero-drag-surface]');
    if (surface) {
      applyStudioPosition(
        surface,
        surface.dataset.positionX,
        surface.dataset.positionY,
        surface.dataset.maskWidth,
        zoomInput.value,
        surface.dataset.fitMode,
      );
    }
    return;
  }
  if (target.closest('[data-editor-doc]')) {
    // 输入时只做轻量标记，正文解析推迟到保存/预览或主动操作时执行。
    markEditorDirty();
    scheduleStats();
    scheduleOutline();
    return;
  }
  if (target.closest('[data-format-toolbar]')) {
    return;
  }
  const editorForm = target.closest('[data-editor-form]');
  if (editorForm && state.editor) {
    markEditorDirty();
    scheduleStats();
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
  $('[data-view-root]')?.addEventListener('keydown', handleDocKeydown);
  $('[data-view-root]')?.addEventListener('paste', handleEditorPaste);
  let toolbarStateTimer = 0;
  let outlineScrollTimer = 0;
  document.addEventListener('selectionchange', () => {
    rememberDocRange();
    window.clearTimeout(toolbarStateTimer);
    toolbarStateTimer = window.setTimeout(updateToolbarState, 80);
  });
  window.addEventListener(
    'scroll',
    () => {
      window.clearTimeout(outlineScrollTimer);
      outlineScrollTimer = window.setTimeout(scheduleOutlineActive, 100);
    },
    { passive: true },
  );
  window.addEventListener('scroll', updateImageOverlay, { passive: true });
  window.addEventListener('resize', updateImageOverlay);
  window.addEventListener('resize', syncStudioLayout);
  window.addEventListener('pointermove', moveHeroDrag);
  window.addEventListener('pointerup', endHeroDrag);
  window.addEventListener('pointercancel', endHeroDrag);
  $('[data-view-root]')?.addEventListener('dragstart', (event) => {
    if (event.target.closest('img')) {
      event.preventDefault();
    }
  });
  document.addEventListener('mousedown', (event) => {
    if (event.target.closest('[data-image-overlay]')) {
      return;
    }
    if (event.target.closest('[data-editor-doc] img')) {
      return;
    }
    hideEditorImage();
  });
  $('[data-view-root]')?.addEventListener('mouseup', () => {
    rememberDocRange();
    updateToolbarState();
  });
  $('[data-view-root]')?.addEventListener('keyup', () => {
    rememberDocRange();
    updateToolbarState();
  });
  $('[data-view-root]')?.addEventListener('mousedown', (event) => {
    if (
      event.target.closest(
        '[data-format-command], [data-tool-action], [data-format-color], [data-format-highlight]',
      )
    ) {
      event.preventDefault();
    }
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.editor-toolbar details')) {
      closeEditorPopovers();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeEditorPopovers();
      hideEditorImage();
    }
  });
  $('[data-view-root]')?.addEventListener('submit', async (event) => {
    const galleryRenameForm = event.target.closest('[data-gallery-rename-form]');
    if (galleryRenameForm) {
      event.preventDefault();
      const input = galleryRenameForm.querySelector('input[name="original_name"]');
      const name = input?.value.trim() || '';
      if (!name) {
        setStatus('[data-view-status]', '图片名称不能为空。', 'error');
        return;
      }
      const submit = galleryRenameForm.querySelector('button[type="submit"]');
      if (submit) {
        submit.disabled = true;
      }
      try {
        await mutate(
          `/gallery/${encodeURIComponent(galleryRenameForm.dataset.galleryRenameForm)}`,
          'PATCH',
          { original_name: name },
        );
        await renderGallery();
        setStatus('[data-view-status]', '图片名称已更新。', 'ok');
      } catch (error) {
        if (submit?.isConnected) {
          submit.disabled = false;
        }
        setStatus('[data-view-status]', error.message, 'error');
      }
      return;
    }
    const galleryForm = event.target.closest('[data-gallery-upload]');
    if (galleryForm) {
      event.preventDefault();
      await uploadGalleryFiles(galleryForm);
      return;
    }
    const messageSearch = event.target.closest('[data-message-search]');
    if (messageSearch) {
      event.preventDefault();
      const formData = new FormData(messageSearch);
      state.messages.query = String(formData.get('q') || '').trim();
      state.messages.status = String(formData.get('status') || 'inbox');
      state.messages.page = 1;
      state.messages.selected.clear();
      await renderRoute();
      return;
    }
    const recruitmentSearch = event.target.closest('[data-recruitment-search]');
    if (recruitmentSearch) {
      event.preventDefault();
      const formData = new FormData(recruitmentSearch);
      state.recruitment.query = String(formData.get('q') || '').trim();
      state.recruitment.status = String(formData.get('status') || '');
      state.recruitment.page = 1;
      await renderRoute();
      return;
    }
    if (event.target.matches('[data-easter-form]')) {
      event.preventDefault();
      await saveEasterEggView('draft');
      return;
    }
    if (event.target.matches('[data-editor-form]')) {
      event.preventDefault();
      const isPage = state.editor?.kind === 'pages';
      saveEditor('draft', { stay: isPage, pageAction: 'draft' });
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
