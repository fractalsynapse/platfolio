// The two entry points share the package form. Both the route taken and
// the exact validation response are part of a historical screen's identity.
export const packageEntries={
  integrations:'dashboard-teams-workspace-marketplace-integrations-storefront-spoke-2c5b0e5e',
  installed:'dashboard-teams-product-engineering-marketplace-integrations-installed-43a83234'
} as const;
export const packageResults={
  '@northline/dns@1.3.0':{
    integrations:'dashboard-teams-product-engineering-marketplace-integrations-npm-validated-c6fc3ef5',
    installed:'dashboard-teams-workspace-marketplace-integrations-storefront-import-validated-6b371c5a'
  },
  '@northline/dns@0.8.0':{
    integrations:'dashboard-teams-product-engineering-marketplace-integrations-npm-blocked-1b294afb',
    installed:'dashboard-teams-workspace-marketplace-integrations-storefront-import-incompatible-b2689598'
  }
} as const;
export function packageHistory(pkg:keyof typeof packageResults,id:string) {
  const pair=packageResults[pkg];
  const entry=pair.installed===id?'installed':pair.integrations===id?'integrations':undefined;
  if (!entry) throw Error('Unknown npm validation destination '+id);
  return {entry,source:packageEntries[entry],matches:Object.values(pair),
    status:pkg==='@northline/dns@0.8.0'?422:201};
}
