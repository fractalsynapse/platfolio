# Platfolio implementation checklist

Use this with the [implementation plan](plan.md) and [design index](design-index.md). The task IDs match the plan. Check a box only after the named outcome is observed and its evidence is recorded. A phase with a later staging checkpoint can advance independent local work while hosted verification is pending.

## Resume here

| Item | Current handoff |
| --- | --- |
| Baseline | Staging design baseline `54d8c13`, locked interface version `0.1.0` |
| Next task | P0.1, confirm the current baseline and retained ingress |
| Active branch or PR | — |
| Latest verified local candidate | — |
| Latest verified staging candidate | — |
| Blocked tasks or required approvals | — |
| Current evidence or last failed check | — |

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

- [ ] **P0.1** Verify staging base and contract lock, supported Compose setup, existing check commands, and retained machine ingress callers. Record the known gaps between the design and runtime.
- [ ] **P0.2** Boot from fresh and preserved Compose data. Verify readiness, local identity and mail, and persistence after restart. Record profiles, probes, and scoped reset procedure.
- [ ] **P0.3** Prove isolated hub/spoke projects and scoped fixtures with deterministic provider replies and faults. Record how the rehearsal verifies actual workload state and denies cross-installation access.
- [ ] **P0.4** Record current staging hub and approved targets, image and app pins, CI and endpoint evidence, provider access, and rollback reference.

## P1 · First working slice and discovery

[Phase plan](plan.md#p1-first-working-slice-and-discovery)

- [ ] **P1.1** Assemble Astro/React, Hono, MCP, and Cordis through Compose. Verify clean boot and shutdown, common capability wiring, and retained machine ingress.
- [ ] **P1.2** Check route, operation, tool, schema, and role consistency. Verify the typed SDK and that the gate fails an intentional mismatch.
- [ ] **P1.3** Deliver shared shells and the public home, launch introduction, marketplace, listing/release/changelog, help, and 404. Verify the indexed wide and compact states in both themes.
- [ ] **P1.4** Verify the same authorized listing and release through the public UI, REST, and scoped MCP. Exercise missing release and audience/scope denial.

## P2 · Accounts, teams, and sign-in

[Phase plan](plan.md#p2-accounts-teams-and-sign-in)

- [ ] **P2.1** Verify session resolution, Keycloak themes and compact recovery, registration, verification, reset, sign-out, expiry, first-owner sign-in, and safe same-task continuation.
- [ ] **P2.2** Verify dashboard and team switching, invitation and role flows, atomic invitation replacement, and last-owner protection, including concurrent and unauthorized cases.
- [ ] **P2.3** Verify profiles, optional avatar, multiple verified emails and primary change, appearance, recovery, and approved privacy projections.
- [ ] **P2.4 · Staging** Verify P1/P2 on the reviewed image candidate. Record hub site and issuer read-back, public UI, mail delivery, role checks, and provider or identity returns.

## P3 · Workspace launch and connections

[Phase plan](plan.md#p3-workspace-launch-and-connections)

- [ ] **P3.1** Launch, resume, and review update of a pinned private workspace with one production environment. Verify named target, DNS/TLS evidence, and unaffected app pins.
- [ ] **P3.2** Complete first-owner setup, unified installation SMTP, local OpenBao restart/recovery, and scoped marketplace enrollment. Exercise interrupted setup and resume.
- [ ] **P3.3** Verify provider catalog, connection reuse and reconnect, scoped return, disconnection impact and actual access changes.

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

- [ ] **P11.1** Execute all nine [acceptance walkthroughs](design-index.md#acceptance-walkthroughs) in local Compose on clean and upgraded state. Reconcile route, mockup, identity, API and MCP coverage against the locked contracts.
- [ ] **P11.2** Verify accessibility, responsive/theme behavior, scopes, retry and restart, old data and pins, and retained callers. Run the final product contract checks, Compose builds and `pnpm run verify` on the exact candidate.
- [ ] **P11.3 · Staging** Reconcile Integration and Image checks, committed and deployed versions, migration/readiness, representative staging UI journeys, protected pins and rollback/recovery. Verify the staging commerce boundary remains sandbox-only.
- [ ] **P11.4** Consolidate local and hosted evidence, residual limitations, rollback reference, and clean target inventory. Reconcile every phase and record the finished local and staging baseline and any separate production work.
