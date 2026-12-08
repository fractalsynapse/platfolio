import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { MailpitEmailTransport, MemoryEmailTransport, MemoryStore, PostgresStore, SmtpEmailTransport, applyMigrations, dropSchema, notificationEmailId, notificationRequest,
  type NotificationRuleInput, type NotificationSettingsChange, type Store } from '@platfolio/contracts';
import { deliverNotifications } from '@platfolio/accounts/notification-delivery';

const database = process.env.PLATFOLIO_DB_URL;
const issuer = 'https://identity.fixture.test/realms/platfolio';
const primary = 'primary@fixture.test';
const secondary = 'secondary@fixture.test';
const settlement = '2026-05-04T13:00:00.000Z';
const publishAt = '2026-05-02T12:00:00.000Z';
const startAt = '2026-05-01T12:00:00.000Z';
const plus = (at: string, ms: number) => new Date(Date.parse(at) + ms).toISOString();
const day = 86_400_000;
const open = async (t: TestContext, driver: 'memory' | 'postgres') => {
  if (driver === 'memory') {
    const store = new MemoryStore();
    return [store, store] as const;
  }
  assert.ok(database);
  const schema = 'notice_' + randomUUID().replaceAll('-', '');
  await applyMigrations({ connectionString: database, schema });
  const first = new PostgresStore({ connectionString: database, schema });
  const second = new PostgresStore({ connectionString: database, schema });
  t.after(async () => {
    await Promise.all([first.close(), second.close()]);
    await dropSchema(database, schema);
  });
  return [first, second] as const;
};

async function setup(store: Store) {
  const actor = await store.resolvePerson({ issuer, subject: 'local-operator' });
  assert.ok(actor.ok);
  const { id: personId } = actor.value.person;
  const mutate = (change: NotificationSettingsChange, now = startAt) => store.personalNotifications.change(
    notificationRequest(personId, randomUUID(), change, randomUUID(), now));
  await mutate({ action: 'preference', email: true, revision: '"0"' });
  const preference = async (listingId: string, frequency: NotificationRuleInput['frequency'], recipient: NotificationRuleInput['recipient']) => {
    const input = { source: { kind: 'marketplace_follow', listingId } as const, event: 'release_published' as const, frequency, recipient, paused: false };
    await mutate({ action: 'follow', listingId });
    const result = await mutate({ action: 'create', input });
    assert.equal(result.kind, 'rule');
    if (result.kind !== 'rule') throw new Error('expected a rule');
    return { id: result.rule.id, input };
  };
  const publish = async (listingId: string, releaseId: string, at = publishAt) => {
    await store.notificationInbox.publishRelease({ listingId, releaseId, at, publisher: 'fixture-publisher', platformKind: 'hosted_application' });
    const row = (await store.notificationInbox.list(personId)).find(({ signal }) => 'releaseId' in signal && signal.releaseId === releaseId);
    assert.ok(row);
    return row.signal.id;
  };
  const state = async (id: string) => (await store.notificationInbox.get(personId, id))?.emailState;
  let time = publishAt;
  let secondaryVerified = true;
  const hidden = new Set<string>();
  const options: Parameters<typeof deliverNotifications>[0] = {
    store,
    transport: new MemoryEmailTransport(),
    directory: {
      issuer,
      async verifiedPrimary(subject) {
        assert.equal(subject, 'local-operator');
        return primary;
      },
      async verifiedAddress(subject, person, emailId) {
        assert.equal(subject, 'local-operator');
        assert.equal(person, personId);
        if (secondaryVerified && emailId === notificationEmailId(personId, secondary)) return secondary;
      },
    },
    async project(person, rows) {
      assert.equal(person, personId);
      return rows.filter(({ signal }) => 'releaseId' in signal && !hidden.has(signal.releaseId)).map(({ signal }) => {
        assert.ok('releaseId' in signal);
        return { id: signal.id, read: false, severity: 'routine', alertState: 'none', event: {
          id: signal.id, type: 'release_published', target: { installationId: 'fixture' }, recordedAt: signal.at,
          summary: `Release ${signal.releaseId}`, link: { href: 'https://fixture.test/release/' + signal.releaseId, rel: 'release', label: 'Open release' },
        } };
      });
    },
    clock: () => new Date(time),
  };
  const advance = (at: string) => { time = at; };
  const revokeSecondary = () => { secondaryVerified = false; };
  return { personId, mutate, preference, publish, options, state, advance, revokeSecondary, hidden };
}

