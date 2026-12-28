# Commerce and deployment lifecycle

The hub owns marketplace orders, seller settlement, and development subscriptions.
Hosting providers bill teams directly for infrastructure. Each private workspace
owns its deployment state and release pins. See the [product workflows](../workflows.md)
and the [commerce implementation record](23-checkout-and-seller-settlement-phase-four.md).

## Orders and coverage

A marketplace order settles centrally. A fulfilled release offer yields scoped
acquisition evidence. A spoke verifies that evidence, records the exact release
and retains the artifacts it needs for recovery. Release coverage governs
eligibility for further versions. Cancellation or expiry leaves the selected
release and the running application in place.

Signed Stripe events drive reconciliation independently of browser return URLs.
Retries reconcile the same order and must not grant access twice. Use the
[production pilot plan](24-production-commerce-rollout.md) to distinguish payments
that are enabled, paused, or off.

## Deployment and recovery

A deployment applies an approved Compose source or pinned OCI release to one
environment using its own hosting configuration. Verify the authorized destination,
inputs, artifacts and provider read-back. Keep incomplete apply, DNS and
certificate issuance visible as unfinished work. The applied pin governs rebuild,
cold redeploy and rollback.

The workspace can retain a restore point or attached storage when the chosen
hosting operation supports it. Restore and removal must identify the affected
environment and check its dependants. Record requested and observed removal
separately. An accepted delete request may leave provider storage pending deletion.
[Release recovery](22-maintained-releases-phase-three.md) · [Railway volume evidence](../../docs/research/railway-volume-lifecycle-2026-11-10.md)

## Disconnect and handover

Disconnecting a marketplace link revokes the installation's online grant. The
spoke retains its local receipts and deployed state. Removing a hosting connection
requires an impact review for apps that depend on it. Application removal, storage
deletion and continued operation are separate operator choices.

A handover includes the Compose source, its separate deployment configuration,
exact image pins, domains, dependency and secret names, and restore instructions.
The owner transfers credentials through their chosen secure channel. Verify
restoration under the recipient's scope before revoking the original access.
[Hosting and handover workflows](../workflows.md)

## Seller settlement

The [seller settlement record](23-checkout-and-seller-settlement-phase-four.md)
describes the tested Stripe Connect charge, refund, dispute and payout path.
Order and accounting records follow the hub's retention policy. The private
workspace continues to own its app data and credentials.
