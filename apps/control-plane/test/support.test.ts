import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { createIdentityFixture, defaultIdentityConfig, dropSchema, signToken, type SupportIssue,
  type SupportIssueRepository } from '@platfolio/contracts';
import type { RequestBodyOf, SupportMaintainerReport, SupportReport, SupportProposal } from '@platfolio/api-contract/generated/types';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { capabilitiesForRole } from '../src/routes.ts';
import { supportConfigFromEnv, supportIssuesFromEnv, type SupportConfig } from '../src/support-config.ts';

const dbUrl = process.env.PLATFOLIO_DB_URL;
const build = { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() };
const site = { hub: 'https://hub.example.test', private: 'https://spoke.example.test', app: 'https://app.example.test' };
const config = {
  id: 'platfolio', title: 'Platfolio', team: 'fractalsynapse', hubOrigin: site.hub, intakeOrigin: site.private,
  allowedOrigins: Object.values(site),
};
const publisherKey = randomBytes(32).toString('base64url');
const publisherDigest = createHash('sha256').update(publisherKey).digest('hex');
const supportApi = '/api/v1/support';

async function serve(t: TestContext, support: SupportConfig, driver: 'memory' | 'postgres', clock: () => Date,
  supportIssues?: SupportIssueRepository) {
  const raw = createIdentityFixture();
  const identity = { ...raw, issuer: site[support.role] + '/identity' };
  const schema = 'support_' + randomUUID().replaceAll('-', '');
  const ctx = await createKernel({
    provider: 'fake', custody: 'strict', identity: defaultIdentityConfig(identity), identityKeys: [identity.jwk],
    store: driver === 'postgres' ? { driver, connectionString: dbUrl!, schema, migrate: true, expectedMigrations: [1, 37, 38] } : { driver },
    server: { port: 0 }, extensions: capabilitiesForRole({ support, build, now: clock,
      ...(supportIssues ? { supportIssues } : {}) }, support.role),
    requiredServices: ['identity', 'server', 'store', 'extensions'],
  });
  t.after(async () => {
    await disposeKernel(ctx);
    if (driver === 'postgres') await dropSchema(dbUrl!, schema);
  });
  const base = 'http://127.0.0.1:' + String(ctx.server.address.port);

  async function call<T = unknown>(path: string, token?: string, data?: unknown, method = data === undefined ? 'GET' : 'POST') {
    const response = await fetch(base + path, { method, headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(data === undefined ? {} : { 'content-type': 'application/json' }),
    }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    return { status: response.status, value: await response.json() as T };
  }
  const user = (subject: string) => signToken(identity, { subject, scope: 'platfolio.user' });
  async function team(name: string, subject: string, role: 'owner' | 'member' = 'owner') {
    const created = await ctx.store.createTeam({ name });
    const person = await ctx.store.resolvePerson({ issuer: identity.issuer, subject });
    assert.ok(created.ok && person.ok);
    assert.ok((await ctx.store.putTeamMember({ teamId: created.value.id, personId: person.value.person.id, role })).ok);
    return created.value.id;
  }
  return { ctx, base, call, user, team, identity };
}

for (const driver of ['memory', 'postgres'] as const) {
  test(`the spoke agent reconciles a lost GitHub response and groups related reports (${driver})`,
    { skip: driver === 'postgres' && !dbUrl }, async t => {
      const clock = () => new Date('2027-01-05T12:00:00.000Z');
      const github = new Map<number, SupportIssue>([[4, { number: 4, title: 'Export invoices as spreadsheet',
        body: 'Finance operators export invoices as spreadsheet', open: true }]]);
      const writes: { title: string; summary: string; marker: string }[] = [];
      let begun!: () => void;
      let release!: () => void;
      const started = new Promise<void>(resolve => { begun = resolve; });
      const responded = new Promise<void>(resolve => { release = resolve; });
      t.after(() => release());
      const tracker: SupportIssueRepository = { id: 7, use: action => action({
        list: async () => [...github.values()],
        get: async number => github.get(number),
        async create({ title, summary }, marker) {
          writes.push({ title, summary, marker });
          const row = { number: 42, title, body: summary + '\n' + marker, open: true };
          github.set(row.number, row);
          begun();
          await responded;
          throw new Error('response was lost after GitHub committed the issue');
        },
      }) };
      const hub = await serve(t, { ...config, role: 'hub', hubApiOrigin: site.hub, publisherDigest }, driver, clock);
      const spoke = await serve(t, { ...config, role: 'private', hubApiOrigin: hub.base, publisherKey }, driver, clock, tracker);
      const owner = spoke.user('owner');
      const teamId = await spoke.team(config.team, 'owner');
      const queue = '/api/v1/teams/' + teamId + '/support/reports';
      const submitters = async (subject: string) => {
        const handoff = await hub.call<{ code: string }>(supportApi + '/handoffs', hub.user(subject), { origin: site.hub });
        const session = await spoke.call<{ sessionCredential: string }>(supportApi + '/session', handoff.value.code,
          { issuer: 'hub', origin: site.hub });
        assert.equal(session.status, 200);
        return session.value.sessionCredential;
      };
      const alice = await submitters('alice');
      const bob = await submitters('bob');
      const episode = (message: string) => ({
        id: randomUUID(), type: 'issue', message, path: '/private-customer-path', attachments: [],
      });
      const first = episode('Deployment checkout discards selected sidebar settings PRIVATE-FEEDBACK-A');
      const second = episode('Selected deployment sidebar settings checkout discards PRIVATE-FEEDBACK-B');
      const endpoint = supportApi + '/reports';
      assert.equal((await spoke.call(endpoint, alice, first)).status, 200);
      assert.equal((await spoke.call(endpoint, bob, second)).status, 200);
      const text = { title: 'Keep deployment sidebar settings', summary: 'Preserve the settings when checkout opens.' };
      const approve = (id: string, data: RequestBodyOf<'publishSupportProposal'> = text) =>
        spoke.call<SupportMaintainerReport>(queue + '/' + id + '/proposal', owner, data, 'PUT');
      const creating = approve(first.id);
      await started;
      assert.equal((await approve(second.id)).status, 409);
      release();
      assert.equal((await creating).status, 409);
      assert.equal((await hub.call<SupportProposal[]>(supportApi + '/proposals')).value.length, 0);
      const justCreated = github.get(42)!;
      github.delete(42);
      assert.equal((await approve(second.id)).status, 409);
      assert.equal(writes.length, 1);
      github.set(42, justCreated);

      const recovered = await approve(second.id);
      assert.equal(recovered.status, 200, JSON.stringify(recovered.value));
      const completed = await approve(first.id);
      assert.equal(completed.status, 200);
      assert.equal(completed.value.proposalId, recovered.value.proposalId);
      assert.equal(recovered.value.issueNumber, 42);
      assert.equal(writes.length, 1);
      assert.deepEqual({ title: writes[0]?.title, summary: writes[0]?.summary }, text);
      assert.ok(!writes[0]?.marker.includes(recovered.value.proposalId!));
      const projections = await hub.call<SupportProposal[]>(supportApi + '/proposals');
      assert.deepEqual(projections.value, [{ ...text, id: recovered.value.proposalId, status: 'proposed', publishedAt: clock().toISOString() }]);
      const mine = await spoke.call<SupportReport[]>(endpoint, alice);
      assert.deepEqual(mine.value.map(report => [report.id, report.proposalId]), [[first.id, recovered.value.proposalId]]);
      assert.equal('issueNumber' in mine.value[0]!, false);
      assert.ok(!JSON.stringify(projections.value).includes('PRIVATE-FEEDBACK'));

      const later = episode('Checkout discards selected deployment sidebar settings');
      const laterReceipt = await spoke.call<SupportReport>(endpoint, bob, later);
      assert.equal(laterReceipt.value.proposalId, recovered.value.proposalId);
      assert.equal('issueNumber' in laterReceipt.value, false);
      assert.equal(writes.length, 1);

      const independent = episode('Our project needs to export finance records');
      assert.equal((await spoke.call(endpoint, alice, independent)).status, 200);
      const existing = await approve(independent.id, { title: 'Export invoices as spreadsheet',
        summary: 'Allow finance operators to export invoices.' });
      assert.equal(existing.status, 200);
      assert.equal(existing.value.issueNumber, 4);
      assert.equal(writes.length, 1);
      assert.notEqual(existing.value.proposalId, recovered.value.proposalId);

      github.set(5, { ...github.get(4)!, number: 5 });
      const uncertain = episode('The accounting reconciliation needs an additional format');
      assert.equal((await spoke.call(endpoint, alice, uncertain)).status, 200);
      const sameTitle = { title: 'Export invoices as spreadsheet', summary: 'Consider an alternate format.' };
      // The approved title matches a local canonical issue, so explicit selection is how the maintainer
      // associates this separate request with issue 5.
      const chosen = await approve(uncertain.id, { ...sameTitle, issueNumber: 5 });
      assert.equal(chosen.value.issueNumber, 5);
      assert.equal(writes.length, 1);
      const ambiguous = episode('There is a third accounting workflow to consider');
      assert.equal((await spoke.call(endpoint, alice, ambiguous)).status, 200);
      assert.equal((await approve(ambiguous.id, sameTitle)).status, 409);
      assert.equal(writes.length, 1);
    });

  test(`Platfolio feedback uses a spoke-only inbox and projects approved proposals to the hub (${driver})`,
    { skip: driver === 'postgres' && !dbUrl }, async t => {
      let at = new Date('2027-01-05T12:00:00.000Z');
      const clock = () => at;
      const hub = await serve(t, { ...config, role: 'hub', hubApiOrigin: site.hub, publisherDigest }, driver, clock);
      const spoke = await serve(t, { ...config, role: 'private', hubApiOrigin: hub.base, publisherKey }, driver, clock);
      const buyer = hub.user('buyer');
      const other = hub.user('other');
      const owner = spoke.user('owner');
      const member = spoke.user('member');
      const teamId = await spoke.team(config.team, 'owner');
      const memberIdentity = await spoke.ctx.store.resolvePerson({ issuer: spoke.identity.issuer, subject: 'member' });
      assert.ok(memberIdentity.ok);
      assert.ok((await spoke.ctx.store.putTeamMember({ teamId, personId: memberIdentity.value.person.id, role: 'member' })).ok);
      const outsiderTeam = await spoke.team('unrelated-team', 'outsider');
      const queue = '/api/v1/teams/' + teamId + '/support/reports';

      async function issue(account: string, origin = site.hub) {
        const response = await hub.call<{ code: string }>(supportApi + '/handoffs', account, { origin });
        assert.equal(response.status, 200);
        return response.value.code;
      }

      const handoff = await issue(buyer);
      const exchange = { issuer: 'hub', origin: site.hub };
      assert.equal((await hub.call(supportApi + '/handoffs/redeem', buyer,
        { origin: site.hub, projectId: config.id })).status, 401);
      assert.equal((await hub.call(supportApi + '/handoffs', buyer, { origin: 'https://unapproved.example.test' })).status, 404);
      assert.equal((await spoke.call(supportApi + '/session', undefined, { ...exchange, code: handoff })).status, 401);
      assert.equal((await spoke.call(supportApi + '/session', handoff, { ...exchange, origin: site.app })).status, 401);
      const attempts = await Promise.all([spoke.call<{ sessionCredential: string }>(supportApi + '/session', handoff, exchange),
        spoke.call<{ sessionCredential: string }>(supportApi + '/session', handoff, exchange)]);
      assert.deepEqual(attempts.map(result => result.status).sort(), [200, 401]);
      const token = attempts.find(result => result.status === 200)!.value.sessionCredential;
      assert.equal((await spoke.call('/api/v1/me', token)).status, 401);

      const file = { name: 'context.txt', type: 'text/plain', data: Buffer.from('synthetic local diagnostics').toString('base64') };
      const id = randomUUID();
      const request = { id, type: 'issue', message: 'Private deployment controls need clarification', path: '/dashboard', attachments: [file] };
      const endpoint = supportApi + '/reports';
      assert.equal((await hub.call(endpoint, buyer, request)).status, 404);
      assert.equal((await spoke.call(endpoint, buyer, request)).status, 401);
      assert.equal((await spoke.call(endpoint, token, { ...request, path: '/dashboard?secret=private' })).status, 400);
      const saved = await spoke.call<SupportReport>(endpoint, token, request);
      assert.equal(saved.status, 200, JSON.stringify(saved.value));
      const replay = await spoke.call<SupportReport>(endpoint, token, request);
      assert.deepEqual(replay.value, saved.value);
      assert.equal((await spoke.call(endpoint, token, { ...request, message: 'different' })).status, 409);
      assert.equal(saved.value.site, site.hub);
      assert.equal(saved.value.submittedAt, at.toISOString());
      assert.deepEqual(saved.value.attachments, [{ name: file.name, type: file.type }]);
      assert.deepEqual((await spoke.call(endpoint + '/' + id + '/attachments/0', token)).value, file);
      assert.equal((await spoke.call(queue, buyer)).status, 401);
      assert.equal((await spoke.call(queue, member)).status, 403);
      assert.equal((await spoke.call('/api/v1/teams/' + outsiderTeam + '/support/reports', spoke.user('outsider'))).status, 404);
      const another = await spoke.call<{ sessionCredential: string }>(supportApi + '/session', await issue(other), exchange);
      assert.deepEqual((await spoke.call(endpoint, another.value.sessionCredential)).value, []);
      assert.equal((await spoke.call(endpoint + '/' + id + '/attachments/0', another.value.sessionCredential)).status, 404);

      const decision = { id: randomUUID(), status: 'needs-clarification', message: 'Which deployment screen?' };
      const reviewed = await spoke.call<SupportReport>(queue + '/' + id + '/review', owner, decision);
      assert.equal(reviewed.status, 200);
      assert.equal(reviewed.value.status, 'needs-clarification');
      assert.deepEqual((await spoke.call(queue + '/' + id + '/review', owner, decision)).value, reviewed.value);
      const reply = { id: randomUUID(), message: 'The private app setup page' };
      const responded = await spoke.call<SupportReport>(endpoint + '/' + id + '/reply', token, reply);
      assert.equal(responded.value.status, 'under-review');
      assert.equal(responded.value.history.at(-1)?.message, reply.message);
      const published = { title: 'Improve setup instructions', summary: 'Add a short explanation to the setup view.' };
      const proposalPath = queue + '/' + id + '/proposal';
      const publish = await spoke.call<SupportReport>(proposalPath, owner, published, 'PUT');
      assert.equal(publish.status, 200, JSON.stringify(publish.value));
      assert.equal(publish.value.status, 'proposed');
      assert.ok(publish.value.proposalId && publish.value.proposalId !== id);
      assert.deepEqual((await spoke.call<SupportReport>(proposalPath, owner, published, 'PUT')).value, publish.value);
      const projected = await hub.call<SupportProposal[]>(supportApi + '/proposals');
      assert.deepEqual(projected.value, [{ ...published, id: publish.value.proposalId, status: 'proposed', publishedAt: at.toISOString() }]);
      assert.equal((await spoke.call(supportApi + '/proposals')).status, 404);

      const general = { ...request, id: randomUUID(), type: 'general-feedback', message: 'Thanks for the improvement', attachments: [] };
      assert.equal((await spoke.call(endpoint, token, general)).status, 200);
      assert.equal((await spoke.call(queue + '/' + general.id + '/proposal', owner, published, 'PUT')).status, 409);
      const closed = await spoke.call<SupportReport>(queue + '/' + general.id + '/review', owner, { id: randomUUID(), status: 'closed' });
      assert.equal(closed.value.status, 'closed');

      const local = await spoke.call<{ code: string }>(supportApi + '/handoffs', owner, { origin: site.private });
      const localToken = await spoke.call<{ sessionCredential: string }>(supportApi + '/session', local.value.code,
        { issuer: 'private', origin: site.private });
      assert.equal(localToken.status, 200);
      assert.deepEqual((await spoke.call(endpoint, localToken.value.sessionCredential)).value, []);
      at = new Date(at.getTime() + 31 * 60_000);
      assert.equal((await spoke.call(endpoint, token)).status, 401);
      const refreshed = await spoke.call<{ sessionCredential: string }>(supportApi + '/session', await issue(buyer), exchange);
      assert.equal((await spoke.call<SupportReport[]>(endpoint, refreshed.value.sessionCredential)).value.length, 2);
    });
}

test('support configuration is explicit and scoped to HTTPS or loopback origins', () => {
  assert.equal(supportConfigFromEnv({}, 'hub'), undefined);
  const project = { ...config, hubApiOrigin: site.hub };
  const env = { PLATFOLIO_SUPPORT_PROJECT: JSON.stringify(project), PLATFOLIO_SUPPORT_PUBLISHER: publisherDigest };
  assert.equal(supportConfigFromEnv(env, 'hub')?.id, config.id);
  assert.throws(() => supportConfigFromEnv(env, 'private'), /scoped publisher credential/);
  assert.throws(() => supportIssuesFromEnv({ PLATFOLIO_SUPPORT_GITHUB: '{}' }, supportConfigFromEnv(env, 'hub')), /publisher spoke/);
  assert.throws(() => supportConfigFromEnv({ ...env, PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({
    ...project, hubApiOrigin: 'https://hub.example.test/another-path', }) }, 'hub'), /approved origins/);
});
