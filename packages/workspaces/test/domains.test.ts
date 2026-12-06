import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeWorkspaceDomains, presentWorkspaceDomain, probeWorkspaceEndpoint, reviewWorkspaceDomain } from '../src/domains.ts';

const target = { id: 'workspace', projectId: 'provider-project', name: 'workspace', workspaceId: 'provider-workspace',
  requested: ['production'] as const, siteOrigin: 'https://workspace.up.railway.app' };
const revision = 'a'.repeat(40);

test('domain evidence preserves the verified DNS result when HTTPS or the application fails', async () => {
  const domain = { id: 'domain', host: 'workspace.example.com', dnsStatus: 'verified', certificateStatus: 'issued', records: [] } as const;
  let probes = 0;
  const observed = await observeWorkspaceDomains([{ ...domain, records: [] }, { ...domain, certificateStatus: 'failed', records: [] }], target,
    revision, async (host, origin, pin, id) => {
      assert.deepEqual([host, origin, pin, id], [domain.host, target.siteOrigin, revision, domain.id]);
      probes++;
      return { reachable: false };
    });
  assert.equal(probes, 1);
  const [reachable, paused] = observed.map(presentWorkspaceDomain);
  assert.deepEqual([reachable?.dns, reachable?.https, reachable?.endpoint], ['verified', 'ready', 'failed']);
  assert.deepEqual([paused?.dns, paused?.https, paused?.endpoint], ['verified', 'failed', 'pending']);
  assert.equal(reachable?.identityVerified, false);
  assert.deepEqual(await probeWorkspaceEndpoint(domain.host, 'https://workspace.example.com', revision, domain.id), { reachable: false });
  assert.deepEqual(await probeWorkspaceEndpoint(domain.host, target.siteOrigin + ':8443', revision, domain.id), { reachable: false });
});

test('the approval digest binds the provider placement, hostname, and currently installed revision', () => {
  const base = { id: 'review', actorId: 'owner', teamId: 'team', installationId: 'hub', createdAt: '2026-12-05T00:00:00.000Z',
    target, hostingConnectionId: 'railway', expectedReleaseId: 'release', revision,
    command: { action: 'detach', hostname: 'workspace.example.com', domainId: 'domain' } as const };
  const original = reviewWorkspaceDomain(base);
  assert.notEqual(reviewWorkspaceDomain({ ...base, target: { ...target, projectId: 'replacement' } }).digest, original.digest);
  assert.notEqual(reviewWorkspaceDomain({ ...base, command: { ...base.command, domainId: 'replacement' } }).digest, original.digest);
  assert.notEqual(reviewWorkspaceDomain({ ...base, revision: 'b'.repeat(40) }).digest, original.digest);
});
