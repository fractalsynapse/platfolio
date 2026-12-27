export function GET() {
  return Response.json({ commit: 'design' }, { headers: { 'Cache-Control': 'no-store' } });
}
