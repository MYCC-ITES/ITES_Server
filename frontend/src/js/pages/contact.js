import { api, ApiError } from '../api.js';

const form = document.querySelector('[data-contact-form]');
const statusEl = document.querySelector('[data-form-status]');
const submitButton = document.querySelector('[data-submit]');
const messageInput = form?.querySelector('#message');
const messageCounter = document.querySelector('[data-message-count]');

const FIELD_NAMES = ['name', 'email', 'subject', 'message'];
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

if (form) {
  form.setAttribute('aria-busy', 'false');
  if (statusEl) {
    statusEl.tabIndex = -1;
  }

  const updateCount = () => {
    if (messageCounter && messageInput) {
      messageCounter.textContent = `${messageInput.value.length} / 2000`;
    }
  };

  messageInput?.addEventListener('input', updateCount);
  updateCount();

  const clearErrors = () => {
    FIELD_NAMES.forEach((name) => {
      const input = form.elements.namedItem(name);
      const errorEl = form.querySelector(`[data-error-for="${name}"]`);
      if (input instanceof HTMLElement) {
        input.removeAttribute('aria-invalid');
      }
      if (errorEl) {
        errorEl.textContent = '';
      }
    });
  };

  const showErrors = (errors) => {
    Object.entries(errors).forEach(([name, message]) => {
      const input = form.elements.namedItem(name);
      const errorEl = form.querySelector(`[data-error-for="${name}"]`);
      if (input instanceof HTMLElement) {
        input.setAttribute('aria-invalid', 'true');
      }
      if (errorEl) {
        errorEl.textContent = message;
      }
    });
  };

  const focusFirstError = (errors) => {
    const first = FIELD_NAMES.find((name) => errors[name]);
    if (!first) {
      return;
    }
    const input = form.elements.namedItem(first);
    if (input instanceof HTMLElement) {
      input.focus();
    }
  };

  const setStatus = (message, type = '') => {
    if (!statusEl) {
      return;
    }
    statusEl.textContent = message;
    statusEl.classList.toggle('is-success', type === 'success');
    statusEl.classList.toggle('is-error', type === 'error');
  };

  const setSubmitting = (isSubmitting) => {
    if (submitButton) {
      submitButton.disabled = isSubmitting;
      submitButton.textContent = isSubmitting ? '发送中…' : '发送留言';
    }
    form.setAttribute('aria-busy', String(isSubmitting));
  };

  const validate = (payload) => {
    const errors = {};

    if (!payload.name) {
      errors.name = '请填写姓名';
    } else if (payload.name.length > 50) {
      errors.name = '姓名不能超过 50 个字符';
    }

    if (!payload.email) {
      errors.email = '请填写邮箱';
    } else if (payload.email.length > 254 || !EMAIL_PATTERN.test(payload.email)) {
      errors.email = '请输入有效的邮箱地址';
    }

    if (!payload.subject) {
      errors.subject = '请填写主题';
    } else if (payload.subject.length > 100) {
      errors.subject = '主题不能超过 100 个字符';
    }

    if (!payload.message) {
      errors.message = '请填写留言内容';
    } else if (payload.message.length < 10) {
      errors.message = '留言至少 10 个字符';
    } else if (payload.message.length > 2000) {
      errors.message = '留言不能超过 2000 个字符';
    }

    return errors;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    setStatus('');

    const formData = new FormData(form);
    const payload = {
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      subject: String(formData.get('subject') || '').trim(),
      message: String(formData.get('message') || '').trim(),
      website: String(formData.get('website') || ''),
    };

    const errors = validate(payload);
    if (Object.keys(errors).length) {
      showErrors(errors);
      focusFirstError(errors);
      setStatus('请检查表单中的标红字段。', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await api.contact(payload);
      form.reset();
      clearErrors();
      updateCount();
      setStatus('留言已提交，我们会尽快回复。', 'success');
      statusEl?.focus();
    } catch (error) {
      if (error instanceof ApiError && error.fields) {
        showErrors(error.fields);
        focusFirstError(error.fields);
        setStatus('请检查表单中的标红字段。', 'error');
      } else {
        setStatus(
          error instanceof Error ? error.message : '提交失败，请稍后重试。',
          'error',
        );
        statusEl?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  });
}
