import { z } from 'zod';
import { integrationPackageName, integrationVersion } from './runtime-integration.ts';

export const privateIntegrationNpmSelection = z.strictObject({
  teamId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  name: integrationPackageName,
  version: integrationVersion,
});
export const privateIntegrationNpmGrant = z.strictObject({
  name: integrationPackageName,
  token: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/),
});
export const privateIntegrationNpmArtifact = z.strictObject({
  bytes: z.base64().min(1).max(22_369_624),
  integrity: z.string().regex(/^sha512-[A-Za-z0-9+/]{86}==$/),
});
