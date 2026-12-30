# Phase 4 backend record · Commerce, contributions, and seller settlement

The hub stores offers, orders, and payment fulfillment. Offers can represent
release coverage or services. The signed Stripe event path reconciles each
order idempotently. The spoke verifies the resulting release acquisition
before applying the exact pin in its own environment.
[Offer tests](../../apps/control-plane/test/marketplace-offers.test.ts) ·
[Checkout tests](../../apps/control-plane/test/marketplace-checkout.test.ts)

## 4C — Verify the buyer journey, expiry, and refunds in staging

The staging pilot used Stripe sandbox and a private spoke to exercise purchase,
recovery, and the effect of access changes on retained releases. Ending coverage
blocks new covered acquisitions once the paid-through date passes. An existing
exact acquisition and its receipt stay with the buyer team. The team can keep
running that version and redeploy or restore it from verified retained artifacts,
including with the hub unavailable. [Subscription design](24-production-commerce-rollout.md#subscription-design)
Use the [production pilot controls](24-production-commerce-rollout.md)
for any future live rehearsal.

## 4E — Collect feedback on the publisher’s spoke and publish proposals

The publisher's spoke owns feedback, attachments, conversations, and agent
triage. It manages repository issues and pull requests. The hub publishes
approved proposal data, accounts for ballots and credit budgets, and shows
published progress. The maintainer reviews, implements, and verifies delivery
in the spoke. [Support tests](../../apps/control-plane/test/support.test.ts) ·
[Proposal and delivery workflow](../workflows.md#review-implement-and-release-an-approved-proposal)

Credit budgets follow the confirmed billing period. Use the
[feedback credit workflow](../workflows.md#reserve-feedback-credits-and-vote-on-proposals)
and its mockups for the redesigned reservation, conversion, voting, and
proposal merge behavior.

### Seller and marketplace responsibilities

The seller owns its connected account and is responsible for the direct sale
and customer refund. The hub records the linked checkout and marketplace fee,
then reconciles permitted Stripe payment, refund, dispute, and payout events.
[Stripe Connect tests](../../apps/control-plane/test/stripe-connect.test.ts) ·
[Seller workflow](../workflows.md#connect-a-seller-and-reconcile-sales)

The [original Phase 4 plan and sandbox evidence](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/23-checkout-and-seller-settlement-phase-four.md)
records the earlier rollout. The [workflows](../workflows.md) describe the
current release window and renewal experience.
