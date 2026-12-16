import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { decryptVaultRecovery, encryptVaultHandoff, makeVaultOwnerKey } from '@platfolio/workspaces/recovery-crypto';

const stagingHub = 'https://preview.platfolio.dev';
const stagingIdentity = 'https://staging-auth.platfolio.dev';
const rehearsalName = /^platfolio-[a-z\d-]*rehearsal[a-z\d-]*$/;
const serviceHostname = /^platfolio-[a-z\d-]+-production\.up\.railway\.app$/;
const redirects = [302, 303];
const keycloakRealm = '/realms/platfolio';
const setupPath = '/dashboard/setup';
const readyHeading = 'Your workspace is ready';

type Credentials = { username: string; password: string };
type Configuration = {
  record: string;
  name: string;
  site: string;
  identity: string;
  hubOwner: Credentials;
  mail: { host: string; port: 465 | 587; username: string; password: string; from: string };
};
type HtmlNode = { tagName?: string; childNodes?: HtmlNode[]; attrs?: { name: string; value: string }[] };
type HtmlElement = { node: HtmlNode; attrs: Record<string, string> };
type OwnerKey = Awaited<ReturnType<typeof makeVaultOwnerKey>> & { installationId: string };

const require = createRequire(import.meta.url);
const astro = createRequire(require.resolve('astro'));
const { parse } = await import(pathToFileURL(astro.resolve('parse5')).href) as { parse: (html: string) => HtmlNode };

function elements(node: HtmlNode): HtmlElement[] {
  const current = { node, attrs: Object.fromEntries(node.attrs?.map(({ name, value }) => [name, value]) ?? []) };
  return [current, ...(node.childNodes ?? []).flatMap(elements)];
}

function scopedUrl(url: string, origin: string, path: RegExp = /^\//) {
  const parsed = new URL(url, origin);
  assert.ok(parsed.origin === origin && !parsed.username && !parsed.password && path.test(parsed.pathname),
    'The rehearsal received an unexpected redirect or form target.');
  return parsed;
}

function follow(client: APIRequestContext, response: APIResponse, origin: string, path?: RegExp) {
  assert.ok(redirects.includes(response.status()), 'Expected the rehearsed sign-in or operation to redirect.');
  const target = scopedUrl(response.headers().location ?? '/', origin, path);
  return client.get(target.href, { maxRedirects: 0 });
}

function submit(client: APIRequestContext, url: URL, form: Record<string, string>, accept = 'text/html') {
  return client.post(url.href, { form, headers: { origin: url.origin, referer: url.href,
    'sec-fetch-site': 'same-origin', accept }, maxRedirects: 0 });
}

async function keycloakForm(client: APIRequestContext, page: APIResponse, issuer: string, fields: Record<string, string>,
  action: 'authenticate' | 'required-action') {
  assert.equal(page.status(), 200, 'Keycloak must return the expected sign-in form.');
  const selected = elements(parse(await page.text())).find(({ node, attrs }) => node.tagName === 'form' &&
    (action === 'authenticate' ? attrs.id === 'kc-form-login' : attrs.id === 'kc-passwd-update-form'));
  assert.ok(selected?.attrs.action, 'Keycloak must require the expected action.');
  const target = scopedUrl(selected.attrs.action, issuer, new RegExp('^' + keycloakRealm + '/login-actions/' + action + '$'));
  const hidden = Object.fromEntries(elements(selected.node).filter(({ node, attrs }) =>
    node.tagName === 'input' && attrs.type === 'hidden' && attrs.name).map(({ attrs }) => [attrs.name!, attrs.value ?? '']));
  return submit(client, target, { ...hidden, ...fields });
}

