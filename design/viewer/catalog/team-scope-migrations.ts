import type {Screen} from './index.ts';
type Action=NonNullable<Screen['actions']>[number];
export const teamScopeMoves=new Map<string,{previous:Action;destination:string}>([
  ['dashboard-teams-harbor-studio-development-team-credits-draft-payment-recovered-2bc8db0a/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'harbor-credit-review-50',
  }],
  ['dashboard-teams-harbor-studio-development-team-credits-draft-payment-due-f2b7d544/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'harbor-credit-review-50',
  }],
  ['dashboard-teams-harbor-studio-development-team-credits-draft-invoice-refunded-47c3514d/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'harbor-credit-review-50',
  }],
  ['dashboard-teams-harbor-studio-development-team-credits-draft-d75c5de5/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'harbor-credit-review-50',
  }],
  ['dashboard-teams-fractalsynapse-development-contributor-020eba3b/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'fractal-credit-review-50',
  }],
  ['dashboard-teams-fractalsynapse-development-contributor-published-fdcbc461/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'fractal-credit-review-50',
  }],
  ['dashboard-teams-fractalsynapse-development-3146f801/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'fractal-credit-review-50',
  }],
  ['dashboard-teams-fractalsynapse-development-changed-6f7f4c4f/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'fractal-credit-review-100',
  }],
  ['dashboard-teams-fractalsynapse-development-change-capacity-8c3dd3db/Review renewal',{
    previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
    destination:'fractal-credit-review-100',
  }],
  ['feedback-connect-preview/Connect feedback',{
    previous:{label:'Continue to feedback',kind:'open',destination:'embed-support-platfolio-submit-e8edb3d0'},
    destination:'embed-support-starter-web-submit-team-credits-draft-9bb12fc2',
  }],
  ['embed-support-starter-web-submit-team-credits-draft-9bb12fc2/Connect to Platfolio',{
    previous:{label:'Send feedback',kind:'open',destination:'embed-support-platfolio-submit-e8edb3d0',control:{role:'link',name:'Domains'}},
    destination:'feedback-connect-preview',
  }],
  ['embed-support-platfolio-submit-team-credits-draft-origin-blocked-39a4ae58/Open Studio Workbench Domains',{
    previous:{label:'Reconnect feedback',kind:'recovery',destination:'feedback-connect-preview'},
    destination:'embed-support-platfolio-submit-team-credits-draft-a9159a18',
  }],
  ['dashboard-teams-fractalsynapse-feedback-hub-9045b96c/My feedback',{
    previous:{label:'My feedback',kind:'open',destination:'dashboard-teams-fractalsynapse-feedback-spoke-track-ddbfdd71'},
    destination:'dashboard-teams-fractalsynapse-feedback-spoke-submit-d04a5291',
  }],
  ['priority-credits-feedback-pf-1047-credit-review-team-credits-draft-confirmed-7d001fe5/Reopen report',{
    previous:{label:'My feedback',kind:'open',destination:'embed-support-platfolio-feedback-4ef6cd44'},
    destination:'embed-support-platfolio-feedback-pf-1047-reserved-ca97b52e',
  }],
  ['dashboard-teams-northstar-studio-projects-platfolio-priorities-team-credits-draft-334bf3aa/Guide custom domain setup',{
    previous:{label:'Guide custom domain setup',kind:'open',destination:'dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-proposal-90187d3b'},
    destination:'northstar-domain-proposal',
  }],
  ['dashboard-teams-fractalsynapse-marketplace-pairings-workspace-access-0f502aed/Approve marketplace access',{
    previous:{label:'Approve marketplace access',kind:'submit',destination:'dashboard-teams-fractalsynapse-workspace-retired-9a00d2cb'},
    destination:'studio-marketplace-approved',
  }],
  ['priority-credits-feedback-pf-1047-credit-review-team-credits-draft-no-team-3f02f1f0/Create team',{
    previous:{label:'Create team',kind:'open',destination:'dashboard-create-team-team-credits-draft-06a700bf'},
    destination:'dashboard-create-team-74a6dac9',
  }],
  ['proposals-team-credits-draft-delivered-1523d549/Compare restore points',{
    previous:{label:'Compare restore points',kind:'open',destination:'proposals-restore-diff-team-credits-draft-c5dbd1c3'},
    destination:'restore-comparison-delivered',
  }],
  ['dashboard-teams-fractalsynapse-spokes-studio-sandbox-domains-verified-82e4c4d6/Focus hostname',{
    previous:{label:'Add custom domain',kind:'open',destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-domains-add-952fa5d4'},
    destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-domains-verified-82e4c4d6',
  }],
  ['dashboard-teams-harbor-studio-orders-pf-1059-renewed-1b68a468/Check payment status',{
    previous:{label:'Review stopping renewal',kind:'submit',destination:'dashboard-changes-cancel-field-notes-renewal-9e476ff7'},
    destination:'dashboard-teams-harbor-studio-orders-pf-1059-renewed-1b68a468',
  }],
  ['dashboard-changes-rollback-field-notes-021-checkpoint-required-cd9aecba/Open Lifecycle',{
    previous:{label:'Review checkpoint restore',kind:'recovery',destination:'dashboard-changes-restore-previous-workbench-staging-0b6d560e'},
    destination:'field-rollback-lifecycle',
  }],
  ['dashboard-teams-workspace-apps-starter-worker-environments-staging-lifecycle-integration-server-rollback-blocked-c14839af/Open Lifecycle',{
    previous:{label:'Verify',kind:'submit',destination:'dashboard-teams-workspace-apps-starter-worker-environments-staging-lifecycle-integration-server-rollback-verified-21b8eacb'},
    destination:'worker-rollback-lifecycle',
  }],
  ['dashboard-changes-redeploy-studio-web-staging-missing-image-c7de1489/Back to deployment',{
    previous:{label:'Inspect retained source',kind:'recovery',destination:'dashboard-teams-product-engineering-apps-studio-web-environments-staging-deployments-applied-9c1f4c2-feaba788'},
    destination:'missing-image-hosting',
  }],
  ['dashboard-teams-product-engineering-apps-studio-web-environments-staging-deployments-build-9c1f4c2-78f5c3aa/Review operation',{
    previous:{label:'Retry upload',kind:'submit',destination:'dashboard-teams-product-engineering-apps-studio-web-environments-staging-deployments-retry-9c1f4c2-c3b8cdf9'},
    destination:'failed-upload-operation',
  }],
  ['dashboard-teams-fractalsynapse-development-scheduled-16ac5fdd/Review renewal',{
    previous:{label:'Continue to Stripe',kind:'submit',destination:'dashboard-teams-harbor-studio-orders-development-inv-1042-team-credits-draft-pending-abe526fb'},
    destination:'fractal-pending-renewal',
  }],
  ['dashboard-teams-product-engineering-publishing-field-notes-preview-f1f5dc7d/0.2.1',{
    previous:{label:'Publishing',kind:'open',destination:'dashboard-teams-product-engineering-publishing-d39e0da2'},
    destination:'marketplace-field-notes-releases-0-2-1-70d097eb',
  }],
  ['dashboard-teams-fractalsynapse-support-platfolio-agent-auth-expired-e6a29c95/Connect support account',{
    previous:{label:'Connect support account',kind:'submit',destination:'dashboard-teams-fractalsynapse-support-platfolio-agent-awaiting-auth-918d8f1e'},
    destination:'support-worker-reconnected',
  }],
  ['embed-support-platfolio-feedback-pf-1047-reserve-888b8a2b/Review priority credits',{
    previous:{label:'Reserve credit',kind:'submit',destination:'embed-support-platfolio-feedback-pf-1047-personal-reserved-5567cdde'},
    destination:'review-one-feedback-credit',
  }],
  ['embed-support-platfolio-feedback-pf-1047-reserve-team-2d8228ab/Review priority credits',{
    previous:{label:'Reserve from Fractal Synapse',kind:'submit',destination:'embed-support-platfolio-feedback-pf-1047-reserved-ca97b52e'},
    destination:'review-two-feedback-credits',
  }],
  ['embed-support-platfolio-feedback-pf-1047-team-credits-draft-672ba6fb/Review priority credits',{
    previous:{label:'Confirm allocation',kind:'submit',destination:'priority-credits-feedback-pf-1047-credit-review-team-credits-draft-confirmed-7d001fe5'},
    destination:'priority-credits-feedback-pf-1047-credit-review-team-credits-draft-d4a44b50',
  }],
  ['embed-support-platfolio-feedback-pf-1047-received-e7d48f61/Review priority credits',{
    previous:{label:'Review priority credits',kind:'open',destination:'embed-support-platfolio-feedback-pf-1047-team-credits-draft-reserved-ededf775',control:{role:'link',name:'Domains'}},
    destination:'review-one-feedback-credit',
  }],
  ['embed-support-platfolio-feedback-pf-1047-budget-changed-84eed29a/Open credit review',{
    previous:{label:'Reopen report',kind:'open',destination:'embed-support-platfolio-feedback-pf-1047-team-credits-draft-reserved-ededf775',control:{role:'link',name:'Domains'}},
    destination:'priority-credits-feedback-pf-1047-credit-review-team-credits-draft-stale-9f3dceeb',
  }],
]);

// A second read-only recovery path from the same failed upload, independent
// of the migration of Retry upload to Review operation.
export const uploadSettings={
  source:'dashboard-teams-product-engineering-apps-studio-web-environments-staging-deployments-build-9c1f4c2-78f5c3aa',
  destination:'failed-upload-settings',
  label:'Configuration',
};
