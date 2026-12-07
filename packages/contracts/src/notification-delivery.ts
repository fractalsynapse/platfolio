import { createHash } from 'node:crypto';
import { matchingInboxRule, type InboxSignal } from './notification-inbox.ts';
import type { NotificationSettings, PersonalRule } from './personal-notifications.ts';
import { nextNotificationDigest } from './notification-schedule.ts';

export type NotificationEmailState = 'disabled' | 'queued' | 'sent' | 'failed';
type Mailbox = { personId: string; lease: string };
export type NotificationMailLease = Mailbox & { signalIds: string[] };
export type NotificationMailJob = Mailbox & { signalId: string };
export type NotificationMailChange = { state: 'queued'; dueAt: string } | { state: 'disabled' } | { state: 'sent' | 'failed' };

export interface NotificationRecipientDirectory {
  issuer: string;
  verifiedPrimary(subject: string): Promise<string | undefined>;
  verifiedAddress?(subject: string, personId: string, emailId: string): Promise<string | undefined>;
}

export interface NotificationDelivery {
  claim(now: string): Promise<NotificationMailLease | undefined>;
  reschedule(job: NotificationMailJob, change: Extract<NotificationMailChange, { state: 'queued' | 'disabled' }>, now: string): Promise<void>;
  begin(mailbox: NotificationMailLease, now: string): Promise<boolean>;
  finish(mailbox: NotificationMailLease, state: 'sent' | 'failed'): Promise<void>;
}

export const notificationLeaseUntil = (now: string) => new Date(Date.parse(now) + 5 * 60_000).toISOString();
export const notificationBatchLimit = 12;

export function notificationEmailId(personId: string, address: string) {
  return 'email-' + createHash('sha256').update(personId + '\0' + address.trim().toLowerCase()).digest('hex');
}

export function notificationDueAt(rule: PersonalRule, at: string) {
  return rule.frequency === 'immediate' ? at : nextNotificationDigest(rule.frequency, new Date(at));
}

export function notificationEmailDue(signal: InboxSignal, settings: NotificationSettings | undefined | null, rule?: PersonalRule) {
  if (!settings?.email) return;
  const eligible = rule ?? matchingInboxRule(signal, settings);
  if (eligible) return notificationDueAt(eligible, signal.at);
}