for (const driver of ['memory', 'postgres'] as const) {
  const skip = driver === 'postgres' && !database;
  test(`${driver} sends one grouped digest per recipient and cadence across concurrent workers`, { skip }, async (t) => {
    const [store, other] = await open(t, driver);
    const fixture = await setup(store);
    const { preference, personId, publish, options, state, advance } = fixture;
    const from = 'notifications@fixture.test';
    const mailpit = driver === 'postgres' && process.env.PLATFOLIO_TEST_MAILPIT_URL;
    const smtpPort = Number(process.env.PLATFOLIO_TEST_MAILPIT_SMTP_PORT);
    const memory = new MemoryEmailTransport();
    const reader = mailpit ? new MailpitEmailTransport({ url: mailpit, from }) : memory;
    options.transport = mailpit ? new SmtpEmailTransport({ host: '127.0.0.1', port: smtpPort, from, startTls: 'off' }) : memory;
    await preference('daily', 'daily', { kind: 'primary' });
    await preference('weekly', 'weekly', { kind: 'selected', emailId: notificationEmailId(personId, secondary) });
    const releases = await Promise.all(['daily', 'weekly'].flatMap((kind) => [1, 2].map((n) => publish(kind, kind + n))));
    assert.equal(await publish('daily', 'daily1'), releases[0]);
    await deliverNotifications(options);
    assert.equal((await reader.listMessages()).length, 0);
    assert.deepEqual(await Promise.all(releases.map(state)), ['queued', 'queued', 'queued', 'queued']);
    advance('2026-05-02T13:00:00.000Z');
    await Promise.all([deliverNotifications(options), deliverNotifications({ ...options, store: other })]);
    assert.deepEqual(await Promise.all(releases.map(state)), ['sent', 'sent', 'queued', 'queued']);
    advance(settlement);
    await Promise.all([deliverNotifications(options), deliverNotifications({ ...options, store: other })]);
    await deliverNotifications(options);
    assert.deepEqual(await Promise.all(releases.map(state)), ['sent', 'sent', 'sent', 'sent']);
    const daily = await reader.listMessages(primary);
    const weekly = await reader.listMessages(secondary);
    assert.equal(daily.length, 1);
    assert.equal(weekly.length, 1);
    assert.equal(daily[0]?.subject, 'Platfolio: Your daily digest');
    assert.equal(weekly[0]?.subject, 'Platfolio: Your weekly digest');
    for (const [name, message] of [['daily', daily[0]], ['weekly', weekly[0]]] as const) {
      assert.ok(message?.text.includes('Release ' + name + '1'));
      assert.ok(message.text.includes('Release ' + name + '2'));
    }
  });

  test(`${driver} rechecks withdrawn releases, invalid destinations and edited rules and fences interrupted sends`, { skip }, async (t) => {
    const [store, other] = await open(t, driver);
    const { mutate, preference, personId, publish, options, state, advance, revokeSecondary, hidden } = await setup(store);
    const selected = { kind: 'selected', emailId: notificationEmailId(personId, secondary) } as const;
    await preference('hidden', 'immediate', { kind: 'primary' });
    await preference('secondary', 'daily', selected);
    const edited = await preference('edited', 'weekly', { kind: 'primary' });
    await preference('interrupted', 'immediate', { kind: 'primary' });
    const withdrawn = await publish('hidden', 'withdrawn');
    const removed = await publish('secondary', 'removed');
    const changed = await publish('edited', 'changed');
    const lost = await publish('interrupted', 'lost');
    hidden.add('withdrawn');
    revokeSecondary();
    const transport = new MemoryEmailTransport();
    let accepted = 0;
    options.transport = {
      ping: () => transport.ping(),
      async send(message) {
        const outcome = await transport.send(message);
        if (outcome.accepted) accepted++;
        if (message.subject.includes('lost')) throw new Error('relay disconnected after DATA');
        return outcome;
      },
    };
    await deliverNotifications(options);
    assert.equal(await state(lost), 'failed');
    assert.equal(await state(withdrawn), 'disabled');
    assert.equal(await state(removed), 'queued');
    const now = plus(publishAt, 1000);
    advance(now);
    assert.equal((await mutate({ action: 'update', id: edited.id, revision: '"1"',
      input: { ...edited.input, frequency: 'immediate' } }, now)).kind, 'rule');
    await deliverNotifications(options);
    assert.equal(await state(changed), 'sent');
    const stranded = await publish('interrupted', 'stranded', now);
    const lease = await store.notificationInbox.delivery.claim(now);
    assert.ok(lease);
    assert.deepEqual(lease.signalIds, [stranded]);
    assert.equal(await store.notificationInbox.delivery.begin(lease, now), true);
    advance(plus(publishAt, day));
    await deliverNotifications({ ...options, store: other });
    assert.equal(await state(stranded), 'failed');
    assert.equal(await state(removed), 'disabled');
    assert.equal(accepted, 2);
    assert.equal((await transport.listMessages(secondary)).length, 0);

    const quiet = await publish('interrupted', 'quiet', plus(publishAt, day));
    assert.equal((await mutate({ action: 'preference', email: false, revision: '"1"' }, plus(publishAt, day))).kind, 'preference');
    await deliverNotifications(options);
    assert.equal(await state(quiet), 'disabled');
    assert.equal(accepted, 2);
  });
}
