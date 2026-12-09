import { createHash } from 'node:crypto';
import { type components } from '@platfolio/api-contract/product-types';
import { matchingInboxRule, notificationDueAt, type EmailTransport, type InboxItem, type NotificationRecipientDirectory, type NotificationRuleInput, type Store } from '@platfolio/contracts';

type Projection = (personId: string, records: InboxItem[]) => Promise<components['schemas']['Notification'][]>;
type DeliveryStore = Pick<Store, 'notificationInbox' | 'personalNotifications' | 'listIdentities'>;
type Candidate = { id: string; recipient: string; frequency: NotificationRuleInput['frequency']; dueAt: string;
  event: components['schemas']['Notification']['event'] };
type Options = { store: DeliveryStore; transport: Pick<EmailTransport, 'ping' | 'send'>; directory: NotificationRecipientDirectory;
  project: Projection; clock?: () => Date };

const retryDelay = 60_000;

export async function deliverNotifications({ store, transport, directory, project, clock = () => new Date() }: Options) {
  const now = () => clock().toISOString();
  const { notificationInbox: inbox, personalNotifications } = store;
  const queue = inbox.delivery;
  for (let mailboxIndex = 0; mailboxIndex < 8; mailboxIndex++) {
    const mailbox = await queue.claim(now());
    if (!mailbox) return;
    const { personId, lease, signalIds } = mailbox;
    const retryAt = () => new Date(clock().getTime() + retryDelay).toISOString();
    const release = (signalId: string, dueAt?: string) => queue.reschedule({ personId, lease, signalId },
      dueAt ? { state: 'queued', dueAt } : { state: 'disabled' }, now());
    if (!(await transport.ping().catch(() => false))) {
      for (const id of signalIds) await release(id, retryAt());
      return;
    }
    const [settings, identities] = await Promise.all([
      personalNotifications.read(personId), store.listIdentities(personId),
    ]);
    const local = identities.filter(({ issuer }) => issuer === directory.issuer);
    const addresses = new Map<string, Promise<string | undefined>>();
    function address(recipient: NotificationRuleInput['recipient']) {
      if (local.length !== 1) return Promise.resolve(undefined);
      const { subject } = local[0]!;
      const key = recipient.kind === 'primary' ? 'primary' : recipient.emailId;
      const found = addresses.get(key) ?? (recipient.kind === 'primary' ? directory.verifiedPrimary(subject) :
        directory.verifiedAddress?.(subject, personId, recipient.emailId) ?? Promise.resolve(undefined));
      addresses.set(key, found);
      return found;
    }
    const groups = new Map<string, Candidate[]>();
    const candidates = await Promise.all(signalIds.map(async (id): Promise<Candidate | undefined> => {
      try {
        const item = await inbox.get(personId, id);
        const rule = item && settings.email ? matchingInboxRule(item.signal, settings) : undefined;
        if (!rule || !item) { await release(id); return; }
        const dueAt = notificationDueAt(rule, item.signal.at);
        if (dueAt > now()) { await release(id, dueAt); return; }
        const recipient = await address(rule.recipient);
        const visible = recipient && (await project(personId, [item]))[0];
        if (!recipient || !visible) { await release(id); return; }
        return { id, dueAt, frequency: rule.frequency, recipient, event: visible.event };
      } catch {
        await release(id, retryAt());
      }
    }));
    for (const candidate of candidates) {
      if (!candidate) continue;
      const { id, recipient, frequency, dueAt } = candidate;
      const key = JSON.stringify([recipient.trim().toLowerCase(), frequency, frequency === 'immediate' ? id : dueAt]);
      const group = groups.get(key) ?? [];
      group.push(candidate);
      groups.set(key, group);
    }
    for (const entries of groups.values()) {
      // A mailbox lease is fenced before the transport side effect. A network error after SMTP acceptance
      // cannot be distinguished from a refusal by the relay, so an attempted occurrence is never replayed.
      const batch = { personId, lease, signalIds: entries.map(({ id }) => id) };
      if (!(await queue.begin(batch, now()))) continue;
      const first = entries[0]!;
      const digest = first.frequency !== 'immediate';
      const subject = digest ? `Platfolio: Your ${first.frequency} digest` :
        'Platfolio: ' + (first.event.summary ?? 'New notification').replace(/[\r\n]+/g, ' ').slice(0, 140);
      const text = entries.map(({ event }) => [event.summary, event.recordedAt, event.link?.href].filter(Boolean).join('\n')).join('\n\n');
      let accepted = false;
      try {
        accepted = (await transport.send({ to: [first.recipient], subject, text,
          correlationId: 'platfolio-' + createHash('sha256').update(JSON.stringify([personId, batch.signalIds])).digest('hex') })).accepted;
      } catch {
        // A transport exception can also occur after the relay takes custody.
      } finally {
        await queue.finish(batch, accepted ? 'sent' : 'failed');
      }
    }
  }
}

export function startNotificationDelivery(options: Options, failed: () => void) {
  let pending: Promise<void> | undefined;
  const tick = () => { pending ??= deliverNotifications(options).catch(failed).finally(() => { pending = undefined; }); };
  const interval = setInterval(tick, 5000);
  interval.unref();
  return async () => { clearInterval(interval); await pending; };
}
