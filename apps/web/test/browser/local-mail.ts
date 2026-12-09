import { expect } from '@playwright/test';

export const site = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173').origin;
export const identity = new URL(process.env.PLAYWRIGHT_IDENTITY_ORIGIN ?? 'http://localhost:8081').origin;
export const mailpit = new URL(process.env.PLAYWRIGHT_MAILPIT_ORIGIN ?? 'http://localhost:8025').origin;

async function readMail(recipient: string, matches: (subject: string) => boolean, timeout: number, unique = false) {
  let messageId: string | undefined;
  await expect.poll(async () => {
    const result = await fetch(mailpit + '/api/v1/search?' + new URLSearchParams({ query: 'to:' + recipient }));
    const inbox = await result.json() as { messages: { ID: string; Subject: string }[] };
    const messages = inbox.messages.filter(({ Subject }) => matches(Subject));
    if (unique) expect(messages.length).toBeLessThanOrEqual(1);
    messageId = messages[0]?.ID;
    return Boolean(messageId);
  }, { timeout }).toBe(true);
  const result = await fetch(mailpit + '/api/v1/message/' + messageId);
  return (await result.json() as { Text: string }).Text;
}

export async function mailLink(email: string, expectedSubject: RegExp) {
  const text = await readMail(email, (subject) => expectedSubject.test(subject), 15_000);
  const link = text.match(/https?:\/\/[^\s<>]+\/login-actions\/action-token\?[^\s<>]+/)?.[0];
  if (!link || new URL(link).origin !== identity) throw new Error('Mail should contain a link to the local issuer');
  return link;
}

export const notificationEmail = (recipient: string, subject: string) =>
  readMail(recipient, (candidate) => candidate === subject, 30_000, true);
