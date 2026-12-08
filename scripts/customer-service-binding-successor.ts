import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ServiceBindingSuccessorCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import { ServiceBindingCredentialSchema, type ServiceBindingSuccessorResult } from '../packages/contracts/src/service-binding-peer.ts';
import { makeIdentitySuccessorCheck, readIdentitySuccessorProof } from '../packages/workspaces/src/identity-successor.ts';
import type { privateRailwayExecution } from '../apps/control-plane/src/private-railway-execution.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { customerBindingScope, type BindingCheckpoint, type customerBindingTransport } from './customer-binding-transport.ts';
import { activateServiceBinding, type SuccessorJournal } from './customer-service-binding-activation.ts';
import { restoreServiceBinding } from './customer-service-binding-restoration.ts';

type Vault = ReturnType<typeof customerOpenBao>['identity'];
type Network = ReturnType<typeof customerBindingTransport>;
type Deliver = ReturnType<typeof privateRailwayExecution>['configureIdentitySuccessor'];
const conflict = { status: 409 } as const;
const unavailable = { status: 503 } as const;
const result = (body: ServiceBindingSuccessorResult) => ({ status: 200, body }) as const;

export function customerServiceBindingSuccessor(team: string, vault: Vault, deliver: Deliver, network: Network, now = Date.now) {
  const busy = new Set<string>();
  return async (input: ServiceBindingSuccessorCommand) => {
    const { target, environment, callback, installationId, requestId, approvalId, previous, deploymentId, mode, planId } = input;
    if (target.teamId !== team || !callback.startsWith('https://') || !input.providerApiOrigin.startsWith('https://') ||
        !previous.providerApiOrigin.startsWith('https://') || requestId === previous.requestId) return { status: 404 } as const;
    const activeScope = customerBindingScope({ ...input, ...previous });
    const candidateScope = customerBindingScope(input);
    const proofTarget = { installationId, teamId: team, appId: target.id, environment, deploymentId, callback, active: previous,
      candidate: { requestId, approvalId }, imageDigest: target.image.split('@').at(-1)! };
    const scope = createHash('sha256').update(JSON.stringify([activeScope, candidateScope, deploymentId, target.image, target.planHash, input.operationKey,
      target.artifact?.selection.descriptorDigest, target.build?.id])).digest('hex');
    const id = 'successor-' + createHash('sha256').update(target.id).digest('hex');
    const slot = id + '/' + environment;
    if (busy.has(slot)) return conflict;
    busy.add(slot);
    try {
      const known = await vault.read<SuccessorJournal>('state', id, environment);
      const restored = mode === 'stage' && known.grant?.restoration?.completedAt && known.grant.planId !== planId;
      const prior = known.grant?.scope === scope && !restored ? known.grant : undefined;
      if (known.grant && !prior && !restored && (mode !== 'stage' || !known.grant.activation?.retiredAt)) return conflict;
      if (restored && known.grant?.scope !== scope) return conflict;
      let version = known.version;
      const save = async (next: SuccessorJournal) => {
        await vault.write('state', id, environment, next, version);
        version++;
      };
      if (mode === 'activate' || mode === 'retire') return prior && input.preparationPlanId
        ? await activateServiceBinding({ ...input, preparationPlanId: input.preparationPlanId }, prior, proofTarget, save, vault, deliver, network, now) : conflict;
      if (mode === 'restore') return prior && input.preparationPlanId
        ? await restoreServiceBinding(input, prior, proofTarget, save, vault, deliver, network, now) : conflict;
      if (prior?.activation || prior?.restoration || mode === 'observe' && (!prior || prior.planId !== planId)) return conflict;
      const expired = prior && Date.parse(prior.check.expiresAt) <= now();
      if (prior && prior.planId !== planId && !expired) return conflict;
      if (expired && (mode === 'observe' || prior.planId === planId)) return result({ state: 'expired', expiresAt: prior.check.expiresAt });

      const active = (await vault.read<BindingCheckpoint>('state', previous.requestId, environment)).grant;
      const savedActive = ServiceBindingCredentialSchema.shape.configuration.safeParse((await vault.read('clients', previous.requestId, environment)).grant).data;
      if (active?.state !== 'placed' || active.scope !== activeScope || !savedActive || active.clientId !== savedActive.OIDC_CLIENT_ID ||
          savedActive.OIDC_REDIRECT_URI !== callback) return conflict;
      const live = () => network.verifyApp(callback, savedActive.OIDC_ISSUER, savedActive.OIDC_CLIENT_ID);
      const inspect = () => deliver(target, environment, callback, { mode: 'inspect' });
      const hosted = await inspect();
      if (prior?.hostedDeployment && prior.hostedDeployment !== hosted) return conflict;
      await live();
      const newAttempt = !prior || expired;
      const journal = newAttempt ? { scope, planId, check: makeIdentitySuccessorCheck(proofTarget, now()), previousDeployment: hosted } : prior;
      if (newAttempt) await save(journal);
      const readProof = () => readIdentitySuccessorProof(proofTarget, journal.check, network.request, now);

      async function observe(expected?: string) {
        const proof = await readProof();
        if (!proof) return;
        const current = await deliver(target, environment, callback, { mode: 'verify' });
        if (current === journal.previousDeployment || expected && current !== expected) return conflict;
        await live();
        if (!journal.hostedDeployment) await save({ ...journal, hostedDeployment: current });
        return result({ state: proof.verdict, observedAt: proof.observedAt, expiresAt: journal.check.expiresAt });
      }

      if (hosted !== journal.previousDeployment || journal.hostedDeployment) return await observe(journal.hostedDeployment ?? hosted) ?? unavailable;
      if (mode === 'observe') return unavailable;
      const auth = await network.credentials(installationId);
      if (!auth) return conflict;
      const peer = await network.send(input, 'place', auth.privateKey);
      if (!peer.output) return peer.status === 409 ? conflict : unavailable;
      const candidate = await network.open(input, peer.output, auth);
      if (!candidate || candidate.OIDC_ISSUER === savedActive.OIDC_ISSUER && candidate.OIDC_CLIENT_ID === savedActive.OIDC_CLIENT_ID) return conflict;
      const saved = await vault.read('clients', requestId, environment);
      if (saved.grant && !isDeepStrictEqual(saved.grant, candidate)) return conflict;
      if (!saved.grant) await vault.write('clients', requestId, environment, candidate, saved.version);
      if (!isDeepStrictEqual((await vault.read('clients', requestId, environment)).grant, candidate)) return unavailable;
      const { OIDC_ISSUER: issuer, OIDC_JWKS_URI: jwks, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: secret } = candidate;
      const deployed = await deliver(target, environment, callback, { mode: 'place', expectedDeploymentId: journal.previousDeployment,
        variables: { OIDC_SUCCESSOR_CLIENT: JSON.stringify({ issuer, jwks, clientId, secret, callback }), OIDC_SUCCESSOR_CHECK: JSON.stringify(journal.check) } });
      return await observe(deployed) ?? unavailable;
    } catch { return unavailable; }
    finally { busy.delete(slot); }
  };
}
