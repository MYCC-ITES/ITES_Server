document.querySelectorAll('[data-demo-toggle]').forEach((button) => {
  button.addEventListener('click', () => {
    const next = button.getAttribute('aria-checked') !== 'true';
    button.setAttribute('aria-checked', String(next));
  });
});

document.querySelector('[data-brand-form]')?.addEventListener('submit', (event) => {
  event.preventDefault();
});
