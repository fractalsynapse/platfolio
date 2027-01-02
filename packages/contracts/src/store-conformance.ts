import type { InstallationJournal } from './installation-journal.ts';
import { randomUUID } from 'node:crypto';
import { AttestationSchema, type Attestation } from './attestation.ts';
import { RepoConnectionSchema, reasonOf, type DispatchRecord, type Store, type StoreError, type StoreResult } from './persistence.ts';
import { checkBindingPolicy } from './binding-policy.ts';
import { samplePlan } from './conformance.ts';
import { marketplacePlatformDescriptorDigest, type MarketplacePlatformAcquisition } from './marketplace-release.ts';
import type { MarketplaceReleasePin, MarketplaceReleaseUpdateRecord } from './marketplace-release-update.ts';
import type { MarketplaceOfferRevision } from './marketplace-offer.ts';
import type { MarketplaceCheckout, MarketplaceCheckoutInput, MarketplaceOrder } from './marketplace-order.ts';
import { proveRetentionRetry } from './store-retention-conformance.ts';
import { proveAppWorkHistory } from './store-app-work-conformance.ts';

/**
 * The Store conformance suite -- the same cases for the memory double and Postgres (docs/design/10 OD8).
 *
 * Cases are written against the *interface*, so a driver-specific shortcut (a Postgres-only constraint the
 * memory double fakes, or an in-memory object leak no database would have) shows up as a failure here rather
 * than as a production surprise. The last few cases are the ones that earn this file its keep: they exist
 * because a naive in-memory store passes round-trips and fails isolation.
 */
export interface StoreCaseResult { name: string; status: 'pass' | 'fail' | 'not-implemented'; detail: string }
export interface StoreReport {
  driver: string;
  results: StoreCaseResult[];
  passed: number;
  failed: number;
  unimplemented: number;
  ok: boolean;
}

const nonce = 'a'.repeat(32);
const planHash = 'b'.repeat(64);

function attestationFor(dispatch: DispatchRecord, overrides: Partial<Attestation> = {}): Attestation {
  return AttestationSchema.parse({
    dispatchId: dispatch.id,
    instanceId: dispatch.instanceId,
    nonce: dispatch.nonce,
    planHash: dispatch.planHash,
    action: dispatch.action,
    environment: dispatch.environment,
    result: 'ok',
    resources: [{ kind: 'service', name: 'api', externalId: 'svc-1', status: 'live' }],
    release: { version: '0.1.0', commitSha: 'c'.repeat(40), imageDigest: `sha256:${'d'.repeat(64)}` },
    durationMs: 1_000,
    finishedAt: new Date().toISOString(),
    ...overrides,
  });
}

