const API_BASE = '/api';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'network_error', fields = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

async function request(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch (error) {
    throw new ApiError('网络连接失败，请稍后重试。', { code: 'network_error' });
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    // Keep payload null and fall through to the HTTP error below.
  }

  if (!response.ok || !payload?.ok) {
    const apiError = payload?.error || {};
    throw new ApiError(apiError.message || `请求失败（${response.status}）`, {
      status: response.status,
      code: apiError.code || 'http_error',
      fields: apiError.fields || null,
    });
  }

  return payload.data;
}

export const api = {
  site: () => request('/site'),
  home: () => request('/home'),
  about: () => request('/about'),
  achievements: () => request('/achievements'),
  works: (tag = '') => request(`/works${tag ? `?tag=${encodeURIComponent(tag)}` : ''}`),
  work: (slug) => request(`/works/${encodeURIComponent(slug)}`),
  news: (category = '') =>
    request(`/news${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  newsItem: (slug) => request(`/news/${encodeURIComponent(slug)}`),
  team: () => request('/team'),
  teamMember: (slug) => request(`/team/${encodeURIComponent(slug)}`),
  preview: (token) => request(`/preview/${encodeURIComponent(token)}`),
  contact: (payload) =>
    request('/contact', { method: 'POST', body: JSON.stringify(payload) }),
};
