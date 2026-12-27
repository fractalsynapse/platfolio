for (const form of document.querySelectorAll<HTMLFormElement>('form[data-fleet-installer]')) {
  form.addEventListener('submit', () => {
    const key = form.querySelector<HTMLInputElement>('input[name="requestKey"]');
    if (key && typeof crypto.randomUUID === 'function') key.value = crypto.randomUUID();
  });
}
