import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { hubPlan } from '../packages/deployments/src/hosting/railway-hub-plan.ts';
import { hubMail } from './deploy-hub.ts';

const image = process.argv[2];
assert.ok(image, 'Pass the packaged identity image to the hub mail smoke test.');
const project = 'platfolio-hub-mail-' + randomBytes(5).toString('hex');
const site = 'http://127.0.0.1:4321';
const owner = 'owner@fixture.test';
const ownerPassword = randomBytes(32).toString('hex');
const mail = hubMail({
  PLATFOLIO_SMTP_HOST: 'mailpit',
  PLATFOLIO_SMTP_PORT: '465',
  PLATFOLIO_SMTP_USER: 'fixture-relay',
  PLATFOLIO_SMTP_PASSWORD: randomBytes(32).toString('hex'),
  PLATFOLIO_EMAIL_FROM: 'notify@fixture.test',
})!;
const pin = (name: string) => 'ghcr.io/platfolio-fixtures/' + name + ':candidate@sha256:' + createHash('sha256').update(name).digest('hex');
const placement = hubPlan('production', pin,
  { site: 'site.example.test', api: 'api.example.test', identity: 'identity.example.test' },
  owner, undefined, undefined, '1.2.3', undefined, undefined, undefined, undefined, { mail: mail.settings }).environments[0]!;
const settings = placement.services.find(({ name }) => name === 'identity')!;
assert.ok(settings.secrets.some(({ name }) => name === 'PLATFOLIO_SMTP_PASSWORD'));
const identityVariables = new Set([
  'PLATFOLIO_DEPLOY_PROFILE', 'PLATFOLIO_ACCOUNT_POLICY', 'PLATFOLIO_INSTALL_OWNER_EMAIL', ...Object.keys(mail.settings),
]);
const directory = mkdtempSync(join(tmpdir(), 'platfolio-hub-mail-'));
const cert = join(directory, 'cert.pem');
const key = join(directory, 'key.pem');
const fixture = JSON.stringify({ services: {
  mailpit: {
    image: 'axllent/mailpit:v1.24.0',
    ports: ['127.0.0.1::8025'],
    environment: {
      MP_SMTP_BIND_ADDR: '0.0.0.0:465',
      MP_SMTP_TLS_CERT: '/cert.pem',
      MP_SMTP_TLS_KEY: '/key.pem',
      MP_SMTP_REQUIRE_TLS: 'true',
      MP_SMTP_AUTH: mail.settings.PLATFOLIO_SMTP_USER + ':' + mail.password,
    },
    volumes: [cert + ':/cert.pem:ro', key + ':/key.pem:ro'],
  },
  identity: {
    image,
    ports: ['127.0.0.1::8080'],
    command: ['start-private', '--db=dev-file', '--http-enabled=true', '--hostname-strict=false'],
    environment: {
      ...Object.fromEntries(settings.env.filter(({ name }) => identityVariables.has(name))
        .map(({ name, literal }) => [name, literal])),
      PLATFOLIO_SITE_ORIGIN: site,
      PLATFOLIO_INSTALL_OWNER_PASSWORD: ownerPassword,
      PLATFOLIO_SMTP_PASSWORD: mail.password,
      KC_TRUSTSTORE_PATHS: '/cert.pem',
    },
    volumes: [cert + ':/cert.pem:ro'],
  },
} });

const compose = (...args: string[]) => execFileSync('docker', ['compose', '--env-file', '/dev/null', '-p', project, '-f', '-', ...args],
  { input: fixture, encoding: 'utf8', timeout: 180_000, stdio: ['pipe', 'pipe', 'pipe'] }).trim();

async function awaitResponse(url: string) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500), redirect: 'error' });
      if (response.ok) return response;
      await response.body?.cancel();
    } catch {
      // The listener may still be starting.
    }
    await wait(1000);
  }
  throw new Error('Local service did not respond at ' + url);
}

try {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=mailpit',
    '-addext', 'subjectAltName=DNS:mailpit', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  chmodSync(key, 0o644);
  compose('up', '-d', 'mailpit');
  const inbox = 'http://' + compose('port', 'mailpit', '8025') + '/api/v1/messages';
  const initial = await (await awaitResponse(inbox)).json() as { messages: unknown[] };
  assert.deepEqual(initial.messages, [], 'Mailpit starts empty');
  compose('up', '-d', 'identity');
  const origin = 'http://' + compose('port', 'identity', '8080');
  await (await awaitResponse(origin + '/realms/platfolio/.well-known/openid-configuration')).body?.cancel();
  execFileSync('pnpm', ['run', 'identity:pkce:smoke', '--local-owner-profile',
    '--expect-password-recovery=email', '--expect-registration=form', '--base=' + origin, '--ui-origin=' + site],
  { env: { ...process.env, KC_PKCE_USER: 'owner', KC_USER_PASSWORD: ownerPassword }, stdio: 'inherit', timeout: 60_000 });
  const delivered = await (await awaitResponse(inbox)).json() as { messages: { Subject: string; To: { Address: string }[] }[] };
  assert.ok(delivered.messages.some(({ Subject, To }) => Subject === 'Platfolio SMTP test'
    && To.some(({ Address }) => Address === owner)), 'Keycloak must send a bootstrap SMTP test to the new owner');
  console.log('The production hub plan bootstrapped mail on fresh Keycloak and delivered its test through authenticated TLS.');
} catch (error) {
  console.error(compose('ps', '-a'));
  console.error(compose('logs', '--tail', '20', 'identity', 'mailpit'));
  throw error;
} finally {
  try { compose('down', '--volumes', '--remove-orphans'); }
  finally { rmSync(directory, { force: true, recursive: true }); }
}
