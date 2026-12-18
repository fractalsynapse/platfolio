import { createPrivateKey, randomUUID } from 'node:crypto';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import { createServiceRelayKey, openServiceBindingCredential } from '../../../../packages/contracts/src/service-relay-crypto.ts';
import { readFleetTransport, runnerDocumentDigest, runnerRawKey, verifyFabricAssignment, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { executeFleetApp, reconcileFleetApp } from './app-execution.ts';
import { nvidiaRunnerGpus, runnerCapacity } from './capacity.ts';
import { fleetRunnerHttp } from './http.ts';

type Binding = { fleetId: string; runnerId: string; bindingRevision: number };

export function selectFleetAppWork(spec: SpecDocument, binding: Binding, issuerKey: string, signed: string, now = Date.now()) {
  const payload = verifyFabricAssignment(signed, issuerKey);
  if (!validateAgainst(spec, { $ref: '#/components/schemas/ServerFabricAssignment' }, payload).ok) return;
  const lease = payload as Model['ServerFabricAssignment'];
  if (lease.subject.kind !== 'app_environment' || lease.runnerId !== binding.runnerId ||
      lease.bindingRevision !== binding.bindingRevision || Date.parse(lease.expiresAt) <= now) return;
  return lease;
}

export async function runFleetAppWork(spec: SpecDocument, binding: Binding, options: {
  issuerKey: string;
  api: string;
  privateKey: string;
  lease: Model['ServerFabricAssignment'];
  initial: Model['SharedServerFleetObservation'];
  proxy: () => Model['SharedServerFleetProxyObservation'] | undefined;
  applyIngress: (recipe: Model['SharedServerFleetAppRecipe'], ports: Record<string, number>) => Promise<void>;
  root: string;
}) {
  const { lease, initial, issuerKey } = options;
  const key = createPrivateKey({ key: Buffer.from(options.privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  const call = fleetRunnerHttp(options.api, spec, binding, key);
  const sample = runnerCapacity('/var/lib', nvidiaRunnerGpus);
  const fence = new AbortController();
  const app = lease.subject;
  if (app.kind !== 'app_environment') throw new Error('A fleet app lease is required');
  let current = lease;
  let signedAssignment = '';
  let sequence = 0;
  let renewal: Promise<void> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  async function record(state: Model['ServerFabricPlacementEvent']['state'], observedDigest?: string) {
    const capacity = await sample() ?? initial.capacity;
    const proxy = options.proxy() ?? initial.proxy;
    const observation = { ...initial, capacity, proxy, observedAt: new Date().toISOString(), deployment: {
      assignmentId: lease.id, sequence: sequence + 1, state, ...(observedDigest ? { observedDigest } : {}),
    } };
    const receipt = await call('recordSharedServerFleetObservation', 'observations', observation, randomUUID()) as Model['SharedServerFleetObservationReceipt'];
    sequence++;
    if (state === 'started' || state === 'running') {
      const renewed = receipt.deployment?.renewedLease?.signedAssignment;
      const next = renewed && selectFleetAppWork(spec, binding, issuerKey, renewed);
      if (!next || !renewed || next.id !== lease.id || !sameAssignment(next, lease)) throw new Error('The placement renewal did not match the active lease');
      current = next;
      signedAssignment = renewed;
      if (deadline) clearTimeout(deadline);
      deadline = setTimeout(() => fence.abort(), Math.max(1, Date.parse(next.expiresAt) - Date.now()));
    }
  }

  try {
    if (lease.mode !== 'execute') {
      const signal = AbortSignal.timeout(Math.max(1, Date.parse(lease.expiresAt) - Date.now()));
      const active = await reconcileFleetApp(options.root, lease, signal);
      if (!active) { await record('uncertain'); return; }
      signal.throwIfAborted();
      await options.applyIngress(active.recipe, active.ports);
      signal.throwIfAborted();
      await record('verified', active.servicePlanDigest);
      return;
    }
    await record('started');
    timer = setInterval(() => {
      if (!renewal && !fence.signal.aborted) {
        renewal = record('running').catch(() => fence.abort()).finally(() => { renewal = undefined; });
      }
    }, 25_000);
    const placement = () => ({ placementId: lease.placementId, signedAssignment });
    const advertised = await call('getSharedServerFleetExecutionPlan', 'plan', undefined, undefined, placement()) as Model['SharedServerFleetExecutionPlan'];
    if (advertised.placementId !== lease.placementId || advertised.servicePlanDigest !== lease.servicePlanDigest) {
      throw new Error('The approved execution plan does not match this lease');
    }
    const response = await call('readSharedServerFleetRecipe', 'recipe', undefined, undefined,
      { ...placement(), link: advertised.plan.href }) as Model['SharedServerFleetRecipe'];
    if (response.placementId !== lease.placementId || response.operationId !== lease.operationId ||
        response.servicePlanDigest !== lease.servicePlanDigest || runnerDocumentDigest(response.recipe) !== lease.servicePlanDigest ||
        response.recipe.appId !== app.appId || response.recipe.environment !== app.environment ||
        runnerDocumentDigest(response.recipe.scope) !== runnerDocumentDigest(lease.scope)) throw new Error('The reviewed recipe was changed');
    const values: Record<string, string> = {};
    if (response.recipe.inputs.length) {
      const recipient = await createServiceRelayKey();
      const input = { servicePlanDigest: response.servicePlanDigest, ephemeralPublicKey: recipient.public.publicKey,
        inputRefs: response.recipe.inputs.map(input => input.ref) };
      const broker = advertised.inputBroker;
      let resolveInputs = call;
      let address = placement() as ReturnType<typeof placement> & { link?: string; authority?: string };
      if (broker) {
        const signed = readFleetTransport('inputs', broker.signedAuthority, issuerKey);
        if (!validateAgainst(spec, { $ref: '#/components/schemas/DelegatedServerFleetInputAuthorityClaims' }, signed).ok) {
          throw new Error('The delegated input broker was not signed by the fleet issuer');
        }
        const data = signed as Model['DelegatedServerFleetInputAuthorityClaims'];
        const origin = new URL(data.audience);
        if (origin.protocol !== 'https:' || origin.origin !== data.audience || data.fleetId !== binding.fleetId ||
            data.runnerId !== binding.runnerId || data.bindingRevision !== binding.bindingRevision || data.runnerPublicKey !== runnerRawKey(key) ||
            data.operationId !== lease.operationId || data.placementId !== lease.placementId || data.assignmentId !== lease.id ||
            data.servicePlanDigest !== lease.servicePlanDigest || runnerDocumentDigest(data.consumer) !== runnerDocumentDigest(lease.scope) ||
            Date.parse(data.expiresAt) <= Date.now() || Date.parse(data.expiresAt) > Date.parse(current.expiresAt)) {
          throw new Error('The delegated input broker does not match this placement');
        }
        resolveInputs = fleetRunnerHttp(origin.origin, spec, binding, key);
        address = { ...placement(), link: broker.link.href, authority: broker.signedAuthority };
      }
      const envelope = await resolveInputs('resolveSharedServerFleetInputs', 'inputs', input, randomUUID(), address) as Model['SharedServerFleetInputEnvelope'];
      const accepted = await openServiceBindingCredential(envelope.sealedInputs, recipient) as {
        operationId?: string; placementId?: string; assignmentId?: string; servicePlanDigest?: string;
        expiresAt?: string; teamId?: string; appId?: string; environment?: string; values?: Record<string, string>;
      } | undefined;
      if (!accepted?.values || accepted.assignmentId !== lease.id || accepted.placementId !== lease.placementId ||
          accepted.operationId !== lease.operationId || accepted.servicePlanDigest !== lease.servicePlanDigest ||
          accepted.expiresAt !== envelope.expiresAt || Date.parse(envelope.expiresAt) <= Date.now() ||
          accepted.teamId !== lease.scope.teamId || accepted.appId !== app.appId || accepted.environment !== app.environment ||
          Object.values(accepted.values).some(value => typeof value !== 'string' || !value)) {
        throw new Error('The sealed app inputs do not match this placement');
      }
      Object.assign(values, accepted.values);
    }
    const result = await executeFleetApp(options.root, current, response.recipe, values, fence.signal, options.applyIngress);
    clearInterval(timer);
    await renewal;
    fence.signal.throwIfAborted();
    await record('verified', result.servicePlanDigest);
  } catch {
    clearInterval(timer);
    await renewal;
    if (sequence && !fence.signal.aborted) await record('uncertain').catch(() => {});
    console.error('Fleet app placement requires reconciliation: ' + lease.placementId);
  } finally {
    clearInterval(timer);
    clearTimeout(deadline);
  }
}

function sameAssignment(left: Model['ServerFabricAssignment'], right: Model['ServerFabricAssignment']) {
  return runnerDocumentDigest({ ...left, expiresAt: right.expiresAt }) === runnerDocumentDigest(right);
}
