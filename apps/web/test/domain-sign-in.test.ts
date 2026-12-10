import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domainSignInBinding, domainSignInProbe } from '../src/server/domain-sign-in.ts';

test('primary custom site proof binds the verified origin instead of the provider fallback', (context) => {
  const site = 'https://workspace.example.test';
  const fallback = 'https://platfolio-team-app-production.up.railway.app';
  const original = process.env;
  process.env = { ...original, PLATFOLIO_INSTALLATION_ROLE: 'private', PLATFOLIO_SITE_ORIGIN: site,
    PLATFOLIO_ADDITIONAL_SITE_ORIGIN: fallback, PLATFOLIO_PRIMARY_SITE_DOMAIN_ID: 'fixture-domain' };
  context.after(() => { process.env = original; });
  const commit = 'a'.repeat(40);
  const check = (origin: string, id: string) => new Request(origin, {
    headers: { Host: new URL(origin).host, 'X-Platfolio-Workspace-Domain': id },
  });
  const signature = domainSignInBinding(site, commit);
  assert.ok(signature);
  assert.equal(domainSignInProbe(check(site, 'fixture-domain'), commit), signature);
  assert.equal(domainSignInProbe(check(site, 'unrelated-domain'), commit), undefined);
  assert.equal(domainSignInProbe(check(fallback, 'fixture-domain'), commit), undefined);
});
