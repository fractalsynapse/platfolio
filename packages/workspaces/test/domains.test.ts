import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InstallationDomainEvidence, InstallationJournal } from '../../contracts/src/installation-journal.ts';
import { presentSpoke } from '../src/directory.ts';
import { workspaceRemovalTarget } from '../src/removal.ts';
import { recordedSpokePin } from '../src/spoke-pin.ts';
import { observePublishedDomain, observeWorkspaceDomains, presentWorkspaceDomain, probeWorkspaceEndpoint, reviewWorkspaceDomain, workspaceServiceAddress } from '../src/domains.ts';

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

test('saved DNS and the reviewed spoke sign-in can be verified without Railway authorization', async () => {
  const domain: InstallationDomainEvidence = {
    id: 'site-domain', host: 'workspace.example.com', endpoint: 'verified',
    dnsStatus: 'verified', certificateStatus: 'issued', observedAt: '2026-12-05T00:00:00.000Z', identityManaged: true,
    records: [
      { type: 'CNAME', fqdn: 'workspace.example.com', host: 'workspace', zone: 'example.com',
        purpose: 'traffic', status: 'requires-update', value: 'workspace.up.railway.app' },
      { type: 'TXT', fqdn: '_railway-verify.workspace.example.com', host: '_railway-verify.workspace', zone: 'example.com',
        purpose: 'ownership', status: 'requires-update', value: 'railway-verify=example' },
    ],
  };
  const signedIn = async (...args: Parameters<typeof probeWorkspaceEndpoint>) => {
    assert.deepEqual(args, [domain.host, target.siteOrigin, revision, domain.id, undefined]);
    return { reachable: true, signIn: 'verified' } as const;
  };
  const read = async ({ type, value }: typeof domain.records[number]) => type === 'CNAME'
    ? [value.toUpperCase() + '.'] : ['other-value', value];
  const complete = await observePublishedDomain(domain, target, revision, signedIn, read);
  assert.equal(complete.needsRailway, false);
  assert.equal(complete.evidence.identityVerified, true);
  assert.deepEqual(complete.evidence.records.map(({ status }) => status), ['propagated', 'propagated']);

  const noApproval = await observePublishedDomain({ ...domain, identityManaged: false }, target, revision, signedIn, read);
  assert.equal(noApproval.evidence.identityVerified, false);
  const mismatched = await observePublishedDomain(domain, target, revision, async () => ({ reachable: false, tls: true }),
    async (record) => record.type === 'TXT' ? [] : read(record));
  assert.equal(mismatched.needsRailway, true);
  assert.equal(mismatched.evidence.dnsStatus, 'pending');
  assert.equal(mismatched.evidence.certificateStatus, 'issued');
  assert.equal(mismatched.evidence.endpoint, 'failed');
  assert.equal(mismatched.evidence.identityVerified, false);
  assert.deepEqual(mismatched.evidence.records.map(({ status }) => status), ['propagated', 'requires-update']);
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


test('public links follow the verified Site without switching another service early', () => {
  const site: InstallationDomainEvidence = { id: 'site-domain', host: 'workspace.example.com', records: [],
    dnsStatus: 'verified', certificateStatus: 'issued', endpoint: 'verified', observedAt: '2026-12-05T00:00:00.000Z' };
  const api: InstallationDomainEvidence = { ...site, id: 'api-domain', service: 'api', host: 'api.example.com' };
  const providerApi = 'https://api-workspace.up.railway.app';
  const row: InstallationJournal = { ...target, requested: ['production'], provider: 'railway', revision,
    teamId: 'team', personId: 'owner', state: 'ready', leaseUntil: site.observedAt, version: 0, events: [],
    packageReleaseId: `spoke-${revision}-${'d'.repeat(64)}`, submitted: ['production'], domains: [api, site],
    environments: [{ name: 'production', revision, origin: target.siteOrigin, apiOrigin: providerApi }] };
  assert.equal(presentSpoke(row).site, target.siteOrigin);
  const pin = recordedSpokePin(row.packageReleaseId);
  assert.equal(workspaceRemovalTarget(row, pin)?.site, target.siteOrigin);
  const active = { ...row, domains: [api, { ...site, identityVerified: true }] };
  const customSite = 'https://' + site.host;
  assert.equal(presentSpoke(active).site, customSite);
  assert.equal(workspaceRemovalTarget(active, pin)?.site, customSite);
  assert.deepEqual(workspaceServiceAddress(active, 'site'), { url: customSite, source: 'custom' });
  assert.deepEqual(workspaceServiceAddress(active, 'api'), { url: providerApi, source: 'provider' });
  assert.equal(workspaceRemovalTarget({ ...active, domains: [api] }, pin)?.site, target.siteOrigin);
  assert.deepEqual(workspaceServiceAddress({ ...row, domains: [{ ...api, canonical: true }] }, 'api'),
    { url: 'https://' + api.host, source: 'custom' });
});
