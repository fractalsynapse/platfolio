import type { ProductContract } from '@platfolio/api-contract/product';
import { installationBootstrap, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureDigest, bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { addressFingerprint, type WorkspaceReview } from '@platfolio/workspaces/plan-review';
import { readInstallationSetupStatus } from '../../../packages/contracts/src/installation-setup-status.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindWorkspaceBootstrap(contract: ProductContract, context: KernelContext, config: BootConfig, request: typeof fetch) {
  const key = config.hubBootstrapKey;
  const bootstrap = key && installationBootstrap(key);
  const { store } = context;

  return bindProtectedOperation(contract, context, 'revealSpokeBootstrap', async ({ operator, path, headers }) => {
    const teamId = String(path.teamId);
    const spokeId = String(path.spokeId);
    const actorId = operator.person.id;
    const membership = await store.getTeamMember(teamId, actorId);
    if (!membership.ok) return { status: 404 };
    if (membership.value.role !== 'owner') return { status: 403 };
    const row = await store.getInstallationJournal(teamId, actorId, spokeId);
    if (!row?.packageReleaseId || row.removedAt || !row.managedFirstSignIn?.includes('production')) return { status: 404 };
    const saved = await store.readWorkspaceReview(spokeId, actorId);
    const launch = saved?.document as WorkspaceReview | undefined;
    if (!launch || !('ownerAddressFingerprint' in launch) || !saved?.approvalId) return { status: 404 };
    if (!key || !bootstrap) return { status: 503 };
    const email = operator.claims.emailVerified ? operator.claims.email : undefined;
    if (!email || addressFingerprint(key, actorId, email) !== launch.ownerAddressFingerprint) {
      return { status: 403, reason: 'Use the verified hub account that launched this private workspace' };
    }
    const expiresAt = bootstrapDisclosureExpiry(operator.claims.authenticatedAt, Date.now());
    if (!expiresAt) return { status: 403, code: 'verification_required', reason: 'Confirm your hub sign-in to reveal the temporary password' };
    const origin = row.environments.find(({ name }) => name === 'production')?.apiOrigin;
    if (!origin || row.state !== 'ready') return { status: 409, reason: 'Finish verifying the private workspace before first sign-in' };
    const digest = bootstrapDisclosureDigest(spokeId, actorId, headers.get('Idempotency-Key')!);
    const refused = { status: 409, reason: 'The temporary password was already shown. Use the password from the original setup browser.' } as const;
    if (row.bootstrapDisclosure && (row.bootstrapDisclosure.digest !== digest || Date.parse(row.bootstrapDisclosure.expiresAt) <= Date.now())) return refused;
    const status = await readInstallationSetupStatus(origin, request).catch(() => undefined);
    if (!status) return { status: 503, reason: 'Could not confirm the private workspace’s sign-in status. Try again.' };
    if (!status.smtpRequired || !status.temporaryPasswordActive) return { status: 409, reason: 'The first sign-in password has been retired' };
    if (Date.parse(expiresAt) <= Date.now()) return { status: 403, code: 'verification_required', reason: 'Confirm your hub sign-in to reveal the temporary password' };
    let disclosure = row.bootstrapDisclosure;
    if (!disclosure) {
      const claim = { digest, expiresAt };
      disclosure = await store.saveInstallationJournal({ ...row, version: row.version + 1, bootstrapDisclosure: claim })
        ? claim : (await store.getInstallationJournal(teamId, actorId, spokeId))?.bootstrapDisclosure;
    }
    if (disclosure?.digest !== digest || Date.parse(disclosure.expiresAt) <= Date.now()) return refused;
    return { status: 200, body: { username: email, temporaryPassword: bootstrap.password(row, 'production'),
      expiresAt: disclosure.expiresAt } };
  });
}
