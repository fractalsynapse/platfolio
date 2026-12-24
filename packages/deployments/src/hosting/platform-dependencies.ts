import { readFileSync } from 'node:fs';
import { digestBytes } from '../../../kernel/src/plugin-loader.ts';
import { oidcHosting } from './oidc-dependency.ts';
import { treeDxHosting } from './treedx-dependency.ts';

// Both spoke processes load these adapters from the same control-plane image.
export const platformDeploymentDependencies = [
  { dependency: oidcHosting, moduleDigest: digestBytes(readFileSync(new URL('./oidc-dependency.ts', import.meta.url))) },
  { dependency: treeDxHosting, moduleDigest: digestBytes(readFileSync(new URL('./treedx-dependency.ts', import.meta.url))) },
];
