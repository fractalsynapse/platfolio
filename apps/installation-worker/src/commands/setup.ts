import { setupUnavailable as replyError } from '../commands.ts';
import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime, SpokeHosting } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime & SpokeHosting,
  'bao' | 'oauth' | 'project' | 'workspace' | 'team'>;

export function registerSetup(on: RegisterCommand, dependencies: Dependencies, passiveConnection = false) {
  const { bao, oauth, project, workspace, team } = dependencies;
  on('setup', async (command, reply) => {
    const openBao = await bao.status();
    const openBaoAutoUnseal = await bao.autoUnseal().catch(() => undefined);
    const grant = passiveConnection && !command.body?.vaultOnly && openBao === 'ready'
      ? (await bao.readGrant().catch(() => undefined))?.grant : undefined;
    const access = !passiveConnection && !command.body?.vaultOnly && openBao === 'ready'
      ? await oauth.connectionDetails().catch(() => undefined) : undefined;
    const railway = command.body?.vaultOnly ? undefined : openBao !== 'ready' ? 'connect'
      : passiveConnection ? !grant ? 'connect' : 'disconnectedBy' in grant ? 'revoked' : 'connected' : await oauth.connection();
    const railwayTarget = project ?? workspace ?? (grant && 'kind' in grant ? grant.workspaceId : undefined);
    const identityPolicyNeedsRecovery = command.body?.identityPolicy && openBao === 'ready' &&
      await bao.identityPolicyNeedsRecovery().catch(() => false);
    reply(200, { openBao, railway: railway === 'revoked' ? 'connect' : railway, workerKey: bao.publicKey, canWipeData: !project,
      ...(railway === 'revoked' ? { railwayDisconnected: true } : {}),
      ...(railway && railwayTarget ? { railwayTarget } : {}),
      ...(access ? { railwayAccess: access.details } : grant && !('disconnectedBy' in grant)
        ? { railwayAccess: { method: 'kind' in grant ? 'workspace_token' : 'oauth' } } : {}),
      ...(access && 'access' in access ? { railwayTokenAccess: access.access } : {}),
      ...(openBaoAutoUnseal ? { openBaoAutoUnseal } : {}),
      ...(identityPolicyNeedsRecovery ? { identityPolicyNeedsRecovery } : {}) });
  });
  on('initialize', async (command, reply) => {
    reply(200, { recovery: await bao.initialize(command.body.publicKey) });
  });
  on('unlock', async (command, reply) => {
    await bao.unlock(command.body.recovery, command.body.migrate); reply(200, null);
  });
  on('vault-recovery', async (command, reply) => {
    await bao.recover(command.body.action, command.body.encryptedHandoff);
    reply(200, { verified: command.body.action === 'initialize' ? Boolean(bao.recoveryFile()) : await bao.status() === 'ready' });
  });
  on('vault-recovery-file', async (_command, reply) => {
    const encryptedRecovery = bao.recoveryFile();
    reply(encryptedRecovery ? 200 : 404, encryptedRecovery ? { encryptedRecovery } : null);
  });
  on('authorize', async (_command, reply) => {
    if (await bao.status() !== 'ready') { reply(503, replyError); return; }
    reply(200, { authorizationUrl: await oauth.begin() });
  });
  on('callback', async (command, reply) => {
    reply(200, await oauth.complete(command.body));
  });
  on('railway-workspace-token', async (command, reply) => {
    if (await bao.status() !== 'ready') { reply(503, replyError); return; }
    const result = await oauth.setWorkspaceToken(team, command.body);
    reply(200, result);
  });
  on('railway-disconnect-target', async (_command, reply) => {
    const target = await oauth.disconnectTarget();
    reply(target ? 200 : 409, target ?? null);
  });
  on('railway-disconnect', async (command, reply) => {
    reply(200, await oauth.disconnect(command.body.revision, command.body.resource, command.body.planId));
  });
}
