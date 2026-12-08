import type { APIRoute } from 'astro';
import { finishSignIn } from '../server/session.ts';
import { finishHubLink } from '../server/hub-sign-in.ts';

export const GET: APIRoute = async ({ request, cookies, locals }) =>
  await finishHubLink(request, cookies, locals.browserOrigin) ?? finishSignIn(request, cookies, locals.browserOrigin);
