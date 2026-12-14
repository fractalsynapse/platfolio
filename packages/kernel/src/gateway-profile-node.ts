import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RuntimeInstallationRole } from '../../contracts/src/installation-runtime.ts';
import { composeGatewayProfile, gatewayProfiles, type GatewayProfile } from './gateway-profile.ts';

const profiles = new Map<RuntimeInstallationRole, GatewayProfile>();

export function gatewayProfile(role: RuntimeInstallationRole) {
  const cached = profiles.get(role);
  if (cached) return cached;
  const read = (path: string) => {
    const source = new URL('../profiles/' + path, import.meta.url);
    return readFileSync(existsSync(source) ? source : resolve('packages/kernel/profiles', path), 'utf8');
  };
  const profile = composeGatewayProfile(role, read('cordis.yml'), read(gatewayProfiles[role] + '/cordis.patch.yml'));
  profiles.set(role, profile);
  return profile;
}
