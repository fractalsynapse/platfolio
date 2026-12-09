import type { privateRailwayExecution } from '../apps/control-plane/src/private-railway-execution.ts';
import type { ServiceBindingSuccessorCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import { ServiceBindingCredentialSchema, type ServiceBindingSuccessorResult } from '../packages/contracts/src/service-binding-peer.ts';
import { makeIdentitySuccessorCheck, readIdentitySuccessorProof, type IdentitySuccessorTarget } from '../packages/workspaces/src/identity-successor.ts';
import { customerBindingScope, type BindingCheckpoint, type customerBindingTransport } from './customer-binding-transport.ts';
import type { SuccessorJournal } from './customer-service-binding-activation.ts';
import type { customerOpenBao } from './customer-openbao.ts';

type Vault = ReturnType<typeof customerOpenBao>['identity'];
type Deliver = ReturnType<typeof privateRailwayExecution>['configureIdentitySuccessor'];
type Network = ReturnType<typeof customerBindingTransport>;
const conflict = { status: 409 } as const;
const unavailable = { status: 503 } as const;
const success = (body: ServiceBindingSuccessorResult) => ({ status: 200, body }) as const;

export async function restoreServiceBinding(input: ServiceBindingSuccessorCommand, journal: SuccessorJournal, scope: IdentitySuccessorTarget,
  save: (next: SuccessorJournal) => Promise<void>, vault: Vault, deliver: Deliver, network: Network, now: () => number) {
  const { target, environment, callback, installationId, previous, requestId, planId } = input;
  const { activation, restoration, hostedDeployment: staged } = journal;
  if (input.mode !== 'restore' || journal.planId !== input.preparationPlanId || !staged ||
      (activation && activation.planId !== planId) || (restoration && restoration.planId !== planId)) return conflict;
  if (activation?.retirementStarted) return success({ state: 'irreversible', expiresAt: activation.check.expiresAt });
  if (restoration?.completedAt) {
    if (!restoration.deploymentId || await deliver(target, environment, callback, { mode: 'verify' }) !== restoration.deploymentId) return conflict;
    return success({ state: 'restored', observedAt: restoration.completedAt, expiresAt: restoration.check.expiresAt, deploymentId: restoration.deploymentId });
  }

  const former = { ...input, ...previous };
  const checkpoint = (await vault.read<BindingCheckpoint>('state', previous.requestId, environment)).grant;
  const format = ServiceBindingCredentialSchema.shape.configuration;
  const original = format.safeParse((await vault.read('clients', previous.requestId, environment)).grant).data;
  if (checkpoint?.scope !== customerBindingScope(former) || checkpoint.state !== 'placed' || !original ||
      original.OIDC_REDIRECT_URI !== callback || checkpoint.clientId !== original.OIDC_CLIENT_ID) return conflict;
  const inspect = () => deliver(target, environment, callback, { mode: 'inspect' });
  const hosted = await inspect();
  const auth = await network.credentials(installationId);
  if (!auth) return conflict;
  const peer = await network.send(former, 'check', auth.privateKey);
  if (peer.output?.state !== 'placed' || peer.output.clientId !== original.OIDC_CLIENT_ID) return unavailable;

  const recoveryTarget = (from: string): IdentitySuccessorTarget => ({ ...scope, activation: { planId, hostedDeploymentId: from,
    issuer: original.OIDC_ISSUER, clientId: original.OIDC_CLIENT_ID } });
  if (!restoration) {
    const known = activation?.hostedDeployment ?? activation?.challengeFrom ?? staged;
    if (hosted !== known) {
      // A provider can finish activation after the worker loses the response.
      if (!activation || activation.hostedDeployment) return conflict;
      const candidate = format.safeParse((await vault.read('clients', requestId, environment)).grant).data;
      if (!candidate || candidate.OIDC_REDIRECT_URI !== callback) return conflict;
      const activationTarget = { ...scope, activation: { planId, hostedDeploymentId: activation.challengeFrom,
        issuer: candidate.OIDC_ISSUER, clientId: candidate.OIDC_CLIENT_ID } };
      if (!(await readIdentitySuccessorProof(activationTarget, activation.check, network.request, now))) return conflict;
    }
  }
  // Renew the recovery challenge only while the same pre-restore deployment is still observed.
  const newCheck = !restoration || (hosted === restoration.from && Date.parse(restoration.check.expiresAt) <= now());
  const attempt = newCheck ? { planId, from: hosted, check: makeIdentitySuccessorCheck(recoveryTarget(hosted), now()) } : restoration;
  if (newCheck) await save({ ...journal, restoration: attempt });
  let deployed = hosted;
  if (hosted === attempt.from) {
    deployed = await deliver(target, environment, callback, { mode: 'activate', expectedDeploymentId: hosted,
      variables: { ...original, OIDC_SUCCESSOR_CLIENT: '{}', OIDC_SUCCESSOR_CHECK: JSON.stringify(attempt.check) } });
  }
  if (deployed === attempt.from ||
      !(await readIdentitySuccessorProof(recoveryTarget(attempt.from), attempt.check, network.request, now)) ||
      await deliver(target, environment, callback, { mode: 'verify' }) !== deployed) return unavailable;
  await network.verifyApp(callback, original.OIDC_ISSUER, original.OIDC_CLIENT_ID);
  const completedAt = new Date(now()).toISOString();
  await save({ ...journal, restoration: { ...attempt, completedAt, deploymentId: deployed } });
  return success({ state: 'restored', observedAt: completedAt, expiresAt: attempt.check.expiresAt, deploymentId: deployed });
}
