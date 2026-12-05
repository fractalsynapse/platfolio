# Mockup handoff and remaining review

The public pages, eight Keycloak view types, account pages, inbox, dashboard, and team shell have reference mockups. Rounds 22–31 add the invitation, search, release promotion, and later operational flows. The remaining items below concern shared edge states and agreement between the interfaces. [Mockup index](README.md) · [Workflow guide](../../workflows.md) · [Draft sitemap](../../sitemap.yaml)

## Core hosting and operations

### 1. Maintain a private workspace

Mockups are ready for review. [Update](README.md#update-the-existing-workspace) · [Removal](README.md#review-and-confirm-workspace-removal)

- [x] **Update from the hub launch record.** Review the installed package, the exact new package, and the original Railway target. Show reauthorization if needed, verification of the new site and API, and evidence that local sign-in, secret storage, and existing app pins still work.
- [x] **Retire a private workspace.** List the workspace resources that will be removed, separate app projects that need a decision, and backup or handover options. Show a blocked or interrupted removal and verified removal from provider inventory. Use the hub team’s existing workspace detail and shared review and operation pages. [Private workspace workflow](../../workflows.md#2-create-and-prepare-a-private-workspace) · [Removal workflow](../../workflows.md#permanently-remove-an-app-or-private-installation)

### 2. Finish connection management and the registry

Mockups are ready for review. [Provider connections](README.md#reuse-or-reconnect-railway-and-github) · [Registry](README.md#connect-an-existing-registry) · [Marketplace](README.md#repair-or-disconnect-marketplace-access)

- [x] **Connect and reuse a provider.** Show an eligible existing connection selected in context, an expired grant repaired against the original scope, and return to the same blocked action. Show a disconnect review listing what will lose access and the verified result. Use Railway and GitHub as examples on the same connection pattern.
- [x] **Connect an existing registry.** Continue from the existing setup choice through registry verification, a failed readiness check, and a verified pull. Show key rotation or revocation and the repository and actions affected. Keep Docker and Podman instructions alongside the authorized registry details.
- [x] **Repair or disconnect marketplace access.** Show retrying a failed enrollment from setup and connecting later from the spoke. On disconnect, show how future marketplace access changes and where the owner finds installed apps, receipts, and verified retained releases. [Integration workflows](../../workflows.md#discover-an-integration-and-reuse-its-connection) · [Registry workflow](../../workflows.md#use-the-included-registry-or-connect-an-existing-one)

### 3. Finish the repository-to-deployment handoff

Mockups are ready for review. [Source and CI](README.md#create-the-repository-and-deploy-the-first-build) · [Build retry](README.md#diagnose-and-retry-a-failed-build) · [Cold redeploy](README.md#redeploy-the-current-pin-or-restart-one-service) · [App setting](README.md#change-and-verify-an-app-setting)

- [x] **Source starter ready.** Continue the existing repository setup review through repository creation, CI ready or blocked, the exact source commit, and one action to deploy. Link directly to the repository and the relevant CI run.
- [x] **Recover a failed build or deploy.** Continue the existing blocked deployment from a diagnosed problem through repair or retry and verified read-back. Identify the observed and expected revisions. Show a cold redeploy using the active pin, plus the review state for restarting one named service.
- [x] **Change an app-specific setting.** Use Starter Web’s public header label. Show the setting in the selected environment, a preview, how it takes effect, and the verified result in the app. This is an example of a setting the app exposes alongside the existing variables and secrets UI. [Starter workflow](../../workflows.md#start-a-new-source-project-from-a-starter-template) · [App operations](../../workflows.md#4-operate-a-portfolio-day-to-day)

### 4. Complete app lifecycle after a stop

Mockups are ready for review. [Resume](README.md#resume-the-app-from-retained-storage) · [Handover](README.md#export-the-handover-package)

- [x] **Resume with retained storage.** Start from the existing stopped-environment screen. Show the saved release and storage, retry when a dependency is unavailable, then verify credentials, health, and the active pin.
- [x] **Export for handover.** Show the package and ownership handoff from Lifecycle. Include the Compose recipe, hosting settings, source or image pins, DNS instructions, names of required secrets, and backup references. Show which items the next operator needs to restore or authorize and how to verify the handover. [Recovery and handover workflows](../../workflows.md#7-recover-move-or-leave)

## Workflows that establish new ownership or access

### 5. Manage a shared service from the provider side

Mockups are ready for review. [Publication and approval](README.md#publish-a-service-and-approve-cross-spoke-access) · [Replacement and retirement](README.md#replace-a-service-and-retire-the-old-client) · [App access](README.md#set-app-access-and-registration-policy)

- [x] **Publish a service contract and approve access.** Show the provider’s environment, contract version, and discovery and access choices for a running service. Review a cross-spoke request, approve or decline it, and show how the consumer resumes in its own workspace.
- [x] **Replace, revoke, and retire a service.** Show dependent apps and environments, verify a successor with an affected consumer before cutting over, then verify revoked access. Show the removal blocker when required consumers still depend on the service.
- [x] **Configure identity for an app’s own users.** Show the app owner selecting the identity service and enrollment policy, verifying the callback and role mapping, and checking permitted and denied access. Use one supported policy end to end and show what changes if public registration is enabled. [Connect apps and shared identity](../../workflows.md#5-connect-apps-into-a-larger-system)

### 6. Manage marketplace listings and release delivery

Mockups are ready for review. [Listing visibility](README.md#manage-listing-visibility) · [Coverage](README.md#grant-or-end-buyer-coverage) · [Publishing](README.md#publish-source-starters-and-oci-releases) · [Delivery](README.md#verify-upstream-and-retained-delivery)

- [x] **Manage a published listing.** Show editing or withdrawing the listing, granting a buyer team maintenance coverage, and reviewing which releases a buyer can still use after future access ends. The existing seller screens already show changing offer terms and pausing checkout.
- [x] **Choose and inspect a release’s delivery source.** Show a public upstream, a configured private upstream with credentials held by the spoke, and a retained copy. From a receipt, show **Pulls from upstream** versus **Available offline**, plus a failed or interrupted sync that can resume on the same release.
- [x] **Show the publishing differences by platform type.** Use the shared publishing flow to show what actually leaves the spoke for a source starter versus an OCI shared service or hosted application. Show the source commit and CI materials for the starter, and the approved image digest and deployment recipe for the OCI release. [Publishing and access](../../workflows.md#8-publish-platforms-and-manage-marketplace-access) · [Artifact retention](../../workflows.md#sync-or-retain-an-acquired-release)

### 7. Close the feedback credit loop

Mockups are ready for review. [Reservations](README.md#reserve-credits-and-track-feedback) · [Conversion and return](README.md#see-credits-convert-return-or-expire) · [Ballots](README.md#change-a-proposal-ballot) · [Proposal merge](README.md#merge-proposals-and-preserve-active-votes)

- [x] **Reserve credits from feedback.** In **Track my feedback**, show the selected budget, amount reserved, and remaining balance. Show the same reservation becoming a counted vote when a proposal is linked, or returning to the active budget if the report closes first.
- [x] **Change a ballot and merge overlapping proposals.** Show a voter reallocating an existing ballot. Show what voters see after their original proposal is merged, with a working link to the surviving proposal and each active allocation counted once. Include the credit breakdown and distinct supporter count. [Credit and voting workflow](../../workflows.md#reserve-feedback-credits-and-vote-on-proposals)

### 8. Review work initiated by an agent

Mockups are ready for review. [Agent review](README.md#review-an-mcp-initiated-redeploy) · [Verified operation](README.md#verify-the-approved-operation) · [Cross-environment operations](README.md#track-completed-and-blocked-work-across-environments)

- [x] **Run one scoped task through MCP to a verified result.** Use an existing operation such as proposing a pinned redeploy. Show the agent’s plan in the same review UI used by a person, the exact app and environment, the human approval when required, and the verified result with the initiating grant recorded. The agent grants and fallback API key screens already have mockups. [Agent workflow](../../workflows.md#let-an-authorized-agent-carry-out-a-reviewed-workflow)
- [x] **Finish the power-user path across environments.** Reuse the app, deployment, and activity lists to show how an operator returns to the same filtered view and identifies completed and blocked work per app and environment. [Repeat operations](../../workflows.md#return-directly-to-familiar-operations)

## Final shared-state pass

- [ ] Review compact Keycloak validation and expired-link recovery. The first-owner password change already has a [compact reference](realms/platfolio/login-actions/required-action/update-password/first-owner/compact-light.webp). The [expired-link state](realms/platfolio/login-actions/action-token/expired-link/light.webp) has desktop references.
- [ ] Close the team access follow-ups on the existing roster and invitations pages. Show removing a member, withdrawing or replacing a pending invite, and the last-owner protection.
- [ ] Show a notification rule when its explicitly selected recipient loses verification, with a direct path to select another verified address. Keep inbox delivery visible.
- [ ] In each new flow, cover the normal outcome and the first blocker that changes the user’s next action. Reuse shared notices, change review, operation status, and unavailable states. Check desktop and compact layouts in both themes.

Guided cross-provider cutover, custom-domain voter previews, coordinated fleet mutations, additional notification channels, and public service status publishing stay in the future work described in the guide. The maintained hub’s release and production cutover use its CI runbook. [Handover scope](../../workflows.md#export-or-move-an-app-to-another-operator-or-provider) · [Hub release workflow](../../workflows.md#release-the-hub-and-rehearse-a-deployment-before-promotion)

## Handoff to architecture

The visual route examples are organized by sitemap path. The `/sign-in` entry
opens the Keycloak sign-in view and `/callback` completes the authentication
handoff. Use the [Keycloak examples](README.md#round-1-public-home-and-anonymous-authentication)
and [sitemap identity definitions](../../sitemap.yaml) for those states.

- [ ] Walk the examples from entry through review and verified result. For each state, identify the installation, actor, team and environment where applicable, next action, and evidence the user needs.
- [ ] Reconcile the public changelog index, compact feedback docking, and the private workspace list on team Overview with the draft sitemap. Include any new contract gaps discovered in these mockups.
- [ ] Map the reviewed flows to the three draft contracts. Review route ownership, OpenAPI data and operations, and MCP tools and approval boundaries together. Use the resulting inventory to plan the UI, API, and MCP implementation and submit the exact contract revision for human approval. [Sitemap](../../sitemap.yaml) · [OpenAPI](../../openapi.yaml) · [MCP](../../mcp.yaml)
