import { createHmac } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import { installationBootstrap, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureDigest, bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { workspaceServiceAddress } from '@platfolio/workspaces/domains';
import { addressFingerprint, type WorkspaceReview } from '@platfolio/workspaces/plan-review';
import { readInstallationSetupStatus } from '../../../packages/contracts/src/installation-setup-status.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindWorkspaceBootstrap(contract: ProductContract, context: KernelContext, config: BootConfig, request: typeof fetch) {
  const key = config.hubBootstrapKey;
  const bootstrap = key && installationBootstrap(key);
  const { store } = context;

  const disclose = (purpose: 'owner' | 'identity-admin') => bindProtectedOperation(contract, context,
    purpose === 'owner' ? 'revealSpokeBootstrap' : 'revealSpokeIdentityAdmin', async ({ operator, path, headers }) => {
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
    const production = row.environments.find(({ name }) => name === 'production');
    const identity = purpose === 'identity-admin';
    const origin = identity ? production?.providerOrigins?.identity : production?.apiOrigin;
    const consoleOrigin = identity && workspaceServiceAddress(row, 'identity')?.url;
    if (!origin || row.state !== 'ready') return { status: 409, reason: 'Finish verifying the private workspace before first sign-in' };
    const digest = bootstrapDisclosureDigest(spokeId, actorId, headers.get('Idempotency-Key')!);
    const refused = { status: 409, reason: 'The temporary password is reserved for the original setup browser. Return there and confirm hub sign-in.' } as const;
    const field = identity ? 'identityAdminDisclosure' : 'bootstrapDisclosure';
    const existing = row[field];
    if (identity && !consoleOrigin) return { status: 409, reason: 'The identity console address is unavailable' };
    const initialAdmin = identity && await bootstrap.verifier(row, 'production', 'identity-admin');
    const temporary = initialAdmin ? await readIdentityAdminStatus(origin, initialAdmin.verifier, request).catch(() => undefined)
      : await readInstallationSetupStatus(origin, request)
        .then(({ smtpRequired, temporaryPasswordActive }) => smtpRequired && temporaryPasswordActive).catch(() => undefined);
    if (temporary === undefined) return { status: 503, reason: 'Could not confirm the private workspace’s sign-in status. Try again.' };
    if (temporary === null) return { status: 409, reason: 'No managed Identity administrator password is available' };
    if (!temporary) return { status: 409, reason: 'The first sign-in password has been retired' };
    if (existing && existing.digest !== digest) return refused;
    if (Date.parse(expiresAt) <= Date.now()) return { status: 403, code: 'verification_required', reason: 'Confirm your hub sign-in to reveal the temporary password' };
    let disclosure = existing;
    if (!disclosure || Date.parse(disclosure.expiresAt) <= Date.now()) {
      const claim = { digest, expiresAt };
      disclosure = await store.saveInstallationJournal({ ...row, version: row.version + 1, [field]: claim })
        ? claim : (await store.getInstallationJournal(teamId, actorId, spokeId))?.[field];
    }
    if (disclosure?.digest !== digest || Date.parse(disclosure.expiresAt) <= Date.now()) return refused;
    return { status: 200, body: { username: identity ? 'admin' : email, temporaryPassword: bootstrap.password(row, 'production', purpose),
      ...(consoleOrigin ? { consoleUrl: new URL('/admin/master/console/', consoleOrigin).href } : {}),
      expiresAt: disclosure.expiresAt } };
  });
  return [disclose('owner'), disclose('identity-admin')];
}

async function readIdentityAdminStatus(origin: string, verifier: string, request: typeof fetch): Promise<boolean | null> {
  if (!/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(origin)) throw new Error('The private Identity origin is invalid');
  const token = createHmac('sha256', Buffer.from(verifier, 'base64')).update('platfolio-identity-admin-status-v1').digest('base64url');
  const result = await request(origin + '/realms/platfolio/platfolio-account-email/identity-administrator', {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(4000),
  });
  if (result.status === 404) return null;
  if (!result.ok) throw new Error('Identity administrator status is unavailable');
  const projection = await result.json() as { temporaryPasswordActive?: unknown } | null;
  if (typeof projection?.temporaryPasswordActive !== 'boolean') throw new Error('Invalid Identity administrator status');
  return projection.temporaryPasswordActive;
}
