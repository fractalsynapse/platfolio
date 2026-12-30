import type {Screen} from './index.ts';

type Action=NonNullable<Screen['actions']>[number];
// Preserve the original controls. Preserve account history across links and writes.
export const historyMoves=new Map<string,{previous:Action;destination:string}>();
historyMoves.set('dashboard-teams-fractalsynapse-publishing-integrations-store-empty-78babe69/Submit integration',{
  previous:{label:'Submit integration',kind:'open',destination:'dashboard-teams-fractalsynapse-publishing-integrations-store-submit-f57a68d4',
    control:{role:'link',name:'Submit integration'}},
  destination:'fractal-first-integration-submit',
});
historyMoves.set('dashboard-teams-product-engineering-apps-starter-web-environments-production-domains-integration-dns-verified-7a542645/Add custom domain',{
  previous:{label:'Add custom domain',kind:'open',destination:'dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-domains-add-72f79a63'},
  destination:'starter-web-production-add-domain',
});
historyMoves.set('dashboard-teams-fractalsynapse-development-invoice-refunded-21fa6cfa/Development subscriptions',{
  previous:{"label":"Development subscriptions","destination":"dashboard-teams-fractalsynapse-development-3146f801","kind":"open","control":{"role":"link","name":"Development subscriptions","region":"content"}},
  destination:'fractal-development-november-refund',
});
historyMoves.set('dashboard-teams-fractalsynapse-development-invoices-3a4cccdb/Development subscriptions',{
  previous:{"label":"Development subscriptions","destination":"dashboard-teams-fractalsynapse-development-3146f801","kind":"open","control":{"role":"link","name":"Development subscriptions","region":"content"}},
  destination:'fractal-development-january-unpaid',
});
historyMoves.set('dashboard-teams-fractalsynapse-seller-new-offer-3340f7bb/Save draft',{
  previous:{"label":"Save draft","destination":"dashboard-teams-fractalsynapse-seller-draft-saved-4eb7af27","kind":"submit"},
  destination:'fractal-saved-release-draft',
});
historyMoves.set('dashboard-teams-fractalsynapse-seller-new-service-offer-47e3aca2/Save draft',{
  previous:{"label":"Save draft","destination":"dashboard-teams-fractalsynapse-seller-draft-saved-4eb7af27","kind":"submit"},
  destination:'fractal-saved-service-draft',
});
historyMoves.set('dashboard-teams-product-engineering-apps-new-inspect-file-781f5b2c/Configure hosting',{
  previous:{label:'Configure hosting',kind:'open',destination:'dashboard-teams-product-engineering-apps-new-configure-compose-cee40263'},
  destination:'workbench-hosting-from-file',
});
historyMoves.set('dashboard-teams-product-engineering-apps-new-inspect-ef88add0/Configure hosting',{
  previous:{label:'Configure hosting',kind:'open',destination:'dashboard-teams-product-engineering-apps-new-configure-compose-cee40263'},
  destination:'workbench-hosting-from-repository',
});
