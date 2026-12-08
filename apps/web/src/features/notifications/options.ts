import type { components } from '@platfolio/api-contract/product-types';

type Rule = components['schemas']['NotificationRuleWrite'];
type Event = Rule['event'];
export const managedEvents: Event[] = ['incident_opened', 'incident_resolved', 'deployment_failed', 'release_applied'];
export const followedEvents: Event[] = ['release_published', 'proposal_delivered'];
export const eventLabels: Record<Event, string> = {
  incident_opened: 'Outage opened', incident_resolved: 'Outage resolved', deployment_failed: 'Deployment failed',
  release_applied: 'Release deployed', release_published: 'New release', proposal_delivered: 'Proposal delivered',
};
export const frequencyLabels: Record<Rule['frequency'], string> = {
  immediate: 'Immediately', daily: 'Daily digest · 9 AM ET', weekly: 'Weekly digest · Mondays at 9 AM ET',
};
export const kindLabels: Record<components['schemas']['PlatformKind'], string> = {
  starter_template: 'Starter templates', shared_service: 'Shared services', hosted_application: 'Hosted applications',
};
export const settingsHref = '/dashboard/account/notifications';
export const inboxHref = '/dashboard/notifications';
