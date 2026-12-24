export const teamIdentityRealm = 'platfolio-apps';
export const teamIdentityManager = 'platfolio-app-client-manager';

export function teamIdentityIssuer(operatorIssuer: string) {
  const origin = new URL(operatorIssuer).origin;
  return origin + '/realms/' + teamIdentityRealm;
}
