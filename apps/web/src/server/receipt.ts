import type { components } from '@platfolio/api-contract/product-types';
import type { productClient } from './product.ts';

type Model = components['schemas'];

// A browser cannot supply the event, team, or outcome text. Re-read the event
// using the current operator's authority, even after a successful redirect.
export function resultMessage(session: Model['Session'], event: Model['Event'], destination: URL) {
  const ref = session.recentResult;
  if (
    !ref ||
    event.id !== ref.eventId ||
    event.actor !== session.subjectId ||
    event.target.installationId !== session.installationId ||
    event.target.teamId !== ref.teamId ||
    event.evidence?.result !== 'verified' ||
    event.evidence.freshness !== 'current' ||
    event.link?.rel !== 'result' ||
    !event.summary
  )
    return;
  const link = URL.parse(event.link.href);
  if (
    !link ||
    link.origin !== destination.origin ||
    link.pathname !== destination.pathname ||
    link.search !== destination.search ||
    link.username ||
    link.password ||
    link.hash
  )
    return;
  return event.summary;
}
export async function recentResult(
  client: ReturnType<typeof productClient>,
  session: Model['Session'],
  team: Model['Team'] | undefined,
  destination: URL,
) {
  const ref = session.recentResult;
  if (
    !ref ||
    (team ? team.id !== ref.teamId : !/^\/dashboard\/administration(?:\/|$)/.test(destination.pathname))
  )
    return;
  const result = await client
    .GET('/teams/{teamId}/activity', {
      params: { path: { teamId: ref.teamId }, query: { limit: 30 } },
    })
    .catch(() => null);
  const event = result?.data?.items.find((item) => item.id === ref.eventId);
  if (event) return resultMessage(session, event, destination);
}
