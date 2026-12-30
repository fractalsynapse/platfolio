import { current, signOut } from '../../../fixtures/runtime/session.ts';
export function POST() {
  signOut(current());
  return new Response(null, { status: 303, headers: { Location: '/' } });
}
