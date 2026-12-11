import { safeDestination } from './session.ts';

const configurationRoute = /^\/apps\/[a-z0-9][a-z0-9-]{0,62}\/environments\/[a-z0-9][a-z0-9-]{0,62}\/configuration$/;
const operationId = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/;
const secretName = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;

export function railwayAppReturn(candidate: string | null, teamPath: string): string | undefined {
  const address = new URL(safeDestination(candidate, '/'), 'https://installation.invalid');
  if (!address.pathname.startsWith(teamPath + '/') || !configurationRoute.test(address.pathname.slice(teamPath.length))) return;
  const secret = address.searchParams.get('secret');
  if (secret && secretName.test(secret)) return `${address.pathname}?secret=${encodeURIComponent(secret)}#secret-editor`;
  const query = new URLSearchParams({ hosting: 'edit' });
  const images = address.searchParams.get('images');
  if (images && operationId.test(images)) query.set('images', images);
  return `${address.pathname}?${query}#hosting-settings`;
}
