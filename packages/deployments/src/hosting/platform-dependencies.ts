import { readFileSync } from 'node:fs';
import { digestBytes } from '../../../kernel/src/plugin-loader.ts';
import { oidcHosting } from './oidc-dependency.ts';

// Both spoke processes use the same team identity capability implementation.
export const platformDeploymentDependencies = [
  { dependency: oidcHosting, moduleDigest: digestBytes(readFileSync(new URL('./oidc-dependency.ts', import.meta.url))) },
];
