import { randomBytes } from 'node:crypto';
import { SHARED_IDENTITY_RELEASE } from '../../../../packages/manifest/src/template-catalog.ts';
import { seedKeycloakServiceAccount } from './keycloak-service-account.ts';

export const sharedIdentityOrigin = 'https://shared-fixture.up.railway.app';

export function sharedIdentityRealm(port: number) {
  const loopback = 'http://127.0.0.1:' + port;
  const username = 'fixture-admin';
  const password = randomBytes(32).toString('base64url');
  const account = { realm: 'starter-apps', clientId: 'shared-identity-manager', clientSecret: randomBytes(32).toString('base64url') };
  return {
    origin: loopback,
    apiEnv: { PLATFOLIO_TEST_SHARED_IDENTITY_ORIGIN: loopback },
    browserEnv: { PLAYWRIGHT_SHARED_IDENTITY_ACCOUNT: JSON.stringify(account) },
    compose: { image: SHARED_IDENTITY_RELEASE.image, ports: ['127.0.0.1:' + port + ':8080'],
      environment: { KC_BOOTSTRAP_ADMIN_USERNAME: username, KC_BOOTSTRAP_ADMIN_PASSWORD: password, JAVA_OPTS_KC_HEAP: '-Xms128m -Xmx1024m' },
      command: ['start-dev', '--http-enabled=true', '--hostname=' + sharedIdentityOrigin] },
    seed: () => seedKeycloakServiceAccount({ origin: loopback, username, password, ...account }),
  };
}
