# Platfolio design

Start with the [product design](../README.md), [color palette](../palette.png),
[workflows](../workflows.md), and [reviewed mockups](../mockups/README.md). The [sitemap](../sitemap.yaml),
[OpenAPI](../openapi.yaml), and [MCP](../mcp.yaml) are the draft
product contracts under human review.

| Topic | Source |
| --- | --- |
| Accepted decisions | [Decision register](01-product-and-decisions.md) |
| Backend responsibilities and boundaries | [Architecture](02-architecture.md) · [Invariants](00-target-architecture.md) · [Object model](17-object-model.md) |
| Compose, infrastructure and runtime | [Manifest](03-manifest-spec.md) · [GitHub execution](04-execution-plane-github-workflows.md) · [Cordis](10-cordis-kernel-and-extension-seams.md) · [Compose-first execution](13-compose-first-and-execution.md) |
| Identity and hosting | [Identity](05-identity.md) · [Hub and private installs](18-hub-and-private-installations.md) · [DNS](12-domains-and-dns.md) |
| Distribution and billing | [Distribution](08-distribution-and-licensing.md) · [Billing and lifecycle](06-billing-and-lifecycle.md) |
| First-party integrations | [Hub and spoke journeys](30-integration-journeys.md) · [Route mockups](../mockups/README.md#first-party-integration-journeys) |
| Backend migration records | [Marketplace](19-marketplace-migration.md) · [Catalog](20-platform-catalog-phase-one.md) · [Shared services](21-shared-services-phase-two.md) · [Retained releases](22-maintained-releases-phase-three.md) · [Commerce and support](23-checkout-and-seller-settlement-phase-four.md) |
| Verification and operations | [Provider evidence](../../docs/platfolio-feasibility.md) · [Maintenance](../../docs/MAINTAINING.md) · [Commerce rollout](24-production-commerce-rollout.md) |

The migration records describe earlier backend work and acceptance evidence.
Use the current product design and the [contract review checklist](../mockups/remaining.md#handoff-to-architecture)
to guide interface work.
