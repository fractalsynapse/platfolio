import { expect } from '@playwright/test';

export const site = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173').origin;
export const identity = new URL(process.env.PLAYWRIGHT_IDENTITY_ORIGIN ?? 'http://localhost:8081').origin;
export const mailpit = new URL(process.env.PLAYWRIGHT_MAILPIT_ORIGIN ?? 'http://localhost:8025').origin;

export async function mailLink(email: string, expectedSubject: RegExp) {
  let messageId: string | undefined;
  await expect.poll(async () => {
    const response = await fetch(mailpit + '/api/v1/search?' + new URLSearchParams({ query: 'to:' + email }));
    const inbox = await response.json() as { messages: { ID: string; Subject: string }[] };
    messageId = inbox.messages.find(({ Subject }) => expectedSubject.test(Subject))?.ID;
    return Boolean(messageId);
  }, { timeout: 15_000 }).toBe(true);
  const response = await fetch(mailpit + '/api/v1/message/' + messageId);
  const message = await response.json() as { Text: string };
  const link = message.Text.match(/https?:\/\/[^\s<>]+\/login-actions\/action-token\?[^\s<>]+/)?.[0];
  if (!link || new URL(link).origin !== identity) throw new Error('Mail should contain a link to the local issuer');
  return link;
}
