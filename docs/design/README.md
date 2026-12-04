# platfolio design documents

Decisions and the architecture they imply, for a control plane that sells managed hosting of
standalone platforms without owning compute and without ever holding a tenant's secrets.

The [product design guide](../design.md) defines the visual language for the new workspace. The [public design baseline](mockups/README.md#public-design-baseline) records the approved public pages.

Start with [00](00-target-architecture.md): it states what the system is being built to be, the
invariants that hold at every stage, and what is deferred versus out of the goal entirely. Read the rest
in order the first time, or jump straight to the boundary you are touching. Agents should treat 00 as
the check before implementing and 01 as the record of what was decided.

| # | Document | Answers |
| --- | --- | --- |
| [00](00-target-architecture.md) | **Target architecture and invariants** | The end-state capability list, the rules that are never traded, deferrals with their build conditions, and what is out of the goal entirely. Capabilities only — no business or commercial material |
| [01](01-product-and-decisions.md) | Product definition and decision register | What platfolio is, who it is for, the tenancy model, MVP scope, non-goals, and the register of accepted decisions (the D-series — cite it, do not copy its count, the numbers age) plus the previously-open OD items as they closed |
| [02](02-architecture.md) | Architecture | The three planes and their asymmetric privileges, control-plane layout, the controller loop, data model, trust boundaries |
| [03](03-manifest-spec.md) | Platform Manifest specification | The contract every artifact is rendered from; the secret `value_source` enum; rendering targets; versioning; how a platform is added |
| [04](04-execution-plane-github-workflows.md) | Execution plane | GitHub App + install PR + pinned action + attestation; token custody; failure modes; bring-your-own-CD |
| [05](05-identity.md) | Identity | Three identity planes and the six invariants that keep platfolio users away from tenant users; the identity host; TreeDX/ArcNexus specifics; and the runbook for rotating the hosted Keycloak's temporary master-realm admin when the maintainer decides to |
| [06](06-billing-and-lifecycle.md) | Billing and lifecycle | Entitlements, the state machine with Stripe's verified numbers, suspend/delete/eject, abuse, merchant of record, data-protection posture |
| [Sitemap](../sitemap.yaml) · [OpenAPI](../openapi.yaml) · [MCP](../mcp.yaml) | Product interface contracts | Draft navigation, operations, authorization and agent commands for the redesign |
| [08](08-distribution-and-licensing.md) | Distribution and licensing | Artifacts that ship, the reframed binaries promise, provenance, the D18 license decision and what remains under it, self-hosted support policy |
| [09](09-delivery-plan.md) | Delivery plan | Milestone 0 experiments with pass criteria (E1–E12), M1–M6 with observable acceptance, prerequisites P1–P8, standing risks, pending decisions |
| [10](10-cordis-kernel-and-extension-seams.md) | Cordis kernel and extension seams | What Cordis actually is (read from source), where it fits, the two-tier extension model that keeps the zero-secret invariant true, twelve capability seams, contract-derived versioning, eight named risks, OD6–OD7 |
| [11](11-ui-components-and-page-model.md) | UI framework specification | The component, layout and signal contracts with CI gates and a per-screen conformance checklist; container-query layout primitives; the real-time mechanisms and the push operations that do not exist yet; the native-vehicle fork table left to the maintainer. The six rules themselves are normative one level up, in [../ui-architecture.md](../ui-architecture.md) |
| [12](12-domains-and-dns.md) | Domains and DNS | Records are read from the provider, never synthesised; the tenant always manages their own DNS |
| [13](13-compose-first-and-execution.md) | Compose-first authoring and execution split | The manifest is a Compose document plus `x-platfolio`; platfolio acts, the tenant's pipeline executes |
| [14](14-first-connect-runbook.md) | First connect runbook | The ordered M2 steps with the two browser-only consent actions marked, and the assumption each later step is meant to falsify |
| [15](15-managed-action-brief.md) | The managed action brief | State at the handoff point, the sequence #123 must implement, the open design questions, and the constraints that do not bend |
| [16](16-foundation-build-order.md) | Foundation build order | Interfaces first: why identity and the API are one build, the four slices to a self-hosted platfolio, and the rule that keeps us out of side bugs |
| [17](17-object-model.md) | Object model | Persons, teams, instances and templates in plain terms; what is implemented, contract-only, or absent, and the five places the model will not stretch |
| [18](18-hub-and-private-installations.md) | Hub and private installations | Official launcher, optional registry and account links, local identity and secret custody, and acceptance for the first proof |
| [19](19-marketplace-migration.md) | Marketplace migration | Four delivery phases for the platform catalog, connections, maintained releases, and commerce |
| [20](20-platform-catalog-phase-one.md) | Platform catalog implementation plan | API contract, mixed-version rollout, and acceptance for catalog migration and the three install journeys |
| [21](21-shared-services-phase-two.md) | Shared services implementation plan | Shared Identity binding, customer-side credential placement, Railway verification, and optional hub sign-in |
| [22](22-maintained-releases-phase-three.md) | Maintained releases implementation plan | Exact acquisitions, per-environment promotion, customer-owned artifact retention, and offline stateful restore |
| [23](23-checkout-and-seller-settlement-phase-four.md) | Commerce and development participation implementation plan | Paid releases, service subscriptions, capacity-ranked contributors, spoke support and GitHub review, hub proposals and voting, and seller settlement |
| [24](24-production-commerce-rollout.md) | Production commerce rollout | Payment controls, approved Railway cleanup, private spoke bootstrap, and a bounded first-party Stripe live pilot |

Evidence base, not restated here:

- [platfolio feasibility review](../platfolio-feasibility.md) — verified provider constraints (limits,
  AUP, DNS, handover, tokens, rates) and the constraint set these documents are built against.
- [research/railway-control-plane-feasibility.md](../research/railway-control-plane-feasibility.md),
- [research/railway-token-and-sealing-2026-11-08.md](../research/railway-token-and-sealing-2026-11-08.md) —
  **measured on a live workspace**: which grant performs which provisioning step, the header a project
  token requires, that variable sealing has no API surface, and that the Railway CLI rejects non-account
  tokens (E15/E18/E21; this withdrew part of D21),
  [research/billing-oss-feasibility-2025-11-06.md](../research/billing-oss-feasibility-2025-11-06.md),
  [research/distribution-feasibility-review.md](../research/distribution-feasibility-review.md) —
  primary-source detail with per-claim verification tags.
- `.research/` at the repo root — raw evidence (introspected GraphQL schema, published template/env
  JSON schemas, docs corpus). Gitignored; delete whenever you like, nothing in `docs/` depends on it.
- [spikes/e9-cordis-kernel/](../../spikes/e9-cordis-kernel/README.md) — the Milestone 0 E9 experiment as
  run (config, evidence, limits). Reproduce with `npx -y tsx driver.ts`; conclusions are summarized in
  [10 § E9 result](10-cordis-kernel-and-extension-seams.md).

## Status of every claim here

All design documents describe **proposed** behavior. Nothing in this directory exists as running
software: there is no application code, no deployed resource and no external approval in this
repository. Two kinds of statements are mixed deliberately and labeled:

- **verified** — quoted from provider documentation or a live endpoint, with a link; safe to build against.
- **unverified/open** — needs a test (Milestone 0) or a written answer from Railway/Stripe; listed in
  [09 § Prerequisites](09-delivery-plan.md) rather than assumed.

The time-critical item, independent of platfolio: Railway's per-service Config as Code
(`railway.json`/`railway.toml`) is deprecated and **stops being read on 2026-12-01**; Infrastructure
as Code (`.railway/railway.ts`) is the replacement. Existing platform repositories should be checked
and migrated now.
