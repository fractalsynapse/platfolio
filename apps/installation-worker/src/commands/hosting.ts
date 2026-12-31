import { isR2Input, r2Input } from '../../../../packages/contracts/src/app-provider-integrations.ts';
import { customerDeploymentCommands } from '@platfolio/deployments/hosting/customer-deployment-commands';
import { releaseSwitchBlockers } from '../../../../packages/contracts/src/marketplace-release-update.ts';
import { sealServiceBindingCredential } from '../../../../packages/contracts/src/service-relay-crypto.ts';
import { recoveryBlockers } from '../../../../packages/contracts/src/marketplace-recovery.ts';
import { runPrivateImageChange } from '@platfolio/deployments/hosting/private-railway-execution';
import { dependencyProvisioning } from '@platfolio/deployments/hosting/dependency-provisioning';
import { dependencyRenewal } from '@platfolio/deployments/hosting/dependency-renewal';
import type { DeploymentDependencyService } from '../../../../packages/kernel/src/deployment-dependencies.ts';
import { registryAlias } from '../runtime.ts';
import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime, SpokeHosting } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime & SpokeHosting,
  'hosting' | 'gatewayOrigin' | 'registryRetention' | 'bao' | 'team' | 'teamIdentity'> & { deploymentDependencies: DeploymentDependencyService };

// Provider exceptions can quote credentials. Log only known labels from the placement code.
const dependencyFailure = new Map([
  ['The connected workspace grant is unavailable.', 'workspace credential'],
  ['The approved Railway target changed.', 'workspace scope'],
  ['Load the exact reviewed Cordis deployment dependency adapter.', 'adapter pin'],
  ['Configure the spoke team identity realm before deploying this application.', 'team identity configuration'],
  ['Use an approved running credential provider from this workspace.', 'credential provider approval'],
  ['Use the verified provider HTTPS origin.', 'credential provider origin'],
  ['Set up the credential provider in this workspace before applying the deployment.', 'provider credential unavailable in Vault'],
  ['The approved service could not issue credentials for this binding.', 'provider credential issuance'],
  ['Application issuer discovery did not match its configured realm', 'issuer discovery'],
  ['Keycloak did not issue a client management grant', 'manager authentication'],
  ['The delegated application realm manager could not be verified.', 'manager verification'],
  ['The delegated realm authority does not cover the reviewed definition and callbacks.', 'binding authority'],
  ['OIDC outputs and callbacks must use the reviewed public service.', 'public callback'],
  ['The installed OIDC binding changed.', 'binding checkpoint'],
  ['Keycloak refused the approved public client.', 'client registration'],
  ['The Keycloak client does not match the approved public PKCE registration.', 'client verification'],
  ['OpenBao could not read the provider grant', 'vault read'],
  ['OpenBao could not save the provider grant', 'vault write'],
  ['The plan images do not match this acquisition', 'retained image plan'],
  ['The existing service source did not match this acquired release', 'existing service image'],
]);

function blocked(error: unknown, allowed: object) {
  if (!(error instanceof Error) || !('code' in error) || typeof error.code !== 'string' ||
      !Object.hasOwn(allowed, error.code)) throw error;
  return { code: error.code };
}

