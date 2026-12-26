import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { applyMigrations, developmentUnitPrice, dropSchema, PostgresStore, supportCreditDigest } from '../src/index.ts';
import { teamPriorityETag } from '../src/team-priority.ts';

const connectionString = process.env.PLATFOLIO_DB_URL;

test('admitted teams atomically spend a free UTC allowance and retain their shortlist across months', { skip: !connectionString }, async t => {
  const schema = 'priority_ballot_' + randomUUID().replaceAll('-', '');
  const db = { connectionString: connectionString!, schema };
  const store = new PostgresStore(db);
  const pool = new Pool({ connectionString });
  t.after(async () => {
    await store.close();
    await pool.end();
    await dropSchema(db.connectionString, schema);
  });
  const baseline = await mkdtemp(join(tmpdir(), 'platfolio-priority-baseline-'));
  t.after(() => rm(baseline, { recursive: true, force: true }));
  const shipped = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));
  const migrationFiles = (await readdir(shipped)).filter(name => /^\d{3}_.*\.sql$/.test(name)).sort();
  const expected = migrationFiles.map(name => Number(name.slice(0, 3)));
  const legacyFiles = migrationFiles.slice(0, 84);
  await Promise.all(legacyFiles.map(name => copyFile(join(shipped, name), join(baseline, name))));
  assert.equal((await applyMigrations({ ...db, dir: baseline })).applied.at(-1)?.version, 84);

  const scope = { projectId: 'project-fixture', teamId: 'team-fixture', personId: 'owner-fixture', now: '2026-12-20T11:00:00Z' };
  const proposalId = randomUUID();
  const publishedAt = '2026-11-01T00:00:00.000Z';
  await store.saveSupportProposal(scope.projectId, { id: proposalId, status: 'proposed', title: 'Proposal', summary: 'Reviewed summary', publishedAt });
  const legacy = { kind: 'person' as const, id: scope.personId };
  await pool.query(`INSERT INTO "${schema}".proposal_ballots
    (project_id,actor_kind,actor_id,cycle_start,revision,allocations,credits)
    VALUES ($1,'person',$2,$3,1,$4,1)`, [scope.projectId, scope.personId, publishedAt, JSON.stringify([{ proposalId, credits: 1 }])]);

  // A transaction that fails during an upgrade leaves the shipped prefix and its data intact.
  await writeFile(join(baseline, '085_team_priority_ballots.sql'), 'CREATE TABLE priority_credit_programs(id text); SELECT 1 / 0;');
  await assert.rejects(applyMigrations({ ...db, dir: baseline }), /division by zero/);
  assert.deepEqual((await applyMigrations(db)).applied.map(row => row.version), expected.slice(84));
  assert.deepEqual((await applyMigrations(db)).applied, []);

  await pool.query(`INSERT INTO "${schema}".persons (id) VALUES ($1), ($2)`, [scope.personId, 'member-fixture']);
  await pool.query(`INSERT INTO "${schema}".teams (id,name) VALUES ($1,$1)`, [scope.teamId]);
  await pool.query(`INSERT INTO "${schema}".team_members (team_id,person_id,role) VALUES ($1,$2,'owner'),($1,$3,'member')`,
    [scope.teamId, scope.personId, 'member-fixture']);
  assert.equal(await store.readTeamPriority(scope), undefined);
  await pool.query(`INSERT INTO "${schema}".priority_credit_programs VALUES ($1,'2026-12-01T00:00:00Z')`, [scope.projectId]);
  await pool.query(`INSERT INTO "${schema}".team_priority_enrollments VALUES ($1,$2,'2026-12-14T00:00:00Z')`,
    [scope.projectId, scope.teamId]);
  assert.equal(await store.readTeamPriority({ ...scope, now: '2026-12-13T00:00:00Z' }), undefined);
  assert.equal(await store.readTeamPriority({ ...scope, personId: 'member-fixture' }), undefined);
  const entry = await store.readTeamPriority(scope);
  assert.ok(entry);
  assert.equal(entry.ballot.budget.usable, 100);
  assert.equal((await pool.query(`SELECT * FROM "${schema}".team_priority_periods`)).rowCount, 0);

  const first = { revision: teamPriorityETag(entry.ballot.budget, scope.teamId), key: randomUUID(),
    draft: { periodId: entry.ballot.budget.periodId, allocations: [{ proposalId, credits: 60 }],
      shortlistChanges: [{ proposalId, shortlisted: true }] } };
  const second = { ...first, key: randomUUID(), draft: { ...first.draft, allocations: [{ proposalId, credits: 70 }] } };
  const [a, b] = await Promise.all([store.writeTeamPriority(scope, first), store.writeTeamPriority(scope, second)]);
  assert.equal(Number('status' in a) + Number('status' in b), 1);
  const winner = 'status' in a ? second : first;
  const result = 'status' in a ? b : a;
  assert.deepEqual('status' in a ? a : b, { status: 412, reason: 'The ballot or credit month changed. Reload before saving.' });
  assert.deepEqual(await store.writeTeamPriority(scope, winner), result);
  assert.equal((await pool.query(`SELECT * FROM "${schema}".team_priority_periods`)).rowCount, 1);
  const december = await store.listTeamProposalRanking(scope.projectId, entry.ballot.budget.startsAt);
  assert.equal(december[0]?.credits, winner.draft.allocations[0]!.credits);
  assert.equal(december[0]?.supporters, 1);
  assert.equal((await store.listProposalRanking(scope.projectId, publishedAt))[0]?.credits, 1);

  const beforeSupport = await store.readTeamPriority(scope);
  assert.ok(beforeSupport);
  const publisherId = 'publisher-fixture';
  const intent = await store.registerSupportIntent(publisherId, scope.personId, randomUUID(), {
    projectId: scope.projectId, reportAlias: 'a'.repeat(64), reporterLinkId: 'b'.repeat(64),
    returnContinuationId: 'c'.repeat(64), credits: 25,
  }, scope.now);
  assert.ok(!('status' in intent));
  const authorization = {
    intentId: intent.id, reporterId: scope.personId, teamId: scope.teamId, key: randomUUID(), now: scope.now,
    digest: supportCreditDigest(intent, scope.teamId, beforeSupport.ballot.budget),
  };
  assert.equal('status' in await store.approveSupportIntent({ ...authorization, reporterId: 'member-fixture' }, scope.projectId), true);
  const approved = await store.approveSupportIntent(authorization, scope.projectId);
  assert.ok(!('status' in approved) && approved.result);
  assert.deepEqual(await store.approveSupportIntent(authorization, scope.projectId), approved);
  const reservationId = approved.result.reservationId;
  assert.equal(await store.readSupportReservation(scope.projectId, 'other-publisher', reservationId, scope.now), undefined);
  assert.equal((await store.readTeamPriority(scope))?.ballot.budget.reserved, 25);
  assert.equal((await store.readTeamPriority(scope))?.ballot.budget.usable, beforeSupport.ballot.budget.usable - 25);

  const response = { action: 'use_for_support' as const, revision: 0, responseEvidenceId: randomUUID() };
  const responseKey = randomUUID();
  const settled = await store.settleSupportReservation(scope.projectId, publisherId, reservationId, responseKey, response, scope.now);
  assert.ok(!('status' in settled));
  assert.equal(settled.state, 'support_used');
  assert.deepEqual(await store.settleSupportReservation(scope.projectId, publisherId, reservationId, responseKey, response, scope.now), settled);
  assert.equal((await store.readTeamPriority(scope))?.ballot.budget.supportUsed, 25);
  const converted = await store.settleSupportReservation(scope.projectId, publisherId, reservationId, randomUUID(), {
    action: 'convert', revision: settled.revision, proposalId,
  }, scope.now);
  assert.ok(!('status' in converted));
  assert.equal(converted.state, 'converted');
  assert.equal((await store.listTeamProposalRanking(scope.projectId, entry.ballot.budget.startsAt))[0]?.feedbackCredits, 25);
  assert.equal((await store.readTeamPriority(scope))?.ballot.budget.supportUsed, 0);
  assert.equal((await store.readTeamPriority(scope))?.ballot.budget.usable, beforeSupport.ballot.budget.usable - 25);

  const subscriptionId = randomUUID();
  const providerScope = 'stripe:sandbox:fixture';
  const price = developmentUnitPrice({
    stripePriceId: 'price_UnitFixture', unitQuantity: 1,
    plan: { id: 'credits', title: 'Priority credits', amountMinor: 50, currency: 'USD', monthlyCredits: 1 },
  }, 50);
  assert.equal(price.plan.amountMinor, 2500);
  await store.recordDevelopmentSubscription({
    id: subscriptionId, scope: providerScope, teamId: scope.teamId, projectId: scope.projectId,
    createdAt: '2026-11-20T11:00:00.000Z', startsAt: '2026-12-01T00:00:00.000Z', status: 'active',
    renews: true, next: price,
  });
  const invoice = { subscriptionId, scope: providerScope, invoiceRef: 'in_UnitFixture', cycleStart: entry.ballot.budget.startsAt,
    cycleEnd: entry.ballot.budget.endsAt, price, payment: 'paid' as const, netPaidCredits: 50 };
  await store.recordDevelopmentPeriod(invoice);
  assert.deepEqual(await store.listDevelopmentPeriods(scope.teamId, scope.projectId, providerScope, subscriptionId), [invoice]);
  assert.deepEqual(await store.listDevelopmentPeriods('unrelated-team', scope.projectId, providerScope, subscriptionId), []);
  assert.deepEqual(await store.listDevelopmentPeriods(scope.teamId, scope.projectId, 'stripe:sandbox:other', subscriptionId), []);
  const funded = await store.readTeamPriority(scope);
  assert.ok(funded);
  assert.equal(funded.ballot.budget.paidCredits, 50);
  const newBallot = await store.writeTeamPriority(scope, {
    key: randomUUID(), revision: teamPriorityETag(funded.ballot.budget, scope.teamId),
    draft: { periodId: funded.ballot.budget.periodId, allocations: [{ proposalId, credits: 110 }] },
  });
  assert.ok(!('status' in newBallot));
  assert.equal(newBallot.budget.usable, 15);
  const nextIntent = await store.registerSupportIntent(publisherId, scope.personId, randomUUID(), {
    ...intent.payload, reportAlias: 'd'.repeat(64), credits: 15,
  }, scope.now);
  assert.ok(!('status' in nextIntent));
  const paidReservation = await store.approveSupportIntent({
    ...authorization, intentId: nextIntent.id, key: randomUUID(),
    digest: supportCreditDigest(nextIntent, scope.teamId, newBallot.budget),
  }, scope.projectId);
  assert.ok(!('status' in paidReservation) && paidReservation.result);
  const paidReservationId = paidReservation.result.reservationId;
  await store.recordDevelopmentPeriod({ ...invoice, netPaidCredits: 40 });
  assert.equal((await store.readSupportReservation(scope.projectId, publisherId, paidReservationId, scope.now))?.activeCredits, 5);
  assert.equal((await store.readTeamPriority(scope))?.ballot.allocations[0]?.credits, 110);
  await store.recordDevelopmentPeriod({ ...invoice, netPaidCredits: 20 });
  assert.equal((await store.readSupportReservation(scope.projectId, publisherId, paidReservationId, scope.now))?.state, 'funding_reversed');
  assert.equal((await store.readTeamPriority(scope))?.ballot.allocations[0]?.credits, 95);
  await store.recordDevelopmentPeriod({ ...invoice, payment: 'refunded', netPaidCredits: 0 });
  await store.recordDevelopmentPeriod(invoice);
  assert.equal((await store.readTeamPriority(scope))?.ballot.allocations[0]?.credits, 75);
  assert.equal((await store.readTeamPriority(scope))?.ballot.budget.paidCredits, 0);
  assert.equal((await store.listTeamProposalRanking(scope.projectId, invoice.cycleStart))[0]?.feedbackCredits, 25);

  const rollover = await store.readTeamPriority({ ...scope, now: '2027-01-01T00:00:00Z' });
  assert.deepEqual(rollover?.shortlisted, [proposalId]);
  assert.deepEqual(rollover?.ballot.allocations, []);
  assert.equal(rollover?.ballot.budget.usable, 100);
  const clock = { teamId: scope.teamId, at: '2027-01-02T00:00:00.000Z' };
  await store.recordDevelopmentPeriod({ ...invoice, invoiceRef: 'in_NextCycleFixture',
    cycleStart: '2027-01-01T00:00:00.000Z', cycleEnd: '2027-02-01T00:00:00.000Z' });
  const nextCycle = { ...scope, now: clock.at };
  const rehearsal = await store.readTeamPriority(nextCycle);
  assert.equal(rehearsal?.ballot.budget.usable, 150);
  const payload = intent.payload;

  async function reserve(alias: string, credits: number) {
    const review = await store.registerSupportIntent(publisherId, scope.personId, randomUUID(), {
      ...payload, reportAlias: alias.repeat(64), credits,
    }, scope.now, clock);
    assert.ok(!('status' in review));
    assert.equal(review.expiresAt, '2026-12-20T11:10:00.000Z');
    const budget = (await store.readTeamPriority(nextCycle))!.ballot.budget;
    const result = await store.approveSupportIntent({
      ...authorization, intentId: review.id, key: randomUUID(), clock,
      digest: supportCreditDigest(review, scope.teamId, budget),
    }, scope.projectId);
    assert.ok(!('status' in result) && result.result);
    return result.result.reservationId;
  }
  await reserve('e', 100);
  const clockReservation = await reserve('f', 12);
  const reserved = await store.readSupportReservation(scope.projectId, publisherId, clockReservation, scope.now, clock);
  assert.equal(reserved?.state, 'reserved');
  assert.equal(reserved?.periodId, '2027-01');
  assert.equal(reserved?.reservedAt, '2026-12-20T11:00:00.000Z');
  const funding = await pool.query(`SELECT paid_units FROM "${schema}".priority_credit_support WHERE id=$1`, [clockReservation]);
  assert.equal(funding.rows[0]?.paid_units, 12);
  assert.equal((await store.readSupportReservation(scope.projectId, publisherId, clockReservation, scope.now,
    { ...clock, teamId: 'unrelated-team' }))?.state, 'expired');
  const deliveredAt = '2026-12-20T11:01:00.000Z';
  const applied = await store.settleSupportReservation(scope.projectId, publisherId, clockReservation, responseKey, response, deliveredAt, clock);
  assert.ok(!('status' in applied));
  assert.equal(applied.state, 'support_used');
  assert.equal(applied.supportUsedAt, '2026-12-20T11:01:00.000Z');
  assert.deepEqual(await store.settleSupportReservation(scope.projectId, publisherId, clockReservation, responseKey, response, deliveredAt, clock), applied);
  assert.equal((await store.readTeamPriority(nextCycle))?.ballot.budget.supportUsed, 12);
  assert.equal((await store.readTeamPriority(nextCycle))?.ballot.budget.usable, 38);
  assert.equal((await store.putProposalBallot(scope.projectId, legacy, scope.now, {
    cycleStart: entry.ballot.budget.startsAt, revision: 0, allocations: [{ proposalId, credits: 1 }],
  })).ok, false);
});
