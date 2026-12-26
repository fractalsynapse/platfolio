# Platfolio application architecture

**Status:** Architecture reviewed by the maintainer. The [design index](../design/history.md) traces each workflow to its pages, mockups, HTTP operations, and MCP tools. Use it to select and verify a vertical slice. Use the [service design guide](../design/workflows.md) for user outcomes and the [design guide](../design/README.md) and [color palette](../design/palette.png) for presentation.

## Decisions for review

1. Compose Platfolio from Cordis plugins. Apps assemble and expose capabilities. Packages own feature behavior, interfaces, tests, and provider adapters.
2. Build `apps/web` with Astro pages and shared React components, `apps/api` with Hono, and `apps/mcp` as the product MCP adapter. Run Hono and MCP in one backend process initially, with one shared Cordis graph. Keep the Astro web process and durable workers independently executable.
3. Use the sitemap, OpenAPI, and MCP documents as the three product contracts. Give each package an explicit, machine-readable contract for the object interfaces it exports. Bind gateways to one feature implementation and one operation policy.
4. Keep web identity installation-local. Propose a server-side Astro session so the page knows the sign-in state before rendering, while Hono continues validating caller authority on every request.
5. Build and release related workflows as vertical slices. Each slice starts with research, current implementation references, and deliberately failing acceptance tests. It ends with verified UI, API, and applicable MCP behavior.

## Contract ownership

