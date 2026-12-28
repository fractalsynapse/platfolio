# Platfolio hub and private installations

The hub and private workspaces share Platfolio release artifacts and Cordis
capabilities. They have separate deployment authority, Keycloak, OpenBao, and
data. The [design guide](../README.md) and [workflows](../workflows.md) describe
the redesigned screens.

## Installation roles

| Role | Deployment authority | Shared responsibilities |
| --- | --- | --- |
| Hub | The maintainers' CI deploys the hub. The hub's product launcher deploys private Platfolio from the pinned OCI installer. | Marketplace discovery and acquisition, optional central identity, commerce, public proposals and published releases |
| Private | Each workspace has one production deployment under D86. Its local teams manage their own apps and app environments with their selected provider connections. | App operations, local sign-in and secret custody, private registry content, private feedback, and recovery |

The private Platfolio installer is distributed separately from marketplace app
listings. The maintainers use the same kind of private workspace for their
internal applications. The [hub release runbook](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release)
defines the CI targets and deployment checks. The official hub's staging target
is separate from the production-only shape of a customer workspace.

## Where data and authority live

The hub holds the launch record and scoped enrollment and marketplace state.
The spoke keeps its teams, hosting grants, app configurations, secret
references, private registry data, and feedback. A hub sign-in establishes an
identity proof. A local link and authorization determine spoke access.
Local operators can sign in and recover their workspace during a hub outage.
[Identity boundaries](05-identity.md)

## Launch and enrollment

The [installer renderer](../../scripts/render-railway-installer.ts) assembles the
image-only package from the exact CI candidate. The [Railway installation
adapter](../../packages/contracts/src/railway-installation.ts) applies it to the
environment in the authorized launch and verifies readiness. The installer
template's reference names are normalized by the adapter for the selected
environment. Previously launched workspaces retain their recorded environment
and pins. The package includes a private registry storage service with a
persistent volume. Only the worker's authenticated OCI gateway has public
ingress on the registry port. The worker's hosting interface, registry
storage, database, and OpenBao are reachable within the private environment.
The adapter confirms the gateway can reach storage and requires credentials
before it marks the launch ready.

### Browser launch

