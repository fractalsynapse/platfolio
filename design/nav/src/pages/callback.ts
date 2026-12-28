// Never exchange a code or accept a caller-supplied return address.
export function GET() {
  return new Response(null, { status: 303, headers: { Location: '/dashboard' } });
}
