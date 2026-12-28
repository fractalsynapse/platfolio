import type { APIRoute } from 'astro';
import { feedback } from '../server/feedback.ts';
import { current } from '../../../fixtures/runtime/session.ts';

// Astro retains the outer preview URL on an internally rewritten endpoint.
export const POST: APIRoute = ({ request, url }) =>
  feedback(new Request(new URL('/feedback-handoff', url), request), current().state);