The redesign starts from the hub team's **Overview**. Review the selected
package, production target, names, and authorization. On return from Railway,
resume the same launch. Show the provider address, DNS instructions, and
first-sign-in steps after verification. The new owner's setup covers password
change, SMTP, secret storage, and the optional marketplace link.
[Private workspace workflow](../workflows.md#launch-or-resume-a-spoke-from-the-hub)

### Browser launch and app removal

The rollout exercised launch and removal with earlier browser screens and
Railway layouts. See the [historical launch and removal record](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/18-hub-and-private-installations.md#browser-launch-and-app-removal)
for those results.

For a Railway app removal, the spoke reports disks that Railway is holding for deletion. If the owner confirms the name of a dedicated project on the removal receipt, the spoke checks the original connection and full project inventory, then requests permanent project deletion. The receipt closes after the same Railway workspace confirms the project is absent. Projects with other environments or unreviewed resources continue through environment removal. [Removal workflow](../workflows.md#permanently-remove-an-app-or-private-installation)

### Hosted starter launch

The spoke worker handles source starter and acquired release deployment.
A source starter starts from the buyer's repository and CI while an OCI
release carries acquired image pins and a deployment recipe. Both are scoped
to one selected app environment and use the workspace's provider connection.
[First deployment workflow](../workflows.md#review-deploy-and-verify-the-first-environment)

## Identity and secret management

Keycloak and OpenBao are local to the installation. The workspace owner keeps
the recovery material. OpenBao runtime credentials and sealed key custody stay
in the responsible workspace. Use the role-scoped local setup and recovery
operations. The [OpenBao worker](../../packages/deployments/src/hosting/customer-openbao.ts) contains the
implemented placement, recovery, and migration paths.

App secrets and connection credentials belong in the private workspace's Vault.
Platform records hold nonsecret variables and secret placement metadata. The
worker can deliver a saved secret to its declared app, environment, and
services on deployment. The hub receives no values.
An existing Vault may need its worker policy refreshed. From the secret editor,
use **Verify Vault access** with the existing owner key and recovery file. This
updates the policy without reinitializing Vault or rotating the app's secrets.

### Railway static auto-unseal

The spoke can keep a static seal key on its own Railway OpenBao service.
Review the configuration from the [topology helper](../../packages/workspaces/src/installation-topology.ts)
and preserve the existing Raft volume and node identity. For an initialized
Shamir vault, preserve its original recovery file and a verified backup first.
Complete recovery through the spoke's worker, then verify access after a
restart. Keep a private backup of the original static seal key for recovery.
[Previously verified migration procedure](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/18-hub-and-private-installations.md#railway-static-auto-unseal)

## Private app availability

A release receipt identifies the previously acquired release. Its retained
artifacts support a cold redeploy or restore even when the marketplace is
unavailable. Check the deployed app's current health separately from artifact
availability. [Retained release behavior](22-maintained-releases-phase-three.md)

## Private marketplace connection

Enrollment grants scoped marketplace access to the named workspace. Revoking
the online link ends online authorization and leaves the workspace's verified
local artifacts, receipts, and deployments available. Review those effects
before a disconnect. [Marketplace connection workflow](../workflows.md#connect-the-marketplace-during-guided-setup)

## Private notifications

A spoke routes private application notifications through its own configured
SMTP relay. Account email and notifications share the relay configuration.
The notification workflow applies each user's permitted subscriptions and
verified recipients. [Mail setup](../../docs/MAINTAINING.md#staging-mail-relay) ·
[Notification workflow](../workflows.md#follow-health-notifications-and-activity)

## Verified removal

Review app dependencies, volumes, recovery exports, and the authorized provider
target. Report verified removal from provider inventory and account for any
retained storage. [Removal workflow](../workflows.md#permanently-remove-an-app-or-private-installation)

### Update or remove a private installation

Resume or update the existing launch record and its recorded placement.
A retry reconciles provider state before attempting another operation.
The redesign's [workspace lifecycle mockups](../mockups/README.md#update-the-existing-workspace)
show the result and remaining recovery choices.

The [original rollout record](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/design/reference/18-hub-and-private-installations.md)
retains earlier pilot configurations and acceptance evidence.

#### Proposed Railway project reconnect for updates

An update first uses a current project grant or the owner's verified connection to
the original Railway workspace. The staging hub can also reuse its existing CI
workspace token for a configured team, workspace, project and spoke. This
connection is available only to the owner's reviewed update and retry for that
placement. The adapter verifies the workspace token, verifies the saved Railway
project and checks the reviewed production environment before applying changes.

On the hub’s existing spoke page, show the original Railway project beside
**Reconnect Railway** when an update needs access. Preserve the selected installer
through consent and return to review. If the owner already approved the update,
return to the original operation and reconcile it before retrying.

The active Railway installation adapter requests `project:member` for the
selected project. Compare Railway’s grant readback with the original workspace and
project in the spoke journal. Require exactly one selected project. Keep the
short-lived token in hub memory and show only the authorized resource and expiry.
If Railway includes a refresh token in the exchange, the hub discards it before
passing the response to the project reconnect adapter. The adapter still checks
the access scope and exact project.
The executor also checks the original environment and installer pin at apply and
retry. A release of the adapter without project reconnect support blocks the action.
Launch, removal, domain changes and spoke-local app hosting keep their existing
authorization paths. [Railway scope selection](https://docs.railway.com/integrations/oauth/scopes-and-user-consent) · [Project grant readback](https://docs.railway.com/integrations/oauth/fetching-workspaces-or-projects)

Acceptance covers cancellation, expiry, callback replay, owner or adapter changes,
wrong or multiple projects, broader grants, and a provider interruption after apply.
On staging, select only the original rehearsal project and review the exact
approved installer. Verify the spoke’s Site and API build, data and local sign-in,
then open **Connections → Manage server runners → Server fabrics** and verify
the installer download and command as a spoke owner.

## Proposed spoke-initiated updates

**Draft for review.** A local owner can start and approve an update to a Hub-managed
Platfolio workspace from its own Administration page. The Hub supplies the
eligible releases and applies the approved update to the original Railway project
through the existing workspace update workflow.

### Owner workflow

1. In the spoke, open **Administration → Workspace updates**. Show the installed
   version, deployment control, and last successful check. On open and on
   **Check for updates**, the spoke asks its managing Hub for releases eligible
   for that installation. Show **Up to date** only after a successful check.
   If the Hub is unavailable, show the last successful check and **Retry check**.
   The check is read-only.
2. Choose **Review update** for an eligible release. Use the shared review layout.
   Show the installed and proposed versions, release notes when available, the
   original Railway project and Production environment, and the services that
   will change or be added. Show the immutable package and recipe digests and
   service image digests in the release details. Include applicable readiness
   checks and maintenance blockers. The supported update preserves existing
   volumes, Vault, domains and separately deployed app pins.
3. Choose **Approve and update** from the spoke after local owner verification.
   With a valid Railway grant, the approved review goes straight to the Hub's
   update operation. If Railway access has expired, show **Reconnect Railway**
   on the saved review or operation. An authorized Hub team owner renews access
   to the original Railway workspace and returns to the same spoke record. An
   already recorded approval carries forward when the reviewed scope is still
   valid. A changed installed version, package, placement or expired unsubmitted
   review requires a fresh review.
4. Follow the shared progress page from the spoke. It reconnects to the saved
   operation when the spoke returns after a restart. Show the provider result,
   the verified Site and API build and the private role. Finish the local check
   for sign-in, Vault readiness and existing app pins. The Hub journal reflects
   the same operation and verified result. An authorized Hub owner can use the
   original launch record to check progress while the spoke is offline.

A CI-deployed spoke shows **Deployment control · Repository CI** and its installed
version in Administration. Its repository pipeline continues to control updates
after marketplace pairing. The update check, review and approval actions apply
to Hub-managed installations. [Repository CI deployment guide](../../docs/MAINTAINING.md#deploy-your-spoke-from-github-actions)

### Release and authority boundaries

- The Hub resolves deployment control from the original installation record.
  The managed launch journal authorizes this workflow for its recorded target.
  Offer only verified releases on the installation's eligible release track.
  Apply the existing team grants for custom packages and withdrawal rules.
  Marketplace enrollment and optional Hub sign-in carry their own scopes.
- Delegate update approval through a dedicated, revocable binding for the exact
  Hub-managed installation. The trusted installer places the private Ed25519 key
  in the spoke's deployment secret storage and keeps only the public key in the
  verified launch journal. Older spokes can receive the enabling release through
  their existing Hub updater. The spoke verifies the Hub's review before displaying
  it. The local API verifies the current owner and sends signed approval proof
  tied to the installation, current and proposed pins, target, review digest and
  expiry. The binding conveys installation authority for this update path. The
  opaque local actor reference supports audit. Private app inventory stays on
  the spoke. The Hub records the proof and provider authorization in its
  existing update journal.
- Check release eligibility when saving and approving the exact review. Before
  the first provider write, verify the installed pin, the approved package and
  the recorded target. Serialize Hub and spoke requests for the same installation.
  Repeated approvals or a lost reply recover the same operation. Reuse the
  existing reconciler and its original pin for an approved retry.

### Finish a Hub-originated update

An older update approved from the Hub can already be applied without a local
managed review. The still-authorized approving Hub team owner opens that
operation and confirms local owner access, Vault readiness and the app pins
after checking the private workspace. The Hub reads the exact running site and
API revision again and records the owner's confirmation against the saved
operation and package. This path changes only the verification record and does
not need Railway permission or a new installer. The spoke-originated signed
verification flow keeps its existing checks.

### Contract and acceptance

This workflow reuses the Administration, review and operation routes. Verify
the OpenAPI and MCP changes with the implementation in the staging PR.
[Sitemap](../sitemap.yaml) · [OpenAPI](../openapi.yaml) · [MCP](../mcp.yaml)
· [Route mockups](../history.md#26-update-the-spoke-itself)

| Interface | Exact change |
| --- | --- |
| Spoke HTTP | `getWorkspaceUpdates` returns owner-scoped deployment control and availability. `planWorkspaceUpdate` saves one exact review. `verifyWorkspaceUpdate` records server-verified local checks from the owner session. |
| Shared HTTP | The existing plan read, approve and apply operations and the operation read and retry operations use the saved local scope. The update review returns exact release and target details. Progress reports whether it is applying, waiting on Railway or the local owner, verified, or needs attention. |
| Hub HTTP | `getManagedWorkspaceUpdates`, `planManagedWorkspaceUpdate`, `applyManagedWorkspaceUpdate`, `getManagedWorkspaceUpdateOperation`, `retryManagedWorkspaceUpdate` and `verifyManagedWorkspaceUpdate` use the exact installation binding and original managed journal. |
| MCP | `platfolio_get_workspace_updates` exposes owner-scoped status. Review, approval, apply, progress and retry on the new local records use the browser. |
| Railway continuation | An authenticated Hub team owner renews the existing grant. The Hub returns to the verified spoke origin and the same local review or operation. An expired grant before submission returns to review. A grant that expires during an applied operation returns to that operation. |

Prove the flow on a Hub-managed test spoke. Check the current version, review an
eligible signed release, approve locally, reconnect Railway if required, and
resume after a restart or lost reply. Confirm unchanged project and volume IDs,
and verify local access, Vault and app pins. Exercise an unavailable Hub, a stale
review, a revoked binding, non-owner access, an expired Railway grant and a
competing Hub request. Pair a CI-deployed spoke and verify in both its UI and
HTTP response that it retains repository deployment control. Exercise its
repository update path. Reuse the reviewed
[workspace lifecycle mockups](../mockups/README.md#update-the-existing-workspace)
for the shared review and progress layouts.
