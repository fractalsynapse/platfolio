# Production commerce rollout

> Backend implementation and acceptance record. For current product workflows and interfaces,
> use the [design guide](../README.md), [workflow guide](../workflows.md), and product contracts.

The first-party live pilot requires a separately approved release, a verified
production hub and spoke, and an attended transaction. Keep payments off
until that approval. Production public checkout, subscriptions and Connect
each need a separate go-live decision. [Release policy](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release)

## 1. Prove the payment controls in staging

Use Stripe's staging sandbox, including for every purchase before the separately approved live pilot. The hub has two controls. Stripe mode `off` starts the release without a payment provider. With a provider connected, `PLATFOLIO_STRIPE_CHECKOUT=paused` blocks Checkout session creation and URL issuance, while signed webhook intake, order read-back and fulfillment keep running. Existing Stripe links can still be used until they expire. Verify the active deployment has applied the pause everywhere, then expire open pilot sessions in Stripe and reconcile any completed while the pause was taking effect. [Stripe Checkout session expiration](https://docs.stripe.com/api/checkout/sessions/expire)

Live checkout defaults to paused. An open pilot requires a restricted live key and `PLATFOLIO_STRIPE_RELEASE_PILOT` with `buyerTeamId`, `sellerTeamId`, `offerId`, `revision` and `amountMinor`. Approve separate buyer and seller teams, one first-party release offer and revision, and a price between $0.50 and $1.00 USD. A database reservation binds the Stripe account and mode to its first eligible order. Retries can recover that same order. Expiry, refunds, changing the approved offer, restarting, or toggling the flag cannot grant another order. The pilot has no runtime reset. The staging sandbox can use the same restriction for rehearsal.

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
