import type { APIRoute } from 'astro';
import { finishSignIn } from '../server/session.ts';

export const GET: APIRoute = ({ request, cookies, locals }) => finishSignIn(request, cookies, locals.browserOrigin);
