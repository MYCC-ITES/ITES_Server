import { api, ApiError } from '../api.js';
import { escapeHtml, getQuery } from '../ui.js';

const info = {
  form: document.querySelector('[data-recruitment-form]'),
  submit: document.querySelector('[data-recruitment-submit]'),
  formStatus: document.querySelector('[data-recruitment-form-status]'),
  success: document.querySelector('[data-application-success]'),
  progressForm: document.querySelector('[data-progress-form]'),
  progressSubmit: document.querySelector('[data-progress-submit]'),
  progressStatus: document.querySelector('[data-progress-status]'),
  progressResult: document.querySelector('[data-progress-result]'),
  directions: document.querySelector('[data-recruitment-directions]'),
  process: document.querySelector('[data-recruitment-process]'),
  schedule: document.querySelector('[data-recruitment-schedule]'),
  faq: document.querySelector('[data-recruitment-faq]'),
};
const previewToken = getQuery('preview');

const STATUS_LABELS = {
  submitted: '已提交',
  reviewing: '资格初审',
  interview: '交流 / 面试',
  admitted: '已通过',
  waitlisted: '候补',
  rejected: '未通过',
  withdrawn: '已撤回',
};

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function setStatus(node, message, tone = '') {
  if (!node) {
    return;
  }
  node.textContent = message;
  node.dataset.tone = tone;
}

function updateText(selector, value) {
  document.querySelectorAll(selector).forEach((node) => {
    if (value !== undefined && value !== null) {
      node.textContent = String(value);
    }
  });
}

function renderDirections(directions = []) {
  if (!info.directions) {
    return;
  }
  info.directions.innerHTML = directions
    .map(
      (item, index) => `
      <article class="card direction-card direction-card-${escapeHtml(item.accent || 'pink')}">
        <span class="direction-index">${String(index + 1).padStart(2, '0')}</span>
        <h3>${escapeHtml(item.title || '')}</h3>
        <p>${escapeHtml(item.summary || '')}</p>
        <div class="direction-skills">${String(item.skills || '')
          .split(/[·、,，/]/)
          .map((skill) => skill.trim())
          .filter(Boolean)
          .map((skill) => `<span class="tag">${escapeHtml(skill)}</span>`)
          .join('')}</div>
      </article>
    `,
    )
    .join('');
}

function renderProcess(process = []) {
  if (!info.process) {
    return;
  }
  info.process.innerHTML = process
    .map(
      (item) => `
      <li class="process-card">
        <span class="process-step">${escapeHtml(item.step || '')}</span>
        <h3>${escapeHtml(item.title || '')}</h3>
        <p>${escapeHtml(item.description || '')}</p>
      </li>
    `,
    )
    .join('');
}

function renderSchedule(schedule = []) {
  if (!info.schedule) {
    return;
  }
  info.schedule.innerHTML = schedule
    .map(
      (item) => `
      <article class="card schedule-card">
        <div class="schedule-date">
          <strong>${escapeHtml(item.date || '')}</strong>
          <span>${escapeHtml(item.time || '')}</span>
        </div>
        <div>
          <h3>${escapeHtml(item.title || '')}</h3>
          <p>${escapeHtml(item.note || '')}</p>
          <p class="schedule-location">${escapeHtml(item.location || '')}</p>
        </div>
      </article>
    `,
    )
    .join('');
}

function renderFaq(items = []) {
  if (!info.faq) {
    return;
  }
  info.faq.innerHTML = items
    .map(
      (item) => `
      <details class="faq-item">
        <summary>${escapeHtml(item.question || '')}</summary>
        <p>${escapeHtml(item.answer || '')}</p>
      </details>
    `,
    )
    .join('');
}

function populateDirections(directions = []) {
  const select = info.form?.elements.namedItem('direction');
  if (!(select instanceof HTMLSelectElement)) {
    return;
  }
  select.innerHTML = [
    '<option value="">请选择意向方向</option>',
    ...directions.map(
      (item) =>
        `<option value="${escapeHtml(item.key || item.title || '')}">${escapeHtml(item.title || '')}</option>`,
    ),
  ].join('');
}

