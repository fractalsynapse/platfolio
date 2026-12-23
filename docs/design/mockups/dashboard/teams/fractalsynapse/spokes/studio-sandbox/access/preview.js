const providers = {
  railway: { label: 'Railway', host: 'studio-sandbox.railway.example' },
  server: { label: 'Server', host: 'studio-sandbox.fleet.example' },
};
const provider = document.querySelector('#provider');
const screen = document.querySelector('#screen');
const references = {
  'sign-in': 'authenticate/first-owner',
  'change-password': 'required-action/update-password/first-owner',
};
const keycloak = '../../../../../../realms/platfolio/login-actions/';
const variants = ['compact-dark.webp', 'compact-light.webp', 'dark.webp', 'light.webp'];
const picture = document.querySelector('#keycloak-reference');

function path(host, state, account = 'owner') {
  return '#' + [host, state, account].join('/');
}

function update() {
  const [hosting, state, account] = location.hash.slice(1).split('/');
  const choice = Object.hasOwn(providers, hosting) ? hosting : 'server';
  const current = [...screen.options].some(option => option.value === state) ? state : 'ready';
  const purpose = current === 'admin' || account === 'admin' ? 'admin' : 'owner';
  const credential = current === 'owner' || current === 'admin';
  const reference = Object.hasOwn(references, current);
  const view = credential ? 'disclosure' : reference ? 'reference'
    : ['dashboard', 'public', 'review-update', 'update-verified', 'session-expired'].includes(current) ? current : 'record';

  provider.value = choice;
  screen.value = current;
  document.querySelector('#installation').textContent = credential || reference ? 'Private workspace' : 'Hub';
  document.querySelectorAll('[data-view]').forEach(element => {
    element.hidden = element.dataset.view !== view;
  });
  const panel = document.querySelector('#credential-panel');
  panel.replaceChildren();

  const ownerComplete = current === 'complete' && purpose === 'owner';
  const adminComplete = current === 'complete' && purpose === 'admin';
  document.querySelector('[data-owner-copy]').textContent = ownerComplete
    ? 'The owner replaced the temporary password.' : 'Sign in with your verified email and change your temporary password.';
  const owner = document.querySelector('[data-owner-action]');
  const admin = document.querySelector('[data-admin-action]');
  owner.textContent = ownerComplete ? 'Open private workspace ↗' : 'Show temporary password';
  owner.dataset.viewLink = ownerComplete ? 'sign-in' : 'owner';
  admin.textContent = adminComplete ? 'Open Identity console ↗' : 'Show temporary admin password';
  admin.dataset.viewLink = adminComplete ? 'sign-in' : 'admin';
  for (const link of [owner, admin]) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.hidden = current === 'blocked' && link === owner;
  }
  document.querySelector('[data-blocker]').hidden = current !== 'blocked';

  if (credential) {
    const destination = panel;
    destination.append(document.querySelector('#credential-template').content.cloneNode(true));
    destination.querySelector('h2').textContent = purpose === 'admin' ? 'Identity administrator' : 'Private workspace first sign-in';
    destination.querySelector('[data-account-label]').textContent = purpose === 'admin' ? 'Username' : 'Owner email';
    destination.querySelector('[data-account]').textContent = purpose === 'admin' ? 'admin' : 'owner@example.com';
    destination.querySelector('[data-copy]').addEventListener('click', async () => {
      const feedback = destination.querySelector('[data-copy-status]');
      try {
        await navigator.clipboard.writeText(destination.querySelector('input').value);
        feedback.textContent = 'Example password copied.';
      } catch {
        feedback.textContent = 'Clipboard unavailable in this preview.';
      }
    });
    const signIn = destination.querySelector('[data-sign-in]');
    signIn.textContent = purpose === 'admin' ? 'Open Identity console' : 'Sign in to private Platfolio';
  }

  if (reference) {
    Array.from(picture.children).forEach((entry, index) => {
      entry.setAttribute(entry.tagName === 'IMG' ? 'src' : 'srcset', keycloak + references[current] + '/' + variants[index]);
    });
    picture.querySelector('img').alt = current === 'sign-in' ? 'Reviewed Keycloak sign-in screen' : 'Reviewed Keycloak Choose a new password screen';
    document.querySelector('#show-rotation').hidden = current !== 'sign-in';
    document.querySelector('#show-complete').hidden = current !== 'change-password';
  }
  document.querySelectorAll('[data-view-link]').forEach(link => {
    link.href = path(choice, link.dataset.viewLink, link === admin ? 'admin' : link.hasAttribute('data-sign-in') || reference ? purpose : 'owner');
  });
  document.querySelectorAll('[data-host]').forEach(element => { element.textContent = providers[choice].host; });
  document.querySelectorAll('[data-provider]').forEach(element => { element.textContent = providers[choice].label; });
}

provider.addEventListener('change', () => { location.hash = path(provider.value, 'ready'); });
screen.addEventListener('change', () => { location.hash = path(provider.value, screen.value); });
document.querySelector('#reset').addEventListener('click', () => { location.hash = path(provider.value, 'ready'); });
window.addEventListener('hashchange', update);
update();
