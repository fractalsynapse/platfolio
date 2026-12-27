import { catalog, type Screen } from '../../../viewer/catalog/index.ts';

// Exercise page handlers that serve an iframe or continuation rather than a
// catalog landing. Reuse the actual parent session without inventing screen IDs.
export const probes = {
  'probe-integrations': {
    parent: 'dashboard-administration-9a0e9874',
    url: '/dashboard/administration/integrations',
  },
  'probe-feedback': {
    parent: 'embed-support-platfolio-submit-e8edb3d0',
    url: '/embed/support/platfolio/feedback',
  },
  'probe-submit': {
    parent: 'embed-support-platfolio-submit-e8edb3d0',
    url: '/embed/support/platfolio/submit',
  },
} as const;
export const entries: Record<string, Screen> = { ...catalog.screens };
for (const [id, { parent, url }] of Object.entries(probes)) {
  const source = catalog.screens[parent];
  if (!source) throw Error('Unknown parent for ' + id);
  const { parity: _parentJourney, ...probe } = source;
  entries[id] = { ...probe, url, title: 'Direct route check · ' + url };
}
export function sessionScreen(id: string) {
  return probes[id as keyof typeof probes]?.parent ?? id;
}
