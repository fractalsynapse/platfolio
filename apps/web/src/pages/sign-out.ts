import type { APIRoute } from 'astro';
import { endSignIn } from '../server/session.ts';

export const POST: APIRoute = ({ cookies }) => endSignIn(cookies);
