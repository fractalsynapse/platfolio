import type { APIRoute } from 'astro';
import { endSignIn } from '../server/session.ts';

export const POST: APIRoute = ({ request, cookies }) => endSignIn(request, cookies);
