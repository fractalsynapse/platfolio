import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { customerLaunch } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import type { ReadConnection } from '@platfolio/deployments/reviews';
import { prepareHandoverSubject } from '@platfolio/deployments/handover-subject';
import { registryHandover } from '@platfolio/deployments/registry-handover';
import { buildImageName, SpokeVerifiedBuildSchema } from '../../../packages/contracts/src/spoke-registry-key.ts';
import type { bindAppDomains } from './app-domains.ts';
import type { bindSpokeAcquisitions } from './spoke-acquisitions.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Types = components['schemas'];
export function bindAppHandover(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string,
  worker: ReturnType<typeof customerLaunch>, connection: ReadConnection, acquisitions?: ReturnType<typeof bindSpokeAcquisitions>,
  domains?: ReturnType<typeof bindAppDomains>) {
  const prepare = prepareHandoverSubject(context.store, {
    connection,
    async domains(address) {
      if (!domains) return [];
      const page = await domains.list(address, 100);
      if (page.status === 200 && !page.body.nextCursor) return page.body.items;
    },
    async images({ target, address }) {
      if (target.teamId !== worker.teamId) return;
      if (target.artifact) {
        const receiptId = target.artifact.receiptId;
        if (!receiptId) return;
        const read = await acquisitions?.readRetention(address, receiptId);
        const retained = read?.status === 200 && read.body.status === 'verified_offline' && read.body.pin;
        if (retained) return Object.fromEntries((retained.images ?? []).flatMap(({ service, digest, repository }) =>
          repository ? [[service, buildImageName({ digest, repository }) + '@' + digest]] : []));
        return;
      }
      if (!target.build) return;
      const previous = target.build.images;
      const report = await worker.call('registry-verify-build', { app: target.name, artifacts: previous.map(({ repository, ...image }) => ({
        ...image, repository: repository.slice(repository.indexOf('/') + 1),
      })) });
      const found = report.ok ? SpokeVerifiedBuildSchema.safeParse(report.body).data : undefined;
      if (found?.artifacts.length !== previous.length || !previous.every((image) => found.artifacts.some(({ service, digest, repository }) =>
        service === image.service && digest === image.digest && repository === image.repository))) return;
      return Object.fromEntries(found.artifacts.map((image) => [image.service, buildImageName(image) + '@' + image.digest]));
    },
  });
  const handover = registryHandover(context.store, prepare, installationId, siteOrigin);
  const scope = (personId: string, path: Record<string, unknown>) => ({
    personId, teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment),
  });
  const address = (personId: string, path: Record<string, unknown>) => ({
    ...scope(personId, path), id: String(path.handoverId), installationId,
  });
  return {
    ...handover,
    reader: bindOperatorReader(contract, context, 'getAppHandover', async (personId, { path }, operator) =>
      operator?.claims.clientId !== 'platfolio-web' ? { status: 403 } : handover.read(address(personId, path))),
    routes: [
      bindProtectedOperation(contract, context, 'planAppHandover', ({ operator, path, body, headers }) =>
        handover.plan(scope(operator.person.id, path), body as Types['AppHandoverInput'], headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'recordAppHandoverVerification', ({ operator, path, body }) =>
        handover.confirm(address(operator.person.id, path), body as Types['AppHandoverVerificationInput'])),
    ],
  };
}