async function signIn(client: APIRequestContext, entry: APIResponse, site: string, issuer: string, credentials: Credentials,
  replacement?: string) {
  const authPage = await follow(client, entry, issuer, /^\/realms\/platfolio\/protocol\/openid-connect\/auth$/);
  let result = await keycloakForm(client, authPage, issuer, { ...credentials, credentialId: '' }, 'authenticate');
  const destination = () => new URL(result.headers().location ?? '/', result.url());
  for (let transitions = 0; transitions < 5; transitions++) {
    if (redirects.includes(result.status()) && destination().origin === site) {
      const callback = await follow(client, result, site, /^\/callback$/);
      const landing = await follow(client, callback, site, /^\/dashboard(?:\/|$)/);
      assert.equal(landing.status(), 200, 'Platfolio must finish the Keycloak callback.');
      return;
    }
    if (redirects.includes(result.status()) && replacement) {
      result = await follow(client, result, issuer, /^\/realms\/platfolio\/login-actions\/required-action$/);
      continue;
    }
    if (result.status() === 200 && replacement) {
      result = await keycloakForm(client, result, issuer, { 'password-new': replacement, 'password-confirm': replacement }, 'required-action');
      continue;
    }
    break;
  }
  throw new Error('Keycloak did not finish the expected sign-in.');
}

async function temporaryCredential(hub: APIRequestContext, config: Configuration) {
  const record = new URL(config.record);
  await signIn(hub, await hub.get(stagingHub + '/sign-in?next=' + encodeURIComponent(record.pathname), { maxRedirects: 0 }),
    stagingHub, stagingIdentity, config.hubOwner);
  const page = await hub.get(record.href, { maxRedirects: 0 });
  assert.equal(page.status(), 200);
  const contents = await page.text();
  assert.ok(contents.includes('>' + config.name + '</h1>') && contents.includes(config.site) && contents.includes('Deployment verified'),
    'The staging Hub must show the exact verified rehearsal and site.');
  const reveal = () => submit(hub, record, { action: 'first-sign-in' }, 'application/json');
  let response = await reveal();
  const initial = await response.json() as { confirm?: boolean };
  if (initial.confirm) {
    await signIn(hub, await submit(hub, record, { action: 'confirm-identity' }), stagingHub, stagingIdentity, config.hubOwner);
    response = await reveal();
  }
  assert.equal(response.status(), 200, 'The staging team must own the temporary spoke password handoff.');
  const { credential } = await response.json() as { credential?: { username: string; temporaryPassword: string } };
  assert.ok(credential?.username && credential.temporaryPassword?.length >= 20, 'The first sign-in credential is unavailable.');
  return { username: credential.username, password: credential.temporaryPassword };
}

async function setupMarkup(client: APIRequestContext, site: string) {
  const response = await client.get(site + setupPath, { maxRedirects: 0 });
  assert.equal(response.status(), 200, 'Sign in to the disposable owner before continuing setup.');
  return response.text();
}

function heading(html: string, title: string) { return html.includes('>' + title + '</h1>'); }

async function waitForStep(client: APIRequestContext, site: string, expected: string) {
  const until = Date.now() + 120_000;
  do {
    const response = await client.get(site + setupPath, { maxRedirects: 0 });
    if (response.ok() && heading(await response.text(), expected)) return;
    await delay(2500);
  } while (Date.now() < until);
  throw new Error('Setup did not reach ' + expected + '. Inspect the saved operation before retrying.');
}

async function recordVaultOperation(response: APIResponse, site: string, label: string) {
  assert.equal(response.status(), 202, 'Start ' + label.toLowerCase() + '.');
  const { progress } = await response.json() as { progress?: string };
  assert.ok(progress, 'Platfolio must return the saved Vault operation.');
  const operation = scopedUrl(progress, site, /^\/dashboard\/operations\/[a-f\d-]{36}$/);
  console.log(label + ' operation ' + operation.origin + operation.pathname);
}

