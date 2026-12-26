# Marketplace backend migration record

The migration established a central catalog and commerce service with app
deployment, private artifacts, secrets, and feedback on the responsible
spoke. Existing receipts and the applied release pin remain the source for a
private deployment and its recovery.

| Phase | Backend evidence |
| --- | --- |
| 1. Catalog and acquisition | [Platform variants and receipt-backed install](20-platform-catalog-phase-one.md) |
| 2. Shared services and identity | [Binding, credential placement, and federation](21-shared-services-phase-two.md) |
| 3. Maintained releases | [Immutable OCI delivery, deployment, and recovery](22-maintained-releases-phase-three.md) |
| 4. Commerce and support | [Payment fulfillment, proposals, and seller settlement](23-checkout-and-seller-settlement-phase-four.md) |

## Release delivery before the storefront cutover

Source starters preserve the upstream source revision and hand the buyer a
repository-based workflow. Shared services and hosted applications publish a
release recipe and immutable service images. A private installation verifies
its acquisition before provisioning and can keep the released artifacts for
cold recovery. Publisher credentials and unpublished images stay private.

The new browser, HTTP, and MCP interfaces follow the
[workflows](../workflows.md), [mockups](../mockups/README.md), and
[draft contracts](../sitemap.yaml). The
[original migration plan](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/19-marketplace-migration.md)
records the rollout sequence.
