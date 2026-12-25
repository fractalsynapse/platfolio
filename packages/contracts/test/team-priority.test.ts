import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { applyMigrations, dropSchema, PostgresStore } from '../src/index.ts';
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
  const legacyFiles = (await readdir(shipped)).filter(name => /^\d{3}_.*\.sql$/.test(name) && Number(name.slice(0, 3)) <= 84);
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
  assert.deepEqual((await applyMigrations(db)).applied.map(row => row.version), [85, 86, 87]);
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

  const rollover = await store.readTeamPriority({ ...scope, now: '2027-01-01T00:00:00Z' });
  assert.deepEqual(rollover?.shortlisted, [proposalId]);
  assert.deepEqual(rollover?.ballot.allocations, []);
  assert.equal(rollover?.ballot.budget.usable, 100);
  assert.equal((await store.putProposalBallot(scope.projectId, legacy, scope.now, {
    cycleStart: entry.ballot.budget.startsAt, revision: 0, allocations: [{ proposalId, credits: 1 }],
  })).ok, false);
});