export function registerHosting(on: RegisterCommand, dependencies: Dependencies,
  bind: Parameters<typeof customerDeploymentCommands>[2]) {
  const { hosting, gatewayOrigin, registryRetention, bao, team } = dependencies;
  const deploy = customerDeploymentCommands(team, hosting, bind, bao);
  const provision = dependencyProvisioning(bao, dependencies.deploymentDependencies, dependencies.teamIdentity);
  const renewDependencies = dependencyRenewal(bao, provision);
  on('hosting-fleet-sealed-inputs', async ({ body }, reply) => {
    const { teamId, appId, environment, inputs, ephemeralPublicKey, assignmentId, expiresAt,
      placementId, operationId, servicePlanDigest, managedPostgres } = body;
    if (team !== teamId || Date.parse(expiresAt) <= Date.now()) return reply(404, null);
    const current = body.r2 && await bao.readR2Grant({ teamId, appId, environment });
    if (body.r2 && (!current || current.version !== body.r2.vaultRevision || current.grant.service !== body.r2.service ||
        current.grant.bucket !== body.r2.bucket || 'https://' + current.grant.accountId + '.r2.cloudflarestorage.com' !== body.r2.endpoint)) {
      return reply(422, null);
    }
    const bucket = current && body.r2 && { ...current.grant, endpoint: body.r2.endpoint, region: 'auto' };
    const values: Record<string, string> = {};
    if (managedPostgres && (inputs.filter(input => input.service === managedPostgres).length !== 1 ||
        !inputs.some(input => input.service === managedPostgres && input.variable === 'POSTGRES_PASSWORD' && input.required !== false))) {
      return reply(422, null);
    }
    for (const { ref, service, variable, required } of inputs) {
      const value = managedPostgres && service === managedPostgres
        ? await bao.fleetPostgresPassword({ appId, environment, id: managedPostgres })
        : isR2Input(variable)
        ? bucket?.service === service ? bucket[r2Input[variable]] : undefined
        : await bao.appSecrets.read({ appId, environment, name: variable }, service);
      if (!value) {
        if (required === false) continue;
        return reply(422, null);
      }
      values[ref] = value;
    }
    const sealedInputs = await sealServiceBindingCredential({ id: assignmentId, algorithm: 'x25519-sealed-box-v1', publicKey: ephemeralPublicKey },
      { assignmentId, placementId, operationId, servicePlanDigest, expiresAt, teamId, appId, environment, values });
    return reply(200, { placementId, operationId, servicePlanDigest, expiresAt, sealedInputs });
  });
  on('hosting-staging-release', async (command, reply) => {
    const { target, plan, previous, bindingVariables, recovery, readOnly } = command.body;
    try { reply(200, await hosting.switchStagingRelease(target, plan, previous, bindingVariables, recovery, readOnly)); }
    catch (error) {
      reply(409, blocked(error, { ...recoveryBlockers, ...releaseSwitchBlockers }));
    }
  });
  on([
    'hosting-rollback-images',
    'hosting-stage-build',
    'hosting-promote-build',
    'hosting-promote-release',
  ], async (command, reply) => {
    try { reply(200, await runPrivateImageChange(hosting, command)); }
    catch (error) {
      reply(409, blocked(error, { ...recoveryBlockers, ...releaseSwitchBlockers }));
    }
  });
  on('hosting-app-backups', async (command, reply) => {
    try { reply(200, await hosting.backups(command.body)); }
    catch (error) {
      reply(409, blocked(error, recoveryBlockers));
    }
  });
  on('hosting-recovery-inventory', async (command, reply) => {
    const { target, plan, pin, verifyImages, probe } = command.body;
    try {
      const inventory = await hosting.readRecoveryInventory(target, plan, pin, async (artifact) => {
        if (!gatewayOrigin) return;
        const local = await (verifyImages ? registryRetention?.recoveryCopy(artifact) : registryRetention?.deploymentCopy(artifact));
        return local && new Map(local.images.map(({ published, retained }) => [published, registryAlias(gatewayOrigin, retained)]));
      }, probe);
      reply(200, inventory);
    } catch (error) {
      reply(409, blocked(error, recoveryBlockers));
    }
  });
  on('hosting-recovery-apply', async (command, reply) => {
    try {
      reply(200, await hosting.restoreRecovery(command.body, async (artifact) => Boolean(await registryRetention?.recoveryCopy(artifact))));
    } catch (error) {
      reply(409, blocked(error, { ...recoveryBlockers, ...releaseSwitchBlockers }));
    }
  });
  on('hosting-redeploy-reviewed', async (command, reply) => {
    reply(200, await hosting.redeployReviewed(command.body, renewDependencies));
  });
  on(['hosting-retained-lifecycle', 'hosting-environment-removal'], async (command, reply) => {
    try {
      reply(200, await hosting.retainedLifecycle(command.body));
    } catch (error) {
      reply(409, blocked(error, recoveryBlockers));
    }
  });
  on('hosting-volume-check', async (command, reply) => {
    reply(200, await hosting.verifyVolumes(command.body));
  });
  on('hosting-volume-choices', async (command, reply) => {
    const choices = await hosting.listVolumes(command.body).catch(() => undefined);
    reply(choices ? 200 : 503, choices ?? null);
  });
  on([
    'hosting-apply',
    'hosting-observe',
    'hosting-app-domains',
    'hosting-remove',
    'hosting-redeploy',
    'hosting-secret-presence',
    'hosting-draft-secret-presence',
    'hosting-draft-secret-save',
    'hosting-secret-place',
  ], async (command, reply) => {
    if (command.action === 'hosting-apply' && command.body.oidc) {
      return reply(422, { message: 'Review the current Cordis deployment dependency bindings.' });
    }
    if (command.action === 'hosting-apply' && command.body.dependencies) {
      const { target, plan, dependencies: { operatorIssuer, placements } } = command.body;
      if (target.teamId !== team) return reply(404, null);
      if (typeof hosting.applyDependencyPlan !== 'function') return reply(422, { message: 'Enable a hosting release that supports deployment dependencies.' });
      let phase = 'workspace authorization';
      try {
        const result = await hosting.applyDependencyPlan(target, plan, async () => {
          phase = 'dependency preparation';
          const prepared = await provision(target, plan, placements, { operatorIssuer });
          phase = 'hosting apply and verification';
          return prepared;
        });
        if (!result.verified && result.failures.length) {
          const codes = [...new Set(result.failures.map(({ code }) => code))].filter(code => /^[a-z][a-z-]{1,62}$/.test(code));
          console.warn('Reviewed app deployment failed provider verification' + (codes.length ? ' (' + codes.join(', ') + ').' : '.'));
        }
        return reply(200, result);
      } catch (error) {
        const detail = error instanceof Error ? dependencyFailure.get(error.message) : undefined;
        console.warn('Reviewed app deployment stopped during ' + phase + (detail ? ' (' + detail + ').' : '.'));
        return reply(200, { instanceId: target.id, planHash: plan.planHash, verified: false, noop: false, services: [], domains: [],
          failures: [{ step: 'dependencies', code: 'dependency-unavailable', message: 'The worker could not verify the approved dependency placement.' }] });
      }
    }
    const outcome = await deploy(command);
    reply(outcome.status, outcome.body);
  });
}
