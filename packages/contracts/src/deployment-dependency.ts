import { z } from 'zod';

const outputName = z.string().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const dependencyVariable = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
const capabilityName = z.string().max(80).regex(/^[a-z][a-z0-9-]*@[1-9][0-9]*$/);
const dependencyMode = z.enum(['managed', 'shared', 'bundled']);
const modes = z.array(dependencyMode).min(1).max(3).refine(values => new Set(values).size === values.length);
const dependencyInput = z.strictObject({ service: outputName, input: dependencyVariable, output: outputName });

export const deploymentDependencyCapability = z.strictObject({
  capability: capabilityName,
  modes,
  outputs: z.record(outputName, z.enum(['value', 'secret']))
    .refine(outputs => Object.keys(outputs).length > 0 && Object.keys(outputs).length <= 100),
});

export const sharedCredentialOutputs = z.record(outputName.refine(name => name !== 'origin'), z.enum(['value', 'secret']))
  .refine(outputs => Object.keys(outputs).length <= 16 && Object.values(outputs).includes('secret'));
export type SharedCredentialOutputs = z.infer<typeof sharedCredentialOutputs>;
export const sharedCredentialProvisionerInput = 'SHARED_SERVICE_PROVISIONER_TOKEN';

export const appDependency = z.strictObject({
  id: outputName,
  capability: capabilityName,
  modes,
  bundledService: outputName.optional(),
  credentialOutputs: sharedCredentialOutputs.optional(),
  callbackPaths: z.array(z.string().max(200).regex(/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+$/)).min(1).max(8)
    .refine(values => new Set(values).size === values.length).optional(),
  inputs: z.array(dependencyInput).min(1).max(100),
}).refine(value => value.modes.includes('bundled') === Boolean(value.bundledService))
  .refine(({ credentialOutputs, callbackPaths, inputs, modes }) => !credentialOutputs ||
    modes.length === 1 && modes[0] === 'shared' && !callbackPaths &&
    inputs.every(({ output }) => output === 'origin' || Object.hasOwn(credentialOutputs, output)) &&
    Object.keys(credentialOutputs).every(output => inputs.some(input => input.output === output)))
  .transform(({ bundledService, callbackPaths, credentialOutputs, ...value }) => ({
    ...value, ...(bundledService === undefined ? {} : { bundledService }), ...(callbackPaths === undefined ? {} : { callbackPaths }),
    ...(credentialOutputs === undefined ? {} : { credentialOutputs }),
  }));

export const dependencySelections = z.array(z.strictObject({
  id: outputName,
  mode: dependencyMode,
  serviceRequestId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/).optional(),
}).refine(value => (value.mode === 'shared') === Boolean(value.serviceRequestId)))
  .max(32).refine(values => new Set(values.map(value => value.id)).size === values.length);

export const appDependencies = z.array(appDependency).max(32).superRefine((values, context) => {
  const ids = new Set<string>();
  const inputs = new Set<string>();
  const companions = new Set<string>();
  for (const value of values) {
    if (ids.has(value.id) || value.bundledService && companions.has(value.bundledService)) {
      context.addIssue({ code: 'custom', message: 'Each dependency and bundled service must be unique.' });
    }
    ids.add(value.id);
    if (value.bundledService) companions.add(value.bundledService);
    for (const mapping of value.inputs) {
      const key = JSON.stringify([mapping.service, mapping.input]);
      if (inputs.has(key)) context.addIssue({ code: 'custom', message: 'Each dependency input must have one owner.' });
      inputs.add(key);
    }
  }
});

export type DeploymentDependencyCapability = z.infer<typeof deploymentDependencyCapability>;
export type DependencyMode = z.infer<typeof dependencyMode>;
export type AppDependency = z.infer<typeof appDependency>;
export type DependencySelection = z.infer<typeof dependencySelections>[number];
export type DependencyInput = z.infer<typeof dependencyInput>;
export type DependencyInputPlacement = DependencyInput & { kind: 'value' | 'secret' };

export function serviceMatchesDependency(declared: string, version: string, capability: string) {
  const [name, generation] = capability.split('@');
  const legacySharedIdentity = declared === 'identity' && capability === 'oidc@1';
  return declared === capability || (declared === name || legacySharedIdentity) && version.split('.')[0] === generation;
}
