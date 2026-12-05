# Phase 4 implementation plan

> Backend implementation and acceptance record. For current product workflows and interfaces,
> use the [design guide](../design.md), [workflow guide](../workflows.md), and product contracts.

The hub sells releases and services around a project. A connected private Platfolio uses the
existing receipt and registry flow to install an acquired release, and the buyer keeps those
versions when maintenance ends. A service offer can fund continued development of the free
Platfolio platform and give subscribers monthly priority credits for that project.

Phase 4 proves one paid release first. It then connects the first-party Platfolio development
subscription to a support and proposal workflow that takes customer feedback through review,
implementation, and release. Third-party seller settlement follows that proof.
[Marketplace roadmap](19-marketplace-migration.md)

## Starting point and pilot scope

- The hub already scopes receipts to the buyer team and exact platform ID, version, and descriptor
  digest. A connected spoke can obtain a pull grant for a receipt after maintenance expires.
  The existing publisher-granted coverage and free acquisition paths already exercise this boundary.
  [Catalog and acquisitions](../../apps/control-plane/src/platform-catalog.ts) ·
  [Maintenance migration](../../db/migrations/027_marketplace_maintenance.sql)
- The staging spoke verified 0.1.4, migrated the same test record on 0.1.5, and restored 0.1.4
  from the spoke registry and a Railway backup with the hub API and registry offline. Those
  hosted releases were free. The local marketplace smoke verified coverage expiry. Phase 4
  still needs a hosted acceptance run with a purchase that grants coverage.
  [Phase 3 acceptance plan](22-maintained-releases-phase-three.md) ·
  [Verified restore deployment](https://railway.com/project/0eeb1328-e287-44ce-bf79-5a0748aac748/service/2433b84f-4347-4563-93ab-dc62ef8096d6?environmentId=7824c5b3-a00a-4888-8b38-ec8002a90c58&id=1fce0bad-da65-4318-ae40-b3499fe80d18)
- **Paid release pilot.** One Platfolio-published OCI offer, one seller per order, a one-time
  payment, and a disclosed fixed maintenance term. A later purchase can renew expired coverage.
  Start with Stripe-hosted Checkout in a dedicated sandbox. The order contract can also support
  embedded Checkout or Elements if the storefront needs it later. Free spoke deployment and
  free listings use their established paths.
  [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment) ·
  [Stripe sandboxes](https://docs.stripe.com/testing-use-cases)

The hub handles commerce, published proposals, priority credits, voting, proposal status, and
published releases. A publisher’s spoke owns its feedback store, support agent, repository
connection, technical decisions, and work in progress. Fractal Synapse uses its own private spoke
for the first-party pilot. Customer spokes own local access, hosting configuration, and copies of
acquired artifacts. Payment API credentials stay in hub secret storage. Stripe handles card entry.
Platfolio’s own management billing follows [decision OD1](01-product-and-decisions.md).

## 4A — Define the offer, order, and acquisition contract

Migration 033 stores seller-owned offers separately from release descriptors and acquisition
records. The configured hub publisher team owns the `platfolio` service project. Migration 034
stores the buyer’s quote, checkout requests, and fulfillment. A buyer owner can retry the same
request or reconcile an existing order. A new request may replace an attempt only after the
processor confirms expiry or failure. Project service fulfillment provides one calendar month
of development participation from the confirmed payment time. Checkout runs locally with a
test adapter and deployed hubs leave it unavailable until a payment adapter is configured in 4B.
[OpenAPI](../../apps/control-plane/backend-operation-schemas.yaml) · [Offer migration](../../db/migrations/033_marketplace_offers.sql) · [Order migration](../../db/migrations/034_marketplace_orders.sql)

1. Start in [OpenAPI](../../apps/control-plane/backend-operation-schemas.yaml). Specify operations to show an
   available release or project service offer, create or resume checkout as a buyer-team owner, read
   team-scoped order status, and receive signed processor events on the hub. Document the
   expected authentication and errors for each. Generate SDK types from the spec. Make offer
   discovery and the absence of commerce predictable on spokes and instances with checkout disabled.
2. Define two offer targets. A **release offer** identifies a published listing, version, and
   descriptor digest. A **service offer** identifies a stable project and the benefits and term
   the seller provides, such as development participation. Give Platfolio itself a project
   identity that can carry a service offer and a proposal queue. Its free spoke package continues
   through the dedicated installer channel. Store offer revisions separately from descriptors.
   Snapshot the seller, buyer team, target, offer revision, currency, subtotal in minor units, and
   benefits when starting an order. Resolve those values server-side. Release offers in the
   paid pilot use an explicitly gated release. Service offers leave free release access intact.
   [Hub and spoke roles](18-hub-and-private-installations.md#installation-roles)
3. Use an additive database migration. Keep payment state and fulfillment independently
   observable. An order can be awaiting payment, failed, expired, paid, refund pending,
   partially refunded, or refunded. Fulfillment records the benefit promised by the order.
   For a release this is the existing exact-release acquisition receipt and any coverage
   contribution. For a service it is a project-scoped entitlement. A confirmed payment that
   still needs fulfillment is visible and retryable. The exact-release receipt remains the
   artifact authority.
4. Track purchased maintenance by order. Effective eligibility includes the existing
   publisher-granted term and each valid purchased term. Reconcile a refund against its own
   contribution. Purchases and refunds must preserve every unrelated entitlement. For the
   pilot, allow a new term only after coverage expires. Snapshot the disclosed duration and
   derive the term from a persisted, provider-confirmed payment time so retries cannot extend it.
   Let teams acquire eligible newer releases through the existing marketplace operation.
5. Avoid charging for access a team already has. Return the existing receipt or acquisition
   path when available. For renewal, present the purchase explicitly as another term of
   maintenance, even when the current release is already acquired. Resolve one live checkout
   attempt per buyer team and listing for the release pilot. Use the scoped service entitlement
   to prevent duplicate subscriptions in 4D. Cover concurrent requests and price changes while
   an attempt is open. Specify how an expired attempt can safely be replaced.

**Acceptance.** Apply the migration over existing free and maintenance receipts and a private
release pin. The resulting receipts and pin read back unchanged. Memory and Postgres conformance
cover price revisions, duplicate and concurrent attempts, cross-team isolation, a retryable
paid order, and purchases that coexist with publisher-granted coverage. A service offer for
Platfolio can be quoted without an OCI listing or a change to the free installer.

## 4B — Connect Stripe Checkout and reconcile payments

Use hosted, one-time Checkout in a sandbox for the release pilot. Forward local deliveries
through the Stripe CLI and use an environment-specific HTTPS webhook destination on hosted
hubs. Verify the original bytes before acknowledging delivery and keep only the identifiers
needed to reconcile with Stripe. Enable live mode explicitly in the production hub after
the staging rehearsal. The first recurring development subscription is introduced in 4D.

1. Implement a small payment provider capability for session creation, event verification,
   and payment/refund read-back. Keep orders and fulfillment in the marketplace domain.
   Register the Stripe provider for the hub and use a local double in conformance tests.
   Declare payment configuration in [the environment registry](../../environment.yaml).
   Separate sandbox and live identities, keys, signing secrets, and order references.
   [Capability boundaries](10-cordis-kernel-and-extension-seams.md#the-seams-capability-names-not-implementations)
2. Persist the order and attempt before creating Checkout. Reuse a stable provider idempotency
   key for the attempt and store the provider session reference. Reconcile an ambiguous
   response before starting another attempt, including after Stripe’s key retention window.
   The browser receives the checkout destination and an authenticated order status page.
   Returning from Checkout displays status and can request reconciliation.
   [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests)
3. Verify the webhook signature against the raw body before parsing or applying domain work.
   Persist the minimum event identifiers and reconciliation work durably before acknowledging
   receipt. Deduplicate deliveries by processor account, mode, and event ID. Treat events as
   prompts to retrieve current provider state. A repeated event, a different event for the
   same payment, or a delayed success notification must converge on the same result.
   [Stripe webhook delivery and signatures](https://docs.stripe.com/webhooks)
4. Reconcile the provider account, mode, Checkout session, payment and line items back to the
   stored order. Check the expected price, currency, quantity, discounts or tax allowed by the
   offer, and confirmed payment status. A completed session may still be awaiting payment.
   Fulfill only when provider state confirms payment for the intended order. In one
   transaction, record fulfillment and the purchased benefit. In the release pilot, upsert the
   exact-release receipt and apply any coverage contribution. Use database constraints and
   transactional order serialization to handle simultaneous return, webhook, and retry. Limit
   payment actions to commerce and entitlements. [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment)
5. Retry failed reconciliation from persistent work, with an operator-visible reason and a
   replay path for stuck orders. Show buyers when payment is confirmed and access is still
   pending. Audit order and provider references, state transitions, amounts, and actors.
   Keep card data, raw webhook payloads, and secret material out of Platfolio’s records and logs.

**Acceptance.** Replaying signed delivery, dropping the browser return, or failing between
provider confirmation and database commit leaves at most one receipt and one term for the order.
A successful full refund seen before fulfillment results in zero grants, even after a delayed
payment event arrives. Reject an invalid signature, cross-mode
event, unrelated provider object, or mismatched price. Simulate delayed, declined, abandoned,
and failed payments. An operator can reconcile a stuck order without another charge.

**Local sandbox evidence.** Stripe Checkout captured a test payment and the CLI forwarded
its signed completion event over loopback. Forwarding the same bytes and signature three
times left one processed event, one receipt, and one fulfillment audit entry in Postgres.
A full sandbox refund ended the purchased term and preserved the delivered receipt.
[Local and hosted configuration](../MAINTAINING.md#stripe-checkout-on-a-local-hub)

## 4C — Verify the buyer journey, expiry, and refunds in staging

1. Put the paid offer on the hub’s marketplace listing. On the spoke, show the price and a
   link to the corresponding hub listing when acquisition requires coverage. On the hub, let
   the signed-in buyer select the purchasing team and confirm what the offer includes, its seller,
   amount, and term. Show processing, purchased, expired, and refund status in the team’s order
   view. After payment, direct the buyer to an enrolled spoke they can access. Limit automated
   return links to a verified installation destination. A buyer can also return to the spoke
   independently and refresh availability. Hub purchase identity grants no local role.
2. Give the hub team owner a release approval scoped to the publishing repository ID and name,
   workflow path, branch, commit, release version, and private spoke image digest. The approval
   expires after 45 minutes. The owner starts publishing from their own repository and passes
   the approval to CI. The workflow reads the source and registry inside publisher custody,
   proves its identity with GitHub OIDC, and sends the published image and deployment recipe
   to the hub. Hub approval alone cannot run the workflow or read the repository. Prove
   publication with the hub's GitHub App uninstalled from the pilot repository. Existing
   descriptors, pins, and acquisition receipts remain valid.
   [Publishing approval and verification](../../apps/control-plane/src/github-marketplace.ts)
3. Use the existing OCI acquisition, digest-scoped pull and retention paths. Confirm that the
   hub receipt follows the team across authorized enrolled spokes. A different team, a
   disconnected installation, and an unacquired digest receive no access from that receipt.
   Keep the original Starter Web 0.1.0 on its recorded digest. Use a separately published,
   explicitly gated pilot release on the existing Starter Web OCI rehearsal target, with a
   newer gated release available to test expiry. Use image-compatible releases. Preserve the
   earlier releases and their offers.
4. Reconcile refund status in the sandbox. Start with refunds issued through Stripe’s
   Dashboard. **Proposed pilot policy.** A successful full refund before fulfillment grants
   nothing. After fulfillment it ends only that order’s maintenance contribution. Preserve
   the exact release receipt and local copies already delivered. A pending or failed refund
   leaves access as it was. Record partial refunds and disputes for review. Approve the
   commercial and license treatment of refunds, disputes, and fraud before enabling live sales.
   [Stripe refund lifecycle](https://docs.stripe.com/refunds)
5. Make a real sandbox purchase through the staging UI, then install and cold-pull by digest
   through its enrolled private spoke. Let the test term expire. Verify that the previously
   acquired version can still get a pull grant while connected and restore from its local copy
   with the hub API and registry unavailable. Verify that acquisition of the newer unacquired paid
   release requires eligible coverage. Renew test coverage and verify access is restored for
   new acquisitions. Run refunds against a separate test order to show that unrelated
   publisher grants and paid coverage survive.

**Acceptance.** Capture the order reference, confirmed payment and refund evidence, receipt
ID, coverage timestamps, and provider deployment ID and image digest. Test buyer, unauthorized
team member, and unrelated team views. Exercise the sandbox journey, expiry, and refund through
the UI and check the resulting application health. Recheck the original 0.1.0 pin.

## 4D — Launch the first-party Platfolio development subscription

The pilot uses calendar months in UTC for the Platfolio project. A new subscription starts
charging at the next cycle boundary. It grants no paid credits during the initial partial
month. A reviewed Stripe monthly price is a version of the capacity-to-price mapping.
Record the accepted price and capacity with the subscription and each settled period.
Capacity changes take effect in the next invoice, with prorations disabled. A new price
replaces a retired price for new selections while historic invoices keep their original terms.
Keep subscription Checkout opt-in and sandbox-only until the hosted 4C and 4D checks pass.
[Stripe Checkout billing cycles](https://docs.stripe.com/payments/checkout/billing-cycle)


1. Add a recurring first-party service offer for the Platfolio project after 4C passes. The hub
   shows the price, the number of monthly priority credits, and the renewal terms. A team owner
   chooses credit capacity and can change it for the next billing period. Confirm the price
   and capacity together before starting or changing the subscription. Keep the capacity-to-price
   mapping versioned so reconciliation can reproduce what the team bought. The subscription funds
   shared development and gives the team influence in prioritization. Maintainers review feasibility,
   security, and release readiness before committing to work.
2. Extend the payment reconciliation path to subscription periods. Grant a team one project-scoped
   credit budget per confirmed paid period, bound to the price and capacity purchased. Keep the
   billing record, valid credit budget, and individual allocations linked by stable IDs. Show
   available and allocated credits, the current period, and next month’s selected capacity.
   Use one published monthly voting cycle per project. Define how billing periods align to that
   cycle before enabling purchases. Credits expire at the end of the applicable cycle.
3. Give every eligible signed-in platform user one personal credit per project per monthly cycle.
   Paid credits belong to the purchasing team. Authorized members allocate from that shared
   budget. A person’s baseline credit is available once per project and cycle across the hub and
   any connected accounts. Purchasing credits adds capacity for the team. The hub owns eligibility,
   credit grants, and allocation accounting. The spoke can link the user to participation without
   granting hub users a local role.
4. Reconcile changes, missed payments, cancellation, and refunds against the affected period.
   As a pilot default, a current-period full refund withdraws that paid budget and its active
   allocations from the open queue. Preserve recorded reviews, delivered outcomes, the person’s
   baseline credit, and unrelated grants. Publish the rule before accepting payment. A payment
   grants development participation only for the purchased scope. Cooperative membership and
   financial rights follow the cooperative’s own governance.
5. Let a team opt in to the public contributors page. Order participating teams by total active
   monthly paid credit capacity for the project, highest first. Use granted capacity even as
   teams spend their credits. Use five card sizes with cutoffs based on the distribution of
   participating teams' capacity. Equal capacities share a level and use a stable tie-break
   within it. A small or uniform contributor pool can occupy fewer of the five levels.
   A team owner previews its name, logo, short description, and relative prominence before
   opting in. Owners can update or remove the profile. The public view shows the profile,
   rank, and display level. Exact capacity and payment history stay private.

**Acceptance.** In the Stripe sandbox, one settled period creates one budget even after replay.
Changing capacity updates the next period. Cancellation, failed payment, and refund affect only
the intended entitlement. Verify free and paid eligibility, cross-project isolation, and team
authorization. Opt teams in and out through the UI. Verify descending capacity order and five
levels with a diverse distribution, equal treatment for tied capacities, and stable ordering as
credits are spent. Recheck the display after renewal, expiry, and withdrawal from the public page.

## 4E — Collect feedback on the publisher’s spoke and publish proposals

Pilot on Platfolio first. Fractalsynapse owns the project on the hub and operates its
support queue on its private spoke. The staging hub and maintainer spoke are the
first integration targets. Exercise Starter Web with the same embed after the
Platfolio flow passes. Preserve the original Starter Web release pin.

Use an iframe for both integrations. The iframe contains the React support interface
and has separate submission and tracking tabs. The hub provides copyable embed code.
Platfolio opens the frame from an icon in its header. The desktop sidebar reserves
space for the whole site and preserves open menus, dialogs, and scroll position.
An embedded form must work without third-party session cookies.

Collect typed ideas, issues, questions, and general feedback. Keep submission context,
attachments, status history, and clarification replies with the publisher. Show the
context to the submitter before sending it. Capture a preview locally from layout
geometry with text replaced by line-sized blocks. Exclude raw text, input values,
images, media, canvas pixels, frames, and URL query strings. Let the submitter remove
the preview before sending. Maintainers can acknowledge general feedback without
publishing a proposal.

1. Define the spoke support intake and hub proposal submission in
   [OpenAPI](../../apps/control-plane/backend-operation-schemas.yaml). Apps embed the project support form through
   a hosted iframe or a versioned React component using the same contract. Ship the iframe
   first and reuse it in the React integration. Route submissions to the verified publisher
   spoke’s project support endpoint. Register approved embedding origins. Use a scoped submitter
   identity that works when the browser blocks third-party cookies and carries only permission
   to submit feedback and track that submission. Free users can use the form.
   [Generated SDK and UI rules](../ui-architecture.md)
2. Show the project, the destination, and the information the user is sharing. The publisher’s
   spoke stores the submission, private submitter reference, and approved context. Include the
   release identity when available. Give users a receipt and status they can follow. Users can
   review any diagnostic context they choose to share before submission. Give authorized
   maintainers access to the project queue and keep sensitive reports in a restricted queue.
3. Run the AI support agent in the publisher’s spoke. It classifies submissions and searches
   local feedback, proposals, and the project's GitHub issue queue. Link common requests to a
   canonical issue and create an issue when there is distinct work to propose. Send ambiguous
   matches and sensitive reports to a maintainer. Keep the GitHub integration and its issue
   and PR permissions in the spoke. Scope the connection to the approved repository and the
   agent’s issue operations to its project. Maintainer and CI permissions govern review, merge,
   and release. Apply the same custody to public repositories and review public issue content
   for disclosure before submission.

   Run a shared Cordis worker on the spoke. The runner, Codex App Server adapter,
   journal, input sources, and MCP tools are server-side capabilities. Support is the
   first agent definition. Owners configure the persona, objectives, success measures,
   constraints, schedule, sources, and tool selection in the UI or YAML. Another agent
   can use registered capabilities without a build. The model chooses which granted
   tools to call and in what order. The worker controls the Codex session, tool scope,
   persistence, and time limits. The spoke owner connects Codex by device code.

   The worker polls independently of feedback HTTP requests. It admits three active
   runs by default, with durable run claims shared across worker replicas. Each run has
   its own thread, authorized MCP catalog, and input batch. Overlapping input claims
   wait. Support reconciles publication under its project lock and checks feedback
   revisions before saving decisions from concurrent turns.

   The worker gathers related reports and issues, recommends severity, and saves separate
   issue and proposal drafts for review. It can request clarification in the private thread
   when the spoke enables that action. An owner approves the exact draft before public
   publication. The worker performs that publication separately and reconciles a lost GitHub
   response using a stored marker. Repo template improvements use versioned, reviewable
   drafts. Prove the first definition on the staging maintainer spoke, then add a narrower
   Bug Triage definition with configuration alone. Exercise three simultaneous turns and
   a fourth waiting, then confirm approved related feedback still publishes once.
4. The spoke stores the issue and proposal mapping and submits the approved proposal under its
   enrolled publisher team’s project-scoped authority. Send the hub a stable proposal reference,
   sanitized title and summary, and publishable status. The hub can show a GitHub link when the publisher marks
   a public issue for sharing. Use an opaque proposal reference for private issues. Keep raw
   feedback, private issue and PR coordinates, repository data, and internal notes in the
   publisher’s spoke. Persist the mapping before retrying. Reconcile uncertain issue creation
   before creating another issue. Maintainers can merge overlaps and have the hub redirect the
   corresponding proposal links and move active allocations atomically.
5. Let users optionally attach credits to feedback through an authorized hub reservation against
   their existing monthly vote budget. The reservation uses a project-scoped opaque reference.
   The spoke can confirm that reference when it publishes or links the proposal. The hub turns
   the active reservation into an allocation and releases reservations for feedback resolved
   locally. The hub can display proposal status, supporter counts, and the subtotal of credits
   originating in feedback. The spoke keeps the private feedback links behind that total.

**Acceptance.** Submit feedback from the iframe and React integration and follow its status.
Verify that a retry reuses the submission. Concurrent reports and agent jobs link to one
spoke-managed GitHub issue and one hub proposal. An ambiguous match enters local review.
Cross-project callers and unauthorized embeds are refused. Inspect what the hub receives with a
private repository fixture. Show that the hub can publish the proposal and collect votes using
the scoped spoke handoff. Confirm that private feedback, issue and PR links, and repository
credentials stay in the publisher’s custody.

## 4F — Vote on the hub and review and deliver from the spoke

The voting and review slice uses one editable ballot per hub account or eligible
team per UTC month. A personal ballot has one credit. Team owners allocate from
the current paid invoice budget, shared with any other development allocations.
The public ranking shows credits and the number of distinct voting accounts and
teams. Ties sort by supporter count, original publication time, then proposal ID.
The spoke records the ranking snapshot and technical notes with each review.
Only a versioned decision and an explicitly public explanation travel to the hub.

A feedback submitter can reserve credits after sending a report. The spoke retains the report and
reconciles a stable opaque reference with the hub when the report links to a proposal or closes.
A converted reservation contributes to the feedback subtotal and total once. Unconverted
credits are returned when the report is closed and expire at the cycle boundary.

The spoke records the implementation PR, each staging candidate and its checks, review decisions,
and the published release evidence. A rejected staging candidate remains in history. The hub sees
implementation started and published release milestones. Staging approval happens before release
publication. A separate rehearsal setting allows simulated published evidence in staging.

1. Let eligible users distribute their active monthly credits across proposals and revise their
   allocations before the cycle closes. Explicit votes use the remaining budget or reassign
   existing allocations. Apply each change atomically. Show two totals on the hub. The feedback
   view uses the subtotal from feedback allocations. The ranked vote feed uses all active allocations,
   counting each credit once. Record distinct supporter counts so both broad demand and
   concentrated demand are visible.
2. The publisher’s spoke reads the project's ranked vote feed and presents it to its maintainers.
   Review open proposals continuously in that order with a stable tie-break. In the spoke,
   maintainers record feasibility, cost, risk, scope, and the vote snapshot considered. They
   request clarification, accept, defer, decline, or return work for changes. Critical security
   and reliability work follows its own severity-based review. Publish only the status and any
   maintainer-approved explanation back to the hub. Use versioned status updates so retries
   or late deliveries cannot replace a newer status.
3. Maintainers manage the issue and implementation PR from the spoke. Link them in the spoke’s
   project record and merge through the project’s existing staging workflow. When implementation
   starts, publish a status change so the hub can notify voters. Record the exact staging
   candidate and its verification evidence on the spoke. Allow maintainers to return a candidate
   for revisions before release approval. Track successive candidates against the same proposal
   so a future preview can target a particular commit or image digest and retain its review history.
4. Use the existing production release approval gates. Publish the standard Platfolio release to
   all customers, including free users. Roll out through the established release channels and
   authorized local policies. Keep issue and PR evidence and installation status in the relevant
   spokes. Send the hub the proposal's published release reference and approved status. The hub
   notifies proposal voters. The publisher’s spoke notifies feedback submitters, including people
   who participated in earlier cycles. Use a stable milestone reference, honor notification
   preferences, and deduplicate across channels when a recipient has linked their identity.
   Link to release notes and offer a way to follow up.

**Acceptance.** Show a proposal with many baseline votes move up the review queue, and show a team
allocate part of its paid budget to a different proposal. Exercise simultaneous allocations,
feedback-to-vote conversion, reallocation, duplicate merges, and monthly rollover. Prove that a
reviewer can return a staging candidate for fixes. Follow one proposal from the spoke’s feedback and
GitHub issue to the hub vote, then back to the spoke for review, PR, and staging. Verify that the hub
shows published status and votes while the review decision and private work records stay in the
spoke. Verify that recording a review requires a maintainer role granted by the spoke. Confirm
that staging alone triggers no delivery notification. Test release publication and notification
with sandbox or simulated release evidence in staging.

## 4G — Decide seller responsibilities and prove settlement

Use the existing Platfolio Staging Stripe sandbox, one
approved US test seller, one buyer team, and a separate paid OCI release offer with a fixed
maintenance term. Use one-time, USD card payments through Stripe-hosted Checkout. Keep the
original staging Starter Web install pinned to `0.1.0`. The existing first-party release and
development subscription flows stay on the hub's Stripe account. Free deployment, publishing,
and acquisition remain available through their existing paths.
[Decision D85](01-product-and-decisions.md#decision-register)

### Seller and marketplace responsibilities

| Responsibility | Pilot agreement |
| --- | --- |
| Sale and buyer-facing identity | The publisher is the seller and merchant of record. Show the publisher's business name and support contact on the offer and order, and check that the same seller is recognizable in Checkout, on Stripe receipts, in the purchase terms, and on the card statement descriptor. Platfolio brands the marketplace and the fulfillment confirmation. |
| Product and support | The publisher sets price and maintenance terms, confirms its right to distribute the release, supplies and maintains the artifact, and handles product support and refund requests. Platfolio handles marketplace orders, receipts, acquisition and delivery support, with order references for handoffs. The private spoke retains the installation and its pin. |
| Tax | Use a USD fixture with tax calculation disabled in the sandbox. Before live sales, determine who registers, collects, reports, and remits for the initial buyer and seller jurisdictions, including digital-product and marketplace-facilitator rules. Configure Stripe Tax, receipts, and reporting to match that determination. The charge type alone does not establish tax liability. |
| Refunds and disputes | The seller handles customer refunds and responds to disputes from its Stripe account. The seller's Stripe balance bears the charge debit and applicable dispute fees. The hub reconciles the payment and its own fee and records partial refunds and disputes for review. Apply the 4C entitlement rules for a successful full refund. |
| Verification, negative balances, and payouts | Stripe collects onboarding information and pays the seller from its connected balance. The seller manages its payout account and schedule in Stripe. Use Stripe's connected-account loss responsibility. Platfolio remains responsible for balances on its own Stripe account, including its fee refunds. |

[Stripe merchant-of-record guidance](https://docs.stripe.com/connect/merchant-of-record) ·
[Connect tax responsibilities](https://docs.stripe.com/tax/connect) ·
[Connected-account responsibilities](https://docs.stripe.com/connect/accounts-v2/connected-account-configuration)

### Charge and settlement model

Use **direct charges** on the seller's connected account. Start with Stripe-hosted onboarding for
an Accounts v2 Merchant with the full Stripe Dashboard, active card payments, and USD payouts.
Set `defaults.responsibilities.fees_collector` and `losses_collector` to `stripe` and verify both
settings on the connected account. Stripe charges the seller for processing and credits the
Platfolio hub with the application fee. Destination charges would debit the hub for refunds and
disputes even with seller branding. Separate charges and transfers address splits or deferred
seller selection, which are outside this single-seller pilot.
[Stripe charge models](https://docs.stripe.com/connect/charges) ·
[Direct charges in hosted Checkout](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted)

Use a **$20 test purchase with a $2 application fee**. The fixture fee is 10% of the pre-tax
offer amount, calculated in currency minor units and recorded on the order. The seller receives
$18 less Stripe processing fees. Platfolio receives $2 before fee refunds and its own delivery
and support costs. Use a test bank destination and daily automatic payouts for the pilot.
Customer-facing status follows Stripe's actual balance and payout records. The seller's charge
balance transaction must appear in the automatic payout's itemized records to prove settlement.
[Stripe payout reconciliation](https://docs.stripe.com/reports/payout-reconciliation)

For a successful refund, return the corresponding platform fee in full or proportionally to the
amount refunded. Exercise Stripe's application-fee refund with the sandbox charge, and reconcile
any refund the seller initiates separately from the fee refund. Record both Stripe references so
retries cannot refund the fee twice. Reconcile dispute debits, credits, and fees separately, with
any retained platform fee flagged for follow-up. Measure seller proceeds after processing and
reversals and Platfolio contribution after returned fees, support, and artifact delivery. The
sandbox fee proves the accounting. Live pricing and the fee treatment of lost disputes remain open.
[Stripe direct-charge refunds](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted#issue-refunds)

### Implementation and staging evidence

1. Start in [OpenAPI](../../apps/control-plane/backend-operation-schemas.yaml). Add hub seller onboarding and status
   for team owners. The staging configuration identifies the approved test account in advance.
   Bind the account and its sandbox to the publishing team after authenticated,
   server-side read-back. Show requirements and current capabilities. Require active card payments
   and eligible payouts before creating a new Checkout Session. Keep a separate staging enablement
   control and use sandbox credentials. The hub stores a provider account reference and readiness,
   while Stripe handles identity documents, bank details, and payment methods.
2. Extend the existing [marketplace checkout](../../apps/control-plane/src/marketplace-checkout.ts)
   and fulfillment path. At order creation snapshot the offer revision, seller team and connected
   account, buyer team, currency, amount, and fee basis and amount. Require signed Connect events
   and read back Checkout, payment, and refund evidence on the snapshotted seller account. Scope
   provider references by mode and account. A browser return can show progress. Fulfillment stays
   idempotent and uses provider-verified payment. Give the buyer owner their receipts and order
   status, and the seller owner the minimum information needed for their sale and settlement.
3. In staging, verify the seller name, receipt, and descriptor across the store and a test
   purchase. Trace the payment to seller net, the hub fee, and the seller's payout. Use a separate
   test order to reconcile a successful refund and its fee refund and rehearse dispute events.
   Replay and reorder signed deliveries and verify that an unrelated seller cannot view or claim
   an order. Test that a restricted or disconnected seller cannot start a new checkout. Preserve
   existing order history, receipts, and the buyer's pinned local release. Where Stripe access was
   revoked, show unresolved settlement for follow-up and retain the original account attribution.

The pilot is complete when the staging evidence accounts for the buyer payment, seller balance
and payout, hub fee, and refund movements on both accounts. Live onboarding requires a reviewed
seller agreement, tax determination for the launch jurisdictions, production fee and dispute
policy, and explicit release approval.

## Later extension — Custom-domain voter previews

The first-party loop and seller settlement can ship before voter previews. Phase 4 records each
candidate’s immutable identity and review history in the publisher’s spoke, and supports returning
a candidate to implementation. Build on those records when adding previews.

Publish an exact reviewed candidate to a temporary custom domain with isolated infrastructure,
scoped voter access, and test data. The hub can show an approved invitation or preview link.
Collect comments against that candidate in the publisher’s spoke. Maintainers can request fixes,
review a replacement candidate, and invite voters to try it before approving production.
[Existing preview workflow](../MAINTAINING.md#official-hub-and-private-spoke-release)

## Delivery and sign-off

Start with 4A. The first milestone is a stable offer, order, and fulfillment contract with migration tests.
Gate checkout independently of listing, acquisition, and artifact delivery. A rollback stops
new checkouts while open orders and refunds remain reconcilable. Keep staging sandbox credentials
in approved hub secret storage. Live pricing, terms, supported markets, and activation require
approval after staging acceptance. Enable submission, support automation, and voting independently
so projects can keep receiving feedback when the agent is unavailable. Third-party subscriptions,
multi-seller carts, metered billing, hosting resale, and cooperative distributions are outside the
first-party pilot.

Run `pnpm run verify` for implementation changes, including OpenAPI, generated types, contract
conformance, and UI checks. Use local payment, issue, and support-agent doubles and migrated
Postgres first. Collect Stripe sandbox and staging evidence on approved targets under the
[release policy](../MAINTAINING.md#release-policy). Test the release notifications without
publishing a real production release unless the maintainer has approved that release.
Production schema migrations retain their Phase 3 recovery gate.
