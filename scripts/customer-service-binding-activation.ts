import { createHash } from 'node:crypto';
import type { privateRailwayExecution } from '../apps/control-plane/src/private-railway-execution.ts';
import type { ServiceBindingSuccessorCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import { ServiceBindingCredentialSchema, type ServiceBindingSuccessorResult } from '../packages/contracts/src/service-binding-peer.ts';
import { makeIdentitySuccessorCheck, readIdentitySuccessorProof, type IdentitySuccessorCheck, type IdentitySuccessorTarget } from '../packages/workspaces/src/identity-successor.ts';
import { customerBindingScope, type BindingCheckpoint, type customerBindingTransport } from './customer-binding-transport.ts';
import type { customerOpenBao } from './customer-openbao.ts';

type Activation = {
  planId: string;
  challengeFrom: string;
  check: IdentitySuccessorCheck;
  policyTag: string;
  hostedDeployment?: string;
  retirementStarted?: boolean;
  retiredAt?: string;
};
export type SuccessorJournal = { scope: string; planId: string; check: IdentitySuccessorCheck; previousDeployment: string;
  hostedDeployment?: string; activation?: Activation; restoration?: { planId: string; from: string; check: IdentitySuccessorCheck;
    completedAt?: string; deploymentId?: string } };
type Command = ServiceBindingSuccessorCommand & { preparationPlanId: string };
type Vault = ReturnType<typeof customerOpenBao>['identity'];
type Deliver = ReturnType<typeof privateRailwayExecution>['configureIdentitySuccessor'];
type Network = ReturnType<typeof customerBindingTransport>;
const conflict = { status: 409 } as const;
const unavailable = { status: 503 } as const;
const success = (body: ServiceBindingSuccessorResult) => ({ status: 200, body }) as const;

export async function activateServiceBinding(input: Command, preparation: SuccessorJournal, scope: IdentitySuccessorTarget,
  save: (next: SuccessorJournal) => Promise<void>, vault: Vault, deliver: Deliver, network: Network, now: () => number) {
  const { target, environment, callback, installationId, requestId, previous, planId, mode } = input;
  const { hostedDeployment: stagedDeployment, activation: prior } = preparation;
  if (preparation.restoration || preparation.planId !== input.preparationPlanId || !stagedDeployment || (prior && prior.planId !== planId) ||
      (!prior && mode === 'retire')) return conflict;

  const readClient = async (id: string) => ServiceBindingCredentialSchema.shape.configuration.safeParse(
    (await vault.read('clients', id, environment)).grant).data;
  const successor = await readClient(requestId);
  if (!successor || successor.OIDC_REDIRECT_URI !== callback) return conflict;
  const former = { ...input, ...previous };
  const formerScope = customerBindingScope(former);
  const formerState = await vault.read<BindingCheckpoint>('state', previous.requestId, environment);
  if (formerState.grant?.scope !== formerScope || (!prior?.retirementStarted && formerState.grant.state !== 'placed')) return conflict;
  const inspect = () => deliver(target, environment, callback, { mode: 'inspect' });
  const hosted = await inspect();
  const live = () => network.verifyApp(callback, successor.OIDC_ISSUER, successor.OIDC_CLIENT_ID);
  const targetFor = (challengeFrom: string) => ({ ...scope, activation: { planId, hostedDeploymentId: challengeFrom,
    issuer: successor.OIDC_ISSUER, clientId: successor.OIDC_CLIENT_ID } });
  const expires = (check: IdentitySuccessorCheck) => Date.parse(check.expiresAt) <= now();
  const record = (activation: Activation) => save({ ...preparation, activation });

  if (prior?.hostedDeployment && prior.hostedDeployment !== hosted) return conflict;
  let policyTag = prior?.policyTag;
  if (!prior) {
    const original = await readClient(previous.requestId);
    if (hosted !== stagedDeployment || !original || original.OIDC_REDIRECT_URI !== callback || formerState.grant.clientId !== original.OIDC_CLIENT_ID) return conflict;
    await network.verifyApp(callback, original.OIDC_ISSUER, original.OIDC_CLIENT_ID);
    const confirmed = await readIdentitySuccessorProof(scope, preparation.check, network.request, now);
    if (confirmed?.verdict !== 'verified') return conflict;
    policyTag = confirmed.policyTag;
  }
  if (!policyTag) return conflict;

  const retired = (at: string, check: IdentitySuccessorCheck, deploymentId: string) =>
    success({ state: 'retired', observedAt: at, expiresAt: check.expiresAt, deploymentId });
  if (prior?.retiredAt) {
    if (!prior.hostedDeployment) return conflict;
    await live();
    return retired(prior.retiredAt, prior.check, prior.hostedDeployment);
  }

  const refresh = prior?.hostedDeployment === hosted && expires(prior.check) && mode === 'activate' && !prior.retirementStarted;
  const newCheck = !prior || refresh;
  let activation = newCheck ? { planId, challengeFrom: hosted, policyTag,
    check: makeIdentitySuccessorCheck(targetFor(hosted), now(), preparation.check.policyKey) } : prior;
  if (newCheck) await record(activation);
  const expired = expires(activation.check);
  const { check, challengeFrom } = activation;
  if (expired && !activation.retirementStarted) return success({ state: 'expired', expiresAt: check.expiresAt });

  let current = hosted;
  if (!activation.hostedDeployment && current === challengeFrom) {
    if (mode !== 'activate') return conflict;
    current = await deliver(target, environment, callback, { mode: 'activate', expectedDeploymentId: challengeFrom,
      variables: { ...successor, OIDC_SUCCESSOR_CLIENT: '{}', OIDC_SUCCESSOR_CHECK: JSON.stringify(check) } });
  }
  if (current === challengeFrom || await deliver(target, environment, callback, { mode: 'verify' }) !== current) return conflict;
  await live();
  const observation = expired ? undefined : await readIdentitySuccessorProof(targetFor(challengeFrom), check, network.request, now);
  const proof = observation && observation.policyTag !== activation.policyTag ? { ...observation, verdict: 'account_mismatch' as const } : observation;

  if (!activation.hostedDeployment) {
    if (!proof) return unavailable;
    activation = { ...activation, hostedDeployment: current };
    await record(activation);
  }
  if (mode === 'activate' || proof && proof.verdict !== 'verified' || !activation.retirementStarted && !proof) {
    return proof ? success({ state: proof.verdict, observedAt: proof.observedAt, expiresAt: check.expiresAt }) : unavailable;
  }

  const auth = await network.credentials(installationId);
  if (!auth) return conflict;
  if (await inspect() !== current) return conflict;
  const successorScope = customerBindingScope(input);
  const checkpoint = await vault.read<BindingCheckpoint>('state', requestId, environment);
  if (checkpoint.grant && (checkpoint.grant.scope !== successorScope || checkpoint.grant.state !== 'placed' ||
      checkpoint.grant.clientId !== successor.OIDC_CLIENT_ID)) return conflict;
  if (!checkpoint.grant) await vault.write('state', requestId, environment,
    { scope: successorScope, state: 'placed', clientId: successor.OIDC_CLIENT_ID }, checkpoint.version);

  if (!activation.retirementStarted) {
    if (expires(check)) return success({ state: 'expired', expiresAt: check.expiresAt });
    activation = { ...activation, retirementStarted: true };
    await record(activation);
  }
  const operationKey = createHash('sha256').update(JSON.stringify(['retire-identity-predecessor', formerScope])).digest('hex');
  const { output } = await network.send({ ...former, operationKey }, 'revoke', auth.privateKey);
  if (output?.state !== 'revoked') return unavailable;
  await live();
  if (await inspect() !== current) return conflict;
  await vault.deleteClient(previous.requestId, environment);
  if ((await vault.read('clients', previous.requestId, environment)).grant) return unavailable;
  if (formerState.grant.state !== 'revoked') await vault.write('state', previous.requestId, environment,
    { scope: formerScope, state: 'revoked' }, formerState.version);
  const at = new Date(now()).toISOString();
  await record({ ...activation, retiredAt: at });
  return retired(at, check, current);
}
