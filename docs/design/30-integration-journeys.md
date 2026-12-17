# Integration journeys for the hub and spoke

This is the product design baseline for the five official integration packages. It specifies how owners discover, enable, authorize, use, and verify each capability. The linked screens are design fixtures. The approved browser, HTTP, and MCP contracts remain authoritative for implementation. [Approved marketplace contract](https://github.com/fractalsynapse/platfolio/commit/e7de75faddc66665f5ecaa06bac8833e207b2ba0) · [Mockups by route](../design/mockups/README.md#first-party-integration-journeys)

## Make the next action visible

1. Start in the task whenever the owner already knows what to do. Offer **Connect Railway** on Launch, **Connect GitHub** on Import, and **Authorize a DNS zone** in Domains. Starting from Marketplace leads to the same task with the selected package and target carried forward.
2. In **Marketplace → Integrations**, show published version and review status, supported installation and process, and the capability available in this context. On a hub team, a spoke capability offers **Open private workspace** and lets an owner choose an eligible workspace. Preserve the selected package and task through sign-in. List workspace availability and team activation separately.
3. **Review activation** shows the exact version, scope, permissions the package can request, and any missing runtime. A hub owner selects the team pin. A spoke operator sets a workspace default, and a team owner can select an app override or explicitly disable the inherited package. Show the effective pin and its source in **Installed**.
4. **Connections** shows what the owner can use now and what to set up. Each row names the installation, approved resource, status, and last verification. On the hub, show deployed workspaces separately from current hub Railway grants. An expired or absent hub grant leaves the workspace visible with a scoped reconnect or open action. On the spoke, show grants the local owner can manage, including readiness for DNS, R2, Server, and worker access as their metadata becomes available. Display the first actionable blocker in the original task.
5. Connect the smallest eligible resource, verify it, and resume the saved task with the same app, environment, service, or workspace selected. An already verified grant offers reuse. A wrong resource preserves the task and explains the mismatch. Reports name the release and resource checked, never the credential value.
6. Enable, update, disable, disconnect, and review are different decisions. Updates use an exact reviewed release. Disabling stops new use, drains in-flight work, and keeps the connection and audit record. Disconnecting affects access to the resource and shows dependent operations before approval. Publisher approval changes catalog visibility only.

The hub uses its own limited Railway consent for installation management. The spoke keeps its own grants in local Vault or the worker account's approved credential store. The hub can link to the owning workspace without reading its secrets. Public **Access requirements** is a disclosure. **Connect** starts authorization in a signed-in task. [Discovery and connection workflow](../workflows.md#discover-an-integration-and-reuse-its-connection) · [Grant custody](18-hub-and-private-installations.md#where-data-and-authority-live)

## Storefront and installed lifecycle

The [store mockups](mockups/README.md#integration-storefront-and-management) show public search by provider, capability, and publisher. A listing shows the developer, reviewed release, requested access, and the installations each capability supports. On the hub, a spoke-only capability routes to a private workspace. An owner chooses the destination before activation review. The original app or hub task remains selected throughout setup.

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

## GitHub

### Import source, build, and use GHCR

From **Apps → Add app → Import Docker Compose**, choose or connect a GitHub App installation. On return, keep the selected tag and Compose path and show the repository and resolved commit. For a managed build, review the approved workflow and repository. GitHub Actions workload OIDC verifies the repository, workflow, and run before it can submit build evidence. GHCR pull access is scoped to the selected image repository. Use the immutable digest with its provenance and build report in deployment review. A publicly registered package awaiting hub review shows **In review** and no ordinary catalog activation. The hub exposes eligible capabilities, publishing, and workload verification where configured. App import, build dispatch, and registry use belong to the spoke. [Source and build mockups](../design/mockups/README.md#github-source-build-and-registry)

### Offer GitHub sign-in to people

Under the app's identity setup, select GitHub sign-in through the local identity broker when supported. Review the application, callback, and provider approval. Verify a browser sign-in to the intended app and show it as a separate grant. GitHub App repository access, Actions workload OIDC, and human OAuth have independent scope and evidence. A missing identity grant leaves already-authorized builds available. [Identity setup mockups](../design/mockups/README.md#github-human-sign-in)

## Cloudflare

### Manage app DNS

Start in the spoke at **App → Environment → Domains** for a deployed public service. Offer **Manage DNS with Cloudflare** when compatible, plus **Enter DNS records manually**. Both choices use the declared app Domain task. The current managed adapter is app- and environment-scoped. If Cloudflare is missing, identify package activation or the exact zone grant, then return to the original hostname. Verify the zone contains the hostname and review the intended routing and ownership records. Show record readback, HTTPS, and endpoint health as separate checks. The hub's **Workspace domains** covers Site, API, Identity, and Registry of the spoke itself and uses manual DNS with the present contract. Give that screen its own clearly labeled scope and a link to **Open private workspace** for app DNS. Treat managed workspace DNS as a separate capability proposal if required. [DNS mode, blocker, and outcome mockups](../design/mockups/README.md#cloudflare-app-dns)

### Attach R2 object storage

Start in **App → Environment → Configuration → Hosting** on the consuming container. Select an existing bucket and authorize only its required S3 operations. The spoke checks the exact account, bucket, service, and environment and stores credentials locally. Review which inputs the operation maps, then deploy or use an eligible redeploy. Display **Bucket access verified** for the provider check and **Read/write verified** only after an app-level object round trip. DNS permissions and R2 credentials remain separate. Backup and restore paths may select an R2 grant only when the recovery flow supports that destination. [R2 setup and outcome mockups](../design/mockups/README.md#cloudflare-r2-storage)

## Codex

Open **Support → Project → Support agent** on a spoke. Enable Codex for the effective supported worker scope and connect the approved worker account. Show the App Server readiness, project, tool allowlist, and authorization state before the first run. The hub catalog action opens the selected workspace's Support agent page. Work started there streams progress into its task, and a tool approval holds the exact action until an authorized person decides. Report the run result with its evidence and any outstanding review. Publishing or applying later changes follows its own approval. A worker missing App Server, GitHub issue access where required, or a signed-in account shows the matching blocker. [Worker setup and run mockups](../design/mockups/README.md#codex-support-agent)

## Server

Choose **Server** in **App → Environment → Configuration → Hosting**. Present one Server package. SSH is its connection method. Start setup from Hosting or **Connections → Server**, carrying the app and environment into the placement review. The operator installs the Compose agent, verifies the host key independently, and uses either the approved SSH key or password for the dedicated user. Store only the chosen credential via the local Vault path and verify the host, Compose project, and registry pull access. Review the exact image and named volume before deploy. Status shows observed image digests and readiness. Rollback compares the current and previous verified pins, hosting placement, and data compatibility. If a checkpoint or verified source-build evidence is missing, point to the specific requirement while the existing deployment remains available. [SSH setup and rollback mockups](../design/mockups/README.md#server-ssh-and-rollback)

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
- **Implementation decisions that may require a matched contract revision.** Use existing routes, plan previews, operation reads, and provider continuations where supported. Propose exact browser, OpenAPI, and MCP changes for missing provider grant setup or status, identity connection, managed workspace DNS, or repairs that change a locked contract. The sketches illustrate outcomes and do not authorize writes, approvals, or broader provider access. [Contract approval rule](../sitemap.yaml) · [Roles and seams](10-cordis-kernel-and-extension-seams.md)
