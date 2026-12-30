import type {Screen} from './index.ts';

// These three terminal examples have no marketplace selection. The release
// continuation remains a separate indexed sign-in with step=resume.
type Action=NonNullable<Screen['actions']>[number];
export const identityMoves=new Map<string,{previous:Action;destination:string}>();
for (const id of ['keycloak-action-result','keycloak-session-expired','keycloak-auth-error']) {
  const label=id==='keycloak-session-expired'?'Resume sign-in':'Back to sign in';
  identityMoves.set(id+'/'+label,{
    previous:{label,kind:'open',destination:'realms-platfolio-protocol-openid-connect-auth-hub-7eb0ce91'},
    destination:'keycloak-sign-in',
  });
}

export const issuerRestarts = new Map([
  ['realms-platfolio-login-actions-authenticate-authorization-error-f85f7199','error'],
  ['realms-platfolio-login-actions-authenticate-session-expired-326e43da','timeout'],
  ['realms-platfolio-login-actions-required-action-password-updated-18ed3ea6','updated'],
]);
for(const [id,state] of issuerRestarts) {
  identityMoves.set(id+'/Hub sign-in',{
    previous:{label:'Hub sign-in',kind:state==='updated'?'open':'recovery',destination:'realms-platfolio-protocol-openid-connect-auth-hub-7eb0ce91'},
    destination:'keycloak-sign-in',
  });
}
