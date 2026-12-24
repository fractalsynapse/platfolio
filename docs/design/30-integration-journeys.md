# Integration journeys for the hub and spoke

This is the product design baseline for the five official integration packages. It specifies how owners discover, enable, authorize, use, and verify each capability. The linked screens are design fixtures. The approved browser, HTTP, and MCP contracts remain authoritative for implementation. [Approved marketplace contract](https://github.com/fractalsynapse/platfolio/commit/e7de75faddc66665f5ecaa06bac8833e207b2ba0) · [Mockups by route](../design/mockups/README.md#first-party-integration-journeys)

## Make the next action visible

1. Start in the task whenever the owner already knows what to do. Offer **Connect Railway** on Launch, **Connect GitHub** on Import, and **Authorize a DNS zone** in Domains. Starting from Marketplace leads to the same task with the selected package and target carried forward.
2. In **Marketplace → Integrations**, show published version and review status, supported installation and process, and the capability available in this context. Filter signed-in listings and capability facets to the active installation. Hub catalogs show only hub-approved official releases with an applicable hub capability. Each spoke receives only releases applicable and admitted for that installation through its marketplace connection. The public storefront starts with Hub and offers an explicit Private workspaces view. Each view lists applicable packages and capabilities. Preserve the selected package and task through sign-in. List workspace availability and team activation separately.
3. **Review activation** shows the exact version, scope, permissions the package can request, and any missing runtime. A hub owner selects the team pin. A spoke operator sets a workspace default, and a team owner can select an app override or explicitly disable the inherited package. Show the effective pin and its source in **Installed**.
4. **Connections** shows what the owner can use now and what to set up. Each row names the installation, approved resource, status, and last verification. On the hub, show deployed workspaces separately from current hub Railway grants. An expired or absent hub grant leaves the workspace visible with a scoped reconnect or open action. On the spoke, show grants the local owner can manage, including readiness for DNS, R2, Server, and worker access as their metadata becomes available. Display the first actionable blocker in the original task.
5. Connect the smallest eligible resource, verify it, and resume the saved task with the same app, environment, service, or workspace selected. An already verified grant offers reuse. A wrong resource preserves the task and explains the mismatch. Reports name the release and resource checked, never the credential value.
6. Enable, update, disable, disconnect, and review are different decisions. Updates use an exact reviewed release. Disabling stops new use, drains in-flight work, and keeps the connection and audit record. Disconnecting affects access to the resource and shows dependent operations before approval. Publisher approval changes catalog visibility only.

The hub uses its own limited Railway consent for installation management. The spoke keeps its own grants in local Vault or the worker account's approved credential store. The hub can link to the owning workspace without reading its secrets. Public **Access requirements** is a disclosure. **Connect** starts authorization in a signed-in task. [Discovery and connection workflow](../workflows.md#discover-an-integration-and-reuse-its-connection) · [Grant custody](18-hub-and-private-installations.md#where-data-and-authority-live)

## Storefront and installed lifecycle

The [store mockups](mockups/README.md#integration-storefront-and-management) show public search by provider, capability, and publisher. A listing shows the developer, reviewed release, requested access, and the installations each capability supports. Use **Official** for packages published by the Platfolio organization and **Community** for other admitted publishers. Runtime placement is eligibility and appears in the release details and reviewer decision. Filter the signed-in catalog at the source before search and pagination. Operators can add a compatible exact package locally under the spoke’s policy. An owner chooses the destination before activation review. The original app or hub task remains selected throughout setup.

**Installed** is the owner's control surface. It shows the active pin, scope, inheritance, connection readiness, and managed tasks. An available update never changes the running pin on its own. Review the old and proposed versions, capability changes, and affected scope. Apply only after the candidate verifies. A failed update keeps the previous pin available. Rollback selects an eligible earlier reviewed version. Disabling an app override masks the workspace default for that app. Review provider disconnection separately at the resource boundary. [Scoped activation and review](../design-index.md#marketplace-integration-journeys)

## Publish, review, and withdraw

1. The publisher starts in **Publishing → Integrations** and enters the exact public npm version, source, and release notes. Validate the manifest, SDK, digest, requested access, and placement before **Submit for review**. Surface incompatible SDKs, unreachable versions, and missing official attestation at the relevant step.
2. The submission receipt tracks its exact release and the next action. A community publisher without provenance gets a one-time npm dist-tag challenge bound to the submitted version. They point the tag at that version and return to the receipt. The hub checks the tag and artifact during the review. Official packages require the trusted release attestation.
3. A hub reviewer opens **Administration → Integration reviews**. Review publisher proof, pinned artifact, declared capabilities and source. Compare the decision against the expected status and digest. A stale decision requires refreshed evidence. **Request changes** records the reason and returns it to the publisher. Package byte changes require a new npm version and fresh review. The earlier record stays visible.
4. **Approve and publish** records the decision and links the same immutable version in the storefront. Community releases show **Spokes only**. An approved official release shows eligible installation roles from its manifest. An existing install stays on its chosen pin. A hub reviewer can **Withdraw** an already published release after reviewing the effect. Show the withdrawn pin in hub Installed with a clear blocked reason and an eligible replacement when available. Retain the review, deployment, and previously approved artifact history.

The [publisher and reviewer mockups](mockups/README.md#integration-publisher-and-reviewer-journeys) are interactive fixtures. The npm registry, provider credentials, and staging approvals are outside the preview. [Existing publication operations and authority](../design-index.md#operations-for-publishing)

## Railway

### Launch and manage a private workspace from the hub

Start at **Team → Launch private workspace** or **Marketplace → Railway → Launch private workspace**. If the hub team has no Railway activation, review and enable the offered exact release, then resume the launch. Reuse a current grant or use **Connect Railway** for the selected Railway workspace. Review the installer pin and resource before launch. The result shows the workspace, running release, host project, and readiness. **Open private workspace** enters the spoke. **Manage updates** and **Manage domains** stay on the hub record. Renewal for an existing workspace resumes that workspace's task. The workspace remains visible when its temporary hub authorization expires. [Hub Connections and Launch mockups](../design/mockups/README.md#railway-hub-launch)

### Host apps, back up, and restore on the spoke

From **App → Environment → Configuration → Hosting**, choose Railway. Reuse the authorized project or connect from the same form. In a spoke configured for project-scoped OAuth, consent once to the selected project and show that Vault holds the reusable grant. When a workspace token is the configured method, show the broader scope before encrypted save. Preview the supported target, image digest, services, domain, and volume changes. Verify the running images and health. **Domains** attaches a reviewed hostname to the Railway service. **Lifecycle** shows the eligible volume, scoped backup evidence, and recovery targets. For restore, review the exact checkpoint and destination before applying, then verify the restored data and workload separately. Only offer backup and restore when the grant and target support those operations. [Hosting and recovery mockups](../design/mockups/README.md#railway-spoke-hosting-and-recovery)

For the proposed workspace-token flow, the owner pastes the token and confirms the verified Railway workspace name before the worker saves it. This uses the existing connection page from Connections or app hosting setup. The replacement review uses the current verified workspace ID and preserves the existing grant if the new token fails verification. [Railway workspace token discovery draft](../design-index.md#railway-workspace-token-discovery-draft)

## GitHub

### Import source, build, and use GHCR

From **Apps → Add app → Import Docker Compose**, choose or connect a GitHub App installation. On return, keep the selected tag and Compose path and show the repository and resolved commit. For a managed build, review the approved workflow and repository. GitHub Actions workload OIDC verifies the repository, workflow, and run before it can submit build evidence. GHCR pull access is scoped to the selected image repository. Use the immutable digest with its provenance and build report in deployment review. A publicly registered package awaiting hub review shows **In review** and no ordinary catalog activation. The hub exposes eligible capabilities, publishing, and workload verification where configured. App import, build dispatch, and registry use belong to the spoke. [Source and build mockups](../design/mockups/README.md#github-source-build-and-registry)

### Offer GitHub sign-in to people

Under the app's identity setup, select GitHub sign-in through the local identity broker when supported. Review the application, callback, and provider approval. Verify a browser sign-in to the intended app and show it as a separate grant. GitHub App repository access, Actions workload OIDC, and human OAuth have independent scope and evidence. A missing identity grant leaves already-authorized builds available. [Identity setup mockups](../design/mockups/README.md#github-human-sign-in)

### Sign in to Platfolio with GitHub

The installation administrator configures a GitHub OAuth identity provider on the installation’s own Keycloak realm. Use that realm’s exact broker callback and a Vault-held client credential. Verify a test sign-in before offering **Continue with GitHub** on the Platfolio login page. A hub realm and a local spoke realm each make their own configuration decision. Preserve the original destination through consent and callback. Existing login, provider account linking, and team membership policies still apply. A GitHub session alone does not confer team access. Show a retry and the local account option if the provider returns an error. Hosted app OAuth, Actions OIDC, and GitHub App repository access are separate flows. [Platfolio login mockups](mockups/README.md#github-sign-in-for-platfolio)

## Cloudflare

### Manage app DNS

Start in the spoke at **App → Environment → Domains** for a deployed public service. Choose **Manual DNS** or an eligible automated provider. The hosting adapter owns the required record set. For Railway, bind the ordered routing and ownership records to the reviewed host, service, app, environment, and deployment. The selected DNS adapter applies the set in a verified authoritative zone under a scoped connection. It cannot invent targets or write outside the reviewed zone. Display the record types, names and values, source hosting adapter, and destination zone. Verify the provider readback, public authoritative DNS, HTTPS and endpoint readiness independently. Manual DNS displays the same records for the owner to enter and uses the same public checks.

**Change DNS provider** runs from the existing hostname. Show the current method beside the candidate, exact record set, candidate zone, and delegated nameservers. Provision or reconcile the candidate records after approval. When authorities differ, guide the registrar delegation step, confirm public resolution and HTTPS, and switch the active management selection only after verification. Until then keep the old binding, records, and available recovery path. A zone mismatch, removed grant, stale record set, or failed check keeps the change pending or requires a fresh review. Never assume that withdrawing provider management authorizes deletion of old records. A switch to manual keeps the record set and stops new automated writes after verification. Hub **Workspace domains** retains its manual record workflow until an applicable hub DNS integration and authority are approved. [Provider selection, provisioning and switch mockups](mockups/README.md#dns-provider-selection-and-switch)

### Attach R2 object storage

Start in **App → Environment → Configuration → Hosting** on the consuming container. Select an existing bucket and authorize only its required S3 operations. The spoke checks the exact account, bucket, service, and environment and stores credentials locally. Review which inputs the operation maps, then deploy or use an eligible redeploy. Display **Bucket access verified** for the provider check and **Read/write verified** only after an app-level object round trip. DNS permissions and R2 credentials remain separate. Backup and restore paths may select an R2 grant only when the recovery flow supports that destination. [R2 setup and outcome mockups](../design/mockups/README.md#cloudflare-r2-storage)

## Codex

Open **Support → Project → Support agent** on a spoke. Enable Codex for the effective supported worker scope and connect the approved worker account. Show the App Server readiness, project, tool allowlist, and authorization state before the first run. The selected spoke lists the Codex support worker capability and opens its Support agent page. Work started there streams progress into its task, and a tool approval holds the exact action until an authorized person decides. Report the run result with its evidence and any outstanding review. Publishing or applying later changes follows its own approval. A worker missing App Server, GitHub issue access where required, or a signed-in account shows the matching blocker. [Worker setup and run mockups](../design/mockups/README.md#codex-support-agent)

## Server

### Proposed hub launch with a Server runner

The original setup-code proposal below is superseded by [discovery-first enrollment](31-server-runner-fabric.md#discovery-first-setup). Use the signed download from **Server fabrics** on both hub and spoke.

The [draft fabric and DNS-01 revision](31-server-runner-fabric.md) proposes preconfigured host setup from the owning hub or spoke and rollout across a VPN or LAN. The approved single-host journey below still applies during review.

Start in **Hub → Team → Connections → Server runners** or **Launch private workspace → Server**. From Launch, take the owner to the first blocker and preserve the draft on return. An approved `@platfolio/server` release needs a hub `installation` capability in addition to its existing spoke `hosting` capability. The hub team enables an exact reviewed release before using it to launch a workspace. Each initial runner is installed on the destination server and manages local installations through Compose. The service connects outbound over HTTPS. Neither the installer nor the hub needs an SSH key when the runner and workload share the host. The runner holds its own registration identity locally. [Draft runner mockups](mockups/README.md#hub-server-runners-draft) · [Current Server capability](../../integrations/server/package.json)

1. **Add server runner.** An authorized team admin generates a setup code for the current team and hub. The page shows the hub address, team, expiry and a copyable `curl` command, with a `wget` alternative. The command downloads and runs the stable signed-release bootstrap. The operator supplies the code at its hidden terminal prompt. The team and hub are resolved from the code and confirmed on the host before enrollment. For unattended setup, pass a separately supplied enrollment file with restricted permissions or use standard input. Keep the secret out of URLs, arguments, logs, shell history, and downloaded binaries.
2. **Install and test.** Use one script entry point and one standalone runner binary per supported architecture. Target Debian 12/13 and RHEL 9/10 on x86_64 and arm64, with signed `.deb` and `.rpm` packages wrapping the same tested binaries and systemd unit. Bun is a candidate compiler. Detect `/etc/os-release`, architecture, systemd, and supported package manager before making changes. Check disk, Docker Engine and Compose, registry access, and the hub TLS connection. Show which prerequisites the script will install using the supported vendor repositories and the operator's elevated authorization. Preserve existing compatible dependencies, SELinux, firewalls, and local trust configuration. Verify the pinned release manifest and package signature before privileged package installation. Report unsupported or unhealthy hosts with a specific remedy. Re-running setup reuses a healthy install and its identity. A local diagnostic command checks the service and reports the first blocker with secrets redacted. [Bun executable targets](https://bun.com/docs/bundler/executables) · [Docker on Debian](https://docs.docker.com/engine/install/debian/) · [Docker on RHEL](https://docs.docker.com/engine/install/rhel/)
3. **Register and review.** Issue a short-lived, single-use code, initially 15 minutes. Store a verifier bound to the immutable hub and team IDs. Reset atomically invalidates unused codes for that setup and leaves existing runner approvals intact. At enrollment, the runner generates a local key pair and proves possession with a hub challenge. The hub records a pending request with host metadata, runner version, public-key fingerprint, and preflight summary. The terminal prints the fingerprint. The team admin compares it with the request, then approves or rejects with a reason. Rejecting closes the request. The operator can submit a fresh request with a new code. Approval binds the public identity to the exact team and review revision. A pending, rejected, or revoked identity cannot claim jobs.
4. **Choose a destination.** Approval adds the server to team inventory. A verified heartbeat with passing host checks makes it eligible for **Launch private workspace → Server**. Show pending, checking, ready, offline, needs attention, and revoked states. List the installed runner version, host details, last verification, and dependent workspaces. Show the exact destination, installer digest, locked profile and expected resource changes in the launch review. Verify the site, API and identity from inside the network, and tell the owner to open the workspace over its LAN or VPN for first sign-in. A runner heartbeat, deployment health, owner setup and marketplace pairing each have their own evidence.
5. **Operate the workspace.** The runner polls with its approved identity and applies only signed, reviewed, typed jobs addressed to its team, server, and placement. The existing operation history surfaces progress, verified release readback and blockers. Launch, update, and rollback use the exact approved installer and the workspace's original placement. Keep an operation journal and reconcile a restarted or reconnected runner against the last observed state before executing a retry. Require a compatible verified recovery point before a rollback that can affect data. Changes to host, pin, or grant require a fresh review. Revoking the runner fences queued or stale claims. Report the state of an already started local operation and preserve running services, volumes, and audit history. An operator can stop the local systemd unit if the host is disconnected.

Run the outbound service as a dedicated system user. Give Compose privileges through a narrowly scoped local execution boundary owned by the operator, where approved operations and project paths can be checked separately from the network process. Treat Docker daemon access as host-administrative authority. Runner jobs have no arbitrary shell or remote command field. Store identity proof only on the server and use short-lived authenticated sessions and job leases. Redact enrollment material, auth headers, owner bootstrap credentials and Vault contents from evidence sent to the hub. This runner is the local installation service for first-party Platfolio deployments. The spoke's community integration-package sandbox has a separate purpose and trust boundary.

The destination operator chooses existing TLS files or Cloudflare DNS-01 in the terminal installer. With Cloudflare, the operator supplies a private zone-scoped credentials file and accepts the certificate authority's terms. The runner issues the wildcard certificate on the server and renews it through a local timer. The HTTPS listener verifies each replacement before using it for new connections. The workspace DNS names can resolve only over the VPN. The authorization for the public DNS challenge stays with the server operator. [Installer and renewal guidance](../MAINTAINING.md#private-server-runner)

#### Contract review scope

The maintainer approved the [exact matched sitemap, OpenAPI and MCP revision](https://github.com/fractalsynapse/platfolio/commit/f690f39b08b42bffdf252afdfbf44b054f902a4a) on December 17, 2026. Preserve the approved Railway path and the spoke's existing Server app hosting grants. The hub path for team-admin actions uses the locked `team_owner` boundary until an approved contract provides a distinct admin role. [Contract lock](../sitemap.yaml) · [Review boundary](../design-index.md#hub-server-runners-draft)

| Surface | Proposed change |
| --- | --- |
| Browser | Add hub-only `/dashboard/teams/{teamSlug}/connections/server-runners` with setup, registration review, inventory and revocation. Serve the public, credential-free bootstrap from `/install/server-runner.sh`. Extend the current private workspace launch and operation views with a Server destination. [Sitemap](../sitemap.yaml) |
| HTTP | Add team-scoped inventory and request reads, interactive code issue/reset and decision actions, and a separately authenticated runner channel for registration, heartbeat, claims and progress. Use an additive `planServerSpokeChange` route for launch, update and rollback. The existing `planSpokeChange` input and Railway path retain their current shape. Server plans use `approvePlan`, `applyPlan` and `getOperation` with a Server placement and immutable runner, release and review bindings. [OpenAPI](../openapi.yaml) |
| MCP | Expose `platfolio_list_server_runners`, `platfolio_get_server_runner` and `platfolio_plan_server_spoke_change` to authorized hub team owners, plus the existing authorized journal reads. Enrollment secrets, runner RPC, human decisions, apply, retry and cancellation of Server plans stay in their designated HTTP flows. [MCP](../mcp.yaml) |

The proposal uses the existing hub `owner` role for decisions because the team model has `owner` and `member`. Code issuance, registration decisions and revocation need fresh browser step-up. The default one-use code expires after 15 minutes. The runner signs short-lived request proofs that bind the payload and destination. The installer configures trust for the hub's signing key separately from incoming jobs. A 30-second heartbeat and a 120-second freshness bound gate readiness. Each 120-second lease carries a revision, with a start acknowledgement before mutation and a read-only reconciliation lease after an uncertain outcome. The server's first-owner bootstrap comes from the private installation. Use the existing spoke-initiated marketplace pairing after local setup. [JOSE algorithm identifiers](https://www.rfc-editor.org/rfc/rfc9864.html) · [Token validation guidance](https://www.rfc-editor.org/rfc/rfc8725.html)

Implementation can add runner tables and Server placement references without migrating existing Railway connections or spoke-side SSH keys. Keep earlier placements readable and preserve audit and resources if the Server launch capability is disabled. New Server plans then stop, approved or uncertain work is reconciled through its saved operation, and existing private workspaces remain operable locally. Moving a workspace to a different runner or removing a Server-hosted workspace through the hub requires its own reviewed workflow.

Acceptance covers clean and repeated installs on the supported Debian and RHEL matrix, actual systemd restart, missing prerequisites, expired and reset codes, replay, fingerprint mismatch, rejection, approval, lease expiry, cross-team claims, revocation during work, and offline recovery. Use an approved D49 Platfolio target to verify end-to-end private spoke launch, first sign-in, marketplace pairing, pinned update and rollback. Capture the initial blocker, review, and verified result at desktop and 360 px in both themes.

### Spoke app hosting and SSH keys

Choose **Server** in **App → Environment → Configuration → Hosting**. Present one Server package. SSH is its connection method. Start setup from Hosting or **Connections → Server**, carrying the app and environment into the placement review. The operator installs the Compose agent, verifies the host key independently, and uses either the approved SSH key or password for the dedicated user. Store only the chosen credential via the local Vault path and verify the host, Compose project, and registry pull access. Review the exact image and named volume before deploy. Status shows observed image digests and readiness. Rollback compares the current and previous verified pins, hosting placement, and data compatibility. If a checkpoint or verified source-build evidence is missing, point to the specific requirement while the existing deployment remains available. [SSH setup and rollback mockups](../design/mockups/README.md#server-ssh-and-rollback)

### Create and manage SSH keys

Open **Connections → Server → SSH keys** from the blocked placement or directly. Select an existing key, generate a scoped Ed25519 key in the spoke’s Vault, or import a private key through a write-only handoff. Present the public half, credential fingerprint and approved placement. The operator installs the public key for the dedicated account. Verify the host key fingerprint separately before testing the approved Compose command. A password remains a separate Vault-backed credential option. Rotation provisions and verifies the replacement before moving the placement. Retire the prior key only after reviewing consumers, confirming the host authorization was removed, and verifying remaining access. Keep identifiers and fingerprints in audit history. [SSH key creation and rotation mockups](mockups/README.md#server-ssh-key-management)

## Acceptance and implementation boundaries

| Surface | Approved operations to reuse |
| --- | --- |
| Marketplace and Installed | `listIntegrations`, `listIntegrationPackageReleases`, `listIntegrationActivations`, `planIntegrationActivation`. MCP exposes the corresponding reads and scoped plan preview. |
| Connections and launch | `listConnections`, `getConnection`, `beginConnection`, `reauthorizeConnection`, and `planSpokeChange`. Use `listSpokes` and `getSpoke` for deployed records. Provider consent is an interactive continuation. |
| App use, recovery, and DNS | `getHostingMappings`, `requestBuild`, `planEnvironmentChange`, `listRestorePoints`, `planDomain`, and `probeDomain`. Hub workspace domains use `planSpokeDomain` and `probeSpokeDomain`. The two domain tasks keep their authority and evidence separate. |
| Support agent and reviewed changes | `getSupportAgent`, `configureSupportAgent`, and `authorizeSupportAgent`. Use the existing human approval and `applyPlan` path for reviewed changes, followed by `getOperation`. Read and preview tools do not authorize provider consent. |

- On a hub with a deployed workspace, no hub grant, and no enabled team packages, an owner can see the workspace, identify the first missing step, and open the correct scope. Public access details never imply that clicking started consent. Viewing a grant or deployment does not require reconnect.
- App Domains recognizes a currently observed public deployment from an uploaded, digest-pinned Compose definition. A missing source-build pin alone never prompts the owner to deploy it again. A rollback still requires the stronger previous-pin and data evidence for that action.
- Each documented task can start in Marketplace or at its point of use. Try an owner and a member, a missing or wrong resource, an expired grant, an eligible reusable grant, a verified result, and returning from authentication. Test another team or app with a different pin and check that neither inherits an unauthorized resource. Use both themes at 360 px and desktop.
- Prove the actual provider result for each capability separately. Use the real Starter Web, Starter Worker, Shared Identity, or Platfolio projects under the test policy. An approved release, a saved grant, and a healthy workload are separate observations.
- **Available staging evidence.** Starter Web has deployed through the spoke's project-only Railway authorization and passed an app-level R2 round trip. Server is enabled for Starter Worker with retained image pins. Live Server SSH and rollback, Cloudflare managed DNS, and GitHub and Codex hosted acceptance remain separate checks. GitHub and Codex were awaiting staging hub review when this design was reconciled.
- **Implementation decisions that may require a matched contract revision.** Use existing routes, plan previews, operation reads, and provider continuations where supported. Include the matched browser, OpenAPI, and MCP changes for installation-level GitHub SSO, DNS provider selection and switching, and SSH key lifecycle where the existing contracts are insufficient. The spoke catalog query must use installation eligibility before paging. The sketches illustrate outcomes and do not authorize writes, approvals, or broader provider access. [Contract review policy](../sitemap.yaml#L4) · [Roles and seams](10-cordis-kernel-and-extension-seams.md)

## Staging integration candidates (proposal)

A candidate is an exact first-party integration build available only to a configured
staging hub team. Start with Server and its fleet. The same Marketplace intake,
review, Cordis activation and change journal apply to future integrations.
Native runners and proxy delivery belong to Server. A rehearsal spoke is a
workload of the fleet, with its own installation and Vault.

### Build, review and activate on staging

1. Select a package and an exact successful staging validation run. A protected
   staging build workflow verifies the source commit and allowed source ref,
   checks compatibility and packs only the selected integration using the stable
   packer. Test installation of the exact tarball in a clean workspace. For
   Server, build, sign and test the required native package targets and pin the
   matching proxy image and configuration protocol. The build runs without a
   main promotion, Production run, npm publish or Git tag. Reuse the running
   staging hub if compatible. When a change needs new contracts or host code,
   deploy the matching staging build first through the ordinary staging workflow.
2. The workflow writes immutable artifacts to a configured staging-only origin.
   Its attested manifest binds the target installation and team, repository and
   source ref, exact commit, validation run and attempt, build workflow, run and
   attempt, package name and prerelease version, SDK and declared access, and
   the tarball, executable bundle and auxiliary artifact digests. Server binds
   the signed descriptor, package target matrix, proxy digest and protocol.
   Use a distinct run-specific identity and prerelease version. Each build that
   can produce new bytes gets a new receipt. Keep the native DEB and RPM version
   encoding orderable within the staging sequence, with explicit upgrade and
   downgrade checks against the installed baseline. Host activation always uses
   exact artifact digests regardless of version ordering.
3. A reviewer opens **Administration → Integration reviews → Import staging
   candidate** and enters the build receipt and expected manifest digest. The
   installation resolves the receipt through trusted configuration and verifies
   the attestation and immutable artifacts. The request has no URL or trust
   override. Reuse intake's archive limits, package identity, compatibility and
   entry-point checks. Retain verified package bytes and the native and proxy
   artifacts needed for rollout and recovery before they can be selected. The
   reviewer sees the commit, run, target team, access requirements and digests.
   **Approve for staging** admits that exact artifact. Request changes and
   withdrawal retain the decision record. A different build requires its own
   review even when it comes from the same commit.
4. On **Team Marketplace → Installed**, an eligible owner selects the admitted
   candidate for Server and opens **Review upgrade**. The review pins the
   candidate and activation revision, fleet revision, target set, desired
   native and proxy digests, and retained predecessor. The interactive owner
   applies the change and follows **Fleet update**. The fleet uses its existing
   signed assignment, drain and rollout mechanism. A delegate installation's
   activation confers no host update authority.
5. **Review rollback** selects the authorized retained predecessor from the
   same scope. Check actual host pins in mixed-version fleets, local publisher
   trust for both directions, gateway quorum, artifact availability and protocol
   and state compatibility. Block unsafe rollback before applying. Apply a new
   journaled revision, fence superseded assignments, restore exact retained
   adapter, native and proxy pins as applicable, and verify convergence per
   host. Existing in-flight work follows its recorded digest. A failed wave
   pauses later waves and records host-level recovery separately from a
   fleet-wide rollback. Keep enrollment, Vault references, routes, DNS names,
   certificates and workload volumes through upgrade and rollback.

The receiver checks the configured installation identity, team, allowed package,
source workflow issuer and artifact scope at intake, review, preview and apply.
A staging publisher trust grant on runners is installation- and artifact-origin
scoped. A production runner rejects it. Provision staging native trust once
through the existing operator-controlled trust path, before changing enrolled
runners. Stable predecessor artifacts remain eligible on staging under their
own verified trust. Configure signing identities and artifact delivery as
operator inputs. Use isolated local test trust for rehearsal. Public release
and catalog reads, other teams, spoke imports and production runtimes cannot
resolve a candidate by its release ID, including through MCP or federation.

Status distinguishes **Admitted**, **Updating**, **Needs attention** and
**Verified**, and links to the operation and first affected runner. Report the
active and rollback pins, actual per-host native and proxy digests, readiness,
and the last external HTTPS observation. **Verified** requires convergence on
the selected target set and fresh external evidence for the rehearsal workload.
Receipt import, reviewer decisions and activation execution stay in the browser.
MCP can list admitted candidate pins, preview an exact change and read
authorized operation or fleet rollout status through existing tools.

### Configurable three-runner rehearsal

Keep the focused unit, route and single-host native checks. Add a full local
scenario that uses the same candidate admission and activation policies on a
disposable hub configured in staging mode, with isolated trust and storage.
The installed runner, proxy, workload deployment and gateway election are real.
Allow local provider doubles for infrastructure services such as artifact storage
and DNS, and record which are in use. The full scenario requires the existing
private-workspace workload from the Platfolio project under D49. A mock HTTPS
backend belongs in the fast route check.

The rehearsal takes a validated scenario profile. Scenario logic consumes
resolved resources and observations rather than naming hosts or probing ambient
system configuration.

| Profile input | Responsibilities |
| --- | --- |
| Environment driver and isolation | Provision or attach only explicitly marked disposable targets. Resolve the control plane and runner interfaces, local command execution, fault injection, cleanup, and diagnostic collection. A driver supplies supported host capabilities and can reuse declared caches and base images. |
| Runner inventory | Supply the requested node count and per-node base image or disposable target reference, architecture, CPU profile, OS or package family, capacity and network binding. The three-runner profile exercises active gateway plus two takeover candidates. The driver validates that the scenario can run on the requested topology. Include a no-AVX2 target when verifying x86-64 backward compatibility. |
| Network and trust | Supply an isolated network or driver-managed address allocation, private DNS strategy, shared endpoint configuration or allocation, TLS authority and probe vantage points. The gateway scenario requires a network that supports the configured election and floating address. Verify the peer protocol, private endpoint and TLS trust before testing failover. |
| Artifacts and workload | Supply exact baseline and candidate pins or declared build inputs, compatible proxy pins, the approved private workspace bundle, registry and artifact source, and test trust references. Supply the scoped team and enrollment configuration through the driver. Reference credentials through a local secret provider and keep them out of profiles and reports. |
| Assertions and lifecycle | Supply readiness deadlines, probe cadence, availability budget, failover deadline, minimum sustained observation, faults to exercise, cleanup policy and evidence directory. Record effective inputs and thresholds before the run. An unmet prerequisite blocks the full scenario and names the missing capability. |

Support running the same assertions with different driver profiles. On staging,
select the approved existing fleet and rehearsal spoke and use readback and
probes. Fault injection on a live runner requires an explicitly authorized
operator action. Local faults use disposable targets. Baseline artifact and
driver selection do not assume a hypervisor, OS, CPU, hostname, address, domain,
credentials, cloud provider or fixed ports. No provisioning or impact on
undeclared targets is allowed.

### Required evidence before declaring an upgrade verified

| Scenario | Evidence |
| --- | --- |
| Local clean start | Enroll and approve three clean runners with verified native packages. Verify the actual proxy, private DNS and trusted TLS, real shared gateway election, and rehearsal spoke launch. Record exact baseline state, workload placement and the inactive gateway candidates. |
| Local update and failure | Activate the candidate through Marketplace and exercise real signed assignments. Observe HTTPS throughout an approved workload host's readiness transition. Verify a revoked binding withdraws its route. Fault the active proxy and observe actual takeover and sustained HTTPS with the same endpoint and certificate. Exercise a failed assignment that pauses later waves and preserves the existing workload. |
| Local rollback | Apply the reviewed prior release, including when a wave stopped partway. Verify every host pin and readiness, lease reconciliation and continuity of the existing spoke. Prove that rollback can use retained bytes with the original candidate source unavailable. Preserve failure evidence and report any recovery needed. |
| Staging upgrade and rollback | Capture authorized run and review IDs, exact before/after pins, per-runner update and proxy evidence, and external DNS/TLS and workload probes before, during and after both directions. Report longest failure interval against the configured budget and any unexpected HTTP 404. Keep the rehearsal spoke URL and state. Verify serving a known route and a revoked route separately in the appropriate authorized fixture or workload. |
| Artifact and scope failures | Reject modified, wrong-run and wrong-issuer artifacts, receipt reuse with different bytes, a stale review or activation revision, incompatible protocol or missing native target, and an untrusted signer before any assignment. Check production, unauthorized teams, public catalog and spoke isolation through HTTP, browser and applicable MCP reads and previews. |

Report local, staging and negative tests separately. A mock provider result or
an update with incomplete host readback cannot certify a staging rollout.
