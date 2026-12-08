const request = new URLSearchParams(location.search);
const callback = request.get('redirect_uri');
const state = request.get('state');
if (request.get('platfolio_hub_unlinked') === '1') {
  document.getElementById('platfolio-hub-denied').hidden = false;
}
if (request.get('platfolio_hub_sign_in') === '1' && callback && /^[A-Za-z0-9_-]{43}$/.test(state ?? '')) {
  try {
    const destination = new URL(callback);
    if (destination.pathname === '/callback' && ['https:', 'http:'].includes(destination.protocol) &&
        !destination.username && !destination.password) {
      const signIn = new URL('/sign-in', destination.origin);
      signIn.searchParams.set('method', 'hub');
      signIn.searchParams.set('state', state);
      document.getElementById('platfolio-hub-link').href = signIn.href;
      document.getElementById('platfolio-hub-option').hidden = false;
    }
  } catch { /* Keycloak still offers the workspace password form. */ }
}
