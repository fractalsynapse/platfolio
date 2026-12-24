import { teamIdentityRealm, teamIdentityManager } from '../../../packages/contracts/src/team-identity.ts';

const managerRoles = ['manage-clients'];
const realm = {
  realm: teamIdentityRealm,
  displayName: 'Team applications',
  enabled: true,
  sslRequired: 'external',
  loginTheme: 'platfolio',
  registrationAllowed: false,
  duplicateEmailsAllowed: false,
  loginWithEmailAllowed: true,
  clients: [{
    clientId: teamIdentityManager, enabled: true, protocol: 'openid-connect', secret: '${PLATFOLIO_TEAM_OIDC_SECRET}',
    publicClient: false, standardFlowEnabled: false, directAccessGrantsEnabled: false, implicitFlowEnabled: false,
    serviceAccountsEnabled: true, defaultClientScopes: ['basic', 'roles', 'kc-admin-api'], fullScopeAllowed: false,
  }],
  clientScopeMappings: {
    'realm-management': [{ client: teamIdentityManager, roles: managerRoles }],
  },
  users: [{
    username: 'service-account-' + teamIdentityManager, enabled: true, serviceAccountClientId: teamIdentityManager,
    clientRoles: { 'realm-management': managerRoles },
  }],
};

process.stdout.write(JSON.stringify(realm) + '\n');
