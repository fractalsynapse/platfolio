# Platfolio implementation plan

See the [Server fleet and release plan](server-fleet-delivery-plan.md) for the Marketplace rollout, the local fixes to carry forward, and the staging and production release gates.

Build the reviewed Platfolio site locally with Docker Compose, then prove the same workflows on staging. The finished platform lets a visitor discover a release, sign in, launch and enroll a private workspace, and deploy and operate applications there. It also lets publishers ship releases, run support, and offer eligible paid benefits in the sandbox. The browser, API, and authorized MCP clients must agree on scope, approval, and observed results.

Start from the current staging head containing design baseline `54d8c13`. Use the locked `0.1.0` [sitemap](../design/sitemap.yaml), [OpenAPI contract](../design/openapi.yaml), and [MCP command language](../design/mcp.yaml) together. The [design index](../design/history.md) maps each workflow to routes, operations, tools, and specific [mockups](../design/mockups/README.md). Use the [product design](../design/README.md), [palette](../design/palette.png), and [UI architecture](ui-architecture.md) for composition, and the [workflow guide](../design/workflows.md) and [application architecture](architecture.md) for behavior and ownership. Track completion and handoffs in the [implementation checklist](checklist.md).

## Build and verification model

### Docker Compose locally

- Use the current Docker Compose Specification and the `docker compose` CLI. Keep [compose.yaml](../compose.yaml) as the canonical file and [compose.dev.yaml](../compose.dev.yaml) as its local overlay. Use the rolling specification without the obsolete top-level `version` field. Validate the effective configuration and selected profiles with `docker compose config --quiet` using the same file arguments and configuration as startup. Record the installed CLI and Engine versions alongside acceptance evidence. [Compose file reference](https://docs.docker.com/reference/compose-file/) · [Version and name](https://docs.docker.com/reference/compose-file/version-and-name/) · [Compose config](https://docs.docker.com/reference/cli/docker/compose/config/)
- The documented baseline start command is `docker compose -f compose.yaml -f compose.dev.yaml up --build --wait`. The base local services are the site, API, Keycloak, Postgres, and Mailpit. Enable the existing `vault`, `artifacts`, and `support` profiles for the relevant slices. Keep development bindings loopback-only and credentials in their intended installation. On this planning checkout, Compose `v5.6.0` and Engine `29.9.1` were present and the base plus overlay passed configuration validation. A fresh boot and health read-back are implementation tasks. [Local setup](MAINTAINING.md#local-docker-compose) · [Compose overlays](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/) · [Service profiles](https://docs.docker.com/compose/how-tos/profiles/)
- Run the hub and spokes as independent Compose projects with distinct origins, project names, ports, databases, issuers, and vault or registry custody where enabled. Use distinct local hostnames for host-only web session cookies and callback checks. Use real local services for lifecycle evidence. Replay provider consent and faults through the existing test adapter seams. If a workflow needs a provider action to start, stop, or inspect local workloads, first exercise the retained seam against running Compose workloads and add the smallest scoped test adapter needed. Keep local deployment tooling in the rehearsal boundary and keep Docker host control outside the web, API, and worker containers.
- Use Platfolio itself and the approved Starter Web, Starter Worker, and Shared Identity workloads where a real deployment is needed. Keep imported application Compose unchanged. Platfolio deployment settings, resolved provider plans, and image pins have separate ownership. [Test targets](../AGENTS.md#testing-happens-on-real-projects-d49) · [Retained hosting foundation](architecture.md#preserve-and-reuse-the-hosting-foundation)

### Staging and evidence

- Staging uses the same root `compose.yaml` with immutable CI-built images. The shared hosting package compiles that definition into the Railway deployment plan used by hub CI. Development-only ports, local databases and rehearsal profiles come from the local overlay. [Hub deployment plan](../packages/deployments/src/hosting/railway-hub-plan.ts) · [Hub CI deployment](../.github/workflows/integration.yml)
- Finish each slice locally. Run relevant acceptance and integration tests first, then `pnpm run verify` on the exact integration candidate. Existing API checks cover retained machine ingress. Add product checks against the matched sitemap, HTTP specification, and MCP bindings as the new surface is wired. Test the normal path and first actionable blocker together. Use direct identity, registry, webhook, and provider protocol tests when those boundaries are involved.
- Group hosted acceptance at the checkpoints below. Use the existing staging hub and approved spoke and app targets. Confirm inventory, exact app pins, artifact digests, and provider scope before changes. Reuse authorized targets and use the smallest applicable deployment set. Keep any existing Starter Web `0.1.0` pin. Exercise newer OCI releases on a separate approved install when needed. Record backups and review recovery for any stateful operation. [Hosted verification costs](MAINTAINING.md#hosted-verification-costs)
- Merge reviewed candidates through the project’s staging process. Use **Development**, **Integration**, and **Image** evidence for the candidate. Record the exact commit and `release-candidate-<attempt>` artifact before checking the staging hub, spoke, and workloads. Verify DNS, TLS, correct issuer, service health, and relevant workflows through the actual UI. Obtain the applicable approval before creating test resources, interrupting hosted services, or changing billing access. Sandbox mode applies to all Stripe acceptance. [Branching and gating](MAINTAINING.md#branching-and-gating) · [Hub deploy workflow](MAINTAINING.md#official-hub-and-private-spoke-release)
- Keep local, CI, and hosted observations distinct. Record any staged check awaiting an account, connection, fixture, or approval as pending in the checklist. Continue work that does not depend on it. A local simulation can prove application state handling and rejection behavior. The staging run proves live provider interactions and read-back. Production hub promotion, live payments, a tag, and production resource changes require separate work and approval.

### Repeat for each slice

1. Use the design index to name the actor, scope, entry point, normal outcome, and first blocker. Record the relevant routes, operations and tools, reused code and mockups, and current primary technical sources. Resolve contract discrepancies in the same change as implementation and validate the matched interfaces under the [staging review policy](../design/sitemap.yaml#L4).
2. Write the acceptance checks and see the expected behavior failure before implementation. Build or reuse the Cordis capability, connect the applicable Astro/React, Hono, and MCP surfaces, and add unit and integration tests in their owning packages for behavior, schema, permissions, durable retry, and adapter boundaries.
3. Run the task through its real entry in local Compose. Use Playwright against the assembled site for UI acceptance. Compare light, dark, and compact screens to the indexed references and check keyboard and focus behavior, continuations, denials, and evidence of completion. Test HTTP and MCP against their actual listening endpoints, with the authorized identities and expected errors. Exercise concurrent writes, restarts, expired authority, and provider interruptions where the action can encounter them. [Playwright web server](https://playwright.dev/docs/test-webserver) · [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
4. Record the commit, environment, checks, evidence, and pending work in the checklist. Integrate and run the assigned staging checkpoint when the local outcomes are ready. Attach results to the affected tasks before declaring the phase complete.

### Fresh database and interface cutover

Use fresh database migrations for the redesign. Define the initial schema for the retained capabilities and the new product contracts, then add migrations as the new product grows. Use today's database only to characterize the retained hosting, delivery, registry, identity, and ecommerce behavior. Replace the historical migration chain and obsolete application contracts and code as their replacements are verified. The completed product has a single set of browser, HTTP, and MCP interfaces and no compatibility adapters for retired clients or installations.

Use disposable local databases or schemas for rebuild and reset tests. A hosted reset or database replacement needs an identified target, isolation from production, and the applicable owner approval. Record the existing pins and provider resources before scheduling that cutover. Exercise startup from empty state and restart, rollback, and recovery within the new baseline.

## Order and hosted checkpoints

| Phase | Depends on | Staging acceptance |
| --- | --- | --- |
| P0 · Baseline and local rehearsal | Design baseline | Read back current CI, targets, role setup, and pins. |
| P1 · First working slice and discovery | P0 | With P2. |
| P2 · Accounts, teams, and sign-in | P1 | Public site, identity, scoped handoffs, and team access. |
| P3 · Workspace launch and connections | P2 | With P4. |
| P4 · App launch, CI, and release artifacts | P3 | Real staging spoke setup, enrollment, and representative exact-pin deployment. |
| P5 · Daily operations and recovery | P4 | With P6. |
| P6 · Shared services and application identity | P5 | Provider observations, connectivity, role verification, and recovery. |
| P7 · Marketplace publishing and delivery | P4 | With P9. |
| P8 · Agent access and support | P2, P4, P5 for operation evidence | With P9. |
| P9 · Proposals, voting, and delivery | P7, P8 | Publishing, real support worker, voting, and verified delivery. |
| P10 · Commerce and paid credits | P7, P9 | Paid pilot, first-party credits, and seller settlement in Stripe sandbox. |
| P11 · Integrated release rehearsal | All earlier phases | End-to-end staging acceptance on the reviewed candidate. |

## P0 · Baseline and local rehearsal

| Task | Work and completion evidence |
| --- | --- |
| P0.1 | Confirm the staging base, approved contract revision, current test and deploy gates, and supportable Compose features. Inventory each retained machine ingress and its callers, especially signed provider callbacks, registry access, Keycloak handoffs, and workers. Record current UI and runtime gaps separately from the design. |
| P0.2 | Boot and inspect the retained stack from a clean data set and from preserved test state. Record configuration validation, service health, local account seed and mail capture, restart and persistence behavior. Document the role/profile setup, fixture reset scope, and health probes. |
| P0.3 | Establish the hub/spoke rehearsal, seeded role identities, and approved application fixtures. Define locally controlled provider replies and faults, fixed artifact versions, a documented data-reset boundary, and how to prove a local deployment exists. Verify that a wrong installation or role cannot use another installation’s data. |
| P0.4 | Record the existing staging hub, designated spoke or approved target, relevant provider accounts, and any retained release pins. Capture staging CI and endpoint read-back plus the expected rollback point. Track gaps without creating a project for this inventory. |

**Gate.** A fresh workspace can reproduce the starting stack. Every assumed staging target and prerequisite has evidence or is marked pending. [Local setup](MAINTAINING.md#local-docker-compose) · [Retained machine ingress](architecture.md#runtime-and-repository-layout)

## P1 · First working slice and discovery

| Task | Work and completion evidence |
| --- | --- |
| P1.1 | Establish the `apps/web`, `apps/api`, and `apps/mcp` composition from the approved architecture. Mount Hono and MCP in one backend process over one Cordis graph. Establish new database migrations and reuse existing providers, capability contracts and validation tooling. Exercise migrations from empty state, health and clean startup/shutdown through Compose, and verify the replacement native ingress against the callers it serves. |
| P1.2 | Add product route/operation/tool inventory checks, package interface ownership, schema validation, and the typed browser SDK. Prove a deliberately mismatched route, operation, tool binding or role is detected. Keep auth and policy in the shared operation boundary. |
| P1.3 | Build the shared shells, tokens, responsive primitives and common status/form/record components as the first public pages need them. Deliver the public home, private-workspace introduction, marketplace filters and listing/changelog/release detail, help and 404. Verify the signed-in route handoff as the session baseline becomes available. |
| P1.4 | Prove catalog discovery end to end. Start at the UI, read the corresponding REST operation and the grant-filtered MCP read with a scoped rehearsal grant, and compare the same listing and exact release. Verify unreadable resource, unavailable release, and cross-audience credential denial. |

**Gate.** A real read travels through all applicable gateways over one capability. UI uses the shared components and preserves exact release scope. [Discovery workflows](../design/history.md#1-discover-platfolio-and-get-access) · [Runtime rules](ui-architecture.md#runtime-rules)

## P2 · Accounts, teams, and sign-in

| Task | Work and completion evidence |
| --- | --- |
| P2.1 | Implement request-scoped sessions and authorized continuation with Keycloak. Reconcile approved session custody and issuer policy against current implementation. Exercise already-signed-in, expiry, sign-out, separate-browser verification, and scoped OAuth returns. Cover hub registration, owner first sign-in, permitted spoke sign-in options, and recovery, including compact validation and expired-link states. |
| P2.2 | Implement dashboard and workspace switching, team overview, invitation/role flows, and team settings. Preserve intended action across create, accept and switch. Reject outside-team records and concurrent last-owner changes. Verify invitation replacement is atomic and delivery failure keeps the replacement recoverable. |
| P2.3 | Implement account profile, optional avatar, verification of primary and secondary addresses, primary change, password recovery, and appearance. Build public team and person profile projections and privacy controls, with public follows and activity filled in as their owning slices deliver data. Confirm private fields are excluded. |
| P2.4 | Run the P1/P2 staging checkpoint on the existing hub. Verify matching build, issuer, HTTPS, public routes, registration and recovery mail, dashboard and team access, callback continuity, and compact recovery. Exercise spoke local sign-in where the authorized target is available. |

**Gate.** Users reach the intended team and action through the UI with the correct identity and role. Browser, API, and MCP grant checks stay consistent. [Keycloak views](../design/history.md#sign-in-and-keycloak) · [Manage accounts and people](../design/history.md#46-manage-people-and-account-settings)

## P3 · Workspace launch and connections

| Task | Work and completion evidence |
| --- | --- |
| P3.1 | Launch or resume an image-only pinned private Platfolio workspace from a hub team’s Overview. Verify one production environment, consistent scoped launch ID, provider handoff, DNS instructions and independent DNS/TLS/endpoint checks. Review update against the original target and exact new package. Preserve existing hosted-app pins. |
| P3.2 | Deliver first-owner setup, SMTP administration, OpenBao initialization and locally owned auto-unseal/recovery, and optional marketplace enrollment. Rehearse startup and restart. Confirm credentials stay in their designated installation and that a partially completed handoff resumes the same record. |
| P3.3 | Deliver the integration catalog and detail, per-role connections, reuse, reconnect and reviewed disconnection. Cover Railway, GitHub, marketplace, and the shared registry entry. Show scope and affected apps or actions, restore interrupted navigation, and verify revocation or continued operation as the contract requires. |

**Gate.** A supportable local hub launch reaches a usable independent spoke. Provider setup is reusable and changes have clear impacts and verifiable outcomes. [Workspace setup](../design/history.md#2-create-and-prepare-a-private-workspace) · [Hub and spoke roles](architecture.md#hub-and-spoke-roles)

## P4 · App launch, CI, and release artifacts

| Task | Work and completion evidence |
| --- | --- |
| P4.1 | Deliver all deployment starts. A starter makes an editable project with its configured repository and CI handoff. Compose imports preserve the source and pair detected services with separate hosting settings. Shared services and hosted apps use scoped acquisition receipts and exact release artifacts. Reject unsupported requirements with an actionable reason. |
| P4.2 | Connect or reuse the included or approved external OCI registry. Verify private CI pushes, scoped keys, upstream and retained pulls, rotation/revocation, immutable receipts, and cold pulls. Separate local-only builds and credentials from approved published releases. Verify interrupted transfers resume the same digest. |
| P4.3 | Implement environment configuration and deployment review, CI validation, worker apply and operation read-back. Exercise boot, failed build and retry, exact current-pin redeploy, staging a candidate, and promoting the already verified images to the app’s production environment. Check the reported pin and actual health or worker readiness. |
| P4.4 | Run the P3/P4 staging checkpoint. Verify the pinned spoke setup and enrollment, provider consent return, CI and registry delivery, and an exact-release deployment through the UI on approved targets. Compare provider, registry, app and Platfolio evidence. Preserve the original deployed Starter Web pin if present. |

**Gate.** All three platform variants reach an authorized outcome. Build, acquired release, verification, and app runtime are separate observations. [App launch](../design/history.md#3-choose-a-platform-and-get-an-app-running) · [Build and artifacts](../design/history.md#6-build-retain-artifacts-and-ship-changes)

For P4.4, restore the approved first-party Starter Web OCI 0.1.1 publication from its original staging registry digest and pinned recipe. Verify both before committing the listing and release records together. Exercise the product catalog, acquisition and deployment through the existing spoke. Keep self-service publishing, visibility management, and coverage in P7.

## P5 · Daily operations and recovery

| Task | Work and completion evidence |
| --- | --- |
| P5.1 | Complete dashboard and app/environment overviews, deployment and activity history, cross-environment filters, and scoped search and direct links. Show health, desired versus applied pins, first blockers, and authorized next actions. Verify filters and selected scope survive a full navigation and return. |
| P5.2 | Deliver variables, secrets, app-specific settings, app and workspace custom domains, and notifications. Verify secret delivery without read-back of values, action-specific verification, independent DNS phases, and notification rules including verified recipients, digests, critical inbox/dashboard states, and public follows. Show an actionable email warning when a chosen address loses verification. |
| P5.3 | Deliver lifecycle, backup policy, continuous checkpoints, restore, rollback, retained storage, handover and removal. Rehearse compatible image rollback, data restore and independent spoke recovery with hub unavailable, retained stop/resume, registry-first handover with named recipient verification, and removal blocked by dependants. Verify selected provider resources and known app data for each supported outcome. |

**Gate.** An operator can diagnose, fix, recover, or exit from the selected environment while preserving approved pins and data. [Operate](../design/history.md#4-operate-a-portfolio-day-to-day) · [Recover, move, or leave](../design/history.md#7-recover-move-or-leave)

## P6 · Shared services and application identity

| Task | Work and completion evidence |
| --- | --- |
| P6.1 | Publish and discover a shared-service contract, request scoped cross-spoke access, approve from the provider, and resume the consumer. Verify network reachability, credential placement, issued client and app result independently. Exercise replacement with a verified successor, revoke the prior grant, and block retirement when required dependants remain. |
| P6.2 | Deliver optional spoke hub sign-in, automatic Keycloak client registration, linking and unlinking. Deliver app-scoped invitations, verified opt-in public registration, and app-role revocation in the intended environment. Verify a hub account alone grants no spoke access, local owner sign-in survives hub loss, and app enrollment grants only the scoped app role. |
| P6.3 | Run the P5/P6 staging checkpoint with the approved spoke and apps. Verify provider connectivity and OpenBao placement, app sign-in and revocation, notification delivery, and scoped domain or settings read-back. Rehearse recovery on the authorized target with known data and artifacts, including the hub-unavailable case and restoration of service access after the run. |

**Gate.** Role and credential boundaries survive cross-project operations and hub interruption. [Shared services and identity](../design/history.md#5-connect-apps-into-a-larger-system) · [App-owned identity](../design/history.md#app-user-identity)

### Private platform production pilot

Verify the full CI/CD path on the production hub first. Complete the
[hosting extensibility gate](#hosting-extensibility-before-production) on staging
before launching the production spoke and deploying the company platform.

For the hub-only verification, start the timer when the exact release candidate
lands on remote `staging`. Record the staging deploy, promotion, Production
checks, stable tag, DNS wait, and Release result. Finish when Release verifies
the tagged hub over HTTPS in the existing Railway production environment.
Track approval and DNS wait separately from workflow runtime. Existing spoke
and application acceptance checks stay in the hosting pilot.

The maintainer approved preparing a limited 0.10.0 production pilot for self-contained platform hosting while Phase 6 hosted acceptance continues on staging. The limited pilot starts with the production hub and Fractal Synapse private workspace. Keep Stripe off and checkout paused. Shared Identity replacement and stateful app recovery remain Phase 6 staging checks. Marketplace publishing, commerce, and support follow their existing plan phases.

Fractal Synapse plans to deploy its company website and governance portal through the production workspace using the source repository, original Compose file, and workspace registry. Verify the website’s hosting mappings and its governance service connection before routing traffic. Rehearse on approved staging workloads and use production Platfolio for the company workload's first hosted deployment.

1. **Verify the production candidate in staging.** Require the exact hub rollout, gateway checks, and the approved hosting acceptance evidence. Record Railway settings and secret placement, DNS and HTTPS, and the exact deploy and redeploy on approved workloads. Continue separate Phase 6 checks for identity and access boundaries, online and offline application recovery, and notifications. Record each open check without marking Phase 6 complete. [Staging checklist](checklist.md#p63-staging-checkpoint)
2. **Rehearse the platform-only release.** Select the exact staging candidate and immutable images. Inventory the production hub, database, and any existing spoke before changes. Verify the upgrade and recovery path on an isolated, representative copy, including backups, migrations, retained pins, and the previous working images. Check production Stripe-off configuration. Follow the normal approval, protected `main`, and stable-tag gates for that exact release. [Release policy](MAINTAINING.md#release-policy)
3. **Deploy and verify through production Platfolio.** Verify the production hub's commit, TLS, issuer, and health. Verify the hub Vault is initialized and unsealed before onboarding the spoke. Launch or update the authorized Fractal Synapse spoke from the pinned package and confirm local owner sign-in and Vault readiness. Import the original Compose definition, map provider settings, and deploy images from the spoke's registry. Verify the website endpoint and the governance portal's access, storage, and recovery before routing real traffic. Record the exact app and Platfolio release pins and rehearse their subsequent updates as separate operations. [Official hub and spoke release](MAINTAINING.md#official-hub-and-private-spoke-release)

Recover the `0.10.0` hub with its matching immutable images and database backup. Keep the hub Vault's Raft snapshot and original unseal shares under operator custody. Verify a scoped read after restore and after a restart. The prior `0.9.0` release requires its own matching data. Its migration runner can accept version numbers from the new baseline without validating the actual migration names. Treat image identity and database compatibility as separate checks when recovering production. [Local recovery and migration evidence](checklist.md#private-platform-production-pilot)

**Pilot gate.** Fractal Synapse can deploy, inspect, update, and recover its own platform through the production spoke. The remaining implementation phases and the full integrated release rehearsal remain required for the complete platform. [Pilot checklist](checklist.md#private-platform-production-pilot)

#### Hosting extensibility before production

Proposed implementation sequence. A 9/10 result means a maintainer can add a supported service through one declaration, add a hosting capability at its owning seam, or register a conforming provider without changing the shared planner, reconciler, or gateway workflow. CI supplies a protected hub target and release. The hub launcher supplies an owner-approved spoke target and release. Both run the same installation lifecycle.

Keep `compose.yaml` and `compose.dev.yaml` standard Docker Compose. Move the first-party hosting settings out of the top-level and service-level `x-platfolio` blocks and `x-platfolio-installation`. Keep the checked-in settings in `.platfolio/hosting.yaml`. The hub CI job and spoke installer supply that file and the selected role and environment to the shared hosting configuration schema and plan compiler. Update the topology and environment inventory checks to read the new source. Preserve the current local Compose startup and exact replay of previously approved installer artifacts.

| Task | Work and completion evidence |
| --- | --- |
| HE.1 · Declare each service once | Take container definitions, image sources, dependencies and mounts from Compose. Key hosting mappings by Compose service name and use the external file for profile inclusion, public exposure, managed resources, hosted readiness overrides and update policy. Compile one plan per approved environment. Derive image requirements, installer projection, update selection, and readiness checks from that plan. Keep physical names and adoption of existing resource IDs in the provider adapter. A local test adds an existing pinned workload through the two source files and verifies its inclusion in the selected profile without editing another service list. Verify current recipe replay and equivalent hub and spoke plans against the staging baseline before removing superseded lists. |
| HE.1a · Import maintainer hosting defaults | Accept the optional same-format `.platfolio/hosting.yaml` alongside an imported Compose project. Read repository inputs at the same resolved tag and support an explicit repository-relative selection for monorepos. Let operators attach the file separately with a direct Compose upload. Use the shared parser and planner from HE.1. Prepopulate the existing settings, show their source and the effective values at review, and preserve workspace overrides across source updates. Save the exact source, config and effective settings with the reviewed plan. Cover repository import, direct upload, missing or invalid files, override precedence, review invalidation and secret isolation in local browser, live API and MCP acceptance. [Draft import contract](../design/history.md#proposed-maintainer-hosting-defaults) |
| HE.2 · Put provider selection at the composition boundary | Evolve the existing installation provider and reconciliation contracts where they lack required operations. Route CI and the hub launcher through the same registered Cordis capability. Keep Railway templates, provider IDs, API calls, and OAuth and token exchange in the Railway integration. Select the app hosting adapter by the authorized connection and its supported operations. Use the same target binding, checkpoints, and verification for placement, retry and update. Preserve separate approval scopes for app environments and whole workspaces. Boot both entry points with a stateful local provider that places services differently from Railway. Run the same conformance cases against both providers for placement, updates, domains, retained storage, and scoped removal. Verify that incompatible providers, unsupported operations, and wrong targets fail before a write. |
| HE.3 · Prove the extension is local | Use the existing managed PostgreSQL runtime as the conformance example. Trace the declared database and its dependent connection references through validation, the provider, and browser, REST, and MCP plan inspection. Exercise both providers with the same schema and route bindings, with secret values staying in the adapter or installation Vault. An adapter without this runtime reports a clear blocker before approval. Keep capability schemas and package specs in sync, with explicit contract versions and startup validation. Document the actual files touched by the service, capability, and provider exercises. |
| HE.4 · Verify the exact candidate on staging | Run the repository gate, scoped package conformance and assembled Compose checks. Exercise the launch and update workflows in Playwright and check plan, progress, retry, and readback through live test API and MCP sessions. Update the existing staging hub through CI. Launch one approved Platfolio staging spoke through the hub, finish setup and first sign-in, then update it in place. Verify pinned images, the Site-to-API data path, health, Keycloak, Vault, registry access, custom addresses, and stable service and volume IDs across the update. Test interrupted writes and sibling-environment isolation locally and confirm the hosted inventory before and after the run. Account for the rehearsal's resources and close the checklist with evidence. |

For interrupted placement, prove recovery after the provider accepts the request but the response is lost. Retry observes the original project and workload placements. A reapply with an unchanged plan performs no duplicate placement or redeploy. Existing approved recipes remain resumable against their original digests. Replacing storage, renaming an installed service, or removing an installed workload requires an explicit reviewed change. Verify existing pins, domains, and credential references after adoption and update.

Use the stateful local provider to prove the seam before committing to another commercial host. The supported rollout provider remains Railway. Keep trusted extension registration in Cordis and use the existing out-of-process trust boundary for tenant-authored capabilities. If this work requires a change to the locked browser, HTTP, or MCP contract, record it for exact review before implementing the affected behavior. [Cordis seams](../design/reference/10-cordis-kernel-and-extension-seams.md) · [Installation architecture](architecture.md#installation-template-plan-and-reconciliation) · [Compose profiles](https://docs.docker.com/compose/how-tos/profiles/) · [Railway service and environment operations](https://docs.railway.com/integrations/api/manage-services)

[Extensibility checklist](checklist.md#hosting-extensibility-before-production) · [Spoke launch workflow](../design/history.md#21-launch-or-resume-a-spoke-from-the-hub) · [Compose import](../design/history.md#32-bring-an-existing-compose-project) · [First app verification](../design/history.md#34-review-deploy-and-verify-the-first-environment) · [Release rehearsal](../design/history.md#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

## P7 · Marketplace publishing and delivery

| Task | Work and completion evidence |
| --- | --- |
| P7.1 | Implement spoke publisher listing, release draft, artifact review and hub publication. Verify source starters carry approved source and CI material and OCI releases carry approved recipe and digests. Check preview and exact pin, then confirm an unpublished private build and its source access remain private. |
| P7.2 | Deliver listing visibility, release notes, buyer coverage grants, acquisition and delivery evidence on both sides. Verify free acquisition, public upstream, approved private upstream, and retained offline delivery. Show how withdrawal and ended coverage affect future access while receipts and pins stay valid in the documented cases. |

**Gate.** Platfolio and the approved projects prove the publishing path. Onboard TreeDX through the same workflow as the first planned external catalog offering when its reviewed release is available. Keep its scheduling and external setup distinct from proving the Platfolio workflow. [Publish and access workflows](../design/history.md#8-publish-platforms-and-manage-marketplace-access)

### Organization-backed starter repositories

Reuse the team-owned GitHub connection and verified installation. Bind repository creation to the provider's numeric organization and installation IDs. Request GitHub's repository creation permission for an organization connection. Keep existing personal accounts and selected-repository imports available. Additional permission on an existing GitHub App requires its organization owner's approval.

Add repository name and visibility to the starter form. Default to private and display the mapped organization in the form and review. Review the acquired source pin, Compose and workflow materials before writes. During apply, verify the current GitHub installation, create the empty repository under the reviewed organization, and issue a short-lived source-writing token for that exact numeric repository ID. Reuse the starter seed and read-back. Recover an interrupted create only from the matching provider record for the saved review. Return collisions and scoped grant or policy failures with a path back to the existing review.

[Workflow](../design/workflows.md#start-a-new-source-project-from-a-starter-template) · [Acceptance](checklist.md#organization-backed-starter-repositories) · [GitHub repository creation permission](https://github.blog/changelog/2026-10-13-github-app-improvements-for-least-privilege-and-management/)

## P8 · Agent access and support

| Task | Work and completion evidence |
| --- | --- |
| P8.1 | Deliver Agent access, OAuth grants and audience-specific API key fallback, discovery and exact approved execution. Walk an MCP-initiated redeploy through owner approval in the UI, execution, and verified evidence on the same pin. Reject expired or revoked grants, wrong audience and scope, changed plans, and actions reserved to the browser. |
| P8.2 | Deliver the shared feedback iframe and host dock in Platfolio first, then in approved Starter Web. Verify desktop and compact host preservation, feedback types, metadata, file attachments, redacted screenshot preview, private tracker, status and replies. Test same-site use, authorized embed origin, and capture or upload failure. |
| P8.3 | Connect the opted-in spoke Cordis agent runner to Codex App Server through device authorization and private, scoped tools. Verify durable runs, restart and retry, concurrency, standards and template drafts, clarifications, and clustering into one candidate issue and proposal for review. Exercise the reviewed severity and age order with verified credit boosts, fallback when the hub is unavailable, and local prioritization with voting disabled. Keep original reports and source access scoped to their spoke. |

**Gate.** The same operation is visible and auditable to browser and authorized agents, and a project can process private feedback with or without the opted-in worker. [Agent delegation](../design/history.md#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [Feedback and support](../design/history.md#support-and-feedback)

## P9 · Proposals, voting, and delivery

| Task | Work and completion evidence |
| --- | --- |
| P9.1 | Publish reviewed public proposal documents to the hub and project scoped votes and rankings back to the spoke. Verify the 100-credit team allowance with payments off, a paged proposal workspace for a mature project, persistent shortlists, reviewed public revisions, atomic team ballot changes, and feedback reservation use, conversion, return, expiry, and merge. Exercise stale writes and replay. |
| P9.2 | Implement spoke technical review, issue and PR links, candidate and release tracking, and implementation and delivery notifications. Show the public progress next to the reviewed Markdown, and link each public result to its authorized release. Prove that private report data stays private. |
| P9.3 | Run the P7–P9 staging checkpoint. Publish from the authorized spoke, verify the paid paths are still gated at this checkpoint, submit and track a synthetic report, run the opted-in real worker, and verify review, ranking, PR/release and delivery evidence. Prove the same workflow with the approved Starter Web iframe. |

**Gate.** A report traces from private intake through justified public proposal and verified release or local resolution. Paid credit capacity is verified in P10. [Feedback and development workflows](../design/history.md#9-give-feedback-and-guide-development)

## P10 · Commerce and paid credits

| Task | Work and completion evidence |
| --- | --- |
| P10.1 | Prove the first-party paid release pilot locally with the supported Stripe sandbox setup. Verify quoted offer terms, order state, signed webhook read-back, idempotent fulfillment, buyer/team/spoke scope and exact receipt, and recovery with retained artifacts. Exercise expiry, refund before and after delivery, failed payment, and retry. Keep free acquisitions working with checkout disabled. |
| P10.2 | Add the one-time and renewing coverage paths and first-party development subscriptions. Verify quantity-priced development top-ups, period-end cancellation, failed invoice recovery, paid-through status, and one paid grant per verified invoice using the sandbox clock and provider evidence. Spend the resulting credits through the UI without editing the ledger. Check refund/expiry, opt-in contributor visibility, four fixed project tiers by trailing 12-month net paid credits, and private exact totals. |
| P10.3 | Complete Stripe Connect sandbox onboarding, restricted seller states, connected checkout, service fulfillment, fees, payouts, refunds/disputes and seller separation. Prove signed event verification, duplicate/out-of-order retries and exact-account read-back on the appropriate endpoints. Use reviewed plans for consequential actions. |
| P10.4 | Run all three commerce milestones on staging with sandbox-only credentials and event destinations. Spend credits from a confirmed staging sandbox invoice through the UI using its test clock where needed. Record selected sandbox, buyer and seller scope, provider-confirmed records, receipts and immutable pins, replay outcomes and all still-gated live operations. |

**Gate.** Payment, acquisition, access, credits and seller settlement reconcile to their own verified records. Sandbox acceptance does not activate live payments. [Orders and seller workflows](../design/history.md#8-publish-platforms-and-manage-marketplace-access) · [Local Stripe setup](MAINTAINING.md#stripe-checkout-on-a-local-hub) · [Production commerce gate](../design/reference/24-production-commerce-rollout.md)

### Subscription behavior revision

Record the revised first-payment and release-retention rules before implementation.
The first paid priority-credit invoice funds the open UTC month as soon as verified.
Keep the $0.50 unit price and existing UTC renewal boundary. Review the immediate
charge, credit expiry, and next renewal independently. An expired quote needs a
fresh review and a late payment stays with its original invoice for reconciliation.

Platform subscriptions provide ongoing coverage for eligible acquisitions. Cancellation,
failed renewal and expiry preserve prior exact acquisitions, receipt and deployment history,
and the ability to run or restore an acquired version from retained artifacts. Verify renewal,
expiry, recovery with the hub unavailable, and denial of a new covered acquisition as separate
outcomes. Existing one-time purchases remain on their original terms.

Update the matched contracts and generated declarations with the implementation, then
verify the new behavior on the existing staging targets and sandbox. Preserve prior
acceptance as evidence for the deployed behavior. [Subscription design](../design/reference/24-production-commerce-rollout.md#subscription-design) · [Acceptance](checklist.md#subscription-behavior-acceptance)

### Team priority credits migration

**Approved for staging implementation under #288.** The candidate covers P8.2–P9.3 and all of P10. Implement proposals, priorities, development subscriptions, billing reviews and maintainer support in the existing Platfolio web app. Preserve its shared navigation, identity, forms, reviews and route continuations. Keep two standalone integration surfaces, the opt-in support worker and the feedback iframe. Manage the worker in the existing project Support section. Use the same iframe in Platfolio's dock and in approved hosted apps. [Review record](../design/history.md#proposed-team-priority-credits-and-support)

The candidate includes the free ballot, proposal tracker, immutable editions, private report credit
handoff and invoice-backed settlement and reversal. Native Support includes feedback and scoped
attachments, private drafts, technical review, and the worker account and configuration. The host
dock prepares a locally redacted capture when the browser verifies the requested tab and viewport.
The Starter Web companion uses the same iframe and hub consent route. Local Chromium and the
approved staging deployment verified exact-state capture, redaction, and private attachment
read-back. The hosted run also verified interrupted upload recovery and local resolution.
[Starter Web adapter](https://github.com/fractalsynapse/platfolio-starter-web/pull/7) · [Hosted evidence](checklist.md#hosted-feedback-and-commerce-evidence)

Contributor recognition requires team-owner consent and uses net confirmed paid units.

The native hub exposes first-party release access and one-time and monthly coverage, development
invoices and quantity changes, and verified receipt and credit status. Connected seller offers,
service fulfillment, refunds and disconnection use scoped owner review. Migrations 089–093 add
contributor and attachment records, distinguish exact release access from maintenance, and retain
canonical monthly coverage invoices and receipts. Approved host origins can be narrowed from the
spoke. The designated staging team's verified Stripe clock selects the funding period for the
budget, ballot, subscription and support reservations. Report timestamps and approval deadlines
use wall time. [Local evidence](checklist.md#team-priority-credits-acceptance) · [Staging clock and worker](https://github.com/fractalsynapse/platfolio/pull/698#hosted-staging-acceptance)

| Step | Planned work | Acceptance evidence |
| --- | --- | --- |
| TC.0 · Review | Use the reviewed route screens with Sitemap `0.1.41`, OpenAPI `0.1.67`, and MCP `0.1.52`. Admit teams by reviewed enrollment for staging. Grant 100 free units per team, enabled project and UTC month. Price paid units at $0.50 with a range of 1–1,000. Zero ends renewal at period end. Advance support by one minute per verified credit, up to 100 minutes. Apply late payments to original-period reconciliation, and partial refunds to the original invoice using the agreed reversal order. | Record the maintainer’s exact revision and the agreed policy. Validate cross-contract routes, roles, tools and schemas, including the removal of personal credit writes. |
| TC.1 · Migrate team budgets | Add forward-only budget grants, source attribution, team shortlists and immutable reviewed public proposal editions to the shipped support and marketplace baseline. Keep report, proposal, order, invoice and actor references. Seed published history from verified editions; an older proposal with only one known public document starts with that baseline. Switch at a UTC month boundary after the last personal cycle; preserve its historical votes and reservations without transferring them to teams. Preserve legacy invoice terms and open period evidence. | On empty and representative existing PostgreSQL schemas verify startup, migration restart, stable IDs, old paid invoice replay, one free grant for a team/project/month, and concurrent first use. Verify exactly one competing write succeeds when two writes spend the same balance. Prove rollback before activation and safe forward reconciliation after provider writes. |
| TC.2 · Free ballot and support allocation | Bind active-team entry, team creation and switching, filtered and paged discovery, persistent shortlist, compact allocation comparison, public revision reads, and atomic save. Reuse the catalog filters, collection/detail layout and shared review pattern. Bind reporter handoff, hub review and private tracker to the same ledger. Confirm reporter and owner scope and retain only an opaque report reference on the hub. | With Stripe off, run a year-plus project with hundreds of proposals, multiple topics and states, and reviewed editions. Restore filtering, page and draft when returning from a detail. Show zero-credit interest surviving rollover, scope isolation between two owned teams, rank and totals beside allocations, and a funded shortlist removal returning direct credits only. Verify stale review, wrong team/project/installation, reporter denial, merge, single conversion, and REST/MCP public tally and edition parity. |
| TC.2 · Proposal tracking and shortlist disclosure | Add the project Proposals view under the team shell with Active and Delivered sub-tabs. Reuse the public listing and detail operations with the project in the path. Verify membership before rendering the team shell and keep its navigation on detail. Use the same delivery groups on the global public tracker. Collapse shortlist rows independently of the budget, browser and draft. | Confirm Active contains only accepted, implementing or staging work and Delivered requires verified publication. Verify team navigation on direct links, both tabs and details, return to the same filters and page, and preserved allocations across section switches. Deny non-members and mismatched project details. Check filtering, empty results, cursor isolation and REST/MCP parity. Omitted delivery group preserves the public list. Confirm keyboard and compact navigation and lossless collapse with unsaved allocations. |
| TC.2 · Dock and evidence | Host the complete site and feedback iframe in independent regions. Preserve the site instance and capture viewport before focus changes. Validate the host adapter using Platfolio and the approved Starter Web project. Review the adapter and redaction coverage per supported browser. Reuse reporter-scoped attachment staging for selected files and flattened preview-approved screenshots. Reuse staged attachment IDs on submission retry. | With an open dialog and popover over a scrolled page and unsaved form, compare host state before and after opening, changing dock tabs, choosing files and closing the dock. Compare the redacted output to the original viewport outside the masks. Verify no original image bytes reach the frame or network. Exercise discard, full-size review, split resizing, multiple files, failed upload, retry, removal, scope denial, and text-only fallback when capture is unavailable. |
| TC.3 · Priority queue and delivery | Wire the severity-first support scheduler and reservation outcome to the existing spoke queue, worker tools and maintainer review. Record ranking evidence on the decision. Publish only approved progress and verified release evidence. | Replay support off, unauthorized worker, unavailable hub, multiple claimants, worker restart and a response racing refund. Show the boosted case ahead of comparable work, critical and older work still serviceable, and a single report tracing through response, counted vote, issue, PR, exact release and notification. Repeat the embed journey in approved Starter Web at P9.3. |
| TC.4 · Paid quantity and reversal | Use a reviewed recurring $0.50 USD unit price. Fund the current UTC credit month on the first verified payment and use the next eligible invoice for renewal quantity changes. Keep original bindings for historical and still-open fixed bundles until owner-approved conversion. Reverse refunded units by invoice source and leave the free grant intact. | In the sandbox, buy 50 units for $25 mid-month and use the resulting 150-credit allowance in the same month. Verify the quote and invoice against the exact period, replay safely, and confirm renewal, late payment, and refund behavior. [Subscription acceptance](checklist.md#subscription-behavior-acceptance) |
| TC.5 · Integrated staging | Run the repository gate and reviewed browser and gateway checks in fresh and restarted Compose. Stage the free journey with payments gated, then use the existing approved targets and dedicated Stripe sandbox for the paid journey. | Record candidate commit, project/installation scope, used grant, masked invoice and event evidence, and the path through delivery or local resolution. Record the applicable staged inventory and cleanup. Confirm production payment mode remains off pending separate approval. |

#### Hosted acceptance and paths to promotion

Staging accepted the scoped Starter Web feedback and file-upload journey, free and paid release
acquisition, the $25 development invoice for 50 paid credits, and the worker's private response
and single settlement of 12 invoice-funded credits. The worker remains connected with the
rehearsal rule paused. The Staging Integration run records the exact commit and image pins.
[Hosted acceptance checklist](checklist.md#hosted-feedback-and-commerce-evidence) · [Staging Integration](https://github.com/fractalsynapse/platfolio/actions/runs/51862934646)

The approved report reached Delivered after Platfolio verified Starter Web’s Railway
deployment in the report’s workspace and matched the published release’s image. P9.3 still
requires hosted notification evidence for an eligible reporter and voter. The account email
preference and the preference used by the proposal notice worker are stored separately.
[Public proposal](https://preview.platfolio.dev/proposals/8abec1e1-0a12-4cb5-9756-d23d107c0fa6)

Both first-party coverage orders passed hosted sandbox Checkout. The one-time refund revoked
coverage and retained its receipt. The monthly test clock verified renewal, failed payment,
recovery of the same invoice, period-end cancellation, and refund reconciliation. Hosted
development billing passed failed-invoice recovery and partial and full refunds. The scoped
Fractal Synapse sandbox offer passed connected checkout, service fulfillment, seller and buyer
separation, fee reconciliation, partial and full refunds, and dispute observation. Staging
checkout is paused. P10.4 still needs the settled automatic payout and its association with
the original sale. P11 still needs integrated acceptance and recovery evidence for the exact
release candidate.
[Staging checks](checklist.md#hosted-feedback-and-commerce-evidence) · [Promotion checklist](checklist.md#feedback-and-commerce-production-promotion)

For a release with payments off, select the exact candidate and reconcile its scope against the
open checks. Record production inventory, backup and restore evidence, and a successful forward
migration on a production-shaped copy with existing pins and receipts intact. Obtain approval
for the exact promotion PR. Pass Production CI on `main` before creating the stable tag and
running Release. Confirm the deployed commit, readiness, issuer, and payment settings. Use the
hosting extensibility gate if the rollout includes production spoke launch and app deployment.
[Release policy](MAINTAINING.md#release-policy) · [Hosting extensibility](checklist.md#hosting-extensibility-before-production)

Keep production Stripe off and checkout paused. An attended first-party live purchase needs
separate approval after provider, seller and operational controls are verified. Public checkout,
subscriptions and Connect each have their own go-live decision.
[Production commerce rollout](../design/reference/24-production-commerce-rollout.md)

## P11 · Integrated release rehearsal

| Task | Work and completion evidence |
| --- | --- |
| P11.1 | Run the design-index walkthroughs end to end on fresh and restarted Compose projects using the new database baseline. Cover visitor, invitee, workspace owner, developer, cross-spoke operator, portfolio operator, offline recovery owner, publisher, and delegated agent. Account for every applicable sitemap route, Keycloak view, OpenAPI operation and MCP tool. Verify permissions, mockup behavior, first blockers, and exact observations. |
| P11.2 | Review accessibility, light/dark and compact behavior, SDK and gateway parity, migration safety, and preserved pins/receipts. Remove superseded paths after confirming every retained caller uses the new seam. Verify the final candidate from an isolated run of `pnpm run verify`, product contract checks, and real Compose builds. |
| P11.3 | Ship the reviewed candidate to staging through the existing CI workflow. Verify exact commit, image digests, migration, hub/spoke readiness, and representative staged UI workflows on the authorized targets. Rehearse rollback or recovery while keeping intended pins. Verify the affected Stripe paths remain sandbox-only. |
| P11.4 | Record the final local and staging evidence, known limits, clean target inventory, and rollback reference. Reconcile checklist outcomes against the coverage map and route-based mockups. Mark the local/staging build complete only after all applicable tasks and hosted checkpoints have evidence. |

**Gate.** The platform works across local Compose and staging for the reviewed scope. The separate production segment of workflow 10.3 remains outside this plan. [Acceptance walkthroughs](../design/history.md#acceptance-walkthroughs) · [Hub release rehearsal](../design/history.md#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

## Workflow coverage

Each workflow below has a primary implementation phase. Where a journey crosses phases, the last gate verifies the full path. Use the index to resolve exact pages and operations.

| Design-index workflows | Primary work |
| --- | --- |
| [1 · Discovery and access](../design/history.md#1-discover-platfolio-and-get-access) | 1.1–1.2 P1, 1.3–1.4 P2 |
| [2 · Private workspace](../design/history.md#2-create-and-prepare-a-private-workspace) | 2.1–2.6 P3, staged at P4 |
| [3 · App launch](../design/history.md#3-choose-a-platform-and-get-an-app-running) | 3.1–3.4 P4 |
| [4 · Daily operations](../design/history.md#4-operate-a-portfolio-day-to-day) | 4.1–4.5 P5, 4.6 P2 |
| [5 · Shared services and identity](../design/history.md#5-connect-apps-into-a-larger-system) | 5.1–5.6 P6 |
| [6 · Builds and artifacts](../design/history.md#6-build-retain-artifacts-and-ship-changes) | 6.1–6.5 P4 |
| [7 · Recovery and handover](../design/history.md#7-recover-move-or-leave) | 7.1–7.6 P5, staged at P6 |
| [8 · Publishing and purchase](../design/history.md#8-publish-platforms-and-manage-marketplace-access) | 8.1–8.3 P7, 8.4–8.6 P10 |
| [9 · Feedback and development](../design/history.md#9-give-feedback-and-guide-development) | 9.1–9.2 P8, 9.3 P10, 9.4–9.5 P9 |
| [10 · Repeat and automate](../design/history.md#10-repeat-and-automate-the-same-work-safely) | 10.1 P5, 10.2 P8, 10.3 local/staging portion P11 |
