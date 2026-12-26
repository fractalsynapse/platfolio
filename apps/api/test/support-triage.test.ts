import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('the publisher gateway returns the severity-first queue and owner-only idempotent replies', { skip: !database }, async (t) => {
  const issuer = createIdentityFixture();
  const schema = 'triage_gateway_' + randomUUID().replaceAll('-', '');
  const projectId = 'platfolio';
  const site = 'https://spoke.example.test';
  const hub = 'https://hub.example.test';
  const external = 'https://starter.example.test';
  const env = {
    PLATFOLIO_DEPLOY_PROFILE: 'spoke',
    PLATFOLIO_INSTALLATION_ID: 'publisher-fixture',
    PLATFOLIO_SITE_ORIGIN: site,
    PLATFOLIO_API_ORIGIN: 'https://api.spoke.example.test',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs',
    PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({ id: projectId, title: 'Platfolio', team: 'publisher-fixture',
      intakeOrigin: site, hubOrigin: hub, hubApiOrigin: hub, allowedOrigins: [site, hub, external] }),
    PLATFOLIO_SUPPORT_PUBLISHER: randomBytes(32).toString('base64url'),
    PLATFOLIO_DB_URL: database,
    PLATFOLIO_DB_SCHEMA: schema,
    PLATFOLIO_DB_MIGRATE: 'true',
    HOST: '127.0.0.1',
    PORT: '0',
  };
  const previousSchema = process.env.PLATFOLIO_DB_SCHEMA;
  const previousMigrate = process.env.PLATFOLIO_DB_MIGRATE;
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  let app: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => {
    await app?.stop();
    if (previousSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
    else process.env.PLATFOLIO_DB_SCHEMA = previousSchema;
    if (previousMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
    else process.env.PLATFOLIO_DB_MIGRATE = previousMigrate;
    await dropSchema(database!, schema);
  });
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [issuer.jwk] });
  app = await boot(config, keys, [productGateway(config, env, keys)]);
  const store = app.ctx.store;
  const publisher = await store.createTeam({ name: 'publisher-fixture' });
  const unrelated = await store.createTeam({ name: 'unrelated-fixture' });
  assert.ok(publisher.ok && unrelated.ok);
  const teamId = publisher.value.id;
  for (const [subject, target, role] of [
    ['owner', teamId, 'owner'], ['member', teamId, 'member'], ['unrelated', unrelated.value.id, 'owner'],
  ] as const) {
    const actor = await store.resolvePerson({ issuer: issuer.issuer, subject });
    assert.ok(actor.ok);
    assert.ok((await store.putTeamMember({ teamId: target, personId: actor.value.person.id, role })).ok);
  }
  const now = Date.now();
  const [high, boosted, ordinary, waiting] = await Promise.all([
    ['high', 'received', 3, false], ['normal', 'received', 2, true],
    ['normal', 'received', 4, false], ['critical', 'needs-clarification', 5, false],
  ].map(async ([severity, status, age, funded]) => {
    const id = randomUUID();
    const submittedAt = new Date(now - Number(age) * 60_000).toISOString();
    assert.ok(await store.saveSupportReport({
      id, projectId, severity: severity as 'high' | 'critical' | 'normal', type: 'issue',
      status: status as 'received' | 'needs-clarification', submittedAt, site, path: '/dashboard',
      reporter: 'opaque-reporter-not-for-clients', message: 'Feedback from the private spoke', attachments: [],
      history: [{ id: randomUUID(), by: 'submitter', at: submittedAt, status: 'received' }],
      proposalRef: randomUUID(), revision: 0,
      ...(funded ? { verifiedPriority: { credits: 50, validUntil: new Date(now + 60_000).toISOString() } } : {}),
    }, null));
    return id;
  }));
  const api = createProductClient({ baseUrl: 'http://127.0.0.1:' + app.address.port + '/api/v2' });
  const token = (subject: string) => ({ Authorization: 'Bearer ' + signToken(issuer, { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }) });
  const path = { teamId, projectId };
  const read = (subject: string) => api.GET('/teams/{teamId}/support/projects/{projectId}/reports', {
    headers: token(subject), params: { path },
  });
  const owner = await read('owner');
  assert.equal(owner.response.status, 200, JSON.stringify(owner.error));
  assert.deepEqual(owner.data?.items.map(item => item.report.id), [high, boosted, ordinary, waiting]);
  assert.equal(owner.data?.items[1]?.priority?.reason, 'team_boost');
  assert.equal(owner.data?.items[3]?.priority, undefined);
  assert.equal(JSON.stringify(owner.data).includes('opaque-reporter'), false);
  assert.equal((await read('member')).response.status, 404);
  assert.equal((await read('unrelated')).response.status, 404);
  const send = (message: string) => api.POST('/teams/{teamId}/support/projects/{projectId}/reports/{reportId}/messages', {
    headers: token('owner'), params: { path: { ...path, reportId: boosted! }, header: { 'Idempotency-Key': 'reviewed-message-fixture' } },
    body: { kind: 'clarification', message },
  });
  const response = await send('Which view was open?');
  assert.equal(response.response.status, 201, JSON.stringify(response.error));
  assert.deepEqual((await send('Which view was open?')).data, response.data);
  assert.equal((await send('Another message')).response.status, 409);
  assert.equal((await read('owner')).data?.items.find(item => item.report.id === boosted)?.report.status, 'clarification_needed');

  const drafts = '/teams/{teamId}/support/projects/{projectId}/proposals/drafts';
  const write = { title: 'Maintain the feedback dock', problem: 'Opening feedback disrupts the workspace',
    outcome: 'Preserve the page state', evidenceIds: [], feedbackIds: [ordinary!] };
  const draftRequest = { headers: token('owner'), params: { path, header: { 'Idempotency-Key': randomUUID() } }, body: write };
  assert.equal((await api.POST(drafts, { ...draftRequest, headers: token('member') })).response.status, 404);
  const draft = await api.POST(drafts, draftRequest);
  assert.equal(draft.response.status, 201, JSON.stringify(draft.error));
  assert.deepEqual((await api.POST(drafts, draftRequest)).data, draft.data);
  const draftPath = { ...path, draftId: draft.data!.id };
  const detail = await api.GET('/teams/{teamId}/support/projects/{projectId}/proposals/drafts/{draftId}', {
    headers: token('owner'), params: { path: draftPath },
  });
  assert.ok(detail.response.headers.get('ETag'));
  assert.equal((await api.PUT('/teams/{teamId}/support/projects/{projectId}/proposals/drafts/{draftId}', {
    headers: token('owner'), params: { path: draftPath, header: { 'Idempotency-Key': randomUUID(), 'If-Match': '"stale"' } }, body: write,
  })).response.status, 412);
  const plan = await api.POST('/teams/{teamId}/support/projects/{projectId}/proposal-decision-plans', {
    headers: token('owner'), params: { path, header: { 'Idempotency-Key': randomUUID() } },
    body: { draftId: draft.data!.id, revision: draft.data!.revision!, disposition: 'approve_local' },
  });
  assert.equal(plan.response.status, 201, JSON.stringify(plan.error));
  const { id: planId, digest } = plan.data!;
  const reviewParams = { path: { planId }, header: { 'Idempotency-Key': randomUUID() } };
  const approved = await api.POST('/plans/{planId}/approvals', { headers: token('owner'), params: reviewParams, body: { digest } });
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  const apply = await api.POST('/plans/{planId}/applications', { headers: token('owner'), params: reviewParams,
    body: { digest, approvalId: approved.data!.id } });
  assert.equal(apply.response.status, 202, JSON.stringify(apply.error));
  assert.equal((await api.GET(drafts, { headers: token('owner'), params: { path } })).data?.items[0]?.status, 'approved_local');
  assert.equal((await store.getSupportReport(projectId, ordinary!))?.published, undefined);

  const ingress = 'http://127.0.0.1:' + app.address.port + '/api/v1/support/';
  const project = await fetch(ingress + 'project');
  assert.equal(project.status, 200);
  const frameNonce = randomUUID();
  const issue = await fetch(ingress + 'handoffs', { method: 'POST', headers: {
    ...token('owner'), 'Content-Type': 'application/json',
  }, body: JSON.stringify({ origin: site, frameNonce }) });
  assert.equal(issue.status, 200, await issue.clone().text());
  const { code } = await issue.json() as { code: string };
  const exchange = (nonce: string) => fetch(ingress + 'session', { method: 'POST', headers: {
    Authorization: 'Bearer ' + code, 'Content-Type': 'application/json',
  }, body: JSON.stringify({ origin: site, issuer: 'private', frameNonce: nonce }) });
  assert.equal((await exchange(randomUUID())).status, 401);
  assert.equal((await exchange(frameNonce)).status, 200);
  assert.equal((await exchange(frameNonce)).status, 401);

  const embedPath = '/teams/{teamId}/support/projects/{projectId}/embed';
  const embed = await api.GET(embedPath, { headers: token('owner'), params: { path } });
  assert.equal(embed.response.status, 200, JSON.stringify(embed.error));
  assert.ok(embed.data?.allowedOrigins.includes(external));
  const updateEmbed = (origins: string[], revision: number) => api.PUT(embedPath, { headers: token('owner'),
    params: { path, header: { 'Idempotency-Key': randomUUID() } }, body: { allowedOrigins: origins, registrationRequired: true, revision },
  });
  assert.equal((await updateEmbed(['https://unapproved.example.test'], 0)).response.status, 422);
  assert.deepEqual((await updateEmbed([], 0)).data?.allowedOrigins, [hub, site]);
  assert.equal((await updateEmbed([external], 0)).response.status, 409);
  assert.ok((await updateEmbed([external], 1)).data?.allowedOrigins.includes(external));

  const startHandoff = await api.POST('/support/projects/{projectId}/embed/handoffs', {
    headers: token('owner'), params: { path: { projectId }, header: { 'Idempotency-Key': randomUUID() } },
    body: { projectId, frameNonce, origin: site },
  });
  assert.equal(startHandoff.response.status, 200, JSON.stringify(startHandoff.error));
  const redeem = (nonce: string) => api.POST('/support/projects/{projectId}/session', {
    params: { path: { projectId }, header: { 'Idempotency-Key': randomUUID() } },
    body: { handoff: startHandoff.data!.code, frameNonce: nonce, origin: site, issuer: 'private' },
  });
  assert.equal((await redeem(randomUUID())).response.status, 401);
  assert.equal((await redeem(frameNonce)).response.status, 200);
  assert.equal((await redeem(frameNonce)).response.status, 401);

  // Reuse staged files across a lost report response without admitting another reporter.
  async function reporter(alias: string, origin: string) {
    const code = randomBytes(32).toString('base64url');
    const at = new Date();
    await store.saveSupportGrant({ projectId, reporter: alias, origin, purpose: 'session',
      digest: createHash('sha256').update(code).digest('hex'), expiresAt: new Date(at.getTime() + 60_000).toISOString() }, at.toISOString());
    return { Authorization: 'Bearer ' + code };
  }
  const reporterToken = await reporter('reporter-fixture', site);
  const otherReporter = await reporter('unrelated-reporter', site);
  const otherOrigin = await reporter('reporter-fixture', hub);
  const upload = (text: string, key: string) => {
    const body = new FormData();
    body.append('file', new Blob([text], { type: 'text/plain' }), 'report.txt');
    return fetch('http://127.0.0.1:' + app!.address.port + '/api/v2/support/projects/' + projectId + '/attachments',
      { method: 'POST', headers: { ...reporterToken, 'Idempotency-Key': key }, body });
  };
  const fileKey = randomUUID();
  const staged = await upload('Private report attachment', fileKey);
  assert.equal(staged.status, 201, await staged.clone().text());
  const file = await staged.json() as { id: string };
  assert.deepEqual(await (await upload('Private report attachment', fileKey)).json(), file);
  assert.equal((await upload('Different bytes', fileKey)).status, 409);
  const reportKey = randomUUID();
  const submit = (headers = reporterToken, origin = site, key = reportKey) => api.POST('/support/projects/{projectId}/reports', {
    headers, params: { path: { projectId }, header: { 'Idempotency-Key': key } },
    body: { kind: 'issue', message: 'Proof attached', context: { origin, path: '/dashboard' }, attachmentIds: [file.id] },
  });
  assert.equal((await submit(otherReporter)).response.status, 404);
  assert.equal((await submit(otherOrigin, hub)).response.status, 404);
  const submission = await submit();
  assert.equal(submission.response.status, 201, JSON.stringify(submission.error));
  assert.equal(submission.data?.attachments?.[0]?.id, file.id);
  assert.deepEqual((await submit()).data, submission.data);
  assert.equal((await submit(reporterToken, site, randomUUID())).response.status, 404);
  const coordinates = { projectId, reportId: submission.data!.id, attachmentId: file.id };
  const reporterDownload = (headers: { Authorization: string }) => fetch(
    'http://127.0.0.1:' + app!.address.port + '/api/v2/support/projects/' + projectId +
      '/reports/' + coordinates.reportId + '/attachments/' + coordinates.attachmentId, { headers });
  assert.equal(await (await reporterDownload(reporterToken)).text(), 'Private report attachment');
  assert.equal((await reporterDownload(otherReporter)).status, 404);
  const readEvidence = (subject: string) => fetch(
    'http://127.0.0.1:' + app!.address.port + '/api/v2/teams/' + teamId + '/support/projects/' + projectId +
      '/reports/' + coordinates.reportId + '/attachments/' + coordinates.attachmentId, { headers: token(subject) });
  assert.equal((await readEvidence('member')).status, 404);
  assert.equal(await (await readEvidence('owner')).text(), 'Private report attachment');
});
