import { createHash, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { spokePackage } from '@platfolio/workspaces';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import { addressFingerprint, createWorkspaceReview, presentWorkspaceReview, type WorkspaceReview } from '@platfolio/workspaces/plan-review';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindOperatorReader } from './operator-reader.ts';

const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

export function bindWorkspaceReviews(contract: ProductContract, context: KernelContext, config: BootConfig, siteOrigin: string,
  installationId: string, connections: ReturnType<typeof workspaceConnections> | undefined) {
  const { store } = context;
  const secret = config.hubBootstrapKey;
  const release = spokePackage(config.installation?.configuration, config.build);
  const plan = bindProtectedOperation(contract, context, 'planSpokeChange', async ({ operator, path, body, headers }) => {
    const owner = { teamId: String(path.teamId), personId: operator.person.id };
    const member = await store.getTeamMember(owner.teamId, owner.personId);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    const intent = body as components['schemas']['SpokePlanInput'];
    if (intent.action !== 'launch') return { status: 422, reason: 'Choose a new private workspace to review a launch' };
    const email = operator.claims.emailVerified ? operator.claims.email : undefined;
    if (!email) return { status: 422, reason: 'Verify the owner email address before reviewing the launch' };
    if (!release || !secret) return { status: 503, reason: 'This hub has no verified private workspace installer' };
    if (release.id !== intent.packageReleaseId) return { status: 409, reason: 'The offered package changed. Review the current release.' };
    const connection = connections?.list(owner).find(({ id, status, allowedResources }) => id === intent.hostingConnectionId &&
      status === 'verified' && allowedResources?.includes(intent.providerWorkspace));
    if (!connection?.label) return { status: 422, reason: 'Authorize the Railway workspace before reviewing the launch' };
    if (!/^[a-z][a-z0-9-]{1,62}$/.test(intent.name)) return { status: 422, reason: 'Use a project name starting with a letter' };
    const ownerAddressFingerprint = addressFingerprint(secret, owner.personId, email);
    const record = createWorkspaceReview({ id: randomUUID(), actorId: owner.personId, teamId: owner.teamId, installationId, intent,
      release, workspaceName: connection.label, ownerAddressFingerprint, createdAt: new Date().toISOString() });
    const requestKey = hash(headers.get('Idempotency-Key'));
    const intentDigest = hash([installationId, ownerAddressFingerprint, record.intent, release.pin.digest]);
    const stored = await store.reserveWorkspaceReview({ id: record.id, actorId: owner.personId, teamId: owner.teamId, requestKey,
      intentDigest, digest: record.digest, expiresAt: record.expiresAt, document: record });
    if (!stored) return { status: 409, reason: 'This request key already refers to different launch details' };
    const view = presentWorkspaceReview(stored.document as WorkspaceReview, siteOrigin);
    return { status: 201, body: view, location: view.review!.href };
  });

  const reader = bindOperatorReader(contract, context, 'getPlan', async (personId, { path }) => {
    const stored = await store.readWorkspaceReview(String(path.planId), personId);
    if (!stored) return { status: 404 };
    return { status: 200, body: presentWorkspaceReview(stored.document as WorkspaceReview, siteOrigin) };
  });

  const approve = bindProtectedOperation(contract, context, 'approvePlan', async ({ operator, path, body }) => {
    const input = body as components['schemas']['ApprovalWrite'];
    const stored = await store.readWorkspaceReview(String(path.planId), operator.person.id);
    if (!stored) return { status: 404 };
    if (input.intendedExecutorGrantId) return { status: 422, reason: 'Launch this workspace from the first-party browser' };
    if (!release || release.id !== (stored.document as WorkspaceReview).intent.packageReleaseId) {
      return { status: 409, reason: 'The offered package changed. Request a new review.' };
    }
    const approved = await store.approveWorkspaceReview(stored.id, operator.person.id, input.digest, randomUUID(), new Date().toISOString());
    if (!approved?.approvalId) return { status: 409, reason: 'The reviewed package changed or the review expired' };
    return { status: 200, body: { id: approved.approvalId, planId: approved.id, digest: approved.digest, expiresAt: approved.expiresAt } };
  });

  return { routes: [plan, approve], reader };
}
