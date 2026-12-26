import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Page } from '@playwright/test';
import { templateCatalogEntry } from '../packages/manifest/src/index.ts';
import { brandedSharedIdentityImage } from '../packages/manifest/src/shared-identity-release.ts';
import { makeIdentitySuccessorCheck, readIdentitySuccessorProof } from '../packages/workspaces/src/identity-successor.ts';
import { appAccessAuthorityPath, appAccessAuthoritySignature, appAccessProofHeader,
  verifyAppAccessAuthoritySignature, type AppAccessRead } from '../packages/contracts/src/app-access-authority.ts';
import { unverifiedInviteeName, verifyAppInvitations } from './smoke-app-invitations.ts';
import { verifyEnrollmentRecipe, verifyFirstTimeAppEnrollment } from './smoke-app-enrollment.ts';

const source = resolve(process.argv[2] ?? '');
const starter = templateCatalogEntry('starter-web');
assert.equal(execFileSync('git', ['-C', source, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim(), 'https://github.com/' + starter.repo + '.git');
const secret = () => randomBytes(32).toString('base64url');
const image = 'platfolio-starter-web-successor:' + randomUUID();
const network = 'platfolio-identity-smoke-' + randomUUID();
const containers: string[] = [];
const docker = (args: string[], env?: NodeJS.ProcessEnv) => execFileSync('docker', args, { encoding: 'utf8', timeout: 240_000,
  stdio: ['ignore', 'pipe', 'pipe'], ...(env ? { env: { ...process.env, ...env } } : {}) }).trim();

async function freePort() {
  const listener = createServer();
  await new Promise<void>((ready) => listener.listen(0, '127.0.0.1', ready));
  const address = listener.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((closed) => listener.close(() => closed()));
  return address.port;
}

async function ready(url: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1_000) })).ok) return; } catch {}
    await delay(500);
  }
  throw new Error('A local identity smoke service did not start');
}

const request: typeof fetch = (url, init) => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000), ...init });
const previous = { name: 'starter-existing', subject: randomUUID(), password: secret(), role: 'member' };
const successor = { name: 'starter-linked', subject: randomUUID(), password: secret(), role: 'member' };
const wrongRole = { name: 'starter-other-role', subject: randomUUID(), password: secret(), role: 'viewer' };
const unrelated = { name: 'starter-unlinked', subject: randomUUID(), password: secret(), role: 'member' };
const unverified = { name: unverifiedInviteeName, subject: randomUUID(), password: secret(), role: 'member' };

function realm(name: string, clientId: string, callback: string, password: string, users: Array<typeof previous>, signup = false) {
  return { realm: name, enabled: true, sslRequired: 'none', loginTheme: 'platfolio',
    ...(signup ? { registrationAllowed: true, verifyEmail: true, loginWithEmailAllowed: true, resetPasswordAllowed: true,
      smtpServer: { host: 'starter-mail', port: '1025', from: 'access@example.test' } } : {}),
    roles: { client: { [clientId]: [{ name: 'member' }, { name: 'viewer' }] } },
    clients: [{ clientId, enabled: true, protocol: 'openid-connect', secret: password, publicClient: false,
      directAccessGrantsEnabled: false, redirectUris: [callback], standardFlowEnabled: true,
      attributes: { 'pkce.code.challenge.method': 'S256', 'exclude.issuer.from.auth.response': 'false' },
      protocolMappers: [{ name: 'Starter role', protocol: 'openid-connect', protocolMapper: 'oidc-usermodel-client-role-mapper', config: {
        'usermodel.clientRoleMapping.clientId': clientId, 'claim.name': 'app_roles', 'jsonType.label': 'String', multivalued: 'true', 'id.token.claim': 'true',
      } }],
    }],
    users: users.map(({ name: username, subject: id, password: value, role }) => ({ id, username, enabled: true, emailVerified: username !== unverifiedInviteeName,
      firstName: 'Starter', lastName: 'User', email: (username === unrelated.name ? previous.name : username) + '@example.test',
      credentials: [{ type: 'password', value, temporary: false }], clientRoles: { [clientId]: [role] } })),
  };
}

