import { runnerTlsPreferenceAvailable } from './runner-dns-runtime.ts';
import { randomUUID } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { openManagedRollout } from '../../../packages/workspaces/src/managed-server-runners.ts';
import { missing, stamp, type serverRunnerState } from '../../../packages/workspaces/src/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../packages/workspaces/src/server-runner-wire.ts';
import type { Operator } from './operator.ts';

export type ManagedRunnerReview = { kind: 'managed-server-runner-rollout'; plan: Model['Plan']; createdAt: string };
type Issuer = Omit<Model['ServerRunnerIssuerScope'], 'teamId'>;
type NativeResolver = (scope: Model['ServerRunnerIssuerScope'], releaseId: string, platform: Model['ServerRunnerInstallerPlatform']) =>
  Promise<Model['ServerRunnerNativePackage'] | undefined>;

const stale = { status: 412 } as const;
const stepUp = { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to approve this Server runner rollout.' } as const;
const certificate = { mode: 'existing_certificate', certificateSlot: 'server-cert', keySlot: 'server-key' } as const;
const acmeAgreement = 'https://letsencrypt.org/documents/LE-SA-v1.8-July-06-2026.pdf';
const acmeAgreementDigest = 'sha256:c1eada0acf76df53dc00cf2396f2ed26d966552c953881dd39ceb2e28c135759';

function privateAddressInFabric(address: string, settings: Model['ServerFabricSettings']) {
  const family = isIP(address);
  if (!family) return false;
  const kind = family === 4 ? 'ipv4' : 'ipv6';
  const limits = new BlockList();
  for (const cidr of settings.privateRanges) {
    const [start, bits] = cidr.split('/') as [string, string];
    if (isIP(start) === family) limits.addSubnet(start, Number(bits), kind);
  }
  return limits.check(address, kind);
}

export function managedRunnerReviews(context: KernelContext, ledger: ReturnType<typeof serverRunnerState>,
  issuer: Issuer, site: string, api: string, native: NativeResolver,
  dnsChoices: ((scope: Model['ServerRunnerIssuerScope']) => Promise<Model['ServerRunnerDnsChoice'][]>) | undefined,
  resolveOAuth: ReturnType<typeof import('./cloudflare-runner-oauth.ts').cloudflareRunnerOAuth>['resolve'] | undefined,
  clock = Date.now) {
  const scope = (teamId: string) => ({ ...issuer, teamId });
  async function dnsPolicyAllowed(team: string, tls: Model['ServerRunnerTlsPreference'], owner: string) {
    if (tls.mode === 'existing_certificate') return true;
    if (!runnerTlsPreferenceAvailable(await dnsChoices?.(scope(team)) ?? [], issuer.installationRole, tls)) return false;
    return issuer.installationRole === 'hub' ? Boolean(await resolveOAuth?.(team, tls, owner)) : owner.endsWith('.' + tls.zoneName);
  }
  const fresh = (operator: Operator) => operator.claims.clientId === 'platfolio-web' &&
    Boolean(bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock()));

  function view(review: ManagedRunnerReview, rollout: Model['ServerRunnerRollout']): Model['Operation'] {
    const state = rollout.state === 'succeeded' ? 'succeeded' : rollout.state === 'cancelled' ? 'cancelled' :
      rollout.state === 'paused' ? 'waiting' : 'applying';
    return { id: rollout.id, scope: review.plan.scope, planId: review.plan.id, action: review.plan.action, state,
      createdAt: review.createdAt, blockers: rollout.firstBlocker ? [rollout.firstBlocker] : [],
      evidence: rollout.targets.filter(target => target.state === 'ready').map(target =>
        ({ source: 'provider', freshness: 'current', result: 'verified', reference: target.target.hostname })),
      link: { rel: 'operation', href: site + '/dashboard/operations/' + rollout.id } };
  }

  return {
    async preview(team: string, actor: string, fabricId: string, input: Model['ServerRunnerRolloutInput'], requestKey: string) {
      const membership = await context.store.getTeamMember(team, actor);
      if (!membership.ok) return missing;
      if (membership.value.role !== 'owner') return { status: 403 } as const;
      const { managed } = await ledger.read(team);
      const fabric = managed.fabrics[fabricId];
      if (!fabric) return missing;
      if (fabric.revision !== input.expectedFabricRevision || (managed.tls?.revision ?? 0) !== input.expectedTlsPolicyRevision) return stale;
      const labels = input.targets.map(target => target.label);
      const waves = input.waves.flat();
      if (new Set(labels).size !== labels.length || labels.length !== waves.length || new Set(waves).size !== waves.length ||
          !waves.every(label => labels.includes(label)) || new Set(input.targets.map(target => target.privateAddress)).size !== labels.length ||
          new Set(input.targets.map(target => target.workspaceDomain)).size !== labels.length ||
          !input.targets.every(target => privateAddressInFabric(target.privateAddress, fabric.settings))) return { status: 422 } as const;
      const request = runnerDocumentDigest(['runner-rollout', requestKey]);
      const intentDigest = runnerDocumentDigest([issuer, team, fabricId, input]);
      const prior = await context.store.findWorkspaceReviewByRequest(team, actor, request);
      if (prior) {
        const document = prior.document as ManagedRunnerReview;
        return document.kind === 'managed-server-runner-rollout' && prior.intentDigest === intentDigest
          ? { status: 201, body: document.plan } as const : { status: 409 } as const;
      }
      const targets: Model['ServerRunnerProfileTarget'][] = [];
      for (const intent of input.targets) {
        if (input.action !== 'enroll' || intent.runnerId) return { status: 422, reason: 'Review a new enrollment for each unregistered host.' } as const;
        if (Object.values(managed.runners).some(runner => ['pending_approval', 'checking', 'ready'].includes(runner.receipt.state) &&
            (runner.target.privateAddress === intent.privateAddress || runner.target.workspaceDomain === intent.workspaceDomain))) {
          return { status: 409, reason: 'This address or certificate suffix already belongs to a runner.' } as const;
        }
        const pkg = await native(scope(team), input.integrationReleaseId, intent.platform);
        if (!pkg) return { status: 422, reason: 'Select an approved Server release with a verified installer for this host.' } as const;
        const tls = intent.override ?? managed.tls?.defaultPreference ?? certificate;
        const proofOwner = tls.mode === 'dns_01' ? '_acme-challenge.' + intent.workspaceDomain : undefined;
        if (proofOwner && !await dnsPolicyAllowed(team, tls, proofOwner)) {
          return { status: 422, reason: 'Choose an active DNS connection for the target certificate suffix.' } as const;
        }
        targets.push({ targetId: randomUUID(), scope: scope(team), fabricId, label: intent.label, hostname: intent.hostname,
          privateAddress: intent.privateAddress, workspaceDomain: intent.workspaceDomain, issuer: site, api, package: pkg,
          tls, tlsSource: intent.override ? 'rollout_override' : 'team_default', tlsPolicyRevision: input.expectedTlsPolicyRevision,
          tlsOverrideRevision: 0, ...(intent.expectedHostKey ? { expectedHostKey: intent.expectedHostKey } : {}),
          ...(proofOwner ? { challengeOwner: proofOwner, acmeAuthority: { directory: 'https://acme-v02.api.letsencrypt.org/directory',
            agreement: acmeAgreement, agreementDigest: acmeAgreementDigest } } : {}) });
      }
      const id = randomUUID();
      const data: Omit<Model['Plan'], 'digest'> = { id, scope: { installationId: issuer.installationId, teamId: team },
        action: 'roll_out_server_runners', approval: 'human_step_up', expiresAt: stamp(clock() + 900_000),
        blockers: [], changes: ['Enroll ' + targets.length + ' Server runner targets on ' + fabric.settings.name + '.'],
        review: { rel: 'review', href: site + '/dashboard/changes/' + id },
        serverRunnerRollout: { fabricId, fabricRevision: fabric.revision, action: input.action, waves: input.waves, targets } };
      const plan = { ...data, digest: runnerDocumentDigest(data) };
      const document: ManagedRunnerReview = { kind: 'managed-server-runner-rollout', plan, createdAt: stamp(clock()) };
      const stored = await context.store.reserveWorkspaceReview({ id, teamId: team, actorId: actor, requestKey: request,
        intentDigest, digest: plan.digest, expiresAt: plan.expiresAt, document });
      return stored ? { status: 201, body: (stored.document as ManagedRunnerReview).plan } as const : { status: 409 } as const;
    },
    async canApprove(review: ManagedRunnerReview, operator: Operator, accepted: string[] | undefined) {
      if (!fresh(operator)) return stepUp;
      const { teamId } = review.plan.scope;
      if (!teamId || review.plan.scope.installationId !== issuer.installationId) return missing;
      const membership = await context.store.getTeamMember(teamId, operator.person.id);
      if (!membership.ok || membership.value.role !== 'owner') return missing;
      const details = review.plan.serverRunnerRollout;
      if (!details) return missing;
      const agreements = [...new Set(details.targets.flatMap(target => target.acmeAuthority ? [target.acmeAuthority.agreementDigest] : []))].sort();
      if (runnerDocumentDigest([...(accepted ?? [])].sort()) !== runnerDocumentDigest(agreements)) {
        return { status: 422, reason: 'Accept the exact certificate authority agreements in this review.' } as const;
      }
    },
    async apply(review: ManagedRunnerReview, operator: Operator) {
      if (!fresh(operator)) return stepUp;
      const plan = review.plan;
      if (!plan.scope.teamId || plan.scope.installationId !== issuer.installationId) return missing;
      const actor = operator.person.id;
      const team = plan.scope.teamId;
      const original = (await ledger.read(team)).managed.rollouts[plan.id];
      if (original) return { status: 202, body: view(review, original) } as const;
      if (Date.parse(plan.expiresAt) <= clock() || !plan.serverRunnerRollout) return stale;
      for (const target of plan.serverRunnerRollout.targets) {
        const current = await native(target.scope, target.package.integrationReleaseId, target.package.platform);
        if (!current || runnerDocumentDigest(current) !== runnerDocumentDigest(target.package)) return stale;
        if (target.challengeOwner && !await dnsPolicyAllowed(team, target.tls, target.challengeOwner)) return stale;
      }
      const rollout = await ledger.change(team, actor, ({ managed }) => openManagedRollout(managed, plan.id, plan, scope(team)));
      return rollout ? { status: 202, body: view(review, rollout) } as const : stale;
    },
    async observe(review: ManagedRunnerReview) {
      const team = review.plan.scope.teamId;
      if (!team || review.plan.scope.installationId !== issuer.installationId) return;
      const rollout = (await ledger.read(team)).managed.rollouts[review.plan.id];
      if (rollout) {
        const body = view(review, rollout);
        return { status: 202, body, location: body.link.href } as const;
      }
    },
  };
}
