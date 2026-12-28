// No remote avatar lookup is permitted in a review session.
export function GET() {
  return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
}
