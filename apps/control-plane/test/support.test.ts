import { gatewayProfile } from '@platfolio/kernel/gateway-profile-node';
import type { AgentTool, DevelopmentPeriod } from '@platfolio/contracts';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { createIdentityFixture, defaultIdentityConfig, dropSchema, notificationRequest, notificationRevision, signToken, type SupportIssue,
  type SupportIssueRepository, SupportProposalSchema } from '@platfolio/contracts';
import type { ProposalBallot, ProposalRanking, ProposalReviewQueue, SupportMaintainerReport, SupportReport, SupportProposal } from '@platfolio/api-contract/generated/types';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { capabilitiesForRole } from '../src/routes.ts';
import { deliverProposalNotices } from '../src/support-delivery.ts';
import { supportWorkflow } from '../../support-worker/src/workflow.ts';
import type { supportWorkerClient } from '../src/support-worker-client.ts';
import { supportConfigFromEnv, supportIssuesFromEnv, type SupportConfig } from '../../../packages/workspaces/src/support-config.ts';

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
  supportWorker?: ReturnType<typeof supportWorkerClient>, hubIdentityFetch?: typeof fetch, mail = false) {
  const raw = createIdentityFixture();
  const identity = { ...raw, issuer: site[support.role] + '/identity' };
  const schema = 'support_' + randomUUID().replaceAll('-', '');
  const ctx = await createKernel({
    provider: 'fake', custody: 'strict', identity: defaultIdentityConfig(identity), identityKeys: [identity.jwk],
    store: driver === 'postgres' ? { driver, connectionString: dbUrl!, schema, migrate: true } : { driver },
    server: { port: 0 }, ...(mail ? { email: { driver: 'memory' as const } } : {}),
    extensions: capabilitiesForRole({ support, build, now: clock,
      ...(mail ? { notificationDirectory: { issuer: identity.issuer, verifiedPrimary: async (subject: string) => subject + '@example.test' } } : {}),
      ...(supportWorker ? { supportWorker } : {}), ...(hubIdentityFetch ? { hubIdentityFetch } : {}) }, support.role),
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
  test(`the spoke worker drafts and clarifies before approval and resumes publication after restart (${driver})`,
    { skip: driver === 'postgres' && !dbUrl }, async t => {
      const clock = () => new Date('2027-01-05T12:00:00.000Z');
      const github = new Map<number, SupportIssue>();
      let writes = 0;
      let turns = 0;
      const tracker: SupportIssueRepository = { id: 7, use: action => action({
        list: async () => [...github.values()],
        get: async number => github.get(number),
        async create({ title, summary }, marker) {
          writes++;
          assert.equal(title, 'Checkout overwrites selected sidebar preferences');
          assert.equal(summary, 'Approved issue reproduction and acceptance criteria.');
          github.set(42, { number: 42, title, body: summary + '\n' + marker, open: true });
          throw new Error('response was lost after GitHub committed the issue');
        },
      }) };
      const hub = await serve(t, { ...config, role: 'hub', hubApiOrigin: site.hub, publisherDigest }, driver, clock);
      const spoke = await serve(t, { ...config, role: 'private', hubApiOrigin: hub.base, publisherKey }, driver, clock, {
        configuration: async () => ({ yaml: 'agents: []', revision: 0, concurrency: 3, tools: [], sources: [], runs: [] }),
        saveConfiguration: async () => 400 as const,
        status: async () => ({ state: 'idle' }),
        connect: async () => ({ verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'fixture-only' }),
        disconnect: async () => {},
      });
      const owner = spoke.user('owner');
      const teamId = await spoke.team(config.team, 'owner');
      const member = spoke.user('ordinary-member');
      const person = await spoke.ctx.store.resolvePerson({ issuer: spoke.identity.issuer, subject: 'ordinary-member' });
      assert.ok(person.ok);
      assert.ok((await spoke.ctx.store.putTeamMember({ teamId, personId: person.value.person.id, role: 'member' })).ok);
      const configurationPath = '/api/v1/teams/' + teamId + '/support/agent/configuration';
      assert.equal((await spoke.call(configurationPath, owner)).status, 200);
      assert.notEqual((await spoke.call(configurationPath, member)).status, 200);
      assert.notEqual((await spoke.call(configurationPath, member, { revision: 0, yaml: 'agents: []' }, 'PUT')).status, 200);
      assert.equal((await spoke.call(configurationPath, owner, { revision: 0, yaml: 'bad configuration' }, 'PUT')).status, 400);
      const queue = '/api/v1/teams/' + teamId + '/support/reports';
      const endpoint = supportApi + '/reports';
      const submitter = async (subject: string) => {
        const issued = await hub.call<{ code: string }>(supportApi + '/handoffs', hub.user(subject), { origin: site.hub });
        const session = await spoke.call<{ sessionCredential: string }>(supportApi + '/session', issued.value.code,
          { issuer: 'hub', origin: site.hub });
        assert.equal(session.status, 200);
        return session.value.sessionCredential;
      };
      const alice = await submitter('alice');
      const bob = await submitter('bob');
      const report = (message: string) => ({ id: randomUUID(), type: 'issue', message, path: '/private-customer-path', attachments: [] });
      const first = report('Deployment checkout discards selected sidebar settings. Contact alice@example.test.');
      const second = report('Selected deployment sidebar settings disappear on checkout.');
      const third = report('Something failed for me.');
      for (const [token, input] of [[alice, first], [bob, second], [alice, third]] as const) {
        assert.equal((await spoke.call(endpoint, token, input)).status, 200);
      }
      const text = { title: 'Keep deployment sidebar settings', summary: 'Preserve the settings when checkout opens.' };
      const worker = () => {
        const flow = supportWorkflow({
          store: spoke.ctx.store, projectId: config.id, issues: tracker,
          publish: async record => {
            const response = await hub.call(supportApi + '/proposals/' + record.id, publisherKey, record.approved, 'PUT');
            assert.equal(response.status, 200);
            return SupportProposalSchema.parse(response.value);
          },
        });
        async function run(tools: readonly AgentTool[]) {
          turns++;
          const call = (name: string, input: object) => tools.find(tool => tool.name === name)!.call(input);
          const feedback = JSON.stringify(call('read_support_feedback', {}));
          assert.ok(!feedback.includes('alice@example.test') && !feedback.includes('/private-customer-path'));
          if (turns === 1) {
            assert.throws(() => call('ask_support_question', { reportId: randomUUID(), question: 'steps' }));
            call('draft_support_case', { ...text, issueTitle: 'Checkout overwrites selected sidebar preferences',
              issueBody: 'Describe the reproduction and expected behavior.',
              kind: 'bug', priority: 'high', rationale: 'Two reports confirm the behavior', reportIds: [first.id, second.id] });
            call('ask_support_question', { reportId: third.id, question: 'steps' });
          } else if (turns === 2) {
            assert.ok(feedback.includes('I saw the staging banner'));
            call('draft_support_case', { title: 'Clarify staging status', summary: 'Show what a staging warning means.',
              issueTitle: 'Document the staging warning',
              issueBody: 'Document the staging warning.', kind: 'bug', priority: 'normal',
              rationale: 'Submitter provided reproduction steps', reportIds: [third.id] });
          } else {
            const changes = call('read_repository_changes', {}) as { number: number }[];
            assert.deepEqual(changes.map(issue => issue.number), [42]);
            call('review_repository_issue', { issueNumber: 42, priority: 'high', rationale: 'Two reports confirm the impact.' });
            call('draft_repository_template', { kind: 'issue', reason: 'Capture the affected stage.', markdown: '## Affected environment' });
          }
        }
        return async (connected: boolean) => {
          await flow.reconcile();
          if (!connected) return;
          for (const source of flow.sources) {
            for (const batch of await source.prepare()) {
              await run(batch.tools);
              await batch.commit(async () => true);
            }
          }
        };
      };
      await worker()(true);
      assert.equal(writes, 0);
      const reports = await spoke.call<SupportMaintainerReport[]>(queue, owner);
      const original = reports.value.find(item => item.id === first.id)!;
      assert.equal(original.draft?.state, 'review');
      assert.equal(reports.value.find(item => item.id === second.id)?.draft?.id, original.draft?.id);
      const clarifying = (await spoke.call<SupportReport[]>(endpoint, alice)).value.find(item => item.id === third.id)!;
      assert.equal(clarifying.status, 'needs-clarification');
      assert.ok(clarifying.history.at(-1)?.automated);
      await worker()(true);
      assert.equal(turns, 1);
      assert.equal((await spoke.call(endpoint + '/' + third.id + '/reply', alice, { id: randomUUID(), message: 'I saw the staging banner.' })).status, 200);
      await worker()(true);
      assert.equal(turns, 2);

      const stale = await spoke.call(queue + '/' + first.id + '/proposal', owner, {
        ...text, issueBody: 'Stale approval', draftId: randomUUID(), draftRevision: original.draft?.revision,
      }, 'PUT');
      assert.equal(stale.status, 409);

      const approve = await spoke.call<SupportMaintainerReport>(queue + '/' + first.id + '/proposal', owner,
        { ...text, issueTitle: 'Checkout overwrites selected sidebar preferences', issueBody: 'Approved issue reproduction and acceptance criteria.',
          draftId: original.draft?.id, draftRevision: original.draft?.revision }, 'PUT');
      assert.equal(approve.status, 200);
      assert.equal(approve.value.draft?.state, 'approved');
      assert.equal(writes, 0, 'approval is a database write, not a provider request');
      await worker()(false);
      assert.equal(writes, 1);
      assert.equal((await hub.call<SupportProposal[]>(supportApi + '/proposals')).value.length, 0);
      await worker()(false);
      assert.equal(writes, 1);
      const projected = (await hub.call<SupportProposal[]>(supportApi + '/proposals')).value;
      assert.equal(projected.length, 1);
      assert.deepEqual({ title: projected[0]?.title, summary: projected[0]?.summary }, text);
      const complete = (await spoke.call<SupportMaintainerReport[]>(queue, owner)).value;
      for (const id of [first.id, second.id]) {
        const linked = complete.find(item => item.id === id)!;
        assert.equal(linked.proposalId, projected[0]?.id);
        assert.equal(linked.issueNumber, 42);
      }
      await worker()(true);
      await worker()(true);
      assert.equal(turns, 3, 'repository-only changes are triaged once');
      const status = await spoke.call<{ repositoryReviews: { issueNumber: number }[]; templateDrafts: { kind: string }[] }>(
        '/api/v1/teams/' + teamId + '/support/agent', owner);
      assert.equal(status.value.repositoryReviews[0]?.issueNumber, 42);
      assert.equal(status.value.templateDrafts[0]?.kind, 'issue');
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

      const editions = queue.replace(/reports$/, 'proposals/') + publish.value.proposalId + '/editions';
      const relay = supportApi + '/proposals/' + publish.value.proposalId + '/editions';
      const firstEdition = {
        ...published, id: randomUUID(), expectedRevision: 0, changeNote: 'Initial reviewed document.',
        document: '## Problem\nThe current explanation is easy to miss.\n## Proposed outcome\nShow it beside the step.\n## Acceptance criteria\nThe help is visible at compact width.',
      };
      assert.equal((await hub.call(relay, buyer, firstEdition, 'PUT')).status, 401);
      assert.equal((await spoke.call(editions, member, firstEdition, 'PUT')).status, 403);
      assert.equal((await spoke.call(editions, owner, { ...firstEdition, document: 'Draft only.' }, 'PUT')).status, 400);
      const initial = await spoke.call(editions, owner, firstEdition, 'PUT');
      assert.equal(initial.status, 200, JSON.stringify(initial.value));
      assert.deepEqual(await spoke.call(editions, owner, firstEdition, 'PUT'), initial);
      assert.equal((await spoke.call(editions, owner, { ...firstEdition, title: 'Different reviewed title' }, 'PUT')).status, 409);
      const secondEdition = { ...firstEdition, id: randomUUID(), expectedRevision: 1, title: 'Clarify setup instructions' };
      assert.equal((await spoke.call(editions, owner, secondEdition, 'PUT')).status, 200);
      assert.deepEqual((await hub.ctx.store.listPublicProposalEditions(config.id, publish.value.proposalId!))
        .map(({ id, revision }) => [id, revision]), [[secondEdition.id, 2], [firstEdition.id, 1]]);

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
  assert.equal(supportConfigFromEnv({}, gatewayProfile('hub')), undefined);
  const project = { ...config, hubApiOrigin: site.hub };
  const env = { PLATFOLIO_SUPPORT_PROJECT: JSON.stringify(project), PLATFOLIO_SUPPORT_PUBLISHER: publisherDigest };
  assert.equal(supportConfigFromEnv(env, gatewayProfile('hub'))?.id, config.id);
  assert.throws(() => supportConfigFromEnv(env, gatewayProfile('private')), /scoped publisher credential/);
  assert.throws(() => supportIssuesFromEnv({ PLATFOLIO_SUPPORT_GITHUB: '{}' }, supportConfigFromEnv(env, gatewayProfile('hub'))), /publisher spoke/);
  assert.throws(() => supportConfigFromEnv({ ...env, PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({
    ...project, hubApiOrigin: 'https://hub.example.test/another-path', }) }, gatewayProfile('hub')), /approved origins/);
});

for (const driver of ['memory', 'postgres'] as const) {
  test(`monthly proposal voting and private review use the same published ranking (${driver})`,
    { skip: driver === 'postgres' && !dbUrl }, async t => {
      let today = '2027-01-05T12:00:00.000Z';
      const clock = () => new Date(today);
      const cycleStart = '2027-01-01T00:00:00.000Z';
      const cycleEnd = '2027-02-01T00:00:00.000Z';
      const hub = await serve(t, { ...config, role: 'hub', hubApiOrigin: site.hub, publisherDigest }, driver, clock);
      let hubAcceptsReview = false;
      const spoke = await serve(t, { ...config, role: 'private', hubApiOrigin: hub.base, publisherKey }, driver, clock, undefined,
        async (url, init) => !hubAcceptsReview && init?.method === 'PUT' && String(url).endsWith('/status')
          ? new Response(null, { status: 503 }) : fetch(url, init));
      const firstId = randomUUID();
      const secondId = randomUUID();
      for (const [id, title] of [[firstId, 'Improve feedback navigation'], [secondId, 'Show deployment notes']]) {
        assert.equal((await hub.call(supportApi + '/proposals/' + id, publisherKey, { title, summary: title }, 'PUT')).status, 200);
      }
      assert.equal((await hub.call(supportApi + '/votes')).status, 401);
      const votePath = supportApi + '/votes';
      const alice = hub.user('alice');
      const bob = hub.user('bob');
      const vote = (id: string, credits = 1) => ({ proposalId: id, credits });
      const ballot = (revision: number, ...allocations: ReturnType<typeof vote>[]) => ({ cycleStart, revision, allocations });
      const rank = () => hub.call<ProposalRanking>(supportApi + '/ranking');
      assert.equal((await hub.call(votePath, alice, ballot(0, vote(firstId), vote(firstId)), 'PUT')).status, 400);
      assert.equal((await hub.call(votePath, alice, ballot(0, vote(firstId, 2)), 'PUT')).status, 409);
      const concurrent = await Promise.all([firstId, secondId].map(id => hub.call<ProposalBallot>(votePath, alice, ballot(0, vote(id)), 'PUT')));
      assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409]);
      const personal = (await hub.call<ProposalBallot>(votePath, alice)).value;
      const winning = personal.allocations[0]!.proposalId;
      assert.equal((await hub.call(votePath, alice, ballot(0, vote(winning)), 'PUT')).status, 200);
      assert.equal((await hub.call(votePath, alice, ballot(1, vote(firstId)), 'PUT')).status, 200);
      assert.equal((await hub.call(votePath, bob, ballot(0, vote(firstId)), 'PUT')).status, 200);
      assert.deepEqual((await rank()).value.proposals.map(row => [row.id, row.credits, row.supporters]), [[firstId, 2, 2], [secondId, 0, 0]]);

      const payingTeam = await hub.team('sponsor', 'alice');
      const teamVote = '/api/v1/teams/' + payingTeam + '/support/votes';
      assert.equal((await hub.call(teamVote, bob)).status, 404);
      assert.equal((await hub.call(teamVote, alice, ballot(0, vote(secondId, 4)), 'PUT')).status, 409);

      const price = { stripePriceId: 'price_fixture', plan: { id: 'fixture', title: 'Fixture',
        amountMinor: 100, currency: 'USD' as const, monthlyCredits: 6 } };
      const period: DevelopmentPeriod = { subscriptionId: randomUUID(), scope: 'sandbox:fixture', invoiceRef: 'in_fixture', cycleStart,
        cycleEnd, payment: 'paid', price };
      await hub.ctx.store.recordDevelopmentSubscription({ id: period.subscriptionId, projectId: config.id, teamId: payingTeam,
        scope: period.scope, createdAt: today, startsAt: today, status: 'active', renews: true, next: price });
      await hub.ctx.store.recordDevelopmentPeriod(period);
      const reservation = { id: randomUUID(), credits: 2, state: 'active' as const };
      assert.ok((await hub.ctx.store.putDevelopmentAllocation(payingTeam, config.id, today, reservation)).ok);
      assert.equal((await hub.call(teamVote, alice, ballot(0, vote(secondId, 5)), 'PUT')).status, 409);
      const paid = await hub.call<ProposalBallot>(teamVote, alice, ballot(0, vote(secondId, 4)), 'PUT');
      assert.equal(paid.status, 200);
      assert.equal(paid.value.available, 0);
      assert.equal(await hub.ctx.store.getDevelopmentAllocatedCredits(period.scope, period.invoiceRef), 6);
      assert.ok(!(await hub.ctx.store.putDevelopmentAllocation(payingTeam, config.id, today, { ...reservation, credits: 3 })).ok);
      assert.equal((await hub.call(teamVote, alice, ballot(1, vote(secondId, 3), vote(firstId)), 'PUT')).status, 200);

      const owner = spoke.user('maintainer');
      const localTeam = await spoke.team(config.team, 'maintainer');
      const member = await spoke.ctx.store.resolvePerson({ issuer: spoke.identity.issuer, subject: 'member' });
      assert.ok(member.ok);
      assert.ok((await spoke.ctx.store.putTeamMember({ teamId: localTeam, personId: member.value.person.id, role: 'member' })).ok);
      const reviewQueue = '/api/v1/teams/' + localTeam + '/support/reviews';
      assert.equal((await spoke.call(reviewQueue, spoke.user('member'))).status, 403);
      assert.equal((await spoke.call(reviewQueue, alice)).status, 401);
      const queue = await spoke.call<ProposalReviewQueue>(reviewQueue, owner);
      // Equal credits put the proposal with three distinct supporters ahead of the sponsored proposal.
      assert.deepEqual(queue.value.proposals.map(row => [row.id, row.credits, row.supporters]), [[firstId, 3, 3], [secondId, 3, 1]]);
      const review = { revision: 0, decision: 'changes-requested', feasibility: 'internal feasibility fixture',
        cost: 'private estimate', risk: 'private risk', scope: 'private scope', explanation: 'Needs a narrower rollout.',
        snapshot: { cycleStart, credits: 3, supporters: 1, rank: 2 } };
      const reviewPath = reviewQueue + '/' + secondId;
      assert.equal((await spoke.call(reviewPath, spoke.user('member'), review, 'PUT')).status, 403);
      assert.equal((await spoke.call(reviewPath, owner, { ...review, snapshot: { ...review.snapshot, rank: 1 } }, 'PUT')).status, 409);
      const saved = await spoke.call<ProposalReviewQueue>(reviewPath, owner, review, 'PUT');
      assert.equal(saved.status, 200);
      assert.equal(saved.value.proposals[1]?.localReview?.feasibility, review.feasibility);
      assert.equal((await rank()).value.proposals[1]?.reviewStatus, undefined);
      hubAcceptsReview = true;
      assert.equal((await spoke.call(reviewPath + '/sync', owner, undefined, 'POST')).status, 200);
      assert.equal((await spoke.call(reviewPath, owner, review, 'PUT')).status, 200);
      const projected = (await rank()).value.proposals[1]!;
      assert.deepEqual(projected.reviewStatus, { revision: 1, decision: review.decision, explanation: review.explanation });
      assert.ok(!JSON.stringify(projected).includes('private estimate'));
      const statusPath = supportApi + '/proposals/' + secondId + '/status';
      assert.equal((await hub.call(statusPath, alice, { revision: 2, decision: 'accepted' }, 'PUT')).status, 401);
      assert.equal((await hub.call(statusPath, publisherKey, { revision: 3, decision: 'accepted' }, 'PUT')).status, 409);
      assert.equal((await hub.call(statusPath, publisherKey, { revision: 2, decision: 'accepted', cost: 'prohibited' }, 'PUT')).status, 400);
      assert.equal((await hub.call(statusPath, publisherKey, { revision: 2, decision: 'accepted' }, 'PUT')).status, 200);
      assert.equal((await hub.call(statusPath, publisherKey, { revision: 1, decision: 'deferred' }, 'PUT')).status, 409);
      assert.equal((await hub.call(votePath, hub.user('third'), ballot(0, vote(secondId)), 'PUT')).status, 409);

      await hub.ctx.store.recordDevelopmentPeriod({ ...period, payment: 'refunded' });
      assert.equal((await hub.call<ProposalBallot>(teamVote, alice)).value.capacity, 0);
      assert.deepEqual((await rank()).value.proposals.map(row => row.credits), [2, 0]);
      today = cycleEnd;
      assert.equal((await hub.call(votePath, bob, ballot(1, vote(firstId)), 'PUT')).status, 409);
      const next = (await hub.call<ProposalBallot>(votePath, bob)).value;
      assert.deepEqual([next.capacity, next.available, next.allocations.length], [1, 1, 0]);
      assert.deepEqual((await rank()).value.proposals.map(row => row.credits), [0, 0]);
    });
}

for (const driver of ['memory', 'postgres'] as const) {
  test('feedback credits and private delivery history drive deduplicated notifications (' + driver + ')',
    { skip: driver === 'postgres' && !dbUrl }, async t => {
      let at = '2027-01-05T12:00:00.000Z';
      const clock = () => new Date(at);
      const hub = await serve(t, { ...config, role: 'hub', hubApiOrigin: site.hub, publisherDigest, rehearsal: true },
        driver, clock, undefined, undefined, true);
      const spoke = await serve(t, { ...config, role: 'private', hubApiOrigin: hub.base, publisherKey, rehearsal: true },
        driver, clock, undefined, undefined, true);
      const hubReader = hub.user('reader');
      const spokeOwner = spoke.user('owner');
      const teamId = await spoke.team(config.team, 'owner');
      const reviewRoot = '/api/v1/teams/' + teamId + '/support/reviews';
      const reportRoot = '/api/v1/teams/' + teamId + '/support/reports';

      async function until(check: () => Promise<boolean>) {
        const timeout = Date.now() + 21_000;
        while (!await check()) {
          assert.ok(Date.now() < timeout, 'The background reconciliation did not finish');
          await pause(200);
        }
      }

      async function feedback(authority: typeof hub, token: string, origin: string, description: string) {
        const issued = await authority.call<{ code: string }>(supportApi + '/handoffs', token, { origin });
        assert.equal(issued.status, 200);
        const exchange = await spoke.call<{ sessionCredential: string }>(supportApi + '/session', issued.value.code,
          { origin, issuer: authority === hub ? 'hub' : 'private' });
        assert.equal(exchange.status, 200);
        const session = exchange.value.sessionCredential;
        const id = randomUUID();
        const submitted = await spoke.call(supportApi + '/reports', session, {
          id, type: 'idea', message: description, path: '/private-feedback-source', attachments: [],
        });
        assert.equal(submitted.status, 200);
        return { id, session, credits: supportApi + '/reports/' + id + '/credits' };
      }

      const setAccountEmail = async (subject: string, email: boolean) => {
        const person = await hub.ctx.store.resolvePerson({ issuer: hub.identity.issuer, subject });
        assert.ok(person.ok);
        const personId = person.value.person.id;
        const { revision } = await hub.ctx.store.personalNotifications.read(personId);
        const saved = await hub.ctx.store.personalNotifications.change(notificationRequest(
          personId, randomUUID(), { action: 'preference', email, revision: notificationRevision(revision) }, randomUUID(), at));
        assert.equal(saved.kind, 'preference');
        return personId;
      };
      const readerId = await setAccountEmail('reader', true);
      assert.equal((await spoke.call('/api/v1/me/notification-email', spokeOwner, { enabled: true }, 'PUT')).status, 200);
      const source = await feedback(hub, hubReader, site.hub, 'Private details from the hub reporter');
      const retired = await feedback(hub, hub.user('other'), site.hub, 'A locally resolved report');
      const local = await feedback(spoke, spokeOwner, site.private, 'Separate spoke account with its own mailbox');
      const optedOutReporter = hub.user('opted-out-reporter');
      assert.equal((await hub.call('/api/v1/me/notification-email', optedOutReporter, { enabled: true }, 'PUT')).status, 200);
      await setAccountEmail('opted-out-reporter', false);
      const optedOut = await feedback(hub, optedOutReporter, site.hub, 'Account email is explicitly off');
      assert.equal((await spoke.call(source.credits, retired.session)).status, 404);
      assert.equal((await spoke.call(retired.credits, retired.session, { credits: 1 }, 'PUT')).status, 200);
      assert.equal((await spoke.call(reportRoot + '/' + retired.id + '/review', spokeOwner, {
        id: randomUUID(), status: 'closed',
      })).status, 200);

      assert.equal((await spoke.call(source.credits, source.session, { credits: 1 }, 'PUT')).status, 200);
      const reserved = await spoke.call<{ state: string }>(source.credits, source.session);
      assert.equal(reserved.value.state, 'reserved');
      assert.equal((await hub.call<ProposalBallot>(supportApi + '/votes', hubReader)).value.available, 0);
      assert.equal((await spoke.call(source.credits, source.session, { credits: 1 }, 'PUT')).status, 200);
      const published = await spoke.call<SupportMaintainerReport>(reportRoot + '/' + source.id + '/proposal', spokeOwner,
        { title: 'Synthetic delivery proposal', summary: 'A public summary.' }, 'PUT');
      assert.equal(published.status, 200);
      const id = published.value.proposalId!;
      for (const report of [local, optedOut]) {
        const record = await spoke.ctx.store.getSupportReport(config.id, report.id);
        assert.ok(record);
        assert.equal(await spoke.ctx.store.saveSupportReport({ ...record, revision: 1, published: true, status: 'proposed', proposalRef: id }, 0), true);
      }
      await until(async () => {
        const result = await spoke.call<{ state: string }>(source.credits, source.session);
        const returned = await spoke.call<{ state: string }>(retired.credits, retired.session);
        return result.value.state === 'converted' && returned.value.state === 'released';
      });
      const rank = await hub.call<ProposalRanking>(supportApi + '/ranking');
      assert.equal(rank.value.proposals[0]?.feedbackCredits, 1);
      assert.equal(rank.value.proposals[0]?.credits, 1);
      assert.equal(rank.value.proposals[0]?.supporters, 1);
      assert.equal((await hub.call(supportApi + '/votes', hubReader, {
        cycleStart: rank.value.cycleStart, revision: 0, allocations: [{ proposalId: id, credits: 1 }],
      }, 'PUT')).status, 409);
      assert.equal((await spoke.call(reviewRoot + '/' + id, spokeOwner, {
        decision: 'accepted', revision: 0, feasibility: 'Private feasibility', cost: 'Private cost',
        risk: 'Private risk', scope: 'Private scope',
        snapshot: { cycleStart: rank.value.cycleStart, credits: 1, supporters: 1, rank: 1 },
      }, 'PUT')).status, 200);
      const delivery = reviewRoot + '/' + id + '/delivery';
      assert.equal((await spoke.call(delivery, spoke.user('unrelated'))).status, 404);
      const put = (request: Record<string, unknown>) => spoke.call(delivery, spokeOwner, request, 'PUT');
      const started = { id: randomUUID(), revision: 0, action: 'start', pullRequest: 72 };
      assert.equal((await put(started)).status, 200);
      assert.equal((await put(started)).status, 200);
      const candidate = {
        commit: 'a'.repeat(40), digest: 'sha256:' + 'b'.repeat(64), checks: 'https://ci.example.test/run/1', summary: 'Private candidate details',
      };
      assert.equal((await put({ id: randomUUID(), revision: 1, action: 'stage', candidate })).status, 200);
      assert.equal((await put({ id: randomUUID(), revision: 2, action: 'request-changes', reason: 'Private candidate change' })).status, 200);
      assert.equal((await put({ id: randomUUID(), revision: 3, action: 'approve' })).status, 409);
      const fixed = { ...candidate, commit: 'c'.repeat(40), checks: 'https://ci.example.test/run/2' };
      assert.equal((await put({ id: randomUUID(), revision: 3, action: 'stage', candidate: fixed })).status, 200);
      assert.equal((await put({ id: randomUUID(), revision: 4, action: 'approve' })).status, 200);
      await until(async () => (await hub.ctx.email.listMessages('reader@example.test')).some(message => message.subject.includes('Work started')));
      assert.equal((await hub.ctx.email.listMessages()).filter(message => message.subject.includes('delivered')).length, 0);
      at = '2027-02-05T12:00:00.000Z';
      const release = { kind: 'rehearsal' as const, version: '0.9.0-rc.1', notesUrl: 'https://releases.example.test/0.9.0-rc.1',
        commit: fixed.commit, digest: fixed.digest, evidenceUrl: 'https://ci.example.test/run/3' };
      assert.equal((await put({ id: randomUUID(), revision: 5, action: 'publish', release: { ...release, digest: 'sha256:' + 'e'.repeat(64) } })).status, 409);
      const publication = { id: randomUUID(), revision: 5, action: 'publish', release };
      assert.equal((await put(publication)).status, 200);
      assert.equal((await put(publication)).status, 200);
      await until(async () => (await hub.ctx.email.listMessages('reader@example.test')).some(message => message.subject.includes('Proposal delivered')) &&
        (await spoke.ctx.email.listMessages('owner@example.test')).some(message => message.subject.includes('Proposal delivered')));
      assert.equal((await hub.ctx.email.listMessages()).filter(message => message.subject.includes('Proposal delivered')).length, 1);
      assert.equal((await spoke.ctx.email.listMessages()).filter(message => message.subject.includes('Proposal delivered')).length, 1);
      assert.deepEqual(await hub.ctx.email.listMessages('opted-out-reporter@example.test'), []);
      const publicNow = await hub.call<ProposalRanking>(supportApi + '/ranking');
      assert.equal(publicNow.value.proposals[0]?.milestone?.release?.version, release.version);
      assert.equal(publicNow.value.proposals[0]?.credits, 0);
      assert.doesNotMatch(JSON.stringify(publicNow.value), /Private candidate|Private feasibility|evidenceUrl|pullRequest|private-feedback-source/);

      const noticeId = randomUUID();
      await hub.ctx.store.queueProposalNotice({ id: noticeId, personId: readerId, proposalId: id,
        milestone: { id: noticeId, at, state: 'delivered', release: { kind: release.kind, version: release.version, notesUrl: release.notesUrl } },
        link: site.hub + '/proposals/' + id });
      let lookups = 0;
      await deliverProposalNotices(hub.ctx, { issuer: hub.identity.issuer, async verifiedPrimary(subject) {
        assert.equal(subject, 'reader');
        lookups++;
        await setAccountEmail('reader', false);
        return 'reader@example.test';
      } }, clock());
      assert.equal(lookups, 1);
      assert.equal((await hub.ctx.email.listMessages('reader@example.test')).filter(message => message.subject.includes('Proposal delivered')).length, 1);
    });
}