async function prepareVault(client: APIRequestContext, directory: string, site: string, html: string) {
  function vaultProps(markup: string) {
    const props = elements(parse(markup)).find(({ node, attrs }) =>
      node.tagName === 'astro-island' && attrs.props?.includes('workerPublicKey'))?.attrs.props;
    assert.ok(props, 'The installation worker must expose a Vault handoff key.');
    const data = JSON.parse(props) as { installationId: [number, string]; workerPublicKey: [number, string] };
    return { installationId: data.installationId[1], workerKey: data.workerPublicKey[1] };
  }
  const setup = new URL(setupPath, site);
  const ownerPath = resolve(directory, 'owner-key.json');
  const save = (action: 'initialize' | 'unlock', worker: string, input: string) =>
    encryptVaultHandoff(worker, action, input).then((encryptedHandoff) =>
      submit(client, setup, { requestKey: randomUUID(), setupAction: action, encryptedHandoff }, 'application/json'));
  let key: OwnerKey;
  if (heading(html, 'Prepare secret storage')) {
    const { installationId, workerKey } = vaultProps(html);
    key = { installationId, ...await makeVaultOwnerKey() };
    await writeFile(ownerPath, JSON.stringify(key), { mode: 0o600, flag: 'wx' });
    await recordVaultOperation(await save('initialize', workerKey, key.publicKey), site, 'Vault initialization');
    await waitForStep(client, site, 'Save the vault recovery file');
    html = await setupMarkup(client, site);
  } else {
    key = JSON.parse(await readFile(ownerPath, 'utf8')) as OwnerKey;
  }
  const { workerKey, installationId } = vaultProps(html);
  assert.equal(key.installationId, installationId, 'Use the owner key created for this rehearsal.');
  const download = elements(parse(html)).find(({ node, attrs }) =>
    node.tagName === 'a' && attrs.href?.startsWith('/dashboard/setup?downloadRecovery='))?.attrs.href;
  assert.ok(download, 'The rehearsal must provide its encrypted recovery file.');
  const response = await client.get(scopedUrl(download, site, /^\/dashboard\/setup$/).href, { maxRedirects: 0 });
  assert.equal(response.status(), 200, 'Read the encrypted rehearsal recovery file.');
  const recovery = await response.json() as { encryptedRecovery: string };
  await writeFile(resolve(directory, 'recovery.json'), JSON.stringify(recovery), { mode: 0o600 });
  const plaintext = await decryptVaultRecovery(key.privateKey, recovery.encryptedRecovery);
  await recordVaultOperation(await save('unlock', workerKey, plaintext), site, 'Vault verification');
  await waitForStep(client, site, 'Connect services');
}

async function finishSetup(client: APIRequestContext, directory: string, config: Configuration) {
  const { site, mail } = config;
  const setup = new URL(setupPath, site);
  let html = await setupMarkup(client, site);
  if (heading(html, 'Set up email')) {
    const operation = await submit(client, setup, { ...mail, port: String(mail.port), requestKey: randomUUID(),
      transport: mail.port === 465 ? 'tls' : 'starttls' });
    assert.equal(operation.status(), 303, 'Start the staging SMTP verification.');
    const progress = scopedUrl(operation.headers().location ?? '/', site, /^\/dashboard\/operations\/[a-f\d-]{36}$/);
    console.log('SMTP verification operation ' + progress.origin + progress.pathname);
    await waitForStep(client, site, 'Prepare secret storage');
    html = await setupMarkup(client, site);
  }
  if (heading(html, 'Prepare secret storage') || heading(html, 'Save the vault recovery file')) {
    await prepareVault(client, directory, site, html);
    html = await setupMarkup(client, site);
  }
  if (heading(html, 'Connect services')) {
    const response = await submit(client, setup, { requestKey: randomUUID(), setupAction: 'skip-marketplace' });
    assert.equal(response.status(), 303, 'Defer optional enrollment for the setup rehearsal.');
    await waitForStep(client, site, readyHeading);
    html = await setupMarkup(client, site);
  }
  assert.ok(heading(html, readyHeading) && html.includes('Secret storage') && html.includes('SMTP relay'),
    'The disposable workspace must finish its standard owner setup.');
}

