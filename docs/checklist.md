# Platfolio implementation checklist

Use this with the [implementation plan](plan.md) and [design index](design-index.md). The task IDs match the plan. Check a box only after the named outcome is observed and its evidence is recorded. A phase with a later staging checkpoint can advance independent local work while hosted verification is pending.

## Resume here

| Item | Current handoff |
| --- | --- |
| Baseline | Staging design baseline `54d8c13` and the approved invitation display field. The local vault recovery contract uses OpenAPI `0.1.2` and sitemap `0.1.1`. |
| Next task | P3.3, complete the spoke GitHub connection and reviewed disconnection, then fresh hub authorization for a disconnected marketplace link. Spoke Railway disconnection and reconnect passed locally. |
| Active branch or PR | `feat/288-private-workspace-launch`, based on staging `a0a9aec` after [PR #419](https://github.com/fractalsynapse/platfolio/pull/419). |
| Latest verified local candidate | `965060a` passed the full repository gate after the spoke Railway return. `9253615` passed focused HTTP, MCP, OAuth, and Compose browser acceptance for reviewed spoke Railway disconnection. |
| Latest verified staging candidate | `a0a9aec` serves both staging origins. The owner browser requested recovery and created the private Fractal Synapse team. |
| Blocked tasks or required approvals | P2 acceptance complete. Use provider consent for the Fractal Synapse spoke once the rebuilt launch UI reaches staging. |
| Current evidence or last failed check | [P2.4 staging evidence](#p24-staging-deployment-preparation) · [P3.1 implementation acceptance](#p31-implementation-acceptance) · [P3.2 implementation acceptance](#p32-implementation-acceptance) · [P3.3 integration evidence](#p33-integration-evidence) |

At the end of each work session, update this table and the relevant checklist lines. Add the exact commit, target and non-secret evidence references. When a check fails or is inapplicable, record why, the next action, and which tasks depend on it. Mark staging acceptance from the staging check rather than from the local result. Refresh affected evidence when the candidate, test data, permission, or target changes.

### Evidence to record

| Check | Minimum evidence |
| --- | --- |
| Design and acceptance | Task, workflow and route IDs, relevant mockups/operations/tools, expected initial failure, and final result. Record the actor, target, outcome, and exercised blocker. |
| Local Compose | Commit, Compose and Engine versions, project roles, selected profiles, fixture or pin, command or test, observed outcome, and restart or retry evidence where relevant. |
| CI | PR and exact commit, run IDs, applicable checks, and immutable image artifact or digests. |
| Staging | Candidate and build read-back, approved target and scope, UI and provider observations, known backup/recovery point when applicable, preserved pins, and cleanup or intentionally retained resources. |
| Blocker or pause | Task ID, what was attempted, last observed state, outstanding prerequisite, and the next safe action. Keep passwords, recovery material and signed links out of records. |

## P0 · Baseline and local rehearsal

[Phase plan](plan.md#p0-baseline-and-local-rehearsal)

- [x] **P0.1** Verify staging base and contract lock, supported Compose setup, existing check commands, and retained machine ingress callers. Record the known gaps between the design and runtime. [Evidence](#p01-baseline-evidence)
- [x] **P0.2** Boot from fresh and preserved Compose data. Verify readiness, local identity and mail, and persistence after restart. Record profiles, probes, and scoped reset procedure. [Evidence](#p02-and-p03-local-evidence)
- [x] **P0.3** Prove isolated hub/spoke projects and scoped fixtures with deterministic provider replies and faults. Record how the rehearsal verifies actual workload state and denies cross-installation access. [Evidence](#p02-and-p03-local-evidence)
- [x] **P0.4** Inventory staging and identify pending target and access facts before provisioning. [Evidence](#p04-staging-evidence)

### P0.1 baseline evidence

- Fetched `origin/staging` at `17acb74df23216321eae628bb912cacf50dbd94e`. The three contract files match the locked revision, which records approval of `b986011f586211c4645d05d66da5ffc4582216e3`. Parsed 75 browser routes, 232 HTTP operations, and 68 MCP tools. [Design index contract review](design-index.md#contract-review)
- Docker Compose `v5.6.0`, Engine `29.9.1`, Node `v24.23.0`, and pnpm `12.4.2` were available. The current Compose configuration and development overlay passed `config --quiet`. The retained verification commands and loopback SMTP and identity probes are documented in the maintenance guide. [Local Compose](MAINTAINING.md#local-docker-compose)
- The retained control plane mounts 27 machine ingress entries. The caller groups are readiness and build probes, CI plan retrieval and attestations, provider OAuth returns, scoped enrollment/catalog/acquisition/pull grants, publishing uploads, Stripe Checkout and Connect events, and support/credit/proposal relay. The OCI gateway and installation worker have their own protocol entry points. The product route adapters behind the test harness are the source for extracting existing behavior, while the deployed site serves a placeholder. The new product gateways, browser acceptance suite, and fresh schema are pending. [Retained ingress registry](../apps/control-plane/src/routes.ts) · [Current runtime](../compose.yaml)
- Staging CI for `17acb74` reported successful [Integration](https://github.com/fractalsynapse/platfolio/actions/runs/47527017467) and [Image](https://github.com/fractalsynapse/platfolio/actions/runs/47527017458) runs. Public endpoint and target inventory are tracked separately under P0.4.

### P0.2 and P0.3 local evidence

- Booted `platfolio-rebuild-p0` (`hub`) and `platfolio-rebuild-p0-spoke` (`private`) using `compose.yaml` plus `compose.dev.yaml`, explicit project names, `--env-file /dev/null`, and `PLATFOLIO_STRIPE_MODE=off`. The spoke used a temporary override with separate loopback ports, its own issuer and origin, and a dedicated Docker subnet after the engine's default address pools ran out. API, site, Keycloak, PostgreSQL, and Mailpit were healthy in both projects. Optional `artifacts`, `support`, and `vault` profiles stay for the phases that exercise those services.
- The first empty-volume boot hit the Keycloak health deadline. The cold rerun passed after raising the development-only startup grace from 30 to 90 seconds. Hub API `/readyz` reported identity and database ready, and the placeholder site's `/status` reported `ok`. The live Mailpit smoke passed 9/9. After `stop` and `up --no-build --wait` on the same hub project, the database returned the disposable marker and all 44 historical ledger records, and the loopback identity PKCE smoke passed 6/6. The spoke had a separate database and no hub marker.
- Seeded separate Keycloak realms at `http://localhost:8081/realms/platfolio` and `http://127.0.0.1:38081/realms/platfolio`. Each issuer's live token passed the current verifier for its own installation and was refused with 401 by the other verifier. API `/version` confirmed each role. The existing API, Railway status, idempotency, and redeploy integration suites passed 33/33 against scoped fixtures. These cover role routing, scope denial, retries, and the difference between an exited workload and an active one. No Railway project was provisioned for the rehearsal.
- Scope local resets to a disposable named project. Use the same project name and Compose files with `stop` to retain data and `down --volumes` to remove its database. Other Docker projects and volumes are outside that boundary.

### P0.4 staging evidence

- The [staging deployment](https://github.com/fractalsynapse/platfolio/actions/runs/47527017458) for `17acb74` succeeded for `platfolio-hub` / `staging` through the `staging-hub` CI environment. Web and API reported the exact commit independently. `/readyz` reported identity and database ready, and OIDC discovery reported `https://staging-auth.platfolio.dev/realms/platfolio` as the issuer. [Staging deployment setup](MAINTAINING.md#official-hub-and-private-spoke-release) · [Web build](https://preview.platfolio.dev/version.json) · [API build](https://staging-api.platfolio.dev/version)
- The current [release candidate artifact](https://github.com/fractalsynapse/platfolio/actions/runs/47527017458/artifacts/15936265089) contains the immutable API, site, and identity image digests for that commit. The preceding successful staging deploy and rollback reference is `54d8c13` with its own image candidate. Record database compatibility separately before using either reference during a cutover. [Previous deploy](https://github.com/fractalsynapse/platfolio/actions/runs/47519567863)
- CI proves the hub deployment grant. The maintainer confirmed the existing staging hub is the only remaining Railway project for this work. The Fractal Synapse spoke and its apps will be launched through the rebuilt interface. There is no staging app pin to preserve. Confirm interactive provider consent when that launch is ready. No resources or DNS records changed during this inventory.

## P1 · First working slice and discovery

[Phase plan](plan.md#p1-first-working-slice-and-discovery)

- [x] **P1.1** Assemble Astro/React, Hono, MCP, and Cordis through Compose. Verify fresh database migrations, clean boot and shutdown, common capability wiring, and native ingress for the retained services. [Evidence](#p11-local-gateway-and-database-evidence)
- [x] **P1.2** Check route, operation, tool, schema, and role consistency. Verify the typed SDK and that the gate fails an intentional mismatch. [Evidence](#p12-contract-and-sdk-evidence)
- [x] **P1.3** Deliver shared shells and the public home, launch introduction, marketplace, listing/release/changelog, help, and 404. Verify the indexed wide and compact states in both themes. [Evidence](#p13-and-p14-discovery-acceptance)
- [x] **P1.4** Verify the same authorized listing and release through the public UI, REST, and scoped MCP. Exercise missing release and audience/scope denial. [Evidence](#p13-and-p14-discovery-acceptance)

### P1.1 local gateway and database evidence

- Replaced the 44 historical migrations with the three SQL files in the [fresh database baseline](../db/migrations/README.md). These establish storage for the retained services and leave customer data empty. Concurrent startup, unchanged restart, rollback and retry after a failed migration, and explicit refusal of the previous ledger passed against local PostgreSQL. The retained store conformance, checkout retry, purchase receipts and release pin tests passed in the fresh schema. The internal contract check derived package version `9.0.0` from the removal of obsolete migration settings.
- Both Compose roles reached readiness. The Astro site answered `/status`, Hono returned the locked installation response at `/api/v2/system`, and each listening MCP endpoint exposed matching resource metadata and refused unauthorized discovery. The first acceptance run observed both new routes missing. After implementation the live probe passed 2/2 on each role. The native control plane shares the API socket and Cordis graph. [Gateway acceptance](../scripts/check-local-gateways.ts)
- Built and started both runtime images locally. The API initialized an empty test schema, reached readiness, passed the same wire probes and exited cleanly on stop. The Astro image reported healthy. The official MCP client integration passed protocol discovery with a fixture grant, refused an unapproved origin, and refused the older protocol. [MCP integration](../apps/mcp/test/transport.test.ts)

### P1.2 contract and SDK evidence

- `pnpm run product:check` resolved the locked 75 browser routes, 232 HTTP operations, and 68 MCP tools. It verifies installation roles, references, MCP argument bindings, closed tool input schemas, and product access to worker operations. The contract tests caught a missing operation, a different tool role, and an undeclared query binding. The product validator enforced `unevaluatedProperties` using JSON Schema 2020-12. [Contract tests](../packages/api-contract/test/product.test.ts)
- `pnpm run product:types:check` reproduced the SDK declarations from the locked OpenAPI. The shared client in `packages/ui` read the installed role through the generated `/system` method. The live API integration accessed the same installation through REST and `platfolio_get_installation` with the official MCP client and a signed fixture grant. It hid tools from an insufficient grant and refused a REST-audience token. [Gateway integration](../apps/api/test/product-gateway.test.ts)
- The first full suite exposed a test that expected package version `9.0.0` to be out of range. The assertion now uses a range below `0.0.0`. The focused kernel suite passed after that correction. Playwright's Chromium is installed for the upcoming public route acceptance.

### P1.3 and P1.4 discovery acceptance

- Playwright passed 20 browser cases on the local Compose hub at widths 1,440 and 360, each in light and dark. Covered public home, interactive walkthrough, private launch introduction, docs search, filtered catalog, listing README, the selected release and its deploy URL, and the 404. Verified directly that the private Compose site renders its own welcome and returns the branded 404 for a hub-only listing. [Browser tests](../apps/web/test/browser/public.spec.ts)
- Seeded the approved Starter Web `0.1.0` fixture from commit `f2a095711f98696a98ed1711a87ed288ef034bf4` into the local hub's fresh schema. REST and a token minted by the local Keycloak returned the same listing and immutable release through MCP. A missing release returned 404. Integration rejected a REST-audience token at MCP and filtered discovery by tool scope. [Live catalog check](../apps/mcp/test/local-catalog.acceptance.ts)
- Built both runtime images. Their local smoke verified API readiness, REST and MCP metadata, working Astro home and marketplace routes, and orderly API shutdown. The image test caught missing SSR dependencies and now builds a standalone web artifact.
- Local candidate `79778c9` passed the repository gates and 708 tests with PostgreSQL enabled. The optional live Git check skipped. The three locked interface files matched the staging baseline byte for byte.
- Signed-in entry and team profiles follow in P2, deployment follows in P4, and self-service catalog publication and offer data follow in P7 and P10. The approved listing mockup also shows contributors, which the locked listing schema does not expose. Record that projection for contract review before adding it.

## P2 · Accounts, teams, and sign-in

[Phase plan](plan.md#p2-accounts-teams-and-sign-in)

- [x] **P2.1** Verify session resolution, Keycloak themes and compact recovery, registration, verification, reset, sign-out, expiry, first-owner sign-in, and safe same-task continuation. [Evidence](#p21-local-evidence)
- [x] **P2.2** Verify dashboard and team switching, invitation and role flows, atomic invitation replacement, and last-owner protection, including concurrent and unauthorized cases. [Evidence](#p22-local-team-evidence)
- [x] **P2.3** Verify profiles, optional avatar, multiple verified emails and primary change, appearance, recovery, and approved privacy projections. [Evidence](#p23-local-account-evidence)
- [x] **P2.4 · Staging** Verify P1/P2 on the reviewed image candidate. Record hub site and issuer read-back, public UI, mail delivery, role checks, and provider or identity returns. [Evidence](#p24-staging-deployment-preparation)

### P2.1 local evidence

- Built the same-origin Astro and Hono sign-in flow with an opaque 30-day browser cookie, encrypted PostgreSQL sessions, and single-use PKCE handoffs. Verified Keycloak session defaults, sign-in directly from a protected route, returning to the requested page, hidden Sign in after authentication, and sign-out. The local API integration rejected missing, under-scoped, and wrong-audience credentials and exposed the primary address only when the issuer verified it. [Browser acceptance](../apps/web/test/browser/session.spec.ts) · [REST integration](../apps/api/test/product-gateway.test.ts)
- The PostgreSQL integration proved concurrent requests can consume a handoff once and perform one credential refresh. It also verified storage encryption, expiration, and revocation. The private Compose sign-in and temporary-password change passed while the local hub site, API, and identity service were stopped. All hub services were restarted afterward. [Session integration](../packages/web-session/test/postgres.test.ts) · [Private sign-in acceptance](../apps/web/test/browser/private-session.spec.ts)
- On local Keycloak 26.8.2, verified registration through Mailpit from a separate browser context, then set the first password and reset it by email. The registration form explains that password setup follows verified email. The locked contract files were unchanged.
- The hub browser matrix passed 32 discovery and identity cases. The separate spoke case passed with the hub offline. Local identity commit `ad3e089` includes the shared palette and independently generated session keys.

### P2.2 local team evidence

- Sixteen browser checks passed across both themes and widths. They exercised team creation and return through the dashboard, 404 for an unrelated operator, Mailpit-backed invitations with explicit acceptance, public profile publication and withdrawal, and team switching from Settings. The verified recipient saw the team display name before accepting. [Browser checks](../apps/web/test/browser/teams.spec.ts) · [Approved OpenAPI field](design-index.md#contract-review)
- The live PostgreSQL REST and MCP check read the same scoped team list. It verified simultaneous creation under one request key, conflicting input refusal, atomic invitation replacement and rollback on conflict, and retention of a replacement when email delivery fails. It refused a stale member revision and a sole owner’s removal. Two concurrent owner removals left one owner. [Gateway check](../apps/api/test/product-gateway.test.ts)
- Team creation and invitation acceptance keep an allowlisted destination. A requested destination scoped to another team falls back to the selected team’s overview. The workspace team picker keeps the current section when the selected membership permits it. Provider-side handoffs build on the same design in P3.
- The local fixture accumulated more than one default page of teams. The dashboard and team picker now follow API cursors and keep all authorized teams reachable. Settings switching passed in both widths and themes after the fix.

### P2.3 local account evidence

- Profile REST reads and conditional writes use installation-local PostgreSQL. The live gateway check covered persisted revisions, idempotent repeats, stale writes, and opt-in public projection. The local account UI test covered password-manager field hints, avatar upload, public read-back, withdrawal from anonymous readers, and continued access by the profile owner. Public follows and activity use their owning slices as those data sources become available. [Gateway acceptance](../apps/api/test/product-gateway.test.ts) · [Account browser acceptance](../apps/web/test/browser/account.spec.ts)
- The account browser matrix exercised both themes and screen widths against real Keycloak and Mailpit. It verified a secondary address from a signed link, refused that link in a browser without the matching session, made the verified address primary, sent a reset there, and removed the old secondary address. The existing registration test covers primary verification and changing the password after receiving a reset link. [Account mail test](../apps/web/test/browser/account.spec.ts) · [Registration and recovery](../apps/web/test/browser/session.spec.ts)
- Uploaded PNG, JPEG and WebP images are bounded and re-encoded without source metadata. The store publishes the current avatar only while its owner makes the profile public. The browser may also use an HTTPS picture link. [Image acceptance](../packages/accounts/test/image.test.ts)

### P2.4 staging deployment preparation

- Deploy through the existing CI hub project in the Internal Platfolio workspace. The plan binds the API and site to the fresh `platfolio_product` schema in the existing PostgreSQL database and retains the previous schema and Keycloak realm. The deploy snapshots current image and deployment IDs before applying the new images and checks the same Railway project ID and workspace inventory afterward. The previous candidate and its schema setting remain the rollback boundary. [Maintenance guide](MAINTAINING.md#official-hub-and-private-spoke-release) · [Baseline CI](https://github.com/fractalsynapse/platfolio/actions/runs/47527017458)
- The [first rebuild deployment](https://github.com/fractalsynapse/platfolio/actions/runs/47543075513) served the merged build `3ea27c0` on both HTTPS origins. The API reported its fresh database and identity ready with Stripe in sandbox mode. The hosted browser got a 503 before Keycloak. The Railway site service was missing its database reference because the hub overlay replaced the base service settings. The repair declares that reference in the overlay, checks the rendered plans, and probes the actual public sign-in redirect after deployment.
- The [repair deployment](https://github.com/fractalsynapse/platfolio/actions/runs/47544808316) served `a7b4857294f14ce0578934e29f6c7ed03073f1c7` from the current site and API. CI read back the expected Keycloak issuer, the healthy services and the same Railway project, and found no new project in the workspace. The [candidate artifact](https://github.com/fractalsynapse/platfolio/actions/runs/47544808316/artifacts/15943526924) records the deployed image digests.
- Playwright checked the staging home, marketplace, docs, real 404 and direct Keycloak return at wide and compact widths in both themes. The sign-in page linked to registration and password recovery on the staging issuer. The live API reported Stripe sandbox mode and the fresh catalog, and the MCP resource metadata and anonymous refusal matched the expected API and issuer.
- Configured the new staging realm with the existing relay. The owner received the first verification email and verified the primary address from a fresh link after the first expired. A compact browser sign-in returned directly to Emails, showed the primary address as verified, set the secure 30-day session cookie, and preserved sign-in while opening the dashboard.
- The staging Password and Create team forms both returned 403 from Astro's origin middleware before reaching the page handler. Reproduced the same rejection in the production web container by forwarding an HTTPS browser origin over HTTP. The repair checks all unsafe browser methods against the installation's configured origin before routing, and the image check exercises same-origin submissions and refuses foreign, missing and cross-site origins.
- The maintainer completed staging registration with the separate test account, verified the email link, chose a password, and reached an empty dashboard. On `a0a9aec`, the owner's verified browser session survived navigation and submitted recovery through Password. The owner created Fractal Synapse through the UI and saw the team owner role. An anonymous visitor received 404 on its public profile while the team remained private. The hosted app accepted a same-origin POST and returned 403 for a foreign origin.
- Repeated the four public Playwright theme and width checks on `a0a9aec` against the live staging endpoints. The [image and deploy run](https://github.com/fractalsynapse/platfolio/actions/runs/47547288704) and [integration run](https://github.com/fractalsynapse/platfolio/actions/runs/47547288748) both passed. The deploy read back the existing Railway hub without any new projects. The [release candidate](https://github.com/fractalsynapse/platfolio/actions/runs/47547288704/artifacts/15944681432) holds the exact digests.
- The maintainer confirmed the hub password reset email arrived. In a separate browser as the verified Gmail test account, opening the private Fractal Synapse dashboard URL showed Page unavailable. The owner kept access through the dashboard. The hosted provider consent and spoke launch are exercised by P3/P4.

## P3 · Workspace launch and connections

[Phase plan](plan.md#p3-workspace-launch-and-connections)

- [x] **P3.1** Launch, resume, and review update of a pinned private workspace with one production environment. Verify named target, DNS/TLS evidence, and unaffected app pins locally. The hosted checkpoint is P4.4.
- [x] **P3.2** Complete first-owner setup, unified installation SMTP, local OpenBao restart/recovery, and scoped marketplace enrollment. Exercise interrupted setup and resume. [Evidence](#p32-implementation-acceptance)
- [ ] **P3.3** Verify provider catalog, connection reuse and reconnect, scoped return, disconnection impact and actual access changes.

### P3.1 implementation acceptance

- Workspace launch uses the verified installer recipe shipped by hub CI. Prove that the hub API and MCP return the same recipe pin and image digests, that an invalid recipe cannot be selected, and that the spoke exposes no hub installer catalog. The browser must launch the pinned recipe through a hub team and show the verified production workspace. [Design index](design-index.md#21-launch-or-resume-a-spoke-from-the-hub)
- Local HTTP and MCP verified the same package pin and the team workspace directory. Changed recipes and mutable image references are refused. Only current team members can read their active workspace records. The same storage conformance suite passed in memory and against the local Compose PostgreSQL. [Gateway acceptance](../apps/api/test/spoke-packages.test.ts) · [Store conformance](../packages/contracts/src/store-conformance.ts)
- The placement test reproduced an image repository getting rewritten to match the environment. The installer now preserves the full image reference and requires the site and API to report the approved source revision. A first deployment with a hub API or missing API role fails verification. The launch and maintenance tests passed with the shared journal runner. [Provider acceptance](../packages/contracts/test/railway-installation.test.ts)
- For the Railway handoff, exercise single-use state, owner and team scope, the original continuation after success or refusal, explicit selection of a granted workspace, and safe restart when an ephemeral grant expires. Keep provider credentials out of response bodies and operation records. [Provider connection contract](openapi.yaml#L2517)
- Local HTTP acceptance followed the registered Railway callback URL, observed the redirect to the original team launch route, and refused replay through the product callback. The package test exercised permission loss during authorization, expiry, and rejection of another actor or workspace. [Callback test](../apps/api/test/spoke-packages.test.ts) · [Connection test](../packages/workspaces/test/connections.test.ts)
- Bind the launch review to the exact release recipe and image digests, the owning installation and team, the named Railway workspace and connection, and one production deployment. The approved review must be durable and reject a changed pin, target, or owner. [Launch review contract](openapi.yaml#L1816)
- Local PostgreSQL and the in-memory store both preserved one review and one approval during concurrent retries. The live gateway refused a foreign owner, an unapproved target and a changed digest. Two applications of the same approved review returned the same operation and made one provider write. REST and MCP returned the same verified operation and workspace pin. [Gateway acceptance](../apps/api/test/spoke-packages.test.ts) · [Review storage](../db/migrations/013_workspace_reviews.sql)
- The four Playwright cases passed from the hub team through consent, exact-pin review, approval, interrupted deployment, reconnect to the same saved operation, resume, and the verified workspace detail. The local fixture used the Compose Keycloak and PostgreSQL and made no requests to Railway. The disposable fixture schema and processes were removed afterward and the original Compose site was restarted. [Rehearsal](MAINTAINING.md#rehearse-private-workspace-launch) · [Browser acceptance](../apps/web/test/browser/teams.spec.ts)
- Both deployable images built and started on loopback. The web status and API installation endpoints passed. The installer endpoint refused anonymous requests, and the Railway callback without saved state returned 404.
- `pnpm run verify` passed against a fresh local PostgreSQL schema after re-bundling the managed action for the derived capability contract version. The suite passed 716 tests with the optional live Git probe skipped. The sitemap, OpenAPI, and MCP files match the staging baseline.
- The update review binds the installed and proposed pins to the original Railway project and production environment. Live REST on local PostgreSQL refused a stale pin, left the original pin in place after an interruption, then verified the update on retry. MCP returned the same operation. The original launch record kept its verified pin while the workspace advanced. The retained adapter tests verified that maintenance preserved the other environment's services, the registry, and OpenBao. [Gateway acceptance](../apps/api/test/spoke-packages.test.ts) · [Installation adapter](../packages/contracts/src/railway-installation.ts)
- The browser passed the four original launch cases and four update cases, including restarting the local gateway with a new installer candidate, reauthorizing the original Railway scope, reviewing both pins and returning to the same workspace address. [Browser acceptance](../apps/web/test/browser/teams.spec.ts)
- The local PostgreSQL gateway recorded one attachment and one removal despite repeated applies. The probe recorded evidence without a provider mutation. REST and MCP returned the same DNS records and refused a foreign team read. The Railway adapter tests verified project, environment, service, target port, and domain ID, including a lost response after an accepted write. [Gateway acceptance](../apps/api/test/spoke-packages.test.ts) · [Provider acceptance](../packages/contracts/test/railway-installation.test.ts)
- Four launch cases and four domain cases passed in Playwright across light and dark themes and wide and compact layouts. Reconnect returned to Domains. The fixture emitted an exact CNAME, then reported DNS verified and HTTPS failed. Domain removal preserved the original workspace URL and release pin. The rehearsal used Compose Keycloak and PostgreSQL. It made no provider calls and removed its fixture schema afterward. [Browser acceptance](../apps/web/test/browser/teams.spec.ts) · [Rehearsal](MAINTAINING.md#rehearse-private-workspace-launch)
- The endpoint check uses the verified Railway ingress and the custom hostname's TLS name to match the deployed version. Custom-hostname sign-in and real certificate issuance remain hosted checks. Keep the provider hostname as the sign-in entry until custom-hostname sign-in is independently verified. The hosted launch is scheduled for P4.4 and complete workspace domain acceptance follows in P5.2. [Railway domain API](https://docs.railway.com/integrations/api/manage-domains)
- The full `pnpm run verify` gate for `f89829f` passed with local PostgreSQL. It passed 720 tests and skipped the optional live Git probe. The locked sitemap, OpenAPI, and MCP files match staging.

### P3.2 implementation acceptance

- The first-party hub page reveals the first-sign-in password after verifying the launch owner, the owner's original verified email, recent Keycloak authentication, and the spoke's own password status. The hub records only a disclosure digest and its expiry. A request in the same browser can recover its response during the five-minute proof window. The private Keycloak retires the password when the owner changes it. The action has no MCP tool. [Gateway acceptance](../apps/api/test/spoke-packages.test.ts) · [First sign-in design](design-index.md#22-complete-first-sign-in-mail-and-vault-readiness)
- The local Compose Keycloak authorization-code flow supplied the original `auth_time` in the API access token. Refresh preserved that value. Four owner handoff cases passed in Playwright and showed the temporary password only after the first-party action. Another browser signed in as the same owner could not repeat the handoff. That fixture represents the private API's password readiness. [Hub browser acceptance](../apps/web/test/browser/teams.spec.ts)
- Live REST against local PostgreSQL returned the same disclosure on concurrent retries with the same key. It refused a foreign team member, old authentication, a changed verified email, a different request key, and read-back after the spoke reported password retirement. The same run verified the pinned update and domain operation retries. [Gateway acceptance](../apps/api/test/spoke-packages.test.ts)
- The isolated local spoke used Compose v5.6.0, Engine 29.9.1, Keycloak 26.8.2, a TLS-enforced Mailpit relay, and OpenBao 2.7. The browser changed the temporary owner password. A failed SMTP port kept setup blocked. The valid STARTTLS relay sent a message and showed host, port, and username with an empty password field. The browser verified the owner's email and Mailpit received the reset link. The notification transport delivered a separate message through the saved relay. [Local rehearsal](MAINTAINING.md#rehearse-private-owner-setup) · [Spoke browser acceptance](../apps/web/test/browser/private-setup.spec.ts)
- The approved OpenAPI 0.1.2 and sitemap 0.1.1 allow the local owner to re-download the recovery ciphertext. The browser saved the owner key, initialized OpenBao, reloaded setup, downloaded the encrypted recovery file, and re-imported both files to verify worker access. A fresh OpenBao container used a 32-byte hexadecimal seal key as rendered for Railway. After restarting the container, its existing volume auto-unsealed. The spoke worker read the original saved secret with no hub connection. The separate scratch containers, volume, and schema were removed. [Vault design](design-index.md#22-complete-first-sign-in-mail-and-vault-readiness) · [OpenBao static seal](https://openbao.org/docs/configuration/seal/static/)
- Live REST on the local spoke verified that concurrent retries yield one SMTP write and one vault initialization. An unrelated account could see readiness without a worker key or recovery link. The recovery download returned only ciphertext and required the owner's interactive session. The package test verified that the seal key is generated only for the new spoke's vault service. [Gateway acceptance](../apps/api/test/private-setup.test.ts) · [Installer package test](../packages/manifest/test/platform-candidate.test.ts)
- The local repository gate passed with 723 tests, including live HTTP and MCP acceptance on local listeners. The optional credentialed GitHub adapter test was skipped. The browser rehearsal verified the recovery form at compact width in dark mode after starting in the wide light layout.
- Hosted owner setup and enrollment are part of P4.4. P4.2 provisions the included registry and connects approved external registries. Guided setup saves the included-registry selection with the enrollment preference and reports registry readiness separately.

#### Marketplace enrollment evidence

- The Railway adapter test confirmed the grant is injected only into the verified project's production worker. The live PostgreSQL hub rejected an expired proof, a different project, and a different team. After the test dropped the response to a successful enrollment, the worker reopened the same link and read the catalog. A revocation then refused a new enrollment and blocked the catalog read. [Adapter test](../packages/contracts/test/railway-installation.test.ts) · [Hub and worker test](../apps/api/test/marketplace-enrollment.test.ts)
- Live spoke REST recorded an unavailable enrollment and one successful retry despite concurrent requests. The read-only MCP tool returned the same connection as REST. The store check verified a replay of a previous setup choice preserves the newer choice. [Spoke API and MCP test](../apps/api/test/private-setup.test.ts) · [Store conformance](../packages/contracts/src/store-conformance.ts)
- Playwright skipped enrollment, returned through the private dashboard, and saw the named hub team. A local interruption left the choice selected and offered a retry. The retry connected the exact workspace, which the actual local hub API recorded. The worker subsequently read the saved vault secret after restart with that hub shut down. [Owner browser test](../apps/web/test/browser/private-setup.spec.ts) · [Local rehearsal](MAINTAINING.md#rehearse-private-owner-setup)
- The full repository gate passed on `18f92df` with 724 tests passing, including the live PostgreSQL enrollment and MCP cases. The optional credentialed GitHub probe was skipped.

### P3.3 integration evidence

- Live HTTP and the scoped MCP client returned identical integration list and detail data. The API applied category filters, rejected a cursor for a different filter, and returned 404 for an unknown integration. Four Playwright cases covered filtering, search, pilot and planned labels, detail links, and the Railway permissions. [Gateway test](../apps/api/test/product-gateway.test.ts) · [Browser test](../apps/web/test/browser/integrations.spec.ts)
- The scoped connection directory shows authorized resources and links to the private workspaces using a hub Railway connection. The local gateway denied a foreign team's requests and returned renewed consent to the same connection. Four Playwright launch cases reused that connection and verified reauthorization from its detail page. [Workspace gateway test](../apps/api/test/spoke-packages.test.ts) · [Browser test](../apps/web/test/browser/teams.spec.ts)
- The full repository gate passed on `503fdb1` with 724 passing tests. The optional credentialed GitHub adapter test was skipped.
- On `7543aca`, live REST and MCP returned the same disconnection review. The interactive owner applied it once across simultaneous retries. A stale approval could not change a renewed grant, and a consent started before disconnection could not restore the revoked grant. The operation receipt was readable again after reload, and the saved workspace retained its deployed release. Sixteen focused tests passed, including PostgreSQL and in-memory conformance. Four Playwright cases on local Compose Keycloak and the Railway fixture verified cancellation, confirmation, return to the original connection, and the retained workspace pin. [Gateway acceptance](../apps/api/test/spoke-packages.test.ts) · [Consent ordering test](../packages/workspaces/test/connections.test.ts) · [Browser acceptance](../apps/web/test/browser/teams.spec.ts)
- The full repository gate passed on `06cd16b` with 724 passing tests, including the hub disconnection rehearsal through live REST and MCP. The optional credentialed GitHub adapter test was skipped. The hub drops its scoped grant for future Railway actions. Account-wide revocation is available in Railway. [Railway authorized apps](https://docs.railway.com/integrations/oauth/authorized-apps)
- On `ba6d4fd`, a spoke owner opened Railway from their local team's Connections. The callback was one-use and returned to the same team. Live REST rejected an unrelated account, a machine client, and a different target. The MCP read reported the worker-verified connection. Seven focused tests passed with local PostgreSQL. The Playwright rehearsal used local Compose Keycloak and OpenBao with a Railway fixture. A wrong workspace returned to Connections with recovery instructions, and correct consent returned there with Verified status. The existing SMTP and offline vault recovery steps passed in the same run. [Spoke API acceptance](../apps/api/test/private-setup.test.ts) · [Spoke browser acceptance](../apps/web/test/browser/private-setup.spec.ts) · [Local Compose rehearsal](MAINTAINING.md#rehearse-private-owner-setup)
- The full repository gate passed on `965060a` with 724 passing tests. The optional credentialed GitHub adapter test was skipped.
- On `de5006b`, a spoke owner reviewed marketplace disconnection and reopened the verified receipt through Playwright. Live HTTP and MCP returned the same preview. Simultaneous applications produced one operation. The hub refused the retired credential, and the worker recovered when the first revocation response was dropped. The installed-release rehearsal rejected a new acquisition, then reapplied the original installs through the hosting adapter with the hub unavailable. The Compose rehearsal restarted OpenBao with the hub down and still reported revocation and local readiness. A retired enrollment cannot reconnect through its original grant. [Spoke gateway acceptance](../apps/api/test/private-setup.test.ts) · [Hub credential acceptance](../apps/api/test/marketplace-enrollment.test.ts) · [Installed release acceptance](../apps/control-plane/test/private-marketplace-install.test.ts)
- On `8e9057c`, the shared registry entry reported a reachable OCI storage endpoint from the local Distribution instance and separately showed pinned image pull verification as pending. Live REST and MCP agreed on the read and refused an unrelated account. After the fixture stopped the storage container, the worker reported degraded status. The local gateway challenged an anonymous request. Twenty-five focused tests and the Compose Playwright rehearsal passed. Automatic provisioning, external registry attachment, and an authenticated cold pull are P4.2 work. [Registry gateway acceptance](../apps/api/test/private-setup.test.ts) · [Compose rehearsal](MAINTAINING.md#rehearse-private-owner-setup) · [OCI Distribution Specification](https://github.com/opencontainers/distribution-spec/blob/main/spec.md)
- On `9253615`, HTTP and MCP returned the same Railway review with the affected Starter Web record. One worker call handled concurrent apply requests. The saved app record stayed intact, and a late provider return could not restore access. An in-flight callback and refresh could not overwrite a disconnect or a newer grant. The Compose Playwright rehearsal confirmed the owner could reopen the receipt and reconnect the original Railway workspace. The previous credential version was unreadable from the fresh OpenBao vault after reconnect. The spoke removes its own grant. Railway account-wide revocation is available in Railway. [Gateway acceptance](../apps/api/test/private-setup.test.ts) · [OAuth race test](../apps/control-plane/test/customer-railway-oauth.test.ts) · [Compose rehearsal](MAINTAINING.md#rehearse-private-owner-setup) · [Railway authorized apps](https://docs.railway.com/integrations/oauth/authorized-apps)
- GitHub connection and reviewed disconnection on spokes, fresh hub authorization for a previously disconnected marketplace link, and hosted verification still need acceptance. [Connection workflow](design-index.md#25-inspect-repair-or-disconnect-an-integration) · [GitHub App authorization](https://docs.github.com/en/apps/using-github-apps/authorizing-github-apps)

## P4 · App launch, CI, and release artifacts

[Phase plan](plan.md#p4-app-launch-ci-and-release-artifacts)

- [ ] **P4.1** Exercise starter repository/CI, existing unchanged Compose import, and exact-release shared service and hosted app starts. Verify placement mapping and unsupported cases.
- [ ] **P4.2** Verify included and external registry flows, private CI pushes, scoped keys, upstream/retained pulls, resumable sync, revocation and immutable receipts.
- [ ] **P4.3** Verify deployment review, CI retry, worker apply, cold redeploy, staging and app promotion of identical digests. Observe exact pin and app or worker readiness.
- [ ] **P4.4 · Staging** Verify P3/P4 on approved targets. Record spoke launch/setup/enrollment, provider consent return, verified registry pull and exact app installation. Read back any protected prior pin.

## P5 · Daily operations and recovery

[Phase plan](plan.md#p5-daily-operations-and-recovery)

- [ ] **P5.1** Verify scopes, filters, and return links across dashboard, search, app/environment views, deployments and activity. Check desired, applied and observed states independently.
- [ ] **P5.2** Verify configuration and secret custody, app settings, DNS and HTTPS, inbox and critical alerts, rules with verified recipients, digests, and follows.
- [ ] **P5.3** Prove continuous backup, compatible rollback, checkpoint and whole-spoke recovery including hub unavailability, stop/resume, handover and verified scoped removal. Record retained data, provider observations, and blocked cases.

## P6 · Shared services and application identity

[Phase plan](plan.md#p6-shared-services-and-application-identity)

- [ ] **P6.1** Verify provider publication, cross-spoke discovery/request/approval/binding, connectivity, credential placement, replacement and revocation. Prove dependant protection.
- [ ] **P6.2** Verify automatic hub sign-in client registration and linked sign-in/unlink, denial for unlinked users, local sign-in with the hub unavailable, and app-scoped invitation/registration/revocation.
- [ ] **P6.3 · Staging** Verify P5/P6 against approved workloads. Capture network, identity, OpenBao, notification, scoped configuration/domain and recovery evidence. Record hub/service restoration and target inventory after destructive or offline rehearsal.

## P7 · Marketplace publishing and delivery

[Phase plan](plan.md#p7-marketplace-publishing-and-delivery)

- [ ] **P7.1** Publish a reviewed source starter and OCI releases from the spoke. Verify exact artifacts and public projection, with source permissions and unpublished builds staying private.
- [ ] **P7.2** Verify listing visibility, coverage grants, public and private upstreams, free acquisition and retained delivery. Preserve prior receipts and pins under the specified withdrawal and expiry cases.

## P8 · Agent access and support

[Phase plan](plan.md#p8-agent-access-and-support)

- [ ] **P8.1** Exercise OAuth and API key fallback, tool discovery, human approval and MCP apply on an exact plan. Verify the same operation in UI/API/MCP and reject wrong scope, audience, revoked authority, stale approval and browser-only actions.
- [ ] **P8.2** Verify the iframe in Platfolio, then Starter Web. Test dock reflow, frozen host state, redacted capture and preview, attachment failure, origin checks, private status tracker and replies.
- [ ] **P8.3** Verify the opted-in spoke worker through device authorization, scoped private tools, concurrent durable runs, restart, clustering, clarification, and human review. Record local prioritization and excluded private data.

## P9 · Proposals, voting, and delivery

[Phase plan](plan.md#p9-proposals-voting-and-delivery)

- [ ] **P9.1** Verify public proposal projections, personal/team ballots, feedback credit conversion and return, merge and conflict, and ranked results on the spoke.
- [ ] **P9.2** Verify technical review, issue/PR and release evidence, visibility rules, status and notifications to eligible participants.
- [ ] **P9.3 · Staging** Verify P7–P9 with the approved publisher, spoke worker and Starter Web. Trace a released artifact and a report to verified delivery. Record privacy/access checks and the state of payment gates.

## P10 · Commerce and paid credits

[Phase plan](plan.md#p10-commerce-and-paid-credits)

- [ ] **P10.1** Verify the paid pilot with local Stripe sandbox. Record signed retries, payment confirmation and receipt scope, paid and free behavior, refund and expiry, and recovery on an acquired pin.
- [ ] **P10.2** Verify one-time and recurring coverage, paid-through cancellation and invoice recovery. Prove the real paid invoice creates one budget, the team can spend those credits, and four opt-in tiers expose no exact totals. Use provider test-clock evidence for simulated dates.
- [ ] **P10.3** Verify Connect sandbox seller eligibility, connected checkout and service handoff, fees, payout/refund/dispute reconciliation and event retry. Confirm seller and buyer separation.
- [ ] **P10.4 · Staging** Verify P10 on the dedicated sandbox through the staging UI and provider evidence. Capture mode and account scope, actual payments and resulting access, recorded credit use, retries, and live payment gating.

## P11 · Integrated release rehearsal

[Phase plan](plan.md#p11-integrated-release-rehearsal)

- [ ] **P11.1** Execute all nine [acceptance walkthroughs](design-index.md#acceptance-walkthroughs) in local Compose on fresh and restarted projects with the new database baseline. Reconcile route, mockup, identity, API and MCP coverage against the locked contracts.
- [ ] **P11.2** Verify accessibility, responsive/theme behavior, scopes, retry and restart, old data and pins, and retained callers. Run the final product contract checks, Compose builds and `pnpm run verify` on the exact candidate.
- [ ] **P11.3 · Staging** Reconcile Integration and Image checks, committed and deployed versions, migration/readiness, representative staging UI journeys, protected pins and rollback/recovery. Verify the staging commerce boundary remains sandbox-only.
- [ ] **P11.4** Consolidate local and hosted evidence, residual limitations, rollback reference, and clean target inventory. Reconcile every phase and record the finished local and staging baseline and any separate production work.
