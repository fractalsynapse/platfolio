# Platfolio hub and private installations

The hub and private workspaces share Platfolio release artifacts and Cordis
capabilities. They have separate deployment authority, Keycloak, OpenBao, and
data. The [design guide](../design.md) and [workflows](../workflows.md) describe
the redesigned screens.

## Installation roles

| Role | Deployment authority | Shared responsibilities |
| --- | --- | --- |
| Hub | The maintainers' CI deploys the hub. The hub's product launcher deploys private Platfolio from the pinned OCI installer. | Marketplace discovery and acquisition, optional central identity, commerce, public proposals and published releases |
| Private | Each workspace has one production deployment under D86. Its local teams manage their own apps and app environments with their selected provider connections. | App operations, local sign-in and secret custody, private registry content, private feedback, and recovery |

The private Platfolio installer is distributed separately from marketplace app
listings. The maintainers use the same kind of private workspace for their
internal applications. The [hub release runbook](../MAINTAINING.md#official-hub-and-private-spoke-release)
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
Railway layouts. See the [historical launch and removal record](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/docs/design/18-hub-and-private-installations.md#browser-launch-and-app-removal)
for those results.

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
[Previously verified migration procedure](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/docs/design/18-hub-and-private-installations.md#railway-static-auto-unseal)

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
verified recipients. [Mail setup](../MAINTAINING.md#staging-mail-relay) ·
[Notification workflow](../workflows.md#follow-health-notifications-and-activity)

## Verified removal

Review app dependencies, volumes, recovery exports, and the authorized provider
target. Report verified removal from provider inventory and account for any
retained storage. [Removal workflow](../workflows.md#permanently-remove-an-app-or-private-installation)

### Update or remove a private installation

Resume or update the existing launch record and its recorded placement.
A retry reconciles provider state before attempting another operation.
The redesign's [workspace lifecycle mockups](mockups/README.md#update-the-existing-workspace)
show the result and remaining recovery choices.

The [original rollout record](https://github.com/fractalsynapse/platfolio/blob/e35ba082c64af6dbdd4a7e91de941f3e2a4f3f98/docs/design/18-hub-and-private-installations.md)
retains earlier pilot configurations and acceptance evidence.
