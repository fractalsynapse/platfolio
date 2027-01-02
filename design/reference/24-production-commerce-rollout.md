# Production commerce rollout

> Backend implementation and acceptance record. For current product workflows and interfaces,
> use the [design guide](../README.md), [workflow guide](../workflows.md), and product contracts.

The first-party live pilot requires a separately approved release, a verified
production hub and spoke, and an attended transaction. Keep payments off
until that approval. Production public checkout, subscriptions and Connect
each need a separate go-live decision. [Release policy](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release)

## Full production checkout

The production rollout supersedes the attended pilot. Use the existing live
account for production and the existing sandbox account for staging. Remove the
pilot buyer restriction, one-order reservation, and pilot price range from the
full checkout policy. Preserve the reservation, order, receipt, and provider
event history. Keep team ownership, approved seller bindings, exact quote
revision, signed events, and provider reconciliation as checkout requirements.
An approved live configuration with checkout open stays open through releases.

Platfolio owns the offer terms. Stripe holds a reusable product for a first-party
offer and a reusable price for each approved revision. Reconcile by stable
identifiers before creating a product or price. Verify Stripe's account, mode,
price, currency, and billing interval before Checkout uses the Price ID. A
catalog mismatch blocks that checkout and preserves historical purchases.

The first pilot used an inline Stripe Price. The live account read-back found
zero active products and seven archived products, including the one associated
with the fulfilled Shared Identity order. The restricted live integration key
could read Products and received HTTP 403 when listing Prices. Record the
product and price read-back for the published offer before opening full
checkout. Leave the archived pilot objects linked to their original purchase.
[Stripe products and prices](https://docs.stripe.com/products-prices/manage-prices)

## Subscription design

**Decision recorded December 30, 2026. Implementation pending.** Platfolio owns the
offer, reviewed terms, payment-to-benefit mapping, and entitlement history. Stripe
holds the corresponding billing catalog. Activating a reviewed paid platform offer
reconciles the Stripe product for that platform and the reusable price for the exact
offer revision. Priority credits use a first-party recurring USD unit price. Reconcile
both catalogs by stable identifiers and verify the account, mode, currency, amount,
and billing interval. Preserve historical orders, invoices, and the exact receipts
from one-time purchases.

### Priority credits

- The buyer team owner enters through **Priority credits** in the team and sees the
  current month's free, paid, reserved, and available credits. The same balance
  funds proposal allocations and priority support.
- A first purchase reviews a whole quantity at $0.50 each. Show **Due today**,
  **Credits available after payment**, **Use by** with the UTC credit-month end,
  and **Next renewal** with its amount and date. Collect the initial payment on
  Stripe's hosted invoice and retain the UTC renewal boundary. The unit price and quantity apply
  in full even when the first month is partial. For example, 50 credits purchased
  mid-January cost $25 for January. If renewal stays on, Stripe bills the next $25
  for February. The owner sees both charges and dates before proceeding.
- The first payment funds the reviewed current UTC month. Record the payable credit
  month on the reviewed intent and invoice binding. Revalidate the quote on checkout
  start and when resuming. At rollover, require review of the new period for a new
  checkout. Resolve an already issued invoice under its original binding.
- A return from Checkout, an authorization, or a pending invoice leaves the budget
  at its existing amount. When the signed event and provider read-back establish
  cleared payment, match the account, mode, subscription, invoice, team, project,
  unit price, quantity, amount, and credit period. Apply one grant per invoice
  atomically with the budget revision. The owner can use the new balance in the
  current month immediately. Duplicate or out-of-order events converge on the same
  grant. Refresh an open ballot or support review if the balance revision changed.
- Failed invoices add no units. Recovery pays the same invoice and funds the same
  month while it is open. A payment confirmed for a closed month goes to billing
  reconciliation. Unused credits expire at month end. A reviewed quantity change
  adjusts the next eligible renewal, while zero stops renewal after the current
  period. A refund reverses only its invoice's funded units and preserves the free
  grant, other invoices, and historical records.

### Platform subscriptions

- The publisher approves the recurring terms and eligible releases. The buyer owner
  reviews the seller, price, renewal terms, initial exact release, and what remains
  available after coverage ends. Reuse the existing order on return or retry.
- On verified first payment, issue the receipt for the exact initial release and set
  the paid-through date. Active coverage allows the buyer to acquire eligible
  successor releases. A verified renewal extends coverage. Acquisition and deployment
  keep their exact version and digest even as coverage renews.
- Stopping renewal preserves coverage through the paid-through date. A failed
  renewal does not extend it. An applicable refund can change paid coverage under
  the reviewed offer terms. The end of coverage blocks new covered acquisitions,
  including versions published earlier that the buyer did not acquire.
- The team keeps its exact acquisitions, receipts, deployment pins, and application
  data. Running workloads continue. An authorized owner can redeploy or restore an
  acquired version from the exact retained image and a compatible restore point,
  including without the hub when the required artifacts, backups, and credentials
  are already local. The order and receipt show acquired versions separately from
  coverage and expose the existing scoped deploy or restore path.

### Contract and screen review

Keep the existing routes and team-owner boundaries. Update the matched sitemap,
OpenAPI, MCP, and generated types with the implementation after reviewing these changes.

| Surface | Required behavior |
| --- | --- |
| Team **Priority credits** and order | Use the existing subscriptions and order routes. The initial `quoteOffer` response needs separate current credit period dates, amount due now, and next renewal terms. `startCheckout` binds the reviewed price and current period under the existing idempotency key, and a stale period returns to review. `getOrder`, `listOrderInvoices`, `listSubscriptions`, and `getTeamCredits` separate pending payment, the funded balance, and scheduled renewal changes. Existing recurring terms keep their original interpretation. |
| Proposal priorities and support review | Read the same revised, team- and project-scoped budget after the invoice has reconciled. Preserve unsaved work when a refreshed balance requires a new review. Credit balances, invoices, payment actions and private support details retain their existing authorization. |
| Platform quote, order, receipt, and restore | Use the existing publishing review, `quoteOffer`, `startCheckout`, order and coverage renewal operations. Show the paid-through date and exact acquisitions independently. Confirm scoped acquisition and recovery operations continue from the same receipt after expiry. |
| MCP | Preserve the matching authorization and side-effect rules. Keep provider checkout and renewal approvals with the interactive owner. Existing machine reads of acquired releases and recovery operations follow the same receipt-versus-coverage rule. |

Use the [subscription workflow review](../mockups/README.md#subscription-workflow-review)
for the screen references and the [acceptance checklist](../../docs/checklist.md#subscription-behavior-acceptance)
for the new staging scenarios.

## 1. Prove the payment controls in staging

Use Stripe's staging sandbox, including for every purchase before the separately approved live pilot. The hub has two controls. Stripe mode `off` starts the release without a payment provider. With a provider connected, `PLATFOLIO_STRIPE_CHECKOUT=paused` blocks Checkout session creation and URL issuance, while signed webhook intake, order read-back and fulfillment keep running. Existing Stripe links can still be used until they expire. Verify the active deployment has applied the pause everywhere, then expire open pilot sessions in Stripe and reconcile any completed while the pause was taking effect. [Stripe Checkout session expiration](https://docs.stripe.com/api/checkout/sessions/expire)

Live checkout defaults to paused. An open pilot requires a restricted live key and `PLATFOLIO_STRIPE_RELEASE_PILOT` with `buyerTeamId`, `sellerTeamId`, `offerId`, `revision` and `amountMinor`. Approve separate buyer and seller teams, one first-party release offer and revision, and a price between $0.50 and $1.00 USD. A database reservation binds the Stripe account and mode to its first eligible order. Retries can recover that same order. Expiry, refunds, changing the approved offer, restarting, or toggling the flag cannot grant another order. The pilot has no runtime reset. The staging sandbox can use the same restriction for rehearsal.

### One-team priority-credit pilot

The project subscription design starts from the project’s Priorities page. The team
chooses a quantity for that project. The checkout pilot policy is an operational launch
guard for an attended sale with an exact buyer, quantity and window. Keep it out of
ordinary pricing, project selection and subscription management.


Configure a marketplace policy with `priorityCredits.checkoutPilot` to restrict new payments to
one distinct buyer team and one exact credit quantity. Keep the existing project and program
cutover. Set `buyerTeamId`, `paidCreditQuantity`, and an attended window with `startsAt` and
`endsAt` in UTC within one credit month. The opening instant is inclusive and the closing instant
is exclusive. The protected checkout pause still takes precedence. Other teams and quantities
cannot open an invoice. To also allow a platform subscription, include
`priorityCredits.checkoutPilot.monthlyCoverageOffer` with the exact approved
`offerId`, `revision`, and USD `amountMinor`. That offer must be active,
first-party monthly maintenance from the configured publisher. It shares the
same buyer and UTC window as the priority-credit invoice. The Hub checks both
quotes and attempts to open or reopen payment. All other paid offers remain
unavailable during the pilot.

Rehearse the exact approved quantity and the rejection cases in sandbox. Before an attended live
window, approve the stable buyer team ID and owner, the configured live Stripe account and legal
seller, the first invoice amount and funding month, the next renewal amount and UTC date, and
who will attend and close checkout. The buyer reviews and pays the hosted invoice themselves.
Close checkout after the approved payment links have been issued or the window expires.
Confirm their exact terms before handing them to the buyer. Check any issued but unpaid
invoice or session in Stripe before leaving it outstanding. A signed payment may still
settle after checkout closes. Confirm one paid credit invoice and one immediate credit
grant. For maintenance, match the paid order to the exact release receipt and verify its
availability on the enrolled spoke. A buyer who already holds the exact release keeps
the same acquisition. Explicitly agree whether each subscription will renew or end after
its first paid period. Closing checkout leaves existing Stripe renewals and signed event
processing active.

### First-party release checkout after the attended pilot

Review one additional named buyer and the exact first-party release-access offer for the next attended sale. Set `kind: first_party_release` in the protected `PLATFOLIO_STRIPE_RELEASE_PILOT` object along with the existing buyer, seller, offer, revision, and amount fields. The seller must be the configured Hub publisher and the price remains $0.50–$1.00 USD for this rollout. Install the reviewed release with checkout paused. Open an attended window only after checking the merchant and operational controls in [section 4](#4-one-attended-live-purchase).

Checkout reuses the buyer's open order and the Stripe session for that order. A provider-confirmed expired or failed checkout allows a new attempt with a fresh request ID. A buyer who already holds the release gets its original receipt. The completed pilot order, receipt and account-wide reservation remain in the database. Use the existing Orders and receipt screens for the authorized buyer. The standard Checkout response remains scoped to the authenticated team owner. [Checkout workflow](../workflows.md#buy-a-paid-release-or-eligible-service-offer)

For hosted coverage acceptance, set the same configuration field to an object with `kind: sandbox_coverage`, `sellerTeamId`, and distinct `oneTime` and `monthly` objects. Each object identifies its `buyerTeamId`, exact active `offerId` and `revision`, and USD `amountMinor` from 50 to 100. Choose separate buyers for independent purchases of coverage on the same listing. These approvals apply only to the named buyers and first-party seller in sandbox mode. Set checkout to `open` for the rehearsal, then restore `paused` and the prior pilot configuration. Signed events and read-back remain enabled while checkout is paused. The one-time offer supports manual renewal after coverage ends. When a monthly test buyer has no preconfigured test-clock customer, Platfolio creates one for the order and reuses it on checkout retry. Monthly renewal and cancellation use the Stripe subscription. [Stripe billing tests](https://docs.stripe.com/billing/testing)

Prove through the staging UI and the resulting Stripe state that a permitted checkout creates one payable order and one session, a member or another team cannot buy or read it, and a changed quote or second order cannot reach Stripe. Rehearse a concurrent double-submit, a lost session response, a duplicate signed notification, and pause during payment. Verify a webhook can still deliver the receipt when paused. Check staging subscription and Connect coverage separately before considering those features for live use. Record the candidate commit, digest, Stripe sandbox references and corresponding order or receipt IDs in the release record.

For the connected-service rehearsal, set `PLATFOLIO_STRIPE_RELEASE_PILOT` to
`kind: sandbox_connect` with the exact `buyerTeamId`, `sellerTeamId`, `offerId`,
`revision`, and `amountMinor` from 50 to 500 USD cents. The seller must
match the sandbox Connect configuration. Checkout defaults to paused.
During the open window the named buyer can place separate test orders for
settlement, refund, and dispute checks. Other offers and development checkout
are blocked. Reapply the pause before cleanup.

## 2. Verify the provider inventory

Read the current Railway inventory before preparing the pilot. Record the
approved hub and spoke target IDs and confirm that the workspace has no
unneeded rehearsal deployments. Any removal requires an explicit scope,
verified backups or approved data disposition, and a provider inventory
check afterward. The [December 3 rehearsal inventory](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/24-production-commerce-rollout.md#2-inventory-back-up-and-remove-the-approved-projects)
is historical evidence.

## 3. Release with payments off and build the production spoke

1. Pin the staging candidate, obtain approval for that exact release, and follow the `main` and stable-tag CI checks. Take a production hub database backup first and validate the forward migration on a production-shaped copy. Confirm the running origin, issuer and candidate digest after deployment. Keep Stripe mode `off` and verify the staging hub still uses its own sandbox. Check hub registration and sign-in, team membership and the catalog through the production UI.
2. From the production hub's authorized publisher team, authorize only the intended Railway workspace and launch one Production spoke. Verify the expected installer package and digests before approving any apply. Follow the UI's exact DNS instructions, use the first-sign-in password once, then set a new local password and verify SMTP. Initialize the spoke's own OpenBao, save recovery material privately, verify auto-unseal after restart, and enroll it in the hub marketplace through the UI. Verify hub identity alone grants no spoke access and local owner sign-in still works independently.
3. Verify the production registry and then exercise the approved publisher before attempting payment. In `production-hub`, set the registry hostname and the production-only private R2 bucket settings and secrets from the [environment registry](../../environment.yaml). CI requires both registry services and verifies a storage round trip in an isolated prefix before applying. Use the Railway DNS report, verify public TLS and the anonymous challenge, then pull the exact reviewed digest using a scoped credential. Set `PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM` to the exact approved team before testing marketplace publication. Publish a free immutable release from our spoke first. Verify digests and deploy it through the spoke UI. Prove private-image recovery using the spoke's own registry while its hub access is interrupted. Keep sandbox offers, credentials, receipts and test clocks in staging.

## 4. One attended live purchase

The configured first-party publisher's Hub owner can draft, review, activate or withdraw a one-time
offer for an exact published paid-access release with Stripe off or checkout paused. The price is
$0.50–$1.00 USD for this pilot. Offer activation records terms and does not issue a Checkout session.
An active offer remains subject to the separate live account, buyer, exact revision and one-order
checkout gates. Recurring coverage and connected-seller authoring remain sandbox workflows.

1. Before live configuration, confirm the authorized Stripe account and legal seller, approved currency and jurisdiction, tax treatment, settlement account, refund terms and who can pause checkout or revoke the credential. Use a dedicated restricted live server key and a separate production webhook signing secret supplied through protected CI and Railway secret storage. Grant only the Checkout and read-back permissions required by the verified adapter. Keep refunds manual in Stripe Dashboard and exclude payout, transfer, bank-account and refund write permissions from the app key. Set alerts for webhook failure, queued work and paid-but-unfulfilled orders. [Stripe restricted keys](https://docs.stripe.com/keys-best-practices#customize-api-access-with-restricted-api-keys)
2. Connect Stripe while checkout is paused. Verify the Stripe endpoint, account, scope and protected configuration. Complete synthetic checkout and refund rehearsals in the sandbox. For the first live sale, select a buyer who genuinely wants the release and has their own authorized team and enrolled spoke. Confirm the exact offer revision and amount with the maintainer. Approve the live window independently of the software release and cleanup. Ask the buyer to confirm the total and seller in Stripe's hosted Checkout before paying. [Stripe testing rules](https://docs.stripe.com/testing#use-test-cards)
3. Pause checkout immediately afterward and expire any remaining open sessions. Keep processing enabled. For an urgent pause, set `PLATFOLIO_STRIPE_CHECKOUT=paused` on the production Railway API and in protected CI so a rerun preserves it. Confirm the active deployment refuses new checkout. Match one Stripe charge, one order, one receipt, and the expected digest on the buyer's spoke. Verify the release launches and recovers from its retained copy. Compare Stripe's gross charge, fee and net balance entry with the order. If the buyer has a legitimate refund under the published terms, approve it separately, issue it manually, and match the refund and resulting access in both systems. Record evidence without storing card data or Stripe secrets.
4. On any mismatch, leave checkout paused, keep the worker and webhook connected, reconcile with Stripe, and preserve the order database and receipt history. If credentials are compromised, revoke and replace the key, preserve accounting records, and verify reconciliation after rotation. Use forward fixes once payment records exist. Review the actual Stripe settlement before increasing exposure. Recurring billing needs its own invoice, failure, renewal and cancellation acceptance. Connect needs its own seller, refund, dispute and payout audit, including who covers negative balances. [Stripe Connect balances](https://docs.stripe.com/connect/account-balances)

### Protected settings for the first live window

Keep `PLATFOLIO_STRIPE_MODE=off` and `PLATFOLIO_STRIPE_CHECKOUT=paused` until the verified release is deployed and the live account is approved. In the protected `production-hub` environment, set `PLATFOLIO_STRIPE_ACCOUNT` to the expected Stripe account ID. Store the restricted live server key as `PLATFOLIO_STRIPE_KEY` and the live endpoint signing secret as `PLATFOLIO_STRIPE_WEBHOOK_SECRET`. Use Checkout Sessions write access and read access for account identity, payment intents, charges and refunds. Checkout sends an inline fixed USD price with adaptive pricing and automatic tax disabled. Confirm the merchant can honor the $1.00 total before opening checkout. [Restricted keys](https://docs.stripe.com/keys-best-practices#customize-api-access-with-restricted-api-keys)

In Stripe Workbench Live, select **Your account** and **Snapshot** for an event destination at `https://api.platfolio.dev/api/v2/webhooks/stripe`. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `refund.created`, `refund.updated` and `refund.failed`. Verify the configured account and signed endpoint while checkout remains paused. Keep a separate Stripe Dashboard operator for manual refunds and session expiry. [Stripe event destinations](https://docs.stripe.com/webhooks#set-up-your-endpoint)

Set the protected `PLATFOLIO_STRIPE_RELEASE_PILOT` variable only after confirming a separate buyer team and its enrolled spoke. The production Shared Identity pilot uses the exact offer below. Replace the buyer placeholder with the admitted team's stable Hub ID. This variable scopes the purchase and does not open checkout.

```json
{
  "buyerTeamId": "APPROVED_BUYER_TEAM_ID",
  "sellerTeamId": "APPROVED_SELLER_TEAM_ID",
  "offerId": "167d49b1-052b-4bdd-872d-9765e0e5fd2c",
  "revision": 2,
  "amountMinor": 100
}
```
