import { EndpointKeySource, IdentityConfigSchema, JwksIdentityProvider } from '../packages/contracts/src/identity.ts';
import { API_CLIENT_ID, REQUIRED_SCOPE } from './browser-auth.ts';

/** Check live realm tokens with the same verifier the control plane uses. */
export function smokeIdentityVerifier(issuer: string) {
  const config = IdentityConfigSchema.parse({ issuer, audience: API_CLIENT_ID });
  const keySource = new EndpointKeySource(config, fetch, issuer + '/protocol/openid-connect/certs');
  const verifier = new JwksIdentityProvider({ config, keySource });
  return async (token?: string) => {
    if (!token) return { status: 401, text: 'unauthenticated:no-credentials' };
    const result = await verifier.verifyAccessToken(token, { requiredScope: REQUIRED_SCOPE });
    if (result.ok) return { status: 200, text: JSON.stringify(result.claims) };
    return { status: result.code === 'scope' ? 403 : 401, text: 'unauthenticated:' + result.code };
  };
}
