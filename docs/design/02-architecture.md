# Backend architecture

Use the [product design](../design.md), [workflows](../workflows.md) and
[reviewed mockups](mockups/README.md) for user-facing decisions. The product
[sitemap](../sitemap.yaml), [OpenAPI](../openapi.yaml), and [MCP](../mcp.yaml)
describe the interfaces under review.

## Installations and authority

The hub indexes published releases and public proposals, handles marketplace
transactions, and launches private Platfolio workspaces using a pinned package.
Each private workspace has one production deployment. Its local teams manage
their own apps, app environments, credentials, registry, and recovery. The hub
and each private installation have independent identity and secret storage. An
optional linked hub identity needs a local grant to act in the private installation.
[Installation roles](18-hub-and-private-installations.md#installation-roles)

## Hosting and execution

The application supplies standard Docker Compose. Platfolio pairs it with hosting
settings and resolves services, images, storage, domains and named inputs for the
selected environment. The provider adapter applies the resolved plan. A release
pin identifies the exact artifacts. Deployment status follows provider read-back
and readiness observations. Receipt and registry records support recovery from
verified retained copies. [Compose and execution](13-compose-first-and-execution.md) · [Release recovery](22-maintained-releases-phase-three.md)

The control plane and workers share capability contracts under
`packages/contracts`. The Cordis runtime under `packages/kernel` injects only the
dependencies that each capability declares. Postgres persists scope, deployment
intent, release pins and recovery state. The installation worker and GitHub
Actions execute scoped work and return recorded results.
[Cordis seams](10-cordis-kernel-and-extension-seams.md) · [GitHub execution](04-execution-plane-github-workflows.md)

## Interface boundary

The control-plane process registers health and integration ingress explicitly.
Those endpoints carry existing GitHub Actions dispatch and attestations, OAuth
callbacks, marketplace delivery and spoke relays, signed Stripe events, and
support-worker coordination. Their authorization and pinned payloads are enforced
by the backend. Existing operation handlers and validation schemas remain
available for reuse and conformance tests. A new route should be mapped to the
approved product contract before implementation.

The site container provides health and build identity during the rebuild.
The support worker invokes turn-scoped tools over the Codex App Server
subprocess. The future product MCP server uses the draft MCP contract and the
same authorization and approval policy as the HTTP interface.

| For new interface work | Start here |
| --- | --- |
| Product API request or MCP tool | Review the matching operation and tool in the product contracts. Resolve the installation, actor, scope and approval before invoking reusable backend logic. |
| Existing handler and validation behavior | The [capability registry](../../apps/control-plane/src/capabilities.ts) groups the implementation. [Route binding](../../apps/control-plane/src/routes.ts) exposes machine ingress and supplies an operation adapter to tests. The [internal operation schemas](../../apps/control-plane/backend-operation-schemas.yaml) support that implementation. |
| Compose import or deployment preview | The [Compose adapter](../../packages/manifest/src/compose.ts) handles input and hosted settings. [The plan builder](../../packages/manifest/src/build-plan.ts) produces the provider contract. |
| Provider or durable state | [Contracts](../../packages/contracts/src/) is the home of provider seams and the persistence interface. [Kernel](../../packages/kernel/src/) owns Cordis wiring. Postgres starts from the [migration ledger](../../db/migrations/). |
| Existing worker tools and jobs | The [installation worker](../../apps/installation-worker/src/) and [support worker](../../apps/control-plane/src/support-worker/) own execution. Reuse their contracts when adding product controls. |

## Failure and trust boundaries

Keep tenant secrets in their installation and deliver credentials through scoped
provider operations. Record identifiers, authorized scope, intent and observations.
Reconcile an interrupted operation before retrying a mutation. Keep installation
state and exact artifact pins intact during interface changes.
[Architecture invariants](00-target-architecture.md)
