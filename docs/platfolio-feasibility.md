# Provider and deployment evidence

The reports below record observations against a specific version, account,
or deployment. Use [maintenance](MAINTAINING.md) for current setup and release
procedures and the [backend architecture](../design/reference/02-architecture.md) for current
ownership. Provider capabilities are resolved by the adapters and must be
verified for the selected target.

| Decision area | Evidence |
| --- | --- |
| Railway account and project authority | [Token and sealing measurements](research/railway-token-and-sealing-2026-11-08.md), [project token capabilities](research/railway-project-token-capability-2026-11-10.md), and the [Railway adapter](../packages/contracts/src/railway-provider.ts) |
| Domain attachment and verification | [Railway DNS observations](research/railway-domains-dns-2026-11-09.md) and the current [domain design](../design/reference/12-domains-and-dns.md) |
| Removal and retained storage | [Volume lifecycle](research/railway-volume-lifecycle-2026-11-10.md) and [teardown accounting](research/teardown-accounting-2026-11-10.md), and [Railway’s project deletion hold and immediate deletion](https://railway.com/changelog/2025-03-21-project-deletion-changes) |
| GitHub App permissions and provisioning | [Install write path](research/github-install-write-path-2026-11-10.md), [grant widening](research/github-app-grant-widening-2026-11-10.md), and [repo and environment provisioning](research/github-environment-and-repo-provisioning-2026-11-10.md) |
| Keycloak identity and roles | [Realm import measurements](research/keycloak-realm-import-roles-2026-11-14.md) and current [identity boundaries](../design/reference/05-identity.md) |
| Payment and OCI release pilots | [Retained releases](../design/reference/22-maintained-releases-phase-three.md), [commerce and support](../design/reference/23-checkout-and-seller-settlement-phase-four.md), and current [commerce rollout controls](../design/reference/24-production-commerce-rollout.md) |

The original [concept and provider feasibility review](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/docs/platfolio-feasibility.md)
is a historical record. It predates the hub/private architecture and the
implemented backend.
