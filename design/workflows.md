# Platfolio service design guide

This guide describes what people are trying to accomplish, the shortest useful path through the service, and the evidence that tells them they are done. Use it with the [product design guide](README.md) and the [approved public mockups](mockups/README.md#public-design-baseline) to review the signed-in pages and the draft sitemap, API operations, and MCP tool language.

1. [Discover Platfolio and get access](#1-discover-platfolio-and-get-access)
2. [Create and prepare a private workspace](#2-create-and-prepare-a-private-workspace)
3. [Choose a platform and get an app running](#3-choose-a-platform-and-get-an-app-running)
4. [Operate a portfolio day to day](#4-operate-a-portfolio-day-to-day)
5. [Connect apps into a larger system](#5-connect-apps-into-a-larger-system)
6. [Build, retain artifacts, and ship changes](#6-build-retain-artifacts-and-ship-changes)
7. [Recover, move, or leave](#7-recover-move-or-leave)
8. [Publish platforms and manage marketplace access](#8-publish-platforms-and-manage-marketplace-access)
9. [Give feedback and guide development](#9-give-feedback-and-guide-development)
10. [Repeat and automate the same work safely](#10-repeat-and-automate-the-same-work-safely)

[Walkthroughs for review](#walkthroughs-for-review) · [Decisions from the workflow review](#decisions-from-the-workflow-review)

## What the service must make easy

A newcomer can understand what Platfolio does before creating an account. A first-time owner can launch and manage a private Platfolio from the hub, then get an app running on a supported hosting provider. A developer can bring the same Docker Compose definition they use for their project. A publisher can ship a reproducible release. An operator can tell what is running, what depends on it, what will change, and how to recover. Each path should make the user's next decision apparent without asking them to learn the entire platform up front.

There are two places a person can work. The **hub** is where a team discovers, publishes, and acquires releases, participates in public proposals, and launches and manages its private Platfolio installations. The hub itself is delivered by the maintainers' CI/CD. The only deployment a hub user can launch is the dedicated Platfolio spoke package. A **private workspace**, or **spoke**, runs in its owner’s Railway account. Hub-launched spokes run in production. Repository CI can deploy separate staging and production environments in one project. The spoke's local teams control their apps, environments, access, credentials, private artifacts, and operating records. That separation gives teams privacy and freedom to choose where to run their workloads as more providers become available. An app is an installed platform, including a background worker or shared service. A release is a reusable, immutable version a publisher offers. An environment is a specific running target with its own configuration and evidence. A provider workspace is the hosting account boundary selected during authorization. [Hub and spoke roles](reference/18-hub-and-private-installations.md#installation-roles) · [Object model](reference/17-object-model.md)

### How to use this guide

The numbered workflow groups run from discovery through operation, publishing, and retirement. Start at the entry condition for the goal you have. The fastest safe path is the default. Decisions that expand access, change production, move money, or destroy data get an explicit review. Every flow ends in an observable result or a named blocker. The design also gives returning operators a direct way into the same flow with the context they already have.

| Boundary | What to assume during review |
| --- | --- |
| Hub and existing private workflows | These journeys draw on the running product and its earlier acceptance evidence. Actual actions depend on role, connected systems, installation version, provider support, and enabled features. |
| Local development and acceptance | Maintainers develop and validate Platfolio on local Docker Compose before staging. Developers can run their own apps locally with the same Compose definition they bring to Platfolio. Running a local Platfolio hub is an optional development activity. |
| Hosted execution | Railway is the current hosting baseline. Standard Docker Compose is the input. Each target has a verified capability set. GPU workloads and bare-metal hosting through an SSH integration are planned capabilities. |
| Integration catalog and recovery | Central discovery of compatible integrations and shared services, automatically configured spoke registries, and continuous backup policies are workflow requirements. Existing connections, registry flows, and staged restore evidence are starting points. |
| Ecommerce | Production ecommerce is disabled in 0.9.0. Paid acquisition, development subscriptions, and connected seller flows below are staging sandbox or later live journeys, with their own rollout gates. Free catalog and hosting paths come first. |
| Automation | GitHub Actions and the scoped support worker already perform defined jobs. Product-wide MCP, cross-installation fleet controls, and voter previews are design work where noted. |

### Shared rules for every journey

- **Carry the target through the task.** Keep the installation, team, app, and environment visible wherever they matter. Starting with a catalog listing, invitation, provider consent, or saved operation should return the person to that exact authorized task. Changing scope rechecks permissions and pending actions.
- **Ask for prerequisites at the point of use.** Guide the owner through the missing step that prevents progress and resume automatically when it can be verified. A visitor can browse before joining. A buyer can see compatibility and prerequisites before starting setup. An operator with existing authorization can proceed directly to a scoped review.
- **Resume the same work.** Record the target and intent before handing off to a provider. When a tab closes or a response is lost, recover the record and read the provider's evidence. Retry a specific failed step after reconciliation. Keep safe input and approved pins through recoverable failures.
- **Distinguish progress from outcome.** The person should see whether work is waiting for them, queued, applying, verifying, healthy, failed, or uncertain. Include the source and age of evidence. A completed build, an applied deployment, and verified application health are separate observations.
- **Keep authority and data in the right place.** Apply the same rules to every client. Local membership authorizes private access. Show, deliver, or retain credentials only at the responsible boundary. The hub sees the minimum data needed for the operation or public listing. Preserve scoped audit history without recording secret values or exposing other teams' records. [UI architecture](../docs/ui-architecture.md) · [Identity boundaries](reference/05-identity.md)

## 1. Discover Platfolio and get access

### Understand the product and choose a path

A visitor arrives at the homepage, a shared listing, or a help article. Explain the result in plain language. Platfolio helps teams run and connect apps privately in a hosting account they choose from the supported providers. Make **Explore platforms** the primary action and **Run private Platfolio** the direct path for someone ready to set up their workspace. Tell them Railway is the current provider, when they will connect it, and which charges come from the provider. A visitor who starts from a listing keeps that selection through setup. **Done when** the visitor can browse publicly or start a private launch without learning the terms hub and spoke.

### Browse and compare platforms

Let visitors search and compare catalog entries before sign-in. Give each listing a clear publisher, kind, release, terms where available, and known prerequisites. A **starter template** gives the team source code and a CI/CD starting point. A **shared service** takes on a repeatable job for one or more apps. A **hosted application** is a ready-to-run product people use. A background service may run without an endpoint or shared credentials. Show the expected setup, deployment inputs, maintenance coverage, and support contact where these exist. Keep a selected release through sign-in and return directly to the acquisition decision. **Done when** the visitor knows what they are getting and whether it fits the intended workspace. [Catalog and release variants](reference/20-platform-catalog-phase-one.md)

### Register, sign in, or recover access

The sign-in and confirmation screens carry the selected light, dark, or system appearance into Keycloak.

On the hub, a new person registers and verifies the address they will use to sign in. Resume the intended listing, invitation, or workspace after verification. If verification opens in another browser, confirm the result and offer a direct sign-in that resumes the original task. The managed spoke defaults to local administrator-controlled access and can use an explicitly enabled public registration policy where supported. Existing sessions open the intended destination. Expired sessions go directly to sign-in. **Forgot password** sends recovery through the appropriate installation to an eligible verified address. If the spoke has no working mail relay, give the local owner a recovery explanation and a way to resolve that prerequisite. **Done when** the person is signed in to the intended installation and their access is checked there. [Account and identity design](README.md#accounts-teams-and-profiles) · [Identity](reference/05-identity.md)

### Seven-day browser inactivity policy

An active first-party browser session covers reviewing, approving, and applying
workspace or app changes, fleet actions, recovery, and a scoped temporary
password reveal. Keep the explicit owner decision where the task requires one.
Separate provider consent still uses the selected provider’s browser.

Expire the Platfolio session seven days after the last verified interactive
activity. Background polling and worker activity do not renew it. After expiry,
sign in once and resume the exact authorized submitted action while its review
remains valid. If the action or approval expired, reopen the same scoped review
with its evidence. Explicit sign-out and issuer revocation end access. Password
changes use the identity issuer’s own verification flow.

Platfolio renews a valid identity session through OIDC and stores the renewal
credential in the installation-local session store. Keycloak’s online session
has a 30-day maximum lifetime. Password changes, account disablement and
sign-out remain governed by the identity issuer. Never substitute
a stored password or an agent credential for a user session. Add no production
release or merge authority.

[Browser and authority review](mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/review.md#proposed-session-policy)

### Create, join, and switch teams

Show invitations and existing teams together on the person's first signed-in home. An invitee proves the invited address and explicitly accepts membership. Registration and invitation acceptance are distinct points of progress. A user with no team can create one and becomes its owner. Reuse the available team context when the person starts from a listing or launch. Preserve the selected task while the user creates or joins the team. On switching installation or team, offer an equivalent destination only when it exists and the user has access there. **Done when** the team, the person's role, and the next permitted action are clear. Invalid or revoked invitations lead back to the inviting owner for a new one.

On the dashboard, show each team's configured logo or a stable team mark. Include the role, original invitation time and expiry when available. Reviewing an invitation never accepts it. Private workspaces default to the Platfolio mark. In the hub workspace details, the owning team's owners can upload an image, link an HTTPS image or restore the default. Keep branding separate from deployment and credential access.

On the hub dashboard, open a team, review a particular invitation, or go directly to a private workspace. Show the owning team and current status on a workspace row. An unfinished launch opens its setup record. Existing installations open their own sign-in and access flow when needed. On the private dashboard, keep team links local and surface recently opened app environments when the person still has access. With no team or invitation, offer **Create team**, the verified address to share with an inviting owner, and marketplace browsing. [Dashboard mockups](mockups/README.md)

## 2. Create and prepare a private workspace

### Launch or resume a spoke from the hub

A hub team owner chooses **Launch private workspace** from the team’s **Overview**. Ask for the workspace name and Railway target. Review the pinned Platfolio package and the resources for its single production deployment. Connect Railway at that point if no compatible grant already exists. Review the exact target and permissions before provider consent, then return to the same launch record. An expired approval restarts authorization against the same scope. An uncertain provider response is reconciled against the original project before submitting again. **Review launch** on the team overview opens that existing record and shows the next action. Give the owner the verified provider address and offer custom DNS as a separate step. Keep that address available while the custom hostname’s DNS, HTTPS, and sign-in are checked. **Done when** the private installation is healthy and the owner can open the right workspace with its one-time first-sign-in credential. [Launch and enrollment](reference/18-hub-and-private-installations.md#launch-and-enrollment) · [Browser launch](reference/18-hub-and-private-installations.md#browser-launch)

The [shared installation provisioning draft](../docs/architecture.md#shared-installation-provisioning-draft) keeps this launch and resume workflow as one wrapper around the provisioning capability that CI also uses for the hub. The selected release, role, target, and authority travel together through provisioning and verification.

A hub team with the approved Server integration can launch a private workspace on its own Linux host. From **Connections → Server runners → Server fabrics**, the team owner downloads one signed installer per host. The operator runs it from the host’s local sudo session. In Server fabrics, the owner compares the terminal fingerprint and approves the registration. TLS and health readback make the runner eligible for fleet placement. After launch, the operator retrieves the first-sign-in credential from a private terminal on the server. [Server runner setup and requirements](../docs/MAINTAINING.md#private-server-runner) · [Runner mockups](mockups/README.md#hub-server-runners-draft)

The [discovery-first workflow](reference/31-server-runner-fabric.md#discovery-first-setup)
starts at **Connections → Manage server runners → Server fabrics** on either
installation. **Add a server** provides a private installer per host and the command to
run it locally. The owner uses the terminal fingerprint to approve the exact reported
facts and verifies TLS and readiness before the host can take work.

For the [private fleet ingress proposal](reference/31-server-runner-fabric.md#proposed-private-fleet-ingress-and-attested-workspace-releases),
review the shared suffix in **Fleet access**, add the displayed wildcard record to
the private resolver and verify ingress TLS. Launch private Platfolio shows the
verified release and stable workspace addresses. When the gateway or manifest is
waiting on evidence, the launch review identifies the first blocker.

To add [automatic gateway failover](reference/31-server-runner-fabric.md#proposed-automatic-private-ingress-failover),
review a reserved floating IP and the discovered gateway members in **Fleet access**.
Point the fleet wildcard at that IP, then verify gateway TLS and standby readiness.
An eligible standby takes over the same endpoint automatically. Check the active
gateway and any degraded redundancy from the same page.

The [shared Server fleet proposal](reference/31-server-runner-fabric.md#proposed-shared-server-fleet) gives one inventory to a fleet owner and lets authorized hubs and spokes place workloads in it. Owners review one-use enrollment and fleet access in the browser. Workload placement uses fresh capacity and one fenced reservation across participating installations. A Marketplace activation assigns a native update to each server, and the separate proxy keeps its last verified configuration during runner recovery.

The [runner sign-in proposal](reference/31-server-runner-fabric.md#runner-sign-in-and-continuation-proposal)
uses the current owner session to download another copy of a current fleet installer.
Creating or replacing a grant uses the current owner session. If that session expired,
the same browser resumes an eligible submitted action and starts the download on return.

The [draft fleet DNS authorization](reference/31-server-runner-fabric.md#bootstrap-with-temporary-dns-authorization) adds temporary provider consent for the approved hub rollout target. A spoke owner can connect the provider for ongoing DNS work with a refresh grant in that spoke's Vault. Bootstrap and recovery can begin before a spoke is online.

### Proposed browser owner setup for Server-hosted workspaces

From the hub workspace record, the original verified owner sees the verified private
Site, API, Identity and Registry addresses and the fleet wildcard DNS record. Existing
fleet ingress maps these names through the shared endpoint. If DNS or TLS is pending,
show the first blocker with a link to Fleet access. An address is ready only after its
routing and TLS checks have passed.

**Open owner setup** resumes after fresh hub sign-in in the same browser. The browser
submits the short-lived ticket to the verified private Site. The local installation checks
the placement and owner binding, consumes the ticket, and lets the owner set a password.
The initial password stays on the local installation until it is retired. Confirm access
using the new local password and return to the ordinary mail and Vault setup.

For a hub outside the private network, the runner reads the current bootstrap state
from the local spoke and reports it in its signed fleet observation. The hub accepts
fresh evidence only for the verified placement and current binding. The private
spoke checks that the credential is still active before redeeming the ticket.

Rehearse from a fresh Server deployment and from an existing deployment that still has
its bootstrap credential. Check wrong owners, stale placement, another Site origin,
replay, and a lost response. Verify that setup refuses an installation whose owner
has already changed the password and that the four addresses remain correct after
gateway handoff. Keep the ticket and passwords out of URLs, logs, and Marketplace data.

### Proposed shared first sign-in for private workspaces

Use one **Workspace access** section on the hub workspace record. Show
**First sign-in** for the Platfolio owner and **Identity administrator** for
Keycloak. Opening a verified sign-in destination opens a new tab and keeps
the workspace record available. The initial owner signs in
with their verified email. The administrator uses `admin`. Each has a
separate temporary password and uses Keycloak’s normal required password
change. The owner then continues to mail and Vault setup.

The original verified owner uses their current hub session. If it expired,
resume the handoff after sign-in. Both
providers open the shared credential disclosure in a new tab and continue
to Keycloak within that tab. Railway uses the existing first-party
disclosure. For Server, the browser transfers the handoff by POST to
the private Site, which presents the shared disclosure. The hub sees status
from the current runner. Workspace credentials stay inside the private
installation and are delivered from the private Site to the owner's browser.

Show each account’s blocker and completion separately. If the managed
credential was retired, offer ordinary sign-in instead of a reveal.
If local proof is stale, keep the action unavailable until it is verified
again. When an existing installation has an unmanaged administrator,
offer its verified console and normal account recovery. Keep current
passwords across update and rollback. Existing setup sessions may finish
under the contract they started with.

[Review explorer and testing evidence](mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/review.md)

### Complete first sign-in, mail, and vault readiness

On the hub, show first sign-in as complete once the private workspace reports
that its temporary password has been retired. A live password still requires
recent hub sign-in and the browser that first claimed it.

Show a short installer version and the verified workspace address on the hub. Keep the exact package reference for review and support. Selecting **Show temporary password** takes the owner directly through hub confirmation when needed and returns to the password dialog. The original setup browser can retry an interrupted reveal while the temporary password remains active.

The local owner signs in with the temporary credential, changes the password, and verifies the installation's SMTP relay. Mark required inputs before submission. Use TLS on port 465 and STARTTLS on port 587, and ask for encryption only on a custom port. Show the active host, port, and account afterward. Explain up front that preparing the vault requires both the owner key and the encrypted recovery file. The owner downloads a new key or selects an existing Platfolio owner key, then saves this workspace’s encrypted recovery file after initialization. Keep the recovery file separate from the owner key and identify which workspace it belongs to. Verify worker access before continuing and retain the recovery path after a restart. While setup checks run, update progress automatically. Verified completion returns to the appropriate setup step. A failed check explains what to correct and links back to that step. Once mail works, account email and app notifications share that installation's relay. **Done when** local access and recovery have working prerequisites, the provider worker can use its local vault, and the initial password has been retired. [Private identity and secrets](reference/18-hub-and-private-installations.md#identity-and-secret-management) · [Mail operations](../docs/MAINTAINING.md#staging-mail-relay)

### Connect the marketplace during guided setup

Offer **Connect to the Platfolio marketplace** as a checkbox during first-time setup. Show the hub team and private installation that will be linked. After the authorized owner confirms, Platfolio issues and redeems the enrollment handoff behind the scenes, and reports whether the connection is verified. If permission or verification fails, explain the missing step and resume from the same setup. A spoke can connect later from its workspace if the owner skips this choice. Show the connection and any free receipt as separate outcomes. A revoked marketplace connection stops new hub grants. Running apps, acquired records, and verified retained copies stay under spoke control. **Done when** the spoke can read the authorized catalog and the owner can tell which team and installation were joined. [Marketplace connection](reference/18-hub-and-private-installations.md#private-marketplace-connection)

For a spoke deployed by repository CI, start pairing after local sign-in and Vault
setup. A verified hub account chooses an existing team it owns and approves
marketplace access for the displayed workspace. The spoke verifies the
connection in the background and continues to work while enrollment is pending.
Repository CI retains authority for installation updates. [Pairing contract](history.md#independently-deployed-spoke-marketplace-pairing)

### Discover an integration and reuse its connection

Use the [first-party integration journeys](reference/30-integration-journeys.md) for the task-specific entry points, verification, and [hub and spoke mockups](mockups/README.md#first-party-integration-journeys). Marketplace shows activation. Connections shows provider authorization. The task itself offers the next action and returns to the original scope after authorization.

Browse a central integration catalog by purpose, including **Hosting**, **Source control and CI**, **DNS and domains**, **Container registries**, **Identity**, **Backup storage**, and **Support and AI**. Surface the relevant category and compatible choices inside the task that needs them. Railway, GitHub, Cloudflare, Codex, and Server have different jobs and availability. Show what an integration does, which environments it supports, who maintains it, and the access it needs before connection. Keep service listings in the platform marketplace, where teams look for something to deploy or use.

In a spoke task, prefer a verified existing connection that covers the team, resource, and action. Offer setup only if a usable one is missing. Infrequent steps guide the owner through consent and verification, then return to the current app and environment. Set up each connection once per required account or permission boundary and reuse it across eligible apps. Different teams or environments can require separate grants. The spoke holds its own connection configuration and secrets through its approved custody path. The hub catalog distributes integration descriptions and compatibility information. **Done when** the action resumes with a verified, appropriately scoped connection and another eligible app can reuse it.

Approved Cordis plugins and adapters implement these integrations. First-party plugins can run in-process and third-party or tenant extensions use the isolated out-of-process contract. Catalog availability reflects reviewed capabilities, supported versions, and operator policy. Extension installation, updates, and removal show the requested scope and affected operations. This gives users a supported extension path alongside unchanged Compose imports. [Cordis extension boundaries](reference/10-cordis-kernel-and-extension-seams.md) · [Decision register](reference/01-product-and-decisions.md)

### Rehearse a staging integration candidate

This proposed workflow starts with Server. Run the configurable three-runner
scenario locally with a real private workspace workload. Build from an exact
green staging commit and validation run. In staging Administration, verify
and admit the build receipt for the rehearsal team. From **Marketplace →
Installed**, the team owner reviews and applies the exact Server candidate.
The build verifies each native publisher signature and signs the file
digests. Admission checks that evidence and streams the immutable files to
verify their digests.
Follow **Fleet update**, probe the spoke through shared DNS and TLS, then
review and apply rollback to the retained predecessor. **Done when** the
upgrade and rollback both have verified native and proxy pins on the selected
runners, and the existing spoke meets the configured HTTPS availability
budget. [Draft mockups](history.md#staging-integration-candidates-draft) ·
[Rehearsal inputs and evidence](reference/30-integration-journeys.md#configurable-three-runner-rehearsal)

#### Automatic staging delivery

Notify the maintainer when a staging PR is available for review. A routine
staging PR on green checks can merge and trigger its deployment immediately.
After the exact staging workflow concludes green, the configured staging hub
reconciles its signed candidate receipt and attestation. Reuse the verification,
compatibility, predecessor, scope and readiness checks before admission and
activation. The policy pins the repository, workflow, branch, installation,
package, team, fleet, and existing rehearsal spoke. Each attempt records one
operation. Missing or stale readiness evidence and a temporarily unavailable
workspace handoff retry within the rollout deadline. A changed target,
superseded build or failed runner stops the attempt and shows the first blocker.
A staging merge with CI skipped still advances the branch. If it supersedes a
signed build before discovery, that build has no delivery operation. Use the
next successful staging push whose signed build matches the current branch
when recording automatic acceptance.

The enrolled updater verifies the native and proxy pins for each runner. For
mixed builds, advance the configured rehearsal spoke only after the fleet
has verified and the signed workspace release matches the same commit. Check
HTTPS and the expected workspace build after the update. If the exact signed
installer is already verified on the reviewed placement, reuse that result.
Keep previous artifacts and report a failed update with recovery evidence. The maintainer
gives the final decision on production PRs to `main` and production releases.
This policy grants the staging reconciler only the configured rehearsal
scope. [Draft screen states](history.md#staging-integration-candidates-draft)

### Deliver runner updates to an enrolled host

The owner approves the Server release through the existing Marketplace flow.
The host updater asks the owning installation for work using its enrolled key.
For an eligible assignment, it makes a separately signed request for each
part of the exact native package and its retained predecessor. The artifact
service resolves private storage internally. The host checks the admitted
digest and publisher signature, saves the rollback bytes, and starts the
native update only when the existing fleet and health checks allow it.

Ship the updater and its trust root with the initial installer. Persist the
updater, enrollment, and trust data independently of the runner package.
Update the updater and rotate publishers through a release signed by the
already trusted authority. To transition an existing fleet, first deliver
the relay-capable updater through a release the installed updater can already
verify. Use a trusted signing or pre-authorized recovery path for this bridge.
Once the new updater has verified relay downloads, retire the host's direct
storage reader and its saved grant. The operator's only action is the normal
release approval. **Done when** a three-runner test upgrades, restores the
reviewed predecessor, and downloads a different authorized artifact using
just the enrolled identity, including with the runner's direct storage
access blocked. Also exercise a revoked runner, a different assignment or
platform, mismatched bytes, expired proofs, and independence from the
workload being hosted. [Staging candidate design](history.md#staging-integration-candidates-draft)

### Inspect, repair, or disconnect an integration

A team owner opens the existing GitHub, hosting, registry, or marketplace connection to see its authorized target, the last verified contact, and which operations use it. If access has expired, put the Railway reconnect action beside the message on the affected workspace. Reauthorize the original scope and return to the same record to resume the blocked work. If the owner chooses to disconnect, preview the jobs, reads, or future deployments that will lose access. Revoke at the system that holds the authorization where applicable and verify the resulting connection state. Preserve deployment records and record any job that still needs reconciliation. **Done when** the blocked action can continue using the intended grant, or the owner can verify revoked access and understand which work is affected. [Connection and grant custody](reference/18-hub-and-private-installations.md#where-data-and-authority-live) · [GitHub execution](reference/04-execution-plane-github-workflows.md)

On a private spoke, set up Railway with a workspace token once and reuse it for eligible apps. Show the Railway workspace and the token's workspace-wide access before the owner saves it. Send it encrypted to the spoke's worker, verify the scope, and keep it in the local Vault. Resume the saved task when the connection verifies. Show rotation due and offer replacement from the same connection if operator action is needed. An existing working OAuth connection can be used until the owner switches. Hub-managed Platfolio launches and updates continue through the hub's separate Railway authorization. [Private Railway access contract](history.md#open-app-destination-and-private-railway-access) · [Railway token types](https://docs.railway.com/integrations/api#choosing-a-token-type)

**Proposed token discovery.** Start at the Railway connection or the app task requesting access. Paste a workspace token, select **Check token**, then confirm the workspace named by Railway. The spoke saves it in its Vault and returns to the originating task if there is one. To replace it, start from the connection's **Replace token** action. The name can change in Railway while the verified workspace ID stays pinned. A replacement for a different workspace leaves the existing grant active. For a different target, use the existing disconnect impact review, then make a fresh connection. [Click-through and acceptance](history.md#railway-workspace-token-discovery-draft)

When an owner changes the repository selection for an installed GitHub App, open GitHub in a separate tab. GitHub keeps edits to an existing installation on its settings page. The original Platfolio connection stays open and rechecks the authorized repositories when the owner returns to it. When setup started from an app import, continue that same import as soon as repository access is verified. The workspace banner icon links directly to the workspace overview.

### Update the spoke itself

Start from the original launch journal. Review the installed release and the new spoke package for that private workspace. Reauthorize the original hosting target if needed. After applying, check the new site and API build, installation role, and local identity and secret-storage readiness. Keep data and configuration in place for the supported in-place update path. Database and OpenBao image changes follow the documented maintenance procedures for those services. **Done when** the workspace reports the intended release and existing apps and local access still work. [Spoke update and removal](reference/18-hub-and-private-installations.md#update-or-remove-a-private-installation)

**Proposed spoke entry.** A local owner opens **Administration → Workspace updates**, checks the managing Hub, reviews the eligible release and approves from the spoke. Follow the same saved operation through Railway reauthorization and local verification. A CI-deployed workspace identifies **Repository CI** as its deployment control. [Draft owner flow and authority](reference/18-hub-and-private-installations.md#proposed-spoke-initiated-updates) · [Exact contract and route mockups](history.md#26-update-the-spoke-itself)

## 3. Choose a platform and get an app running

### Start a new source project from a starter template

The owner chooses a pinned source release and a destination they control. Show the source commit, included services, Compose file, platform settings, and CI/CD materials. Let the owner choose a destination repository and authorize only the repository needed for setup. Review the changes the initial workflow or install PR will make. Once the project is created, its own repository and pins govern development. The owner can go straight to a hosted deployment or use the included Compose instructions for local app development. New starter versions can be reviewed as changes to adopt. **Done when** the owner has the source, a reachable CI/CD path, and a clear next step to deploy. [Catalog variants](reference/20-platform-catalog-phase-one.md) · [Execution workflows](reference/04-execution-plane-github-workflows.md)

For a team with an approved GitHub organization, Add app offers to create a repository from the selected starter. Enter an app name and repository name, review the complete organization/repository address, visibility, pinned release, and included workflows, then approve creation in Platfolio. Private is the default. GitHub authorization is needed when the organization first connects or grants repository creation. The saved review returns to the same team and starter. The operation links the new repository and the verified commit, then offers environment setup. An occupied name returns to the form. An interrupted create or seed resumes the same recorded repository. Owners can also select an existing authorized empty repository.

### Bring an existing Compose project

**Proposed journey.** Start at **Apps → Add app → Import Docker Compose**. Enter an app name and use its suggested URL name unless you need a different one. Choose a GitHub repository and an existing Git tag. Platfolio finds likely Compose files in the tag and selects `compose.yaml` when available. Choose a different file for production or a subproject. Open **Compose options** for ordered overrides, profiles, or a relative path when discovery is incomplete. GitHub authorization returns to the saved import. A single uploaded Compose file can also deploy declared registry images privately. Connect matching tagged source to publish it later. [Compose-to-release contract review](history.md#proposed-compose-to-release-contract) · [Docker Compose merge rules](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/)

**Proposed maintainer defaults.** Include `.platfolio/hosting.yaml` alongside the selected Compose source. A private workspace detects it at the chosen tag or accepts it alongside a direct upload. If the file needs a correction, keep the selected source and offer a way to recheck or continue without defaults. In Configuration, show whether each setting came from Compose, the maintainer file, or a saved workspace override. Review the resulting services and inputs together. [Draft contract and screens](history.md#proposed-maintainer-hosting-defaults)

**Inspect Compose** finds services, dependencies, ports, mounts and required inputs. In **Configure deployment**, review the selected source next to its hosting settings. Platfolio suggests an image source and compatible mappings. Add missing input names here, save values through Configuration or Vault, and review development-only settings that need a different startup, storage, exposure, or service placement when hosted. Block on the exact unresolved setting when translation is unsafe. Keep the team's original Compose in Git. Use **Change source** under **Configuration → Deployment definition** to save a later tag or changed Compose as a candidate for the same app.

Show a compatible target when a requirement such as a GPU cannot run on the selected provider. Moving an existing deployment also needs a verified data and DNS migration path.

**Prepare images** starts or resumes private work. Platfolio builds from the selected tag, collects declared registry images, or reuses a publisher image verified against the tag and service, then confirms each exact image in the spoke registry. Show the current status for each service and highlight the first blocker with the way to fix it. During active work the shared progress page updates automatically. Return to the saved configuration when the images are ready and make **Review deployment** the next action. When the saved images are already verified, go directly to review. The owner separately reviews and applies the deployment. **Done when** the provider is verified on the reviewed images, or the owner can fix the named blocker from the same task. [Compose and hosting screens](mockups/README.md#compose-to-release-candidate)

A background worker can stay private without a declared port. Its review shows the pinned image and any mounted storage, and the deployment verifies that the provider reports that image running. Choose a declared TCP container port for public HTTPS. UDP ports stay in the original Compose source and are available for private service traffic on Railway. [Railway public networking](https://docs.railway.com/networking/public-networking) · [Railway private networking](https://docs.railway.com/networking/private-networking/how-it-works)

Named storage can use either Compose volume syntax. Choose a new disk or a verified existing disk for the declared mount. If the hosting target cannot preserve a mount option such as read-only access or a subpath, inspection names the service and mount before you can approve deployment.

When you reopen Configuration, select an existing disk from the verified options for that app, environment, service, and mount. If the provider cannot confirm the inventory, keep the saved selection visible and explain what to check. Both saving and applying verify the exact disk again.

### Acquire and prepare a shared service or hosted application

A spoke owner selects an exact free or covered release and sees which team is acquiring it. Explain the difference between **Acquired**, **Ready to deploy**, and **Running**. For a shared service, show its contract or explain that it operates independently. If an eligible running service already meets the need, offer to connect it. For a hosted application, show its use, public entry point when applicable, and operational prerequisites. Record the acquisition, verify the recipe and exact image identities before provisioning, and prepare a verified registry copy when the deployment or recovery policy calls for one. A person who already has the required version resumes from the same receipt. Missing coverage, enrollment, or an unverified artifact leads to that prerequisite. **Done when** the same release and receipt can be read back in the intended spoke and the app is ready for review. [Receipt-backed installs](reference/20-platform-catalog-phase-one.md) · [Retained releases](reference/22-maintained-releases-phase-three.md)

On the acquired release’s preparation page, use **Use a saved app** to select a
draft from the same listing before its first deployment. Verify the replacement
release, then review hosting and services again on the same app. The original
receipt and deployment review remain available for reference.

### Resize a running Railway service

From **Configuration → Hosting settings**, select a running container and enter its memory limit per replica in MiB. **Review memory change** shows the old and requested limits for that service and the current image. Applying the review keeps the image and CPU limit and redeploys only the selected container. If the deployment or its provider limits changed, request a fresh review. **Done when** Railway reports the requested memory limit and Platfolio verifies the replacement deployment against the same image and project. [Configuration and review](history.md#34-review-deploy-and-verify-the-first-environment)

### Review, deploy, and verify the first environment

Choose the app name and target environment. Reuse a compatible authorized hosting connection or guide the owner to connect a supported provider at this step. The spoke verifies the provider workspace or project and the grant it will use. Show the source or release pin, planned services, public exposure, dependencies, and required configuration before applying. Help the owner fill missing inputs or connect a shared service, then return to the same plan. The customer runner or provider integration applies the approved plan. On the result, show the deployed version and provider observation, then the app's health or worker readiness. Offer an **Open app** action when the environment has a reachable destination. For a background worker, show how to confirm it started and is processing as expected. **Done when** the intended environment is verified against the selected pin and its service checks. [Launch and app verification](reference/18-hub-and-private-installations.md#hosted-starter-launch)

**Proposed recipe inspection.** Before opening the deployment review, show the exact acquired recipe beside the selected environment's settings. List each container and managed database separately, with links from the consumer to its database and back. Show where each input comes from. An owner can inspect the unchanged Compose, release overlay, and inventory while editing the supported hosting overrides. Keep planned and applied resources labeled with their observed state. Refresh the projection with the saved settings and keep the selected recipe pinned during the task. [Hosting settings draft](history.md#proposed-recipe-inspection-and-shared-provisioning)

**Server hosting and R2 attachments.** Enable the reviewed adapter for the app or workspace, then open the environment's Configuration. Select the authorized Server connection to deploy pinned containers on the operator's Linux host. For object storage, map the R2 bucket inputs on the consuming container. Review the exact Server project or bucket before approval. Server verifies the running images and the configured public HTTPS route when present. Cloudflare verifies the exact app, environment, and bucket grant before the worker places values. [Server operator setup](../integrations/server/README.md) · [R2 grant and binding](../integrations/cloudflare/README.md)

Use literal values and safe interpolation defaults declared by the selected Compose files. Keep discovered names attached to their services. Ask for values only when a required input has no usable value or managed source. Save required credentials through the private Vault before starting services. Keep any prepared provider services idle until their required inputs are verified.

For managed PostgreSQL on Server Fleet, check the existing worker's Vault read and create permissions at review and again before reserving the approved deployment. The check creates no credential. A confirmed permission denial links the workspace owner to **Verify Vault access** with the original recovery files. An unavailable Vault asks the owner to retry after it is ready. Routine workspace updates retain Vault data and the worker login. Wait for automatic unlock during startup.

After a failed first deployment, retry the saved review while its settings and approval still apply. If the settings changed, approve a fresh review for the same app and environment. Keep the failed attempt in deployment history. An in-progress, unconfirmed, or applied first deployment continues to reserve that environment. For Server Fleet, the original runner can release an unconfirmed first placement after it verifies that neither the local placement directory nor any containers, volumes, or networks for that placement exist. Review a new deployment for the same environment after the empty attempt closes.

When a fresh bundled PostgreSQL service needs a new disk, leave detached storage already scheduled for deletion with the provider. Verify the newly attached disk before starting PostgreSQL. Resolve pending deletion explicitly if it affects an attached or selected disk.

When an app declares `DATABASE_URL` and depends on exactly one supported private PostgreSQL container in the same environment, leave the URL source set to **From Compose**. The review names the database service. Supply its `POSTGRES_PASSWORD` in Vault and the spoke supplies the connection URL to the app during deployment. Choose a separate secret reference when the app connects to an external database. [Bundled PostgreSQL](history.md#bundled-postgresql-connection)

For a public HTTP container, the owner can set an optional **HTTP readiness path** under **Edit hosting settings**. Leave it blank to use the path from Compose or the acquired release. The override belongs to the selected environment and appears beside the service in the review. [Configuration and deployment review](history.md#hosting-readiness-path-proposal)

For a public service that uses a URL below its root, choose the applied service and enter its **Open app** path in the environment's **Configuration**. Show the resolved address before saving. The overview and deployment results use the new destination immediately. For example, an API can open its own documentation while its readiness endpoint still drives deployment and domain verification. Clearing the setting restores the normal app link. [Open app destination contract](history.md#open-app-destination-and-private-railway-access)

A reporting worker sends readiness and a completed-job count to its own spoke over an outbound connection. Its grant can write reports only for the exact deployed service. The environment shows when the app reported those facts and keeps the hosting provider’s observation separate. An idle worker can be ready with zero jobs completed. The owner can select **Check processing** to record the current result and return to the same environment. Missing or overdue reports leave processing unconfirmed. The check uses the worker’s outbound report, so the worker stays private. [Worker report contract](openapi.yaml#L8646)

### Install a platform with saved workspace access

The guided install uses the saved recipe, verified hosting connections, and existing
service request, approval, and deployment review operations. A recipe can enable Staging
alongside Production. A source starter verifies the build in Staging before the first
Production deployment can reuse its images. A guided deployment with an eligible identity
connection can include the first administrator in the deployment review. After verification,
the spoke sends the invitation using the role declared by the app. The owner can invite
additional users from App access.
For an applied dependency that supports renewal, Dependencies opens an exact credential
review. The worker restarts the affected consumers and verifies the replacement before
finalizing renewal. Other services keep their current deployments.

A private workspace owner reads the platform overview, compares releases, and
checks requirements on the exact release before deploying. The spoke checks retention,
hosting, Vault, sign-in, and dependencies before review. In **App and target**, the owner
names the app and chooses an eligible hosting connection. Production is the default for
installed apps. Starter templates are prepared for Staging and Production. Other open-source
or team-owned releases can offer an additional Staging deployment. Hosting adapters map
these fixed environment names to their equivalent provider targets. In **Workspace services**,
the owner pairs each declared requirement with an enabled compatible deployment or repository.
Keycloak choices include spoke identity and deployed Shared Identity. GitHub requirements list
repositories granted to the workspace integration.
The form shows what each connection sets up. Platfolio registers the app with the chosen
identity service, and the owner can enter a first administrator to invite. A compatible
shared service can create a resource and issue credentials for the approved app environment.
The release supplies the app’s automatic provisioning, input mappings, and readiness check.
Platfolio runs that check during deployment verification. Compatible saved choices stay selected. When
several services qualify and no saved choice applies, the owner chooses one. A missing
service leads to its own Platforms configuration, deployment, and verified workspace offer,
then returns to **Workspace services** in the saved app draft. The Shared services link opens
the filtered Platforms catalog. The return link stays available in the same team's Apps,
Connections, Marketplace and Publishing sections. It restores the original app, environment,
and setup tab, including any review reference. A provider owner outside the installer's authority
approves the exact consumer separately. An owner who has both authorities can review both effects
together. A rejected grant opens the existing connection repair at the original target. Repair
returns to **App and target** for confirmation. The owner reviews any changed target before
approval. Breadcrumbs lead back through the exact release and listing to Platforms.

The review shows the app and environment, exact release, service connections and setup,
and optional first administrator. Each group links back to its configuration tab. Changes return
to review with a fresh plan. A combined approval pins the workspace service’s published
contract and running deployment. The worker rechecks them before granting access. The private
worker uses the approved service's verified HTTPS origin and its provisioner credential from
the spoke Vault. The provider decides which resources and permissions it issues. The worker
retains the scoped response in Vault and delivers only the declared outputs before the
consumer starts. Retry uses the same saved
intent and reconciles the same provider records. A ready result requires observed app and service
health. If selected, the invitation is queued after that verification. Email delivery and
recipient acceptance have their own states. The recipient uses the app's linked team identity
and its enrollment rules.

Routine management stays in the spoke. In **Configuration → App access**, the app owner can
invite, inspect, or revoke an app grant. Invitations onboard new users. The owner can separately
review a sign-in reset for an active app grant that identifies the recipient's verified issuer
account. The review explains that resetting this shared account affects other apps. With a
dedicated recovery delegation saved in the spoke Vault, the issuer sends a short-lived link to
the account’s verified address. The operation reports when delivery cannot be confirmed. In **Dependencies**, the owner reviews
rotation for the exact binding. The worker verifies the successor before revoking the previous
credential. Keep the previous credential usable if verification fails. Persistent provider grants
and issued credentials stay in the spoke Vault. Hub listings, acquisition receipts, and
sanitized status carry no spoke credential values.

**Done when** the owner can install and invite through Platfolio using preconfigured provider
connections, a recipient can sign in and use the app, and the next review reuses the grants
after a worker restart. Check separately that a denied or stale target cannot be substituted,
the original draft resumes after an authorized repair, and rotation affects only the reviewed
binding. TreeSeed book creation and readback are app-owned acceptance for the example.
[Design and interface mapping](history.md#install-with-saved-workspace-access) ·
[Marketplace and starter mockups](mockups/README.md#marketplace-and-starter-templates) ·
[Mockup regions](mockups/README.md#install-with-saved-workspace-access-draft) · [Open the walkthrough](mockups/viewer.html#reviewed-workflow/35-install-a-platform-with-saved-workspace-access)

## 4. Operate a portfolio day to day

### Find the app or issue that needs attention

A returning operator lands in their last authorized team or opens a bookmarked app, environment, or deployment. The overview makes recent failures, unresolved changes, maintenance eligibility, and dependency impact useful as filters and direct links. Search and lists distinguish apps with the same name by team and installation. Preserve filters and position when returning from a record. Show the source of each status and when it was checked. **Done when** the operator can move from the portfolio to the affected environment and the next safe action without reconstructing its context. A unified cross-spoke control view would need a separate authorization and data-sharing design.

### Inspect or retry a build or deployment

Start from the failed or pending operation. Show the expected and observed revisions, first blocked step, target, traceable runner or CI record, and which states were actually verified. Separate a provider timeout from a refused change and an unhealthy app after a successful apply. Choose the appropriate action, such as completing authorization, fixing a missing input, checking provider state, or retrying the same request. A cold redeploy uses the app's existing verified pin and selected artifact source. An environment refresh or individual service restart names the exact service affected. **Done when** the operator can read back the result or knows the specific unresolved step. For a verified Railway Compose upload, replace the file in Configuration and review an image update against the running deployment. For an acquired hosted app, select a newer release from the deployment’s acquisitions and review the exact images. Both paths preserve the hosting project, storage, configuration and approved service connections. An acquired Railway release can add optional service-scoped Vault input names to the review. After the candidate is verified, Configuration offers the new secret slots and the existing reviewed restart applies saved values. Other recipe or data recovery schema changes require their own workflow. [Compose execution](reference/13-compose-first-and-execution.md) · [Maintained release operations](reference/22-maintained-releases-phase-three.md)

### Configure secrets and domains

Save app secret values in the private workspace's Vault. Store ordinary variables with the app environment record. Normal releases reuse the saved secret within the same scope. Enter a value when creating or rotating the secret, or when moving a provider-only value into the Vault for the first time.

From the chosen environment, list required input names, where they will be placed, and whether their presence is verified. Accept a value only through the approved spoke-side placement path. Show that delivery succeeded and tell the operator if the change needs a restart or redeploy. Offer custom domains for every web-accessible platform, including private Platfolio. From the app environment or the spoke's setup and management flow, choose the web endpoint and attach the hostname. Show copyable DNS type, name, and value with instructions for the owner's DNS provider. Show DNS recognition, HTTPS issuance, and endpoint verification separately. For a spoke, also verify affected sign-in and callback flows. Keep the working address available during verification where the provider supports it. Preview the affected endpoint and dependencies before detaching it. **Done when** the named service is healthy and the chosen hostname serves the intended application over HTTPS. [DNS workflow](reference/12-domains-and-dns.md#the-flow) · [Configuration ownership](reference/13-compose-first-and-execution.md)

When Railway has verified some of the DNS records, preserve each record’s status and direct the operator to the remaining records that need attention. Ownership verification and certificate issuance can still be pending after the routing record verifies. [App Domains mockups](history.md#app-domains) · [Railway custom domains](https://docs.railway.com/networking/domains/working-with-domains)

A domain review binds to the verified provider deployment of the applied image. A fresh review can follow a restart on that image. If the deployment changes after review, return to Domains for a new review. Probe the app's configured readiness path over the custom address once DNS and HTTPS are ready.

Check pending DNS, certificate, and endpoint evidence every ten seconds while Domains is visible. Retry a failed endpoint check when the certificate is available. Offer one **Check DNS now** action for an immediate check. The hub checks saved public DNS records and the spoke’s sign-in evidence even if its Railway grant has expired. When evidence still requires Railway, explain that **Check DNS now** opens consent and resume verification automatically on return. After a reviewed domain operation succeeds, return automatically to Domains. Successful app health and worker processing checks return to the environment that started them. Keep the operation visible when it needs attention, and keep the overall launch and update progress pages available for review. Use one **Current service URLs** disclosure in Workspace domains with the active address of each service. Below it, show compact DNS records, activation, and removal for each configured service, then the form for adding a hostname to a remaining service. Label a proposed Site hostname as pending until its activation and sign-in checks pass.

### Change application-specific settings

Start from the running app and selected environment. Show supported options and who can change them, such as the public header label in the verified Starter Web staging path. Preview what users of the app will see, then distinguish changes served immediately by the app from changes that require a scoped redeploy. Verify the result at the affected app and retain the related deployment evidence. **Done when** the operator can see the change on the intended app and identify the affected environment. A common experience for other app settings needs each platform's supported configuration contract.

### Follow health, notifications, and activity

The operator can open an app status timeline, see when checks last ran, and distinguish an outage from an intentional stop. The activity view shows who changed what and links to the relevant deployment or connection. A public status page for selected production services is a separate publishing choice to validate. [Availability and notifications](reference/18-hub-and-private-installations.md#private-app-availability)

**Account → Notification preferences** is where a person sets rules for the current installation. The notification inbox links to these settings. A rule chooses an event and a source. For managed platforms, pick an authorized team, optionally narrow by platform type or select a single platform, and choose an environment when relevant. For followed marketplace platforms, pick any followed publisher or a specific publisher, then narrow by type or platform as needed. The spoke handles operational events for its own teams. Public marketplace releases can be followed on the hub and in connected spokes. Private operational events stay in their spoke, and access to an event is checked again before delivery. Following a public listing gives no access to the publisher’s private events.

For example, send Workbench production outages immediately to a verified work address, bundle deployment failures for Operations shared services into a daily digest, and send new Starter Web releases to the primary address in a weekly digest. The rule editor shows the selected scope, frequency, and recipient before saving. Suggest immediate delivery for operational events and weekly for release follows. The MVP offers immediate, daily, and weekly email delivery with a visible digest schedule. It keeps the in-app inbox and email as the available destinations. Choosing other delivery channels is later work.

Matching events appear in the inbox as they happen. **Send by email** can stop email across all rules while preserving inbox updates, and individual rules can be edited, paused, or removed. The primary recipient choice follows the verified primary address. A rule that explicitly selects another address keeps that selection. If that address is removed or loses verification, stop email for that rule, preserve inbox updates, and ask the user to pick a verified recipient. Password reset and account verification remain separate from subscription preferences.

The signed-in dashboard places all open critical alerts the person can see above their teams and workspaces. Each alert identifies the affected environment or launch and links to the next action. Hub alerts cover operations the hub manages. Spoke alerts cover authorized local operations. The dashboard **Inbox** button shows the total unread messages for the current installation, including routine notifications. The count refreshes after changes to read state. An open critical alert stays on the dashboard until the issue resolves or access changes.

The inbox keeps open critical alerts under **Needs attention** above the time-ordered updates. Label the issue state independently of its read state. Give operational alerts a link to the affected environment, launch, or recovery record and release updates a link to the exact published version. Opening the linked record marks the notification read. **All** and **Unread** work with the activity filter, and returning from a linked record restores the filters. **Notification rules** opens the rules section in Account directly. [Notification inbox mockups](mockups/README.md)

If rules overlap, the most specific matching active rule controls email for that event. A platform rule takes precedence over a platform-type rule, and a named environment takes precedence over all environments at the same platform scope. For equally specific overlapping rules use the faster frequency, with stable creation order as the final tie-breaker. Reject duplicate rules for the same event and scope. Deliver one inbox entry and at most one email occurrence per event per person per installation, including across digest retries. Recheck the rule, access, and recipient before sending anything queued. A paused rule stops matching future events.

**Done when** people can distinguish an outage from a release update, route them to different verified addresses at different frequencies, and manage all their subscriptions in one place. The contract covers both hub and spoke rules. Digest schedules and invalid-recipient handling require application acceptance. [Existing private notification behavior](reference/18-hub-and-private-installations.md#private-notifications)

### Manage people and account settings

Use the same team roster for invitations, current roles, and removal. Show the authority a role change grants or withdraws before applying it, and keep an authorized owner available. Pending invitations can be withdrawn or replaced. Individual profile, email, password recovery, appearance, and linked identity settings stay under Account. Let people verify a secondary address, make it primary when verified, and see the effective address for recovery and for rules using the primary address. In **Profile**, let people share individual marketplace follows. The visitor’s **Following** section displays the public listing name, publisher, and platform type with a link. The preview updates as the person makes choices and publishing follows the existing **Save profile** action. Sharing is optional and independent of notification rules. Personal and team profile editing and optional public fields follow the [profile design](README.md#accounts-teams-and-profiles) and need review where they extend existing behavior. **Done when** the change is reflected in the correct workspace or account and retained access follows the actual role policy. [Identity](reference/05-identity.md)

## 5. Connect apps into a larger system

### Expose and share a service contract

The service owner chooses what the service provides in a named environment. This can be an endpoint, identity issuer, supported credential binding, or a task that runs independently. Review the contract and who may discover or consume it. Let the owner share with selected teams or intentionally publish a broadly discoverable offer. For cross-spoke discovery, the hub carries the approved service description, compatibility, and access terms. The provider spoke keeps its private endpoints, credentials, and consumer records. Scope outputs and access to the specific environment. **Done when** the intended audience can discover the offer and the provider can inspect authorized consumers and their dependency state. Revoke unused sharing to stop future bindings. Existing consumers follow their own migration or removal workflow. [Shared service model](reference/21-shared-services-phase-two.md) · [Service bindings](reference/17-object-model.md)

When offering Shared Identity, open its environment’s **Dependencies** and set up the application realm before approving consumer access. On a verified deployment of the supported Shared Identity image with its bootstrap credential in Vault, choose **Provision application realm**. The private worker creates a dedicated realm and verifies separate client-management and recovery accounts before saving their credentials in Vault. The realm needs its own verified mail relay for email verification and recovery. Existing externally administered realms can be connected using a confidential client with only `manage-clients`, service accounts enabled, browser and direct flows disabled, and the Admin API audience configured. A failed credential update preserves the previous verified configuration. [Provider setup](history.md#approved-provider-setup-contract) · [Keycloak service accounts](https://www.keycloak.org/docs/latest/server_admin/index.html#_service_accounts)

### Discover a shared service offered by another spoke

From a consumer's dependency setup, find compatible services shared within the workspace, offered by authorized teams, or published in the marketplace. Show publisher, contract version, intended use, eligibility, and known connectivity requirements. Distinguish connecting to a running service from deploying a separate instance of a shared-service release. Let the consumer proceed if access is already granted or request it from the provider when approval is needed. Resume at the consumer's installation, team, app, and environment once access is granted. Test reachability and compatibility before declaring the service ready. **Done when** the consumer finds an eligible service and can continue directly to binding without exchanging secret values or switching to the publisher's workspace. Cross-spoke discovery and binding need hosted acceptance. [Shared service model](reference/21-shared-services-phase-two.md)

### Bind a consumer and verify connectivity

Start from the consuming app and environment. For an imported Compose app that supports OpenID Connect, choose **Use Shared Identity** in the hosting settings for its public container and review the reservation with the deployment. After deployment, select a compatible service in **Dependencies** and review its target, the inputs it will provide, and what happens if the binding is removed. The private worker registers any required client and delivers credentials after binding approval. For Shared Identity, check the exact redirect and issuer, verify delivery and application sign-in, and show the issued client state. Test actual reachability between the selected projects. If their provider networks cannot connect, show that as a separate blocker from authentication and offer supported connection paths. **Done when** the consumer can use the service and the binding and credential state are verifiable. [Hosting setting](history.md#approved-application-identity-hosting-setting) · [Credential placement](reference/21-shared-services-phase-two.md)

### Replace, revoke, or retire a shared service

Before changing a provider, show its consuming apps and environments. Give the operator a list of consumers to move, verify the successor against those consumers, then remove old bindings and revoke the credentials they used. Recheck the consumer after revocation and confirm requests using the retired credentials fail. Block provider removal while a required consumer still depends on it. For coordinated updates, verify the service dependencies first and record each consuming environment's result as it moves. Automated fleet-wide rollout orchestration needs separate review. **Done when** the new path is verified and the retired credential or service can no longer be used from the old path. [Service lifecycle](reference/21-shared-services-phase-two.md)

The application owner configures the account and role mapping for the target environment. For Starter Web, declare `OIDC_APP_ACCOUNTS` as an application-owned variable in the web service's hosting settings and save its value in Configuration. The private worker supplies the issuer, client credentials, and short-lived successor check. [Starter Web account mapping](https://github.com/fractalsynapse/platfolio-starter-web#check-a-successor-issuer)

An owner can still review and revoke an approved binding when the marketplace is unreachable or disconnected. The spoke worker uses its saved peer signing key to reach the provider directly. It records completion after the provider revokes the client and the consumer's credential is removed. A renewed enrollment for the same workspace retains the peer keys so that existing approvals can be reconciled. Catalog access and new requests require the current hub grant.

### Enable optional hub sign-in and link an account

The local owner chooses whether the spoke accepts the hub identity. On a managed spoke, opting in registers the installation's client and records readiness before users see that choice. A signed-in local user links their own hub identity by proving both sessions. A hub identity alone grants no local role. Once linked, test that the same local account and roles apply through hub sign-in. A user can unlink locally. The owner can disable the option and keep local sign-in working while the hub is unavailable. Application sign-in that uses a shared identity contract is a separate application authorization decision. **Done when** linked users can use the intended sign-in path, an unlinked or unauthorized user is denied, and the local owner can still sign in independently. [Optional federation](reference/21-shared-services-phase-two.md)

### Offer sign-in or registration to an app's own users

The app owner selects the identity service and enrollment policy appropriate to that app. Finish the supported client binding for the intended environment and verify the app's sign-in, return destination, and role checks with an app user. Where Platfolio-backed registration is offered to app users, explain which account is created and who can grant access to the app. Removing app access should affect that app without removing the person's operator account or unrelated memberships. **Done when** an eligible person can complete the app's journey and a person without app access is denied. The contract includes app-scoped invitations and opt-in public registration. The owner reviews enrollment changes and app role revocation in Configuration for the selected environment. Public registration requires verified email and evidence that the issuer grants only the designated app role. An unsupported issuer keeps the existing policy. [Shared Identity](reference/21-shared-services-phase-two.md) · [Identity boundaries](reference/05-identity.md)

## 6. Build, retain artifacts, and ship changes

### Develop and build through the team's repository

The developer changes source and runs Compose locally through the team's normal workflow. On the spoke, a team owner selects the next Git tag in the existing app. Carry forward still-valid hosting choices and show changed services or inputs. Review any GitHub workflow or registry connection needed to prepare the images. The shared operation identifies each build or collection result, uses existing verified images where eligible, and retains exact OCI digests. A deployment that uses prepared images selects the verified preparation for the saved tag, environment, and image sources. An unrelated build of the same commit does not replace that preparation. A new tag or CI result can prepare private work. It does not deploy it or trigger marketplace publication. **Done when** the private candidate is linked to the verified source and each image can be reviewed for the intended environment. [Compose import](#bring-an-existing-compose-project) · [GitHub execution plane](reference/04-execution-plane-github-workflows.md)

### Use the included registry or connect an existing one

At setup, offer **Use the included Platfolio registry** as a checkbox with a **Connect an existing registry** alternative. For the included option, Platfolio provisions and configures the registry for that spoke, verifies that its worker and hosting provider can reach it, and handles ordinary credential wiring automatically. If a team brings a registry, connect and verify it once on the spoke, then reuse it for eligible workloads. Show the active registry and any blocked readiness check. When CI or an operator needs direct access, issue revocable credentials scoped to the relevant image repository and action. Give operators standard Docker and Podman instructions, digest references, sync status, and controls to rotate or revoke keys. Private builds stay in the spoke's selected registry until explicit publication. **Done when** a clean client and the approved provider can pull the intended digest with separate scoped credentials, and a revoked or unrelated key is denied. [Private registry](reference/22-maintained-releases-phase-three.md#integrated-private-registry) · [Spoke-owned publication](reference/22-maintained-releases-phase-three.md#spoke-owned-images-and-publication)

#### Pull a retained image with Docker or Podman

1. In the private workspace, open **Marketplace → Acquisitions**, choose the exact release, and open **Delivery and recovery**. If the release is not available offline yet, choose **Sync to spoke registry** and wait for **Ready to deploy**.
2. Open **Show retained image references**. Copy the complete registry, repository, and `@sha256:…` reference for the service you need. A multi-service release lists each image separately.
3. Select **Create pull key** beside that image, or ask a workspace owner to create a short-lived **Pull only** key scoped to that repository. Save the issued username and token. Platfolio shows the token once.

Use the spoke registry host shown under **Connections → Container registry**. Replace the placeholder host, username, and image reference with the values from your private workspace. Enter the token at the password prompt.

```sh
registry='registry.example.com'
registry_user='your-registry-username'
image="$registry/path/to/image@sha256:replace-with-the-recorded-digest"

docker login --username "$registry_user" "$registry"
docker pull "$image"
```

For Podman, use the same values.

```sh
podman login --username "$registry_user" "$registry"
podman pull "$image"
```

Run the pull for each needed image. Use `docker logout "$registry"` or `podman logout "$registry"` to remove credentials from that client. Revoke temporary keys under **Container registry → Access keys** when their work is complete. [Docker login](https://docs.docker.com/reference/cli/docker/login/) · [Docker pull](https://docs.docker.com/reference/cli/docker/image/pull/) · [Podman login](https://docs.podman.io/en/latest/markdown/podman-login.1.html) · [Podman pull](https://docs.podman.io/en/latest/markdown/podman-pull.1.html)

### Sync or retain an acquired release

When a private workspace acquires a published release, it uses its scoped acquisition to pull OCI content through the hub registry. It verifies the recipe and image digests and retains the images in its own registry. The hosting provider pulls those exact images from the destination spoke’s registry using its deployment credential. Operators can inspect the same retained references and [pull them with Docker or Podman](#pull-a-retained-image-with-docker-or-podman). Show whether the source is the hub, a public upstream, an approved private upstream, or an existing local copy. Resume an interrupted transfer from verified content and keep the receipt bound to the original release. Show **Pulls from upstream** separately from **Available offline**. A proxy-only release still depends on the upstream. A customer-supplied private upstream and delegated pulls require verified provider support wherever the configured path is offered. **Done when** a fresh pull from the retained copy resolves the exact original digest and the app is ready to recover without the hub. [Upstream delivery](reference/22-maintained-releases-phase-three.md#upstream-registry-delivery)

### Review a newer release and stage it

Show what is running in each environment and which newer releases the team can acquire. The owner selects a candidate and sees differences in image digests, requirements, dependencies, hosting recipe, and declared data changes. Reuse the app's current provider binding and surface changed or missing prerequisites before applying. The image-only path switches the existing staging image set for the exact acquired candidate. When the recipe or data change needs a different procedure, present that path explicitly and keep the active pin until verification. **Done when** staging reports the candidate as applied and healthy, and production still shows its current release. [Stage an OCI release](reference/22-maintained-releases-phase-three.md)

An acquired release with managed PostgreSQL can use Server Fleet when its signed runner distribution advertises managed PostgreSQL support. The review preserves the buyer's retained application image and shows the managed database. The runner uses a pinned PostgreSQL image and a placement-local persistent volume. The installation Vault provides the database password through the signed lease, and the runner binds each approved connection input on the app network. The database has no public port. A process restart reuses the existing containers and volume even if the marketplace is unreachable. Creating a new placement still requires authorization from the fleet issuer.

If the acquired candidate declares a supported move from the current staging schema, choose **Review schema upgrade**. Select a verified checkpoint of the applied release and verify its restore in the same staging placement. Pause writes before approval. The review shows what will remain available for recovery, the data cutoff, and the exact new release. Keep the same operation open until the host confirms the candidate and the application confirms both the new schema and original data. If recovery is required, review the original checkpoint through Lifecycle. The restore review checks the verified replacement mount from the upgrade before Railway can place a fresh copy of the checkpoint. [Approved contract](history.md#proposed-checkpoint-backed-staging-upgrade)

### Promote the verified candidate to production

Start from the staging result to avoid choosing the version again. Show the staged evidence, current production pin, production configuration and bindings, and any recovery prerequisites. Recheck that staging still matches the tested digest set and that the current production pin is the one the owner reviewed. Request explicit production approval and apply the same tested images with production-specific settings. Allow cancellation before image sources change. After a lost response, read the provider state before retrying. **Done when** production is verified on the intended images and the old pin and operation history remain available. Block an unsupported data or recipe change with the exact reason. [Production promotion](reference/22-maintained-releases-phase-three.md)

## 7. Recover, move, or leave

### Roll back an image-only change

Start from the changed environment and its previous verified release. Show which images will return and confirm that the existing data and configuration are compatible. Reuse the retained images and verify their digests and application health before recording the result. An image rollback is available for the verified staging path. If the release changed storage or schema, resolve an approved checkpoint and recovery procedure. **Done when** the environment is observed on the previous images and the operator can see that data remained on the intended version. [Image-only rollback](reference/22-maintained-releases-phase-three.md)

### Protect a spoke and its apps with continuous backups

Guide the owner through backup setup when a spoke or stateful app first needs protection. Show what the policy covers, including supported spoke configuration, identity and vault state, and each managed app's persistent data. Show what needs its own backup, such as an external database, and which credentials or recovery materials the owner must keep separately. Reuse a compatible storage integration or connect one at this step. Store backups, access, and restore records within the spoke's approved custody boundary. Run backups automatically and make verified restore points available. Show the last verified point, retention, coverage gaps, and how much data could be lost. If a backup fails or falls behind policy, alert the owner and show the next action. **Done when** the owner can see current protection, select a verified restore point, and identify any uncovered data. Continuous protection is a design requirement that extends the existing staged checkpoint and restore path. [Checkpoint and offline restore](reference/22-maintained-releases-phase-three.md)

### Restore a checkpoint with the hub offline

The owner selects a verified restore point and its compatible release, schema, and retained images. Show the timestamp, target, data that could be lost, and when to pause writes. For production, require a newer checkpoint of the currently applied release on the same storage and show it in the review. The owner approves provider volume replacement, then Platfolio reads back the replacement and cold-deploys the retained images. Check application data and process health before recording the restored pin. A missing image, unverified backup, or different recovery target blocks apply and preserves the record for retry. **Done when** the expected data and release are verified even with the hub unavailable. Hosted recovery needs its own acceptance, including access to backup records and recovery materials if the spoke itself is down. [Checkpoint and offline restore](reference/22-maintained-releases-phase-three.md)

### Stop an app and resume from retained storage

An app owner reviews **Keep data** with the app, provider target, affected environments, and retained storage visible. Confirm that workloads stopped and storage remains bound to the expected project. While stopped, present the planned stop in activity and provide a restore entry that uses the saved configuration and release. Reverify dependencies, credentials, and health on resume. **Done when** the owner can see either the confirmed stop with storage intact or the verified return to service. [Verified removal](reference/18-hub-and-private-installations.md#verified-removal)

### Export or move an app to another operator or provider

Gather the reviewed Compose recipe, platform settings, source revision or exact OCI pull references, public DNS instructions, secret inventory by name, and customer-owned backup references. For a published OCI release, the destination spoke acquires and verifies the same release from the hub registry, retains it in its own private registry, and deploys from there. For an unpublished OCI app, use an explicitly authorized pull from the source spoke’s registry and verify the destination’s copy before deployment. Operators use standard registry clients to pull by digest. Show anything the operator must restore or reauthorize at the destination. Verify a standalone run or an approved target before switching public traffic or revoking the old connection. Keep the source bound until the owner can verify data, identity, and app health at the destination. The portable inputs exist in the delivery design. A guided cross-provider move with one-click export and cutover is still a design target. **Done when** the team can run the app independently and identify which Platfolio and provider grants can be retired. [Leaving and handover](reference/06-billing-and-lifecycle.md)

### Permanently remove an app or private installation

Identify the exact hosting target, environment scope, dependencies, and loss of storage. On Server Fleet, confirm the running placement, the local disks, and the HTTPS route. The receipt and its locally retained images remain available. Review any backup or export before the owner confirms permanent removal. The spoke manages app projects individually. Removing the spoke through the hub is a whole-installation operation that includes the workspace’s data and services. Review separate app projects before removing the management workspace that operates them. Reauthorize the recorded provider target when necessary and use provider inventory to confirm absence. Retain the operation record until removal is verified, then let the owner forget the retired installation record where appropriate. For an app environment, review the actual Railway workloads and volumes using the verified deployment journal, including legacy records and changed images. An unused app environment can be removed from Portfolio after checking that no deployment work could have reached the provider. Portfolio hides an app after its last environment has been removed. **Done when** the named resources are confirmed gone and an interrupted or refused removal still has a recoverable journal. [Spoke maintenance](reference/18-hub-and-private-installations.md#update-or-remove-a-private-installation) · [Provider verification](reference/18-hub-and-private-installations.md#verified-removal)

Use the same confirmation and progress pattern for both scopes. An environment removal can continue if Railway starts a replacement on a reviewed service after its reviewed disk is scheduled for deletion or gone. Verify that the replacement is stopped, the reviewed workloads and disks are absent, and other environments remain outside the removal scope.

When Railway holds a disk for deletion, name the hold on the existing operation and show the number of affected disks. The owner can wait and check again. If the reviewed environment is the sole environment in a Platfolio-managed Railway project and the project contains only reviewed resources, the owner can review permanent project removal on the same screen. Require the exact Railway project name, recheck the scope and current ownership before deleting, and confirm project absence before closing the operation. The whole-project action is interactive and recorded in the same receipt.

## 8. Publish platforms and manage marketplace access

### Deliver Platfolio first, then onboard Compose projects

Deliver Platfolio through the complete hub and spoke journey first. Use the maintained hub's CI/CD release and its pinned installer to verify launch, private setup, marketplace connection, and spoke operation. Next, use the same import and publication workflow for existing Compose projects. The first fractalsynapse marketplace offering is planned to be TreeDX. Start with its supplied Compose definition, validate the target and the service contract, and verify private deployment and release acquisition before publishing. **Done when** Platfolio's own delivery path is usable and the first catalog offering passes the same checks expected of later publishers. [TreeDX repository](https://github.com/fractalsynapse/treedx)

### Create a listing and publish a release

**Proposed journey.** On a verified app deployment, select **Create release**. For a first release, complete the listing in **Publishing** and continue with the deployment already selected. Platfolio uses the deployment's Git tag and derives a portable Compose recipe from its inspected definition and verified service images. The recipe includes required input names and portable service requirements. The owner writes release notes, chooses public or unlisted visibility, and reviews eligible image delivery. A source starter follows the same approval flow with a tagged source package. [Compose-to-release contract review](history.md#proposed-compose-to-release-contract)

**Review publication** shows what buyers will receive, including the generated Compose, service images, delivery and visibility. Review happens on the spoke. **Approve and publish** is the owner's explicit action to send that exact release. Until then, the hub sees none of the draft or its images. The owner follows the existing operation while the hub verifies the package. Publication succeeds only when the hub confirms the release. Return to the published listing record automatically and keep the operation available from its history.

For hub delivery, the spoke worker copies only approved OCI content. For eligible upstream delivery, the hub verifies and records approved distribution references. One release can use both, with delivery shown beside each image. The buyer's spoke retains the released digests in its private registry and deploys with its own hosting settings and Vault values. Use the same workflow for each new tag. A changed package or expired, unused approval returns to review, and an interrupted transfer resumes the same approved release. **Done when** the hub resolves the exact approved recipe and images and a buyer can verify that release in their own registry. [Registry workflow](#sync-or-retain-an-acquired-release) · [Publication screens](mockups/README.md#compose-to-release-candidate)

#### Publish an image-backed release from GitHub

In the hub team’s **Publishing** area, choose **Platforms** and open the listing.
An owner can select a public GitHub repository, its tag and the Compose file to
use. Show the resolved commit, the service names and their exact registry
digests in the existing **Review publication** screen. Use the same portable
recipe, environment input inventory, approval and publication status as an
image-backed release from a deployment. The hub checks the public Git tag, the
exact recipe and anonymous pull for each digest. It checks them again before
listing the release. A moved tag or changed artifact requires review again.
This path needs no hosting connection or running instance.

On a connected spoke, reuse the team’s GitHub integration for tag discovery.
An automated release configuration binds the publisher team and listing to a
specific repository and reviewed release policy. GitHub CI publishes the
images and tags the Compose revision with the exact pins. A repository event
can prepare the next candidate. Automatic publication requires an explicit
publisher delegation scoped to that source and listing. Buyer deployments use
the same catalog release and existing verification flow in either case.

#### Source starter publication review candidate

In **Publishing**, select the starter's existing Git tag. **Review source publication** shows the
public repository, selected Compose files, profiles, and CI materials the buyer will receive.
Approve once in the spoke. The publication operation follows the publisher's GitHub Actions run
and the hub verification milestones. If GitHub is waiting for approval, open that run from the
operation. On success, the listing opens automatically. On failure, resume the same review while
the tag and materials still match. If they changed, review the new package before trying again.

From the acquired release, the buyer continues to the existing repository setup flow. The spoke
fetches the exact public source, Compose, and CI materials from GitHub for the buyer's own
repository. It verifies the saved source pin before making a destination change, then continues
to the buyer's first build. **Done when** the hub and buyer agree on the approved source and CI
materials and the buyer has their own repository ready to build.
[Source starter contract review](history.md#proposed-exact-source-starter-publication)

### Manage a listing, release coverage, and delivery source

Review the listing's active releases and delivery mode. Use the supported public upstream where applicable. For private releases prefer the verified publication and scoped pull path. An exact acquired release remains distinguishable from its current listing or offer. Where authorized, a publisher can grant a buyer team maintenance eligibility and review which versions it covers. Changes to offer terms apply through a new revision. Unpublishing an offer or ending access to future releases should leave prior acquisition and deployment history comprehensible. **Done when** current availability is clear to new buyers and existing buyers can identify what they acquired and what they can still run. [Bundle delivery](reference/19-marketplace-migration.md#release-delivery-before-the-storefront-cutover) · [Release and service offers](reference/23-checkout-and-seller-settlement-phase-four.md)

**Draft for contract review.** During a visibility review, show how the selected state affects
Explore, direct links, new acquisitions, and existing copies. On the spoke, review the exact
listing, buyer and end date when granting coverage. Apply only after the owner approves.
On completion, return to Publishing and show the hub-confirmed state. A buyer reads future
coverage separately from acquired receipts. If a publisher revokes a grant, paid coverage and
existing acquisitions remain available according to their own terms. [Proposed hub bridge](history.md#proposed-listing-visibility-and-coverage-bridge)

### Buy a paid release or eligible service offer

The first-party publisher prepares offers in **Seller and offers**. The Hub's catalog policy lets the publisher draft monthly maintenance alongside an existing one-time release offer. The publisher reviews the exact terms before activating an offer. Activation synchronizes its Stripe price while checkout remains paused if the pause is set.

This flow runs only where commerce is enabled for the approved scope. Start in the catalog or from an eligible spoke listing. The hub confirms the purchasing team, legal seller, price, purpose, and exact terms before checkout. If the team already has access, resume from the saved receipt or coverage. For platform update coverage, review the current initial release and choose a one-time window or monthly renewal. Confirmed payment makes the exact initial release available and starts the agreed coverage. A later paid invoice extends monthly coverage. After checkout, the hub verifies payment and shows whether the order is still processing or fulfilled. A delayed, closed, or lost Checkout return leads to the same order status and reconciliation. Link a fulfilled release to the authorized spoke so the buyer can acquire and install the exact version. A fulfilled service offer follows its declared benefit and scope. **Done when** payment and fulfillment match one order and the buyer has a clear next action. [Checkout and fulfillment](reference/23-checkout-and-seller-settlement-phase-four.md)

### Renew coverage or resolve a payment problem

Show the acquired version and its receipt separately from the coverage end date. Ending coverage leaves the existing deployment, data, and exact acquisitions available. The buyer can keep running, redeploy, or restore an acquired version using its retained images and an appropriate restore point. A restore from a verified local copy works with the hub unavailable. After the paid-through date, acquiring a covered version the team has never acquired requires new coverage, even if that version was published during the subscription. A buyer can buy another one-time window or stop automatic renewal through a reviewed change. Cancellation preserves access through the confirmed paid-through date. Failed renewal leaves coverage unchanged, and invoice recovery targets the outstanding invoice. If checkout expires or payment fails, show when the original attempt is definitively closed before a replacement is offered. For a refund, show the seller or platform support contact, current provider-confirmed refund state, and the effect on the paid benefit. A full refund after release delivery ends purchased coverage under the pilot rule and preserves the delivered receipt. A refund before fulfillment grants no release. **Done when** the buyer can tell which versions and services are still available and the order reconciles without duplicate fulfillment. [Expiry and refunds](reference/23-checkout-and-seller-settlement-phase-four.md) · [Subscription design and contract changes](reference/24-production-commerce-rollout.md#subscription-design)

### Connect a seller and reconcile sales

In the staged seller pilot, a publisher owner starts onboarding from the correct hub team, completes verification in Stripe, and returns to a readiness view. Show unresolved requirements and gate new sales until the account is eligible. The seller reviews current offer terms, sales, fees, refunds, disputes, and actual payout evidence. Use one order reference for support handoffs. The publisher owns product support and seller refund decisions, and the marketplace handles order and delivery support. A seller disconnect stops new connected sales while leaving historical records available. **Done when** a sale can be tracked through the seller account, marketplace fee, payout or pending settlement, and any reversal, with the correct party visible to the buyer. Live payments need separate launch approval. [Seller settlement](reference/23-checkout-and-seller-settlement-phase-four.md) · [Production gate](reference/24-production-commerce-rollout.md)

## 9. Give feedback and guide development

### Submit, clarify, and follow feedback

Open Feedback from the existing Platfolio header. The web shell mounts the feedback iframe beside the site on desktop or below it on compact. Approved hosted apps can embed that same widget in their own interface. Opening it, switching its tabs, choosing files, and reviewing evidence preserve the host route, scroll, unsaved edits, open dialogs and popovers. The host layout stays at the same viewport size for capture. Fit or scroll the viewport within its region without changing what the screenshot shows. Closing Feedback returns focus to its launcher while leaving the host UI intact.

Use **Capture screenshot** to review the exact site viewport that was preserved when the dock opened. Required masks cover known sensitive content. The reporter can hide additional areas, inspect the result at full size, attach the redacted image or discard it. An attached image remains fixed if the reporter closes the dock and changes the host page. To replace it, remove the image, recreate the desired state in the host and reopen the dock to capture it. The normal file picker accepts multiple attachments. Remove a file or retry an interrupted upload without losing the report. A screenshot is optional, including when the host cannot capture its actual rendered state safely. Submit the approved image, selected files and report to the publisher’s spoke. The first-party reporter handoff uses the project’s sign-in policy, exact host and frame origins, and a one-time frame-bound proof. Reports, files, and conversations stay on the publisher’s spoke. [Feedback dock and capture states](history.md#feedback-dock)

The reporter can track the reference and reply to the maintainer or opted-in support agent. For an eligible issue or question, the **Prioritize support** action opens a first-party hub review bound to that exact report and reporter. A local reporter can sign in or establish the required verified hub account link before funding the report. A reporter can submit and follow a report without allocating credits. **Done when** the private thread shows the report status, the next action if any, and the verified outcome of any allocation. [Draft review and states](history.md#proposed-team-priority-credits-and-support)

### Configure support triage and approve a proposal

The publisher opts into Codex App Server on the private spoke, connects the worker through device authorization, and selects the approved project, repository and actions. The team can triage manually while the worker is off, awaiting sign-in, or disconnected. The worker defaults to three concurrent durable runs. The spoke claims cases in the same order owners see on the queue.

For the team-credits draft, severity takes precedence. Among cases of the same severity the queue uses ready time, advanced by one minute per active reserved credit up to 100 minutes. Cases waiting on a reporter are skipped until their reply makes them ready. Hub priority evidence older than two minutes, or unavailable, leaves ordinary severity and age ordering available. The worker receives minimized report excerpts and the observed priority reason. It can use its authorized private tools to ask a clarification, send a maintainer-approved answer, cluster reports, and draft a proposal. The spoke records a boost as used after a substantive answer or actionable diagnosis is delivered. Acknowledgments and clarification requests leave the reservation held.

The maintainer reviews the problem, evidence, outcome, acceptance criteria, open questions and overlap. They can attach an existing issue, approve one new issue, revise, defer, close or merge the draft. They approve any public Markdown and progress sent to the hub. A project without hub voting uses its local queue. Retry observes the same issue and canonical proposal before another external write. **Done when** each report has an explicit local resolution or a link to one reviewed issue and proposal. [Support worker and publication](reference/23-checkout-and-seller-settlement-phase-four.md) · [Draft queue and review](history.md#proposed-team-priority-credits-and-support)

### Subscribe to development, allocate credits, and publish contributor recognition

An eligible hub team receives 100 free credits for each enabled project and UTC calendar month, including its first partial month. A person can create a one-owner team and return to the original proposal or support review. Open **Priority credits** in the team and choose a whole monthly quantity at $0.50 USD per credit. The first checkout charges for the current UTC month so those credits can be used as soon as Platfolio verifies payment. Review the amount due now, purchased units, the date those credits expire, and the next renewal date and amount before continuing to Stripe. Fifty extra credits cost $25.00 and bring the current month's initial allowance to 150 credits. The credit quantity and per-credit price apply to the first partial month in full.

A zero paid quantity stops renewal at period end. Changes to the next monthly quantity or resuming a scheduled cancellation take effect on the next eligible invoice after confirmed review. The current funded month and UTC renewal anchor stay in place.

After paying the first invoice on Stripe, the owner returns to the payment status and sees the existing balance until verification completes. Read verified payment against the exact invoice, team, project, quantity, amount, and credit month. One confirmed invoice makes one grant immediately available in **Proposal priorities** and in eligible support reviews for that month. An unpaid invoice contributes zero units and can be recovered while its month is open. A checkout quote that crosses the UTC boundary requires a new review. Payment on an existing invoice confirmed after its credit month ends stays tied to that invoice for reconciliation. It does not increase the new month's balance.

Cancellation preserves the current paid cycle. Full and partial refunds reduce the affected paid grant and show the changes to available credits, reservations, and votes. Previously delivered support and recorded ranking decisions remain in history. Show the available balance, scheduled changes, provider-confirmed next terms, and invoice recovery separately. [Subscription design and contract changes](reference/24-production-commerce-rollout.md#subscription-design)

Contributor recognition remains an independent owner opt-in. The four public tiers use the project’s fixed thresholds and trailing 12-month net paid units. Free credits and spending activity do not affect contributor recognition. The public view omits exact paid totals and numerical ranks. **Done when** the team can see an invoice-confirmed balance, spend from it through the UI, and control its public contributor profile. [Subscription review and mockups](history.md#proposed-team-priority-credits-and-support)

### Reserve feedback credits and vote on proposals

**Proposed for review.** Choose the eligible hub team you own. For a report, the publisher registers a short-lived opaque review with the hub. The hub shows the exact amount, period, and resulting balance. The same verified reporter approves as the funding team’s current owner. The spoke reads the confirmed outcome and resumes the original thread. When no eligible team exists, use Create team and resume the same review. A stale balance or expired review requires a fresh preview. Normal support continues while authority or funding is unavailable.

A public proposal opens the **Proposal priorities** workspace for the active eligible team. If the current team is ineligible, choose an eligible team or use Create team. The route identifies the budget owner. Changing teams opens that team’s own shortlist and balance, with unsaved changes kept in the original team’s review session. Confirm the team name before saving.

Start with the budget and shortlist. Collapse **Shortlisted proposals** to keep its count and direct credit total visible. Its rows, filter and **Review and save** action appear when expanded. Reopening restores the same draft and shortlist filter. Search public titles, summaries and proposal documents across the project’s history, including candidates open for voting. Filter by topic, status, voting availability and last public update. Page results, including delivered and closed work. Switch **Shortlist** on to keep a proposal for consideration. This uses zero credits and survives the monthly reset. Set a quantity separately to express relative priority. Compact rows show the current rank, total credits, status and short proposed outcome alongside the team’s allocation. Current rank describes the active project period. Movement depends on the other teams’ votes and review eligibility.

Open any proposal beneath the allocation list to see the approved text, public progress, and dated revision history. The proposal browser restores the search, filters and page when returning from a detail. Earlier editions display their own text and change note alongside clearly labeled current metrics. Review and save shortlist edits and direct allocations together against the current team revision and period. Switching a funded proposal off previews releasing its direct credits. Converted feedback votes retain their original settlement. For a report, use one active funding team per report in the cycle, with at most 100 units on that report. Free units are used first. A substantive prioritized response marks the reservation used for support. Linking the report to a reviewed proposal converts its active units once, including units already used for support during the same cycle. An unused reservation is returned on close or withdrawal in the active cycle. At month-end, unconverted reservations expire and the new cycle has its own allowance. An invoice reversal updates affected paid allocations and the current tracker status without taking credits from another source.

Show public total credits, rank, and distinct supporting teams. **Credits from feedback** are the portion of the total that started as private report reservations and converted when the reports were linked. A team counts once even if it votes directly and through feedback. A merge preserves the original link and each active allocation on the canonical target once. Retain historical personal votes as historical observations when switching to team voting. **Done when** an owner can go from a large project backlog to a shortlist, compare the live priority and public edits, then reconcile the saved allocations and private report outcomes against the team budget. [Ballot and tracker mockups](history.md#proposed-team-priority-credits-and-support)

### Review, implement, and release an approved proposal

From the **Team section**, open **Proposals** to follow accepted work and releases for the selected project. Keep the team identity and Team section navigation while browsing and reading details. Use the **Active** and **Delivered** sub-tabs within Proposals. Active is the default and includes accepted work, implementation and staging. Delivered shows verified releases and their versions when recorded. Both use search, area, last-updated, sort and paging. Active can also narrow to one delivery stage. Returning from a detail restores the tab, filters and page. Each view applies its stage scope even after clearing filters. An eligible owner can open **Proposal priorities** from the same team menu and return to the tracker. Readers outside a workspace can browse and share the same published material through **Public proposals**. [Tracker views and acceptance](history.md#proposed-team-priority-credits-and-support)

Maintainers use the team ranking and local priorities to decide what to review and schedule, alongside severity, feasibility, dependencies, cost, and risk. For a reviewed public proposal, record the observed ranking, active credits, distinct supporting teams, time, and decision rationale. Later votes or refunds can change the live rank while the decision keeps its original evidence. A critical incident can proceed through severity review.

Link the implementation PR to the issue, record each staging candidate, and request changes when its evidence fails. Publish through the approved release workflow and verify the exact release before updating public progress and notifying eligible voters or reporters. Proposal emails use **Send by email** and the verified primary address on the recipient’s installation. Turning email off also suppresses queued notices. The hub receives the approved milestone. The publisher’s spoke keeps the private issue and report evidence. **Done when** the technical decision, verified release, and private thread can be followed through their scoped links. [Draft review and delivery states](history.md#proposed-team-priority-credits-and-support)

## 10. Repeat and automate the same work safely

### Return directly to familiar operations

Give experienced operators a short path from an app, deployment, or issue link to a scoped action. Reuse verified connections and show the difference from the last confirmed state. Let them inspect multiple environments or app relationships without losing their selected scope. Avoid asking for data already present in the verified plan. When working through a collection, record each app and environment's result and surface partial completion. Grouping selected work for review can help at scale. Bulk mutations need their own approval and failure-handling design. **Done when** a returning operator can identify the target, decide, and confirm its result from the existing context.

### Let an authorized agent carry out a reviewed workflow

An operator authorizes an agent for a specific installation, project or team, and allowed work. Start with discovering accessible scope, reading plans and evidence, and finding the next blocker. A change uses the same review of actor, target, expected state, and consequences as the UI. Require approval for the exact resolved change when the policy calls for it. Preserve the same operation on a retry and return a durable reference for verification. Policies, credential custody, and scope are enforced by Platfolio. Grant revocation removes future authority and leaves the audit trail available. **Done when** a person can reconstruct exactly which app and environment the agent affected and what was verified. The product-wide agent interface is a design target. The existing worker tools have a narrower support scope. [MCP contract](mcp.yaml) · [Worker trust boundary](reference/23-checkout-and-seller-settlement-phase-four.md)

In **Team → Settings → Agent access**, the owner selects a registered OAuth client or names an integration that will use API keys. Show the client name, installation, team, selected app or environment, allowed actions, and expiry before approval. OAuth is the default. The client connects to the installation’s REST API or MCP server and obtains an audience-bound OAuth access token. Both interfaces enforce the grant on each request. The UI shows the endpoints and grant state.

When the client needs an API key, the owner selects an active grant, a label, one target interface, and an expiry within the grant lifetime. Show the key once beside the selected endpoint and let the owner copy it to their client’s secret store. A REST key authenticates to the REST API. An MCP key authenticates the HTTP transport in clients that support a configured bearer header. The grant governs each request regardless of credential type. An owner can revoke a key on its own. Expiring or revoking the parent grant ends all attached access. [Agent access mockups](mockups/README.md)

### Release the hub and rehearse a deployment before promotion

Platfolio maintainers take a reviewed build through local Compose, staging, and the production release gates. Before promoting it, check the exact candidate, current backups, environment-specific identity and configuration, and a representative spoke install or update. Verify catalog, sign-in, and existing release pins where affected. Use the tagged CI workflow to apply the approved hub build. Read back the active build and relevant service health. When commerce is disabled, verify payment operations stay unavailable and free paths still work. **Done when** the same approved build is observable on production and a safe recovery point is known. Maintainers operate their other applications through their own spoke, using the application workflows above. [Hub release workflow](../docs/MAINTAINING.md#official-hub-and-private-spoke-release) · [Payments rollout](reference/24-production-commerce-rollout.md)

## Walkthroughs for review

| Person and goal | Follow these workflows | What to observe |
| --- | --- | --- |
| Curious visitor wants to understand Platfolio | Explore platforms, compare listings, and choose whether to run private Platfolio | They can explain what they can run, how the spoke is private, and when Railway is needed. |
| Invited teammate wants to use one deployed app | Verify the address, accept the invitation, and resume the shared app or deployment link | They reach the correct team and can state why their role does or does not allow the next action. |
| Account owner wants a privately hosted app | Launch a spoke, finish first-owner setup, enable the marketplace checkbox and the included registry, acquire a free release, and deploy with a verified hosting connection | Each handoff returns to the right scope. A second compatible app can reuse the spoke's connections. The owner can tell whether the custom domain is ready. |
| Developer wants to ship an existing Compose app | Import the unchanged Compose file, check host compatibility, build through CI, stage a candidate, and promote it | They can identify the exact revision and show that staging and production use the same verified images. Unsupported hardware is flagged before apply. |
| Operator connects apps across spokes | Find an eligible shared service from a consumer's dependency setup, bind it, and verify connectivity | The team can use the shared service from its own workspace. The provider can see the dependency and credentials stay within their authorized boundaries. |
| Operator manages a portfolio of services and apps | Find a failing environment, inspect the release and bindings, replace a shared service, and verify each consumer | They know who depends on the service, which credentials were revoked, and which checks are still outstanding. |
| Owner loses hub access during recovery | Use local sign-in, check continuous backup coverage, and select a verified restore point and retained release | They can restore using their spoke's recovery resources and verify both app health and the expected data. |
| Publisher wants to ship and support a maintained app | Publish an approved release, opt into the support agent, triage related feedback, and approve the proposal for hub voting or local prioritization | The team can follow the report through delivery in either mode. Private work and unpublished builds stay in the spoke. |
| Authorized operator delegates a repeated task | Choose the agent's scope, review a planned change, and follow the operation | The operator can confirm permission, target, recorded intent, and outcome with the same evidence as the UI. |

## Decisions from the workflow review

1. **First visit and first success.** Lead with **Explore platforms** and make **Run private Platfolio** the direct setup action. The customer journey starts on the hub and hosts the spoke on Railway. Running Platfolio on a local machine is for development.
2. **Setup order.** Guide first-time and infrequent setup. Connect the marketplace with a checkbox and automate the enrollment. Offer the included registry or an existing one and handle routine wiring automatically. Set up hosting only during a deployment that needs a connection. Discover integrations through a central catalog and reuse scoped connections configured on the spoke.
3. **Portfolio at scale.** Support cross-spoke shared service discovery and binding. Publishers choose who can discover or use a service, and consumers can find it from the workflow where they need it.
4. **Delivery order.** Deliver Platfolio first, then onboard existing Docker Compose projects through the same application deployment workflow. TreeDX is the first planned fractalsynapse marketplace offering. Production commerce remains subject to its own release gates.
5. **Support and recovery.** Support continuous backups and restore points in private spokes and custom domains for every web-accessible platform. The spoke support agent is opt-in using a ChatGPT subscription. Human maintainers approve proposals for hub voting when the publisher enables priority credits, or prioritize them locally.

Use the walkthroughs to review the [sitemap](sitemap.yaml), [OpenAPI](openapi.yaml), [MCP contract](mcp.yaml), and the [route-based mockups](mockups/README.md). Maintainers start acceptance on local Docker Compose, repeat the customer hosting workflows in staging, and use that evidence for production promotion.