async function run() {
  const [file, destination, option] = process.argv.slice(2);
  assert.ok(file && destination && (!option || option === '--resume'), 'Use: hosted-spoke-setup.ts CONFIG.json PRIVATE_STATE_DIR [--resume]');
  assert.equal((await stat(file)).mode & 0o077, 0, 'Use an owner-only staging configuration file.');
  const config = JSON.parse(await readFile(file, 'utf8')) as Configuration;
  assert.ok(rehearsalName.test(config.name), 'Only an explicitly named rehearsal spoke is supported.');
  scopedUrl(config.record, stagingHub, /^\/dashboard\/teams\/[a-z\d-]+\/spokes\/[a-f\d-]{36}$/);
  for (const input of [config.site, config.identity]) {
    const url = new URL(input);
    assert.ok(input === url.origin && url.protocol === 'https:' && serviceHostname.test(url.hostname), 'Use an exact Railway rehearsal origin.');
  }
  assert.equal(config.identity, config.site.replace(/-production\.up\.railway\.app$/, '-identity-production.up.railway.app'),
    'Site and identity must belong to the same rehearsal.');
  assert.ok([465, 587].includes(config.mail.port) && config.mail.password, 'Supply an approved staging relay.');
  const directory = resolve(destination);
  await mkdir(directory, { mode: 0o700, recursive: true });
  assert.equal((await stat(directory)).mode & 0o077, 0, 'Rehearsal state must be owner-only.');
  const targetPath = resolve(directory, 'rehearsal-target.json');
  const target = { record: config.record, name: config.name, site: config.site, identity: config.identity };
  if (option === '--resume') {
    assert.deepEqual(JSON.parse(await readFile(targetPath, 'utf8')), target, 'Resume only the original verified rehearsal.');
  }
  const session = resolve(directory, 'spoke-session.json');
  const login = resolve(directory, 'spoke-login.json');
  const savedSession = option === '--resume' && await stat(session).then(() => true, () => false);
  const spoke = await request.newContext({ ...(savedSession ? { storageState: session } : {}) });
  const hub = await request.newContext();
  try {
    if (option !== '--resume') {
      const credentials = await temporaryCredential(hub, config);
      const password = randomBytes(32).toString('base64url') + 'Aa1!';
      await writeFile(targetPath, JSON.stringify(target), { mode: 0o600, flag: 'wx' });
      await writeFile(login, JSON.stringify({ username: credentials.username, password }),
        { mode: 0o600, flag: 'wx' });
      const entry = await spoke.get(config.site + '/sign-in?next=%2Fdashboard%2Fsetup', { maxRedirects: 0 });
      await signIn(spoke, entry, config.site, config.identity, credentials, password);
      await writeFile(session, JSON.stringify(await spoke.storageState()), { mode: 0o600, flag: 'wx' });
    } else {
      const setup = await spoke.get(config.site + setupPath, { maxRedirects: 0 });
      if (redirects.includes(setup.status())) {
        const savedLogin = JSON.parse(await readFile(login, 'utf8')) as Credentials;
        const entry = await spoke.get(config.site + '/sign-in?next=%2Fdashboard%2Fsetup', { maxRedirects: 0 });
        await signIn(spoke, entry, config.site, config.identity, savedLogin);
        await writeFile(session, JSON.stringify(await spoke.storageState()), { mode: 0o600 });
      }
    }
    await finishSetup(spoke, directory, config);
    console.log('Verified the disposable staging owner, SMTP relay, and Vault.');
  } finally {
    await hub.dispose();
    await spoke.dispose();
  }
}

await run().catch((error: unknown) => {
  // Assertion comparisons and Playwright errors can contain callback query strings or input values.
  const message = error instanceof Error && !(error instanceof SyntaxError) ? error.message.split('\n')[0] : undefined;
  console.error(message && !/[?=]|https?:\/\//.test(message) ? message : 'Hosted rehearsal setup failed. Check the scoped setup operation.');
  process.exitCode = 1;
});