try {
  const digest = docker(['build', '--quiet', '--tag', image, source]);
  verifyEnrollmentRecipe(source, digest);
  docker(['network', 'create', network]);
  const admin = secret();
  const keycloakEnv = { KC_BOOTSTRAP_ADMIN_USERNAME: 'local-admin', KC_BOOTSTRAP_ADMIN_PASSWORD: admin };
  const keycloak = docker(['run', '--detach', '--rm', '--network', network, '--publish', '127.0.0.1::8080', ...Object.keys(keycloakEnv).flatMap((key) => ['-e', key]),
    brandedSharedIdentityImage, 'start-dev'], keycloakEnv);
  containers.push(keycloak);
  const identityOrigin = 'http://' + docker(['port', keycloak, '8080/tcp']);
  const port = await freePort();
  const app = 'http://127.0.0.1:' + port;
  const callback = app + '/auth/callback';
  await ready(identityOrigin + '/realms/master');
  async function adminHeaders() {
    const grant = await request(identityOrigin + '/realms/master/protocol/openid-connect/token', {
      method: 'POST', body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username: 'local-admin', password: admin }),
    });
    assert.equal(grant.status, 200);
    return { authorization: 'Bearer ' + (await grant.json() as { access_token: string }).access_token, 'content-type': 'application/json' };
  }
  const headers = await adminHeaders();
  async function addRealm(name: string, users: Array<typeof previous>, signup = false) {
    const issuer = identityOrigin + '/realms/' + name;
    const clientId = 'starter-' + name;
    const password = secret();
    const response = await request(identityOrigin + '/admin/realms', { method: 'POST',
      headers, body: JSON.stringify(realm(name, clientId, callback, password, users, signup)) });
    assert.equal(response.status, 201, 'Import the isolated application realm');
    return { issuer, clientId, secret: password, callback, jwks: issuer + '/protocol/openid-connect/certs' };
  }
  const before = await addRealm('prior-identity', [previous]);
  const next = await addRealm('next-identity', [successor, wrongRole, unrelated, unverified]);
  const sibling = await addRealm('sibling-identity', [{ ...wrongRole, subject: randomUUID() }]);
  const signup = await addRealm('signup-identity', [], true);
  const target = { installationId: 'local-spoke', teamId: 'local-team', appId: randomUUID(), environment: 'staging', callback,
    deploymentId: randomUUID(), imageDigest: digest, active: { approvalId: randomUUID(), requestId: randomUUID() },
    candidate: { approvalId: randomUUID(), requestId: randomUUID() } };
  const check = makeIdentitySuccessorCheck(target);
  const env = { PORT: String(port), HOST: '127.0.0.1',
    OIDC_ISSUER: before.issuer, OIDC_CLIENT_ID: before.clientId, OIDC_CLIENT_SECRET: before.secret, OIDC_REDIRECT_URI: callback, OIDC_JWKS_URI: before.jwks,
    OIDC_APP_ACCOUNTS: JSON.stringify({ role: 'member', verificationAccount: 'maintained-account', accounts: [{ id: 'maintained-account', identities: [
      { issuer: before.issuer, subject: previous.subject }, ...[successor, wrongRole].map(({ subject }) => ({ issuer: next.issuer, subject })),
    ] }] }), OIDC_SUCCESSOR_CLIENT: JSON.stringify(next), OIDC_SUCCESSOR_CHECK: JSON.stringify(check),
  };
  async function startApp(config: Record<string, string>) {
    const id = docker(['run', '--detach', '--rm', '--network', 'host', ...Object.keys(config).flatMap((key) => ['-e', key]), digest], config);
    containers.push(id);
    await ready(app + '/healthz');
    return id;
  }
  function stopApp(id: string) {
    assert.equal(containers.at(-1), id);
    docker(['stop', id]);
    containers.pop();
  }
  const appContainer = await startApp(env);
  const accessUrl = app + appAccessAuthorityPath;
  const attempt: AppAccessRead = { action: 'read', nonce: secret(), expiresAt: new Date(Date.now() + 30_000).toISOString() };
  const body = JSON.stringify(attempt);
  const proof = appAccessAuthoritySignature(before.secret, before, attempt, 'request', body);
  const readAccess = (signature?: string) => request(accessUrl, { method: 'POST', body,
    headers: { 'content-type': 'application/json', ...(signature ? { [appAccessProofHeader]: signature } : {}) } });
  assert.equal((await readAccess()).status, 404);
  assert.equal((await readAccess(appAccessAuthoritySignature(next.secret, next, attempt, 'request', body))).status, 404);
  const access = await readAccess(proof);
  assert.equal(access.status, 200);
  const policy = await access.text();
  assert.equal(verifyAppAccessAuthoritySignature(before.secret, before, attempt, 'response', policy, access.headers.get(appAccessProofHeader)), true);
  assert.deepEqual(JSON.parse(policy), { mode: 'closed', roles: ['member'], enrollment: 'unverified' });
  console.log('Starter Web authenticated the app access read and reported closed enrollment with its configured app role.');
  const read = () => readIdentitySuccessorProof(target, check, request);
  assert.equal((await request(app + '/api/identity-transition')).status, 404);
  assert.equal((await read())?.verdict, 'pending');
  assert.equal(await readIdentitySuccessorProof({ ...target, environment: 'production' }, check, request), undefined);
  const browser = await chromium.launch();
  try {
    let previousSignIn: string | undefined;
    async function enter(page: Page, expectedIssuer: string, user: Pick<typeof previous, 'name' | 'password'>, nextPage: (url: URL) => boolean) {
      assert.ok(page.url().startsWith(expectedIssuer + '/protocol/openid-connect/auth?'));
      assert.equal(new URL(page.url()).searchParams.get('redirect_uri'), callback);
      await page.locator('body.platfolio-auth').waitFor();
      assert.equal(await page.locator('#username').count(), 1, 'Keycloak should show its account form: ' + (await page.locator('h1').allTextContents()).join(' '));
      await page.locator('#username').fill(user.name);
      await page.locator('#password').fill(user.password);
      await Promise.all([page.waitForURL(nextPage), page.locator('#kc-form-login [type=submit]').click()]);
    }
    for (const [user, verdict] of [[unrelated, 'account_mismatch'], [wrongRole, 'role_mismatch'], [successor, 'verified']] as const) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto(app + '/login');
        previousSignIn = page.url();
        await enter(page, before.issuer, previous, (url) => url.href === app + '/');
        assert.equal((await context.request.get(app + '/api/session')).status(), 200);
        await page.goto(app + '/auth/verify-successor');
        await enter(page, next.issuer, user, (url) => url.origin === app && url.pathname === '/auth/callback');
        await page.getByText(verdict === 'verified' ? 'Successor sign-in and app role verified.' : 'The successor did not grant the reviewed account and role.', { exact: false }).waitFor();
        assert.equal((await read())?.verdict, verdict);
        const active = await context.request.get(app + '/api/session');
        assert.equal(active.status(), 200);
        assert.deepEqual(await active.json(), { signedIn: true, subject: previous.subject });
        console.log('Verified successor result ' + verdict + ' while the original app user still has access.');
      } finally { await context.close(); }
    }
    const preparedPolicy = (await read())?.policyTag;
    stopApp(appContainer);
    const activation = { ...target, activation: { planId: randomUUID(), hostedDeploymentId: appContainer, issuer: next.issuer, clientId: next.clientId } };
    const activeCheck = makeIdentitySuccessorCheck(activation, Date.now(), check.policyKey);
    const switched = { ...env, OIDC_ISSUER: next.issuer, OIDC_CLIENT_ID: next.clientId, OIDC_CLIENT_SECRET: next.secret, OIDC_JWKS_URI: next.jwks,
      OIDC_SUCCESSOR_CLIENT: '{}', OIDC_SUCCESSOR_CHECK: JSON.stringify(activeCheck) };
    const switchedContainer = await startApp(switched);
    const readActive = () => readIdentitySuccessorProof(activation, activeCheck, request);
    assert.equal(await read(), undefined);
    assert.equal((await readActive())?.verdict, 'pending');
    assert.ok(preparedPolicy);
    assert.equal((await readActive())?.policyTag, preparedPolicy);
    for (const [user, verdict] of [[unrelated, 'account_mismatch'], [wrongRole, 'role_mismatch'], [successor, 'verified']] as const) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto(app + '/auth/verify-successor');
        const verified = verdict === 'verified';
        await enter(page, next.issuer, user, (url) => url.origin === app && url.pathname === (verified ? '/' : '/auth/callback'));
        assert.equal((await readActive())?.verdict, verdict);
        const active = await context.request.get(app + '/api/session');
        assert.equal(active.status(), verified ? 200 : 401);
        if (verified) assert.deepEqual(await active.json(), { signedIn: true, subject: successor.subject });
      } finally { await context.close(); }
    }
    assert.equal((await readActive())?.verdict, 'verified');
    stopApp(switchedContainer);
    const restoration = { ...target, activation: { ...activation.activation, hostedDeploymentId: switchedContainer, issuer: before.issuer, clientId: before.clientId } };
    const restoredCheck = makeIdentitySuccessorCheck(restoration);
    const restoredContainer = await startApp({ ...env, OIDC_SUCCESSOR_CLIENT: '{}', OIDC_SUCCESSOR_CHECK: JSON.stringify(restoredCheck) });
    assert.equal(await readActive(), undefined);
    assert.equal((await readIdentitySuccessorProof(restoration, restoredCheck, request))?.verdict, 'pending');
    const recoveryContext = await browser.newContext();
    try {
      const page = await recoveryContext.newPage();
      await page.goto(app + '/login');
      await enter(page, before.issuer, previous, (url) => url.href === app + '/');
      const session = await recoveryContext.request.get(app + '/api/session');
      assert.equal(session.status(), 200);
      assert.deepEqual(await session.json(), { signedIn: true, subject: previous.subject });
    } finally { await recoveryContext.close(); }
    console.log('Restored the original client on the pinned image and signed in as the original app user.');
    stopApp(restoredContainer);
    const replay = { ...target, activation: { ...activation.activation, planId: randomUUID(), hostedDeploymentId: restoredContainer } };
    const replayCheck = makeIdentitySuccessorCheck(replay);
    const finalApp = await startApp({ ...switched, OIDC_SUCCESSOR_CHECK: JSON.stringify(replayCheck) });
    const successorContext = await browser.newContext();
    try {
      const page = await successorContext.newPage();
      await page.goto(app + '/auth/verify-successor');
      await enter(page, next.issuer, successor, (url) => url.href === app + '/');
      assert.equal((await readIdentitySuccessorProof(replay, replayCheck, request))?.verdict, 'verified');
    } finally { await successorContext.close(); }
    assert.ok(previousSignIn);
    const previousClients = identityOrigin + '/admin/realms/prior-identity/clients';
    const revokeHeaders = await adminHeaders();
    const list = await request(previousClients + '?clientId=' + before.clientId, { headers: revokeHeaders });
    assert.equal(list.status, 200);
    const matches = await list.json() as { id: string; clientId: string; enabled: boolean }[];
    const originalClient = matches.find((entry) => entry.clientId === before.clientId);
    assert.ok(originalClient?.enabled);
    const clientEndpoint = previousClients + '/' + encodeURIComponent(originalClient.id);
    assert.equal((await request(clientEndpoint, { method: 'PUT', headers: revokeHeaders, body: JSON.stringify({ enabled: false }) })).status, 204);
    const observedClient = await request(clientEndpoint, { headers: revokeHeaders });
    assert.equal(observedClient.status, 200);
    assert.equal((await observedClient.json() as { enabled: boolean }).enabled, false);
    const rejected = await request(previousSignIn, { redirect: 'manual' });
    assert.equal(rejected.status, 400);
    assert.match(await rejected.text(), /Client disabled/i);
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(app + '/login');
      await enter(page, next.issuer, successor, (url) => url.href === app + '/');
      assert.deepEqual(await (await context.request.get(app + '/api/session')).json(), { signedIn: true, subject: successor.subject });
    } finally { await context.close(); }
    stopApp(finalApp);
    const databasePassword = secret();
    const database = docker(['run', '--detach', '--rm', '--publish', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD', 'postgres:17.11'],
      { POSTGRES_PASSWORD: databasePassword });
    containers.push(database);
    for (let attempt = 0; attempt < 30; attempt++) {
      try { docker(['exec', database, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); break; }
      catch (error) { if (attempt === 29) throw error; await delay(500); }
    }
    const databaseUrl = 'postgres://postgres:' + databasePassword + '@' + docker(['port', database, '5432/tcp']) + '/postgres';
    const mail = docker(['run', '--detach', '--rm', '--network', network, '--network-alias', 'starter-mail',
      '--publish', '127.0.0.1::8025', 'axllent/mailpit:v1.24.0']);
    containers.push(mail);
    const mailbox = 'http://' + docker(['port', mail, '8025/tcp']);
    await ready(mailbox + '/api/v1/messages');
    let appWithInvitations: string | undefined;
    const restart = async (selected: Pick<typeof next, 'issuer' | 'clientId' | 'secret' | 'callback'>) => {
      if (appWithInvitations) stopApp(appWithInvitations);
      appWithInvitations = await startApp({ PORT: String(port), HOST: '127.0.0.1', DATABASE_URL: databaseUrl, OIDC_APP_INVITE_ROLE: 'app-member',
        OIDC_ISSUER: selected.issuer, OIDC_CLIENT_ID: selected.clientId, OIDC_CLIENT_SECRET: selected.secret,
        OIDC_REDIRECT_URI: selected.callback, OIDC_JWKS_URI: selected.issuer + '/protocol/openid-connect/certs' });
    };
    await restart(next);
    await verifyAppInvitations({ app, binding: next, sibling, browser, member: wrongRole, another: successor, unverified, enter, restart });
    await restart(signup);
    await verifyFirstTimeAppEnrollment({ app, binding: signup, unsupported: sibling, browser, mailbox, restart });
  } finally { await browser.close(); }
  console.log('Starter Web verified the linked successor on the active path. Keycloak refused the disabled former client, and the successor still signed in.');
} finally {
  for (const id of containers.reverse()) try { docker(['stop', id]); } catch {}
  try { docker(['network', 'rm', network]); } catch {}
  try { docker(['image', 'rm', image]); } catch {}
}