export async function runStoreConformance(make: () => Promise<Store> | Store): Promise<StoreReport> {
  const results: StoreCaseResult[] = [];
  const add = async (name: string, run: () => Promise<{ status: StoreCaseResult['status']; detail: string }>): Promise<void> => {
    try {
      const outcome = await run();
      // Field-by-field, so a case body cannot overwrite the title it is reported under (same mistake the
      // identity suite made, and it silently disabled name-matched assertions there).
      results.push({ name, status: outcome.status, detail: outcome.detail });
    } catch (error) {
      results.push({ name, status: 'fail', detail: `threw: ${(error as Error).message.slice(0, 200)}` });
    }
  };
  const fresh = async () => await make();
  /** Unwrap a StoreResult in a case body: a refused setup step is a failure with a reason, not a null. */
let teamSeq = 0;
/**
 * Team names are platform-unique now (#195), and the Postgres suite runs every case inside ONE scratch
 * schema -- so a literal name reused across cases collides with the previous case's row. A counter keeps each
 * case independent, which is what the memory driver already had for free from a fresh store per case. Without
 * this the two drivers would disagree about isolation itself, not about the rule under test.
 */
function tName(base: string): string { return `${base}-${String(++teamSeq)}`; }

function mustOk<T>(result: StoreResult<T>, label: string): T {
  if (result.ok) return result.value;
  throw new Error(`${label} refused: ${reasonOf(result)}`);
}

const expectErr = (result: { ok: boolean; value?: unknown } & Partial<StoreError>, code: StoreError['code'], label: string) =>
    result.ok ? { status: 'fail' as const, detail: `${label}: expected ${code}, got acceptance` }
      : result.code !== code ? { status: 'fail' as const, detail: `${label}: expected ${code}, got ${String(result.code)}` }
        : { status: 'pass' as const, detail: `${label} refused as ${code}` };

  const seed = async () => {
    const store = await fresh();
    const team = await store.createTeam({ name: tName('seed-team') });
    if (!team.ok) throw new Error('seed team create failed');
    const instance = await store.createInstance({ teamId: team.value.id, name: 'seed-app', template: 'starter-web' });
    if (!instance.ok) throw new Error('seed instance create failed');
    return { store, team: team.value, instance: instance.value };
  };

  await add('installation checkpoints are credential-free and use a scoped compare-and-swap', async () => {
    const store = await fresh();
    const team = mustOk(await store.createTeam({ name: tName('installation-journal') }), 'team');
    const person = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: team.id }), 'person').person;
    const row: InstallationJournal = {
      id: randomUUID(), teamId: team.id, personId: person.id, provider: 'fixture', workspaceId: team.id,
      name: 'platfolio', revision: 'a'.repeat(40), requested: ['staging'], submitted: [], events: [],
      environments: [], state: 'running', version: 0, leaseUntil: new Date().toISOString(),
    };
    const created = await store.saveInstallationJournal(row);
    const blocked = await store.saveInstallationJournal({ ...row, id: randomUUID() });
    const contenders = await Promise.all([
      store.saveInstallationJournal({ ...row, version: 1, submitted: ['staging'] }),
      store.saveInstallationJournal({ ...row, version: 1, projectId: 'second-writer' }),
    ]);
    const foreign = await store.getInstallationJournal(team.id, 'another-person', row.id);
    const credential = await store.saveInstallationJournal({ ...row, version: 2, verifier: 'must-not-persist' } as InstallationJournal);
    const read = await store.listInstallationJournals(team.id, person.id);
    const accepted = created && !blocked && contenders.filter(Boolean).length === 1 && !foreign && !credential &&
      read.length === 1 && read[0]?.version === 1;
    return accepted ? { status: 'pass', detail: 'scoped, fenced, and strict' }
      : { status: 'fail', detail: 'journal scope, version, or credential rejection differed' };
  });

  await add('setup operations reserve the mutation once and fence expired completion', async () => {
    const store = await fresh();
    const subject = randomUUID();
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject }), 'owner').person;
    const input = { id: randomUUID(), actorId: owner.id, action: 'verify_mail' as const, requestKey: 'mail-attempt',
      inputDigest: 'mail-settings', createdAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-05T00:00:45.000Z' };
    const [first, replay] = await Promise.all([store.reserveSetupOperation(input), store.reserveSetupOperation({ ...input, id: randomUUID() })]);
    if (!first || first.operation.id !== replay?.operation.id || Number(first.created) + Number(replay.created) !== 1 ||
        await store.reserveSetupOperation({ ...input, inputDigest: 'changed' }) ||
        await store.readSetupOperation(first.operation.id, 'other-person')) return { status: 'fail', detail: 'reservation escaped scope or duplicated the operation' };
    const next = await store.reserveSetupOperation({ ...input, id: randomUUID(), requestKey: 'new-attempt',
      createdAt: '2026-12-05T00:01:00.000Z', expiresAt: '2026-12-05T00:01:45.000Z' });
    if (!next?.created || (await store.readSetupOperation(first.operation.id, owner.id))?.state !== 'uncertain' ||
      await store.finishSetupOperation(first.operation.id, 'succeeded', '2026-12-05T00:01:10.000Z') ||
      !await store.finishSetupOperation(next.operation.id, 'succeeded', '2026-12-05T00:01:10.000Z')) {
      return { status: 'fail', detail: 'interruption or lease fencing differed' };
    }
    return { status: 'pass', detail: 'one scoped operation, expired work fenced, new request completed' };
  });

  await add('setup preference retries preserve newer selections and stay with the owner', async () => {
    const store = await fresh();
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: randomUUID() }), 'owner').person;
    const skip = { registry: 'included', marketplace: false } as const;
    const connect = { ...skip, marketplace: true };
    const first = await store.saveSetupPreference(owner.id, 'skip', skip);
    const changed = await store.saveSetupPreference(owner.id, 'connect', connect);
    const retry = await store.saveSetupPreference(owner.id, 'skip', skip);
    const conflicting = await store.saveSetupPreference(owner.id, 'connect', skip);
    const latest = await store.readSetupPreference(owner.id);
    const foreign = await store.readSetupPreference('different-owner');
    return first && changed && retry && !conflicting && latest?.marketplace === true && !foreign
      ? { status: 'pass', detail: 'replay leaves the latest scoped preference in place' }
      : { status: 'fail', detail: 'the preference escaped its request or owner scope' };
  });

  await add('verified installation removal frees the workspace name and retains history', async () => {
    const store = await fresh();
    const team = mustOk(await store.createTeam({ name: tName('removal-journal') }), 'team');
    const person = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: team.id }), 'person').person;
    const row: InstallationJournal = {
      id: randomUUID(), teamId: team.id, personId: person.id, provider: 'fixture', workspaceId: team.id,
      name: 'platfolio', revision: 'a'.repeat(40), requested: ['staging'], submitted: ['staging'], events: [],
      environments: [], state: 'running', projectId: 'isolated-project', version: 0, leaseUntil: new Date().toISOString(),
    };
    const created = await store.saveInstallationJournal(row);
    const removed = await store.saveInstallationJournal({ ...row, state: 'ready', removedAt: new Date().toISOString(), version: 1 });
    const reused = await store.saveInstallationJournal({ ...row, id: randomUUID() });
    const history = await store.listInstallationJournals(team.id, person.id);
    const accepted = created && removed && reused && history.length === 2 && history.some(({ removedAt }) => removedAt !== undefined);
    return accepted ? { status: 'pass', detail: 'one active reservation with removal history' }
      : { status: 'fail', detail: 'installation name reservation did not follow removal' };
  });

  await add('product spoke records are visible to team members and hide foreign teams', async () => {
    const store = await fresh();
    const team = mustOk(await store.createTeam({ name: tName('scoped-workspaces') }), 'team');
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: team.id }), 'owner').person;
    const member = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: team.id + '-member' }), 'member').person;
    const outsider = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: team.id + '-outsider' }), 'outsider').person;
    mustOk(await store.putTeamMember({ teamId: team.id, personId: owner.id, role: 'owner' }), 'attach owner');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: member.id, role: 'member' }), 'attach member');
    const empty = await store.readTeamSpokeJournals(team.id, member.id);
    const current: InstallationJournal = {
      id: randomUUID(), teamId: team.id, personId: owner.id, provider: 'fixture', workspaceId: team.id,
      name: 'product-workspace', revision: 'a'.repeat(40), packageReleaseId: 'fixture-installer-a',
      requested: ['production'], submitted: [], environments: [], events: [], state: 'running', version: 0,
      leaseUntil: new Date().toISOString(),
    };
    const saved = await store.saveInstallationJournal(current);
    const unpublished = { ...current, id: randomUUID(), name: 'backend-workspace', packageReleaseId: undefined };
    const hidden = await store.saveInstallationJournal(unpublished);
    const records = await store.readTeamSpokeJournals(team.id, member.id);
    const count = (await store.readTeamSpokeJournals(team.id, owner.id))?.length;
    const image = 'https://images.example.test/team.webp';
    const brand = (person: string, logo: string | null, expected: string, revision: string) =>
      store.writeWorkspaceLogo(team.id, person, current.id, logo, expected, revision);
    if (await brand(member.id, image, '0', '1') || await brand(outsider.id, image, '0', '1') ||
        !await brand(owner.id, image, '0', '1') || !await brand(owner.id, image, '0', '1') ||
        await brand(owner.id, null, '0', '2') ||
        (await store.readWorkspaceLogos(team.id, member.id, [current.id]))[0]?.logo !== image ||
        (await store.readWorkspaceLogos(team.id, outsider.id, [current.id])).length ||
        (await store.readWorkspaceLogos(team.id, owner.id, [unpublished.id])).length ||
        !await brand(owner.id, null, '1', '2') ||
        (await store.readWorkspaceLogos(team.id, owner.id, [current.id]))[0]?.logo !== null)
      return { status: 'fail', detail: 'workspace logo ownership, isolation, revision or reset failed' };
    const foreign = await store.readTeamSpokeJournals(team.id, outsider.id);
    return saved && hidden && empty?.length === 0 && count === 1 && records?.length === 1 && records[0]?.id === current.id && !foreign
      ? { status: 'pass', detail: 'shared team scope hides foreign and unpublished records' }
      : { status: 'fail', detail: 'team spoke directory did not enforce the product scope' };
  });

  await add('workspace review retries and approvals keep one exact owner-scoped intent', async () => {
    const store = await fresh();
    const team = mustOk(await store.createTeam({ name: tName('review-workspaces') }), 'team');
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: team.id }), 'owner').person;
    const other = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: team.id + '-other' }), 'other owner').person;
    mustOk(await store.putTeamMember({ teamId: team.id, personId: owner.id, role: 'owner' }), 'attach owner');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: other.id, role: 'owner' }), 'attach other owner');
    const input = { id: randomUUID(), teamId: team.id, actorId: owner.id, requestKey: 'review-retry',
      intentDigest: 'intent', digest: 'review-digest', expiresAt: '2026-09-01T00:30:00.000Z', document: { name: 'studio' } };
    const time = '2026-09-01T00:05:00.000Z';
    const [first, second] = await Promise.all([store.reserveWorkspaceReview(input), store.reserveWorkspaceReview({ ...input, id: randomUUID() })]);
    if (!first || first.id !== second?.id || await store.reserveWorkspaceReview({ ...input, intentDigest: 'changed' })) {
      throw new Error('the request key did not pin the original review');
    }
    if (await store.readWorkspaceReview(first.id, other.id) ||
        await store.approveWorkspaceReview(first.id, other.id, input.digest, randomUUID(), time) ||
        await store.approveWorkspaceReview(first.id, owner.id, 'stale-recipe', randomUUID(), time) ||
        await store.approveWorkspaceReview(first.id, owner.id, input.digest, randomUUID(), input.expiresAt)) {
      throw new Error('another owner, digest or expired plan was accepted');
    }
    const approvals = await Promise.all([randomUUID(), randomUUID()].map((id) =>
      store.approveWorkspaceReview(first.id, owner.id, input.digest, id, time)));
    const approvalId = approvals[0]?.approvalId;
    if (!approvalId || approvalId !== approvals[1]?.approvalId) throw new Error('approval retries diverged');
    if (await store.completeWorkspaceReview(first.id, other.id, approvalId, time) ||
        await store.completeWorkspaceReview(first.id, owner.id, randomUUID(), time)) {
      throw new Error('another owner or approval could complete the review');
    }
    const completions = await Promise.all([time, '2026-09-01T00:06:00.000Z'].map((finished) =>
      store.completeWorkspaceReview(first.id, owner.id, approvalId, finished)));
    if (!completions[0]?.completedAt || completions[0].completedAt !== completions[1]?.completedAt ||
        (await store.readWorkspaceReview(first.id, owner.id))?.completedAt !== completions[0].completedAt) {
      throw new Error('completion retries must preserve the first durable result');
    }
    mustOk(await store.changeTeamMember(team.id, other.id, owner.id, 'member'), 'revoke approval authority');
    if (await store.readWorkspaceReview(first.id, owner.id) ||
        await store.approveWorkspaceReview(first.id, owner.id, input.digest, randomUUID(), time) ||
        await store.completeWorkspaceReview(first.id, owner.id, approvalId, time)) {
      throw new Error('the former owner can still use the review');
    }
    return { status: 'pass', detail: 'one immutable, owner-scoped review and approval' };
  });

  await add('offer revisions serialize, retain published terms, and stay scoped to their seller and target', async () => {
    const store = await fresh();
    const seller = mustOk(await store.createTeam({ name: tName('offer-seller') }), 'seller');
    const other = mustOk(await store.createTeam({ name: tName('other-seller') }), 'other seller');
    const first = { id: randomUUID(), sellerTeamId: seller.id, revision: 1,
      offer: { kind: 'service', projectId: 'platfolio', service: 'development-participation', monthlyPriorityCredits: 20,
        available: true, title: 'Development participation', price: { amountMinor: 1000, currency: 'USD' } } } satisfies MarketplaceOfferRevision;
    const actorRef = 'seller-owner';
    const invalidAudit = await store.saveMarketplaceOfferRevision(first, 'a'.repeat(201));
    if (invalidAudit.ok || (await store.listMarketplaceOffers('platfolio')).length) {
      return { status: 'fail', detail: 'an unauditable offer became visible' };
    }
    const writes = await Promise.all([store.saveMarketplaceOfferRevision(first, actorRef), store.saveMarketplaceOfferRevision(first, actorRef)]);
    writes.forEach((result) => mustOk(result, 'publish offer'));
    const second = { ...first, revision: 2, offer: { ...first.offer, price: { amountMinor: 1500, currency: 'USD' } } };
    const foreign = await store.saveMarketplaceOfferRevision({ ...second, sellerTeamId: other.id }, 'other-owner');
    const gap = await store.saveMarketplaceOfferRevision({ ...second, revision: 3 }, actorRef);
    const otherTarget = await store.saveMarketplaceOfferRevision({ ...second, offer: { ...second.offer, projectId: 'another-project' } }, actorRef);
    mustOk(await store.saveMarketplaceOfferRevision(second, actorRef), 'publish price revision');
    const overwrite = await store.saveMarketplaceOfferRevision({ ...second, revision: 1 }, actorRef);
    const replay = mustOk(await store.saveMarketplaceOfferRevision(first, actorRef), 'replay original offer');
    const visible = await store.listMarketplaceOffers('platfolio');
    const isolated = await store.listMarketplaceOffers('another-project');
    mustOk(await store.saveMarketplaceOfferRevision({ ...second, revision: 3, offer: { ...second.offer, available: false } }, actorRef), 'retire offer');
    const retired = await store.listMarketplaceOffers('platfolio');
    const audit = await store.recentAuditForTargets([first.id], 10);
    const accepted = audit.length === 3 && audit.every((row) => row.actorRef === actorRef) &&
      !foreign.ok && foreign.code === 'not-found' && !gap.ok && !otherTarget.ok && !overwrite.ok &&
      replay.offer.price.amountMinor === first.offer.price.amountMinor &&
      visible.length === 1 && visible[0]?.offer.price.amountMinor === second.offer.price.amountMinor &&
      visible[0]?.revision === 2 && isolated.length === 0 && retired.length === 0;
    return accepted ? { status: 'pass', detail: 'one append per revision, stable seller and target, latest terms only' }
      : { status: 'fail', detail: 'the offer revision sequence, scope, or visibility did not hold' };
  });

  await add('checkout aliases concurrent requests to one immutable order and fulfills paid releases once', async () => {
    const store = await fresh();
    const seller = mustOk(await store.createTeam({ name: tName('checkout-seller') }), 'seller');
    const buyer = mustOk(await store.createTeam({ name: tName('checkout-buyer') }), 'buyer');
    const platform = mustOk(await store.createMarketplacePlatform(seller.id, {
      slug: 'paid-release', title: 'Paid release', variant: 'shared-service',
    }), 'platform');
    const release = { platformId: platform.id, version: '1.0.0', descriptorDigest: 'a'.repeat(64) };
    const quote = { id: randomUUID(), sellerTeamId: seller.id, revision: 1, offer: { available: true, title: 'Maintenance',
      kind: 'release', release, maintenanceDays: 30, price: { amountMinor: 1000, currency: 'USD' } } } satisfies MarketplaceOfferRevision;
    mustOk(await store.saveMarketplaceOfferRevision(quote, 'seller'), 'release offer');
    const input = { requestId: randomUUID(), offerId: quote.id, revision: 1, purpose: 'purchase' as const };
    const alias = { ...input, requestId: randomUUID() };
    const providerScope = 'fixture:pilot';
    const begin = (request: MarketplaceCheckoutInput = input) => store.beginMarketplaceCheckout(buyer.id, request, 'buyer', providerScope);
    const orderOf = (checkout: MarketplaceCheckout): MarketplaceOrder => {
      if (checkout.state !== 'order') throw new Error(`expected checkout order, got ${checkout.state}`);
      return checkout.order;
    };
    const installation = randomUUID();
    const credential = '2'.repeat(64);
    const clock = new Date().toISOString();
    await store.issueMarketplaceEnrollment(buyer.id, installation, '1'.repeat(64), '2099-01-01T00:00:00Z');
    await store.redeemMarketplaceEnrollment(installation, '1'.repeat(64), credential, clock);
    await store.setMarketplaceMaintenance(seller.id, platform.id, buyer.id, '2099-01-01T00:00:00Z');
    if (mustOk(await begin(), 'already covered').state !== 'covered') throw new Error('publisher coverage did not bypass checkout');
    await store.setMarketplaceMaintenance(seller.id, platform.id, buyer.id, '2000-01-01T00:00:00Z');
    const [first, duplicate, secondTab] = (await Promise.all([begin(), begin(), begin(alias)]))
      .map((result) => orderOf(mustOk(result, 'start checkout')));
    if (first!.id !== duplicate!.id || first!.id !== secondTab!.id) throw new Error('retry or second tab created a duplicate order');
    const order = first!;
    if (await store.reserveMarketplacePilotOrder('fixture:unrelated-scope', order.id) ||
        (await Promise.all([store.reserveMarketplacePilotOrder(providerScope, order.id),
          store.reserveMarketplacePilotOrder(providerScope, order.id)])).some(result => !result)) {
      throw new Error('the pilot allowed a different account or refused an identical retry');
    }
    const revised = { ...quote, revision: 2, offer: { ...quote.offer, price: { amountMinor: 2000, currency: 'USD' } } };
    mustOk(await store.saveMarketplaceOfferRevision(revised, 'seller'), 'reprice');
    const freshTab = orderOf(mustOk(await begin({ ...input, requestId: randomUUID(), revision: 2 }), 'resume original quote'));
    if (freshTab.id !== order.id || freshTab.quote.offer.price.amountMinor !== 1000 || (await begin({ ...input, revision: 2 })).ok ||
        await store.getMarketplaceOrder(seller.id, order.id)) throw new Error('replay changed the price, intent, or scope');
    const sessionRef = `session-${order.id}`;
    mustOk(await store.recordMarketplaceCheckoutSession(buyer.id, order.id, sessionRef), 'bind session');
    const captured = { orderId: order.id, sessionRef, status: 'paid' as const, paymentRef: `payment-${order.id}`,
      amountMinor: 1000, currency: 'USD', paidAt: clock };
    if ((await store.recordMarketplacePayment(buyer.id, order.id, { ...captured, amountMinor: 2000 })).ok) throw new Error('mismatched payment accepted');
    const paid = mustOk(await store.recordMarketplacePayment(buyer.id, order.id, captured), 'record payment');
    if (paid.order.fulfillment.state !== 'pending' || await store.hasMarketplaceAcquisition(installation, credential, release)) {
      throw new Error('confirmation was not independently persisted before delivery');
    }
    const fulfilled = (await Promise.all([store.fulfillMarketplaceOrder(buyer.id, order.id), store.fulfillMarketplaceOrder(buyer.id, order.id)]))
      .map((result) => mustOk(result, 'fulfill'));
    const receipt = fulfilled[0]?.fulfillment.state === 'fulfilled' ? fulfilled[0].fulfillment.receipt : undefined;
    const retained = await store.acquireMarketplacePlatformRelease(installation, credential, release, true);
    const later = { ...release, version: '1.1.0', descriptorDigest: 'b'.repeat(64) };
    if (!receipt || retained?.id !== receipt.id || JSON.stringify(fulfilled[0]) !== JSON.stringify(fulfilled[1]) ||
        !await store.acquireMarketplacePlatformRelease(installation, credential, later, true)) throw new Error('receipt or paid coverage did not converge');
    if (mustOk(await begin({ ...input, requestId: randomUUID(), revision: 2 }), 'existing access').state !== 'acquired' ||
        mustOk(await begin({ ...input, requestId: randomUUID(), revision: 2, purpose: 'renew-maintenance' }), 'active maintenance').state !== 'acquired') {
      throw new Error('checkout tried to charge for existing access');
    }
    await store.setMarketplaceMaintenance(seller.id, platform.id, buyer.id, '2099-01-01T00:00:00Z');
    mustOk(await store.recordMarketplacePayment(buyer.id, order.id, { ...captured, status: 'refunded' }), 'refund');
    const next = { ...later, version: '1.2.0' };
    if (!await store.acquireMarketplacePlatformRelease(installation, credential, next, true)) throw new Error('refund removed publisher coverage');
    await store.setMarketplaceMaintenance(seller.id, platform.id, buyer.id, '2000-01-01T00:00:00Z');
    if (await store.acquireMarketplacePlatformRelease(installation, credential, { ...next, version: '1.3.0' }, true) ||
        !await store.hasMarketplaceAcquisition(installation, credential, release)) throw new Error('refund removed a receipt or left purchased coverage active');
    const renewal = orderOf(mustOk(await begin({ ...input, requestId: randomUUID(), revision: 2, purpose: 'renew-maintenance' }), 'renew expired coverage'));
    return renewal.id !== order.id && !await store.reserveMarketplacePilotOrder(providerScope, renewal.id)
      ? { status: 'pass', detail: 'one order, receipt and contribution per attempt, with isolated refunds and one pilot reservation' }
      : { status: 'fail', detail: 'renewal reused the prior order' };
  });

  await add('connected seller checkout keeps its account and fee through disconnect and retries', async () => {
    const store = await fresh();
    const seller = mustOk(await store.createTeam({ name: tName('connect-seller') }), 'seller');
    const buyer = mustOk(await store.createTeam({ name: tName('connect-buyer') }), 'buyer');
    const other = mustOk(await store.createTeam({ name: tName('connect-other') }), 'unrelated seller');
    const scope = 'fixture:sandbox:seller';
    const route = { teamId: seller.id, scope };
    const offer = { id: randomUUID(), sellerTeamId: seller.id, revision: 1, offer: {
      available: true, title: 'Maintenance', kind: 'release', maintenanceDays: 30,
      release: { platformId: 'connect-demo', version: '1.0.0', descriptorDigest: 'a'.repeat(64) },
      price: { amountMinor: 2000, currency: 'USD' }, connectedSeller: { name: 'Fixture seller', supportUrl: 'https://fixture.example.test' },
    } } satisfies MarketplaceOfferRevision;
    mustOk(await store.saveMarketplaceOfferRevision(offer, 'seller'), 'offer');
    const input = { requestId: randomUUID(), offerId: offer.id, revision: 1, purpose: 'purchase' as const };
    const begin = (teamId: string, request: MarketplaceCheckoutInput = input, connect = route) =>
      store.beginMarketplaceCheckoutWithSeller(teamId, request, 'buyer', 'fixture:hub', connect);
    if ((await begin(buyer.id)).ok || !await store.setMarketplaceSellerScope(seller.id, scope, true) ||
        await store.setMarketplaceSellerScope(other.id, scope, true) ||
        await store.setMarketplaceSellerScope(seller.id, 'reassigned-account', true) ||
        (await begin(buyer.id, input, { ...route, teamId: other.id })).ok) throw new Error('seller binding was bypassed or reassigned');
    const checkout = mustOk(await begin(buyer.id), 'connected sale');
    if (checkout.state !== 'order' || checkout.order.connectFeeMinor !== 200) throw new Error('fee was not snapshotted');
    const original = await store.getMarketplaceOrder(buyer.id, checkout.order.id);
    if (!original || original.providerScope !== scope || !await store.setMarketplaceSellerScope(seller.id, scope, false)) {
      throw new Error('processor scope not bound to the order');
    }
    const replay = mustOk(await begin(buyer.id), 'existing checkout');
    const rejected = await begin(other.id, { ...input, requestId: randomUUID() });
    const sales = await store.listMarketplaceSellerOrders(seller.id);
    if (replay.state !== 'order' || replay.order.id !== original.order.id || rejected.ok || sales[0]?.order.id !== original.order.id ||
        (await store.listMarketplaceSellerOrders(other.id)).length || await store.getMarketplaceOrder(seller.id, original.order.id)) {
      throw new Error('disconnect altered the original order or seller visibility');
    }
    return { status: 'pass', detail: 'immutable provider and fee snapshot, gated new sales and tenant-scoped history' };
  });

  await add('payment event receipt is unique by scope and concurrent workers claim only one copy', async () => {
    const store = await fresh();
    const event = { scope: randomUUID(), eventId: 'evt-fixture', resource: 'session' as const, reference: 'session-fixture' };
    await Promise.all([store.enqueueMarketplacePaymentEvent(event), store.enqueueMarketplacePaymentEvent(event)]);
    if (await store.claimMarketplacePaymentEvent('another-account')) throw new Error('another account claimed the event');
    const [first, second] = await Promise.all([store.claimMarketplacePaymentEvent(event.scope), store.claimMarketplacePaymentEvent(event.scope)]);
    const work = first ?? second;
    if (!work || (first && second) || work.attempts !== 1) throw new Error('one event was not claimed exclusively');
    await store.finishMarketplacePaymentEvent(work, true);
    await store.enqueueMarketplacePaymentEvent(event);
    return await store.claimMarketplacePaymentEvent(event.scope)
      ? { status: 'fail', detail: 'the completed event became available on retry' }
      : { status: 'pass', detail: 'durable receipt, isolated and replay-safe work' };
  });

  await add('an expired service checkout requires a fresh request and refund before delivery grants nothing', async () => {
    const store = await fresh();
    const seller = mustOk(await store.createTeam({ name: tName('service-seller') }), 'seller');
    const buyer = mustOk(await store.createTeam({ name: tName('service-buyer') }), 'buyer');
    const quote = { id: randomUUID(), sellerTeamId: seller.id, revision: 1, offer: { available: true, title: 'Development',
      kind: 'service', projectId: 'platfolio', service: 'development-participation', monthlyPriorityCredits: 25,
      price: { amountMinor: 1000, currency: 'USD' } } } satisfies MarketplaceOfferRevision;
    mustOk(await store.saveMarketplaceOfferRevision(quote, 'seller'), 'service offer');
    const begin = async (requestId: string) => mustOk(await store.beginMarketplaceCheckout(buyer.id, {
      requestId, offerId: quote.id, revision: 1, purpose: 'purchase',
    }, 'buyer'), 'begin service checkout');
    const requestId = randomUUID();
    const first = await begin(requestId);
    if (first.state !== 'order') throw new Error('first checkout has no order');
    const sessionRef = `session-${first.order.id}`;
    mustOk(await store.recordMarketplaceCheckoutSession(buyer.id, first.order.id, sessionRef), 'bind service session');
    mustOk(await store.recordMarketplacePayment(buyer.id, first.order.id, { orderId: first.order.id, sessionRef, status: 'expired' }), 'expire');
    const [expired, second] = await Promise.all([begin(requestId), begin(randomUUID())]);
    if (expired.state !== 'order' || expired.order.id !== first.order.id || expired.order.payment !== 'expired' ||
        second.state !== 'order' || second.order.id === first.order.id) throw new Error('expiry bypassed request replay semantics');
    const capture = async (orderId: string, status: 'paid' | 'refunded') => {
      const sessionRef = `session-${orderId}`;
      mustOk(await store.recordMarketplaceCheckoutSession(buyer.id, orderId, sessionRef), 'bind replacement session');
      const evidence = { orderId, sessionRef, paymentRef: `payment-${orderId}`, status,
        amountMinor: 1000, currency: 'USD', paidAt: new Date().toISOString() };
      mustOk(await store.recordMarketplacePayment(buyer.id, orderId, evidence), 'capture service state');
      if (status === 'refunded') mustOk(await store.recordMarketplacePayment(buyer.id, orderId, { ...evidence, status: 'paid' }), 'delayed paid observation');
      return mustOk(await store.fulfillMarketplaceOrder(buyer.id, orderId), 'fulfill service');
    };
    const refunded = await capture(second.order.id, 'refunded');
    const third = await begin(randomUUID());
    if (refunded.fulfillment.state !== 'withheld' || third.state !== 'order') throw new Error('refund granted a service entitlement');
    const delivered = await capture(third.order.id, 'paid');
    const repeat = await begin(randomUUID());
    return delivered.fulfillment.state === 'fulfilled' && !delivered.fulfillment.receipt && repeat.state === 'entitled' && repeat.through === delivered.fulfillment.through
      ? { status: 'pass', detail: 'one active project entitlement without an OCI receipt' }
      : { status: 'fail', detail: 'service entitlement is missing, duplicated, or coupled to OCI' };
  });

  await add('maintenance expiration preserves the exact team acquisition and blocks a new one', async () => {
    const store = await fresh();
    const seller = mustOk(await store.createTeam({ name: tName('marketplace-seller') }), 'seller');
    const buyer = mustOk(await store.createTeam({ name: tName('marketplace-buyer') }), 'buyer');
    const platform = mustOk(await store.createMarketplacePlatform(seller.id, {
      slug: 'maintained-service', title: 'Maintained service', variant: 'shared-service',
    }), 'platform');
    const installation = randomUUID();
    const code = 'e'.repeat(64);
    const credential = 'f'.repeat(64);
    const connection = await store.issueMarketplaceEnrollment(buyer.id, installation, code, '2099-01-01T00:00:00Z') &&
      await store.redeemMarketplaceEnrollment(installation, code, credential, new Date().toISOString());
    const first = { platformId: platform.id, version: '1.0.0', descriptorDigest: 'a'.repeat(64) };
    const second = { ...first, version: '1.1.0', descriptorDigest: 'b'.repeat(64) };
    if (!connection || await store.acquireMarketplacePlatformRelease(installation, credential, first, true) ||
        await store.setMarketplaceMaintenance(buyer.id, platform.id, buyer.id, '2099-01-01T00:00:00Z') ||
        !await store.setMarketplaceMaintenance(seller.id, platform.id, buyer.id, '2099-01-01T00:00:00Z')) {
      return { status: 'fail', detail: 'maintenance authority escaped the publisher or an uncovered claim was accepted' };
    }
    const acquired = await store.acquireMarketplacePlatformRelease(installation, credential, first, true);
    const ended = await store.setMarketplaceMaintenance(seller.id, platform.id, buyer.id, '2000-01-01T00:00:00Z');
    const retained = await store.acquireMarketplacePlatformRelease(installation, credential, first, true);
    const independent = acquired && ended && retained?.id === acquired.id &&
      await store.hasMarketplaceAcquisition(installation, credential, first) &&
      !await store.hasMarketplaceAcquisition(installation, credential, second) &&
      !await store.acquireMarketplacePlatformRelease(installation, credential, second, true) &&
      !await store.hasMarketplaceAcquisition(installation, code, first);
    return independent ? { status: 'pass', detail: 'coverage and prior receipt coexist with distinct authorization' }
      : { status: 'fail', detail: 'an acquisition leaked or was lost after coverage ended' };
  });

  await add('development subscriptions retain terms and one paid budget per team and cycle', async () => {
    const store = await fresh();
    const team = mustOk(await store.createTeam({ name: tName('development-team') }), 'team');
    const other = mustOk(await store.createTeam({ name: tName('development-other') }), 'other team');
    const price = { stripePriceId: 'price_StarterV1', plan: {
      id: 'starter-v1', title: 'Starter', currency: 'USD' as const, amountMinor: 1000, monthlyCredits: 20,
    } };
    const cycleStart = '2027-01-01T00:00:00.000Z';
    const cycleEnd = '2027-02-01T00:00:00.000Z';
    const subscription = { id: randomUUID(), teamId: team.id, projectId: 'platfolio', scope: 'stripe:sandbox:acct_Fixture',
      createdAt: '2026-12-15T00:00:00.000Z', startsAt: cycleStart, next: price, renews: true, status: 'scheduled' as const };
    const period = { subscriptionId: subscription.id, scope: subscription.scope, invoiceRef: 'in_Example',
      cycleStart, cycleEnd, price, payment: 'paid' as const };
    const remember = () => store.rememberDevelopmentPrice(subscription.scope, subscription.projectId, price);
    if (!await remember() || !await remember() || await store.rememberDevelopmentPrice(subscription.scope, subscription.projectId,
      { ...price, plan: { ...price.plan, monthlyCredits: 200 } })) {
      return { status: 'fail', detail: 'An accepted price version changed under replay.' };
    }
    await store.recordDevelopmentSubscription(subscription);
    const duplicate = await store.recordDevelopmentSubscription({ ...subscription, id: randomUUID() }).then(() => false, () => true);
    const profile = { description: 'An opted-in test team' };
    await store.setDevelopmentContributor(team.id, subscription.projectId, profile);
    await Promise.all([store.recordDevelopmentPeriod(period), store.recordDevelopmentPeriod(period)]);
    await store.recordDevelopmentPeriod({ ...period, payment: 'unpaid' });
    const entries = await store.listDevelopmentContributorCapacity(subscription.projectId, cycleStart);
    const anotherInvoice = await store.recordDevelopmentPeriod({ ...period, invoiceRef: 'in_Duplicate' }).then(() => false, () => true);
    if (!duplicate || !anotherInvoice || entries.length !== 1 || entries[0]?.credits !== 20 ||
      await store.getDevelopmentPeriod(other.id, subscription.projectId, cycleStart) ||
      await store.getDevelopmentPeriod(team.id, 'another-project', cycleStart) ||
      (await store.listDevelopmentContributorCapacity(subscription.projectId, cycleEnd)).length !== 0) {
      return { status: 'fail', detail: 'A duplicate, expired, or cross-team/project budget was admitted.' };
    }
    const spending = { id: randomUUID(), credits: 15, state: 'active' as const };
    const competing = await Promise.all([store.putDevelopmentAllocation(team.id, subscription.projectId, cycleStart, spending),
      store.putDevelopmentAllocation(team.id, subscription.projectId, cycleStart, { ...spending, id: randomUUID() })]);
    if (competing.filter(({ ok }) => ok).length !== 1 || await store.getDevelopmentAllocatedCredits(subscription.scope, period.invoiceRef) !== 15) {
      return { status: 'fail', detail: 'Concurrent spending exceeded the cycle budget.' };
    }
    await store.recordDevelopmentPeriod({ ...period, payment: 'refunded' });
    await store.recordDevelopmentPeriod(period);
    if ((await store.putDevelopmentAllocation(team.id, subscription.projectId, cycleStart, { ...spending, credits: 1 })).ok ||
      await store.getDevelopmentAllocatedCredits(subscription.scope, period.invoiceRef) !== 15) {
      return { status: 'fail', detail: 'A refunded cycle admitted active spending or erased allocation history.' };
    }
    const ended = await store.getDevelopmentPeriod(team.id, subscription.projectId, cycleStart);
    if (ended?.payment !== 'refunded' || (await store.listDevelopmentContributorCapacity(subscription.projectId, cycleStart)).length ||
      (await store.getDevelopmentContributor(team.id, subscription.projectId))?.description !== profile.description) {
      return { status: 'fail', detail: 'A refunded period revived or the opt-in profile was lost.' };
    }
    await store.setDevelopmentContributor(team.id, subscription.projectId, undefined);
    return !await store.getDevelopmentContributor(team.id, subscription.projectId) ? { status: 'pass', detail: 'The opt-in profile was withdrawn.' }
      : { status: 'fail', detail: 'The withdrawn profile remained on record.' };
  });

  await add('spoke retention retries preserve the operation and reserve each owner request once', async () =>
    proveRetentionRetry(await fresh(), tName('retention-team')));

  await add('marketplace installs retain the receipt and immutable image plan atomically', async () => {
    const store = await fresh();
    const owner = mustOk(await store.createTeam({ name: tName('marketplace-install') }), 'team');
    const id = 'inst-' + randomUUID();
    const plan = samplePlan({ instanceId: id, teamId: owner.id, provider: 'railway', planHash });
    const descriptor = {
      platformId: 'example.portal', version: '1.4.0', installer: 'compose-image@1',
      source: { repo: 'platfolio-fixtures/portal', revision: 'a'.repeat(40) },
      images: [`ghcr.io/acme/api:1.4.0@sha256:${'a'.repeat(64)}`],
    };
    const now = new Date().toISOString();
    const receipt: MarketplacePlatformAcquisition = {
      id: 'acquisition-' + randomUUID(), teamId: 'hub-team', acquiredAt: now, variant: 'hosted-application',
      release: { ...descriptor, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) },
    };
    const instance = {
      id, teamId: owner.id, provider: plan.provider, name: 'marketplace-portal', template: descriptor.platformId,
      templateRef: { repo: descriptor.source.repo, commitSha: descriptor.source.revision },
      state: 'pending' as const, createdAt: now, updatedAt: now, desiredPlanHash: planHash,
    };
    const contender = { ...instance, id: 'inst-' + randomUUID() };
    const invalid = await store.recordMarketplaceInstall(instance, { receipt, plan: { ...plan, teamId: 'different-team' } });
    if (invalid.ok || await store.getMarketplaceInstall(owner.id, instance.name)) {
      return { status: 'fail', detail: 'a plan scoped to another team reserved the instance' };
    }
    const writes = await Promise.all([
      store.recordMarketplaceInstall(instance, { receipt, plan }),
      store.recordMarketplaceInstall(contender, { receipt, plan: { ...plan, instanceId: contender.id } }),
    ]);
    const winner = await store.getMarketplaceInstall(owner.id, instance.name);
    if (!winner || winner.receipt.id !== receipt.id || writes.filter(({ ok }) => ok).length !== 1) {
      return { status: 'fail', detail: 'one instance and its receipt must win' };
    }
    const winnerId = winner.instance.id;
    const stored = await store.getPlan(winnerId);
    const loserPlan = await store.getPlan(winnerId === id ? contender.id : id);
    const overwritten = await store.putPlan(winnerId, plan, 'c'.repeat(64));
    const outside = await store.getMarketplaceInstall('another-team', instance.name);
    const intact = !outside && stored.ok && stored.value.planHash === planHash &&
      (stored.value.plan as { instanceId: string }).instanceId === winnerId && !loserPlan.ok && !overwritten.ok;
    return intact ? { status: 'pass', detail: 'receipt and immutable plan share the same scoped instance' }
      : { status: 'fail', detail: 'the receipt or plan leaked, was overwritten, or was committed only in part' };
  });

  await add('marketplace release operations serialize and replay without replacing the original install', async () => {
    const store = await fresh();
    const team = mustOk(await store.createTeam({ name: tName('release-updates') }), 'team');
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: randomUUID() }), 'owner').person;
    const instanceId = 'inst-' + randomUUID();
    const now = new Date().toISOString();
    const plan = samplePlan({ instanceId, teamId: team.id, provider: 'railway', planHash });
    const bundle = { compose: 'services: {}', inventory: 'variables: []', offer: 'maintenance' as const };
    const descriptor = { platformId: 'example.portal', version: '1.4.0', installer: 'compose-bundle@1',
      bundle, images: [`ghcr.io/acme/api:1.4.0@sha256:${'a'.repeat(64)}`] };
    const original = { platformId: descriptor.platformId, version: descriptor.version, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) };
    const receipt: MarketplacePlatformAcquisition = { id: 'original', teamId: 'hub-buyer', acquiredAt: now,
      variant: 'hosted-application', release: { ...descriptor, ...original } };
    const instance = mustOk(await store.recordMarketplaceInstall({
      id: instanceId, teamId: team.id, provider: 'railway', template: original.platformId, name: 'maintained-app', state: 'pending',
      desiredPlanHash: planHash, createdAt: now, updatedAt: now,
    }, { receipt, plan }), 'retained OCI install');
    const nextDescriptor = { ...descriptor, version: '1.5.0' };
    const next = { platformId: original.platformId, version: nextDescriptor.version, descriptorDigest: marketplacePlatformDescriptorDigest(nextDescriptor) };
    const previous: MarketplaceReleasePin = { environment: 'staging', release: original, receiptId: receipt.id,
      planHash, projectId: 'local-project', verifiedAt: now, services: [{ name: 'api', digest: 'sha256:' + 'a'.repeat(64), deploymentId: 'original-deploy' }] };
    const record: MarketplaceReleaseUpdateRecord = {
      operation: { id: randomUUID(), instanceId, environment: 'staging', action: 'stage', state: 'recorded',
        requestedBy: owner.id, requestedAt: now, release: next, receiptId: 'successor' },
      previous, idempotencyKey: randomUUID(), requestHash: '1'.repeat(64),
      candidate: { plan, receipt: { ...receipt, id: 'successor', release: { ...nextDescriptor, ...next } } },
    };
    const [first, second] = await Promise.all([
      store.recordMarketplaceReleaseUpdate(record),
      store.recordMarketplaceReleaseUpdate({ ...record, operation: { ...record.operation, id: randomUUID() } }),
    ]);
    if (!first.ok || !second.ok || first.value.operation.id !== second.value.operation.id) {
      return { status: 'fail', detail: 'concurrent idempotent writes did not return the same operation' };
    }
    const other = { ...record, idempotencyKey: randomUUID(), operation: { ...record.operation, id: randomUUID() } };
    if ((await store.recordMarketplaceReleaseUpdate(other)).ok ||
        (await store.recordMarketplaceReleaseUpdate({ ...record, requestHash: '2'.repeat(64) })).ok ||
        (await store.getMarketplaceReleasePin(instanceId, 'staging'))?.release.version !== original.version ||
        await store.getMarketplaceReleasePin(instanceId, 'production') ||
        await store.getMarketplaceReleaseUpdate('inst-other', first.value.operation.id)) {
      return { status: 'fail', detail: 'the environment reservation, active pin, or scope did not hold' };
    }
    const evidence = { ...previous, release: next, receiptId: 'successor' };
    mustOk(await store.verifyMarketplaceReleaseUpdate(instanceId, first.value.operation.id, evidence), 'verified evidence');
    mustOk(await store.updateInstanceState(instanceId, 'live'), 'running instance');
    const checkpoint = {
      id: randomUUID(), pin: { ...evidence, environment: 'staging' as const },
      target: { projectId: previous.projectId, environmentId: 'staging-env', database: 'app-db', databaseServiceId: 'pg-staging',
        volumeId: 'volume-staging', volumeInstanceId: 'mount-staging', mountPath: '/var/lib/postgresql/data' },
      backup: { id: 'backup-1', createdAt: now }, writeCutoff: now, recordedAt: now, recordedBy: owner.id,
    };
    const staleCheckpoint = { ...checkpoint, pin: { ...checkpoint.pin, release: original } };
    if ((await store.recordMarketplaceRecoveryCheckpoint(instanceId, staleCheckpoint)).ok ||
        (await store.recordMarketplaceRecoveryCheckpoint('inst-other', checkpoint)).ok) {
      return { status: 'fail', detail: 'a stale or foreign staging pin accepted a recovery checkpoint' };
    }
    const savedCheckpoint = mustOk(await store.recordMarketplaceRecoveryCheckpoint(instanceId, checkpoint), 'record checkpoint');
    const replayedCheckpoint = mustOk(await store.recordMarketplaceRecoveryCheckpoint(instanceId, { ...checkpoint, id: randomUUID() }), 'replay checkpoint');
    if (savedCheckpoint.id !== replayedCheckpoint.id || (await store.listMarketplaceRecoveryCheckpoints(instanceId)).length !== 1 ||
        (await store.listMarketplaceRecoveryCheckpoints('inst-other')).length !== 0 ||
        (await store.recordMarketplaceRecoveryCheckpoint(instanceId, { ...checkpoint, target: { ...checkpoint.target, volumeId: 'other-volume' } })).ok) {
      return { status: 'fail', detail: 'the checkpoint was duplicated, escaped its instance, or accepted a changed backup placement' };
    }
    const initialProduction = { ...previous, environment: 'production' as const };
    const production: MarketplaceReleaseUpdateRecord = {
      ...record,
      idempotencyKey: randomUUID(),
      previous: initialProduction,
      operation: { ...record.operation, id: randomUUID(), environment: 'production', action: 'promote',
        stagingOperationId: first.value.operation.id },
    };
    mustOk(await store.recordMarketplaceReleaseUpdate(production), 'record promotion');
    const cancelled = mustOk(await store.cancelMarketplacePromotion(instanceId, production.operation.id), 'cancel promotion');
    if (!cancelled.operation.cancelledAt ||
        (await store.verifyMarketplaceReleaseUpdate(instanceId, production.operation.id, { ...evidence, environment: 'production' })).ok ||
        (await store.getMarketplaceReleasePin(instanceId, 'production'))?.release.version !== original.version) {
      return { status: 'fail', detail: 'cancelling a promotion must keep the original production pin' };
    }
    const replacement = { ...production, idempotencyKey: randomUUID(), operation: { ...production.operation, id: randomUUID() } };
    mustOk(await store.recordMarketplaceReleaseUpdate(replacement), 'replace cancelled promotion');
    if (!(await store.getMarketplaceReleaseUpdate(instanceId, production.operation.id))?.operation.cancelledAt) {
      return { status: 'fail', detail: 'cancelling a promotion must keep its history' };
    }
    const retained = await store.findRetainedMarketplaceRelease(instanceId, next);
    const installed = await store.getMarketplaceInstall(team.id, instance.name);
    const active = await store.getMarketplaceReleasePin(instanceId, 'staging');
    return active?.release.version === next.version && retained?.receipt.id === 'successor' &&
      installed?.receipt.release.version === original.version
      ? { status: 'pass', detail: 'operation replay is durable, verification advances only staging, and the original receipt is intact' }
      : { status: 'fail', detail: 'the verified or retained release was lost' };
  });

  await add('marketplace links preserve team scope and remain revoked on connect replay', async () => {
    const store = await fresh();
    const owner = mustOk(await store.createTeam({ name: tName('marketplace-owner') }), 'owner');
    const peer = mustOk(await store.createTeam({ name: tName('marketplace-peer') }), 'peer');
    const id = randomUUID();
    const valid = await store.connectMarketplaceInstallation(owner.id, id) &&
      await store.connectMarketplaceInstallation(owner.id, id) &&
      await store.marketplaceInstallationConnected(owner.id, id) &&
      !await store.connectMarketplaceInstallation(peer.id, id) &&
      !await store.marketplaceInstallationConnected(peer.id, id) &&
      !await store.disconnectMarketplaceInstallation(peer.id, id) &&
      await store.disconnectMarketplaceInstallation(owner.id, id) &&
      !await store.connectMarketplaceInstallation(owner.id, id) &&
      !await store.marketplaceInstallationConnected(owner.id, id);
    return valid ? { status: 'pass', detail: 'owner scoped, disconnected, replay refused' }
      : { status: 'fail', detail: 'marketplace ownership or revocation differed' };
  });

  await add('installation workspace seeds once and preserves later ownership changes', async () => {
    const store = await fresh();
    const issuer = 'https://installation.example.test';
    const subject = randomUUID();
    const first = mustOk(await store.resolvePerson({ issuer, subject }), 'first owner').person;
    const next = mustOk(await store.resolvePerson({ issuer, subject: randomUUID() }), 'next owner').person;
    const input = { id: `team-${subject}`, name: tName('workspace'), personId: first.id };
    const seeded = await Promise.all([store.seedInstallationTeam(input), store.seedInstallationTeam(input)]);
    if (seeded.some((result) => !result.ok || result.value.id !== input.id)) {
      throw new Error('Concurrent start did not establish the same workspace');
    }
    const owners = await store.listTeamMembers(input.id);
    if (owners.length !== 1 || owners[0]?.personId !== first.id || owners[0]?.role !== 'owner') {
      throw new Error('Workspace did not start with exactly one owner');
    }
    mustOk(await store.putTeamMember({ teamId: input.id, personId: next.id, role: 'owner' }), 'new owner');
    mustOk(await store.changeTeamMember(input.id, next.id, first.id, null), 'remove first owner');
    mustOk(await store.seedInstallationTeam(input), 'restart');
    const foreign = await store.seedInstallationTeam({ ...input, id: `team-${randomUUID()}` });
    if (foreign.ok || (await store.listTeamMembers(input.id)).some(({ personId }) => personId === first.id)) {
      throw new Error('Install replay changed access or claimed a workspace with an occupied name');
    }
    return { status: 'pass', detail: 'Concurrent starts converge and later ownership survives restart' };
  });

  await add('membership changes keep an acting owner and refuse a former owner', async () => {
    const { store, team } = await seed();
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://membership.example.test', subject: randomUUID() }), 'owner').person;
    const member = mustOk(await store.resolvePerson({ issuer: 'https://membership.example.test', subject: randomUUID() }), 'member').person;
    mustOk(await store.putTeamMember({ teamId: team.id, personId: owner.id, role: 'owner' }), 'owner member');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: member.id, role: 'member' }), 'new member');
    if ((await store.changeTeamMember(team.id, owner.id, owner.id, null)).ok ||
        (await store.changeTeamMember(team.id, member.id, owner.id, 'member')).ok) throw new Error('Non-owner or self removal was accepted');
    mustOk(await store.changeTeamMember(team.id, owner.id, member.id, 'owner'), 'promote');
    const decisions = await Promise.all([
      store.changeTeamMember(team.id, owner.id, member.id, 'member'),
      store.changeTeamMember(team.id, member.id, owner.id, 'member'),
    ]);
    const roster = await store.listTeamMembers(team.id);
    const survivor = roster.find(({ role }) => role === 'owner');
    const removed = roster.find(({ role }) => role === 'member');
    if (decisions.filter(({ ok }) => ok).length !== 1 || !survivor || !removed) throw new Error('Concurrent demotion lost the remaining owner');
    mustOk(await store.changeTeamMember(team.id, survivor.personId, removed.personId, null), 'remove');
    if ((await store.teamsForPerson(removed.personId)).includes(team.id)) throw new Error('Removed member kept access');
    return { status: 'pass', detail: 'owner checked at write, concurrent demotion leaves an owner, access revoked on removal' };
  });

  for (const template of ['starter-web', 'starter-worker'] as const) {
    await add(`verified ${template} updates are ordered, team-scoped and durable`, async () => {
      const { store, team, instance: unrelated } = await seed();
      const peer = mustOk(await store.createTeam({ name: tName('starter-peer') }), 'peer team');
      const registration = {
        teamId: team.id, name: template, template,
        templateRef: { repo: `platfolio-fixtures/${template}`, commitSha: 'e'.repeat(40) },
        state: 'live' as const, projectId: randomUUID(), deploymentId: randomUUID(),
        ...(template === 'starter-web' ? { origin: 'https://starter.up.railway.app' } : {}), observedAt: '2026-11-24T00:00:00.000Z',
      };
      const [first, replay] = (await Promise.all([
        store.recordHostedStarter(registration), store.recordHostedStarter(registration),
      ])).map((result) => mustOk(result, 'register'));
      if (!first || first.id !== replay?.id) throw new Error('The same deployment acquired multiple instances');
      if ((await store.recordHostedStarter({ ...registration, teamId: peer.id })).ok ||
          (await store.recordHostedStarter({ ...registration, name: unrelated.name })).ok ||
          (await store.listInstances(peer.id)).length) throw new Error('Registration adopted a different app or team');
      const idle = mustOk(await store.recordHostedStarter({ ...registration, state: 'paused', observedAt: '2026-11-24T00:00:01.000Z' }), 'keep');
      await store.recordHostedStarter(registration);
      const paused = mustOk(await store.getInstanceEnvironment(first.id, 'staging'), 'staging state');
      if (idle.state !== 'paused' || paused.state !== 'paused' || (await store.getInstanceEnvironment(first.id, 'production')).ok) {
        throw new Error('A stale report or extra environment changed the result');
      }
      const restored = mustOk(await store.recordHostedStarter({
        ...registration, deploymentId: randomUUID(), observedAt: '2026-11-24T00:00:02.000Z',
      }), 'restore');
      const hosting = mustOk(await store.getHostedStarter(first.id), 'read hosting');
      if (restored.id !== first.id || restored.state !== 'live' || hosting.deploymentId === registration.deploymentId || hosting.origin !== registration.origin) {
        throw new Error('Restore lost the instance or its new deployment');
      }
      const activity = await store.recentAuditForTargets([first.id], 3);
      if (activity.map(({ action }) => action).join(',') !== 'hosting.verified,hosting.paused,hosting.verified') {
        throw new Error('Verified transitions did not appear once each in the app audit');
      }
      return { status: 'pass', detail: 'one app, isolated scope, ordered retain and restore' };
    });
  }

  await add('hosted availability records confirmed outages and ignores stale deployments', async () => {
    const { store, team } = await seed();
    const deploymentId = randomUUID();
    const app = mustOk(await store.recordHostedStarter({
      teamId: team.id, name: 'starter-web', template: 'starter-web',
      templateRef: { repo: 'platfolio-fixtures/starter-web', commitSha: 'e'.repeat(40) },
      state: 'live', projectId: randomUUID(), deploymentId, origin: 'https://starter.up.railway.app',
      observedAt: '2026-11-24T00:00:00.000Z',
    }), 'registered app');
    const check = (at: number, passing: boolean, deployment = deploymentId) => store.recordHostedAppCheck({
      instanceId: app.id, deploymentId: deployment, passing,
      checkedAt: new Date(Date.UTC(2026, 10, 24, 0, 0, at)).toISOString(),
    });
    await check(2, false);
    if ((await store.getHostedAppCheck(app.id))?.state !== 'checking') throw new Error('A single miss became an outage');
    await check(1, false);
    await check(3, false, randomUUID());
    if ((await store.getHostedAppCheck(app.id))?.state !== 'checking') throw new Error('A stale or unrelated check changed status');
    await check(4, false);
    if ((await store.getHostedAppCheck(app.id))?.state !== 'down') throw new Error('Repeated failures did not appear');
    await check(5, false);
    await check(6, true);
    const updates = await store.recentAuditForTargets([app.id], 10);
    const transitions = updates.map(({ action }) => action).filter((action) => action.startsWith('availability.'));
    if ((await store.getHostedAppCheck(app.id))?.state !== 'up' || transitions.join(',') !== 'availability.up,availability.down') {
      throw new Error('Recovery or outage history was duplicated or missing');
    }
    return { status: 'pass', detail: 'two misses confirm an outage, valid recovery appears once' };
  });

  await add('notification rules are unique to the person, app, environment and event', async () => {
    const { store, team, instance } = await seed();
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://rules.example.test', subject: randomUUID() }), 'owner').person;
    const member = mustOk(await store.resolvePerson({ issuer: 'https://rules.example.test', subject: randomUUID() }), 'member').person;
    mustOk(await store.putTeamMember({ teamId: team.id, personId: owner.id, role: 'owner' }), 'owner member');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: member.id, role: 'member' }), 'member');
    const input = { instanceId: instance.id, event: 'app-outage' as const, enabled: true };
    const rule = mustOk(await store.saveNotificationRule(member.id, input), 'save');
    if ((await store.saveNotificationRule(member.id, input)).ok ||
        (await store.saveNotificationRule(owner.id, { ...input, id: rule.id, enabled: false })).ok ||
        (await store.saveNotificationRule(member.id, { ...input, environment: 'unknown' })).ok) throw new Error('Invalid rule accepted');
    mustOk(await store.setInstanceEnvironment({ instanceId: instance.id, environment: 'staging', state: 'live' }), 'staging environment');
    const exact = mustOk(await store.saveNotificationRule(member.id, { ...input, environment: 'staging' }), 'environment rule');
    if (!await store.removeNotificationRule(member.id, instance.id, exact.id) || (await store.listNotificationRules(owner.id)).length) {
      throw new Error('Rule deletion or isolation failed');
    }
    mustOk(await store.changeTeamMember(team.id, owner.id, member.id, null), 'revoke member');
    if ((await store.listNotificationRules(member.id)).length) throw new Error('Rule survived revoked team access');
    return { status: 'pass', detail: 'scoped uniqueness, rule ownership, and recheck after membership removal' };
  });

  await add('notification email leases deduplicate overlapping rules and respect revoked membership', async () => {
    const { store, team, instance } = await seed();
    const issuer = 'https://notification-delivery.example.test';
    const subject = randomUUID();
    const owner = mustOk(await store.resolvePerson({ issuer, subject: randomUUID() }), 'owner').person;
    const person = mustOk(await store.resolvePerson({ issuer, subject }), 'recipient').person;
    mustOk(await store.putTeamMember({ teamId: team.id, personId: owner.id, role: 'owner' }), 'owner membership');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: person.id, role: 'member' }), 'recipient membership');
    mustOk(await store.setInstanceEnvironment({ instanceId: instance.id, environment: 'staging', state: 'live' }), 'staging');
    const rule = { instanceId: instance.id, event: 'secret-updated' as const, enabled: true };
    mustOk(await store.saveNotificationRule(person.id, rule), 'all environments');
    mustOk(await store.saveNotificationRule(person.id, { ...rule, environment: 'staging' }), 'one environment');
    const enabledAt = new Date().toISOString();
    if (!await store.setNotificationEmailPreference(person.id, { issuer, subject, enabledAt })) throw new Error('Opt-in was refused');
    const at = new Date(Date.now() + 1_500).toISOString();
    const audit = { actorKind: 'user' as const, actorRef: owner.id, action: 'secret.deliver', target: instance.id,
      detail: { environment: 'staging', name: 'sample-secret' }, at };
    const update = mustOk(await store.appendAudit(audit), 'event');
    const switchedOff = await store.leaseNotificationEmails('https://different.example.test', at);
    if (switchedOff.length) throw new Error('A directory could lease a person from a different issuer');
    const leases = (await Promise.all([store.leaseNotificationEmails(issuer, at), store.leaseNotificationEmails(issuer, at)])).flat();
    if (leases.length !== 1) throw new Error('Expected exactly one lease for two overlapping rules and two workers');
    const delivery = leases[0]!;
    if (delivery.auditId !== update.id || delivery.preference.subject !== subject || delivery.environment !== 'staging' ||
        JSON.stringify(delivery).includes('sample-secret')) throw new Error('Incorrect email projection');
    await store.settleNotificationEmail(delivery, at);
    const retry = await store.leaseNotificationEmails(issuer, at);
    if (retry.length !== 1 || retry[0]?.attempts !== 2) throw new Error('A due retry could not be leased');
    await store.settleNotificationEmail(retry[0]!, null);
    mustOk(await store.appendAudit(audit), 'next event');
    mustOk(await store.changeTeamMember(team.id, owner.id, person.id, null), 'remove recipient');
    if ((await store.leaseNotificationEmails(issuer, at)).length !== 0) throw new Error('A former member received a lease');
    return { status: 'pass', detail: 'isolated, bounded, deduplicated delivery with no secret naming or stale team membership' };
  });

  await add('describe: names the driver and its readiness', async () => {
    const store = await fresh();
    const info = store.describe();
    return info.driver.length > 0 && typeof info.schemaReady === 'boolean'
      ? { status: 'pass', detail: `${info.driver}, schemaReady=${String(info.schemaReady)}` }
      : { status: 'fail', detail: `unhelpful describe(): ${JSON.stringify(info)}` };
  });

  await add('marketplace enrollment expires, is spent once, and revokes its registry credential', async () => {
    const store = await fresh();
    const owner = mustOk(await store.createTeam({ name: tName('enrollment-owner') }), 'owner');
    const peer = mustOk(await store.createTeam({ name: tName('enrollment-peer') }), 'peer');
    const id = randomUUID();
    const expiration = '2099-01-02T00:00:00Z';
    const before = '2099-01-01T00:00:00Z';
    const valid = await store.issueMarketplaceEnrollment(owner.id, id, 'first', expiration) &&
      !await store.connectMarketplaceInstallation(owner.id, id) &&
      !await store.issueMarketplaceEnrollment(peer.id, id, 'wrong-team', expiration) &&
      !await store.redeemMarketplaceEnrollment(id, 'first', 'credential', expiration) &&
      await store.issueMarketplaceEnrollment(owner.id, id, 'second', expiration) &&
      !await store.redeemMarketplaceEnrollment(id, 'first', 'credential', before);
    const pending = await store.listMarketplaceInstallations(owner.id);
    const outside = await store.listMarketplaceInstallations(peer.id);
    const redemptions = await Promise.all([
      store.redeemMarketplaceEnrollment(id, 'second', 'credential', before),
      store.redeemMarketplaceEnrollment(id, 'second', 'credential', before),
    ]);
    const connected = await store.listMarketplaceInstallations(owner.id);
    const ended = redemptions.filter(Boolean).length === 1 &&
      await store.verifyMarketplaceCredential(id, 'credential') &&
      !await store.verifyMarketplaceCredential(randomUUID(), 'credential') &&
      !await store.issueMarketplaceEnrollment(owner.id, id, 'third', expiration) &&
      !await store.revokeMarketplaceCredential(id, 'different-credential') &&
      (await Promise.all([store.revokeMarketplaceCredential(id, 'credential'),
        store.revokeMarketplaceCredential(id, 'credential')])).every(Boolean) &&
      !await store.verifyMarketplaceCredential(id, 'credential') &&
      !await store.issueMarketplaceEnrollment(owner.id, id, 'after-revocation', expiration);
    const disconnected = await store.listMarketplaceInstallations(owner.id);
    const observed = [pending, connected, disconnected].every((list, index) => list.length === 1 &&
      list[0]?.installationId === id && list[0].state === ['pending', 'connected', 'disconnected'][index] &&
      Object.keys(list[0]).length === 2) && outside.length === 0;
    return valid && ended && observed ? { status: 'pass', detail: 'expires, atomically spends, and revokes' }
      : { status: 'fail', detail: 'marketplace enrollment or machine authorization differed' };
  });

  await add('marketplace release versions are immutable under concurrent publication', async () => {
    const store = await fresh();
    const release = { template: 'starter-worker', version: '2.0.0', installer: 'starter-worker@1',
      revision: '1'.repeat(40) } as const;
    const changed = { ...release, revision: '2'.repeat(40) };
    const alternatives = [release, changed];
    const results = await Promise.all(alternatives.map((item) => store.publishMarketplaceRelease(item)));
    const winner = alternatives[results.indexOf('created')];
    const list = await store.listMarketplaceReleases();
    const valid = winner && results.includes('conflict') && list.length === 1 && list[0]?.revision === winner.revision &&
      await store.publishMarketplaceRelease(winner) === 'existing' &&
      await store.publishMarketplaceRelease({ ...changed, version: '2.0.1' }) === 'created';
    return valid ? { status: 'pass', detail: 'version pin is write-once and a retry is safe' }
      : { status: 'fail', detail: 'publication changed or duplicated an existing version' };
  });

  await add('team and instance round-trip, ids assigned by the store', async () => {
    const { store, team, instance } = await seed();
    const readBack = await store.getInstance(instance.id);
    if (!readBack.ok) return { status: 'fail', detail: 'instance not found after create' };
    const teams = await store.listTeams();
    return teams.some((t) => t.id === team.id)
      ? { status: 'pass', detail: `${instance.id}, ${teams.length} team(s)` }
      : { status: 'fail', detail: 'listTeams did not include the created team' };
  });

  await add('team names are normalised, slugged and platform-unique (D45, #195)', async () => {
    const { store } = await seed();
    const suffix = String(++teamSeq);   // both spellings must land on the same name, so they share a suffix
    const made = mustOk(await store.createTeam({ name: `  Acme-Corp-${suffix} ` }), 'createTeam');
    if (made.name !== `acme-corp-${suffix}`) return { status: 'fail', detail: `not normalised: "${made.name}"` };
    const dupe = await store.createTeam({ name: `ACME-CORP-${suffix}` });
    const dupeVerdict = expectErr(dupe, 'conflict', 'a second team whose normalised name collides');
    if (dupeVerdict.status === 'fail') return dupeVerdict;
    // The address test: `team/name` is a URL segment, so these are not style preferences.
    // Names that stay invalid AFTER normalisation and suffixing. `UPPER` is not one of them: uppercase input
    // is normalised, not refused -- which is the friendlier reading of D45 and the one the pair above asserts.
    // My first version listed it here and the suite correctly refused to pass.
    for (const bad of ['Has Space', '-lead', 'trail-', 'a'.repeat(41), 'with/slash', 'under_score']) {
      // No suffix here: a refused name never persists, so there is nothing to collide with. Suffixing it was
      // my own error twice over -- it turned `-lead` into a valid slug by giving it a body, and `trail-` into a
      // valid one by giving it something to stop trailing. A fixture can defeat the thing it means to test.
      const refused = await store.createTeam({ name: bad });
      if (refused.ok) return { status: 'fail', detail: `accepted the team name "${bad}"` };
    }
    const readBack = mustOk(await store.getTeam(made.id), 'getTeam');
    // Compared against what was stored, not against a literal -- my first version hard-coded 'acme-corp' and
    // then failed on its own suffix, which is the same class of mistake as a snapshot that has to be edited.
    if (readBack.name !== made.name) return { status: 'fail', detail: `round-trip lost the name: ${readBack.name} != ${made.name}` };
    return { status: 'pass', detail: 'normalised, refused non-slugs, collides case-insensitively' };
  });

  await add('instance names are unique per team and reusable across teams (D45)', async () => {
    const { store, team, instance } = await seed();
    const dupe = await store.createInstance({ teamId: team.id, name: instance.name, template: 'starter-web' });
    const verdict = expectErr(dupe, 'conflict', 'a second instance with the same name in the same team');
    if (verdict.status === 'fail') return verdict;
    const other = mustOk(await store.createTeam({ name: tName('other-team') }), 'other team');
    const reused = await store.createInstance({ teamId: other.id, name: instance.name, template: 'starter-web' });
    // Two teams naming their own `marketing` is normal; a team having two is the collision. If both were
    // refused, `team/name` addressing would be over-constrained and users would invent suffixes.
    if (!reused.ok) return { status: 'fail', detail: `the same name in another team was refused: ${reasonOf(reused)}` };
    const badName = await store.createInstance({ teamId: team.id, name: 'Has Space', template: 'starter-web' });
    return expectErr(badName, 'conflict', 'a non-slug instance name');
  });

  await add('unknown ids answer with typed errors, never exceptions', async () => {
    const store = await fresh();
    const team = await store.getTeam('team-does-not-exist');
    const inst = await store.getInstance('inst-does-not-exist');
    const disp = await store.getDispatch('disp-nope');
    const allNotFound = [team, inst, disp].every((r) => !r.ok && r.code === 'not-found');
    return allNotFound ? { status: 'pass', detail: 'three lookups, three not-found' } : { status: 'fail', detail: JSON.stringify([team, inst, disp].map((r) => (r.ok ? 'ok' : r.code))) };
  });

  await add('referential guards: no instance without a team, no connection without an instance', async () => {
    const store = await fresh();
    const orphan = await store.createInstance({ teamId: 'team-missing', name: 'x', template: 'starter-web' });
    const a = expectErr(orphan, 'not-found', 'instance with unknown team');
    if (a.status === 'fail') return a;
    const conn = await store.putRepoConnection({ instanceId: 'inst-missing', repo: 'acme/app', defaultBranch: 'main', actionRef: 'e'.repeat(40), installedAt: new Date().toISOString() });
    return expectErr(conn, 'not-found', 'repo connection for unknown instance');
  });

  await add('persons and identities: the same subject in two realms is two people (#177)', async () => {
    const store = await fresh();
    const first = mustOk(await store.resolvePerson({ issuer: 'https://idp-a.test/realms/t', subject: 'shared-subject' }), 'resolve A');
    const again = mustOk(await store.resolvePerson({ issuer: 'https://idp-a.test/realms/t', subject: 'shared-subject' }), 'resolve A again');
    if (again.created || again.person.id !== first.person.id) {
      return { status: 'fail', detail: `re-resolving the same identity made a new person (created=${String(again.created)})` };
    }
    const twin = mustOk(await store.resolvePerson({ issuer: 'https://idp-b.test/realms/t', subject: 'shared-subject' }), 'resolve B');
    if (twin.person.id === first.person.id) {
      return { status: 'fail', detail: 'two issuers that mint the same sub were collapsed into one person -- the exact defect this change removes' };
    }
    const concurrentProof = { issuer: 'https://idp-a.test/realms/t', subject: 'concurrent-' + randomUUID() };
    const before = (await store.listPersons()).length;
    const parallel = (await Promise.all([store.resolvePerson(concurrentProof), store.resolvePerson(concurrentProof)]))
      .map(result => mustOk(result, 'parallel first sign-in'));
    if (parallel[0]!.person.id !== parallel[1]!.person.id || parallel.filter(({ created }) => created).length !== 1 ||
        (await store.listPersons()).length !== before + 1) {
      return { status: 'fail', detail: 'concurrent sign-ins did not resolve to a single person' };
    }
    const identitiesA = await store.listIdentities(first.person.id);
    if (identitiesA.length !== 1) return { status: 'fail', detail: `person A lists ${String(identitiesA.length)} identities` };

    const team = mustOk(await store.createTeam({ name: tName('identity-team') }), 'createTeam');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: first.person.id, role: 'owner' }), 'putTeamMember');
    const byA = await store.teamsForPerson(first.person.id);
    const byB = await store.teamsForPerson(twin.person.id);
    if (byA.length !== 1 || byB.length !== 0) {
      return { status: 'fail', detail: `membership leaked across people who share a subject string: A=${JSON.stringify(byA)} B=${JSON.stringify(byB)}` };
    }
    return { status: 'pass', detail: 'idempotent per (issuer, subject); two realms, two people, two memberships' };
  });

  await add('a reviewed identity address change preserves local ownership and notification preferences', async () => {
    const store = await fresh();
    const previous = 'https://private.fixture.up.railway.app/realms/platfolio';
    const current = 'https://identity.example.test/realms/platfolio';
    const external = 'https://hub.example.test/realms/platfolio';
    const subject = 'issuer-migration-owner';
    const owner = mustOk(await store.resolvePerson({ issuer: previous, subject }), 'owner').person;
    const unrelated = mustOk(await store.resolvePerson({ issuer: external, subject }), 'unrelated').person;
    const team = mustOk(await store.createTeam({ name: tName('issuer-migration') }), 'team');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: owner.id, role: 'owner' }), 'membership');
    if (!await store.setNotificationEmailPreference(owner.id, { issuer: previous, subject, enabledAt: new Date().toISOString() })) {
      return { status: 'fail', detail: 'could not enable email on the original issuer' };
    }
    await store.rebindLocalIdentityIssuer(previous, current);
    await store.rebindLocalIdentityIssuer(previous, current);
    const continued = mustOk(await store.resolvePerson({ issuer: current, subject }), 'resolve after switch');
    const preference = await store.getNotificationEmailPreference(owner.id);
    const membership = await store.getTeamMember(team.id, continued.person.id);
    if (continued.created || continued.person.id !== owner.id || preference?.issuer !== current || !membership.ok ||
        membership.value.role !== 'owner' || mustOk(await store.getPersonByIdentity(external, subject), 'hub user').id !== unrelated.id) {
      return { status: 'fail', detail: 'the switch did not preserve the same owner and unrelated identity' };
    }
    await store.rebindLocalIdentityIssuer(current, previous);
    if ((await store.getNotificationEmailPreference(owner.id))?.issuer !== previous) {
      return { status: 'fail', detail: 'could not restore the original notification issuer' };
    }
    const conflict = await store.rebindLocalIdentityIssuer(previous, external).then(() => false, () => true);
    return conflict
      ? { status: 'pass', detail: 'the address, retry and rollback preserved the owner and rejected a conflicting identity' }
      : { status: 'fail', detail: 'an existing unrelated identity was accepted as a migration target' };
  });

  await add('persons may hold several proofs, and dropping one does not revoke access', async () => {
    const store = await fresh();
    const team = mustOk(await store.createTeam({ name: tName('multi-proof') }), 'createTeam');
    const person = mustOk(await store.resolvePerson({ issuer: 'https://first.test', subject: 'p1' }), 'first proof');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: person.person.id, role: 'member' }), 'member');
    mustOk(await store.linkIdentity({ personId: person.person.id, issuer: 'https://second.test', subject: 'p1' }), 'second proof');

    const other = mustOk(await store.resolvePerson({ issuer: 'https://first.test', subject: 'p2' }), 'unrelated local person');
    const conflicting = await store.linkIdentity({ personId: other.person.id, issuer: 'https://second.test', subject: 'p1' });
    if (conflicting.ok || conflicting.code !== 'conflict') return { status: 'fail', detail: 'an existing proof was reassigned' };
    if (await store.getHubSignIn(team.id)) return { status: 'fail', detail: 'hub sign-in started enabled' };
    const trust = { issuer: 'https://second.test', clientId: 'private-fixture' };
    await store.setHubSignIn(team.id, trust);
    const saved = await store.getHubSignIn(team.id);
    if (saved?.issuer !== trust.issuer || saved.clientId !== trust.clientId) return { status: 'fail', detail: 'hub opt-in was not saved' };
    await store.setHubSignIn(team.id, undefined);
    if (await store.getHubSignIn(team.id)) return { status: 'fail', detail: 'hub opt-out remained enabled' };

    const viaSecond = mustOk(await store.getPersonByIdentity('https://second.test', 'p1'), 'resolve by second proof');
    if (viaSecond.id !== person.person.id) return { status: 'fail', detail: 'the second proof resolved to a different person' };
    mustOk(await store.unlinkIdentity('https://first.test', 'p1'), 'unlink first proof');
    const teams = await store.teamsForPerson(person.person.id);
    if (teams.length !== 1) {
      return { status: 'fail', detail: `removing one proof changed membership to ${JSON.stringify(teams)} -- the person still has a valid proof` };
    }
    const afterUnlink = await store.getPersonByIdentity('https://first.test', 'p1');
    if (afterUnlink.ok) return { status: 'fail', detail: 'the unlinked proof still resolves' };
    return { status: 'pass', detail: 'several proofs, one membership; a dropped proof costs nothing' };
  });

  await add('membership requires a real person and answers with typed not-found otherwise', async () => {
    const { store, team } = await seed();
    const ghost = await store.putTeamMember({ teamId: team.id, personId: 'person-never-created', role: 'member' });
    const verdict = expectErr(ghost, 'not-found', 'membership for an unknown person');
    if (verdict.status === 'fail') return verdict;
    const teamless = await store.putTeamMember({ teamId: 'team-does-not-exist', personId: mustOk(await store.resolvePerson({ issuer: 'https://x.test', subject: 's' }), 'resolve').person.id, role: 'member' });
    return expectErr(teamless, 'not-found', 'membership in an unknown team');
  });

  await add('a refused write leaves no row readable afterwards', async () => {
    // The two drivers differ here on purpose: Postgres enforces the foreign key, the double checks by hand.
    // Both must refuse, because an orphaned membership would grant access to a team that does not exist.
    const { store } = await seed();
    const ghost = mustOk(await store.resolvePerson({ issuer: 'https://ghost.test', subject: 'sub-y' }), 'resolve ghost person');
    const rejected = await store.putTeamMember({ teamId: 'team-does-not-exist', personId: ghost.person.id, role: 'owner' });
    if (rejected.ok) return { status: 'fail', detail: 'the write was accepted' };
    const listed = await store.teamsForPerson(ghost.person.id);
    return listed.length === 0
      ? { status: 'pass', detail: `refused as ${rejected.code} and nothing readable` }
      : { status: 'fail', detail: `refused but granted: ${JSON.stringify(listed)}` };
  });

  await add('bindings: same team binds, and both directions are queryable', async () => {
    const { store, team } = await seed();
    const providerInst = mustOk(await store.createInstance({ teamId: team.id, name: 'identity', template: 'shared-identity' }), 'provider instance');
    const consumerInst = mustOk(await store.createInstance({ teamId: team.id, name: 'app', template: 'starter-web' }), 'consumer instance');
    const offer = mustOk(await store.publishCapability({
      instanceId: providerInst.id, teamId: team.id, capability: 'identity',
      outputs: [{ output: 'issuer', kind: 'url', state: 'issued-and-placed' }, { output: 'client_secret', kind: 'secret', state: 'not-issued' }],
    }), 'publishCapability');
    const binding = mustOk(await store.bindCapability({
      consumerInstanceId: consumerInst.id, capability: 'identity', providerInstanceId: offer.instanceId,
      destinations: [{ output: 'issuer', into: ['OIDC_ISSUER'] }, { output: 'client_secret', into: ['OIDC_CLIENT_SECRET'] }],
      boundBy: 'person-test',
    }), 'bindCapability');
    const preservedOffer = mustOk(await store.ensureCapabilityOffer({ ...offer, outputs: [] }), 'preserve offer');
    const preservedBinding = mustOk(await store.ensureCapabilityBinding({ ...binding, destinations: [] }), 'preserve binding');
    if (preservedOffer.outputs.length !== offer.outputs.length || preservedBinding.destinations.length !== binding.destinations.length ||
        preservedOffer.publishedAt !== offer.publishedAt || preservedBinding.boundAt !== binding.boundAt) {
      return { status: 'fail', detail: 'preserve mode replaced metadata on an existing offer or binding' };
    }
    const target = { teamId: team.id, consumerInstanceId: consumerInst.id, providerInstanceId: providerInst.id,
      boundAt: binding.boundAt, environment: 'staging', providerEnvironment: 'production', clientType: 'confidential' } as const;
    const [first, second] = await Promise.all([store.reserveIdentityClient(target), store.reserveIdentityClient(target)]);
    if (!first || first.boundAt !== target.boundAt || !second || second.providerInstanceId !== first.providerInstanceId ||
        (await store.unbindCapability(consumerInst.id, 'identity')).ok || (await store.bindCapability(binding)).ok) {
      return { status: 'fail', detail: 'a reserved client must keep its original dependency through retries and concurrent binding changes' };
    }
    await store.releaseIdentityClient(target);
    if (await store.getIdentityClient(consumerInst.id, 'staging')) return { status: 'fail', detail: 'the revoked reservation is still present' };
    const consumers = await store.listConsumers(providerInst.id);
    if (consumers.length !== 1 || consumers[0]?.consumerInstanceId !== consumerInst.id) {
      return { status: 'fail', detail: `listConsumers gave ${JSON.stringify(consumers.map((c) => c.consumerInstanceId))}` };
    }
    const mine = await store.listBindings(consumerInst.id);
    if (mine.length !== 1 || mine[0]?.state !== 'bound') return { status: 'fail', detail: `consumer side: ${JSON.stringify(mine)}` };
    const available = await store.availableOffersForTeam(team.id, 'identity');
    if (available.length !== 1) return { status: 'fail', detail: `in-team discovery gave ${String(available.length)} offers` };
    const republished = mustOk(await store.publishCapability({ instanceId: offer.instanceId, teamId: team.id, capability: 'identity', outputs: [{ output: 'issuer', kind: 'url', state: 'issued-and-placed' }] }), 'republish');
    if (republished.instanceId !== offer.instanceId || republished.capability !== offer.capability) {
      return { status: 'fail', detail: `republish returned a different offer: ${JSON.stringify(republished)}` };
    }
    const offers = await store.listCapabilityOffers(team.id);
    if (offers.length !== 1) return { status: 'fail', detail: `republish accumulated ${String(offers.length)} offers` };
    return { status: 'pass', detail: 'bound, both directions listed, in-team discovery works, republish is idempotent' };
  });

  await add('bindings: self-binding is refused by the shared policy', async () => {
    const { store, team, instance } = await seed();
    const offer = mustOk(await store.publishCapability({ instanceId: instance.id, teamId: team.id, capability: 'identity', outputs: [{ output: 'issuer', kind: 'url', state: 'issued-and-placed' }] }), 'publish');
    const verdict = checkBindingPolicy({
      consumer: instance, provider: instance, offer,
      required: [{ output: 'issuer', into: ['OIDC_ISSUER'] }], shares: [],
    });
    if (verdict.ok) return { status: 'fail', detail: 'policy allowed an instance to bind to its own capability' };
    return { status: 'pass', detail: `refused: ${reasonOf(verdict.error)}` };
  });

  await add('bindings: cross-team needs a live share, and revoke ages rather than deletes (D42)', async () => {
    const store = await fresh();
    const teamA = mustOk(await store.createTeam({ name: 'team-a' }), 'teamA');
    const teamB = mustOk(await store.createTeam({ name: 'team-b' }), 'teamB');
    const providerInst = mustOk(await store.createInstance({ teamId: teamA.id, name: 'idp', template: 'shared-identity' }), 'provider');
    const consumerInst = mustOk(await store.createInstance({ teamId: teamB.id, name: 'app', template: 'starter-web' }), 'consumer');
    mustOk(await store.publishCapability({ instanceId: providerInst.id, teamId: teamA.id, capability: 'identity', outputs: [{ output: 'issuer', kind: 'url', state: 'issued-and-placed' }] }), 'publish');

    const offerRead = await store.getCapabilityOffer(providerInst.id, 'identity');
    if (!offerRead.ok) return { status: 'fail', detail: 'offer unreadable' };
    const denied = checkBindingPolicy({ consumer: consumerInst, provider: providerInst, offer: offerRead.value, required: [{ output: 'issuer', into: ['OIDC_ISSUER'] }], shares: [] });
    if (denied.ok) return { status: 'fail', detail: 'cross-team bind allowed with no share' };

    mustOk(await store.shareCapability({ instanceId: providerInst.id, capability: 'identity', toTeamId: teamB.id, sharedBy: 'sub-a' }), 'share');
    const shares = await store.listCapabilityShares(providerInst.id, 'identity');
    const allowed = checkBindingPolicy({ consumer: consumerInst, provider: providerInst, offer: offerRead.value, required: [{ output: 'issuer', into: ['OIDC_ISSUER'] }], shares });
    if (!allowed.ok) return { status: 'fail', detail: `share granted, policy still refuses: ${reasonOf(allowed.error)}` };
    const discoverable = await store.availableOffersForTeam(teamB.id, 'identity');
    if (discoverable.length !== 1) return { status: 'fail', detail: `shared offer not discoverable by team B (${String(discoverable.length)})` };

    mustOk(await store.bindCapability({ consumerInstanceId: consumerInst.id, capability: 'identity', providerInstanceId: providerInst.id, destinations: [{ output: 'issuer', into: ['OIDC_ISSUER'] }], boundBy: 'person-b' }), 'bind');
    mustOk(await store.revokeCapabilityShare(providerInst.id, 'identity', teamB.id), 'revoke');
    const after = await store.getBinding(consumerInst.id, 'identity');
    if (!after.ok) return { status: 'fail', detail: 'revoking the share DELETED the binding -- the app loses its record of what it points at' };
    if (after.value.state !== 'stale') return { status: 'fail', detail: `state after revoke is ${after.value.state}, expected stale` };
    const hidden = await store.availableOffersForTeam(teamB.id, 'identity');
    return hidden.length === 0
      ? { status: 'pass', detail: 'share gates the bind; revoke ages to stale and withdraws discovery' }
      : { status: 'fail', detail: 'the revoked offer is still discoverable to the former consumer' };
  });

  await add('invitations: pending is not a membership, and one address one pending row (D44)', async () => {
    const { store, team } = await seed();
    const owner = mustOk(await store.resolvePerson({ issuer: 'https://inviter.test', subject: 'inviter' }), 'inviter person');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: owner.person.id, role: 'owner' }), 'owner member');
    // Counted against the fixture's own baseline rather than an absolute: `seed()` creates what it creates,
    // and an assertion of `1` would have been a claim about the suite rather than about invitations.
    const personsBefore = (await store.listPersons()).length;
    const invitation = mustOk(await store.createInvitation({ teamId: team.id, email: '  New-Hire@Example.TEST ', role: 'member', invitedBy: owner.person.id }), 'create');
    if (invitation.email !== 'new-hire@example.test') return { status: 'fail', detail: `address not normalised: ${invitation.email}` };

    // Inviting a stranger must not create a person, an identity, or a membership -- the three ways a naive
    // implementation leaks an unauthorised role into the authorization table.
    const members = await store.listTeamMembers(team.id);
    if (members.length !== 1) return { status: 'fail', detail: `an invitation created a membership: ${String(members.length)} members` };
    const persons = await store.listPersons();
    if (persons.length !== personsBefore) return { status: 'fail', detail: `an invitation created ${String(persons.length - personsBefore)} person row(s) for someone who has not proven anything yet` };

    const dupe = await store.createInvitation({ teamId: team.id, email: 'new-hire@example.test', role: 'owner', invitedBy: owner.person.id });
    const verdict = expectErr(dupe, 'conflict', 'a second pending invitation for the same address');
    if (verdict.status === 'fail') return verdict;
    // Different casing is the same person -- otherwise two pending rows with different roles is a real state.
    const dupeCase = await store.createInvitation({ teamId: team.id, email: 'NEW-HIRE@example.test', role: 'member', invitedBy: owner.person.id });
    if (dupeCase.ok) return { status: 'fail', detail: 'case-only difference produced a second pending invitation' };

    const listed = await store.listInvitations(team.id);
    if (listed.length !== 1) return { status: 'fail', detail: `team listing gave ${String(listed.length)} rows` };
    const noTeam = await store.createInvitation({ teamId: 'team-missing', email: 'x@example.test', role: 'member', invitedBy: owner.person.id });
    return expectErr(noTeam, 'not-found', 'an invitation into a team that does not exist');
  });

  await add('invitations: acceptance is atomic and grants exactly the invited role', async () => {
    const { store, team } = await seed();
    const inviter = mustOk(await store.resolvePerson({ issuer: 'https://inviter.test', subject: 'inviter' }), 'inviter');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: inviter.person.id, role: 'owner' }), 'owner');
    const invitation = mustOk(await store.createInvitation({ teamId: team.id, email: 'hire@example.test', role: 'member', invitedBy: inviter.person.id }), 'create');
    const invitee = mustOk(await store.resolvePerson({ issuer: 'https://idp-b.test', subject: 'hire-1' }), 'invitee person');

    const accepted = mustOk(await store.acceptInvitation(invitation.id, invitee.person.id), 'accept');
    if (accepted.invitation.state !== 'accepted' || accepted.invitation.acceptedBy !== invitee.person.id) {
      return { status: 'fail', detail: `invitation state: ${JSON.stringify(accepted.invitation)}` };
    }
    const member = mustOk(await store.getTeamMember(team.id, invitee.person.id), 'read membership');
    if (member.role !== 'member') return { status: 'fail', detail: `granted ${member.role} instead of the invited role` };
    const teams = await store.teamsForPerson(invitee.person.id);
    if (!teams.includes(team.id)) return { status: 'fail', detail: `accepted but not a member of anything: ${JSON.stringify(teams)}` };

    const again = await store.acceptInvitation(invitation.id, invitee.person.id);
    const secondVerdict = expectErr(again, 'conflict', 'a second acceptance of the same invitation');
    if (secondVerdict.status === 'fail') return secondVerdict;
    const ghost = await store.acceptInvitation('inv-does-not-exist', invitee.person.id);
    return expectErr(ghost, 'not-found', 'acceptance of an unknown invitation');
  });

  await add('invitations: expiry and revocation are observed, and a receipt is a field', async () => {
    const { store, team } = await seed();
    const inviter = mustOk(await store.resolvePerson({ issuer: 'https://inviter.test', subject: 'inviter' }), 'inviter');
    const live = mustOk(await store.createInvitation({ teamId: team.id, email: 'live@example.test', role: 'member', invitedBy: inviter.person.id }), 'live');
    const stale = mustOk(await store.createInvitation({ teamId: team.id, email: 'stale@example.test', role: 'member', invitedBy: inviter.person.id, ttlDays: -1 }), 'already expired');
    const aged = await store.findInvitationsForEmail('stale@example.test');
    if (aged[0]?.state !== 'expired') return { status: 'fail', detail: `expired row reads as ${String(aged[0]?.state)}` };
    const refused = await store.acceptInvitation(stale.id, inviter.person.id);
    const expiryVerdict = expectErr(refused, 'conflict', 'acceptance of an expired invitation');
    if (expiryVerdict.status === 'fail') return expiryVerdict;

    const withReceipt = mustOk(await store.setInvitationEmailResult(live.id, { receipt: 'mailpit-id-1' }), 'receipt');
    if (withReceipt.emailReceipt !== 'mailpit-id-1') return { status: 'fail', detail: 'the transport receipt did not stick' };
    // A later failed resend must not erase the earlier success, and vice versa: both are facts (D46).
    const afterError = mustOk(await store.setInvitationEmailResult(live.id, { error: 'relay 550' }), 'error');
    if (afterError.emailReceipt !== 'mailpit-id-1') return { status: 'fail', detail: 'a failure write erased the prior receipt' };
    const unknown = await store.setInvitationEmailResult('inv-nope', { receipt: 'x' });
    const unknownVerdict = expectErr(unknown, 'not-found', 'a receipt for an unknown invitation');
    if (unknownVerdict.status === 'fail') return unknownVerdict;

    const revoked = mustOk(await store.revokeInvitation(live.id), 'revoke');
    if (revoked.state !== 'revoked') return { status: 'fail', detail: `revoked row reads ${revoked.state}` };
    const acceptAfterRevoke = await store.acceptInvitation(live.id, inviter.person.id);
    return expectErr(acceptAfterRevoke, 'conflict', 'acceptance after revocation');
  });

  await add('per-environment state: two environments, two truthful rows (#179)', async () => {
    const { store, instance } = await seed();
    const missingInstance = await store.setInstanceEnvironment({ instanceId: 'inst-never', environment: 'production', state: 'live' });
    const guard = expectErr(missingInstance, 'not-found', 'state for an unknown instance');
    if (guard.status === 'fail') return guard;

    const production = mustOk(await store.setInstanceEnvironment({ instanceId: instance.id, environment: 'production', state: 'live', appliedPlanHash: 'a'.repeat(64) }), 'set production');
    const staging = mustOk(await store.setInstanceEnvironment({ instanceId: instance.id, environment: 'staging', state: 'degraded', attestationId: 'disp-1' }), 'set staging');
    if (production.state !== 'live' || staging.state !== 'degraded') return { status: 'fail', detail: 'rows did not round-trip their states' };

    const rows = await store.listInstanceEnvironments(instance.id);
    if (rows.length !== 2) return { status: 'fail', detail: `expected two environments, got ${String(rows.length)}` };

    // Upsert must not lose a value the second writer did not mention: the rollup would otherwise be computed
    // from rows that quietly shed their hashes.
    mustOk(await store.setInstanceEnvironment({ instanceId: instance.id, environment: 'staging', state: 'degraded', appliedPlanHash: 'b'.repeat(64) }), 'restaging');
    const after = mustOk(await store.getInstanceEnvironment(instance.id, 'staging'), 'read staging');
    if (after.appliedPlanHash !== 'b'.repeat(64)) return { status: 'fail', detail: `explicit hash not applied: ${String(after.appliedPlanHash)}` };
    mustOk(await store.setInstanceEnvironment({ instanceId: instance.id, environment: 'staging', state: 'degraded' }), 'touch staging again');
    const kept = await store.getInstanceEnvironment(instance.id, 'staging');
    if (!kept.ok) return { status: 'fail', detail: 'row lost on a no-op update' };
    const stillThere = kept.ok && (kept.value.attestationId === 'disp-1' || kept.value.appliedPlanHash !== undefined);
    const all = await store.listInstanceEnvironments('inst-none-exists');
    if (all.length !== 0) return { status: 'fail', detail: 'an unknown instance listed someone else\'s environments' };
    return stillThere
      ? { status: 'pass', detail: 'two states recorded independently, upsert preserves, isolation holds' }
      : { status: 'fail', detail: 'a re-write with fewer fields dropped the values it did not mention' };
  });

  await add('a plan is stored by its own digest, and a malformed hash is refused', async () => {
    const { store, instance } = await seed();
    const bad = await store.putPlan(instance.id, { instanceId: instance.id }, 'sha256:abc');
    if (bad.ok) return { status: 'fail', detail: 'a prefixed/non-hex plan hash was accepted -- the digest shape the runner compares is now ambiguous' };
    const missing = await store.putPlan('inst-nobody', { x: 1 }, planHash);
    if (missing.ok) return { status: 'fail', detail: 'a plan for an unknown instance was accepted' };
    const stored = await store.putPlan(instance.id, { instanceId: instance.id, environments: [] }, planHash);
    if (!stored.ok) return { status: 'fail', detail: `valid plan refused: ${JSON.stringify(stored)}` };
    const read = await store.getPlan(instance.id);
    if (!read.ok) return { status: 'fail', detail: 'plan not readable after write' };
    const tampered = read.ok ? structuredClone(read.value) : null;
    if (tampered) (tampered.plan as { injected?: string }).injected = 'caller mutation';
    const again = await store.getPlan(instance.id);
    return again.ok && JSON.stringify(again.value.plan) === JSON.stringify(read.ok ? read.value.plan : null)
      ? { status: 'pass', detail: 'stored, digest-checked, and immune to caller mutation' }
      : { status: 'fail', detail: 'mutating a read plan changed what the store returns' };
  });

  await add('the plan a dispatch authorises is the plan at issue time', async () => {
    // The reason plans are copied into the dispatch: desired state moving between issue and fetch must not
    // change what a runner is allowed to apply, or the plan hash comparison becomes a comparison against a
    // moving target and honest attestation becomes impossible.
    const { store, instance } = await seed();
    const firstHash = planHash;
    await store.putPlan(instance.id, { instanceId: instance.id, revision: 1 }, firstHash);
    const dispatch = await store.createDispatch({
      instanceId: instance.id, nonce, planHash: firstHash, action: 'apply', environment: 'production',
      issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString(), plan: { instanceId: instance.id, revision: 1 },
    });
    if (!dispatch.ok) return { status: 'fail', detail: JSON.stringify(dispatch) };
    await store.putPlan(instance.id, { instanceId: instance.id, revision: 2 }, 'c'.repeat(64));
    const fetched = await store.getDispatch(dispatch.value.id);
    if (!fetched.ok) return { status: 'fail', detail: 'dispatch unreadable' };
    const planJson = JSON.stringify(fetched.value.plan);
    return planJson.includes('revision\":1') || planJson.includes('"revision":1')
      ? { status: 'pass', detail: 'the dispatch still carries revision 1' }
      : { status: 'fail', detail: `dispatch plan drifted after issuance: ${planJson.slice(0, 120)}` };
  });

  await add('a dispatch is single-use, and the second consume is a replay', async () => {
    const { store, instance } = await seed();
    const created = await store.createDispatch({
      instanceId: instance.id, nonce, planHash, action: 'apply', environment: 'production',
      issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString(), plan: { instanceId: instance.id },
    });
    if (!created.ok) return { status: 'fail', detail: `dispatch create failed: ${JSON.stringify(created)}` };
    const first = await store.consumeDispatch(created.value.id);
    if (!first.ok) return { status: 'fail', detail: `first consume refused: ${JSON.stringify(first)}` };
    return expectErr(await store.consumeDispatch(created.value.id), 'consumed', 'second consume');
  });

  await add('an expired dispatch cannot be consumed', async () => {
    const { store, instance } = await seed();
    const created = await store.createDispatch({
      instanceId: instance.id, nonce, planHash, action: 'apply', environment: 'production',
      issuedAt: new Date(Date.now() - 7_200_000).toISOString(), expiresAt: new Date(Date.now() - 3_600_000).toISOString(), plan: {},
    });
    if (!created.ok) return { status: 'fail', detail: JSON.stringify(created) };
    return expectErr(await store.consumeDispatch(created.value.id), 'expired', 'expired consume');
  });

  await add('attestation policy: unknown dispatch, foreign nonce, moved hash, wrong environment', async () => {
    const { store, instance } = await seed();
    const created = await store.createDispatch({
      instanceId: instance.id, nonce, planHash, action: 'apply', environment: 'production',
      issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString(), plan: {},
    });
    if (!created.ok) return { status: 'fail', detail: JSON.stringify(created) };
    const dispatch = created.value;
    const unknown = await store.recordAttestation(attestationFor(dispatch, { dispatchId: 'disp-other' }));
    const unknownVerdict = expectErr(unknown, 'not-found', 'attestation for an unknown dispatch');
    if (unknownVerdict.status === 'fail') return unknownVerdict;
    const foreignNonce = await store.recordAttestation(attestationFor(dispatch, { nonce: 'z'.repeat(32) }));
    const nonceVerdict = expectErr(foreignNonce, 'conflict', 'foreign nonce');
    if (nonceVerdict.status === 'fail') return nonceVerdict;
    const movedHash = await store.recordAttestation(attestationFor(dispatch, { planHash: 'f'.repeat(64) }));
    const hashVerdict = expectErr(movedHash, 'conflict', 'plan hash that does not match the dispatch');
    if (hashVerdict.status === 'fail') return hashVerdict;
    const wrongEnv = await store.recordAttestation(attestationFor(dispatch, { environment: 'staging' }));
    const envVerdict = expectErr(wrongEnv, 'conflict', 'attestation for a different environment');
    if (envVerdict.status === 'fail') return envVerdict;
    const accepted = await store.recordAttestation(attestationFor(dispatch));
    return accepted.ok ? { status: 'pass', detail: 'four refusals, then the honest one accepted' } : { status: 'fail', detail: `valid attestation refused: ${JSON.stringify(accepted)}` };
  });

  await add('one attestation per dispatch -- a retried job cannot rewrite history', async () => {
    const { store, instance } = await seed();
    const created = await store.createDispatch({
      instanceId: instance.id, nonce, planHash, action: 'apply', environment: 'production',
      issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString(), plan: {},
    });
    if (!created.ok) return { status: 'fail', detail: JSON.stringify(created) };
    const first = await store.recordAttestation(attestationFor(created.value));
    if (!first.ok) return { status: 'fail', detail: `first attestation refused: ${JSON.stringify(first)}` };
    return expectErr(await store.recordAttestation(attestationFor(created.value)), 'conflict', 'duplicate attestation');
  });

  await add('latestAttestation is per instance, and ordered by completion not insertion', async () => {
    const store = await fresh();
    const t = await store.createTeam({ name: 'ordering' });
    if (!t.ok) return { status: 'fail', detail: 'team failed' };
    const a = await store.createInstance({ teamId: t.value.id, name: 'a', template: 'starter-web' });
    const b = await store.createInstance({ teamId: t.value.id, name: 'b', template: 'starter-web' });
    if (!a.ok || !b.ok) return { status: 'fail', detail: 'instances failed' };
    const mk = async (instanceId: string, id: string, finished: string, environment = 'production') => {
      const d = await store.createDispatch({
        instanceId, nonce, planHash, action: 'apply', environment,
        // Expires far in the future: the case is about ordering, and a January 2026 dispatch would be
        // correctly refused as expired -- which is the mistake this fixture originally made.
        issuedAt: finished, expiresAt: '2999-01-01T00:00:00.000Z', plan: {}, id,
      });
      if (!d.ok) throw new Error(`dispatch ${id} failed: ${reasonOf(d)}`);
      const r = await store.recordAttestation(attestationFor(d.value, { finishedAt: finished }));
      if (!r.ok) throw new Error(`attestation for ${id} refused: ${reasonOf(r)}`);
    };
    await mk(a.value.id, 'disp-old', '2026-01-01T00:00:00.000Z');
    await mk(b.value.id, 'disp-other-instance', '2026-06-01T00:00:00.000Z');
    await mk(a.value.id, 'disp-new', '2026-03-01T00:00:00.000Z');
    const latest = await store.latestAttestation(a.value.id);
    if (!latest.ok) return { status: 'fail', detail: JSON.stringify(latest) };
    if (latest.value.dispatchId !== 'disp-new') return { status: 'fail', detail: `expected disp-new (latest by finishedAt), got ${latest.value.dispatchId}` };
    await mk(a.value.id, 'disp-staging', '2026-09-01T00:00:00.000Z', 'staging');
    const production = await store.listEnvironmentAttestations(a.value.id, 'production', 1);
    if (production.length !== 1 || production[0]?.dispatchId !== 'disp-new') {
      return { status: 'fail', detail: 'environment selection must occur before sorting and limiting' };
    }
    const wrong = await store.latestAttestation('inst-nobody');
    return wrong.ok ? { status: 'fail', detail: 'an unknown instance returned an attestation -- cross-instance leak' } : { status: 'pass', detail: 'ordered by finishedAt, isolated by instance' };
  });

  await add('returned records are copies: mutating a read cannot corrupt the store', async () => {
    // The case that separates a real store from a Map of live objects. A database hands back fresh rows; an
    // in-memory double that returns its internal reference lets one caller rewrite another's view, and the
    // only way to catch that is to try it.
    const { store, instance } = await seed();
    const before = await store.getInstance(instance.id);
    if (!before.ok) return { status: 'fail', detail: 'read failed' };
    const snapshot = JSON.stringify(before.value);
    (before.value as { name: string }).name = 'tampered-by-caller';
    (before.value as { state: string }).state = 'removed';
    const after = await store.getInstance(instance.id);
    if (!after.ok) return { status: 'fail', detail: 're-read failed' };
    return JSON.stringify(after.value) === snapshot
      ? { status: 'pass', detail: 'the store owns its data' }
      : { status: 'fail', detail: `mutation leaked into the store: ${JSON.stringify(after.value).slice(0, 120)}` };
  });

  await add('no field of a provider connection can hold a secret value (D4)', async () => {
    const { store, instance } = await seed();
    const smuggled = { instanceId: instance.id, tier: 'managed', secrets: [{ name: 'RAILWAY_TOKEN', source: 'preserve', value: 'rhS9Wj3rCZm6s543dQEEv3U3FQz78fUd' }], connectedAt: new Date().toISOString() };
    const result = await store.putProviderConnection(smuggled as never);
    if (result.ok) return { status: 'fail', detail: 'a connection carrying a secret VALUE was accepted -- the schema has a place for it, which is the bug' };
    const stored = await store.getProviderConnection(instance.id);
    const text = JSON.stringify(stored.ok ? stored.value : {});
    return text.includes('rhS9Wj3rCZm6s543dQEEv3U3FQz78fUd')
      ? { status: 'fail', detail: 'the value reached storage even though the write was refused' }
      : { status: 'pass', detail: 'refused at the boundary; nothing persisted' };
  });

  await add('app preparation reserves one scoped draft and operation for concurrent retries', async () => {
    const { store, team } = await seed();
    const author = mustOk(await store.resolvePerson({ issuer: 'https://issuer.fixture.test', subject: tName('draft-author') }), 'draft author');
    mustOk(await store.putTeamMember({ teamId: team.id, personId: author.person.id, role: 'owner' }), 'draft owner');
    const peer = mustOk(await store.createTeam({ name: tName('draft-peer') }), 'peer team');
    const input = { id: randomUUID(), operationId: randomUUID(), teamId: team.id, authorId: author.person.id,
      slug: 'starter-web', displayName: 'Starter Web', kind: 'hosted_application' as const,
      requestDigest: 'sha256:' + 'a'.repeat(64), inputDigest: 'sha256:' + 'b'.repeat(64), createdAt: new Date().toISOString(),
      compose: { filename: 'compose.yaml', digest: 'sha256:' + 'c'.repeat(64), text: 'services:\r\n  web:\r\n    build: .\r\n',
        repositorySource: { repository: 'platfolio-fixtures/source-fixture', commit: 'a'.repeat(40), composePath: 'compose.yaml' } } };
    const [one, two] = await Promise.all([store.reserveAppDraft(input),
      store.reserveAppDraft({ ...input, id: randomUUID(), operationId: randomUUID() })]);
    if (!one || one.id !== two?.id || one.operationId !== two.operationId) throw new Error('The same request created more than one draft');
    if (await store.reserveAppDraft({ ...input, inputDigest: 'sha256:' + 'd'.repeat(64) })) throw new Error('A changed source replayed as the same intent');
    if (await store.findAppDraft(peer.id, { id: one.id })) throw new Error('A different team received the app draft');
    const stored = await store.findAppDraftByOperation(one.operationId);
    if (stored?.compose?.text !== input.compose.text || (await store.listAppDrafts(team.id)).length !== 1) {
      throw new Error('Draft source or operation linkage changed');
    }
    const environment = { teamId: team.id, appId: one.id, name: 'production', revision: '"initial"',
      mappings: { definitionDigest: input.compose.digest, services: [] } };
    const creation = { actorId: author.person.id, key: 'draft-environment', requestHash: 'same', draft: environment };
    const created = await store.createAppEnvironment(creation);
    if (created.status !== 'saved' || (await store.listAppEnvironments(peer.id, one.id)).length) {
      throw new Error('Environment creation missed its app or team boundary');
    }
    const update = { ...creation, previousRevision: environment.revision };
    const [updateA, updateB] = await Promise.all(['a', 'b'].map((key) =>
      store.writeAppEnvironment({ ...update, key, draft: { ...environment, revision: '"' + key + '"' } })));
    if ([updateA!.status, updateB!.status].sort().join() !== 'saved,stale') {
      throw new Error('Concurrent environment edits bypassed the revision check');
    }
    await proveAppWorkHistory(store, one, peer.id);
    return { status: 'pass', detail: 'one exact source and revisioned settings scoped to the owning team' };
  });

  await add('a repository connection is replaced, not accumulated', async () => {
    const { store, instance } = await seed();
    const first = await store.putRepoConnection({ instanceId: instance.id, repo: 'acme/old', defaultBranch: 'main', actionRef: '1'.repeat(40), installedAt: '2026-01-01T00:00:00.000Z' });
    const second = await store.putRepoConnection({ instanceId: instance.id, repo: 'acme/new', defaultBranch: 'main', actionRef: '2'.repeat(40), installedAt: '2026-02-01T00:00:00.000Z' });
    if (!first.ok || !second.ok) return { status: 'fail', detail: JSON.stringify([first, second].map((r) => (r.ok ? 'ok' : r.code))) };
    const read = await store.getRepoConnection(instance.id);
    if (!read.ok) return { status: 'fail', detail: 'read failed' };
    const schemaCheck = RepoConnectionSchema.safeParse(read.value);
    return read.value.repo === 'acme/new' && schemaCheck.success ? { status: 'pass', detail: 'one live connection per instance' } : { status: 'fail', detail: JSON.stringify(read.value) };
  });

  await add('audit is append-only, ordered, and bounded', async () => {
    const store = await fresh();
    for (let i = 0; i < 3; i += 1) {
      const written = await store.appendAudit({ actorKind: 'controller', actorRef: 'reconcile', action: `sweep-${String(i)}`, target: 'instance/x', detail: { attempt: i } });
      if (!written.ok) return { status: 'fail', detail: `audit write refused: ${reasonOf(written)}` };
    }
    const recent = await store.recentAudit(2);
    const all = await store.recentAudit(50);
    if (all.length < 3) return { status: 'fail', detail: `expected at least 3 audit rows, got ${String(all.length)}` };
    // Newest first, asserted by position rather than by set membership: the ordering contract is the whole
    // reason a second driver cannot quietly answer in the other direction.
    if (recent.length !== 2) return { status: 'fail', detail: `limit returned ${String(recent.length)} of 3 rows` };
    if (recent[0]?.action !== 'sweep-2' || recent[1]?.action !== 'sweep-1') {
      return { status: 'fail', detail: `expected newest-first [sweep-2, sweep-1], got ${JSON.stringify(recent.map((r) => r.action))}` };
    }
    const oldFirst = await store.recentAudit(50);
    if (oldFirst[0]?.action !== 'sweep-2') return { status: 'fail', detail: `full listing not newest-first: ${String(oldFirst[0]?.action)}` };
    return { status: 'pass', detail: `${String(all.length)} recorded, newest-first, limit honoured` };
  });

  await add('rows sharing one timestamp keep insertion order', async () => {
    // The regression this file exists to catch, written as a case so it cannot come back: Postgres `now()` is
    // a statement-time constant, so a burst of writes ties, and `ORDER BY at DESC` between ties is a coin flip.
    // It passed on one machine and failed on another -- which is why the ordering rule is now in the interface
    // and asserted here rather than left to whichever index the database happens to choose.
    const store = await fresh();
    const stamp = new Date('2026-05-05T05:05:05.000Z').toISOString();
    const written: string[] = [];
    for (let i = 1; i <= 5; i += 1) {
      const label = `burst-${String(i)}`;
      const result = await store.appendAudit({ actorKind: 'system', actorRef: 'regression', action: label, target: 'tie-test', at: stamp, detail: { i } });
      if (!result.ok) return { status: 'fail', detail: `audit write ${label} refused: ${reasonOf(result)}` };
      written.push(label);
    }
    const read = await store.recentAudit(50);
    const mine = read.filter((r) => r.target === 'tie-test').map((r) => r.action).slice(0, 5);
    const expected = [...written].reverse();
    return JSON.stringify(mine) === JSON.stringify(expected)
      ? { status: 'pass', detail: `five tied timestamps still read back newest-first: ${mine.join(', ')}` }
      : { status: 'fail', detail: `expected ${JSON.stringify(expected)}, got ${JSON.stringify(mine)}` };
  });

  await add('audit detail refuses an oversized blob', async () => {
    const store = await fresh();
    const before = (await store.recentAudit(500)).length;
    const result = await store.appendAudit({ actorKind: 'system', actorRef: 'x', action: 'oversize', target: 't', detail: { reason: 'z'.repeat(400) } } as never);
    const after = (await store.recentAudit(500)).length;
    // Refused as a value: an audit overflow that throws would abort the very loop it is trying to record.
    if (result.ok) return { status: 'fail', detail: 'an oversized detail string was stored without a bound' };
    return after === before ? { status: 'pass', detail: `refused as ${result.code} and nothing persisted` } : { status: 'fail', detail: 'refused, yet the row reached the log' };
  });

  await add('lists are bounded by the limit argument', async () => {
    const { store, instance } = await seed();
    for (let i = 0; i < 4; i += 1) {
      await store.createDispatch({
        instanceId: instance.id, nonce: `${nonce.slice(0, 31)}${String(i)}`, planHash, action: 'apply', environment: 'production',
        issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString(), plan: { i },
      });
    }
    const two = await store.listDispatches(instance.id, 2);
    return two.length === 2 ? { status: 'pass', detail: '2 of 4 returned' } : { status: 'fail', detail: `limit ignored: ${String(two.length)}` };
  });

  await add('a release artifact is recorded and read back identically (D54)', async () => {
    const { store, instance } = await seed();
    const digest = `sha256:${'a1'.repeat(32)}`;
    const put = await store.putArtifact({ instanceId: instance.id, service: 'web', image: 'ghcr.io/acme/widget', digest, reportedBy: 'conformance' });
    if (!put.ok) return { status: 'fail', detail: reasonOf(put) };
    const listed = await store.listArtifacts(instance.id);
    const hit = listed.find((a) => a.service === 'web');
    return hit?.digest === digest && hit.image === 'ghcr.io/acme/widget'
      ? { status: 'pass', detail: 'one artifact, read back' }
      : { status: 'fail', detail: JSON.stringify(listed) };
  });

  await add('the newest report per service replaces the previous one (a release record is not a history)', async () => {
    const { store, instance } = await seed();
    const first = `sha256:${'b2'.repeat(32)}`;
    const second = `sha256:${'c3'.repeat(32)}`;
    await store.putArtifact({ instanceId: instance.id, service: 'web', image: 'ghcr.io/acme/widget', digest: first, reportedBy: 'ci' });
    await store.putArtifact({ instanceId: instance.id, service: 'web', image: 'ghcr.io/acme/widget', digest: second, reportedBy: 'ci' });
    const web = (await store.listArtifacts(instance.id)).filter((a) => a.service === 'web');
    return web.length === 1 && web[0]?.digest === second
      ? { status: 'pass', detail: 'replaced, not appended' }
      : { status: 'fail', detail: `expected one current artifact, got ${JSON.stringify(web)}` };
  });

  await add('a tag is refused where a digest belongs (#84 carried into the store, both drivers)', async () => {
    const { store, instance } = await seed();
    // Four shapes that must all be refused: a mutable tag, two wrong digests by length/charset, and a wrong
    // algorithm. The memory driver used to accept every one of them, which is the asymmetry this case exists
    // to keep from coming back.
    for (const bad of ['latest', `sha256:${'z'.repeat(64)}`, `sha512:${'a'.repeat(64)}`, `sha256:${'a'.repeat(63)}`]) {
      const put = await store.putArtifact({ instanceId: instance.id, service: 'web', image: 'ghcr.io/acme/widget', digest: bad, reportedBy: 'conformance' });
      if (put.ok) return { status: 'fail', detail: `accepted digest "${bad.slice(0, 20)}..."` };
    }
    return { status: 'pass', detail: 'all four malformed digests refused' };
  });

  await add('an artifact cannot name an instance that does not exist', async () => {
    const store = await fresh();
    const put = await store.putArtifact({ instanceId: 'inst-nope', service: 'web', image: 'ghcr.io/acme/widget', digest: `sha256:${'d4'.repeat(32)}`, reportedBy: 'conformance' });
    return put.ok === false && put.code === 'not-found'
      ? { status: 'pass', detail: 'the instance link is enforced, not decorative' }
      : { status: 'fail', detail: JSON.stringify(put) };
  });


  await add('close() makes the store unusable rather than silently empty', async () => {
    const { store } = await seed();
    await store.close();
    const pinged = await store.ping().catch(() => false);
    return pinged === false ? { status: 'pass', detail: 'ping reports unusable' } : { status: 'fail', detail: 'ping() still true after close()' };
  });

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  const unimplemented = results.filter((r) => r.status === 'not-implemented').length;
  const driver = (await fresh()).describe().driver;
  return { driver, results, passed, failed, unimplemented, ok: failed === 0 && unimplemented === 0 };
}
