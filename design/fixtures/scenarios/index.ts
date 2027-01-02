import { enrollmentScenarios } from './enrollment.ts';
import { providerScenarios } from './providers.ts';
import { appScenarios } from './apps.ts';
import { serviceScenarios } from './services.ts';
import { launchScenarios } from './launch.ts';
import { administration } from './administration.ts';
import { editions } from './editions.ts';
import { storeScenarios } from './store.ts';
import { triageScenarios } from './triage.ts';
import { accessScenarios } from './access.ts';
import { reportScenarios } from './reports.ts';
import { domainScenarios } from './domains.ts';
import { priorityScenarios } from './priorities.ts';
import { commerceScenarios } from './commerce.ts';
import { decisionScenarios } from './decisions.ts';
import { setupScenarios } from '../operations/setup.ts';
// Context is stable through navigation. Only direct selection applies the initial control state.
import { lifecycle } from '../operations/lifecycle.ts';
export const scenarios = {
  ...lifecycle, ...decisionScenarios, ...commerceScenarios, ...priorityScenarios, ...domainScenarios, ...reportScenarios, ...accessScenarios, ...triageScenarios, ...storeScenarios, ...editions, ...administration, ...launchScenarios, ...serviceScenarios, ...appScenarios, ...providerScenarios, ...enrollmentScenarios,
  recovery:{world:'spoke'}, outage:{world:'spoke'}, 'checkpoint-saved':{world:'spoke'}, 'checkpoint-verifying':{world:'spoke'},
  ...setupScenarios,
  fleet: {world:'hub'}, 'runner-inventory':{world:'hub'}, 'runner-checking':{world:'hub'},
  'runner-ready':{world:'hub'}, 'runner-offline':{world:'hub'}, 'connect-feedback':{world:'hub'},
  'support-owner':{world:'spoke'}, 'support-revised':{world:'spoke'},
  'deployment-work': {world:'spoke'}, 'field-source': {world:'spoke'}, 'field-release': {world:'spoke'},
  'checkout-paused': {world:'public'}, destination: {world:'hub'},
  'private-marketplace': {world:'spoke'}, 'browse-releases': {world:'spoke'},
  'email-verified': {world:'hub'}, unverified: {world:'hub'}, 'relay-unavailable': {world:'spoke'},
  'hub-linked': {world:'spoke'}, 'hub-disabled': {world:'spoke'},
  managed: {world:'spoke'}, 'managed-public': {world:'public'},
  'endpoint-down': {world:'spoke'}, 'health-overdue': {world:'spoke'},
  'source-built': {world:'spoke'}, 'source-running': {world:'spoke'},
  'upload-failed': {world:'spoke'}, 'upload-retried': {world:'spoke'}, 'source-applied': {world:'spoke'},
  identity: {world:'public'}, 'identity-hub': {world:'hub'}, 'identity-private': {world:'spoke'}, 'identity-owner': {world:'spoke'},
  delivered: {world:'public'},
  contributors: {world:'public'}, 'credit-tiers': {world:'public'},
  public: {world:'public'}, retired: {world:'public'}, unlisted: {world:'public'}, support: {world:'public'},
  hub: {world:'hub'}, invited: {world:'invitee'}, newcomer: {world:'newcomer'},
  'spoke-inbox': {world:'spoke'}, switcher: {world:'hub'}, active: {world:'hub'}, 'team-after-removal': {world:'hub'}, spoke: {world:'spoke'},
  'review-role': {world:'hub'}, member: {world:'member'}, review: {world:'invitee'},
  expired: {world:'invitee'}, unavailable: {world:'invitee'}, empty: {world:'hub'},
  'continue-to-app': {world:'spoke-invitee'}, 'joined-workbench': {world:'spoke-invitee'}, 'caught-up': {world:'hub'}, 'unread-marketplace': {world:'hub'},
  search: {world:'hub', query:''},
  'search-current-team': {world:'spoke', query:'Workbench', scope:'team'},
  'search-installation': {world:'spoke', query:'Workbench', scope:'installation'},
  'search-marketplace': {world:'hub', query:'Field Notes', scope:'marketplace'},
  'search-no-results': {world:'hub', query:'No such service'},
  'search-unavailable': {world:'hub', query:'Workbench', failure:'search'},
  feedback: {world:'hub'}, 'feedback-submit': {world:'spoke'},
} as const;
export type Scenario = keyof typeof scenarios;

/** Match the installed integration gateway on both sides of a review. */
export function integrationMarketplace(scenario: Scenario) {
  return /^(?:(edition-(package|review)|store-hub)-|store-public-((github|railway)-public|github-official)$)/.test(scenario);
}