The three contracts began at `0.1.0`. Use the versions in the current staging tree as the implementation baseline. Keep affected interfaces, generated types, implementation, and checks together in the staging PR. The PR notice is the review step for contract changes. [Shared governance](../design/sitemap.yaml#L4) · [Contract review items](../design/history.md#contract-review)

| Authority | Owns | How it is used |
| --- | --- | --- |
| [Sitemap](../design/sitemap.yaml) | Route IDs and paths, installation roles, audience, navigation, route states, and related operation IDs | Validate Astro route registration and shared navigation. Test URL resolution, sign-in continuity, role gates, and linked page states. |
| [OpenAPI](../design/openapi.yaml) | Product HTTP paths and methods, operation IDs, schemas, status codes, media types, security, and operation policy metadata | Bind Hono routes, validate the HTTP boundary, and generate the typed SDK. |
| [MCP command language](../design/mcp.yaml) | Tool names, argument and result schemas, OpenAPI bindings, authorization, and tool-specific limits | Register and validate product tools and their bindings to the same operations used by HTTP. |
| `packages/<package>/specs/<spec>.yaml` | Object interfaces the package exposes, including its public DTOs, plugin configuration, service inputs and outputs, and persisted or emitted objects that cross a package boundary | Generate types and validators or enforce equivalence with an existing executable contract. Keep local implementation types with their source. |
| [Design index](../design/history.md) | References across workflows, routes, screenshots, and operations | Trace acceptance coverage and record design gaps for review. |

Each shared shape has one owner. A package exports its authored schema and generated types and validators from its public entry point. For existing executable contracts, retain the checked representation and generate or verify the package YAML from it during migration. OpenAPI can reference the owning schema when the wire shape is identical. Where OpenAPI defines a shape inline, test it against the owning schema and include any reference change in the same PR. A legitimate wire projection, such as a public proposal derived from a private report, has its own explicit schema and mapping. MCP resolves its OpenAPI and package references into standalone advertised tool schemas. [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html) · [MCP tool bindings](../design/mcp.yaml#L46)

## Runtime and repository layout

```mermaid
flowchart TD
    Browser --> Web[Astro web gateway and React islands]
    Web --> API[Hono REST gateway]
    REST[REST clients and native HTTP ingress] --> API
    Agents[MCP clients] --> MCP[Product MCP gateway]
    API --> Ops[Package operations and authorization]
    MCP --> Ops
    Ops --> Ports[Cordis capability plugins and adapters]
    Ports --> State[(Installation-local durable state)]
    Worker[Installation and support workers] --> State
    Worker --> WorkerPorts[Worker Cordis graph and scoped adapters]
    Ports --> Providers[Configured providers]
    WorkerPorts --> Providers
```

| Location | Responsibility |
| --- | --- |
| `apps/web` | Astro routes, request and session middleware, layouts, data loading, island mounting, and first-party authentication handoffs. Assemble shared components and call product operations through the generated SDK. |
| `apps/api` | Hono routing and HTTP protocol handling. Assemble the backend Cordis process and mount `apps/mcp` at `/mcp` in the initial deployment. The transport adapter passes validated inputs to package operations. |
| `apps/cli` (proposal) | Customer command gateway. Parse arguments, render human or machine output and register approved command contributions through the kernel. The Server integration owns and ships its `runner` commands. [Runner CLI contract proposal](../design/reference/31-server-runner-fabric.md#platfolio-command-gateway-and-local-runner-tools) |
| `apps/mcp` | MCP discovery, tool registration, protocol and authorization handling, and typed bindings. Export a mountable handler so the backend can host both gateways without adding a provider service. |
| `apps/identity`, `apps/managed-action` | Keycloak configuration and the managed GitHub Action. |
| `apps/installation-worker` | Executes approved spoke hosting commands with the installation’s Vault, registry and provider adapters. |
| `apps/support-worker` | Runs opt-in support triage and proposal drafting with the publisher’s project-scoped tools. |
| `packages/kernel` | Cordis composition, plugin lifecycle, typed dependency access, and process startup and cleanup. Keep the direct Cordis import boundary here. |
| `packages/contracts`, `packages/manifest`, `packages/api-contract` | Reuse existing provider and storage ports, Compose interpretation and provider plans, and specification tooling. Verify tooling against the new contracts before depending on it. |
| `packages/ui` | Shared design tokens, React components, layouts and interaction primitives, browser state utilities, and the shared SDK entry point. Keep browser exports free of Node-only validation, storage, and provider dependencies. |
| Feature packages | Own a cohesive feature such as workspace access, deployment, or marketplace acquisition. Keep its operations, policies, models, specs, adapters, and tests together. Create or extend a package when a slice establishes a clear owner. |

`apps/control-plane` currently mounts machine ingress and carries the backend feature implementations. Its role-aware route registration is the starting point for the transport cutover. Inventory those consumers and verify each ingress path before moving it. Move reusable behavior into its owning package and switch the callers to it in the same slice. Once consumers pass against the new path, remove the superseded mount. [Current role and ingress binding](../apps/control-plane/src/routes.ts) · [Current HTTP contract tooling](../packages/api-contract/) · [Existing deployment topology](../compose.yaml)

### Cordis composition

[Locked plugin profiles](../design/reference/29-locked-plugin-profiles.md) describe the external SDK, build-time source resolution, and profile evidence shared by the API, workers, and deployment jobs.

- Register each feature, provider adapter, gateway, or worker integration as a plugin at its process's composition root. Give it a stable ID, declared capabilities provided and required, validated configuration, and explicit startup and cleanup. Use the existing kernel's scoped injection and extension lifecycle as the base. Fail readiness for missing required capabilities, dependency cycles, and duplicate registrations. Represent optional capabilities with an explicit unavailable state.
- Inject capability interfaces for database, SCM, hosting, identity, registry, email, and other integrations. Choose adapters by validated installation configuration. A configurable adapter serves both roles where the operation is the same. Test alternatives through the same contract suite. Keep pure calculations and React components ordinary functions and compose them inside features.
- Each server or worker process owns a graph. Cross-process work uses durable records or authenticated protocol calls. Plugin scope controls which dependencies code can see. Tenant isolation comes from verified installation, actor, and resource authority, scoped storage queries, and provider controls.
- Ship application plugins from a reviewed build. Integration catalog entries select shipped adapters and capture configuration. Configure connections once in their owning installation and reuse their credential references. A future third-party code runner needs an explicit isolation and permission design.

Both workers use the kernel worker entry point and run as separate processes. Each mounts its transport and background effects through Cordis extensions and tears them down on shutdown. The installation app registers typed hosting command groups and uses the infrastructure provider injected by Cordis. It authenticates private hosting requests with the installation worker key and resolves provider and app credentials through the spoke’s Vault. The support app gets its own worker key, scoped GitHub App and publication grant, and spoke database configuration. Its agent stays scoped to the configured support project. A support key or publication grant cannot invoke installation commands, and the installation key cannot manage the support worker. [Worker startup and shutdown](../packages/kernel/src/worker.ts)

Reusable hosting and registry behavior lives in `packages/deployments`. Installation topology, CI journaling and Compose recovery live in `packages/workspaces`. The hub deployment plan and spoke installer renderer consume the same installation compiler. CLI scripts pass the reviewed candidate and target to these packages. [Hub deployment plan](../packages/deployments/src/hosting/railway-hub-plan.ts) · [Spoke installer renderer](../packages/deployments/src/hosting/railway-installer.ts)

Hub and spoke CI use one post-deploy verifier for public readiness, revision checks and release sign-in. The hub can also verify public registration and its unsigned Connect webhook response. The Identity app owns the Keycloak client definitions and claim mappers used by image construction and local seed and theme commands. [Post-deploy verifier](../packages/workspaces/src/verify-deployed-installation.ts) · [Keycloak client definitions](../apps/identity/src/keycloak-browser-client.ts)

The local Cordis reference shows service lifecycle and visibility in `examples/cordis/packages/core/tests/service.spec.ts`, `service-dispose.spec.ts`, and `isolate.spec.ts`. DSH shows the application pattern in `examples/dsh/packages/preset/agent-preset/src/index.ts`. A small declarative preset declares its dependency and registers with its registry for the lifetime of the plugin. Use that composition pattern with Platfolio's existing npm Cordis pin and kernel types. [Cordis release](https://github.com/cordiverse/cordis/releases/tag/v4.0.0-rc.12) · [Platfolio extension lifecycle](../packages/kernel/src/extension.ts) · [Kernel startup](../packages/kernel/src/app.ts)

### Hub and spoke roles

Use one product build and one shared gateway profile loader. The base `cordis.yml` declares common capabilities and each profile’s `cordis.patch.yml` selects additional ones by stable ID. Cordis injects the resolved profile into the backend gateway. Astro middleware supplies the same profile’s routes, navigation and page presentation through page locals. Runtime installation configuration selects the profile at startup. Contract applicability and resource authorization still govern execution. [Gateway bundles](../design/reference/28-installation-ci-role-audit.md#plugin-bundles) · [Installation-aware routes](../design/sitemap.yaml)

| Installation | Capabilities and data |
| --- | --- |
| Hub | Public marketplace and accounts, team launch and marketplace enrollment, public proposals and voting, and commerce when enabled. CI deploys the hub. The hub UI launches production-only private Platfolio workspaces from pinned image packages. |
| Spoke | Operates private teams, apps and their environments, connections, local identity, secrets, registry, release retention and recovery. Publishes approved releases and proposal projections. Runs its opted-in support worker. |

The deployment package separates a private Platfolio workspace from its apps. The workspace has a single production environment. Its apps can have staging and production, with deployment history and pins scoped to each environment. The hub obtains access through explicit revocable grants. A spoke's local identity, retained artifacts, and recovery remain usable with the hub offline. Private source, user feedback, and provider secrets remain under their configured custody in the spoke. [Workspace and release workflows](../design/workflows.md) · [Hub and spoke architecture](../design/reference/02-architecture.md)

### Shared installation provisioning draft

Hub CI and the spoke installer use the [shared Compose compiler and runtime settings](../packages/workspaces/src/installation-plan.ts), the managed PostgreSQL template policy, and one Cordis installation deployment plugin. Both apply their rendered template and in-place changes through the [Railway installation writer](../packages/contracts/src/railway-installation-write.ts). They share pinned service readback, [public readiness checks](../packages/contracts/src/installation-runtime.ts), and scoped cleanup of an obsolete Site database reference. [Related contract and mockups](../design/history.md#proposed-recipe-inspection-and-shared-provisioning) · [Acceptance evidence](checklist.md#shared-provisioning-and-recipe-evidence)

| Shared responsibility | Owner |
| --- | --- |
| Interpret the pinned release, compose the installation profile, and build the desired service graph | Reuse `packages/manifest`, its Compose parser, and `buildPlan`. The installation capability in `packages/workspaces` supplies the shared product definition, role configuration, and expected readiness. Each common service, database, dependency, and persistent mount has one logical definition. |
| Record the target, approve the plan, resume an attempt, and check the result | Reuse the installation lifecycle and operation records in `packages/workspaces`. Bind approval to the release, role, target, and a digest of the resolved plan. Verify the same settings at execution. Register the capability through the Cordis kernel for each caller that needs it. |
| Place and reconcile Railway resources | The same Railway writer submits the native template for either role and reconciles installed workloads by stable ID. The profile supplies service names, variable references, mounts, and ownership. The reconciler reads back the expected images and completes the operation after readiness. |
| Bind credentials and grants | The wrapper proves its authority for the exact target. The adapter receives scoped runtime access and resolves named references at execution. The plan and operation evidence carry names, state, and digests. Spoke Vault material and local provider credentials stay within the spoke's trust boundary. |

```mermaid
flowchart LR
    CI[Hub CI] --> Input[Pinned release and approved target]
    Launch[Hub launch and resume] --> Input
    Input --> Provision[Shared installation provisioning]
    Provision --> Plan[Role profile and InfraPlan]
    Plan --> Railway[Railway adapter]
    Railway --> Readback[Shared reconciliation and verification]
```

| Wrapper input | Hub CI/CD | Deploy Platfolio from the Hub |
| --- | --- | --- |
| Target | Resolve the existing `platfolio-hub` project and exact staging or production environment ID from CI configuration. Production releases use the approved tag. | Resolve the selected Railway workspace and the saved launch intent. Create the authorized target once. Record its IDs and resume against them. A spoke installation has one production environment. |
| Authority | Use CI environment protection and the scoped deployment credential for the selected hub environment. | Use the verified team owner's approval and the scoped Railway grant for the selected workspace. Initial owner, Vault, and enrollment setup continue through their existing steps. |
| Profile settings | Hub account and marketplace capabilities, registry gateway with central artifact storage, commerce gates, and hub public origins. | Local app management, the private registry and its storage, the installation worker, local identity policy, and the workspace's own origins. |
| Result | Record the deployed build, readiness, and release evidence in CI. | Record the same evidence in the launch operation and route the owner back to the next setup step. |

The common foundation has Site, API, Identity, PostgreSQL, and Vault with consistent logical names. Site reads application data through API. API and Identity reference the database through the shared PostgreSQL provisioning rule. Registry storage, exposure, and custody select a role-specific adapter configuration. Worker-only services are composed into the spoke profile. Reuse role-specific execution entry points where they already exist. The product's logical dependency graph is independent of Railway's canvas position and physical service names. [Local Compose](../compose.yaml) · [Provider port](../packages/contracts/src/) · [Cordis composition](../design/reference/10-cordis-kernel-and-extension-seams.md) · [Railway PostgreSQL](https://docs.railway.com/databases/postgresql) · [Railway templates](https://docs.railway.com/templates/create)

**Cutover sequence**

1. Characterize both current wrappers with the same pinned candidate. Compare common service roles, inputs, dependency edges, image pins, persisted mounts, readiness, and access. Record actual role differences as profile settings. Start with local Compose and the existing Railway double.
2. Move common decisions out of `scripts/deploy-hub.ts` and `scripts/render-railway-installer.ts`. Feed both wrappers from the shared installation plan. Compare serialized installer placement and CI placement against that plan. Exercise normal launch, retry after a lost response, resume with expired authorization, and repeated apply without duplicate services. Retire the duplicate topology assembly when both wrappers use the shared path.
3. Adopt existing targets by verified project, environment, service, and volume IDs. Map their current physical names before planning a rename or reference rewrite. A live PostgreSQL service retains its existing image, credentials, volume and data until an explicit reviewed migration has a verified backup and restore path. Fresh installations use the shared PostgreSQL template policy. Treat image upgrades and topology migration as separate reviews.
4. Verify the same build through CI on the existing staging hub and through launch or update on an approved staging spoke. Read back the exact service graph, domains, image pins, Vault usability, registry pulls, first sign-in, and storage. Compare project and volume inventory before and after. Retain the previous approved plan and deployment evidence for rollback.

[Current hub wrapper](../scripts/deploy-hub.ts) · [Railway installer renderer](../packages/deployments/src/hosting/railway-installer.ts) · [Release policy](MAINTAINING.md#official-hub-and-private-spoke-release)

#### Installation template, plan, and reconciliation

Compile the same first-party [Compose definition](../compose.yaml) and [hosting configuration](../.platfolio/hosting.yaml) for both roles. Compose defines the containers and their dependencies. The hosting file defines profile inclusion, provider-independent resource references, exposure, and readiness overrides. The hub and spoke select the approved environment, public addresses, registry storage and worker configuration. The spoke's published installer is a Railway projection of that single-environment plan. CI supplies the approved hub target and release. The hub's launch and update operations supply the owner-approved workspace, exact installer pin, and durable checkpoints.

The [Cordis hosting plugin](../packages/kernel/src/infra-provider.ts) registers the installation adapters and runs the [shared reconciliation contract](../packages/contracts/src/installation-deployment.ts) for hub CI and the product launcher. It validates the revision, recipe digest, one environment, and exact workload inventory before applying. It reads provider state after the apply and requires the planned service IDs and images when supplied. An already-submitted launch can proceed directly to readback and readiness. A readiness retry never resubmits a template. The recipe and deployment plan carry references. The caller and provider handle credential placement under the original grant.

The Cordis hosting registry selects a bound provider for CI deployment, workspace authorization, and hosted application execution. The Railway hub adapter resolves the approved project and environment, verifies the final project inventory, and checks the Site database boundary. The CI wrapper supplies the target identifiers and reports the outcome. The shared Railway executor chooses placement or in-place reconciliation from the authorized target and observed inventory. Hub CI can add a declared workload with existing placements bound. An installed spoke can add a private stateless service when the review verifies both release inventories and lists the addition. The existing service IDs stay bound, and the spoke journals the placement before sending it. A launch already approved for an earlier inventory can resume only if the original installer digest still verifies. Replacing storage, removing a service, or adding public ingress calls for its own review. [Hosting extensibility gate](plan.md#hosting-extensibility-before-production)

#### Provider-neutral hosting composition

Hub, spoke, and hosted apps compile desired state through the same [Compose placement planner](../packages/manifest/src/build-plan.ts). Profiles select which workloads, storage, and public endpoints an installation needs. The reviewed connection or configured installer selects the hosting provider. The provider supplies any generated hostname. A plan can omit public ingress entirely. Review and retry preserve the saved images, hostnames, and storage bindings.

[One Cordis registration path](../packages/kernel/src/hosting.ts) serves the hub CI job, spoke CI, the hub launcher, the installation worker, and the managed Action. CI and the launcher supply the authorized target and checkpoints. The worker and managed Action supply their own scoped credentials. The same Railway adapter code reads the private PostgreSQL template and submits its placement. All paths submit writes and verify observed workloads against the approved pins through the [shared reconciler](../packages/contracts/src/workload-evidence.ts).

Whole-installation placement uses a Railway template with bootstrap settings and persistent state. Apps can apply individual resource and service changes for cases such as preparing a service before setting Vault-backed credentials or attaching a reviewed retained volume. These writes share Railway template, service, domain, and storage helpers. The same reconciler accepts either write strategy. The installation adapter saves a template submission checkpoint, while the app adapter binds the resource order and pre-deploy steps from the reviewed environment.

Use workload and resource capabilities to add providers. An edge adapter needs a static asset or
function artifact and can expose a URL without a container port. A GPU adapter needs an explicit
compute and accelerator request and can run privately. The existing Compose container model
continues to accept pinned OCI workloads. The future artifact and compute forms need their own
reviewed contract support before either provider can be enabled. [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) · [Hyperstack virtual machines](https://docs.hyperstack.cloud/docs/virtual-machines/virtual-machine-features/)

#### Hosting and lifecycle seam audit

| Seam | Current implementation and remaining work |
| --- | --- |
| Installation planning and role configuration | Compose and `buildPlan` define common workloads, storage, inputs, and dependencies. The hub selects central registry storage and marketplace capabilities. The spoke selects private registry storage, its execution worker and Vault, and a single production environment. The rendered spoke template still uses physical names such as `private-site-production` and `private-db-production`. Align fresh placements with the hub's logical names and record the exact existing service and volume IDs before changing any installed names or their references. |
| Installation execution and recovery | The [installer port](../packages/contracts/src/installation-provider.ts) exposes launch, resume, maintenance, and domains. The hub launch journal owns operator approval and replay. CI supplies a bound target and an exact release through its protected environment. Both entry points use the same writer and evidence checks. A submitted spoke launch resumes from its journal. CI stores the pending placement and database digest in the selected environment’s project checkpoint. |
| Hosting application workloads | The [infrastructure port](../packages/contracts/src/infra.ts) and [Cordis provider registry](../packages/kernel/src/infra-provider.ts) choose the adapter. The private worker resolves a workspace grant, Vault input and registry credentials for the approved target. One Railway provider owns deployment, scoped environment removal, domains, storage, promotion and recovery. The managed GitHub Action and the spoke worker use the same registered app provider. The action applies with its runner grant. The worker resolves deployment, promotion, backups, restore, and template operations from the selected plugin. |
| Provider domains, storage and removal | Installation and app operations reuse Railway domain, service, and project removal helpers. Workspace removal approves the full project. App environment removal approves selected services and disks, journals asynchronous provider deletion, and preserves sibling environments. Apply these scope rules before issuing the shared provider calls. |
| Source, build and image delivery | The kernel injects the [SCM service](../packages/kernel/src/scm.ts). GitHub workflow dispatch and build evidence depend on the GitHub adapter. The registry transport and storage are role-configured. The hub controls marketplace release and intake, and the spoke controls local retention and registry access. Both OCI gateways use the same registry handler and start under Cordis. GitHub App authorization, registry storage, and worker-side credential placement stay scoped to their owning adapters. |
| Identity, mail, storage and custody | The kernel assembles the [identity](../packages/kernel/src/identity.ts), [email](../packages/kernel/src/email.ts), [store](../packages/kernel/src/store.ts), and [custody](../packages/kernel/src/custody.ts) ports. A role selects the configuration and caller authority. Keycloak administration, email verification, Vault ownership and registry credentials belong to the target installation. Preserve independent hub and spoke stores and issuer boundaries. |
| Operating surfaces and optional features | Site, HTTP and MCP use the same workflow and approval contracts. The [gateway composition](../apps/api/src/product.ts) selects role-specific capabilities such as marketplace, payments or local hosting. Background feedback work uses the [agent runner](../packages/kernel/src/agent-runner.ts) in a separate process. UI layouts and components are build-time extensions. Swapping providers does not require a separate gateway or copied UI. |

Verify the shared write path on staging before release. Exercise a fresh template placement, asynchronous resume, and in-place update for each role. Confirm the original service IDs, data mounts, custom hostnames, and credentials after the update. Keep previously approved spoke launches resumable by their existing exact recipe digest.

## Astro and React

Use shared Astro layouts for document structure, top-level navigation, and slots for page content. Use shared React components for reusable interaction and rendering, including forms, menus, tables, alerts, status and activity, approval and recovery views, and the feedback embed. Team proposals and priorities, development subscriptions, and publisher support use the existing routes and shells. Public proposal progress uses the existing hub public shell. Share design tokens, labels, and accessibility behavior across light and dark. Use container-based layout rules for compact states and review them against the approved mockups. Keep a single feedback iframe app. The Platfolio web shell owns its dock, host focus and capture boundary, and approved hosted apps can mount the same iframe through their embed adapter. The support worker runs independently. Configure it and review its work through the existing spoke project Support workspace. [Product design](../design/README.md) · [UI implementation constraints](ui-architecture.md) · [Pages and mockups](../design/history.md#pages-and-mockups)

Astro middleware resolves installation and request identity in `Astro.locals`. Pages derive their route ID, allowed controls, canonical resource IDs, theme, and initial data from that request, then pass an explicit serializable view model to islands. Hydrate a workspace area as one React island when its components must share context, drafts, dialogs, focus, or updates. Independent interactions can hydrate separately. When independent islands genuinely need shared state, give them an explicit page-scoped store whose lifetime follows the page. Keep server request state, credentials, and cross-team data out of serialized props and global browser state. [Astro islands](https://docs.astro.build/en/concepts/islands/) · [Astro middleware](https://docs.astro.build/en/guides/middleware/) · [Sharing state between islands](https://docs.astro.build/en/recipes/sharing-state-islands/)

Render protected pages and the sign-in-sensitive landing page on demand. Static content and assets can be cached when the response is identical for every visitor. If a document contains personalized navigation or data, apply private caching rules. The anonymous sign-in link goes straight to Keycloak. A signed-in root request goes to the dashboard. Expired sessions on protected routes go to sign-in with a validated return target. Preserve the same team, destination, and pending action through Railway and GitHub continuations, using the contract's continuation operations. Keep Keycloak pages under the sitemap's identity handoffs and reuse the documented palette and branding. [Astro on-demand rendering](https://docs.astro.build/en/guides/on-demand-rendering/) · [Routes and identity views](../design/sitemap.yaml) · [Identity foundation](../design/reference/05-identity.md)

Use an opaque, host-only `HttpOnly` cookie with `Secure` on hosted origins. The web gateway keeps each browser session for up to 30 days and uses the installation's Keycloak realm to renew short-lived access tokens. The web gateway sends browser session operations to the API over the installation’s private network. The API stores a hash of the opaque identifier, encrypts credentials with an installation-local key, serializes refresh, and consumes each browser-bound PKCE handoff once. The same internal interface records and reads custom-domain sign-in verification. The web gateway has no database connection. A failed authorization never establishes a session. Sign-out removes the record before ending the issuer session.

The shared SDK uses a same-origin web session adapter for browser calls. The adapter resolves the cookie, validates browser intent and CSRF protections for mutations, and forwards allowlisted OpenAPI operations under the caller's identity. Preserve step-up requirements. Hono's product REST interface continues to take its specified credentials. [Web session contract](../packages/web-session/specs/session.yaml) · [HTTP security schemes](../design/openapi.yaml#L8615) · [Identity foundation](../design/reference/05-identity.md)

All pages and islands use the shared SDK for product data. Use the same query keys and invalidation for the same resource. Use the documented event stream when available, with a polling fallback and clear freshness indicators. Keep drafts limited to explicitly allowed fields, with expiry and cleanup on sign-out or submission. Route files coordinate data and layout. Components handle presentation and interaction. Feature rules stay in the package operations. [Design index](../design/history.md#pages-and-mockups) · [UI implementation constraints](ui-architecture.md)

## Hono and the shared operation boundary

Use Hono on Node as the HTTP adapter. Build its route registry from reviewed OpenAPI paths and `operationId`s, with one binding from each operation to an authorized package function. Reuse `packages/api-contract` where its supported schema and media types fit. Verify path parameters, query, headers, body, responses, and declared failures against the specification. Compile validators once at startup. A missing binder or undeclared product route fails the contract check. Keep request ID, logs, HTTP authentication, media handling, and response mapping in the gateway. [Hono Node adapter](https://hono.dev/docs/getting-started/nodejs) · [Hono validation](https://hono.dev/docs/guides/validation) · [OpenAPI contract](../design/openapi.yaml)

Every invocation constructs a verified caller and installation context. The shared operation boundary intersects identity or grant with current team membership, capability, installation role, object scope, and operation effect. It resolves state from the owning package, checks preconditions and credentials again at execution where needed, and maps failures to one sanitized Problem model. Use the same boundary for REST and MCP. Blob references, operation IDs, and approval references carry no authority. Log scope and outcome with sensitive fields redacted. [OpenAPI policy definitions](../design/openapi.yaml) · [MCP operation bindings](../design/mcp.yaml#L46)

Operations with provider side effects save a durable record and return the reference the contract defines. Scope idempotency to the authorized operation and target. Equivalent retries return the recorded result. A conflicting request with the same key fails. Workers claim, reconcile, and verify work against the recorded target. Changes requiring review apply the approved immutable plan digest and verify current inputs at execution. Browser approval stays bound to the interactive role. [Operation and change contracts](../design/openapi.yaml#L4768) · [Reviewed-change workflow](../design/history.md#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

Keep existing machine ingress declared at its protocol boundary. Stripe signature verification uses the exact request bytes before JSON body handling. Registry pull and push use OCI semantics. CI attestations, provider callbacks, uploads, and event streams keep their own method, content, size, authorization, and retry rules. The same domain packages handle the resulting authorized actions. The browser session adapter exposes only product operations intended for the web. [Current hosting ingress](../apps/control-plane/src/routes.ts) · [MCP protocol boundaries](../design/mcp.yaml#L100)

## Product MCP and worker tools

Implement the `design/mcp.yaml` target with Streamable HTTP at `/mcp`. The specified 2026-07-28 revision uses request-scoped POST exchanges, with JSON or request-scoped streaming responses. Use the official v2 TypeScript server and client with the target revision explicitly selected and the server's older transport disabled. Verify the version and wire behavior through local HTTP acceptance. Transport cancellation stops waiting for a reply. Once work is durable, cancellation follows the scoped operation and its lifecycle rules. [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) · [TypeScript SDK protocol support](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/migration/support-2026-07-28.md) · [Platfolio MCP transport](../design/mcp.yaml#L14)

Use OAuth resource discovery and audience-bound tokens. Support the owner-issued, MCP-audience API key fallback through the HTTPS `Authorization` header with revocation and the same effective policy. Check authority on discovery and every call, including optional browser origins and development bind rules defined by the contract. Map tool arguments through the declared bindings, call the shared operation, and validate the structured result. Scope by stable IDs on each call. Advertise only tools allowed by the caller's effective grant, installation role, and enabled capabilities. Hono receives its own REST-audience credentials from direct HTTP clients. [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) · [Platfolio tool policy](../design/mcp.yaml#L36)

Reuse the Cordis agent runner and Codex App Server adapter for the opt-in spoke support worker. Configure persona, goals, measures, constraints, scheduling, and tool grants as data. Keep concurrent runs independently scoped with durable run history. Retain the current defaults of three concurrent runs and a ten-minute support interval. The support worker uses a private, project-scoped tool binding. Its drafts, attachments, conversations, and source repository permissions stay with the spoke. The hub receives the approved public proposal and authorized delivery status. Product agents can prepare applicable plans and apply a human-approved plan when their grant permits it. Approval, credential placement, billing, and grant-management boundaries stay as defined in the contract. [Agent runner](../packages/kernel/src/agent-runner.ts) · [Default worker configuration](../apps/support-worker/src/configuration.ts#L53) · [MCP execution and approval rules](../design/mcp.yaml#L54)

### Example from the design index

| Step | User or agent action | Shared behavior |
| --- | --- | --- |
| Plan | An agent calls `platfolio_plan_deployment` to prepare a cold redeploy. | The binding invokes `planEnvironmentChange`. The deployment package resolves environment, current pin, and retained images and returns a preview and review URL. |
| Approve | A team owner opens the reviewed change in the browser and, if eligible, approves it. | The web calls `getPlan` and `approvePlan`. Approval binds the actor and exact plan digest. A stale plan or insufficient authority blocks execution. |
| Apply | The agent calls `platfolio_apply_approved_change` with the plan reference and its idempotency key. | `applyPlan` verifies the approval and the granted action, records the operation, and dispatches a redeploy of the recorded images. An equivalent retry returns the same operation. |
| Verify | The operator follows the record in Activity and deployment history. The agent calls `platfolio_get_operation`. | `getOperation` reads the same durable result for both callers. The worker records verified outcomes, such as health and the active release, and each caller sees the data allowed by its scope. |

Use the normal, stale, member-blocked, and verified views as acceptance cases. The app keeps its original release pin during this operation. [Agent walkthrough and mockups](../design/history.md#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [MCP apply binding](../design/mcp.yaml#L2271)

## Preserve and reuse the hosting foundation

The deployment package coordinates the existing pipeline. Keep the user's original Docker Compose definition intact. Read the Platfolio deployment configuration separately, including provider choice, domains, placement, environment settings, and service bindings. Pass both through the existing manifest planner and apply the reviewed plan using the selected provider adapter. Configuration pages show how each service maps to the hosting provider, including unsupported settings and the source of each value. A promotion uses the already verified image digests. A rollback or restore checks the app, environment, image availability, and applicable data checkpoint before execution. [Compose parser](../packages/manifest/src/compose.ts) · [Plan builder](../packages/manifest/src/build-plan.ts) · [Core hosting workflows](../design/workflows.md#3-choose-a-platform-and-get-an-app-running)

The spoke serves a shared deployment-definition projection for the app draft and its environment pages. An interactive team owner can reopen the exact source file. MCP receives inspected service names, ports, volume names and source provenance. Environment mappings have their own revision and bind to the inspected digest. Saving them records draft state. The approved deployment plan controls changes at the hosting provider. [`getAppDeploymentDefinition`](../design/openapi.yaml#L3067) · [`setHostingMappings`](../design/openapi.yaml#L3385) · [`platfolio_set_hosting_mappings`](../design/mcp.yaml#L962)

| Existing foundation | Reuse during the corresponding slice |
| --- | --- |
| Hub launch, private setup, and provider return paths | Keep pinned spoke packages, DNS instructions, resumable launch records, Keycloak first sign-in, mail setup, enrollment, and OpenBao custody. [Launch implementation](../apps/control-plane/src/customer-launch.ts) · [Return paths](../apps/control-plane/src/provider-return-paths.ts) |
| Private installer, lifecycle, and recovery | Preserve acquisition receipts, retained digests and original pins, migration and verification behavior, and provider outcome evidence. Keep backup and offline recovery with the installation. [Private installer](../apps/control-plane/src/private-marketplace-install.ts) · [Recovery checkpoints](../apps/control-plane/src/private-recovery-checkpoints.ts) |
| Registry, publishing, and payment gates | Preserve native registry authorization, private CI publishing, explicit promotion to the hub, and disabled commerce behavior until separately approved. Keep webhook retry handling in the owning feature. [Registry gateway](../packages/deployments/src/artifacts/artifact-gateway.ts) · [Checkout policy](../apps/control-plane/src/marketplace-checkout-policy.ts) |
| Identity, shared services, and support | Reuse scoped provider grants, credential delivery and revocation, worker execution, and private feedback and public proposal boundaries. [Identity binding](../apps/control-plane/src/shared-identity-binding.ts) · [Support worker](../apps/support-worker/src/) |

During extraction, trace existing callers and contracts before moving code. Test equivalence at the normal entry point, especially around provider callbacks, authorization, resumability, and retry behavior. The local Compose topology remains the first integration environment. Staging and production use the established CI, with a role-specific composition and verified pinned images. Gateway names are source boundaries. The initial deployment fits the existing project topology. [Compose development overlay](../compose.dev.yaml) · [Project release policy](MAINTAINING.md)

The independent Compose recovery runner uses a separate loopback Hono entry point started by the owner. It consumes the same bundle verification and Compose execution adapters as the command-line restore. The local operator supplies the destination and recovery key outside the browser request. Browser approval binds the authenticated copy to the exact prepared destination. The runtime has no dependency on the source installation’s API, database, or identity. [Recovery package contract](../packages/workspaces/specs/recovery.yaml) · [Operator entry](MAINTAINING.md#open-the-independent-browser-recovery-runner)

## Source organization and reuse

- Keep implementation files at **500 lines or fewer, including comments**. Split a growing unit by responsibility before it reaches the ceiling. Keep classes, methods, and functions short enough to follow inputs, branches, state changes, and outputs in one reading. Use comments for boundaries, retry assumptions, invariants, and decisions whose reasons are absent from the code. Apply the limit to new and moved implementation files, and split over-limit retained modules as their slices migrate.
- Group by capability or workflow within apps and packages. Give each package an explicit public entry point, its own `specs/`, and colocated source and tests. Use named exports and visible dependencies. Forbid cyclic package imports, internal paths across package boundaries, and packages importing gateway applications.
- Treat duplicate implementations and multiple ways to perform the same operation as defects. Reuse or consolidate existing code when the rules are equivalent. A role, provider, layout, or interaction variant should select configuration or an adapter with a clear input contract. Consolidate rules and representations as well as copied code. Extract only the common behavior that can be named and verified, so differences in custody, approval, or user intent remain clear.
- Keep shared variants close to the code that owns them. Gate dependency boundaries, file size, and duplicated authored code in CI. Review semantic duplication in changes, especially parallel authorization, scope resolution, SDK clients, provider mappings, and UI behaviors that a text matcher cannot detect. Generated artifacts have a reproducibility check and a distinct source policy.

A deployment package could start with this structure. Keep the package flat until it has enough related files to warrant a subdirectory.

```text
packages/deployment/
  specs/
    environment.yaml
    deployment-plan.yaml
  src/
    index.ts
    plugin.ts
    plan-environment-change.ts
    execute-environment-change.ts
  test/
    plan-environment-change.test.ts
    execute-environment-change.integration.test.ts
```

The entry point exposes the plugin and its supported interfaces. Operation files own one coherent capability. Shared provider decisions stay behind the provider interface, and tests call the same public operations that the gateways invoke.

## Development and release sequence

| Step | Evidence before proceeding |
| --- | --- |
| 1. Document and research | Start from a workflow in the design index. Read its design, mockups, contracts, and retained code. Check current primary web sources for the framework, protocol, or provider used by the slice. Record which foundation it reuses, which variants belong together, and any contract or mockup gap requiring review. |
| 2. Design and write acceptance tests | Define a slice with its related pages, REST operations, MCP tools where specified, and required adapters. Turn the specs into executable cases. Observe an expected feature failure or mismatch before building. A failure in setup or credentials gives no acceptance signal. |
| 3. Implement and add lower-level tests | Build or refactor feature packages first, then connect the three applicable surfaces in the same change. Add unit coverage for state and policies, integration coverage for actual package wiring and persistence, and conformance cases for interchangeable adapters. |
| 4. Review against the design | Check the same identities, inputs, policies, and outcomes through authorized entry points. Review light, dark, compact, keyboard, loading, error, empty, and resume states against the relevant mockups. Verify tenant isolation, denial and idempotency, actual operation status, and redaction where applicable. |
| 5. Release | Pass local Compose acceptance and CI, then verify the slice on the existing authorized staging installation. Release the exact reviewed image and migration set through the project release process. Preserve retained pins and rollback or recovery paths. |

CI should match the sitemap and Astro route inventory, match OpenAPI and Hono method/path/operation bindings in both directions, and check MCP bindings, schemas, authority, and tool allowlists. Verify package spec ownership and reference resolution. Test production-like failures at the package seam and stage provider operations only where they need hosted evidence. A useful smoke slice crosses the UI, HTTP, and MCP under the same fixtures and reads the same result from durable state. Use existing recognized projects for any hosted acceptance. [Acceptance walkthroughs](../design/history.md#acceptance-walkthroughs) · [Project release policy](MAINTAINING.md)

Start with the common infrastructure needed to prove a complete slice. A suitable first slice is installation-aware navigation and marketplace release discovery, with the matching public HTTP read and the grant-filtered MCP release read. Follow it with team and sign-in continuation, then private workspace launch and setup. Deployment, publishing, operations, and commerce build on those verified flows. Reconcile the contract review items that directly affect each slice in its staging PR. [Discovery, access, and setup workflows](../design/workflows.md#1-discover-platfolio-and-get-access) · [Contract review](../design/history.md#contract-review)
