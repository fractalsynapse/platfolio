import { current } from '../../../fixtures/runtime/session.ts';
export function siteOrigin() { return current().state.installation.origin; }
// Session resolution belongs to the design middleware. Never redeem a browser cookie.
export function webSession(): never { throw new Error('The design site cannot contact the web session service'); }
export const signInMethodsPath = '/dashboard/account/sign-in-methods';
export function localSignIn(issuer: string) { return issuer === siteOrigin() + '/realms/platfolio'; }
export function rememberHubLink() { return new Response(null,{status:303,headers:{location:'/identity/link'}}); }
