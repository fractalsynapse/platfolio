import { current, reset } from '../../../fixtures/runtime/session.ts';
export function POST() {
  reset(current().id);
  return new Response(null, { status: 303, headers: { Location: '/' } });
}
