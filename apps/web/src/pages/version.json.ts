export function GET(): Response {
  const commit = process.env.PLATFOLIO_COMMIT ?? '0000000000000000000000000000000000000000';
  return Response.json({ commit }, { headers: { 'Cache-Control': 'no-store' } });
}
