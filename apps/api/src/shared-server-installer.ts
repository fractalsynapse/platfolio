import { randomUUID, type KeyObject } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { admittedFleetRelease } from '../../../integrations/server/src/fleet/admitted-release.ts';
import type { prepareFleetDownload, takeFleetDownload, verifyFleetLauncher } from '../../../integrations/server/src/fleet/shared-fleet-installer.ts';
import { fleetInstallerFilename } from '../../../integrations/server/src/fleet/installer-filename.ts';
import { currentFleetEnrollment } from '../../../integrations/server/src/fleet/server-runner-discovery.ts';
import { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model, type runnerNativeTrust } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { identifyOperator, type Operator } from './operator.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';
import { runnerIntegrationScope } from './server-native-release.ts';

type Installation = Omit<Model['ServerRunnerIssuerScope'], 'teamId'>;
type Policy = NonNullable<ReturnType<typeof runnerNativeTrust>>['publishers'];
type Handlers = { admittedFleetRelease: typeof admittedFleetRelease; prepareFleetDownload: typeof prepareFleetDownload;
  takeFleetDownload: typeof takeFleetDownload; verifyFleetLauncher: typeof verifyFleetLauncher };

const stepUp = { status: 403, code: 'verification_required', reason: 'Confirm your sign-in before downloading this installer.' } as const;

export function sharedServerInstallerRoutes(contract: ProductContract, context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>,
  installation: Installation, site: string, api: string, issuerKey: KeyObject, publishers: Policy,
  assetRequest: typeof fetch = fetch, clock = Date.now) {
  const state = serverRunnerState(context.store.serverRunners, installation.installationId, api, clock);
  const prepareName = 'prepareSharedServerFleetInstaller';
  const downloadName = 'downloadSharedServerFleetInstaller';
  const operation = contract.operations.get(downloadName)!;
  if (operation.contributionOwner !== '@platfolio/server' || !operation.security.includes('InteractiveOperator')) {
    throw new Error('The Server fleet installer does not match the approved contract');
  }
  const preparePath = operationPath(contract.base, contract.operations.get(prepareName)!);
  const required = declaredParameters(contract.api, operation);

  async function actor(team: string, operator: Operator) {
    if (operator.claims.clientId !== 'platfolio-web') return { status: 403 } as const;
    const member = await context.store.getTeamMember(team, operator.person.id);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    if (!operator.claims.sessionId) return { status: 403 } as const;
    const email = operator.claims.emailVerified ? operator.claims.email : undefined;
    if (installation.installationRole === 'hub' && !email) return stepUp;
    return { status: 200 as const, id: operator.person.id, sessionDigest: runnerDocumentDigest([operator.claims.issuer, operator.claims.sessionId]),
      ...(email ? { email } : {}) };
  }
  async function run<T>(team: string, operationId: string,
    action: (handlers: Handlers, distribution: NonNullable<Awaited<ReturnType<typeof verifyFleetLauncher>>>,
      pinRevision: number) => Promise<T>) {
    const scope = { ...installation, teamId: team };
    return runtime.use(runnerIntegrationScope(scope), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
      const release = await context.store.runtimeIntegrations.release(pin.releaseId);
      if (!release?.evidence.manifest.platfolioIntegration.productContribution?.operationIds.includes(operationId)) return;
      const handlers = (binding as { fleet?: Handlers }).fleet;
      const artifact = handlers?.admittedFleetRelease(release.id, release.evidence);
      if (!handlers || !artifact) return;
      const distribution = await handlers.verifyFleetLauncher(Object.values(artifact.native), publishers, assetRequest);
      if (distribution) return action(handlers, distribution, pin.revision);
    });
  }
  const prepare = bindProtectedOperation(contract, context, prepareName, async ({ operator, path, body, headers }) => {
    const team = String(path.teamId);
    const person = await actor(team, operator);
    if (person.status !== 200) return person;
    const input = body as Model['SharedServerFleetInstallerInput'];
    if (input.action === 'bootstrap_updater') return { status: 422, reason: 'Updater bootstrap has no verified local migration for this host yet.' };
    try {
      const result = await run(team, prepareName, (handlers, distribution, revision) =>
        state.change(team, person.id, ({ managed }, now) => managed.sharedFleet?.activationRevision !== revision ? { status: 412 } as const :
          input.action === 'replace_enrollment' && managed.sharedFleet?.enrollment?.activationRevision !== revision ? { status: 412 } as const :
          (input.action === 'replace_enrollment' || !currentFleetEnrollment(managed, now)) &&
            !bootstrapDisclosureExpiry(operator.claims.authenticatedAt, now) ? stepUp :
          handlers.prepareFleetDownload(managed, randomUUID(), input.expectedRevision, headers.get('Idempotency-Key')!, person,
            { api, site, operationPath: preparePath.replace(':teamId', encodeURIComponent(team)) }, issuerKey, distribution, contract.api, now,
            input.action === 'replace_enrollment' ? input.expectedEnrollmentGeneration : undefined)))
        ?? { status: 422, reason: 'Enable a reviewed Server release with verified native assets.' };
      // Published Server revisions can still return the historical generation-based name.
      return 'body' in result ? { ...result, body: { ...result.body, filename: fleetInstallerFilename } } : result;
    } catch { return { status: 503, reason: 'The signed Server launcher could not be verified.' }; }
  });
  const download = { method: operation.method, path: operationPath(contract.base, operation), async request(request: Request, groups: Groups) {
    try {
      const identified = await identifyOperator(context, request);
      if (identified.status !== 200) return productProblem(identified.status);
      const parameters = validateParameters(contract.api, required, groups);
      if (!parameters.valid) return productProblem(400);
      const { teamId, downloadId } = parameters.input.path as { teamId: string; downloadId: string };
      const person = await actor(teamId, identified.operator);
      if (person.status !== 200) return productProblem(person.status);
      const result = await run(teamId, downloadName, (handlers, distribution, revision) =>
        state.change(teamId, person.id, ({ managed }, now) => managed.sharedFleet?.activationRevision !== revision ? { status: 412 } as const :
          handlers.takeFleetDownload(managed, downloadId, person, issuerKey, distribution, contract.api, now)));
      if (!result) return productProblem(404);
      if (!('body' in result)) return productProblem(result.status);
      return new Response(result.body, { headers: { 'Content-Type': 'application/x-sh', 'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="' + fleetInstallerFilename + '"', 'X-Content-Type-Options': 'nosniff' } });
    } catch { return productProblem(412); }
  } };
  return [prepare, download];
}
