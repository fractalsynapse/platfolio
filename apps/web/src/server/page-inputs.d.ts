import type { ComponentProps } from 'astro/types';

// Optional, server-owned inputs to existing page views. They do not participate
// in route resolution, authorization, data loading or form handling.
type Variant<T, K extends string> = Extract<T, Record<K, unknown>>;

export interface PageInputs {
  review?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/ChangeReviewPage.astro').default>,
    'decision'
  >;
  progress?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/OperationPage.astro').default>,
    'decision'
  >;
  administration?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/AdministrationPage.astro').default>,
    'inspection'
  >;
  recovery?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/RecoveryPage.astro').default>,
    'inspection'
  >;
  settings?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/SettingsPage.astro').default>,
    'agents'
  >;
  development?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/DevelopmentPage.astro').default>,
    'history'
  >;
  connection?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/ConnectionPage.astro').default>,
    'access'
  >;
  configuration?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/EnvironmentConfigurationPage.astro').default>,
    'grant'
  >;
  integration?: Variant<
    ComponentProps<typeof import('@platfolio/ui/views/pages/IntegrationPage.astro').default>,
    'selection'
  >;
  choice?: ComponentProps<typeof import('@platfolio/ui/views/AppDomains.astro').default>['choice'];
  work?: ComponentProps<typeof import('@platfolio/ui/views/pages/AppsView.astro').default>['work'];
  allocation?: ComponentProps<typeof import('@platfolio/ui/views/Proposal.astro').default>['allocation'];
  checkoutPaused?: boolean;
  captureIssue?: 'unsupported' | 'unavailable';
  supportAuthorization?: string;
}
