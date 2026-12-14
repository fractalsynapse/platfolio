import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installationIssuer, installationPublicChecks, readInstallationSignIn } from '../src/installation-runtime.ts';

const origins = { site: 'https://site.example.test', api: 'https://api.example.test',
  identity: 'https://identity.example.test', registry: 'https://registry.example.test' };
const revision = 'a'.repeat(40);

test('hub and spoke require the same public build and readiness evidence', async () => {
  for (const role of ['hub', 'private'] as const) {
    const issuer = installationIssuer(origins.identity);
    const registryChallenge = () => new Response(null, { status: 401, headers: {
      'www-authenticate': 'Basic realm="Registry"', 'docker-distribution-api-version': 'registry/2.0',
    } });
    const healthy = () => Response.json({ status: 'ok' });
    const sites = new Map<string, () => Response>([
      [origins.site + '/status', healthy],
      [origins.site + '/version.json', () => Response.json({ commit: revision })],
      [origins.api + '/version', () => Response.json({ commit: revision, installationRole: role, version: null })],
      [origins.api + '/readyz', () => Response.json({ status: 'ready',
        checks: [{ name: 'identity', status: 'ok' }, { name: 'database', status: 'ok' }] })],
      [issuer + '/.well-known/openid-configuration', () => Response.json({ issuer })],
      [origins.registry + '/status', healthy],
      [origins.registry + '/v2/', registryChallenge],
    ]);
    const request: typeof fetch = async (url, init) => {
      assert.equal(init?.redirect, 'error');
      const respond = sites.get(String(url));
      assert.ok(respond);
      return respond();
    };
    const target = { origins, revision, role, ...(role === 'hub' ? { releaseTag: null } : {}) };
    async function failedChecks(aliases: string[] = []) {
      const checks = installationPublicChecks({ ...target, identityAliases: aliases }, request);
      const observed = await Promise.all(checks.map(({ read }) => read()));
      return checks.filter((_, index) => !observed[index]).map(({ label }) => label);
    }
    assert.deepEqual(await failedChecks(), []);

    const alias = 'https://id-custom.example.test';
    sites.set(issuer + '/.well-known/openid-configuration', () => Response.json({ issuer: installationIssuer(alias) }));
    sites.set(origins.api + '/readyz', () => Response.json({ status: 'ready',
      checks: [{ name: 'identity', status: 'ok' }, { name: 'database', status: 'degraded' }] }));
    sites.set(origins.registry + '/v2/', healthy);
    assert.deepEqual(await failedChecks(), ['API readiness', 'Keycloak discovery', 'OCI registry authentication']);
    assert.deepEqual(await failedChecks([alias]), ['API readiness', 'OCI registry authentication']);
  }
});

test('an installation sign-in requires the exact issuer, client, callback and PKCE', async () => {
  const authorization = new URL(installationIssuer(origins.identity) + '/protocol/openid-connect/auth');
  authorization.search = new URLSearchParams({ redirect_uri: origins.site + '/callback', client_id: 'platfolio-web',
    code_challenge_method: 'S256' }).toString();
  const request: typeof fetch = async (url, init) => {
    assert.equal(String(url), origins.site + '/sign-in?next=%2Fdashboard');
    assert.equal(init?.redirect, 'manual');
    return new Response(null, { status: 303, headers: { location: authorization.href } });
  };
  assert.equal((await readInstallationSignIn(origins.site, origins.identity, request, true))?.href, authorization.href);
  authorization.searchParams.set('redirect_uri', 'https://another.example.test/callback');
  assert.equal(await readInstallationSignIn(origins.site, origins.identity, request, true), undefined);
});
