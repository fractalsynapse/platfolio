import type { APIRoute } from 'astro';
import { finishSignIn } from '../server/session.ts';

export const GET: APIRoute = ({ request, cookies }) => finishSignIn(request, cookies);
