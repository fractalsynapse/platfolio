(() => {
  const key = 'platfolio.theme';
  const requested = new URLSearchParams(location.search).get('platfolio_theme');
  const allowed = ['light', 'dark', 'system'];
  let theme = allowed.includes(requested) ? requested : null;
  try {
    if (theme) sessionStorage.setItem(key, theme);
    else theme = sessionStorage.getItem(key);
  } catch { /* The initial page can still apply the request. */ }
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
})();
