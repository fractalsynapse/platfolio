import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AppAccessGrantInspectionSchema, AppAccessGrantPageSchema, AppAccessInviteResultSchema, AppAccessWorkerReadSchema,
  appAccessAuthorityPath, type AppAccessGrantIntent } from '../packages/contracts/src/app-access-authority.ts';
import type { AppAccessWorkerCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import type { ServiceBindingCredentialSchema } from '../packages/contracts/src/service-binding-peer.ts';
import { customerAppAccessAuthority } from '../packages/deployments/src/hosting/customer-app-access-authority.ts';
import { customerBindingScope } from '../packages/deployments/src/hosting/customer-binding-transport.ts';
import type { customerOpenBao } from '../packages/deployments/src/hosting/customer-openbao.ts';

export async function verifyAppAccessWorker(input: {
  command: AppAccessWorkerCommand; configuration: ReturnType<typeof ServiceBindingCredentialSchema.parse>['configuration'];
  appOrigin: string; deploymentId: string;
  vault: ReturnType<typeof customerOpenBao>['identity']; readRunningImage: () => string;
}) {
  const { command, configuration, appOrigin, vault, deploymentId, readRunningImage } = input;
  const { requestId, environment } = command;
  // Seed the consumer's checkpoint after opening the real provider's sealed credential.
  await vault.write('clients', requestId, environment, configuration, 0);
  await vault.write('state', requestId, environment, { scope: customerBindingScope(command), state: 'placed', clientId: configuration.OIDC_CLIENT_ID }, 0);
  const authority = new URL(appAccessAuthorityPath, command.callback).href;
  let requests = 0;
  const execute = customerAppAccessAuthority(command.target.teamId, { identity: vault }, async (target, environment, callback) => {
    assert.deepEqual(target, command.target);
    assert.equal(environment, command.environment);
    assert.equal(callback, command.callback);
    assert.equal(readRunningImage(), target.image);
    return deploymentId;
  }, async (url, options) => {
    // Map only the reviewed HTTPS app address to the isolated local container.
    assert.equal(url, authority);
    requests++;
    return fetch(appOrigin + appAccessAuthorityPath, options);
  });
  async function confirmed(intent?: AppAccessGrantIntent, approvedDeployment?: string) {
    const response = await execute(command, intent, approvedDeployment);
    assert.equal(response.status, 200, `Worker authority: ${intent?.action ?? 'read'}`);
    assert.ok(response.body);
    assert.ok(!JSON.stringify(response.body).includes(configuration.OIDC_CLIENT_SECRET), 'Remove the credential from worker output');
    return response.body;
  }

  const access = AppAccessWorkerReadSchema.parse(await confirmed());
  assert.equal(access.issuer, configuration.OIDC_ISSUER);
  assert.equal(access.state, 'observed');
  assert.deepEqual(access.policy, { mode: 'invite_only', roles: ['app-member'], enrollment: 'verified' });
  const invite = { action: 'invite', role: 'app-member', address: 'worker-invite@example.test', idempotencyKey: randomUUID() } as const;
  assert.equal((await execute({ ...command, approvalId: randomUUID() }, invite)).status, 409);
  assert.equal(requests, 1, 'Another binding approval must not reach the app');
  const { grant } = AppAccessInviteResultSchema.parse(await confirmed(invite));
  assert.equal(grant.status, 'pending');
  assert.deepEqual(AppAccessInviteResultSchema.parse(await confirmed(invite)).grant, grant);
  const list = { action: 'list', limit: 25 } as const;
  assert.deepEqual(AppAccessGrantPageSchema.parse(await confirmed(list)).items, [grant]);
  const inspection = AppAccessGrantInspectionSchema.parse(await confirmed({ action: 'inspect_grant', id: grant.id }));
  assert.equal(inspection.hostingDeploymentId, deploymentId);
  const revoke = { action: 'revoke_grant', id: grant.id, revision: inspection.revision, operationId: randomUUID(),
    approvedUntil: new Date(Date.now() + 60_000).toISOString() } as const;
  const beforeRevocation = requests;
  assert.equal((await execute(command, revoke, 'different-deployment')).status, 409);
  assert.equal(requests, beforeRevocation, 'A stale deployment review must not reach the app');
  const revoked = AppAccessGrantInspectionSchema.parse(await confirmed(revoke, deploymentId));
  assert.equal(revoked.grant.status, 'revoked');
  assert.equal(revoked.revocationId, revoke.operationId);
  assert.deepEqual(await confirmed(revoke, deploymentId), revoked);
  assert.deepEqual(AppAccessGrantPageSchema.parse(await confirmed(list)).items, [revoked.grant]);
}