function renderApplicationState(application = {}) {
  const statusCard = document.querySelector('[data-recruitment-status]');
  const open = application.open !== false;
  updateText('[data-recruitment-deadline]', application.deadline || '招新报名');
  updateText('[data-recruitment-note]', application.note || '');
  const badge = document.querySelector('[data-recruitment-open]');
  if (badge) {
    badge.textContent = open ? '报名开放' : '暂未开放';
    badge.className = `badge ${open ? 'badge-teal' : 'badge-pink'}`;
  }
  if (statusCard) {
    statusCard.classList.toggle('is-closed', !open);
  }
  if (info.form && (!open || previewToken)) {
    info.form.querySelectorAll('input, select, textarea, button').forEach((control) => {
      if (!['website'].includes(control.name)) {
        control.disabled = true;
      }
    });
    setStatus(
      info.formStatus,
      previewToken
        ? '当前为页面草稿预览，报名表不会提交真实申请。'
        : '当前报名暂未开放，可先加入招新群关注通知。',
      'error',
    );
  }
}

function validateApplication(payload) {
  const errors = {};
  const required = {
    name: ['姓名', 50],
    email: ['邮箱', 254],
    grade: ['年级', 50],
    major: ['专业', 80],
    direction: ['意向方向', 80],
    motivation: ['报名说明', 2000],
  };
  Object.entries(required).forEach(([key, [label, max]]) => {
    const value = String(payload[key] || '').trim();
    if (!value) {
      errors[key] = `请填写${label}`;
    } else if (value.length > max) {
      errors[key] = `${label}不能超过 ${max} 个字符`;
    }
  });
  if (payload.email && !EMAIL_PATTERN.test(payload.email)) {
    errors.email = '请输入有效的邮箱地址';
  }
  if (payload.motivation && payload.motivation.length < 10) {
    errors.motivation = '报名说明至少 10 个字符';
  }
  return errors;
}

function renderProgress(data) {
  if (!info.progressResult) {
    return;
  }
  const events = Array.isArray(data.events) ? data.events : [];
  info.progressResult.hidden = false;
  info.progressResult.innerHTML = `
    <div class="progress-head">
      <div>
        <p class="eyebrow">${escapeHtml(data.application_no || '')}</p>
        <h3>${escapeHtml(data.name || '报名人')}</h3>
      </div>
      <span class="status-pill status-${escapeHtml(data.status)}">${escapeHtml(STATUS_LABELS[data.status] || data.status)}</span>
    </div>
    <p><strong>意向方向：</strong>${escapeHtml(data.direction || '—')}</p>
    ${data.status_note ? `<p class="progress-note">${escapeHtml(data.status_note)}</p>` : ''}
    <ol class="status-timeline">
      ${events
        .map(
          (event) => `
            <li>
              <span class="status-dot status-${escapeHtml(event.status)}"></span>
              <div>
                <strong>${escapeHtml(STATUS_LABELS[event.status] || event.status)}</strong>
                <small>${escapeHtml(new Date(event.created_at).toLocaleString('zh-CN', { hour12: false }))}</small>
                ${event.note ? `<p>${escapeHtml(event.note)}</p>` : ''}
              </div>
            </li>
          `,
        )
        .join('')}
    </ol>
  `;
}

async function loadRecruitment() {
  try {
    let data;
    if (previewToken) {
      const result = await api.preview(previewToken);
      data =
        result.kind === 'pages' && result.key === 'recruitment'
          ? result.data
          : await api.recruitment();
    } else {
      data = await api.recruitment();
    }
    updateText('[data-recruitment-eyebrow]', data.eyebrow);
    updateText('[data-recruitment-title]', data.title);
    updateText('[data-recruitment-lead]', data.lead);
    renderApplicationState(data.application || {});
    populateDirections(data.directions || []);
    renderProcess(data.process || []);
    renderDirections(data.directions || []);
    renderSchedule(data.schedule || []);
    renderFaq(data.faq || []);
  } catch (error) {
    setStatus(info.formStatus, error.message || '招新信息加载失败，请稍后刷新。', 'error');
  }
}

function clearFormErrors(form) {
  form.querySelectorAll('[aria-invalid="true"]').forEach((control) => {
    control.removeAttribute('aria-invalid');
  });
}

function showFormErrors(form, errors) {
  clearFormErrors(form);
  Object.keys(errors).forEach((name) => {
    const control = form.elements.namedItem(name);
    if (control instanceof HTMLElement) {
      control.setAttribute('aria-invalid', 'true');
    }
  });
  const first = Object.keys(errors)[0];
  const control = first ? form.elements.namedItem(first) : null;
  if (control instanceof HTMLElement) {
    control.focus();
  }
}

info.form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFormErrors(info.form);
  setStatus(info.formStatus, '');
  if (info.success) {
    info.success.hidden = true;
  }
  const formData = new FormData(info.form);
  const payload = Object.fromEntries(
    [
      'name',
      'student_id',
      'email',
      'phone',
      'grade',
      'major',
      'direction',
      'skills',
      'motivation',
      'website',
    ].map((key) => [key, String(formData.get(key) || '').trim()]),
  );
  const errors = validateApplication(payload);
  if (Object.keys(errors).length) {
    showFormErrors(info.form, errors);
    setStatus(info.formStatus, '请检查表单中的必填项。', 'error');
    return;
  }
  info.submit.disabled = true;
  info.submit.textContent = '提交中…';
  try {
    const result = await api.recruitmentApply(payload);
    info.form.reset();
    if (result.application_no) {
      info.success.hidden = false;
      info.success.innerHTML = `
        <strong>报名已提交</strong>
        <p>报名编号：<code>${escapeHtml(result.application_no)}</code></p>
        <p>请保存编号，并使用报名邮箱查询进度。</p>
        <button class="btn btn-secondary btn-sm" type="button" data-fill-progress="${escapeHtml(result.application_no)}">去查询进度</button>
      `;
      const progressNo = info.progressForm?.elements.namedItem('application_no');
      const progressEmail = info.progressForm?.elements.namedItem('email');
      if (progressNo instanceof HTMLInputElement) {
        progressNo.value = result.application_no;
      }
      if (progressEmail instanceof HTMLInputElement) {
        progressEmail.value = payload.email;
      }
    }
    setStatus(info.formStatus, '报名已提交，请保存报名编号。', 'ok');
  } catch (error) {
    if (error instanceof ApiError && error.fields) {
      showFormErrors(info.form, error.fields);
      setStatus(info.formStatus, '请检查表单中标红的字段。', 'error');
    } else {
      setStatus(info.formStatus, error.message || '提交失败，请稍后重试。', 'error');
    }
  } finally {
    info.submit.disabled = false;
    info.submit.textContent = '提交报名表';
  }
});

info.form?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-fill-progress]');
  if (!button) {
    return;
  }
  const input = info.progressForm?.elements.namedItem('application_no');
  if (input instanceof HTMLInputElement) {
    input.value = button.dataset.fillProgress || '';
  }
  document.getElementById('progress')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  info.progressForm?.elements.namedItem('email')?.focus?.();
});

info.progressForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  setStatus(info.progressStatus, '');
  if (info.progressResult) {
    info.progressResult.hidden = true;
  }
  const formData = new FormData(info.progressForm);
  const payload = {
    application_no: String(formData.get('application_no') || '').trim(),
    email: String(formData.get('email') || '').trim(),
  };
  if (!payload.application_no || !EMAIL_PATTERN.test(payload.email)) {
    setStatus(info.progressStatus, '请填写报名编号和有效邮箱。', 'error');
    return;
  }
  info.progressSubmit.disabled = true;
  info.progressSubmit.textContent = '查询中…';
  try {
    const data = await api.recruitmentProgress(payload);
    renderProgress(data);
    setStatus(info.progressStatus, '查询成功。', 'ok');
  } catch (error) {
    setStatus(info.progressStatus, error.message || '未找到报名记录。', 'error');
  } finally {
    info.progressSubmit.disabled = false;
    info.progressSubmit.textContent = '查询进度';
  }
});

const initialApplication = getQuery('application');
if (initialApplication) {
  const progressNo = info.progressForm?.elements.namedItem('application_no');
  if (progressNo instanceof HTMLInputElement) {
    progressNo.value = initialApplication;
  }
}

loadRecruitment();
