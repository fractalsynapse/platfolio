# Platfolio design index

Use this index to trace a user goal through its pages, operations, and reviewed visual states. It also provides a reverse lookup from a page or operation to its workflows. See the contract review record for design decisions and version history. Use implementation and acceptance evidence to verify what is deployed. [Product design](design.md) · [Color palette](design/platfolio-color-palette.png) · [Service design guide](workflows.md) · [Mockup inventory](design/mockups/README.md) · [Contract review](#contract-review)

[Workflows](#workflows) · [Acceptance walkthroughs](#acceptance-walkthroughs) · [Pages and mockups](#pages-and-mockups) · [Marketplace integration journeys](#marketplace-integration-journeys) · [OpenAPI and MCP lookup](#openapi-and-mcp-lookup) · [Contract review](#contract-review)

- Start with a workflow and its acceptance evidence. Open a page entry for the complete list of operations declared on that route and its mockup states.
- Each contract link points to the defining line. Operation IDs, tool names, route IDs, and example paths are searchable in this file.
- Route operations come from the sitemap or shared surface. Related API operations include installation, worker, and provider handoffs. MCP associations come from explicit tool bindings and UI route references. Each invocation uses the authorization policy in the MCP contract.
- Mockup paths show the concrete example and state. Suffixes in those paths may represent dialog states, fixture IDs, or a provider flow. Use the sitemap pattern for routing. Use the approved images for the corresponding state, theme, and viewport when implementing or testing the route. A dash indicates an unlisted binding or an unavailable mockup variant.

## Platform deployment dependencies

The [dependency contract draft](design/platform-deployment-dependencies.md)
covers provisioning managed PostgreSQL and binding shared identity or
services through capability adapters. It uses the existing Platforms
publication, app configuration, and deployment review routes.

## Marketplace integration journeys

This design places integration packages in **Marketplace → Integrations** alongside platforms. **Installed** shows exact releases and activation scopes. **Connections** owns provider authorization and reuse. The same marketplace detail leads to a scoped enable review from discovery, or back to the task that needs the capability. The [interactive preview](design/mockups/marketplace/integrations/preview.html#hub/connections?event=setup) starts at hub Connections and shows the transition into the private workspace. Its header context switcher opens the public view, a second hub team, the private workspace, or the hub review queue.

| Workflow | Browser surface and authority | Visual states |
| --- | --- | --- |
| Discover and decide where to enable | Public [Marketplace](#marketplace) and [Integration detail](#integration). Team owners can review a pin from their signed-in Marketplace. Show search, category, publisher, capabilities, exact release, review status, and eligible installations. | [Discovery, official release, and hub policy blocker](design/mockups/README.md#discover-marketplace-integrations) |
| Enable and manage in a workspace | [Team Marketplace](#team-marketplace) and [Review change](#review-plan). Hub owners enable an approved exact version per team. Spoke owners can validate a direct npm release and activate it for a hosted platform or the whole workspace. | [Spoke discovery, npm validation, activation, and installed outcome](design/mockups/README.md#enable-an-integration-in-a-private-workspace) |
| Connect and use | [Connections](#connections) and [App Domains](#app-domains), illustrated with Starter Web production. A team owner authorizes a provider resource, then returns to the exact app and environment. The shared change review resolves the requested record and observes DNS and HTTPS separately. | [Missing connection and verified app outcome](design/mockups/README.md#use-an-integration-in-an-app) |
| Disable | [Integration detail](#integration), [Installed in Team Marketplace](#team-marketplace), and [Review change](#review-plan). Show active consumers and impact before confirmation. New operations lose access at that scope. In-flight work can drain. The pinned release, connection records, and provider resources remain available for recovery or separate revocation. | [Dependency impact and verified disabled outcome](design/mockups/README.md#disable-an-integration) |
| Submit, review, and publish | Hub and spoke [Publishing](#hub-publishing) and hub [Administration](#installation-admin). An authenticated publisher submits the exact npm version, source, notes and ownership evidence. A hub reviewer approves the pinned artifact or returns a reason. Publisher status links to the matching reviewed release. | [Submission, queue review, and published listing outcome](design/mockups/README.md#publish-an-integration-for-review) |

**Placement and authority.** Official packages use `@platfolio/{name}`, such as `@platfolio/cloudflare` and `@platfolio/github`. Hub activation requires an approved `@platfolio` release. A community package can be reviewed and listed for spokes. A spoke owner can also import any exact npm release that passes manifest, SDK compatibility, and integrity validation, with local scope review before activation. Community code runs in the installation's isolated integration runner. The hub catalog distributes package metadata and exact release evidence. Provider grants and credential references stay within the installation that owns the connection. [Extension trust boundary](design/01-product-and-decisions.md#decision-register) · [Current locked package profiles](design/29-locked-plugin-profiles.md)

**Review evidence.** Submission validation records the tarball and runnable bundle integrity, declared SDK and capabilities, and the publisher evidence for an exact version. Verified npm provenance ties the source to the submitted artifact. A reviewer can verify package control manually when provenance is unavailable. Approval binds the examined artifact and allowed placement. A new npm release gets its own review and does not change an enabled pin.

**Contract review.** These screens show an Integrations tab and package details under Marketplace, an Installed view and npm import on spokes, an Integrations view in Publishing, and a release review queue in hub Administration. Current catalog and connection operations provide reference points for read and authorization flows. The maintainer approved the [matched sitemap, OpenAPI, and MCP revision](https://github.com/fractalsynapse/platfolio/commit/e7de75faddc66665f5ecaa06bac8833e207b2ba0) for package versions and eligibility, validation, activation plans, submissions, and review decisions. The preview uses local fixture data and hash navigation. Its paths and outcomes represent draft states. [Contract review policy](sitemap.yaml#L4) · [Existing integration operations](#operations-for-integrations) · [Existing connection operations](#operations-for-connections) · [Existing publishing operations](#operations-for-publishing)

### Staging integration candidates (draft)

On the configured staging hub, Administration imports and reviews a candidate
for one team. The eligible team reviews an upgrade or a retained rollback from
Marketplace → Installed. Use [Review change](#review-plan) and the existing
Server Fleet update route for decisions and per-host verification. The initial
rehearsal is Server with three runners and the existing private spoke workload.
[Workflow](workflows.md#rehearse-a-staging-integration-candidate) ·
[Configurable rehearsal and acceptance](design/30-integration-journeys.md#staging-integration-candidates-proposal) ·
[Mockup inventory](design/mockups/README.md#staging-integration-candidates-draft)

The proposed [enrolled runner download workflow](workflows.md#deliver-runner-updates-to-an-enrolled-host)
keeps the existing owner review and Fleet update pages. The updater fetches
only the assigned package and signature through the machine bridge. Its
installer establishes the enrollment and update trust. The storage service
keeps provider access behind that bridge.

| Draft state | Light, desktop and 360 px | Dark, desktop and 360 px |
| --- | --- | --- |
| Administration · Import build receipt | [Light](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#import-light) | [Dark](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#import-dark) |
| Administration · Verification blocker | [Light](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#blocked-light) | [Dark](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#blocked-dark) |
| Administration · Review exact build | [Light](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#review-light) | [Dark](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#review-dark) |
| Administration · Team admitted | [Light](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#admitted-light) | [Dark](design/mockups/dashboard/administration/integration-reviews/staging-candidate/preview.html#admitted-dark) |
| Team Marketplace · Installed | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#installed-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#installed-dark) |
| Review change · Upgrade | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#upgrade-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#upgrade-dark) |
| Fleet update · Runner blocked | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#blocked-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#blocked-dark) |
| Fleet update · Upgrade verified | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#verified-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#verified-dark) |
| Review change · Restore exact predecessor | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#rollback-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#rollback-dark) |
| Fleet update · Rollback verified | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#restored-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#restored-dark) |
| Staging delivery · Runner updates | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#scheduled-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#scheduled-dark) |
| Staging delivery · First blocker | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#paused-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#paused-dark) |
| Staging delivery · Verified fleet and spoke | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#finished-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/preview.html#finished-dark) |

| Staging delivery screenshots | Desktop | 360 px |
| --- | --- | --- |
| First blocker | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/paused-1440-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/paused-1440-dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/paused-360-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/paused-360-dark.png) |
| Verified fleet and spoke | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/finished-1440-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/finished-1440-dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/finished-360-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/staging-candidate/finished-360-dark.png) |

### Integration store walkthroughs

Use the [interactive storefront](design/mockups/marketplace/integrations/preview.html#public/catalog) and [publisher preview](design/mockups/marketplace/integrations/preview.html#hub/publishing). These fixtures extend the original provider task designs with a full storefront, installed lifecycle, and publisher and reviewer decisions. [Design and authority](design/30-integration-journeys.md)

**Discovery, placement, and scoped controls**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Public marketplace · Hub integrations | [Light](design/mockups/marketplace/integrations/storefront/public/light.webp) | [Dark](design/mockups/marketplace/integrations/storefront/public/dark.webp) | [Light](design/mockups/marketplace/integrations/storefront/public/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/storefront/public/compact-dark.webp) |
| Hub Marketplace · Hub-eligible integrations only | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/hub/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/hub/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/hub/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/hub/compact-dark.webp) |
| Spoke Marketplace · Browse reviewed releases or add from npm | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/spoke/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/spoke/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/spoke/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/spoke/compact-dark.webp) |
| Spoke npm import · Incompatible SDK | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-incompatible/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-incompatible/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-incompatible/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-incompatible/compact-dark.webp) |
| Spoke npm import · Validated local release | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-validated/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-validated/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-validated/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/import-validated/compact-dark.webp) |
| Hub Installed · Team pins | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/installed-hub/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/installed-hub/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/installed-hub/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/storefront/installed-hub/compact-dark.webp) |
| Spoke Installed · Platform and workspace pins | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/installed-spoke/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/installed-spoke/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/installed-spoke/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/storefront/installed-spoke/compact-dark.webp) |
| Cloudflare · An explicit app disable masks the workspace default | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/override-disabled/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/override-disabled/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/override-disabled/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/override-disabled/compact-dark.webp) |
| Cloudflare · Review provider disconnection separately | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disconnect-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disconnect-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disconnect-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disconnect-review/compact-dark.webp) |
| Railway · Review rollback to the previous integration release | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/rollback-review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/rollback-review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/rollback-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/rollback-review/compact-dark.webp) |
| Railway · Active hub release withdrawn | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/withdrawal-blocked/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/withdrawal-blocked/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/withdrawal-blocked/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/withdrawal-blocked/compact-dark.webp) |
| Community release · Unavailable on signed-in hub | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/community/store-spoke-only/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/community/store-spoke-only/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/community/store-spoke-only/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/community/store-spoke-only/compact-dark.webp) |
| Railway update · Candidate unavailable, current version stays active | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-blocked/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-blocked/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-blocked/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-blocked/compact-dark.webp) |
| Railway update · New pin verified | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-verified/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-verified/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-verified/compact-dark.webp) |
| Cloudflare override · Review re-enable at the original scope | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/re-enable-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/re-enable-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/re-enable-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/re-enable-review/compact-dark.webp) |
| Public marketplace · Private workspace integrations | [Light](design/mockups/marketplace/integrations/storefront/public-spoke/light.webp) | [Dark](design/mockups/marketplace/integrations/storefront/public-spoke/dark.webp) | [Light](design/mockups/marketplace/integrations/storefront/public-spoke/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/storefront/public-spoke/compact-dark.webp) |

**Railway listing and installed lifecycle**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Railway · Store listing and supported capabilities | [Light](design/mockups/marketplace/integrations/railway/store-listing/light.webp) | [Dark](design/mockups/marketplace/integrations/railway/store-listing/dark.webp) | [Light](design/mockups/marketplace/integrations/railway/store-listing/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/railway/store-listing/compact-dark.webp) |
| Railway · Choose eligible scope | [Light](design/mockups/marketplace/integrations/railway/choose-scope/light.webp) | [Dark](design/mockups/marketplace/integrations/railway/choose-scope/dark.webp) | [Light](design/mockups/marketplace/integrations/railway/choose-scope/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/railway/choose-scope/compact-dark.webp) |
| Railway · Review exact version and activation scope | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/activation-review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/activation-review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/activation-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/activation-review/compact-dark.webp) |
| Railway · Manage active pin and connection | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/manage-pin/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/manage-pin/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/manage-pin/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/manage-pin/compact-dark.webp) |
| Railway · Compare an available update | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/update-review/compact-dark.webp) |
| Railway · Review disabling affected tasks | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/disable-review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/disable-review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/disable-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/railway/disable-review/compact-dark.webp) |
| Railway spoke · Review app or workspace approval | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-activation/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-activation/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-activation/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-activation/compact-dark.webp) |
| Railway spoke · Manage the inherited workspace pin | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-inherited/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-inherited/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-inherited/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/railway/spoke-inherited/compact-dark.webp) |

**Railway launch, hosting, and recovery**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Railway hub launch · Review | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-review/compact-dark.webp) |
| Railway hub launch · Verified result | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-verified/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-verified/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-launch-verified/compact-dark.webp) |
| Railway hub workspace update · Review | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-review/compact-dark.webp) |
| Railway hub workspace update · Verified result | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-verified/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-verified/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/integration-update-verified/compact-dark.webp) |
| Railway spoke app hosting · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-review/compact-dark.webp) |
| Railway spoke app hosting · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-verified/compact-dark.webp) |
| Railway volume backup · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-review/compact-dark.webp) |
| Railway volume backup · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-backup-verified/compact-dark.webp) |
| Railway volume restore · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-review/compact-dark.webp) |
| Railway volume restore · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-restore-verified/compact-dark.webp) |
| Railway spoke app hosting · Authorize provider access | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-authorize/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-authorize/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-authorize/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-hosting-authorize/compact-dark.webp) |

**GitHub listing and installed lifecycle**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| GitHub · Store listing and supported capabilities | [Light](design/mockups/marketplace/integrations/github/store-listing/light.webp) | [Dark](design/mockups/marketplace/integrations/github/store-listing/dark.webp) | [Light](design/mockups/marketplace/integrations/github/store-listing/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/github/store-listing/compact-dark.webp) |
| GitHub · Choose eligible scope | [Light](design/mockups/marketplace/integrations/github/choose-scope/light.webp) | [Dark](design/mockups/marketplace/integrations/github/choose-scope/dark.webp) | [Light](design/mockups/marketplace/integrations/github/choose-scope/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/github/choose-scope/compact-dark.webp) |
| GitHub · Review exact version and activation scope | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/activation-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/activation-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/activation-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/activation-review/compact-dark.webp) |
| GitHub · Manage active pin and connection | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/manage-pin/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/manage-pin/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/manage-pin/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/manage-pin/compact-dark.webp) |
| GitHub · Compare an available update | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/update-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/update-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/update-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/update-review/compact-dark.webp) |
| GitHub · Review disabling affected tasks | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/disable-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/disable-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/disable-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/github/disable-review/compact-dark.webp) |
| GitHub hub · Review approved team capabilities | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-activation/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-activation/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-activation/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-activation/compact-dark.webp) |
| GitHub hub · Manage the hub team pin | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-manage/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-manage/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-manage/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/github/team-manage/compact-dark.webp) |

**GitHub repository, build, registry, and sign-in**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| GitHub repository import · Review | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-review/compact-dark.webp) |
| GitHub repository import · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-verified/compact-dark.webp) |
| GitHub Actions and workload OIDC · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-review/compact-dark.webp) |
| GitHub Actions and workload OIDC · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-actions-verified/compact-dark.webp) |
| GitHub scoped GHCR pull · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-review/compact-dark.webp) |
| GitHub scoped GHCR pull · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-ghcr-verified/compact-dark.webp) |
| GitHub human sign-in · Review | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-review/compact-dark.webp) |
| GitHub human sign-in · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-oauth-verified/compact-dark.webp) |
| GitHub repository import · Wrong resource | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-scope-mismatch/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-scope-mismatch/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-scope-mismatch/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-import-scope-mismatch/compact-dark.webp) |

**Cloudflare listing and installed lifecycle**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Cloudflare · Store listing and supported capabilities | [Light](design/mockups/marketplace/integrations/cloudflare/store-listing/light.webp) | [Dark](design/mockups/marketplace/integrations/cloudflare/store-listing/dark.webp) | [Light](design/mockups/marketplace/integrations/cloudflare/store-listing/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/cloudflare/store-listing/compact-dark.webp) |
| Cloudflare · Choose eligible scope | [Light](design/mockups/marketplace/integrations/cloudflare/choose-scope/light.webp) | [Dark](design/mockups/marketplace/integrations/cloudflare/choose-scope/dark.webp) | [Light](design/mockups/marketplace/integrations/cloudflare/choose-scope/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/cloudflare/choose-scope/compact-dark.webp) |
| Cloudflare · Review exact version and activation scope | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/activation-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/activation-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/activation-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/activation-review/compact-dark.webp) |
| Cloudflare · Manage active pin and connection | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/manage-pin/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/manage-pin/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/manage-pin/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/manage-pin/compact-dark.webp) |
| Cloudflare · Compare an available update | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/update-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/update-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/update-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/update-review/compact-dark.webp) |
| Cloudflare · Review disabling affected tasks | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disable-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disable-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disable-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/cloudflare/disable-review/compact-dark.webp) |

**Cloudflare DNS and R2 tasks**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Cloudflare managed app DNS · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-review/compact-dark.webp) |
| Cloudflare managed app DNS · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-verified/compact-dark.webp) |
| Cloudflare R2 attachment · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-review/compact-dark.webp) |
| Cloudflare R2 attachment · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verified/compact-dark.webp) |
| Cloudflare managed app DNS · Verification failed | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-failed/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-failed/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-failed/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-managed-dns-failed/compact-dark.webp) |
| Cloudflare R2 attachment · Verification in progress | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verifying/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verifying/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verifying/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-storage-verifying/compact-dark.webp) |
| Cloudflare DNS · Manual entry and verification fallback | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-manual-dns/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-manual-dns/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-manual-dns/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-manual-dns/compact-dark.webp) |

**Codex listing and installed lifecycle**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Codex · Store listing and supported capabilities | [Light](design/mockups/marketplace/integrations/codex/store-listing/light.webp) | [Dark](design/mockups/marketplace/integrations/codex/store-listing/dark.webp) | [Light](design/mockups/marketplace/integrations/codex/store-listing/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/codex/store-listing/compact-dark.webp) |
| Codex · Choose eligible scope | [Light](design/mockups/marketplace/integrations/codex/choose-scope/light.webp) | [Dark](design/mockups/marketplace/integrations/codex/choose-scope/dark.webp) | [Light](design/mockups/marketplace/integrations/codex/choose-scope/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/codex/choose-scope/compact-dark.webp) |
| Codex · Review exact version and activation scope | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/activation-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/activation-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/activation-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/activation-review/compact-dark.webp) |
| Codex · Manage active pin and connection | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/manage-pin/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/manage-pin/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/manage-pin/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/manage-pin/compact-dark.webp) |
| Codex · Compare an available update | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/update-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/update-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/update-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/update-review/compact-dark.webp) |
| Codex · Review disabling affected tasks | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/disable-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/disable-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/disable-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/codex/disable-review/compact-dark.webp) |
| Codex · Unavailable on signed-in hub | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/codex/spoke-handoff/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/codex/spoke-handoff/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/codex/spoke-handoff/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/codex/spoke-handoff/compact-dark.webp) |

**Codex support and tool approval**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Codex support worker account and run · Review | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-review/compact-dark.webp) |
| Codex support worker account and run · Verified result | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-worker-run-verified/compact-dark.webp) |
| Codex scoped tool approval · Review | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-review/compact-dark.webp) |
| Codex scoped tool approval · Verified result | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-verified/compact-dark.webp) |
| Codex scoped tool approval · Tool request declined | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-declined/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-declined/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-declined/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-tool-approval-declined/compact-dark.webp) |
| Codex · Enable from the blocked support task | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-enable-first/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-enable-first/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-enable-first/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-enable-first/compact-dark.webp) |

**Server listing and installed lifecycle**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Server · Store listing and supported capabilities | [Light](design/mockups/marketplace/integrations/server/store-listing/light.webp) | [Dark](design/mockups/marketplace/integrations/server/store-listing/dark.webp) | [Light](design/mockups/marketplace/integrations/server/store-listing/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/server/store-listing/compact-dark.webp) |
| Server · Choose eligible scope | [Light](design/mockups/marketplace/integrations/server/choose-scope/light.webp) | [Dark](design/mockups/marketplace/integrations/server/choose-scope/dark.webp) | [Light](design/mockups/marketplace/integrations/server/choose-scope/compact-light.webp) | [Dark](design/mockups/marketplace/integrations/server/choose-scope/compact-dark.webp) |
| Server · Review exact version and activation scope | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/activation-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/activation-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/activation-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/activation-review/compact-dark.webp) |
| Server · Manage active pin and connection | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/manage-pin/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/manage-pin/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/manage-pin/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/manage-pin/compact-dark.webp) |
| Server · Compare an available update | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/update-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/update-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/update-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/update-review/compact-dark.webp) |
| Server · Review disabling affected tasks | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/disable-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/disable-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/disable-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/marketplace/integrations/server/disable-review/compact-dark.webp) |
| Server · Unavailable on signed-in hub | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/server/spoke-handoff/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/server/spoke-handoff/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/server/spoke-handoff/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/server/spoke-handoff/compact-dark.webp) |

**Server SSH deployment and application rollback**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Server SSH setup and deployment · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-review/compact-dark.webp) |
| Server SSH setup and deployment · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-verified/compact-dark.webp) |
| Server application rollback · Review | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-review/compact-dark.webp) |
| Server application rollback · Verified result | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-image-rollback-verified/compact-dark.webp) |
| Server SSH setup and deployment · Authorize provider access | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-authorize/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-authorize/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-authorize/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-ssh-deploy-authorize/compact-dark.webp) |

**Publisher submission and status**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Publisher dashboard · Empty state | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-empty/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-empty/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-empty/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-empty/compact-dark.webp) |
| Publisher dashboard · Decisions across releases | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-history/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-history/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-history/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-history/compact-dark.webp) |
| Exact release submission · Package and source | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-submit/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-submit/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-submit/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-submit/compact-dark.webp) |
| Validation blocked · Official release requires attestation | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validation-blocked/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validation-blocked/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validation-blocked/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validation-blocked/compact-dark.webp) |
| Ready to submit · Exact artifact and capabilities verified | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validated/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validated/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validated/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-validated/compact-dark.webp) |
| In review · Community npm package-control challenge | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-package-control/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-package-control/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-package-control/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-package-control/compact-dark.webp) |
| Changes requested · Reason and next exact version | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-changes-requested/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-changes-requested/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-changes-requested/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-changes-requested/compact-dark.webp) |
| Official release · Published and linked to Marketplace | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-official/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-official/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-official/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-official/compact-dark.webp) |
| Community release · Published for private workspaces | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-community/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-community/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-community/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-published-community/compact-dark.webp) |
| Withdrawn release · Decision remains visible | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-withdrawn/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-withdrawn/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-withdrawn/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/store-withdrawn/compact-dark.webp) |

**Hub review, publication, and withdrawal**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Hub Administration · Queue of exact pending releases | [Light](design/mockups/dashboard/administration/integration-reviews/store-pending/light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-pending/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/store-pending/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-pending/compact-dark.webp) |
| Official artifact · Trusted release attestation review | [Light](design/mockups/dashboard/administration/integration-reviews/store-official-review/light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-official-review/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/store-official-review/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-official-review/compact-dark.webp) |
| Community artifact · Pending package-control evidence | [Light](design/mockups/dashboard/administration/integration-reviews/store-community-blocked/light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-community-blocked/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/store-community-blocked/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-community-blocked/compact-dark.webp) |
| Community artifact · Exact tag verified and ready for decision | [Light](design/mockups/dashboard/administration/integration-reviews/store-community-verified/light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-community-verified/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/store-community-verified/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-community-verified/compact-dark.webp) |
| Stale decision · Reload immutable release evidence | [Light](design/mockups/dashboard/administration/integration-reviews/store-stale-review/light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-stale-review/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/store-stale-review/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-stale-review/compact-dark.webp) |
| Published artifact · Review withdrawal impact | [Light](design/mockups/dashboard/administration/integration-reviews/store-withdraw-review/light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-withdraw-review/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/store-withdraw-review/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-withdraw-review/compact-dark.webp) |
| Decision history · Published, returned, and withdrawn | [Light](design/mockups/dashboard/administration/integration-reviews/store-decision-history/light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-decision-history/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/store-decision-history/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integration-reviews/store-decision-history/compact-dark.webp) |

**DNS provider selection and switch**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| App Domains · Choose manual DNS or an eligible provider | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-selection/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-selection/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-selection/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-selection/compact-dark.webp) |
| App Domains · Authorize the matching DNS zone | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-zone-required/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-zone-required/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-zone-required/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-zone-required/compact-dark.webp) |
| App Domains · Review Railway records to provision in Cloudflare | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-provision-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-provision-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-provision-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-provision-review/compact-dark.webp) |
| App Domains · Switch from Cloudflare to another DNS provider | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch/compact-dark.webp) |
| App Domains · Candidate records ready while delegation is pending | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-delegation-pending/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-delegation-pending/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-delegation-pending/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-delegation-pending/compact-dark.webp) |
| App Domains · New DNS provider and HTTPS verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-switch-verified/compact-dark.webp) |
| App Domains · Review return to manual DNS | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-manual-review/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-manual-review/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-manual-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/provider-manual-review/compact-dark.webp) |

**GitHub sign-in for Platfolio**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Hub Administration · Configure GitHub as an identity provider | [Light](design/mockups/dashboard/administration/integrations/github-sign-in/setup/light.webp) | [Dark](design/mockups/dashboard/administration/integrations/github-sign-in/setup/dark.webp) | [Light](design/mockups/dashboard/administration/integrations/github-sign-in/setup/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integrations/github-sign-in/setup/compact-dark.webp) |
| Spoke Administration · Local GitHub sign-in verified | [Light](design/mockups/dashboard/administration/integrations/github-sign-in/spoke-verified/light.webp) | [Dark](design/mockups/dashboard/administration/integrations/github-sign-in/spoke-verified/dark.webp) | [Light](design/mockups/dashboard/administration/integrations/github-sign-in/spoke-verified/compact-light.webp) | [Dark](design/mockups/dashboard/administration/integrations/github-sign-in/spoke-verified/compact-dark.webp) |
| Hub login · Continue with GitHub | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-sign-in/light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-sign-in/dark.webp) | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-sign-in/compact-light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-sign-in/compact-dark.webp) |
| Spoke login · Continue with GitHub | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/github-sign-in/light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/github-sign-in/dark.webp) | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/github-sign-in/compact-light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/github-sign-in/compact-dark.webp) |
| GitHub callback · Retry or sign in locally | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-retry/light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-retry/dark.webp) | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-retry/compact-light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-retry/compact-dark.webp) |
| GitHub callback · Account verified | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-verified/light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-verified/dark.webp) | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-verified/compact-light.webp) | [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/github-verified/compact-dark.webp) |

**Server SSH key management**

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Server Connection · SSH credentials and placement | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-keys/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-keys/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-keys/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-keys/compact-dark.webp) |
| Server Connection · Create a Vault-backed SSH key | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-create/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-create/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-create/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-create/compact-dark.webp) |
| Server Connection · Import a private key | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-import/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-import/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-import/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-import/compact-dark.webp) |
| Server Connection · Install and verify the public half | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-authorize/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-authorize/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-authorize/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-authorize/compact-dark.webp) |
| Server Connection · SSH key verified against the host | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-verified/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-verified/compact-dark.webp) |
| Server Connection · Rotate a key without losing access | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-rotate/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-rotate/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-rotate/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-rotate/compact-dark.webp) |
| Server Connection · Retire the prior key after replacement | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-retire/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-retire/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-retire/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/server/ssh-key-retire/compact-dark.webp) |

Provider artwork · [github-mark-light.svg](design/mockups/assets/github-mark-light.svg) · [github-mark-dark.svg](design/mockups/assets/github-mark-dark.svg) · [cloudflare-lockup.png](design/mockups/assets/cloudflare-lockup.png) · [codex-lockup-light.svg](design/mockups/assets/codex-lockup-light.svg) · [codex-lockup-dark.svg](design/mockups/assets/codex-lockup-dark.svg)

### Hub Server runners (draft)

### Reusable fleet installer proposal

The [fleet enrollment design](design/31-server-runner-fabric.md#reuse-a-fleet-installer-across-servers-and-installations) covers the fixed `platfolio-runner-installer.sh` filename, its seven-day window, and grant replacement under Fleet access while pending approvals stay intact. The [sign-in proposal](design/31-server-runner-fabric.md#runner-sign-in-and-continuation-proposal) covers repeat downloads and return after confirmation. These draft states use the same responsive shell at desktop and 360 px.

| Runner installer state | Light | Dark |
| --- | --- | --- |
| Reusable installer | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#install-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#install-dark) |
| Enrollment expired | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerexpired-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerexpired-dark) |
| Fleet access · Replace enrollment grant | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerreplace-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerreplace-dark) |
| Fleet access · Replacement downloaded after sign-in | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerresumed-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerresumed-dark) |
| Fleet access · Enrollment changed during sign-in | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerstale-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#installerstale-dark) |

### Runner certificates and CLI proposal

The [fleet certificate and CLI design](design/31-server-runner-fabric.md#fleet-certificates-and-the-runner-cli-proposal) links the Server runners page to the scoped certificate inventory, spoke renewal review, and the signed runner CLI. These draft certificate states cover desktop and 360 px in both themes.

| Runner certificates state | Light | Dark |
| --- | --- | --- |
| Expiring in 30 days | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#due-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#due-dark) |
| All certificates | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#all-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#all-dark) |
| DNS connection blocker | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#blocked-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#blocked-dark) |
| Bulk renewal review | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#review-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#review-dark) |
| Renewal progress | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#renewing-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#renewing-dark) |
| Verified HTTPS | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#verified-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#verified-dark) |
| Hub certificate inventory | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#hub-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/certificates/preview.html#hub-dark) |

The [proposed shared Server fleet](design/31-server-runner-fabric.md#proposed-shared-server-fleet) covers a single server inventory, app and spoke placement, separate ingress, and marketplace-driven runner updates. The screens below cover the current discovery flow.

The [matched shared fleet review](design/31-server-runner-fabric.md#matched-contract-review) maps draft browser destinations, HTTP operations and MCP tools. See the [shared fleet draft mockups](design/mockups/README.md#shared-server-fleet-draft) for inventory and enrollment, placement review, fleet access and update status.

The [draft private registry pull contract](design/31-server-runner-fabric.md#scoped-private-registry-pulls) adds lease-bound image access to the existing Server app deployment review and progress pages.

The [private fleet ingress proposal](design/31-server-runner-fabric.md#proposed-private-fleet-ingress-and-attested-workspace-releases) adds the following draft states at desktop and 360 px.

| Route and state | Light | Dark |
| --- | --- | --- |
| Fleet access · Private DNS record pending | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#ingress-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#ingress-dark) |
| Fleet access · Private ingress verified | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#ingressready-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#ingressready-dark) |
| Fleet access · Draft floating IP review | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#failoverreview-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#failoverreview-dark) |
| Fleet access · Draft standby certificate blocker | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#failoverblocked-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#failoverblocked-dark) |
| Fleet access · Draft verified automatic takeover | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#failoveractive-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#failoveractive-dark) |
| Server placement review · Attested workspace and stable addresses | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#workspaceready-light) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#workspaceready-dark) |

The updated Server runners preview covers the inline installer, a visual fingerprint check, and the move from awaiting approval to host readiness in both themes at desktop and 360 px. The approved runner keeps its readiness action when its heartbeat is stale.
[Pending approval, light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#inventory-light) · [Pending approval, dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#inventory-dark) ·
[Registration blocker, light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#registrationblocked-light) · [Registration blocker, dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#registrationblocked-dark) ·
[Approved and waiting for DNS, light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#readiness-light) · [Approved and waiting for DNS, dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/shared-fleet/preview.html#readiness-dark).

The **Server fabrics** discovery mockup covers both hub and spoke at 1440 px and 360 px. The download state shows the verified operating systems, access to package repositories for automatic curl and OpenSSL setup, and the path to fingerprint approval and TLS readiness.
[Download blocker, light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#blocked-light) · [Download blocker, dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#blocked-dark) ·
[Download, light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#download-light) · [Download, dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#download-dark) ·
[Pending approval, light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#pending-light) · [Pending approval, dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#pending-dark) ·
[Verified, light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#ready-light) · [Verified, dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/fabrics/discovery.html#ready-dark).

The earlier screens below are superseded. Use the discovery mockups above for new enrollment.

Open the [interactive Server runner preview](design/mockups/marketplace/integrations/preview.html#hub/server-runners). The [proposed journey](design/30-integration-journeys.md#proposed-hub-launch-with-a-server-runner) covers setup, team approval, host eligibility, and deployment evidence. The installer command and registration code in these mockups are illustrative.

The [draft fabric DNS-01 authorization](design/31-server-runner-fabric.md#bootstrap-with-temporary-dns-authorization) adds a short-lived provider consent on the existing rollout target page after fingerprint approval. Spokes keep ongoing DNS grants in their own Vault. The screens below show the earlier single-host setup. Review the proposed states alongside the matched [sitemap](sitemap.yaml) · [OpenAPI](openapi.yaml) · [MCP](mcp.yaml).

The [approved contract](design/30-integration-journeys.md#contract-review-scope) binds the hub Connections, Launch and journal pages to runner inventory, interactive enrollment and the Server spoke plan preview. The runner enrollment and job channel has separate HTTP authority. [Sitemap](sitemap.yaml) · [OpenAPI](openapi.yaml) · [MCP](mcp.yaml)

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| Inventory and registration queue | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/inventory/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/inventory/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/inventory/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/inventory/compact-dark.webp) |
| Install command and team setup code | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/install/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/install/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/install/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/install/compact-dark.webp) |
| Expired code and reset | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/expired-code/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/expired-code/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/expired-code/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/expired-code/compact-dark.webp) |
| Review the runner fingerprint and preflight | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/review/compact-dark.webp) |
| Reject a pending runner | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/reject/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/reject/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/reject/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/reject/compact-dark.webp) |
| Approved · Waiting for verified heartbeat | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/checking/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/checking/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/checking/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/checking/compact-dark.webp) |
| Ready server and launch entry | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/ready/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/ready/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/ready/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/ready/compact-dark.webp) |
| Offline server and recovery action | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/offline/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/offline/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/offline/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/server-runners/offline/compact-dark.webp) |
| Launch · Eligible host needed | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-needed/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-needed/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-needed/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-needed/compact-dark.webp) |
| Launch · Signed release and destination review | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-review/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-review/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-review/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-review/compact-dark.webp) |
| Private workspace ready for local first sign-in | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-verified/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-verified/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-verified/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/server-runner-verified/compact-dark.webp) |
| Review a pinned workspace update | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-lab/server-runner-update/light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-lab/server-runner-update/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-lab/server-runner-update/compact-light.webp) | [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-lab/server-runner-update/compact-dark.webp) |

### First-party integration screens

Start at [hub Connections](design/mockups/marketplace/integrations/preview.html#hub/connections?event=setup) or the [private workspace task list](design/mockups/marketplace/integrations/preview.html#spoke/journeys). The [integration journey specification](design/30-integration-journeys.md) defines setup, review, verification, and contract boundaries. Each image is a fixture for the named route and state.

**Railway hub launch**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Hub Connections · Enable Railway for the hub team | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/integration-enable-needed/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/integration-enable-needed/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/integration-enable-needed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/integration-enable-needed/compact-dark.webp) |
| Hub Connections · Workspace exists while consent is missing | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/integration-readiness/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/integration-readiness/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/integration-readiness/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/integration-readiness/compact-dark.webp) |
| Hub Workspace domains · Manual DNS | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/domains/manual-dns/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/domains/manual-dns/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/domains/manual-dns/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/domains/manual-dns/compact-dark.webp) |
| Hub launch · Railway grant needed | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-railway-needed/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-railway-needed/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-railway-needed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/integration-railway-needed/compact-dark.webp) |
| Hub launch · Spoke verified | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/integration-launch-verified/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/integration-launch-verified/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/integration-launch-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/product-engineering/integration-launch-verified/compact-dark.webp) |

**Railway spoke hosting and recovery**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Railway hosting · Project authorization needed | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-railway-connect/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-railway-connect/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-railway-connect/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-railway-connect/compact-dark.webp) |
| Railway hosting · Image and HTTPS verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-railway-verified/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-railway-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-railway-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-railway-verified/compact-dark.webp) |
| Railway recovery · A verified checkpoint is required | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-checkpoint/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-checkpoint/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-checkpoint/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-checkpoint/compact-dark.webp) |
| Railway recovery · Restore verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-restored/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-restored/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-restored/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-railway-restored/compact-dark.webp) |

**GitHub source, build, and registry**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| GitHub import · Repository grant needed | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-repository/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-repository/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/new/integration-github-repository/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/new/integration-github-repository/compact-dark.webp) |
| GitHub build · Workload identity and exact GHCR pull verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-github-build-verified/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-github-build-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-github-build-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/deployments/integration-github-build-verified/compact-dark.webp) |

**GitHub human sign-in**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| GitHub identity · App OAuth grant needed | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-oauth/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-oauth/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-oauth/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-oauth/compact-dark.webp) |
| GitHub identity · Browser sign-in verified | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-sign-in-verified/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-sign-in-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-sign-in-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity/environments/production/configuration/integration-github-sign-in-verified/compact-dark.webp) |

**Cloudflare app DNS**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Cloudflare on the hub · Open a private workspace | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/cloudflare/open-workspace/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/cloudflare/open-workspace/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/cloudflare/open-workspace/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace/integrations/cloudflare/open-workspace/compact-dark.webp) |
| App Domains · Cloudflare zone needed | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-zone/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-zone/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-zone/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-zone/compact-dark.webp) |
| App Domains · DNS, HTTPS and endpoint verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-verified/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/domains/integration-cloudflare-verified/compact-dark.webp) |

**Cloudflare R2 storage**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| R2 attachment · Exact bucket grant needed | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-grant/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-grant/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-grant/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-grant/compact-dark.webp) |
| R2 attachment · Bucket and app read/write verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-verified/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-web/environments/staging/configuration/integration-r2-verified/compact-dark.webp) |

**Codex support agent**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Codex support agent · Worker account needed | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-authorize/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-authorize/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-authorize/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-authorize/compact-dark.webp) |
| Codex support agent · Run evidence and draft | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-complete/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-complete/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-complete/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/support/platfolio/agent/integration-codex-complete/compact-dark.webp) |

**Server SSH and rollback**

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Server hosting · SSH and placement needed | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-server-connect/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-server-connect/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-server-connect/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/configuration/integration-server-connect/compact-dark.webp) |
| Server hosting · Image and worker verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/deployments/integration-server-verified/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/deployments/integration-server-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/deployments/integration-server-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/deployments/integration-server-verified/compact-dark.webp) |
| Server rollback · Recovery evidence needed | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-blocked/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-blocked/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-blocked/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-blocked/compact-dark.webp) |
| Server rollback · Previous digest and original volume verified | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-verified/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-verified/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/starter-worker/environments/staging/lifecycle/integration-server-rollback-verified/compact-dark.webp) |

### Original marketplace mockup states

The first-party screens above supersede the provider placement and setup details in the earlier fixtures below.

#### Discover marketplace integrations

| Draft state | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Hub Marketplace · Integrations catalog | [Light](design/mockups/marketplace/integrations/catalog/light.webp) · [Dark](design/mockups/marketplace/integrations/catalog/dark.webp) | [Light](design/mockups/marketplace/integrations/catalog/compact-light.webp) · [Dark](design/mockups/marketplace/integrations/catalog/compact-dark.webp) |
| Official GitHub release and capabilities | [Light](design/mockups/marketplace/integrations/github/official/light.webp) · [Dark](design/mockups/marketplace/integrations/github/official/dark.webp) | [Light](design/mockups/marketplace/integrations/github/official/compact-light.webp) · [Dark](design/mockups/marketplace/integrations/github/official/compact-dark.webp) |
| Review GitHub enable for a hub team | [Light](design/mockups/marketplace/integrations/github/enable/light.webp) · [Dark](design/mockups/marketplace/integrations/github/enable/dark.webp) | [Light](design/mockups/marketplace/integrations/github/enable/compact-light.webp) · [Dark](design/mockups/marketplace/integrations/github/enable/compact-dark.webp) |
| First blocker · Community release cannot run on the hub | [Light](design/mockups/marketplace/integrations/northline-dns/hub-blocked/light.webp) · [Dark](design/mockups/marketplace/integrations/northline-dns/hub-blocked/dark.webp) | [Light](design/mockups/marketplace/integrations/northline-dns/hub-blocked/compact-light.webp) · [Dark](design/mockups/marketplace/integrations/northline-dns/hub-blocked/compact-dark.webp) |

#### Enable an integration in a private workspace

| Draft state | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Spoke Marketplace · Browse or add from npm | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/catalog/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/catalog/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/catalog/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/catalog/compact-dark.webp) |
| First blocker · Incompatible npm release | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-blocked/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-blocked/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-blocked/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-blocked/compact-dark.webp) |
| Validated unlisted npm package ready to review | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-validated/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-validated/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-validated/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/npm-validated/compact-dark.webp) |
| Review Cloudflare enable for Starter Web | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enable/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enable/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enable/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enable/compact-dark.webp) |
| Cloudflare enabled with a scoped next action | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enabled/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enabled/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enabled/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/enabled/compact-dark.webp) |
| Installed releases with independent platform scopes | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/installed/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/installed/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/installed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/installed/compact-dark.webp) |

#### Use an integration in an app

| Draft state | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| First blocker · App needs a DNS zone connection | [Light](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connection-needed/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connection-needed/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connection-needed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connection-needed/compact-dark.webp) |
| Review DNS zone permissions · Wrong zone selected | [Light](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connect-review/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connect-review/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connect-review/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-connect-review/compact-dark.webp) |
| Verified DNS and HTTPS on Starter Web production | [Light](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-dns-verified/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-dns-verified/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-dns-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains/integration-dns-verified/compact-dark.webp) |

#### Disable an integration

| Draft state | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Review Cloudflare disable and affected DNS work | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disable/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disable/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disable/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disable/compact-dark.webp) |
| Disabled · Connection and release evidence retained | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disabled/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disabled/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disabled/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/integrations/cloudflare/disabled/compact-dark.webp) |

#### Publish an integration for review

| Draft state | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Validate the exact npm release and publisher proof | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submit/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submit/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submit/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submit/compact-dark.webp) |
| Publisher status · Submitted for hub review | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submitted/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submitted/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submitted/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/submitted/compact-dark.webp) |
| Hub reviewer · Scope, validation and publication eligibility | [Light](design/mockups/dashboard/administration/integration-reviews/northline-dns/light.webp) · [Dark](design/mockups/dashboard/administration/integration-reviews/northline-dns/dark.webp) | [Light](design/mockups/dashboard/administration/integration-reviews/northline-dns/compact-light.webp) · [Dark](design/mockups/dashboard/administration/integration-reviews/northline-dns/compact-dark.webp) |
| Publisher status · Approved and published for spokes | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/published/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/published/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/published/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/integrations/published/compact-dark.webp) |

## Workflows

[1. Discover Platfolio and get access](#1-discover-platfolio-and-get-access) · [2. Create and prepare a private workspace](#2-create-and-prepare-a-private-workspace) · [3. Choose a platform and get an app running](#3-choose-a-platform-and-get-an-app-running) · [4. Operate a portfolio day to day](#4-operate-a-portfolio-day-to-day) · [5. Connect apps into a larger system](#5-connect-apps-into-a-larger-system) · [6. Build, retain artifacts, and ship changes](#6-build-retain-artifacts-and-ship-changes) · [7. Recover, move, or leave](#7-recover-move-or-leave) · [8. Publish platforms and manage marketplace access](#8-publish-platforms-and-manage-marketplace-access) · [9. Give feedback and guide development](#9-give-feedback-and-guide-development) · [10. Repeat and automate the same work safely](#10-repeat-and-automate-the-same-work-safely)

### 1. Discover Platfolio and get access

#### 1.1 Understand the product and choose a path

**Workflow** [Understand the product and choose a path](workflows.md#understand-the-product-and-choose-a-path)

**Pages and handoffs** [Home](#home) · [Explore platforms](#marketplace) · [Platform](#marketplace-listing) · [Run private Platfolio](#run-spoke) · [Help and documentation](#help) · [Documentation](#help-article)

**Relevant OpenAPI operations** [`getInstallation`](openapi.yaml#L122) · [`listPlatforms`](openapi.yaml#L5118) · [`getPlatform`](openapi.yaml#L5166)

**Product MCP** [`platfolio_get_installation`](mcp.yaml#L110) · [`platfolio_list_platforms`](mcp.yaml#L230) · [`platfolio_get_platform`](mcp.yaml#L268)

**Accept when** A visitor can choose catalog browsing or a private launch and identify the hosting boundary.

#### 1.2 Browse and compare platforms

**Workflow** [Browse and compare platforms](workflows.md#browse-and-compare-platforms)

**Pages and handoffs** [Explore platforms](#marketplace) · [Platform](#marketplace-listing) · [Release](#marketplace-release) · [Public team profile](#team-profile) · [Public person profile](#person-profile) · [Spoke marketplace](#team-marketplace) · [Sign in](#sign-in) · [Complete sign-in](#auth-callback)

**Relevant OpenAPI operations** [`listPlatforms`](openapi.yaml#L5118) · [`getPlatform`](openapi.yaml#L5166) · [`listPlatformReleases`](openapi.yaml#L5189) · [`getPlatformRelease`](openapi.yaml#L5339) · [`getPublicTeam`](openapi.yaml#L217) · [`createContinuation`](openapi.yaml#L161)

**Product MCP** [`platfolio_list_platforms`](mcp.yaml#L230) · [`platfolio_get_platform`](mcp.yaml#L268) · [`platfolio_list_platform_releases`](mcp.yaml#L297) · [`platfolio_get_platform_release`](mcp.yaml#L331)

**Accept when** The selected listing and release survive sign-in. Variant, publisher, compatibility, and terms are legible before acquisition.

#### 1.3 Register, sign in, or recover access

**Workflow** [Register, sign in, or recover access](workflows.md#register-sign-in-or-recover-access)

**Pages and handoffs** [Sign in](#sign-in) · [Keycloak Sign in](#keycloak-sign-in) · [Keycloak Create an account](#keycloak-register) · [Keycloak Verify your email](#keycloak-verify-email) · [Keycloak Forgot password](#keycloak-forgot-password) · [Keycloak Choose a new password](#keycloak-update-password) · [Keycloak Account action result](#keycloak-action-result) · [Keycloak Sign-in session expired](#keycloak-session-expired) · [Keycloak Sign-in or email action could not finish](#keycloak-auth-error) · [Complete sign-in](#auth-callback) · [Your workspaces](#workspace) · [Finish private workspace setup](#owner-setup) · [Emails](#account-emails) · [Password](#account-password)

**Relevant OpenAPI operations** [`createContinuation`](openapi.yaml#L161) · [`getSession`](openapi.yaml#L140) · [`sendPasswordReset`](openapi.yaml#L703) · [`confirmEmailVerification`](openapi.yaml#L634)

**Product MCP** —

**Accept when** The person reaches the original authorized scope. An expired link or separate browser has a direct recovery path.

**Session boundary** The site uses an authenticated installation-local API for browser session data and domain sign-in evidence.
The API retains the existing encrypted records and verification binding. Acceptance covers sign-in, return to the original page,
and rejection of unauthenticated session requests with no PostgreSQL connection in the site. [Internal session contract](../packages/web-session/specs/session.yaml)


#### 1.4 Create, join, and switch teams

**Workflow** [Create, join, and switch teams](workflows.md#create-join-and-switch-teams)

**Pages and handoffs** [Your workspaces](#workspace) · [Create team](#new-team) · [Invitations](#invitations) · [Team overview](#team) · [Members](#members) · [Team invitations](#team-invitations) · [App overview](#app) · [Environment overview](#environment) · [Deployment evidence](#deployment) · [Private Platfolio](#spoke) · [Sign in](#sign-in) · [Complete sign-in](#auth-callback)

**Relevant OpenAPI operations** [`getSession`](openapi.yaml#L140) · [`listTeams`](openapi.yaml#L731) · [`createTeam`](openapi.yaml#L754) · [`listInvitations`](openapi.yaml#L1185) · [`acceptInvitation`](openapi.yaml#L1209) · [`resolveTeam`](openapi.yaml#L788) · [`getTeam`](openapi.yaml#L814) · [`listSpokes`](openapi.yaml#L1758)

**Product MCP** [`platfolio_list_teams`](mcp.yaml#L137) · [`platfolio_get_team`](mcp.yaml#L166) · [`platfolio_list_spokes`](mcp.yaml#L598)

**Accept when** The verified invitee explicitly accepts membership and returns to the intended app when authorized. A newcomer with no team can create one.

### 2. Create and prepare a private workspace

#### 2.1 Launch or resume a spoke from the hub

[Approved custom package selection and locked plugin profiles](design/29-locked-plugin-profiles.md#proposed-hub-launcher-contract) describe the team catalog and the evidence carried through launch, resume, and update.

[Draft Server runner journey](#hub-server-runners-draft) shows an additional private Linux destination with team enrollment, approval, and readiness before launch.

**Workflow** [Launch or resume a spoke from the hub](workflows.md#launch-or-resume-a-spoke-from-the-hub)

**Pages and handoffs** [Run private Platfolio](#run-spoke) · [Your workspaces](#workspace) · [Team overview](#team) · [Launch private Platfolio](#new-spoke) · [Connections](#connections) · [Connection](#connection) · [Review change](#review-plan) · [Operation](#operation) · [Private Platfolio](#spoke) · [Workspace domains](#spoke-domains) · [Sign in](#sign-in) · [Keycloak Sign in](#keycloak-sign-in)

**Relevant OpenAPI operations** [`listSpokePackages`](openapi.yaml#L1708) · [`getSpokePackage`](openapi.yaml#L1739) · [`beginConnection`](openapi.yaml#L2547) · [`completeIntegration`](openapi.yaml#L2657) · [`planSpokeChange`](openapi.yaml#L1830) · [`applyPlan`](openapi.yaml#L5097) · [`getOperation`](openapi.yaml#L5141) · [`revealSpokeBootstrap`](openapi.yaml#L1857) · [`planSpokeDomain`](openapi.yaml#L1928) · [`probeSpokeDomain`](openapi.yaml#L1976)

**Product MCP** [`platfolio_list_spoke_packages`](mcp.yaml#L543) · [`platfolio_get_spoke_package`](mcp.yaml#L574) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_plan_spoke_change`](mcp.yaml#L1863) · [`platfolio_plan_spoke_domain`](mcp.yaml#L1872) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Implementation** [Shared installation template, plan, and reconciliation](architecture.md#installation-template-plan-and-reconciliation)

**Accept when** One pinned production-only workspace is verified on the authorized Railway target. A blocked launch resumes the same record. A hub upgrade can resume that launch only when the approved image inventory reproduces the exact original installer digest. Starting addresses are confirmed on the owned Railway services after placement.

#### 2.2 Complete first sign-in, mail, and vault readiness

**Workflow** [Complete first sign-in, mail, and vault readiness](workflows.md#complete-first-sign-in-mail-and-vault-readiness)

**Pages and handoffs** [Private Platfolio](#spoke) · [Sign in](#sign-in) · [Keycloak Sign in](#keycloak-sign-in) · [Keycloak Choose a new password](#keycloak-update-password) · [Keycloak Forgot password](#keycloak-forgot-password) · [Keycloak Sign-in or email action could not finish](#keycloak-auth-error) · [Complete sign-in](#auth-callback) · [Finish private workspace setup](#owner-setup) · [Administration](#installation-admin) · [Private workspace recovery](#installation-recovery) · [Emails](#account-emails) · [Operation](#operation)

**Relevant OpenAPI operations** [`revealSpokeBootstrap`](openapi.yaml#L1857) · [`getSetup`](openapi.yaml#L2018) · [`verifyMail`](openapi.yaml#L2096) · [`getMail`](openapi.yaml#L2071) · [`getVault`](openapi.yaml#L2132) · [`runVaultRecovery`](openapi.yaml#L2153) · [`downloadVaultRecovery`](openapi.yaml#L2189) · [`getOperation`](openapi.yaml#L5141)

**Product MCP** [`platfolio_get_operation`](mcp.yaml#L1785)

**Accept when** The temporary password has been replaced. The workspace relay and local vault readiness each have evidence. An existing Platfolio owner key works for a new vault. The worker verifies the saved recovery file against the selected workspace’s vault.

#### 2.3 Connect the marketplace during guided setup

**Workflow** [Connect the marketplace during guided setup](workflows.md#connect-the-marketplace-during-guided-setup)

**Pages and handoffs** [Team overview](#team) · [Private Platfolio](#spoke) · [Finish private workspace setup](#owner-setup) · [Connections](#connections) · [Connection](#connection) · [Spoke marketplace](#team-marketplace) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [Operation](#operation)

**Relevant OpenAPI operations** [`getSetup`](openapi.yaml#L2018) · [`setSetupChoice`](openapi.yaml#L2038) · [`getMarketplaceConnection`](openapi.yaml#L2219) · [`enrollMarketplace`](openapi.yaml#L2244) · [`redeemEnrollment`](openapi.yaml#L5775)

**Product MCP** [`platfolio_get_marketplace_connection`](mcp.yaml#L482)

**Accept when** The intended hub team and spoke have a verified link. Catalog access and acquisition status are visible separately.

#### 2.4 Discover an integration and reuse its connection

[Marketplace package discovery, activation, and app use](#marketplace-integration-journeys)

**Workflow** [Discover an integration and reuse its connection](workflows.md#discover-an-integration-and-reuse-its-connection)

**Pages and handoffs** [Integrations](#integrations) · [Integration](#integration) · [Connections](#connections) · [Connection](#connection) · [Container registry](#registry) · [Launch private Platfolio](#new-spoke) · [Add app](#app-new) · [Configuration](#configuration) · [Environment dependencies](#dependencies) · [Backups and restore points](#team-backups) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`listIntegrations`](openapi.yaml#L2462) · [`getIntegration`](openapi.yaml#L2493) · [`listConnections`](openapi.yaml#L2516) · [`getConnection`](openapi.yaml#L2586) · [`beginConnection`](openapi.yaml#L2547) · [`completeIntegration`](openapi.yaml#L2657) · [`createContinuation`](openapi.yaml#L161)

**Product MCP** [`platfolio_list_integrations`](mcp.yaml#L358) · [`platfolio_get_integration`](mcp.yaml#L391) · [`platfolio_list_connections`](mcp.yaml#L420) · [`platfolio_get_connection`](mcp.yaml#L452)

**Accept when** The original scoped action resumes with a usable connection. A second eligible app can reuse it.

#### 2.5 Inspect, repair, or disconnect an integration

[Disable an integration draft and affected resources](design/mockups/README.md#disable-an-integration)

**Workflow** [Inspect, repair, or disconnect an integration](workflows.md#inspect-repair-or-disconnect-an-integration)

**Pages and handoffs** [Connections](#connections) · [Connection](#connection) · [Container registry](#registry) · [Spoke marketplace](#team-marketplace) · [Acquired release](#receipt) · [Review change](#review-plan) · [Operation](#operation) · [Add app](#app-new) · [Deployment evidence](#deployment)

**Relevant OpenAPI operations** [`getConnection`](openapi.yaml#L2586) · [`reauthorizeConnection`](openapi.yaml#L2616) · [`completeIntegration`](openapi.yaml#L2657) · [`planConnectionChange`](openapi.yaml#L2701) · [`planMarketplaceDisconnection`](openapi.yaml#L2292) · [`revokeRegistryKey`](openapi.yaml#L2902) · [`getOperation`](openapi.yaml#L5141)

**Product MCP** [`platfolio_get_connection`](mcp.yaml#L452) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_plan_connection_change`](mcp.yaml#L2123) · [`platfolio_plan_marketplace_disconnection`](mcp.yaml#L2161)

**Accept when** Reauthorization resumes the original task, or disconnect verifies revocation and shows affected work and retained artifacts.

#### 2.6 Update the spoke itself

**Workflow** [Update the spoke itself](workflows.md#update-the-spoke-itself)

**Pages and handoffs** [Team overview](#team) · [Private Platfolio](#spoke) · [Connections](#connections) · [Connection](#connection) · [Review change](#review-plan) · [Operation](#operation) · [Sign in](#sign-in) · [Finish private workspace setup](#owner-setup) · [Administration](#installation-admin)

**Relevant OpenAPI operations** [`getSpoke`](openapi.yaml#L1800) · [`getSpokePackage`](openapi.yaml#L1739) · [`reauthorizeConnection`](openapi.yaml#L2616) · [`planSpokeChange`](openapi.yaml#L1830) · [`applyPlan`](openapi.yaml#L5097) · [`getOperation`](openapi.yaml#L5141)

**Product MCP** [`platfolio_get_spoke_package`](mcp.yaml#L574) · [`platfolio_get_spoke`](mcp.yaml#L636) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_plan_spoke_change`](mcp.yaml#L1863) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** The same workspace runs the intended pinned update. Local access, data, and existing app pins remain usable.

**Draft Railway reconnect** [Existing spoke project consent and acceptance](design/18-hub-and-private-installations.md#proposed-railway-project-reconnect-for-updates) · [Sitemap](sitemap.yaml#L660) · [OpenAPI](openapi.yaml#L3945) · [MCP](mcp.yaml#L2472). Uses the existing workspace update screens.

**Draft owner entry from the spoke** [Exact contract and authority](design/18-hub-and-private-installations.md#contract-and-acceptance) · [Sitemap](sitemap.yaml) · [OpenAPI](openapi.yaml) · [MCP](mcp.yaml)

**Draft mockups** [Administration and Repository CI](#draft-workspace-update-availability) · [Exact release review](#draft-exact-workspace-update-review) · [Progress and verification](#draft-workspace-update-progress-and-verification) · [Inventory](design/mockups/README.md#draft-spoke-initiated-workspace-updates)

### 3. Choose a platform and get an app running

#### 3.1 Start a new source project from a starter template

**Workflow** [Start a new source project from a starter template](workflows.md#start-a-new-source-project-from-a-starter-template)

**Pages and handoffs** [Platform](#marketplace-listing) · [Release](#marketplace-release) · [Spoke marketplace](#team-marketplace) · [Add app](#app-new) · [Connections](#connections) · [Connection](#connection) · [Review change](#review-plan) · [Operation](#operation) · [App overview](#app) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Environment overview](#environment)

**Relevant OpenAPI operations** [`getPlatformRelease`](openapi.yaml#L5339) · [`beginConnection`](openapi.yaml#L2547) · [`prepareApp`](openapi.yaml#L3076) · [`requestBuild`](openapi.yaml#L3872) · [`recordBuildArtifacts`](openapi.yaml#L6063) · [`getDeployment`](openapi.yaml#L3834)

**Product MCP** [`platfolio_get_platform_release`](mcp.yaml#L331) · [`platfolio_get_deployment`](mcp.yaml#L937) · [`platfolio_prepare_app_draft`](mcp.yaml#L2302)

**Accept when** The selected starter's immutable source and CI arrive in the buyer-controlled repository, with a tracked first-build handoff.

#### 3.2 Bring an existing Compose project

**Workflow** [Bring an existing Compose project](workflows.md#bring-an-existing-compose-project)

**Pages and handoffs** [Apps](#apps) · [Add app](#app-new) · [Connections](#connections) · [Connection](#connection) · [Configuration](#configuration) · [Review change](#review-plan) · [Operation](#operation) · [Deployment evidence](#deployment) · [Environment overview](#environment)

**Relevant OpenAPI operations** [`prepareApp`](openapi.yaml#L3076) · [`getConfiguration`](openapi.yaml#L3391) · [`setConfiguration`](openapi.yaml#L3429) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`checkEnvironment`](openapi.yaml#L3345) · [`getAppDeploymentDefinition`](openapi.yaml#L3178) · [`getAppComposeSource`](openapi.yaml#L3243) · [`getHostingMappings`](openapi.yaml#L3587) · [`setHostingMappings`](openapi.yaml#L3615) · [`listGithubComposeFiles`](openapi.yaml#L2593) · [`requestBuild`](openapi.yaml#L3872) · [`getOperation`](openapi.yaml#L5141)

**Product MCP** [`platfolio_get_configuration_status`](mcp.yaml#L1082) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_prepare_app_draft`](mcp.yaml#L2302) · [`platfolio_apply_approved_change`](mcp.yaml#L2410) · [`platfolio_get_app_deployment_definition`](mcp.yaml#L975) · [`platfolio_get_hosting_mappings`](mcp.yaml#L1006) · [`platfolio_set_hosting_mappings`](mcp.yaml#L1037) · [`platfolio_list_github_compose_files`](mcp.yaml#L736) · [`platfolio_prepare_app_images`](mcp.yaml#L2339)

**Accept when** One saved definition ties the picked tag, Compose files, hosting settings and retained images to the verified target. The first incompatibility appears before provisioning. [Proposed Compose-to-release contract](#proposed-compose-to-release-contract) · [Draft maintainer hosting defaults](#proposed-maintainer-hosting-defaults)

##### Approved tag-based app import and publication

The maintainer approved exact contract revision `e09e06be8155d71f2f1d4b9a9cb3395cd1e63243` on December 11, 2026.

The private workspace resumes the originating import after GitHub access is confirmed. The operator selects an authorized repository, an existing tag, and the Compose path. The spoke lists tags through its GitHub App, resolves the exact selected tag to a commit, and stores the commit and Compose digest with the tag. Build and publication check the tag against that pin again. A missing or moved tag asks the owner to select and review a fresh source. Builds still verify the exact checked-out commit and image digests. UI labels use the tag.

Repository-linked Compose imports and build requests change from accepting a commit to accepting a tag. Existing imported records retain their exact pins, including records with no tag. Their previous deployments remain identifiable by their saved release evidence. Users need a real tag before a new source build or GitHub-linked publication. Imported file-only sources and exact marketplace acquisitions keep their separate inputs. Public marketplace versions come from verified tags for GitHub-linked sources. The public listing receives reviewed release metadata and its exact recipe and artifacts.

Acceptance covers untagged repositories, unauthorized repository access, tag deletion or movement, safe restart of GitHub setup, unchanged Compose bytes and existing deployment pins, and preventing unreviewed artifacts from reaching the hub. TreeDX is the first planned external app. Use the repository's hosted Compose file and connected identity settings for the pilot. [GitHub tags](https://docs.github.com/en/rest/repos/repos#list-repository-tags) · [GitHub workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)

##### Proposed maintainer hosting defaults

**Status.** The maintainer approved exact revision `899b29e6d0d45f72f34cb21300350bebf3edb4a8` on December 13, 2026. The approved revision updates the sitemap, OpenAPI and MCP together. Use the existing [Add app](#app-new), [Configuration](#configuration), and [Review change](#review-plan) routes. The draft screens below are linked in the [mockup inventory](design/mockups/README.md#maintainer-hosting-defaults-candidate).

**Import.** Platform maintainers can ship an optional `.platfolio/hosting.yaml` in the project directory. For a repository import, try that path relative to the selected primary Compose file's directory. Offer an explicit alternate path for monorepos, scoped to the same authorized repository. Read both files from the exact commit resolved from the selected tag. For direct Compose upload, offer a separate optional YAML attachment. If automatic lookup confirms the file is absent, open the normal settings flow. Report an explicitly selected missing file, inaccessible repository, invalid YAML, or invalid service mapping at import. Keep the draft editable and block review until the file is corrected or the operator chooses to continue without it. [GitHub repository contents](https://docs.github.com/en/rest/repos/contents#get-repository-content)

**Defaults and review.** Use the same schema and compiler as the hub's checked-in hosting file. Apply Compose-derived settings first, the selected environment's maintainer defaults second, and explicitly saved workspace overrides last. Resolve precedence per setting, keeping valid overrides when a new tagged definition is imported. Resetting an override returns that setting to the current default. Show affected overrides that no longer match the new definition and ask the operator to resolve them before review. Show the source file and flag only required inputs that remain unresolved. Surface derived public exposure, resource bindings, and storage in the existing review. Repository settings can refer to declared inputs and secret names. Workspace authority, provider connections, existing resource IDs, and secret values come from the workspace and its approved target.

**Contract scope.** Extend the existing draft preparation operations to accept or resolve the optional file. Return safe filename, digest and per-setting provenance through the definition and hosting mappings reads and MCP bindings. Keep raw private source under the existing browser-only source access boundary. Bind the original Compose and hosting file digests, selected environment, effective mappings and reviewed images to the definition and deployment review. An import or source update produces a draft revision. Only the existing explicit review and approval can apply that revision. Keep imported defaults within the spoke during authoring, and send only the explicitly reviewed portable recipe and artifacts if the publisher later submits a release. Existing acquisitions keep their verified recipe.

**Acceptance.** Import the same supported Compose project and hosting defaults from a tagged repository and as a file pair. Verify identical effective settings and plan content when inputs match. Cover monorepo path selection, missing versus unreadable files, unsupported settings, a required Vault input, and overrides after a second tag changes the defaults. Verify stale reviews fail before provider writes and the running deployment retains its previous pin until approval.

| Draft state | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Detected in the selected tag | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/compact-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/compact-dark.png) |
| Optional file alongside a Compose upload | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/upload/light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/upload/dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/upload/compact-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/upload/compact-dark.png) |
| Invalid service mapping | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/invalid/light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/invalid/dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/invalid/compact-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/hosting-defaults/invalid/compact-dark.png) |
| Prefilled settings, workspace override, and Vault input | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/starter-web/environments/staging/configuration/hosting-defaults/light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/starter-web/environments/staging/configuration/hosting-defaults/dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/starter-web/environments/staging/configuration/hosting-defaults/compact-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/starter-web/environments/staging/configuration/hosting-defaults/compact-dark.png) |
| Reviewed defaults and effective deployment | [Light](design/mockups/dashboard/changes/starter-web-hosting-defaults/light.png) · [Dark](design/mockups/dashboard/changes/starter-web-hosting-defaults/dark.png) | [Light](design/mockups/dashboard/changes/starter-web-hosting-defaults/compact-light.png) · [Dark](design/mockups/dashboard/changes/starter-web-hosting-defaults/compact-dark.png) |

#### 3.3 Acquire and prepare a shared service or hosted application

**Workflow** [Acquire and prepare a shared service or hosted application](workflows.md#acquire-and-prepare-a-shared-service-or-hosted-application)

**Pages and handoffs** [Platform](#marketplace-listing) · [Release](#marketplace-release) · [Spoke marketplace](#team-marketplace) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [Add app](#app-new) · [Connections](#connections) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getPlatformRelease`](openapi.yaml#L5339) · [`getCoverage`](openapi.yaml#L5418) · [`acquireRelease`](openapi.yaml#L5270) · [`issueSpokeReceipt`](openapi.yaml#L5805) · [`getReceipt`](openapi.yaml#L5317) · [`retainRelease`](openapi.yaml#L5376) · [`getRetainedRelease`](openapi.yaml#L5347) · [`prepareApp`](openapi.yaml#L3076)

**Product MCP** [`platfolio_get_platform_release`](mcp.yaml#L331) · [`platfolio_get_receipt`](mcp.yaml#L1340) · [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_get_coverage`](mcp.yaml#L1400) · [`platfolio_prepare_app_draft`](mcp.yaml#L2302) · [`platfolio_retain_acquired_release`](mcp.yaml#L2235)

**Accept when** The selected release, valid receipt, and retained artifacts can be read back in the intended spoke.

#### 3.4 Review, deploy, and verify the first environment

**Workflow** [Review, deploy, and verify the first environment](workflows.md#review-deploy-and-verify-the-first-environment)

**Draft revision** [Inspect the exact acquired recipe and managed database before review](#proposed-recipe-inspection-and-shared-provisioning).

**Pages and handoffs** [Add app](#app-new) · [App overview](#app) · [Environment overview](#environment) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Configuration](#configuration) · [Connections](#connections) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`prepareApp`](openapi.yaml#L3076) · [`createEnvironment`](openapi.yaml#L3152) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`getDeployment`](openapi.yaml#L3834) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_deployment`](mcp.yaml#L937) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_prepare_app_draft`](mcp.yaml#L2302) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** The correct environment and digest are observed healthy. A pending provider read-back remains visible.

#### 3.5 Install a platform with saved workspace access

**Workflow** [Install a platform with saved workspace access](workflows.md#install-a-platform-with-saved-workspace-access)

**Pages and handoffs** [Spoke marketplace](#team-marketplace) · [Platform overview](#marketplace-listing) · [Releases](#marketplace-releases) · [Exact release](#marketplace-release) · [Add app](#app-new) · [Connection](#connection) · [Review change](#review-plan) · [Operation](#operation) · [Configuration](#configuration) · [Dependencies](#dependencies) · [App-owned sign-in and registration](#app-user-identity)

**Contract, screens, and authority** [Install with saved workspace access](#install-with-saved-workspace-access) ·
[Marketplace and starter mockups](design/mockups/README.md#marketplace-and-starter-templates) ·
[App access mockups](design/mockups/README.md#set-app-access-and-registration-policy)

**Accept when** selections persist across the configuration tabs and a return from review.
The owner can approve the reviewed installation once, its dependency is verified
before startup, and a verified app user can sign in and use the app. The correct draft resumes
after a genuine grant repair. Removing one app grant preserves other app and workspace access.

### 4. Operate a portfolio day to day

##### Bundled PostgreSQL connection

Use the [Configuration](#configuration) and [deployment review](#review-plan) screens for the [first deployment](workflows.md#review-deploy-and-verify-the-first-environment). If a container declares an unresolved `DATABASE_URL` with no explicit input mapping, resolve it only from one explicit, required Compose dependency on the official PostgreSQL image with a private container placement and a declared Vault password. Bind the logical dependency and its nonsecret database and user to the reviewed plan. Reuse the existing input selector and approval, and accept a separately mapped secret when the owner chooses one. The worker builds the URL from the scoped Vault password and environment-specific private address. Show only service and input names in the browser, API, and MCP. A published recipe carries this logical binding and requires the buyer's own password. Verify exact image pins, dependency startup order, retry on the same Railway project, absence of credentials in the reviewed recipe, and a connection to the bundled database. [PostgreSQL image configuration](https://hub.docker.com/_/postgres) · [Railway private networking](https://docs.railway.com/networking/private-networking)

The [Configuration](#configuration) workflow uses the selected Compose source to resolve safe literals and simple interpolation defaults. It offers unresolved input names for their owning services. Credential references go through Vault. Before attaching an image, verify that the required credentials are present for the deployment. For a fresh Railway disk mounted at the bundled PostgreSQL data root, prepare an internal data subdirectory if the owner supplied no data path. Keep previously used and retained volume layouts. [Compose interpolation](https://docs.docker.com/reference/compose-file/interpolation/) · [PostgreSQL image configuration](https://hub.docker.com/_/postgres)

#### 4.1 Find the app or issue that needs attention

**Workflow** [Find the app or issue that needs attention](workflows.md#find-the-app-or-issue-that-needs-attention)

**Pages and handoffs** [Your workspaces](#workspace) · [Search or go to](#global-search) · [Team overview](#team) · [Apps](#apps) · [App overview](#app) · [Environment overview](#environment) · [Team deployments](#team-deployments) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Notifications](#notifications) · [Activity](#team-activity) · [Operation](#operation)

**Relevant OpenAPI operations** [`search`](openapi.yaml#L1238) · [`listApps`](openapi.yaml#L2931) · [`getEnvironment`](openapi.yaml#L3194) · [`listDeployments`](openapi.yaml#L3637) · [`getDeployment`](openapi.yaml#L3834) · [`listNotifications`](openapi.yaml#L1308) · [`listActivity`](openapi.yaml#L1276)

**Product MCP** [`platfolio_search`](mcp.yaml#L195) · [`platfolio_list_apps`](mcp.yaml#L697) · [`platfolio_get_environment`](mcp.yaml#L792) · [`platfolio_get_deployment`](mcp.yaml#L937) · [`platfolio_list_activity`](mcp.yaml#L1651)

**Accept when** A returning operator finds the affected environment and next action without reselecting its scope.

#### 4.2 Inspect or retry a build or deployment

**Workflow** [Inspect or retry a build or deployment](workflows.md#inspect-or-retry-a-build-or-deployment)

**Pages and handoffs** [Team deployments](#team-deployments) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Connection](#connection) · [Review change](#review-plan) · [Operation](#operation) · [Environment overview](#environment)

**Relevant OpenAPI operations** [`listDeployments`](openapi.yaml#L3637) · [`getDeployment`](openapi.yaml#L3834) · [`getOperation`](openapi.yaml#L5141) · [`requestBuild`](openapi.yaml#L3872) · [`recordBuildArtifacts`](openapi.yaml#L6063) · [`retryOperation`](openapi.yaml#L5050) · [`cancelOperation`](openapi.yaml#L5085) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_deployment`](mcp.yaml#L937) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_retry_operation`](mcp.yaml#L2310) · [`platfolio_cancel_operation`](mcp.yaml#L2347)

**Accept when** The failed step, actual build and prior applied pin are visible. A retry reconciles the original action and verifies its outcome.

#### 4.3 Configure secrets and domains

**Workflow** [Configure secrets and domains](workflows.md#configure-secrets-and-domains)

**Pages and handoffs** [Configuration](#configuration) · [Domains](#app-domains) · [Workspace domains](#spoke-domains) · [Environment overview](#environment) · [Connections](#connections) · [Connection](#connection) · [Administration](#installation-admin) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getConfiguration`](openapi.yaml#L3391) · [`placeSecret`](openapi.yaml#L3589) · [`listDomains`](openapi.yaml#L3982) · [`planDomain`](openapi.yaml#L4024) · [`probeDomain`](openapi.yaml#L4076) · [`planSpokeDomain`](openapi.yaml#L1928) · [`probeSpokeDomain`](openapi.yaml#L1976) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_configuration_status`](mcp.yaml#L1082) · [`platfolio_list_required_dns_records`](mcp.yaml#L1040) · [`platfolio_plan_domain`](mcp.yaml#L1826) · [`platfolio_plan_spoke_domain`](mcp.yaml#L1872)

**Accept when** Required secrets show verified presence. Provider DNS instructions, DNS recognition, HTTPS and app health are observable separately.

#### 4.4 Change application-specific settings

**Workflow** [Change application-specific settings](workflows.md#change-application-specific-settings)

**Pages and handoffs** [App overview](#app) · [Environment overview](#environment) · [Configuration](#configuration) · [Deployment evidence](#deployment) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getConfiguration`](openapi.yaml#L3391) · [`setConfiguration`](openapi.yaml#L3429) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`getOperation`](openapi.yaml#L5141) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_configuration_status`](mcp.yaml#L1082) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_plan_deployment`](mcp.yaml#L1852)

**Accept when** The app shows the updated setting in the intended environment, with its application and verification recorded.

#### 4.5 Follow health, notifications, and activity

**Workflow** [Follow health, notifications, and activity](workflows.md#follow-health-notifications-and-activity)

**Pages and handoffs** [Your workspaces](#workspace) · [Team overview](#team) · [Apps](#apps) · [Environment overview](#environment) · [Deployment evidence](#deployment) · [Activity](#team-activity) · [Notifications](#notifications) · [Notification preferences](#account-notifications) · [Emails](#account-emails) · [Platform](#marketplace-listing) · [Release](#marketplace-release) · [Public person profile](#person-profile)

**Relevant OpenAPI operations** [`checkEnvironment`](openapi.yaml#L3345) · [`listActivity`](openapi.yaml#L1276) · [`streamEvents`](openapi.yaml#L1668) · [`listNotifications`](openapi.yaml#L1308) · [`markNotification`](openapi.yaml#L1341) · [`listNotificationRules`](openapi.yaml#L1513) · [`setNotificationPreferences`](openapi.yaml#L1481) · [`listEmails`](openapi.yaml#L524) · [`listPlatformFollows`](openapi.yaml#L1375) · [`followPlatform`](openapi.yaml#L1401) · [`unfollowPlatform`](openapi.yaml#L1428)

**Product MCP** [`platfolio_list_activity`](mcp.yaml#L1651)

**Accept when** Urgent outages and routine updates remain distinguishable, with verified recipients, frequencies, and unread inbox state.

#### 4.6 Manage people and account settings

**Workflow** [Manage people and account settings](workflows.md#manage-people-and-account-settings)

**Pages and handoffs** [Your workspaces](#workspace) · [Invitations](#invitations) · [Members](#members) · [Team invitations](#team-invitations) · [Settings](#team-settings) · [Account profile](#account) · [Emails](#account-emails) · [Password](#account-password) · [Sign-in methods](#account-sign-in) · [Notification preferences](#account-notifications) · [Public person profile](#person-profile) · [Public team profile](#team-profile)

**Relevant OpenAPI operations** [`listMembers`](openapi.yaml#L880) · [`changeMemberRole`](openapi.yaml#L942) · [`removeMember`](openapi.yaml#L983) · [`resendInvitation`](openapi.yaml#L1079) · [`revokeInvitation`](openapi.yaml#L1112) · [`updateProfile`](openapi.yaml#L453) · [`setPrimaryEmail`](openapi.yaml#L671) · [`updateTeam`](openapi.yaml#L844) · [`replaceInvitation`](openapi.yaml#L1143) · [`listPlatformFollows`](openapi.yaml#L1375)

**Product MCP** —

**Accept when** Account or membership state is visible at the intended scope. Last-owner and verified-address rules govern the outcome.

### 5. Connect apps into a larger system

#### 5.1 Expose and share a service contract

**Workflow** [Expose and share a service contract](workflows.md#expose-and-share-a-service-contract)

**Pages and handoffs** [App overview](#app) · [App dependencies](#app-dependencies) · [Environment dependencies](#dependencies) · [Platform](#marketplace-listing) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`listProvidedServices`](openapi.yaml#L4203) · [`getService`](openapi.yaml#L4171) · [`getIdentityProviderSetup`](openapi.yaml#L9033) · [`configureIdentityProvider`](openapi.yaml#L9053) · [`draftService`](openapi.yaml#L4238) · [`planServicePublication`](openapi.yaml#L4286) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097)

**Product MCP** [`platfolio_get_shared_service`](mcp.yaml#L1166) · [`platfolio_plan_service_publication`](mcp.yaml#L1963) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** Intended consumers can discover the verified offer. The provider can see the eligible audience and consumers.

#### 5.2 Discover a shared service offered by another spoke

**Workflow** [Discover a shared service offered by another spoke](workflows.md#discover-a-shared-service-offered-by-another-spoke)

**Pages and handoffs** [App overview](#app) · [App dependencies](#app-dependencies) · [Environment dependencies](#dependencies) · [Spoke marketplace](#team-marketplace) · [Platform](#marketplace-listing) · [Release](#marketplace-release) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`discoverServices`](openapi.yaml#L4128) · [`getService`](openapi.yaml#L4171) · [`requestBinding`](openapi.yaml#L4414) · [`discoverSpokeSharedServices`](openapi.yaml#L6756) · [`receiveSharedService`](openapi.yaml#L6795)

**Product MCP** [`platfolio_discover_shared_services`](mcp.yaml#L1120) · [`platfolio_get_shared_service`](mcp.yaml#L1166)

**Accept when** The consumer finds an eligible local, cross-spoke or marketplace service without exchanging secret values.

#### 5.3 Bind a consumer and verify connectivity

**Workflow** [Bind a consumer and verify connectivity](workflows.md#bind-a-consumer-and-verify-connectivity)

**Pages and handoffs** [App dependencies](#app-dependencies) · [Environment dependencies](#dependencies) · [Configuration](#configuration) · [Review change](#review-plan) · [Operation](#operation) · [Environment overview](#environment)

**Relevant OpenAPI operations** [`requestBinding`](openapi.yaml#L4414) · [`listServiceRequests`](openapi.yaml#L4374) · [`decideBindingRequest`](openapi.yaml#L4460) · [`planBindingChange`](openapi.yaml#L4510) · [`applyPlan`](openapi.yaml#L5097) · [`listBindings`](openapi.yaml#L4338) · [`checkEnvironment`](openapi.yaml#L3345) · [Cross-spoke relay](#approved-relay-contract) · [Direct worker placement](#approved-direct-worker-placement-contract)

**Product MCP** [`platfolio_list_service_bindings`](mcp.yaml#L1080) · [`platfolio_plan_binding`](mcp.yaml#L1916) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** The selected consumer can use the service and the binding and credential placement are verifiable.

#### 5.4 Replace, revoke, or retire a shared service

**Workflow** [Replace, revoke, or retire a shared service](workflows.md#replace-revoke-or-retire-a-shared-service)

**Pages and handoffs** [App dependencies](#app-dependencies) · [Environment dependencies](#dependencies) · [Configuration](#configuration) · [Lifecycle](#lifecycle) · [Review change](#review-plan) · [Operation](#operation) · [Environment overview](#environment)

**Relevant OpenAPI operations** [`listBindings`](openapi.yaml#L4338) · [`listProvidedServices`](openapi.yaml#L4203) · [`planBindingChange`](openapi.yaml#L4510) · [`planServicePublication`](openapi.yaml#L4286) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`checkEnvironment`](openapi.yaml#L3345) · [`withdrawSharedService`](openapi.yaml#L6836)

**Product MCP** [`platfolio_list_service_bindings`](mcp.yaml#L1080) · [`platfolio_plan_binding`](mcp.yaml#L1916) · [`platfolio_plan_service_publication`](mcp.yaml#L1963) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** The successor is verified before revocation, and the old client cannot connect. Dependants block unsafe retirement.

#### 5.5 Enable optional hub sign-in and link an account

**Workflow** [Enable optional hub sign-in and link an account](workflows.md#enable-optional-hub-sign-in-and-link-an-account)

**Pages and handoffs** [Administration](#installation-admin) · [Sign-in methods](#account-sign-in) · [Sign in](#sign-in) · [Keycloak Sign in](#keycloak-sign-in) · [Complete sign-in](#auth-callback) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getFederation`](openapi.yaml#L2325) · [`setFederation`](openapi.yaml#L2351) · [`beginHubLink`](openapi.yaml#L2393) · [`confirmHubLink`](openapi.yaml#L9085) · [`unlinkHubAccount`](openapi.yaml#L2431) · [`createContinuation`](openapi.yaml#L161) · [`getSession`](openapi.yaml#L140)

**Product MCP** —

**Accept when** An authorized linked user can sign in. Hub identity alone grants no spoke access, and local sign-in remains independent.

**Approved federation contract completion.** OpenAPI `0.1.18` adds a caller-scoped `hubAccountLinked` boolean so Sign-in methods can show the correct action even during a hub outage. The spoke-only interactive `confirmHubLink` operation finishes the approved `beginHubLink` flow. The existing `/callback` completes the exchange through the spoke API using the same local session. The spoke verifies one-time state, issuer, PKCE, the dedicated client, and current local membership before adding a link. The hub subject and credentials stay in the spoke's server-side processing. [Account mockups](#account-sign-in) · [Link start](openapi.yaml#L2393) · [Keycloak OIDC guidance](https://www.keycloak.org/securing-apps/oidc-layers) · [OAuth issuer binding and PKCE](https://www.rfc-editor.org/rfc/rfc9700.html#name-redirection-based-flows)

#### 5.6 Offer sign-in or registration to an app's own users

**Workflow** [Offer sign-in or registration to an app's own users](workflows.md#offer-sign-in-or-registration-to-an-apps-own-users)

**Pages and handoffs** [App overview](#app) · [Environment overview](#environment) · [Environment dependencies](#dependencies) · [Configuration](#configuration) · [Review change](#review-plan) · [Operation](#operation) · [A deployed app’s own sign-in and registration](#app-user-identity)

**Relevant OpenAPI operations** [`listBindings`](openapi.yaml#L4338) · [`planBindingChange`](openapi.yaml#L4510) · [`getConfiguration`](openapi.yaml#L3391) · [`setConfiguration`](openapi.yaml#L3429) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`checkEnvironment`](openapi.yaml#L3345) · [`getAppAccess`](openapi.yaml#L3424) · [`listAppAccessGrants`](openapi.yaml#L3460) · [`inviteAppUser`](openapi.yaml#L3497) · [`planAppAccessChange`](openapi.yaml#L3542)

**Product MCP** [`platfolio_get_configuration_status`](mcp.yaml#L1082) · [`platfolio_list_service_bindings`](mcp.yaml#L1080) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_plan_binding`](mcp.yaml#L1916)

**Accept when** The app's own eligible user can complete enrollment. Ineligible access is denied without relying on Platfolio team membership.

**Implementation boundary.** Configuration resolves the current deployed web service and its verified identity placement for the selected app environment. The installation worker checks the pinned service and uses its Vault credential to authenticate a request to the app's enrollment authority. A Compose release using a provisioned public OIDC client can opt in with the `app-access-key` dependency output and declare its exact `/auth/callback`. The worker delivers a separate app-scoped credential to the declared service. The spoke API receives only the resulting policy, role names, and safe evidence. An app that lacks an authority or cannot prove enrollment controls stays blocked. Public enrollment also requires proof of verified-email signup and an app-only default role. The app owns its access decisions and its sign-in, registration, and invitation acceptance screens. [Private app access protocol](../packages/workspaces/specs/app-access-authority.yaml) · [Binding workflow](#53-bind-a-consumer-and-verify-connectivity) · [App access screen](#configuration) · [Keycloak role scoping](https://www.keycloak.org/docs/latest/server_admin/#_role_scope_mappings)

**Invitation flow.** Configuration lists grants for the selected environment and opens the invite form when the app reports verified invitation support. The spoke relay sends the app's link after the app reserves one delivery attempt. The link names a pending grant. The app verifies the invitee's email through its bound OIDC client and asks the person to accept the app role before opening the app. App grants stay in the app database and are keyed to the issuer, client and callback. [App invitation mockups](#configuration) · [Invitee mockups](#app-user-identity) · [OpenID Connect claims](https://www.openid.net/specs/openid-connect-core-1_0.html#StandardClaims)

**App role revocation.** The owner reviews the selected grant, role and environment. The approval binds the current deployment and grant revision. The app applies the revision check to the locked grant row and the spoke verifies a fresh observation for the same operation. An already accepted invitation must be reviewed again if the owner reviewed it while it was pending. Existing app sessions check the exact grant, while other app grants and operator identities retain their own access. [Review and verification mockups](design/mockups/README.md#set-app-access-and-registration-policy) · [Private protocol](../packages/workspaces/specs/app-access-authority.yaml) · [PostgreSQL row locks](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-ROWS)

**Reviewed app enrollment.** The spoke verifies that the bound app issuer advertises account creation and the app enforces verified email and a scoped default role. The owner approves the exact policy revision and deployment. Platfolio leaves account creation at the existing issuer, and the app assigns the reviewed role in its own environment after verifying the OIDC callback. An invitee starts from an existing invitation and proves the invited address. [Registration mockups](design/mockups/README.md#set-app-access-and-registration-policy) · [Private protocol](../packages/workspaces/specs/app-access-authority.yaml) · [OpenID Connect account creation](https://openid.net/specs/openid-connect-prompt-create-1_0.html)

### 6. Build, retain artifacts, and ship changes

#### 6.1 Develop and build through the team's repository

**Workflow** [Develop and build through the team's repository](workflows.md#develop-and-build-through-the-teams-repository)

**Pages and handoffs** [App overview](#app) · [Add app](#app-new) · [Connections](#connections) · [Connection](#connection) · [Configuration](#configuration) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Team deployments](#team-deployments) · [Container registry](#registry) · [Listing and releases](#listing-editor) · [Operation](#operation)

**Relevant OpenAPI operations** [`prepareApp`](openapi.yaml#L3076) · [`requestBuild`](openapi.yaml#L3872) · [`recordBuildArtifacts`](openapi.yaml#L6063) · [`getDeployment`](openapi.yaml#L3834) · [`draftRelease`](openapi.yaml#L5744) · [`getOperation`](openapi.yaml#L5141) · [`listGithubComposeFiles`](openapi.yaml#L2593) · [`getHostingMappings`](openapi.yaml#L3587)

**Product MCP** [`platfolio_get_deployment`](mcp.yaml#L937) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_prepare_app_draft`](mcp.yaml#L2302) · [`platfolio_prepare_app_images`](mcp.yaml#L2339)

**Accept when** Each service image is linked to its selected source and verified in the private registry. A later tag resumes on the same app without changing its running pin. The deployment review finds the saved tag’s verified preparation even after a newer build of another tag at the same commit. [Proposed Compose-to-release contract](#proposed-compose-to-release-contract)

#### 6.2 Use the included registry or connect an existing one

**Workflow** [Use the included registry or connect an existing one](workflows.md#use-the-included-registry-or-connect-an-existing-one)

**Pages and handoffs** [Finish private workspace setup](#owner-setup) · [Connections](#connections) · [Container registry](#registry) · [Connection](#connection) · [Acquired release](#receipt) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getRegistry`](openapi.yaml#L2739) · [`provisionIncludedRegistry`](openapi.yaml#L2765) · [`attachExistingRegistry`](openapi.yaml#L2798) · [`issueRegistryKey`](openapi.yaml#L2865) · [`revokeRegistryKey`](openapi.yaml#L2902) · [`getRetainedRelease`](openapi.yaml#L5347)

**Product MCP** [`platfolio_get_registry`](mcp.yaml#L511) · [`platfolio_get_retained_release`](mcp.yaml#L1370)

**Accept when** A clean client or hosting provider pulls the intended digest with its own scoped access. Revoked access fails.

#### 6.3 Sync or retain an acquired release

**Workflow** [Sync or retain an acquired release](workflows.md#sync-or-retain-an-acquired-release)

**Pages and handoffs** [Spoke marketplace](#team-marketplace) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [Container registry](#registry) · [Deployment evidence](#deployment) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getReceipt`](openapi.yaml#L5317) · [`retainRelease`](openapi.yaml#L5376) · [`getRetainedRelease`](openapi.yaml#L5347) · [`getRegistry`](openapi.yaml#L2739)

**Product MCP** [`platfolio_get_registry`](mcp.yaml#L511) · [`platfolio_get_receipt`](mcp.yaml#L1340) · [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_retain_acquired_release`](mcp.yaml#L2235)

**Accept when** A fresh pull from the retained copy resolves the acquired digest and does not depend on hub availability.

#### 6.4 Review a newer release and stage it

**Workflow** [Review a newer release and stage it](workflows.md#review-a-newer-release-and-stage-it)

**Pages and handoffs** [Spoke marketplace](#team-marketplace) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [App overview](#app) · [Environment overview](#environment) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getCoverage`](openapi.yaml#L5418) · [`acquireRelease`](openapi.yaml#L5270) · [`getRetainedRelease`](openapi.yaml#L5347) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`applyPlan`](openapi.yaml#L5097) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_get_coverage`](mcp.yaml#L1400) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** Staging verifies the exact newer release while production keeps its existing pin.

##### Proposed checkpoint-backed staging upgrade

The maintainer approved exact revision `312bcb359536c8d113542e8c46247e3a68bc5ce0`. It extends the existing staging review, plan and apply operations. The deployment page offers **Review schema upgrade** when a newer acquired release declares the current schema as its predecessor. Select an eligible checkpoint on the same page or return from Lifecycle after creating and verifying one. The review shows both release pins, both schemas, the checkpoint capture and expiry times, and the required write pause. Reuse the layout from [staging review](design/mockups/dashboard/changes/stage-field-notes-022/ready-to-apply/light.webp), the [checkpoint blocker](design/mockups/dashboard/changes/rollback-field-notes-021/checkpoint-required/light.webp), and the [operation milestones](design/mockups/dashboard/operations/stage-field-notes-022/light.webp). The sitemap addresses stay the same.

- Plan `stage_release` with the exact candidate release ID, expected applied digest, and `restorePointId`. The response uses the existing expected and proposed pins, the checkpoint ID, and `stagingSchemaUpgrade` for the data shown in the review. A missing or ineligible checkpoint blocks a schema change. Same-schema staging keeps its existing review and never consumes a checkpoint. The existing MCP planning tool uses the same input and projects the same review.
- Eligibility binds the acquired release, data proof, prior deployment, app, staging environment, Railway project and database placement. The retained worker path already requires a verified restore to the recorded staging volume before moving across schemas. Keep that prerequisite. An expired checkpoint, changed mount, missing image graph, incompatible recipe, unrelated acquisition, or different predecessor schema blocks execution before changing the application. The owner pauses writes through the verified application or provider procedure and reviews the data cutoff before apply. If the workspace cannot establish the pause, stop at the blocker.
- After exact human approval, reconcile the same saved operation, switch to the retained candidate images, and verify their provider read-back, health, candidate schema and original record digest. Keep the previously verified pin in history. A partial or uncertain response requires read-back of the same target before any retry. If the schema or data checks fail, show the recovery path. Restoring the previous release requires the separate scoped restore approval. Production schema changes and image-only rollbacks across schemas stay blocked.
- Verify the same guard and review in browser, live HTTP, and MCP. Include a moved deployment, expired and foreign checkpoints, cancelled review, provider reply loss and staged data mismatch. Then use the original Starter Web `0.1.4` and `0.1.5` recovery pins to verify the schema change and explicitly restore `0.1.4` with the same data. Preserve the existing `0.1.0` pin and the running TreeDX project. [Retained staging worker](../packages/deployments/src/hosting/private-railway-execution.ts) · [Current image-only boundary](../packages/deployments/src/stage-release-review.ts)

#### 6.5 Promote the verified candidate to production

**Workflow** [Promote the verified candidate to production](workflows.md#promote-the-verified-candidate-to-production)

**Pages and handoffs** [App overview](#app) · [Environment overview](#environment) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getDeployment`](openapi.yaml#L3834) · [`getEnvironment`](openapi.yaml#L3194) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_environment`](mcp.yaml#L792) · [`platfolio_get_deployment`](mcp.yaml#L937) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** Production runs the same verified images from staging. The previous production pin remains available.

### 7. Recover, move, or leave

#### 7.1 Roll back an image-only change

**Workflow** [Roll back an image-only change](workflows.md#roll-back-an-image-only-change)

**Pages and handoffs** [App overview](#app) · [Environment overview](#environment) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Lifecycle](#lifecycle) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getDeployment`](openapi.yaml#L3834) · [`listRestorePoints`](openapi.yaml#L4788) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_deployment`](mcp.yaml#L937) · [`platfolio_list_restore_points`](mcp.yaml#L1231) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** Read-back confirms the previous images and the intended data state.

#### 7.2 Protect a spoke and its apps with continuous backups

**Workflow** [Protect a spoke and its apps with continuous backups](workflows.md#protect-a-spoke-and-its-apps-with-continuous-backups)

**Pages and handoffs** [Your workspaces](#workspace) · [Private workspace recovery](#installation-recovery) · [Backups and restore points](#team-backups) · [Lifecycle](#lifecycle) · [Environment overview](#environment) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getSpokeBackupStatus`](openapi.yaml#L4641) · [`setSpokeBackupPolicy`](openapi.yaml#L4673) · [`listSpokeRestorePoints`](openapi.yaml#L4717) · [`getBackupStatus`](openapi.yaml#L4558) · [`setBackupPolicy`](openapi.yaml#L4595) · [`listRestorePoints`](openapi.yaml#L4788) · [`requestCheckpoint`](openapi.yaml#L4823)

**Product MCP** [`platfolio_get_backup_status`](mcp.yaml#L1202) · [`platfolio_list_restore_points`](mcp.yaml#L1231)

**Accept when** The owner can find a verified restore point and see any uncovered data. An overdue or unverified workspace backup links the local owner from the dashboard to Backup and recovery.

#### 7.3 Restore a checkpoint with the hub offline

**Workflow** [Restore a checkpoint with the hub offline](workflows.md#restore-a-checkpoint-with-the-hub-offline)

**Pages and handoffs** [Sign in](#sign-in) · [Keycloak Sign in](#keycloak-sign-in) · [Finish private workspace setup](#owner-setup) · [Private workspace recovery](#installation-recovery) · [Lifecycle](#lifecycle) · [Container registry](#registry) · [Acquired release](#receipt) · [Review change](#review-plan) · [Operation](#operation) · [Environment overview](#environment) · [Deployment evidence](#deployment)

**Relevant OpenAPI operations** [`listSpokeRestorePoints`](openapi.yaml#L4717) · [`planSpokeRestore`](openapi.yaml#L4747) · [`getRestorePoint`](openapi.yaml#L4869) · [`getRetainedRelease`](openapi.yaml#L5347) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`applyPlan`](openapi.yaml#L5097) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_restore_point`](mcp.yaml#L1271) · [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Whole-workspace handoff** The running spoke uses the local-owner `planSpokeRestore` operation for a signed Compose preflight. The owner opens the independent recovery runner for approval and restore. [Owner recovery instructions](MAINTAINING.md#open-the-independent-browser-recovery-runner)

**Accept when** The expected data and exact release are verified using the spoke's local recovery resources with the hub offline.

#### 7.4 Stop an app and resume from retained storage

**Workflow** [Stop an app and resume from retained storage](workflows.md#stop-an-app-and-resume-from-retained-storage)

**Pages and handoffs** [Environment overview](#environment) · [Lifecycle](#lifecycle) · [Deployment evidence](#deployment) · [Environment dependencies](#dependencies) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getEnvironment`](openapi.yaml#L3194) · [`listBindings`](openapi.yaml#L4338) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`applyPlan`](openapi.yaml#L5097) · [`checkEnvironment`](openapi.yaml#L3345)

**Product MCP** [`platfolio_get_environment`](mcp.yaml#L792) · [`platfolio_list_service_bindings`](mcp.yaml#L1080) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** The provider confirms retained data after stopping, and a later resume verifies the same release and storage.

#### 7.5 Export or move an app to another operator or provider

**Workflow** [Export or move an app to another operator or provider](workflows.md#export-or-move-an-app-to-another-operator-or-provider)

**Pages and handoffs** [Configuration](#configuration) · [Lifecycle](#lifecycle) · [Acquired release](#receipt) · [Domains](#app-domains) · [Review change](#review-plan) · [Operation](#operation) · [Environment overview](#environment)

**Relevant OpenAPI operations** [`planAppHandover`](openapi.yaml#L3855) · [`getPlan`](openapi.yaml#L5029) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`getOperation`](openapi.yaml#L5141) · [`getAppHandover`](openapi.yaml#L3897) · [`recordAppHandoverVerification`](openapi.yaml#L3938) · [`listRestorePoints`](openapi.yaml#L4790) · [`getRetainedRelease`](openapi.yaml#L5349)

**Product MCP** [`platfolio_get_configuration_status`](mcp.yaml#L1082) · [`platfolio_list_required_dns_records`](mcp.yaml#L1040) · [`platfolio_list_restore_points`](mcp.yaml#L1231) · [`platfolio_get_receipt`](mcp.yaml#L1340) · [`platfolio_get_operation`](mcp.yaml#L1785)

**Approved recipient mockups** [Light](design/mockups/dashboard/operations/export-workbench-staging/registry-handover/light.png) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/registry-handover/dark.png) · [Docker and Podman instructions](workflows.md#pull-a-retained-image-with-docker-or-podman)

**Accept when** The named operator pulls the exact images through the destination registry, reopens the reviewed inputs, and records checks before the source is cut over.

#### 7.6 Permanently remove an app or private installation

**Workflow** [Permanently remove an app or private installation](workflows.md#permanently-remove-an-app-or-private-installation)

**Pages and handoffs** [Private Platfolio](#spoke) · [Team overview](#team) · [Environment overview](#environment) · [Lifecycle](#lifecycle) · [Environment dependencies](#dependencies) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getSpoke`](openapi.yaml#L1800) · [`listBindings`](openapi.yaml#L4338) · [`planSpokeChange`](openapi.yaml#L1830) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`getOperation`](openapi.yaml#L5141)

**Product MCP** [`platfolio_get_spoke`](mcp.yaml#L636) · [`platfolio_list_service_bindings`](mcp.yaml#L1080) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_plan_spoke_change`](mcp.yaml#L1863) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

**Accept when** Provider inventory confirms targeted removal. Dependants, retained data, and interrupted work remain explicit.

### 8. Publish platforms and manage marketplace access

#### 8.1 Deliver Platfolio first, then onboard Compose projects

**Workflow** [Deliver Platfolio first, then onboard Compose projects](workflows.md#deliver-platfolio-first-then-onboard-compose-projects)

**Pages and handoffs** [Home](#home) · [Run private Platfolio](#run-spoke) · [Team overview](#team) · [Launch private Platfolio](#new-spoke) · [Private Platfolio](#spoke) · [Finish private workspace setup](#owner-setup) · [Explore platforms](#marketplace) · [Spoke marketplace](#team-marketplace) · [Add app](#app-new) · [Review change](#review-plan) · [Operation](#operation) · [Environment overview](#environment) · [Spoke publishing](#publishing) · [Listing and releases](#listing-editor) · [Hub publishing](#hub-publishing) · [Platform](#marketplace-listing)

**Relevant OpenAPI operations** [`getSpokePackage`](openapi.yaml#L1739) · [`planSpokeChange`](openapi.yaml#L1830) · [`prepareApp`](openapi.yaml#L3076) · [`planPublication`](openapi.yaml#L5785) · [`acceptPublication`](openapi.yaml#L5962) · [`getPlatform`](openapi.yaml#L5166)

**Product MCP** [`platfolio_get_platform`](mcp.yaml#L268) · [`platfolio_get_spoke_package`](mcp.yaml#L574) · [`platfolio_plan_spoke_change`](mcp.yaml#L1863) · [`platfolio_plan_release_publication`](mcp.yaml#L2113) · [`platfolio_prepare_app_draft`](mcp.yaml#L2302)

**Accept when** The supported hub-to-spoke path is exercised before onboarding an external Compose project through the same release and verification process.

#### 8.2 Create a listing and publish a release

[Integration package submission and hub review draft](design/mockups/README.md#publish-an-integration-for-review)

**Workflow** [Create a listing and publish a release](workflows.md#create-a-listing-and-publish-a-release)

**Pages and handoffs** [Spoke publishing](#publishing) · [Listing and releases](#listing-editor) · [Hub publishing](#hub-publishing) · [Platform](#marketplace-listing) · [Releases](#marketplace-releases) · [Release](#marketplace-release) · [App overview](#app) · [Deployment evidence](#deployment) · [Container registry](#registry) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`createListing`](openapi.yaml#L5598) · [`updateListing`](openapi.yaml#L5670) · [`draftRelease`](openapi.yaml#L5744) · [`planPublication`](openapi.yaml#L5785) · [`acceptPublication`](openapi.yaml#L5962) · [`getPlatformRelease`](openapi.yaml#L5339) · [`getPlan`](openapi.yaml#L5029) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`getOperation`](openapi.yaml#L5141)

**Product MCP** [`platfolio_get_platform_release`](mcp.yaml#L331) · [`platfolio_plan_release_publication`](mcp.yaml#L2113) · [`platfolio_draft_release`](mcp.yaml#L2082) · [`platfolio_get_operation`](mcp.yaml#L1785)

**Accept when** The spoke owner reviews and applies the exact release. Only then can the hub accept the recipe and approved delivery. A buyer can retain and deploy the same digest set.

##### Proposed Compose-to-release contract

**Review status.** The maintainer approved exact contract revision `7a23b0fc627996e0f24e05da6d180317c167c788` on December 11, 2026. It supersedes the TreeDX hosting inputs and publication handoff draft at `921bb6cc`. The approval covers implementation and staging verification. The exact TreeDX release needs its own review before publication.

| Step | One place to do it | Source of truth |
| --- | --- | --- |
| Select the source | [Add app](#app-new) or [Configuration](#configuration) for an update | `listGithubRepositoryTags`, `listGithubComposeFiles`, `prepareApp` and `getAppDeploymentDefinition` |
| Configure and prepare images | [Configuration](#configuration) and [Operation](#operation) | `getHostingMappings`, `setHostingMappings`, `requestBuild` and `getOperation` |
| Deploy privately | [Review change](#review-plan), [Operation](#operation) and [Deployment evidence](#deployment) | Existing deployment plan, approval and provider verification. Deployment uses the retained spoke images. |
| Draft, approve and publish | [Listing and releases](#listing-editor), [Review change](#review-plan) and [Operation](#operation) | `draftRelease`, `planPublication`, interactive `approvePlan` and `applyPlan`. Then the worker-only `acceptPublication` bridge. |
| Acquire and deploy | [Release](#marketplace-release), [Acquired release](#receipt) and [Add app](#app-new) | Existing acquisition, recipe and retention checks. The buyer deploys from its own registry. |

**One saved definition.** Record the authorized repository, tag, resolved revision, base file, ordered overrides, selected profiles and source-file digests. Use the first file as the base for Compose path resolution. Allow one uploaded definition for registry images. File discovery shows paths only and suggests `compose.yaml`; an explicit relative path still works when discovery is incomplete. All repository inputs come from the same tagged tree. Reject traversal, unresolved includes, remote build contexts and unsupported merge or mount semantics with the offending field. Inspect original inputs for secrets before admission, including overrides and inactive services. Do not persist or return rejected credential values. The same app can save later definitions, while the current deployment and prior definitions remain pinned. [Docker Compose merge rules](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/)

**One image map.** From the effective Compose graph and saved hosting mappings, resolve each active container and packaged job exactly once. A service with only a declared image uses that image. A service with only a build uses authorized CI unless the owner selects an eligible published image. If both declarations exist, expose the choice and honor the reviewed `pull_policy` when it determines a safe outcome. A declared third-party dependency resolves from its own reference. An adopted app image needs trusted release evidence tying repository, selected tag, resolved source, service and image digest together. A same-name image tag or a registry label alone is insufficient. A live managed dependency is represented by its portable requirement. Omitted services have no artifact. Read allowed registry sites and workflow evidence through the owning spoke's scoped connection. Resolve credentials only for the authorized origin and validate redirects before disclosing them. All active images resolve to immutable OCI graphs, including compatible platform variants, and are verified in the selected spoke registry. No build, collection or retry uses hub artifact storage. [Compose build reference](https://docs.docker.com/reference/compose-file/build/) · [OCI distribution](https://specs.opencontainers.org/distribution-spec/) · [Build provenance](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)

**One translation.** Use the saved definition plus reviewed hosting choices as the input to the existing manifest compiler. Keep a provider-neutral runtime model with image bindings. Produce the private provider deployment and the generated install recipe from that model. The private plan includes provider bindings and secret references. The portable recipe contains the approved workloads, exact image references, portable dependency and mount requirements, and named input placeholders. Validate the public projection against a bounded allowlist. Private registry coordinates, private hostnames, connection IDs, live environment values, source text, and secret values stay outside it. Run the provider's own verification before declaring a private deployment publishable. The hub validates and serves the approved recipe bytes. It does not independently translate the user's source or accept an unrelated image set.

**One approval boundary.** The browser renders the approved publication projection before the owner selects **Approve and publish**. Bind approval to the team and installation, listing, version, visibility, delivery, generated recipe, and complete image map. Draft, preview, build, and collect are spoke-local. The worker can begin intake only after the owner approves and applies the exact plan. For hub delivery, issue temporary upload access only to the approved repository and digest set, including the required graph members. Staged bytes have no discovery or buyer pull access. For public upstream delivery, verify the allowed digest and buyer availability without a hub copy. A mixed release can use eligible upstreams and copy only the images assigned to hub storage. Private proxy delivery requires a separately authorized and verified route for that audience. Do not send the source connection or its credentials in the publication. Disable the choice when buyer delivery cannot be verified. Finalize validates the recipe digest, complete image map and delivery, then commits release metadata and visibility together. Same-version conflicts require a different release, and an interrupted result reconciles against the same approved intake before retry.

**Live and resumable.** Reuse the existing operation, milestone list and refresh mechanism. While visible and pending, refresh within five seconds of the last successful authorized read unless the server asks for backoff. Refresh on focus and after a callback, including when evidence changes within the same operation state. Preserve on-screen form edits and focus. Show which service is building, collecting, verifying, or needs attention, and keep evidence after reload. Use one action for the first blocker and return automatically on verified success. Preparation returns to the saved configuration, deployment opens its verified outcome, and publication returns to the published record. Stop refreshing terminal views. Make manual recovery available after an error or a lost connection.

**Compatibility and recovery.** The existing one-file import stays the default. No new top-level browser routes. Existing deployment pins and acquisition receipts remain readable, deployable and recoverable. Older drafts lacking a verified source deployment can be reopened and linked to one for the new OCI publication review. Keep the prior deployed and published release when a candidate or transfer fails. Discard expired unpublished intake under the registry's retention policy without collecting unapproved source or deleting a referenced image.

**Acceptance.** Verify one-file and ordered monorepo selections, private configuration with Vault values, mixed built and collected services, and an adopted image with matching and mismatched provenance. Inspect an unsupported local setting and verify that a corrected candidate resumes without a second app. Verify a moved Git tag and changed definition or approval are rejected. During preparation and before interactive approval, verify that no draft, recipe or image write reaches the hub. Exercise scoped upload, incomplete OCI graphs, a lost finalization response, duplicate retries, exact buyer acquisition, cold pull and running-pin preservation. The browser shows progress without a manual reload and retains an accessible return path. HTTP and MCP see the same authorized evidence. MCP can prepare or read private work and preview publication. Its responses exclude saved raw source, credentials and bridge proofs. Publication apply stays in the owner's browser. Use TreeDX's existing tagged release as the product acceptance case after the contract is approved. [Draft mockups](design/mockups/README.md#compose-to-release-candidate)

**Draft mockups.** The candidate uses the existing routes and page families. The named directories identify screenshots of states within those routes.

| State | Workflow and route | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- | --- |
| Select a tagged source and open Compose options | [Import](#32-bring-an-existing-compose-project) · [Add app](#app-new) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/compose-to-release/light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/compose-to-release/dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/new/compose-to-release/compact-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/new/compose-to-release/compact-dark.png) |
| Choose an image source and check runtime inputs | [Import](#32-bring-an-existing-compose-project) · [Configuration](#configuration) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/treedx/environments/staging/configuration/compose-to-release/light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/treedx/environments/staging/configuration/compose-to-release/dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/treedx/environments/staging/configuration/compose-to-release/compact-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/treedx/environments/staging/configuration/compose-to-release/compact-dark.png) |
| Follow private image preparation and return automatically | [Build and collect](#61-develop-and-build-through-the-teams-repository) · [Operation](#operation) | [Light](design/mockups/dashboard/operations/prepare-treedx-images/light.png) · [Dark](design/mockups/dashboard/operations/prepare-treedx-images/dark.png) | [Light](design/mockups/dashboard/operations/prepare-treedx-images/compact-light.png) · [Dark](design/mockups/dashboard/operations/prepare-treedx-images/compact-dark.png) |
| Review generated Compose and approve the exact release | [Publish](#82-create-a-listing-and-publish-a-release) · [Review change](#review-plan) | [Light](design/mockups/dashboard/changes/publish-treedx-0318/light.png) · [Dark](design/mockups/dashboard/changes/publish-treedx-0318/dark.png) | [Light](design/mockups/dashboard/changes/publish-treedx-0318/compact-light.png) · [Dark](design/mockups/dashboard/changes/publish-treedx-0318/compact-dark.png) |

##### Hub-retained OCI implementation notes

The bridge request proof expires after one minute. A successful begin issues a separate, 15-minute transfer credential for the exact intake and approved image graph. The worker uses a fresh bridge proof to finalize. The gateway reuses verified immutable manifest evidence within the same intake repository. Finalization reads and verifies the stored image graph before the release goes live.

The existing approved publication bridge already has a begin step with a worker upload grant,
then a finalize step. Use the [hub registry review](design/mockups/dashboard/changes/publish-field-notes-023-upstream/hub-registry/light.webp)
and the shared [operation screens](#operation). This implementation design keeps the current
Sitemap, OpenAPI, and MCP shapes. [Dark review](design/mockups/dashboard/changes/publish-field-notes-023-upstream/hub-registry/dark.webp)

- Use the hub's configured public registry address in the signed installer configuration so a
  spoke can review the exact delivery coordinates before apply. The hub checks those coordinates
  independently. A per-intake upload grant can write only the staged counterpart of a service
  approved for hub retention. Public upstream images in a mixed release still use their approved
  references.
- Stage the verified root manifest and its child manifests as digest-addressed OCI blobs, from
  root to leaf. The gateway admits a manifest witness only if its bytes and media type match the
  approved root or a descriptor reachable from that root. The same verified manifests identify
  the only configuration and layer digests available for upload. Restrict uploads to monolithic
  PUT with a known digest and length, and keep ordinary Docker and Podman pulls on the existing
  OCI endpoints. The destination registry verifies streamed object hashes before linking them.
- Independently verify the full staged digest graph before copying the exact objects to the
  reviewed final repositories. The raw registry stays internal. A raw registry manifest read
  can succeed before its layer graph is complete, so commit only after validating every
  required object. Buyer credentials are issued from the committed release and grant no intake
  access. A concurrent or repeated finalize reconciles the exact saved result without repeating
  delivery. Retire expired intake links without deleting blobs referenced by an active release.
  When intake and final repositories use the same internal registry, mount the exact
  verified blobs in the final repository. If the registry opens an upload session instead,
  stream the same bytes into that session. Verify every final object before making the
  release available. [OCI blob mounts](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#mounting-a-blob-from-another-repository)
- The final repository namespace is derived from the listing slug, tag, and complete sorted
  set of retained service digests. Altering a retained digest yields a different namespace.
  Buyers obtain a pull grant for the retained subset named by their exact receipt. Each public
  upstream image in a mixed release travels directly from its reviewed public registry to the
  buyer's registry. The spoke verifies and records every private copy before allowing deployment.
  [OCI distribution](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#push)
- Distribution 3 accepted both a hub-retained release and a mixed release locally. The tests
  cover incomplete intake, unauthorized and out-of-scope pulls, saved publication replay, the
  exact recipe and receipt, and resync from the verified private copies without fetching a new pull grant.
  [Local acceptance](../apps/api/test/marketplace-retained-delivery.test.ts)
- Hosted acceptance still requires exercising the R2-backed path and proving cleanup. The scoped
  repository links live under `docker/registry/v2/repositories/intake/`. A bucket lifecycle
  rule can expire those temporary links by prefix, after active transfer and retry windows.
  Shared objects under `docker/registry/v2/blobs/` serve published images. Reclaim unreferenced
  blobs through the registry's mark-and-sweep while writes are stopped, using the dry run to
  verify reachability first. Verify distinct scopes in staging with an exact buyer pull before
  and after cleanup. [Cloudflare R2 lifecycle rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) ·
  [Distribution garbage collection](https://distribution.github.io/distribution/about/garbage-collection/)

#### 8.3 Manage a listing, release coverage, and delivery source

**Workflow** [Manage a listing, release coverage, and delivery source](workflows.md#manage-a-listing-release-coverage-and-delivery-source)

**Pages and handoffs** [Spoke publishing](#publishing) · [Listing and releases](#listing-editor) · [Hub publishing](#hub-publishing) · [Platform](#marketplace-listing) · [Release](#marketplace-release) · [Spoke marketplace](#team-marketplace) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [Seller and offers](#seller) · [Container registry](#registry) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`planListingVisibility`](openapi.yaml#L5699) · [`planCoverage`](openapi.yaml#L5737) · [`getCoverage`](openapi.yaml#L5418) · [`getReceipt`](openapi.yaml#L5317) · [`getRetainedRelease`](openapi.yaml#L5347) · [`planPublication`](openapi.yaml#L5785)

**Product MCP** [`platfolio_get_receipt`](mcp.yaml#L1340) · [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_get_coverage`](mcp.yaml#L1400) · [`platfolio_plan_release_publication`](mcp.yaml#L2113) · [`platfolio_plan_listing_visibility`](mcp.yaml#L2047) · [`platfolio_plan_coverage`](mcp.yaml#L2085)

**Accept when** Availability to new buyers and retained use by existing buyers are visible separately. Delivery origin and offline availability are explicit.

##### Proposed listing visibility and coverage bridge

**Review status** The maintainer approved exact revision
`b1d79d421e16673e11c1f110734f5bcb6de57191`. OpenAPI 0.1.27 adds four
worker-to-hub operations for scope resolution and review application. The existing
browser and MCP operations continue to serve publishers and buyers.

| Worker call | Scope and result |
| --- | --- |
| Read listing visibility | Resolve the hub listing from the spoke's saved publication. The hub verifies the enrolled publisher and returns the current state and revision. |
| Apply listing visibility | Use the existing review flow to bind the hub listing, prior revision, and intended state. After owner apply, verify the proof and use a compare-and-set write. Unlisting keeps direct discovery. Retirement closes new claims and checkout. |
| Read listing coverage | The exact buyer can read effective coverage for its own team. The listing's publisher can read only its own grant for the selected buyer and the grant's revision. |
| Apply listing coverage | Bind the approval to one listing, buyer, current grant revision, and grant end time or revocation. The spoke observes the exact verified result after apply. |

Existing receipts, retained images, and running deployments stay available on their original pins.
Orders placed before retirement continue reconciliation. A publisher revocation expires only its grant.
The hub resolves paid coverage separately and does not send payment or order records to publishers
through these operations. Take a current revision when preparing a review and reject stale decisions
after an intervening change. A lost response can be retried against the current exact apply result.

Check publisher and buyer scope, changed proofs, a retired listing with a lost acquisition response,
a checkout accepted before retirement, and a racing new acquisition. Then verify the approved review,
progress return, and buyer's previous receipt through the UI. [Visibility review](design/mockups/dashboard/changes/field-notes-listing-visibility/retired/light.webp) ·
[Coverage form](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-buyer-coverage/light.webp) ·
[Retirement result](design/mockups/dashboard/operations/field-notes-listing-visibility/retired/light.webp)

#### 8.4 Buy a paid release or eligible service offer

**Workflow** [Buy a paid release or eligible service offer](workflows.md#buy-a-paid-release-or-eligible-service-offer)

**Pages and handoffs** [Platform](#marketplace-listing) · [Release](#marketplace-release) · [Orders](#orders) · [Order and access](#order) · [Seller and offers](#seller) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [Add app](#app-new) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`quoteOffer`](openapi.yaml#L5990) · [`startCheckout`](openapi.yaml#L6185) · [`receiveStripeEvent`](openapi.yaml#L6664) · [`receiveConnectEvent`](openapi.yaml#L6696) · [`reconcileOrder`](openapi.yaml#L6347) · [`getReceipt`](openapi.yaml#L5317)

**Product MCP** [`platfolio_get_receipt`](mcp.yaml#L1340)

**Accept when** One confirmed payment fulfills one scoped order. Service entitlement and release receipt have distinct outcomes.

#### 8.5 Renew coverage or resolve a payment problem

**Workflow** [Renew coverage or resolve a payment problem](workflows.md#renew-coverage-or-resolve-a-payment-problem)

**Pages and handoffs** [Orders](#orders) · [Order and access](#order) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [Release](#marketplace-release) · [Lifecycle](#lifecycle) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getOrder`](openapi.yaml#L6233) · [`reconcileOrder`](openapi.yaml#L6347) · [`quoteOffer`](openapi.yaml#L5990) · [`startCheckout`](openapi.yaml#L6185) · [`receiveStripeEvent`](openapi.yaml#L6664) · [`getCoverage`](openapi.yaml#L5418) · [`acquireRelease`](openapi.yaml#L5270) · [`getRetainedRelease`](openapi.yaml#L5347) · [`listOrderInvoices`](openapi.yaml#L6272) · [`planCoverageRenewal`](openapi.yaml#L6306)

**Product MCP** [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_get_coverage`](mcp.yaml#L1400) · [`platfolio_get_order`](mcp.yaml#L1493)

**Accept when** Coverage or payment reconciliation identifies remaining access and confirmed fulfillment without duplicating the prior order.

#### 8.6 Connect a seller and reconcile sales

**Workflow** [Connect a seller and reconcile sales](workflows.md#connect-a-seller-and-reconcile-sales)

**Pages and handoffs** [Seller and offers](#seller) · [Orders](#orders) · [Order and access](#order) · [Platform](#marketplace-listing) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getSeller`](openapi.yaml#L6468) · [`beginSellerOnboarding`](openapi.yaml#L6500) · [`listSellerSettlements`](openapi.yaml#L6543) · [`planRefund`](openapi.yaml#L6581) · [`planSellerDisconnect`](openapi.yaml#L6625) · [`receiveConnectEvent`](openapi.yaml#L6696) · [`getOrder`](openapi.yaml#L6233)

**Product MCP** [`platfolio_get_order`](mcp.yaml#L1493)

**Accept when** Buyer and seller records agree on payment, marketplace fee, payout, and any reversal. Status reflects Stripe evidence.

### 9. Give feedback and guide development

#### 9.1 Submit, clarify, and follow feedback

**Workflow** [Submit, clarify, and follow feedback](workflows.md#submit-clarify-and-follow-feedback)

**Pages and handoffs** [Team overview](#team) · [Feedback dock](#feedback-dock) · [Submit feedback](#feedback-submit) · [Track my feedback](#feedback-list) · [Feedback status](#feedback-thread) · [Support](#support) · [Feedback and conversation](#support-report)

**Relevant OpenAPI operations** [`beginFeedbackHandoff`](openapi.yaml#L7381) · [`exchangeFeedbackHandoff`](openapi.yaml#L7422) · [`uploadFeedbackAttachment`](openapi.yaml#L7456) · [`submitFeedback`](openapi.yaml#L7529) · [`listFeedbackMessages`](openapi.yaml#L7599) · [`replyToFeedback`](openapi.yaml#L7630) · [`sendClarification`](openapi.yaml#L7860)

**Product MCP** —

**Accept when** The host state stays visible and stable during capture. The screenshot redacts text, and tracking shows durable status and clarification without exposing reports on the hub.

#### 9.2 Configure support triage and approve a proposal

**Workflow** [Configure support triage and approve a proposal](workflows.md#configure-support-triage-and-approve-a-proposal)

**Pages and handoffs** [Support](#support) · [Support agent](#support-agent) · [Feedback and conversation](#support-report) · [Proposal draft](#proposal-draft) · [Technical review](#review-queue) · [Proposal](#proposal) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`configureSupportAgent`](openapi.yaml#L8029) · [`authorizeSupportAgent`](openapi.yaml#L8077) · [`readSupportIntake`](openapi.yaml#L8597) · [`getSupportIssueEvidence`](openapi.yaml#L8559) · [`writeSupportDraft`](openapi.yaml#L8635) · [`sendSupportAgentMessage`](openapi.yaml#L8683) · [`writeSupportTemplate`](openapi.yaml#L8735) · [`planProposalDecision`](openapi.yaml#L8317) · [`receiveProposal`](openapi.yaml#L5865)

**Product MCP** —

**Spoke support-worker tools** [`platfolio_support_read_issue_evidence`](mcp.yaml#L2384) · [`platfolio_support_read_intake`](mcp.yaml#L2422) · [`platfolio_support_draft_proposal`](mcp.yaml#L2460) · [`platfolio_support_send_clarification`](mcp.yaml#L2498) · [`platfolio_support_draft_repository_template`](mcp.yaml#L2544)

**Accept when** A maintainer reviews the grouped feedback and linked issue before publishing a proposal or recording local resolution.

#### 9.3 Subscribe to development, allocate credits, and publish contributor recognition

**Workflow** [Subscribe to development, allocate credits, and publish contributor recognition](workflows.md#subscribe-to-development-allocate-credits-and-publish-contributor-recognition)

**Pages and handoffs** [Development subscriptions](#subscriptions) · [Contributors](#contributors) · [Proposals](#proposals) · [Proposal](#proposal) · [Review change](#review-plan) · [Operation](#operation) · [Notifications](#notifications)

**Relevant OpenAPI operations** [`listSubscriptions`](openapi.yaml#L6386) · [`planSubscription`](openapi.yaml#L6420) · [`getTeamCredits`](openapi.yaml#L7044) · [`receiveStripeEvent`](openapi.yaml#L6664) · [`setContributor`](openapi.yaml#L7270) · [`listContributors`](openapi.yaml#L7233)

**Product MCP** [`platfolio_list_contributors`](mcp.yaml#L1619)

**Accept when** Confirmed billing, usable credits and opt-in contributor visibility have separate verified outcomes.

#### 9.4 Reserve feedback credits and vote on proposals

**Workflow** [Reserve feedback credits and vote on proposals](workflows.md#reserve-feedback-credits-and-vote-on-proposals)

**Pages and handoffs** [Submit feedback](#feedback-submit) · [Track my feedback](#feedback-list) · [Feedback status](#feedback-thread) · [Feedback dock](#feedback-dock) · [Proposal](#proposal) · [Proposals](#proposals) · [Development subscriptions](#subscriptions) · [Proposal draft](#proposal-draft) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`setFeedbackCredits`](openapi.yaml#L7672) · [`reserveCredits`](openapi.yaml#L6869) · [`settleCredits`](openapi.yaml#L6905) · [`getPersonalVote`](openapi.yaml#L7080) · [`setPersonalVote`](openapi.yaml#L7111) · [`getTeamVote`](openapi.yaml#L7151) · [`setTeamVote`](openapi.yaml#L7186)

**Product MCP** —

**Accept when** Reservation, returned credits and merged ballots remain visible and are counted exactly once.

#### 9.5 Review, implement, and release an approved proposal

**Workflow** [Review, implement, and release an approved proposal](workflows.md#review-implement-and-release-an-approved-proposal)

**Pages and handoffs** [Proposals](#proposals) · [Proposal](#proposal) · [Feedback and conversation](#support-report) · [Proposal draft](#proposal-draft) · [Technical review](#review-queue) · [Review and delivery](#proposal-review) · [Spoke publishing](#publishing) · [Listing and releases](#listing-editor) · [Release](#marketplace-release) · [Review change](#review-plan) · [Operation](#operation) · [Notifications](#notifications) · [Feedback status](#feedback-thread)

**Relevant OpenAPI operations** [`listReviewQueue`](openapi.yaml#L8400) · [`setTechnicalReview`](openapi.yaml#L8470) · [`trackProposalDelivery`](openapi.yaml#L8514) · [`recordBuildArtifacts`](openapi.yaml#L6063) · [`planPublication`](openapi.yaml#L5785) · [`receiveProposal`](openapi.yaml#L5865) · [`listNotifications`](openapi.yaml#L1308)

**Product MCP** [`platfolio_plan_release_publication`](mcp.yaml#L2113)

**Accept when** The shipped release and linked proposal are visible to participants. Triage and review stay on the spoke.

### 10. Repeat and automate the same work safely

#### 10.1 Return directly to familiar operations

**Workflow** [Return directly to familiar operations](workflows.md#return-directly-to-familiar-operations)

**Pages and handoffs** [Your workspaces](#workspace) · [Search or go to](#global-search) · [Team overview](#team) · [Apps](#apps) · [App overview](#app) · [Environment overview](#environment) · [Team deployments](#team-deployments) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Activity](#team-activity) · [Review change](#review-plan) · [Operation](#operation) · [Page unavailable](#page-unavailable)

**Relevant OpenAPI operations** [`getSession`](openapi.yaml#L140) · [`search`](openapi.yaml#L1238) · [`resolveTeam`](openapi.yaml#L788) · [`resolveApp`](openapi.yaml#L3007) · [`getEnvironment`](openapi.yaml#L3194) · [`getOperation`](openapi.yaml#L5141) · [`createContinuation`](openapi.yaml#L161)

**Product MCP** [`platfolio_search`](mcp.yaml#L195) · [`platfolio_get_environment`](mcp.yaml#L792) · [`platfolio_get_operation`](mcp.yaml#L1785)

**Accept when** The operator resumes the scoped action from a bookmark or filtered list. Review, approval, and retry preserve the original authorized deployment list, including its filters and page. Promotion from staging retains a return to the staging list after verifying the production deployment. A revoked link yields the shared unavailable state.

#### 10.2 Let an authorized agent carry out a reviewed workflow

**Workflow** [Let an authorized agent carry out a reviewed workflow](workflows.md#let-an-authorized-agent-carry-out-a-reviewed-workflow)

**Pages and handoffs** [Agent access](#agent-grants) · [Team overview](#team) · [App overview](#app) · [Environment overview](#environment) · [Team deployments](#team-deployments) · [Deployment evidence](#deployment) · [Activity](#team-activity) · [Review change](#review-plan) · [Operation](#operation) · [Search or go to](#global-search)

**Relevant OpenAPI operations** [`planAgentGrant`](openapi.yaml#L298) · [`issueAgentApiKey`](openapi.yaml#L365) · [`revokeAgentApiKey`](openapi.yaml#L408) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`getPlan`](openapi.yaml#L5029) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097) · [`getOperation`](openapi.yaml#L5141) · [`retryOperation`](openapi.yaml#L5050)

**Product MCP** [`platfolio_get_plan`](mcp.yaml#L1683) · [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_plan_deployment`](mcp.yaml#L1852) · [`platfolio_apply_approved_change`](mcp.yaml#L2410) · [`platfolio_retry_operation`](mcp.yaml#L2310)

**Accept when** The review records the initiating grant and exact environment. Human approval and provider verification are traceable.

#### 10.3 Release the hub and rehearse a deployment before promotion

**Workflow** [Release the hub and rehearse a deployment before promotion](workflows.md#release-the-hub-and-rehearse-a-deployment-before-promotion)

**Pages and handoffs** [Home](#home) · [Explore platforms](#marketplace) · [Sign in](#sign-in) · [Keycloak Sign in](#keycloak-sign-in) · [Team overview](#team) · [Private Platfolio](#spoke) · [Launch private Platfolio](#new-spoke) · [Finish private workspace setup](#owner-setup) · [Administration](#installation-admin) · [Private workspace recovery](#installation-recovery) · [Review change](#review-plan) · [Operation](#operation)

**Relevant OpenAPI operations** [`getInstallation`](openapi.yaml#L122) · [`getSession`](openapi.yaml#L140) · [`getSpoke`](openapi.yaml#L1800) · [`getSpokeBackupStatus`](openapi.yaml#L4641) · [`getPlatformRelease`](openapi.yaml#L5339) · [`getOperation`](openapi.yaml#L5141)

**Product MCP** [`platfolio_get_installation`](mcp.yaml#L110) · [`platfolio_get_platform_release`](mcp.yaml#L331) · [`platfolio_get_spoke`](mcp.yaml#L636) · [`platfolio_get_operation`](mcp.yaml#L1785)

The official hub release uses the [CI runbook](MAINTAINING.md#official-hub-and-private-spoke-release). The linked UI and operations are rehearsal and read-back surfaces.

**Accept when** CI identifies the approved hub image, proves staging and the representative workflow, and reads back the intended build after promotion.

## Acceptance walkthroughs

These are the cross-workflow scenarios from the service design guide. Run them against the linked page states and the stated observation. [Original walkthroughs](workflows.md#walkthroughs-for-review) · [Shared journey rules](workflows.md#shared-rules-for-every-journey) · [Workflow review decisions](workflows.md#decisions-from-the-workflow-review)

| Scenario | Workflows | Example | Observation |
| --- | --- | --- | --- |
| Curious visitor | [1.1](#11-understand-the-product-and-choose-a-path) · [1.2](#12-browse-and-compare-platforms) · [2.1](#21-launch-or-resume-a-spoke-from-the-hub) | [Mockup](design/mockups/light.webp) | Explain what can run, how the spoke stays private, and when Railway is needed. |
| Invited teammate | [1.3](#13-register-sign-in-or-recover-access) · [1.4](#14-create-join-and-switch-teams) · [4.6](#46-manage-people-and-account-settings) | [Mockup](design/mockups/dashboard/invitations/continue-to-app/light.webp) | Reach the intended team and application with the actual membership and role. |
| Owner deploys a privately hosted app | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.3](#23-connect-the-marketplace-during-guided-setup) · [2.4](#24-discover-an-integration-and-reuse-its-connection) · [6.2](#62-use-the-included-registry-or-connect-an-existing-one) · [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.3](#43-configure-secrets-and-domains) | [Mockup](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/verified/light.webp) | Verify the same scoped return through each handoff, connection reuse, and custom-domain readiness. |
| Developer ships an existing Compose project | [3.2](#32-bring-an-existing-compose-project) · [6.1](#61-develop-and-build-through-the-teams-repository) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) | [Mockup](design/mockups/dashboard/teams/product-engineering/apps/new/unsupported/light.webp) | Trace the source revision through staging and production. Detect an incompatible target before applying. |
| Operator connects apps across spokes | [5.1](#51-expose-and-share-a-service-contract) · [5.2](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3](#53-bind-a-consumer-and-verify-connectivity) | [Mockup](design/mockups/dashboard/changes/bind-northline-workbench-staging/light.webp) | Verify consumer connectivity, provider visibility of the dependency, and local credential custody. |
| Operator manages a portfolio | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [5.4](#54-replace-revoke-or-retire-a-shared-service) | [Mockup](design/mockups/dashboard/changes/replace-workbench-identity-staging/light.webp) | Find the failing environment, identify dependants, verify replacement, and observe revocation. |
| Owner recovers with the hub offline | [1.3](#13-register-sign-in-or-recover-access) · [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [6.3](#63-sync-or-retain-an-acquired-release) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) | [Mockup](design/mockups/dashboard/operations/restore-workbench-staging/verified/light.webp) | Use the spoke’s own sign-in, retained release, and restore point to verify data and health. |
| Publisher ships and supports a maintained app | [8.2](#82-create-a-listing-and-publish-a-release) · [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) | [Mockup](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/delivered/light.webp) | Trace a private report through local triage or hub voting to the published release. |
| Operator delegates a repeated task | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [10.1](#101-return-directly-to-familiar-operations) | [Mockup](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verified/light.webp) | Reconstruct the authorized grant, original target, human decision, and verified operation. |

## Pages and mockups

[Public pages](#public-pages) · [Sign-in and Keycloak](#sign-in-and-keycloak) · [Dashboard and account](#dashboard-and-account) · [Setup and administration](#setup-and-administration) · [Teams, integrations, and approvals](#teams-integrations-and-approvals) · [Hub workspaces and commerce](#hub-workspaces-and-commerce) · [Spoke apps and environments](#spoke-apps-and-environments) · [Spoke acquisitions and publishing](#spoke-acquisitions-and-publishing) · [Support and feedback](#support-and-feedback) · [Shared screens and app-owned identity](#shared-screens-and-app-owned-identity)

Desktop and compact links enter the exact mockup files. Example paths are shown relative to the mockup library. Source and design notes are in the [mockup review log](design/mockups/README.md).

| Page group | Jump to a page or shared surface |
| --- | --- |
| [Public pages](#public-pages) | [Home](#home) · [Explore platforms](#marketplace) · [Platform](#marketplace-listing) · [Releases](#marketplace-releases) · [Release](#marketplace-release) · [Run private Platfolio](#run-spoke) · [Integrations](#integrations) · [Integration](#integration) · [Help and documentation](#help) · [Documentation](#help-article) · [Public person profile](#person-profile) · [Public team profile](#team-profile) · [Proposals](#proposals) · [Proposal](#proposal) · [Contributors](#contributors) |
| [Sign-in and Keycloak](#sign-in-and-keycloak) | [Sign in](#sign-in) · [Complete sign-in](#auth-callback) · [Keycloak Sign in](#keycloak-sign-in) · [Keycloak Create an account](#keycloak-register) · [Keycloak Verify your email](#keycloak-verify-email) · [Keycloak Forgot password](#keycloak-forgot-password) · [Keycloak Choose a new password](#keycloak-update-password) · [Keycloak Account action result](#keycloak-action-result) · [Keycloak Sign-in session expired](#keycloak-session-expired) · [Keycloak Sign-in or email action could not finish](#keycloak-auth-error) |
| [Dashboard and account](#dashboard-and-account) | [Your workspaces](#workspace) · [Create team](#new-team) · [Invitations](#invitations) · [Notifications](#notifications) · [Account profile](#account) · [Emails](#account-emails) · [Password](#account-password) · [Sign-in methods](#account-sign-in) · [Notification preferences](#account-notifications) |
| [Setup and administration](#setup-and-administration) | [Finish private workspace setup](#owner-setup) · [Administration](#installation-admin) · [Private workspace recovery](#installation-recovery) |
| [Teams, integrations, and approvals](#teams-integrations-and-approvals) | [Team overview](#team) · [Members](#members) · [Team invitations](#team-invitations) · [Activity](#team-activity) · [Settings](#team-settings) · [Agent access](#agent-grants) · [Connections](#connections) · [Connection](#connection) · [Container registry](#registry) · [Review change](#review-plan) · [Operation](#operation) |
| [Hub workspaces and commerce](#hub-workspaces-and-commerce) | [Launch private Platfolio](#new-spoke) · [Private Platfolio](#spoke) · [Workspace domains](#spoke-domains) · [Hub publishing](#hub-publishing) · [Orders](#orders) · [Order and access](#order) · [Development subscriptions](#subscriptions) · [Seller and offers](#seller) |
| [Spoke apps and environments](#spoke-apps-and-environments) | [Apps](#apps) · [Add app](#app-new) · [App overview](#app) · [App dependencies](#app-dependencies) · [Team deployments](#team-deployments) · [Environment overview](#environment) · [Environment deployments](#deployments) · [Deployment evidence](#deployment) · [Configuration](#configuration) · [Domains](#app-domains) · [Environment dependencies](#dependencies) · [Lifecycle](#lifecycle) · [Backups and restore points](#team-backups) |
| [Spoke acquisitions and publishing](#spoke-acquisitions-and-publishing) | [Spoke marketplace](#team-marketplace) · [Acquisitions](#receipts) · [Acquired release](#receipt) · [Spoke publishing](#publishing) · [Listing and releases](#listing-editor) |
| [Support and feedback](#support-and-feedback) | [Support](#support) · [Feedback and conversation](#support-report) · [Proposal draft](#proposal-draft) · [Support agent](#support-agent) · [Technical review](#review-queue) · [Review and delivery](#proposal-review) · [Submit feedback](#feedback-submit) · [Track my feedback](#feedback-list) · [Feedback status](#feedback-thread) |
| [Shared screens and app-owned identity](#shared-screens-and-app-owned-identity) | [Search or go to](#global-search) · [Feedback dock](#feedback-dock) · [A deployed app’s own sign-in and registration](#app-user-identity) · [Page unavailable](#page-unavailable) |

### Public pages

#### home

**Home** · `/` · [Sitemap route](sitemap.yaml#L89)

**Placement and access** `both` · `public`

**Workflows** [1.1 Understand the product and choose a path](#11-understand-the-product-and-choose-a-path) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

Anonymous product home. An authenticated visit resolves to the dashboard before showing the public page.

**OpenAPI operations** [`getInstallation`](openapi.yaml#L122)

**MCP tools pointing to this surface** —

**MCP tools bound to the same operation** [`platfolio_get_installation`](mcp.yaml#L110)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Home `/` | `/` | [Light](design/mockups/light.webp) · [Dark](design/mockups/dark.webp) | [Light](design/mockups/compact-light.webp) · [Dark](design/mockups/compact-dark.webp) |
| Homepage motion study | `/ (walkthrough)` | [Light](design/mockups/walkthrough-light.webp) · [Dark](design/mockups/walkthrough-dark.webp) | — |

**Supporting artwork** [Homepage hero artwork](design/mockups/assets/home-hero.webp)

#### marketplace

[Marketplace Integrations tab draft](design/mockups/README.md#discover-marketplace-integrations)

**Explore platforms** · `/marketplace` · [Sitemap route](sitemap.yaml#L100)

**Placement and access** `hub` · `public`

**Workflows** [1.1 Understand the product and choose a path](#11-understand-the-product-and-choose-a-path) · [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

**Parent** [Home](#home)

**OpenAPI operations** [`listPlatforms`](openapi.yaml#L5118)

**MCP tools pointing to this surface** [`platfolio_list_platforms`](mcp.yaml#L230)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Browse platforms `/marketplace` | `/marketplace` | [Light](design/mockups/marketplace/light.webp) · [Dark](design/mockups/marketplace/dark.webp) | [Light](design/mockups/marketplace/compact-light.webp) · [Dark](design/mockups/marketplace/compact-dark.webp) |

**Supporting artwork** [Hosted application card artwork](design/mockups/assets/marketplace-hosted.webp) · [Shared Identity card artwork](design/mockups/assets/marketplace-identity.webp) · [Starter template card artwork](design/mockups/assets/marketplace-starter.webp)

#### marketplace-listing

**Platform** · `/marketplace/{listingId}` · [Sitemap route](sitemap.yaml#L108)

**Placement and access** `hub` · `public`

**Workflows** [1.1 Understand the product and choose a path](#11-understand-the-product-and-choose-a-path) · [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [5.1 Expose and share a service contract](#51-expose-and-share-a-service-contract) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.6 Connect a seller and reconcile sales](#86-connect-a-seller-and-reconcile-sales)

The platform page shows the approved README and topics. Art is optional and the type-specific default is used when the publisher supplies none. The changelog is linked from Releases.

**Parent** [Explore platforms](#marketplace)

**OpenAPI operations** [`getPlatform`](openapi.yaml#L5166) · [`listPlatformReleases`](openapi.yaml#L5189) · [`listOffers`](openapi.yaml#L5959) · [`listPlatformFollows`](openapi.yaml#L1375) · [`followPlatform`](openapi.yaml#L1401) · [`unfollowPlatform`](openapi.yaml#L1428)

**MCP tools pointing to this surface** [`platfolio_get_platform`](mcp.yaml#L268) · [`platfolio_list_public_offers`](mcp.yaml#L1523)

**Related surfaces** [Releases](#marketplace-releases) · [Release](#marketplace-release)

**Card and banner artwork** [Explore platforms](#marketplace)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Public Field Notes listing | `/marketplace/field-notes` | [Light](design/mockups/marketplace/field-notes/light.webp) · [Dark](design/mockups/marketplace/field-notes/dark.webp) | [Light](design/mockups/marketplace/field-notes/compact-light.webp) · [Dark](design/mockups/marketplace/field-notes/compact-dark.webp) |
| Retired listing explains the path to prior acquisitions | `/marketplace/field-notes/retired` | [Light](design/mockups/marketplace/field-notes/retired/light.webp) · [Dark](design/mockups/marketplace/field-notes/retired/dark.webp) | [Light](design/mockups/marketplace/field-notes/retired/compact-light.webp) · [Dark](design/mockups/marketplace/field-notes/retired/compact-dark.webp) |
| Public listing reached by a direct unlisted link | `/marketplace/field-notes/unlisted` | [Light](design/mockups/marketplace/field-notes/unlisted/light.webp) · [Dark](design/mockups/marketplace/field-notes/unlisted/dark.webp) | [Light](design/mockups/marketplace/field-notes/unlisted/compact-light.webp) · [Dark](design/mockups/marketplace/field-notes/unlisted/compact-dark.webp) |
| Starter Web overview `/marketplace/starter-web` | `/marketplace/starter-web` | [Light](design/mockups/marketplace/starter-web/light.webp) · [Dark](design/mockups/marketplace/starter-web/dark.webp) | [Light](design/mockups/marketplace/starter-web/compact-light.webp) · [Dark](design/mockups/marketplace/starter-web/compact-dark.webp) |
| Discover the offer on Workbench | `/marketplace/workbench/support` | [Light](design/mockups/marketplace/workbench/support/light.webp) · [Dark](design/mockups/marketplace/workbench/support/dark.webp) | [Light](design/mockups/marketplace/workbench/support/compact-light.webp) · [Dark](design/mockups/marketplace/workbench/support/compact-dark.webp) |

#### marketplace-releases

**Releases** · `/marketplace/{listingId}/releases` · [Sitemap route](sitemap.yaml#L116)

**Placement and access** `hub` · `public`

**Workflows** [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release)

**Parent** [Platform](#marketplace-listing)

**OpenAPI operations** [`getPlatform`](openapi.yaml#L5166) · [`listPlatformReleases`](openapi.yaml#L5189)

**MCP tools pointing to this surface** [`platfolio_list_platform_releases`](mcp.yaml#L297)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Starter Web changelog `/marketplace/starter-web/releases` | `/marketplace/starter-web/releases` | [Light](design/mockups/marketplace/starter-web/releases/light.webp) · [Dark](design/mockups/marketplace/starter-web/releases/dark.webp) | [Light](design/mockups/marketplace/starter-web/releases/compact-light.webp) · [Dark](design/mockups/marketplace/starter-web/releases/compact-dark.webp) |

#### marketplace-release

**Release** · `/marketplace/{listingId}/releases/{releaseId}` · [Sitemap route](sitemap.yaml#L124)

**Placement and access** `hub` · `public`

**Workflows** [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Releases](#marketplace-releases)

**OpenAPI operations** [`getPlatformRelease`](openapi.yaml#L5339)

**MCP tools pointing to this surface** [`platfolio_get_platform_release`](mcp.yaml#L331)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Public release notes and Deploy action | `/marketplace/field-notes/releases/0.2.0` | [Light](design/mockups/marketplace/field-notes/releases/0.2.0/light.webp) · [Dark](design/mockups/marketplace/field-notes/releases/0.2.0/dark.webp) | [Light](design/mockups/marketplace/field-notes/releases/0.2.0/compact-light.webp) · [Dark](design/mockups/marketplace/field-notes/releases/0.2.0/compact-dark.webp) |
| Checkout paused | `/marketplace/field-notes/releases/0.2.1/checkout-paused` | [Light](design/mockups/marketplace/field-notes/releases/0.2.1/checkout-paused/light.webp) · [Dark](design/mockups/marketplace/field-notes/releases/0.2.1/checkout-paused/dark.webp) | [Light](design/mockups/marketplace/field-notes/releases/0.2.1/checkout-paused/compact-light.webp) · [Dark](design/mockups/marketplace/field-notes/releases/0.2.1/checkout-paused/compact-dark.webp) |
| Field Notes 0.2.1 paid release | `/marketplace/field-notes/releases/0.2.1` | [Light](design/mockups/marketplace/field-notes/releases/0.2.1/light.webp) · [Dark](design/mockups/marketplace/field-notes/releases/0.2.1/dark.webp) | [Light](design/mockups/marketplace/field-notes/releases/0.2.1/compact-light.webp) · [Dark](design/mockups/marketplace/field-notes/releases/0.2.1/compact-dark.webp) |
| Changelog with 0.1.0 selected `/marketplace/starter-web/releases/0.1.0` | `/marketplace/starter-web/releases/0.1.0` | [Light](design/mockups/marketplace/starter-web/releases/0.1.0/light.webp) · [Dark](design/mockups/marketplace/starter-web/releases/0.1.0/dark.webp) | [Light](design/mockups/marketplace/starter-web/releases/0.1.0/compact-light.webp) · [Dark](design/mockups/marketplace/starter-web/releases/0.1.0/compact-dark.webp) |
| Open a starter release in your workspace | `/marketplace/starter-web/releases/0.1.0/deploy` | [Light](design/mockups/marketplace/starter-web/releases/0.1.0/deploy/light.webp) · [Dark](design/mockups/marketplace/starter-web/releases/0.1.0/deploy/dark.webp) | [Light](design/mockups/marketplace/starter-web/releases/0.1.0/deploy/compact-light.webp) · [Dark](design/mockups/marketplace/starter-web/releases/0.1.0/deploy/compact-dark.webp) |
| Open the selected release in a private workspace | `/marketplace/workbench/releases/0.4.0/deploy` | [Light](design/mockups/marketplace/workbench/releases/0.4.0/deploy/light.webp) · [Dark](design/mockups/marketplace/workbench/releases/0.4.0/deploy/dark.webp) | [Light](design/mockups/marketplace/workbench/releases/0.4.0/deploy/compact-light.webp) · [Dark](design/mockups/marketplace/workbench/releases/0.4.0/deploy/compact-dark.webp) |

#### run-spoke

**Run private Platfolio** · `/run-private` · [Sitemap route](sitemap.yaml#L132)

**Placement and access** `hub` · `public`

**Workflows** [1.1 Understand the product and choose a path](#11-understand-the-product-and-choose-a-path) · [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects)

**Parent** [Home](#home)

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Run private Platfolio `/run-private` | `/run-private` | [Light](design/mockups/run-private/light.webp) · [Dark](design/mockups/run-private/dark.webp) | [Light](design/mockups/run-private/compact-light.webp) · [Dark](design/mockups/run-private/compact-dark.webp) |

#### integrations

[Integration store mockups](design/mockups/README.md#integration-storefront-and-management)

[Placement in Marketplace](#marketplace-integration-journeys)

**Integrations** · `/integrations` · [Sitemap route](sitemap.yaml#L141)

**Placement and access** `both` · `public`

**Workflows** [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection)

**Parent** [Home](#home)

**OpenAPI operations** [`listIntegrations`](openapi.yaml#L2462)

**MCP tools pointing to this surface** [`platfolio_list_integrations`](mcp.yaml#L358)

**Integration artwork** [Integration](#integration)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Integration catalog `/integrations` | `/integrations` | [Light](design/mockups/integrations/light.webp) · [Dark](design/mockups/integrations/dark.webp) | [Light](design/mockups/integrations/compact-light.webp) · [Dark](design/mockups/integrations/compact-dark.webp) |

#### integration

[Integration store mockups](design/mockups/README.md#integration-storefront-and-management)

[Reviewed package and hub eligibility draft](design/mockups/README.md#discover-marketplace-integrations)

**Integration** · `/integrations/{integrationId}` · [Sitemap route](sitemap.yaml#L149)

**Placement and access** `both` · `public`

**Workflows** [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection)

**Parent** [Integrations](#integrations)

**OpenAPI operations** [`getIntegration`](openapi.yaml#L2493)

**MCP tools pointing to this surface** [`platfolio_get_integration`](mcp.yaml#L391)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Railway integration `/integrations/railway` | `/integrations/railway` | [Light](design/mockups/integrations/railway/light.webp) · [Dark](design/mockups/integrations/railway/dark.webp) | [Light](design/mockups/integrations/railway/compact-light.webp) · [Dark](design/mockups/integrations/railway/compact-dark.webp) |

**Supporting artwork** [Railway logo for dark theme](design/mockups/assets/railway-logo-dark.webp) · [Railway logo for light theme](design/mockups/assets/railway-logo-light.webp)

#### help

**Help and documentation** · `/docs` · [Sitemap route](sitemap.yaml#L157)

**Placement and access** `both` · `public`

**Workflows** [1.1 Understand the product and choose a path](#11-understand-the-product-and-choose-a-path)

**Parent** [Home](#home)

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Documentation `/docs` | `/docs` | [Light](design/mockups/docs/light.webp) · [Dark](design/mockups/docs/dark.webp) | [Light](design/mockups/docs/compact-light.webp) · [Dark](design/mockups/docs/compact-dark.webp) |

#### help-article

**Documentation** · `/docs/{article}` · [Sitemap route](sitemap.yaml#L158)

**Placement and access** `both` · `public`

**Workflows** [1.1 Understand the product and choose a path](#11-understand-the-product-and-choose-a-path)

**Parent** [Help and documentation](#help)

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Launch private Platfolio guide `/docs/launch-private-platfolio` | `/docs/launch-private-platfolio` | [Light](design/mockups/docs/launch-private-platfolio/light.webp) · [Dark](design/mockups/docs/launch-private-platfolio/dark.webp) | [Light](design/mockups/docs/launch-private-platfolio/compact-light.webp) · [Dark](design/mockups/docs/launch-private-platfolio/compact-dark.webp) |

#### person-profile

**Profile** · `/people/{handle}` · [Sitemap route](sitemap.yaml#L165)

**Placement and access** `both` · `public`

**Workflows** [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Home](#home)

**OpenAPI operations** [`getPublicPerson`](openapi.yaml#L194)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Adrian Webb profile `/people/adrianwebb` | `/people/adrianwebb` | [Light](design/mockups/people/adrianwebb/light.webp) · [Dark](design/mockups/people/adrianwebb/dark.webp) | [Light](design/mockups/people/adrianwebb/compact-light.webp) · [Dark](design/mockups/people/adrianwebb/compact-dark.webp) |

**Supporting artwork** [Person avatar](design/mockups/assets/profile-adrianwebb.webp)

#### team-profile

**Team profile** · `/teams/{teamSlug}` · [Sitemap route](sitemap.yaml#L173)

**Placement and access** `both` · `public`

**Workflows** [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Home](#home)

**OpenAPI operations** [`getPublicTeam`](openapi.yaml#L217)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Fractal Synapse team `/teams/fractalsynapse` | `/teams/fractalsynapse` | [Light](design/mockups/teams/fractalsynapse/light.webp) · [Dark](design/mockups/teams/fractalsynapse/dark.webp) | [Light](design/mockups/teams/fractalsynapse/compact-light.webp) · [Dark](design/mockups/teams/fractalsynapse/compact-dark.webp) |

**Supporting artwork** [Team avatar](design/mockups/assets/profile-fractalsynapse.webp)

#### proposals

**Proposals** · `/proposals` · [Sitemap route](sitemap.yaml#L181)

**Placement and access** `hub` · `public`

**Workflows** [9.3 Subscribe to development, allocate credits, and publish contributor recognition](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Home](#home)

**OpenAPI operations** [`listProposals`](openapi.yaml#L6947)

**MCP tools pointing to this surface** [`platfolio_list_proposals`](mcp.yaml#L1554)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Proposals `/proposals` | `/proposals` | [Light](design/mockups/proposals/light.webp) · [Dark](design/mockups/proposals/dark.webp) | [Light](design/mockups/proposals/compact-light.webp) · [Dark](design/mockups/proposals/compact-dark.webp) |

#### proposal

**Proposal** · `/proposals/{proposalId}` · [Sitemap route](sitemap.yaml#L189)

**Placement and access** `hub` · `public`

**Workflows** [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal) · [9.3 Subscribe to development, allocate credits, and publish contributor recognition](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Proposals](#proposals)

**OpenAPI operations** [`getProposal`](openapi.yaml#L6987) · [`getPersonalCredits`](openapi.yaml#L7012) · [`getPersonalVote`](openapi.yaml#L7080) · [`setPersonalVote`](openapi.yaml#L7111) · [`getTeamCredits`](openapi.yaml#L7044) · [`getTeamVote`](openapi.yaml#L7151) · [`setTeamVote`](openapi.yaml#L7186)

**Related OpenAPI operations** [`receiveProposal`](openapi.yaml#L5865) · [`reserveCredits`](openapi.yaml#L6869) · [`settleCredits`](openapi.yaml#L6905)

**MCP tools pointing to this surface** [`platfolio_get_proposal`](mcp.yaml#L1590)

**Proposal content** [Markdown proposal template](design/mockups/proposals/proposal-template.md)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Guide custom domain setup `/proposals/guided-custom-domains` | `/proposals/guided-custom-domains` | [Light](design/mockups/proposals/guided-custom-domains/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/compact-dark.webp) |
| Proposal total and separate personal and team balances | `/proposals/guided-custom-domains/converted` | [Light](design/mockups/proposals/guided-custom-domains/converted/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/converted/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/converted/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/converted/compact-dark.webp) |
| Public delivery milestone after release | `/proposals/guided-custom-domains/delivered` | [Light](design/mockups/proposals/guided-custom-domains/delivered/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/delivered/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/delivered/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/delivered/compact-dark.webp) |
| Original link opens the surviving proposal with merged allocations | `/proposals/guided-custom-domains/merge-result` | [Light](design/mockups/proposals/guided-custom-domains/merge-result/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/merge-result/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/merge-result/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/merge-result/compact-dark.webp) |
| Public merge result shows the combined totals | `/proposals/guided-custom-domains/merged-public` | [Light](design/mockups/proposals/guided-custom-domains/merged-public/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/merged-public/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/merged-public/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/merged-public/compact-dark.webp) |
| Review one free personal credit | `/proposals/guided-custom-domains/personal-review` | [Light](design/mockups/proposals/guided-custom-domains/personal-review/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/personal-review/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/personal-review/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/personal-review/compact-dark.webp) |
| Personal vote is counted and the team budget is separate | `/proposals/guided-custom-domains/personal-saved` | [Light](design/mockups/proposals/guided-custom-domains/personal-saved/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/personal-saved/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/personal-saved/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/personal-saved/compact-dark.webp) |
| Reallocate credits from another proposal | `/proposals/guided-custom-domains/reallocate` | [Light](design/mockups/proposals/guided-custom-domains/reallocate/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/reallocate/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/reallocate/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/reallocate/compact-dark.webp) |
| Review the two changes and remaining balance together | `/proposals/guided-custom-domains/reallocation-review` | [Light](design/mockups/proposals/guided-custom-domains/reallocation-review/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/reallocation-review/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/reallocation-review/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/reallocation-review/compact-dark.webp) |
| Read back the reallocated team ballot | `/proposals/guided-custom-domains/saved` | [Light](design/mockups/proposals/guided-custom-domains/saved/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/saved/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/saved/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/saved/compact-dark.webp) |
| Refresh an allocation after the ballot changed elsewhere | `/proposals/guided-custom-domains/stale` | [Light](design/mockups/proposals/guided-custom-domains/stale/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/stale/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/stale/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/stale/compact-dark.webp) |
| Review the hub vote | `/proposals/guided-custom-domains/vote-review` | [Light](design/mockups/proposals/guided-custom-domains/vote-review/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/vote-review/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/vote-review/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/vote-review/compact-dark.webp) |
| Hub vote and updated total | `/proposals/guided-custom-domains/vote-saved` | [Light](design/mockups/proposals/guided-custom-domains/vote-saved/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/vote-saved/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/vote-saved/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/vote-saved/compact-dark.webp) |
| Allocate personal or team priority credits | `/proposals/guided-custom-domains/vote` | [Light](design/mockups/proposals/guided-custom-domains/vote/light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/vote/dark.webp) | [Light](design/mockups/proposals/guided-custom-domains/vote/compact-light.webp) · [Dark](design/mockups/proposals/guided-custom-domains/vote/compact-dark.webp) |
| Original proposal with an active vote before merge | `/proposals/keep-dns-verification-status/duplicate-vote` | [Light](design/mockups/proposals/keep-dns-verification-status/duplicate-vote/light.webp) · [Dark](design/mockups/proposals/keep-dns-verification-status/duplicate-vote/dark.webp) | [Light](design/mockups/proposals/keep-dns-verification-status/duplicate-vote/compact-light.webp) · [Dark](design/mockups/proposals/keep-dns-verification-status/duplicate-vote/compact-dark.webp) |

#### contributors

**Contributors** · `/contributors` · [Sitemap route](sitemap.yaml#L208)

**Placement and access** `hub` · `public` · feature `priority_credits`

**Workflows** [9.3 Subscribe to development, allocate credits, and publish contributor recognition](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition)

**Parent** [Home](#home)

**OpenAPI operations** [`listContributors`](openapi.yaml#L7233)

**MCP tools pointing to this surface** [`platfolio_list_contributors`](mcp.yaml#L1619)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Contributors `/contributors` | `/contributors` | [Light](design/mockups/contributors/light.webp) · [Dark](design/mockups/contributors/dark.webp) | [Light](design/mockups/contributors/compact-light.webp) · [Dark](design/mockups/contributors/compact-dark.webp) |

### Sign-in and Keycloak

#### sign-in

**Sign in** · `/sign-in` · [Sitemap route](sitemap.yaml#L217)

**Placement and access** `both` · `authentication_entry`

**Workflows** [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [5.5 Enable optional hub sign-in and link an account](#55-enable-optional-hub-sign-in-and-link-an-account) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

Browser entry that resolves an existing session or opens the current installation’s Keycloak screen directly.

**OpenAPI operations** —

**Related OpenAPI operations** [`createContinuation`](openapi.yaml#L161) · [`getSession`](openapi.yaml#L140)

**MCP tools pointing to this surface** —

**Related surfaces** [Keycloak Sign in](#keycloak-sign-in) · [Keycloak Forgot password](#keycloak-forgot-password) · [Keycloak Create an account](#keycloak-register) · [Complete sign-in](#auth-callback)

#### auth-callback

**Complete sign-in** · `/callback` · [Sitemap route](sitemap.yaml#L226)

**Placement and access** `both` · `verified_handoff`

**Workflows** [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [5.5 Enable optional hub sign-in and link an account](#55-enable-optional-hub-sign-in-and-link-an-account)

Browser continuation handoff. Verify PKCE and the authorized target before resuming. The identity outcome examples show same-session and separate-session paths.

**OpenAPI operations** —

**Related OpenAPI operations** [`createContinuation`](openapi.yaml#L161) · [`getSession`](openapi.yaml#L140)

**MCP tools pointing to this surface** —

**Related surfaces** [Keycloak Account action result](#keycloak-action-result) · [Keycloak Sign-in session expired](#keycloak-session-expired) · [Keycloak Sign-in or email action could not finish](#keycloak-auth-error) · [Your workspaces](#workspace)

#### keycloak-sign-in

[Updated provider mockups](design/mockups/README.md#github-sign-in-for-platfolio)

**Sign in** · `login.ftl` · [Sitemap identity view](sitemap.yaml#L843)

**Placement and access** Keycloak on the active installation’s identity origin · `both`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [5.5 Enable optional hub sign-in and link an account](#55-enable-optional-hub-sign-in-and-link-an-account) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

Show Forgot password. Offer registration on the hub and on spokes with public registration enabled. Offer linked hub sign-in only when the spoke enabled it. Keep local sign-in available.

**Declared states** `standard` · `first_owner_temporary_password` · `invalid_credentials`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Private Keycloak first sign-in | `/realms/platfolio/login-actions/authenticate/first-owner` | [Light](design/mockups/realms/platfolio/login-actions/authenticate/first-owner/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/authenticate/first-owner/dark.webp) | [Light](design/mockups/realms/platfolio/login-actions/authenticate/first-owner/compact-light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/authenticate/first-owner/compact-dark.webp) |
| Invalid sign-in | `/realms/platfolio/login-actions/authenticate/invalid-credentials` | [Light](design/mockups/realms/platfolio/login-actions/authenticate/invalid-credentials/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/authenticate/invalid-credentials/dark.webp) | — |
| Hub sign-in | `/realms/platfolio/protocol/openid-connect/auth/hub` | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/light.webp) · [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/dark.webp) | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/compact-light.webp) · [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/hub/compact-dark.webp) |
| Private spoke sign-in | `/realms/platfolio/protocol/openid-connect/auth/spoke` | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/light.webp) · [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/dark.webp) | — |
| Private spoke with optional hub sign-in | `/realms/platfolio/protocol/openid-connect/auth/spoke/linked-hub-option` | [Light](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/linked-hub-option/light.webp) · [Dark](design/mockups/realms/platfolio/protocol/openid-connect/auth/spoke/linked-hub-option/dark.webp) | — |

#### keycloak-register

**Create an account** · `register.ftl` · [Sitemap identity view](sitemap.yaml#L850)

**Placement and access** Keycloak on the active installation’s identity origin · `both` · Hub by default. Spoke only when public registration is enabled.

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access)

Explain email verification and preserve the intended task. An invitation still requires acceptance after registration.

**Declared states** `form` · `validation_error`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Create an account | `/realms/platfolio/login-actions/registration` | [Light](design/mockups/realms/platfolio/login-actions/registration/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/registration/dark.webp) | [Light](design/mockups/realms/platfolio/login-actions/registration/compact-light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/registration/compact-dark.webp) |

#### keycloak-verify-email

**Verify your email** · `login-verify-email.ftl` · [Sitemap identity view](sitemap.yaml#L858)

**Placement and access** Keycloak on the active installation’s identity origin · `both` · When the realm requires email verification.

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access)

Explain that the email link confirms the address and how to request a fresh message.

**Declared states** `check_inbox` · `resend_available`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Verify your email | `/realms/platfolio/login-actions/required-action/verify-email` | [Light](design/mockups/realms/platfolio/login-actions/required-action/verify-email/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/required-action/verify-email/dark.webp) | — |

#### keycloak-forgot-password

**Forgot password** · `login-reset-password.ftl` · [Sitemap identity view](sitemap.yaml#L865)

**Placement and access** Keycloak on the active installation’s identity origin · `both`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness)

Request a recovery link through the installation’s configured mail relay.

**Declared states** `form` · `validation_error`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Forgot password | `/realms/platfolio/login-actions/reset-credentials` | [Light](design/mockups/realms/platfolio/login-actions/reset-credentials/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/reset-credentials/dark.webp) | [Light](design/mockups/realms/platfolio/login-actions/reset-credentials/compact-light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/reset-credentials/compact-dark.webp) |
| Private recovery unavailable | `/realms/platfolio/login-actions/reset-credentials/spoke-mail-unavailable` | [Light](design/mockups/realms/platfolio/login-actions/reset-credentials/spoke-mail-unavailable/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/reset-credentials/spoke-mail-unavailable/dark.webp) | — |

#### keycloak-update-password

**Choose a new password** · `login-update-password.ftl` · [Sitemap identity view](sitemap.yaml#L871)

**Placement and access** Keycloak on the active installation’s identity origin · `both`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness)

Reuse the same form for recovery and first sign-in. The spoke owner continues to the remaining private workspace setup steps after changing the temporary password.

**Declared states** `recovery_link` · `first_owner_required_change` · `validation_error`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Choose a new password from the recovery link | `/realms/platfolio/login-actions/required-action/update-password` | [Light](design/mockups/realms/platfolio/login-actions/required-action/update-password/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/required-action/update-password/dark.webp) | — |
| Required first password change | `/realms/platfolio/login-actions/required-action/update-password/first-owner` | [Light](design/mockups/realms/platfolio/login-actions/required-action/update-password/first-owner/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/required-action/update-password/first-owner/dark.webp) | [Light](design/mockups/realms/platfolio/login-actions/required-action/update-password/first-owner/compact-light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/required-action/update-password/first-owner/compact-dark.webp) |

#### keycloak-action-result

**Account action result** · `info.ftl` · [Sitemap identity view](sitemap.yaml#L878)

**Placement and access** Keycloak on the active installation’s identity origin · `both`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access)

Use a neutral reset-request confirmation. Show verified or updated outcomes when confirmed. If verification opened in a separate browser session, offer a direct sign-in that resumes the task.

**Declared states** `reset_requested` · `email_verified` · `password_updated`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Email verified · same session | `/realms/platfolio/login-actions/action-token/email-verified` | [Light](design/mockups/realms/platfolio/login-actions/action-token/email-verified/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/action-token/email-verified/dark.webp) | — |
| Email verified · different session | `/realms/platfolio/login-actions/action-token/email-verified/sign-in-required` | [Light](design/mockups/realms/platfolio/login-actions/action-token/email-verified/sign-in-required/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/action-token/email-verified/sign-in-required/dark.webp) | — |
| Password updated | `/realms/platfolio/login-actions/required-action/password-updated` | [Light](design/mockups/realms/platfolio/login-actions/required-action/password-updated/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/required-action/password-updated/dark.webp) | — |
| Check your email after requesting a reset | `/realms/platfolio/login-actions/reset-credentials/check-your-email` | [Light](design/mockups/realms/platfolio/login-actions/reset-credentials/check-your-email/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/reset-credentials/check-your-email/dark.webp) | — |

#### keycloak-session-expired

**Sign-in session expired** · `login-page-expired.ftl` · [Sitemap identity view](sitemap.yaml#L885)

**Placement and access** Keycloak on the active installation’s identity origin · `both`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access)

Restart sign-in directly and recover the original destination when its continuation is valid.

**Declared states** `expired_login`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Sign-in session expired | `/realms/platfolio/login-actions/authenticate/session-expired` | [Light](design/mockups/realms/platfolio/login-actions/authenticate/session-expired/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/authenticate/session-expired/dark.webp) | — |

#### keycloak-auth-error

**Sign-in or email action could not finish** · `error.ftl` · [Sitemap identity view](sitemap.yaml#L891)

**Placement and access** Keycloak on the active installation’s identity origin · `both`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness)

Explain the next valid step, such as requesting a fresh link or returning to the intended installation. Keep credentials and token details out of the message.

**Declared states** `invalid_email_link` · `expired_email_link` · `authorization_failed`

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Expired reset link | `/realms/platfolio/login-actions/action-token/expired-link` | [Light](design/mockups/realms/platfolio/login-actions/action-token/expired-link/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/action-token/expired-link/dark.webp) | — |
| Sign-in could not finish | `/realms/platfolio/login-actions/authenticate/authorization-error` | [Light](design/mockups/realms/platfolio/login-actions/authenticate/authorization-error/light.webp) · [Dark](design/mockups/realms/platfolio/login-actions/authenticate/authorization-error/dark.webp) | — |

### Dashboard and account

#### workspace

**Your workspaces** · `/dashboard` · [Sitemap route](sitemap.yaml#L235)

**Placement and access** `both` · `signed_in`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations)

**Parent** [Home](#home)

**OpenAPI operations** [`getSession`](openapi.yaml#L140) · [`listTeams`](openapi.yaml#L731) · [`listInvitations`](openapi.yaml#L1185) · [`listNotifications`](openapi.yaml#L1308) · [`getApp`](openapi.yaml#L3035) · [`getEnvironment`](openapi.yaml#L3192)

**MCP tools pointing to this surface** [`platfolio_get_installation`](mcp.yaml#L110) · [`platfolio_list_teams`](mcp.yaml#L137) · [`platfolio_search`](mcp.yaml#L195)

**Related surfaces** [Search or go to](#global-search) · [Team overview](#team) · [App environment](#environment). The spoke dashboard gets its workspace name from [`getInstallation`](openapi.yaml#L122). Recently opened uses the browser session and rechecks access before displaying a shortcut.

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Returning to the hub | `/dashboard` | [Light](design/mockups/dashboard/light.webp) · [Dark](design/mockups/dashboard/dark.webp) | [Light](design/mockups/dashboard/compact-light.webp) · [Dark](design/mockups/dashboard/compact-dark.webp) |
| First sign-in without a team or invitation | `/dashboard/first-sign-in` | [Light](design/mockups/dashboard/first-sign-in/light.webp) · [Dark](design/mockups/dashboard/first-sign-in/dark.webp) | [Light](design/mockups/dashboard/first-sign-in/compact-light.webp) · [Dark](design/mockups/dashboard/first-sign-in/compact-dark.webp) |
| First sign-in with a pending invitation | `/dashboard/invited` | [Light](design/mockups/dashboard/invited/light.webp) · [Dark](design/mockups/dashboard/invited/dark.webp) | [Light](design/mockups/dashboard/invited/compact-light.webp) · [Dark](design/mockups/dashboard/invited/compact-dark.webp) |
| Returning to a private workspace | `/dashboard/private-workspace` | [Light](design/mockups/dashboard/private-workspace/light.webp) · [Dark](design/mockups/dashboard/private-workspace/dark.webp) | [Light](design/mockups/dashboard/private-workspace/compact-light.webp) · [Dark](design/mockups/dashboard/private-workspace/compact-dark.webp) |
| Workspace navigation open | `/dashboard/workspace-switcher` | [Light](design/mockups/dashboard/workspace-switcher/light.webp) · [Dark](design/mockups/dashboard/workspace-switcher/dark.webp) | [Light](design/mockups/dashboard/workspace-switcher/compact-light.webp) · [Dark](design/mockups/dashboard/workspace-switcher/compact-dark.webp) |

#### new-team

**Create team** · `/dashboard/create-team` · [Sitemap route](sitemap.yaml#L243)

**Placement and access** `both` · `signed_in`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams)

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`createTeam`](openapi.yaml#L754)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Create team `/dashboard/create-team` | `/dashboard/create-team` | [Light](design/mockups/dashboard/create-team/light.webp) · [Dark](design/mockups/dashboard/create-team/dark.webp) | [Light](design/mockups/dashboard/create-team/compact-light.webp) · [Dark](design/mockups/dashboard/create-team/compact-dark.webp) |

#### invitations

**Invitations** · `/dashboard/invitations` · [Sitemap route](sitemap.yaml#L250)

**Placement and access** `both` · `signed_in`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`listInvitations`](openapi.yaml#L1185) · [`acceptInvitation`](openapi.yaml#L1209)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Incoming invitations | `/dashboard/invitations` | [Light](design/mockups/dashboard/invitations/light.webp) · [Dark](design/mockups/dashboard/invitations/dark.webp) | [Light](design/mockups/dashboard/invitations/compact-light.webp) · [Dark](design/mockups/dashboard/invitations/compact-dark.webp) |
| Review an invitation with a saved app destination | `/dashboard/invitations/continue-to-app` | [Light](design/mockups/dashboard/invitations/continue-to-app/light.webp) · [Dark](design/mockups/dashboard/invitations/continue-to-app/dark.webp) | [Light](design/mockups/dashboard/invitations/continue-to-app/compact-light.webp) · [Dark](design/mockups/dashboard/invitations/continue-to-app/compact-dark.webp) |
| No pending invitations | `/dashboard/invitations/empty` | [Light](design/mockups/dashboard/invitations/empty/light.webp) · [Dark](design/mockups/dashboard/invitations/empty/dark.webp) | [Light](design/mockups/dashboard/invitations/empty/compact-light.webp) · [Dark](design/mockups/dashboard/invitations/empty/compact-dark.webp) |
| Expired invitation for the verified recipient | `/dashboard/invitations/expired` | [Light](design/mockups/dashboard/invitations/expired/light.webp) · [Dark](design/mockups/dashboard/invitations/expired/dark.webp) | [Light](design/mockups/dashboard/invitations/expired/compact-light.webp) · [Dark](design/mockups/dashboard/invitations/expired/compact-dark.webp) |
| Review invitation `/dashboard/invitations?invitationId=…` | `/dashboard/invitations/review` | [Light](design/mockups/dashboard/invitations/review/light.webp) · [Dark](design/mockups/dashboard/invitations/review/dark.webp) | [Light](design/mockups/dashboard/invitations/review/compact-light.webp) · [Dark](design/mockups/dashboard/invitations/review/compact-dark.webp) |
| Invitation unavailable in this session | `/dashboard/invitations/unavailable` | [Light](design/mockups/dashboard/invitations/unavailable/light.webp) · [Dark](design/mockups/dashboard/invitations/unavailable/dark.webp) | [Light](design/mockups/dashboard/invitations/unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/invitations/unavailable/compact-dark.webp) |

#### notifications

**Notifications** · `/dashboard/notifications` · [Sitemap route](sitemap.yaml#L258)

**Placement and access** `both` · `signed_in`

**Workflows** [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [9.3 Subscribe to development, allocate credits, and publish contributor recognition](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`listNotifications`](openapi.yaml#L1308) · [`markNotification`](openapi.yaml#L1341)

**Rules** [Notification preferences](#account-notifications)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Caught up on unread items | `/dashboard/notifications/caught-up` | [Light](design/mockups/dashboard/notifications/caught-up/light.webp) · [Dark](design/mockups/dashboard/notifications/caught-up/dark.webp) | [Light](design/mockups/dashboard/notifications/caught-up/compact-light.webp) · [Dark](design/mockups/dashboard/notifications/caught-up/compact-dark.webp) |
| Spoke inbox `/dashboard/notifications` | `/dashboard/notifications` | [Light](design/mockups/dashboard/notifications/light.webp) · [Dark](design/mockups/dashboard/notifications/dark.webp) | [Light](design/mockups/dashboard/notifications/compact-light.webp) · [Dark](design/mockups/dashboard/notifications/compact-dark.webp) |
| Hub inbox | `/dashboard/notifications/hub` | [Light](design/mockups/dashboard/notifications/hub/light.webp) · [Dark](design/mockups/dashboard/notifications/hub/dark.webp) | [Light](design/mockups/dashboard/notifications/hub/compact-light.webp) · [Dark](design/mockups/dashboard/notifications/hub/compact-dark.webp) |
| Unread marketplace updates | `/dashboard/notifications/unread-marketplace` | [Light](design/mockups/dashboard/notifications/unread-marketplace/light.webp) · [Dark](design/mockups/dashboard/notifications/unread-marketplace/dark.webp) | [Light](design/mockups/dashboard/notifications/unread-marketplace/compact-light.webp) · [Dark](design/mockups/dashboard/notifications/unread-marketplace/compact-dark.webp) |

#### account

**Profile** · `/dashboard/account` · [Sitemap route](sitemap.yaml#L267)

**Placement and access** `both` · `signed_in`

**Workflows** [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`getProfile`](openapi.yaml#L428) · [`updateProfile`](openapi.yaml#L453) · [`uploadAvatar`](openapi.yaml#L487) · [`listPlatformFollows`](openapi.yaml#L1375)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Profile `/dashboard/account` | `/dashboard/account` | [Light](design/mockups/dashboard/account/light.webp) · [Dark](design/mockups/dashboard/account/dark.webp) | [Light](design/mockups/dashboard/account/compact-light.webp) · [Dark](design/mockups/dashboard/account/compact-dark.webp) |

#### account-emails

**Emails** · `/dashboard/account/emails` · [Sitemap route](sitemap.yaml#L274)

**Placement and access** `both` · `signed_in`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Account profile](#account)

**OpenAPI operations** [`listEmails`](openapi.yaml#L524) · [`addEmail`](openapi.yaml#L547) · [`removeEmail`](openapi.yaml#L577) · [`sendEmailVerification`](openapi.yaml#L602) · [`confirmEmailVerification`](openapi.yaml#L634) · [`setPrimaryEmail`](openapi.yaml#L671)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Emails `/dashboard/account/emails` | `/dashboard/account/emails` | [Light](design/mockups/dashboard/account/emails/light.webp) · [Dark](design/mockups/dashboard/account/emails/dark.webp) | [Light](design/mockups/dashboard/account/emails/compact-light.webp) · [Dark](design/mockups/dashboard/account/emails/compact-dark.webp) |
| Confirm a new primary email | `/dashboard/account/emails/confirm-primary` | [Light](design/mockups/dashboard/account/emails/confirm-primary/light.webp) · [Dark](design/mockups/dashboard/account/emails/confirm-primary/dark.webp) | [Light](design/mockups/dashboard/account/emails/confirm-primary/compact-light.webp) · [Dark](design/mockups/dashboard/account/emails/confirm-primary/compact-dark.webp) |
| Return from an email verification link | `/dashboard/account/emails/verified` | [Light](design/mockups/dashboard/account/emails/verified/light.webp) · [Dark](design/mockups/dashboard/account/emails/verified/dark.webp) | [Light](design/mockups/dashboard/account/emails/verified/compact-light.webp) · [Dark](design/mockups/dashboard/account/emails/verified/compact-dark.webp) |

#### account-password

**Password** · `/dashboard/account/password` · [Sitemap route](sitemap.yaml#L281)

**Placement and access** `both` · `signed_in`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Account profile](#account)

**OpenAPI operations** [`sendPasswordReset`](openapi.yaml#L703)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Password `/dashboard/account/password` | `/dashboard/account/password` | [Light](design/mockups/dashboard/account/password/light.webp) · [Dark](design/mockups/dashboard/account/password/dark.webp) | [Light](design/mockups/dashboard/account/password/compact-light.webp) · [Dark](design/mockups/dashboard/account/password/compact-dark.webp) |
| Password reset without a verified primary email | `/dashboard/account/password/no-verified-primary` | [Light](design/mockups/dashboard/account/password/no-verified-primary/light.webp) · [Dark](design/mockups/dashboard/account/password/no-verified-primary/dark.webp) | [Light](design/mockups/dashboard/account/password/no-verified-primary/compact-light.webp) · [Dark](design/mockups/dashboard/account/password/no-verified-primary/compact-dark.webp) |
| Password reset when the spoke relay is unavailable | `/dashboard/account/password/relay-unavailable` | [Light](design/mockups/dashboard/account/password/relay-unavailable/light.webp) · [Dark](design/mockups/dashboard/account/password/relay-unavailable/dark.webp) | [Light](design/mockups/dashboard/account/password/relay-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/account/password/relay-unavailable/compact-dark.webp) |
| Password reset requested | `/dashboard/account/password/reset-requested` | [Light](design/mockups/dashboard/account/password/reset-requested/light.webp) · [Dark](design/mockups/dashboard/account/password/reset-requested/dark.webp) | [Light](design/mockups/dashboard/account/password/reset-requested/compact-light.webp) · [Dark](design/mockups/dashboard/account/password/reset-requested/compact-dark.webp) |

#### account-sign-in

**Sign-in methods** · `/dashboard/account/sign-in-methods` · [Sitemap route](sitemap.yaml#L288)

**Placement and access** `both` · `signed_in`

**Workflows** [4.6 Manage people and account settings](#46-manage-people-and-account-settings) · [5.5 Enable optional hub sign-in and link an account](#55-enable-optional-hub-sign-in-and-link-an-account)

**Parent** [Account profile](#account)

**OpenAPI operations** —

**spoke operations** [`getFederation`](openapi.yaml#L2325) · [`beginHubLink`](openapi.yaml#L2393) · [`confirmHubLink`](openapi.yaml#L9085) · [`unlinkHubAccount`](openapi.yaml#L2431)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Sign-in methods `/dashboard/account/sign-in-methods` | `/dashboard/account/sign-in-methods` | [Light](design/mockups/dashboard/account/sign-in-methods/light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/dark.webp) | [Light](design/mockups/dashboard/account/sign-in-methods/compact-light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/compact-dark.webp) |
| Confirm unlinking a hub account | `/dashboard/account/sign-in-methods/spoke-confirm-unlink` | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-confirm-unlink/light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-confirm-unlink/dark.webp) | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-confirm-unlink/compact-light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-confirm-unlink/compact-dark.webp) |
| Spoke with hub sign-in disabled | `/dashboard/account/sign-in-methods/spoke-disabled` | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-disabled/light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-disabled/dark.webp) | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-disabled/compact-light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-disabled/compact-dark.webp) |
| Spoke with a linked hub account | `/dashboard/account/sign-in-methods/spoke-linked` | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-linked/light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-linked/dark.webp) | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-linked/compact-light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-linked/compact-dark.webp) |
| Spoke with hub sign-in enabled, before linking | `/dashboard/account/sign-in-methods/spoke-unlinked` | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-unlinked/light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-unlinked/dark.webp) | [Light](design/mockups/dashboard/account/sign-in-methods/spoke-unlinked/compact-light.webp) · [Dark](design/mockups/dashboard/account/sign-in-methods/spoke-unlinked/compact-dark.webp) |

#### account-notifications

**Notification preferences** · `/dashboard/account/notifications` · [Sitemap route](sitemap.yaml#L298)

**Placement and access** `both` · `signed_in`

**Workflows** [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

This page edits preferences. The draft also lists rule-level operations from the inbox. Review whether the preferences route should declare those operations explicitly.

**Parent** [Account profile](#account)

**OpenAPI operations** [`getNotificationPreferences`](openapi.yaml#L1456) · [`setNotificationPreferences`](openapi.yaml#L1481) · [`listNotificationRules`](openapi.yaml#L1513) · [`getNotificationRule`](openapi.yaml#L1575) · [`createNotificationRule`](openapi.yaml#L1536) · [`updateNotificationRule`](openapi.yaml#L1605) · [`removeNotificationRule`](openapi.yaml#L1643) · [`listEmails`](openapi.yaml#L524) · [`listPlatformFollows`](openapi.yaml#L1375)

**MCP tools pointing to this surface** —

**Related surfaces** [Notifications](#notifications) · [Emails](#account-emails)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Add an outage rule | `/dashboard/account/notifications/add-rule` | [Light](design/mockups/dashboard/account/notifications/add-rule/light.webp) · [Dark](design/mockups/dashboard/account/notifications/add-rule/dark.webp) | [Light](design/mockups/dashboard/account/notifications/add-rule/compact-light.webp) · [Dark](design/mockups/dashboard/account/notifications/add-rule/compact-dark.webp) |
| Notification preferences `/dashboard/account/notifications` | `/dashboard/account/notifications` | [Light](design/mockups/dashboard/account/notifications/light.webp) · [Dark](design/mockups/dashboard/account/notifications/dark.webp) | [Light](design/mockups/dashboard/account/notifications/compact-light.webp) · [Dark](design/mockups/dashboard/account/notifications/compact-dark.webp) |
| Edit a release digest rule | `/dashboard/account/notifications/edit-follow-rule` | [Light](design/mockups/dashboard/account/notifications/edit-follow-rule/light.webp) · [Dark](design/mockups/dashboard/account/notifications/edit-follow-rule/dark.webp) | [Light](design/mockups/dashboard/account/notifications/edit-follow-rule/compact-light.webp) · [Dark](design/mockups/dashboard/account/notifications/edit-follow-rule/compact-dark.webp) |
| Hub notification rules | `/dashboard/account/notifications/hub` | [Light](design/mockups/dashboard/account/notifications/hub/light.webp) · [Dark](design/mockups/dashboard/account/notifications/hub/dark.webp) | [Light](design/mockups/dashboard/account/notifications/hub/compact-light.webp) · [Dark](design/mockups/dashboard/account/notifications/hub/compact-dark.webp) |
| Notification preference when the spoke relay is unavailable | `/dashboard/account/notifications/relay-unavailable` | [Light](design/mockups/dashboard/account/notifications/relay-unavailable/light.webp) · [Dark](design/mockups/dashboard/account/notifications/relay-unavailable/dark.webp) | [Light](design/mockups/dashboard/account/notifications/relay-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/account/notifications/relay-unavailable/compact-dark.webp) |

### Setup and administration

#### owner-setup

**Finish private workspace setup** · `/dashboard/setup` · [Sitemap route](sitemap.yaml#L310)

**Placement and access** `spoke` · `local_owner`

**Workflows** [1.3 Register, sign in, or recover access](#13-register-sign-in-or-recover-access) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [6.2 Use the included registry or connect an existing one](#62-use-the-included-registry-or-connect-an-existing-one) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`getSetup`](openapi.yaml#L2018) · [`setSetupChoice`](openapi.yaml#L2038) · [`verifyMail`](openapi.yaml#L2096) · [`getMail`](openapi.yaml#L2071) · [`getVault`](openapi.yaml#L2132) · [`runVaultRecovery`](openapi.yaml#L2153) · [`downloadVaultRecovery`](openapi.yaml#L2189) · [`enrollMarketplace`](openapi.yaml#L2244) · [`provisionIncludedRegistry`](openapi.yaml#L2765) · [`attachExistingRegistry`](openapi.yaml#L2798)

**Related OpenAPI operations** [`redeemEnrollment`](openapi.yaml#L5775)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Verify and save SMTP | `/dashboard/setup` | [Light](design/mockups/dashboard/setup/light.webp) · [Dark](design/mockups/dashboard/setup/dark.webp) | [Light](design/mockups/dashboard/setup/compact-light.webp) · [Dark](design/mockups/dashboard/setup/compact-dark.webp) |
| Resume marketplace enrollment from setup | `/dashboard/setup/marketplace-blocked` | [Light](design/mockups/dashboard/setup/marketplace-blocked/light.webp) · [Dark](design/mockups/dashboard/setup/marketplace-blocked/dark.webp) | [Light](design/mockups/dashboard/setup/marketplace-blocked/compact-light.webp) · [Dark](design/mockups/dashboard/setup/marketplace-blocked/compact-dark.webp) |
| Return to completed setup after marketplace enrollment | `/dashboard/setup/marketplace-connected` | [Light](design/mockups/dashboard/setup/marketplace-connected/light.webp) · [Dark](design/mockups/dashboard/setup/marketplace-connected/dark.webp) | [Light](design/mockups/dashboard/setup/marketplace-connected/compact-light.webp) · [Dark](design/mockups/dashboard/setup/marketplace-connected/compact-dark.webp) |
| Setup complete | `/dashboard/setup/ready` | [Light](design/mockups/dashboard/setup/ready/light.webp) · [Dark](design/mockups/dashboard/setup/ready/dark.webp) | [Light](design/mockups/dashboard/setup/ready/compact-light.webp) · [Dark](design/mockups/dashboard/setup/ready/compact-dark.webp) |
| Save the vault recovery file | `/dashboard/setup/recovery-file` | [Light](design/mockups/dashboard/setup/recovery-file/light.webp) · [Dark](design/mockups/dashboard/setup/recovery-file/dark.webp) | [Light](design/mockups/dashboard/setup/recovery-file/compact-light.webp) · [Dark](design/mockups/dashboard/setup/recovery-file/compact-dark.webp) |
| Prepare secret storage | `/dashboard/setup/secret-storage` | [Light](design/mockups/dashboard/setup/secret-storage/light.webp) · [Dark](design/mockups/dashboard/setup/secret-storage/dark.webp) | [Light](design/mockups/dashboard/setup/secret-storage/compact-light.webp) · [Dark](design/mockups/dashboard/setup/secret-storage/compact-dark.webp) |
| Choose marketplace and registry services | `/dashboard/setup/workspace-services` | [Light](design/mockups/dashboard/setup/workspace-services/light.webp) · [Dark](design/mockups/dashboard/setup/workspace-services/dark.webp) | [Light](design/mockups/dashboard/setup/workspace-services/compact-light.webp) · [Dark](design/mockups/dashboard/setup/workspace-services/compact-dark.webp) |

#### installation-admin

[Updated provider mockups](design/mockups/README.md#github-sign-in-for-platfolio)

[Integration store mockups](design/mockups/README.md#integration-publisher-and-reviewer-journeys)

[Updated provider mockups](design/mockups/README.md#github-sign-in-for-platfolio)

[Integration store mockups](design/mockups/README.md#integration-publisher-and-reviewer-journeys)

[Integration release review draft](design/mockups/README.md#publish-an-integration-for-review)

**Administration** · `/dashboard/administration` · [Sitemap route](sitemap.yaml#L337)

**Placement and access** `both` · `local_owner`

**Workflows** [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [5.5 Enable optional hub sign-in and link an account](#55-enable-optional-hub-sign-in-and-link-an-account) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`getMail`](openapi.yaml#L2071) · [`verifyMail`](openapi.yaml#L2096)

**spoke operations** [`getVault`](openapi.yaml#L2132) · [`getFederation`](openapi.yaml#L2325) · [`setFederation`](openapi.yaml#L2351)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Required identity binding blocks removal preparation | `/dashboard/administration/apps-block-removal` | [Light](design/mockups/dashboard/administration/apps-block-removal/light.webp) · [Dark](design/mockups/dashboard/administration/apps-block-removal/dark.webp) | [Light](design/mockups/dashboard/administration/apps-block-removal/compact-light.webp) · [Dark](design/mockups/dashboard/administration/apps-block-removal/compact-dark.webp) |
| Private workspace administration | `/dashboard/administration` | [Light](design/mockups/dashboard/administration/light.webp) · [Dark](design/mockups/dashboard/administration/dark.webp) | [Light](design/mockups/dashboard/administration/compact-light.webp) · [Dark](design/mockups/dashboard/administration/compact-dark.webp) |
| Hub administration | `/dashboard/administration/hub` | [Light](design/mockups/dashboard/administration/hub/light.webp) · [Dark](design/mockups/dashboard/administration/hub/dark.webp) | [Light](design/mockups/dashboard/administration/hub/compact-light.webp) · [Dark](design/mockups/dashboard/administration/hub/compact-dark.webp) |
| Hub SMTP status | `/dashboard/administration/hub/mail` | [Light](design/mockups/dashboard/administration/hub/mail/light.webp) · [Dark](design/mockups/dashboard/administration/hub/mail/dark.webp) | [Light](design/mockups/dashboard/administration/hub/mail/compact-light.webp) · [Dark](design/mockups/dashboard/administration/hub/mail/compact-dark.webp) |
| Hub registration failed and local sign-in available | `/dashboard/administration/identity-failed` | [Light](design/mockups/dashboard/administration/identity-failed/light.webp) · [Dark](design/mockups/dashboard/administration/identity-failed/dark.webp) | [Light](design/mockups/dashboard/administration/identity-failed/compact-light.webp) · [Dark](design/mockups/dashboard/administration/identity-failed/compact-dark.webp) |
| Verified hub sign-in option | `/dashboard/administration/identity-ready` | [Light](design/mockups/dashboard/administration/identity-ready/light.webp) · [Dark](design/mockups/dashboard/administration/identity-ready/dark.webp) | [Light](design/mockups/dashboard/administration/identity-ready/compact-light.webp) · [Dark](design/mockups/dashboard/administration/identity-ready/compact-dark.webp) |
| Local sign-in and opt-in hub sign-in | `/dashboard/administration/identity` | [Light](design/mockups/dashboard/administration/identity/light.webp) · [Dark](design/mockups/dashboard/administration/identity/dark.webp) | [Light](design/mockups/dashboard/administration/identity/compact-light.webp) · [Dark](design/mockups/dashboard/administration/identity/compact-dark.webp) |
| Replace private relay settings | `/dashboard/administration/mail-edit` | [Light](design/mockups/dashboard/administration/mail-edit/light.webp) · [Dark](design/mockups/dashboard/administration/mail-edit/dark.webp) | [Light](design/mockups/dashboard/administration/mail-edit/compact-light.webp) · [Dark](design/mockups/dashboard/administration/mail-edit/compact-dark.webp) |
| Replacement relay verified and saved | `/dashboard/administration/mail-saved` | [Light](design/mockups/dashboard/administration/mail-saved/light.webp) · [Dark](design/mockups/dashboard/administration/mail-saved/dark.webp) | [Light](design/mockups/dashboard/administration/mail-saved/compact-light.webp) · [Dark](design/mockups/dashboard/administration/mail-saved/compact-dark.webp) |
| Existing relay unreachable | `/dashboard/administration/mail-unavailable` | [Light](design/mockups/dashboard/administration/mail-unavailable/light.webp) · [Dark](design/mockups/dashboard/administration/mail-unavailable/dark.webp) | [Light](design/mockups/dashboard/administration/mail-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/administration/mail-unavailable/compact-dark.webp) |
| Private SMTP status and settings | `/dashboard/administration/mail` | [Light](design/mockups/dashboard/administration/mail/light.webp) · [Dark](design/mockups/dashboard/administration/mail/dark.webp) | [Light](design/mockups/dashboard/administration/mail/compact-light.webp) · [Dark](design/mockups/dashboard/administration/mail/compact-dark.webp) |
| Administration entry in the global menu | `/dashboard/administration/menu` | [Light](design/mockups/dashboard/administration/menu/light.webp) · [Dark](design/mockups/dashboard/administration/menu/dark.webp) | [Light](design/mockups/dashboard/administration/menu/compact-light.webp) · [Dark](design/mockups/dashboard/administration/menu/compact-dark.webp) |
| Review separately hosted apps and external backup | `/dashboard/administration/prepare-workspace-removal` | [Light](design/mockups/dashboard/administration/prepare-workspace-removal/light.webp) · [Dark](design/mockups/dashboard/administration/prepare-workspace-removal/dark.webp) | [Light](design/mockups/dashboard/administration/prepare-workspace-removal/compact-light.webp) · [Dark](design/mockups/dashboard/administration/prepare-workspace-removal/compact-dark.webp) |
| Manual vault seal requires recovery | `/dashboard/administration/vault-manual` | [Light](design/mockups/dashboard/administration/vault-manual/light.webp) · [Dark](design/mockups/dashboard/administration/vault-manual/dark.webp) | [Light](design/mockups/dashboard/administration/vault-manual/compact-light.webp) · [Dark](design/mockups/dashboard/administration/vault-manual/compact-dark.webp) |
| Vault and worker access verified | `/dashboard/administration/vault-ready` | [Light](design/mockups/dashboard/administration/vault-ready/light.webp) · [Dark](design/mockups/dashboard/administration/vault-ready/dark.webp) | [Light](design/mockups/dashboard/administration/vault-ready/compact-light.webp) · [Dark](design/mockups/dashboard/administration/vault-ready/compact-dark.webp) |
| Find the original seal material | `/dashboard/administration/vault-seal-help` | [Light](design/mockups/dashboard/administration/vault-seal-help/light.webp) · [Dark](design/mockups/dashboard/administration/vault-seal-help/dark.webp) | [Light](design/mockups/dashboard/administration/vault-seal-help/compact-light.webp) · [Dark](design/mockups/dashboard/administration/vault-seal-help/compact-dark.webp) |
| Auto-unseal blocked by missing key | `/dashboard/administration/vault-sealed` | [Light](design/mockups/dashboard/administration/vault-sealed/light.webp) · [Dark](design/mockups/dashboard/administration/vault-sealed/dark.webp) | [Light](design/mockups/dashboard/administration/vault-sealed/compact-light.webp) · [Dark](design/mockups/dashboard/administration/vault-sealed/compact-dark.webp) |
| Select the owner vault recovery file | `/dashboard/administration/vault-unlock` | [Light](design/mockups/dashboard/administration/vault-unlock/light.webp) · [Dark](design/mockups/dashboard/administration/vault-unlock/dark.webp) | [Light](design/mockups/dashboard/administration/vault-unlock/compact-light.webp) · [Dark](design/mockups/dashboard/administration/vault-unlock/compact-dark.webp) |
| Private OpenBao readiness | `/dashboard/administration/vault` | [Light](design/mockups/dashboard/administration/vault/light.webp) · [Dark](design/mockups/dashboard/administration/vault/dark.webp) | [Light](design/mockups/dashboard/administration/vault/compact-light.webp) · [Dark](design/mockups/dashboard/administration/vault/compact-dark.webp) |
| Local sign-in, vault, and existing app pins | `/dashboard/administration/verify-workspace-update` | [Light](design/mockups/dashboard/administration/verify-workspace-update/light.webp) · [Dark](design/mockups/dashboard/administration/verify-workspace-update/dark.webp) | [Light](design/mockups/dashboard/administration/verify-workspace-update/compact-light.webp) · [Dark](design/mockups/dashboard/administration/verify-workspace-update/compact-dark.webp) |

##### Draft · Workspace update availability

Proposed states for `/dashboard/administration`. [Workspace update workflow](#26-update-the-spoke-itself)

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Update available | [Light](design/mockups/dashboard/administration/workspace-updates/available/light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/available/dark.webp) | [Light](design/mockups/dashboard/administration/workspace-updates/available/compact-light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/available/compact-dark.webp) |
| Up to date | [Light](design/mockups/dashboard/administration/workspace-updates/up-to-date/light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/up-to-date/dark.webp) | [Light](design/mockups/dashboard/administration/workspace-updates/up-to-date/compact-light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/up-to-date/compact-dark.webp) |
| Hub unavailable | [Light](design/mockups/dashboard/administration/workspace-updates/hub-unavailable/light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/hub-unavailable/dark.webp) | [Light](design/mockups/dashboard/administration/workspace-updates/hub-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/hub-unavailable/compact-dark.webp) |
| Hub update connection required | [Light](design/mockups/dashboard/administration/workspace-updates/binding-required/light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/binding-required/dark.webp) | [Light](design/mockups/dashboard/administration/workspace-updates/binding-required/compact-light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/binding-required/compact-dark.webp) |
| Deployment control unverified | [Light](design/mockups/dashboard/administration/workspace-updates/unverified/light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/unverified/dark.webp) | [Light](design/mockups/dashboard/administration/workspace-updates/unverified/compact-light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/unverified/compact-dark.webp) |
| Repository CI in control | [Light](design/mockups/dashboard/administration/workspace-updates/repository-ci/light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/repository-ci/dark.webp) | [Light](design/mockups/dashboard/administration/workspace-updates/repository-ci/compact-light.webp) · [Dark](design/mockups/dashboard/administration/workspace-updates/repository-ci/compact-dark.webp) |


#### installation-recovery

**Private workspace recovery** · `/dashboard/administration/recovery` · [Sitemap route](sitemap.yaml#L348)

**Placement and access** `spoke` · `local_owner`

**Workflows** [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [7.2 Protect a spoke and its apps with continuous backups](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

Local owner recovery is separate from the normal hub flow. The vault recovery operation and secret material are browser-bound.

**Parent** [Administration](#installation-admin)

**OpenAPI operations** [`getSpokeBackupStatus`](openapi.yaml#L4641) · [`setSpokeBackupPolicy`](openapi.yaml#L4673) · [`listSpokeRestorePoints`](openapi.yaml#L4717) · [`planSpokeRestore`](openapi.yaml#L4747)

**MCP tools pointing to this surface** —

**Related surfaces** [Finish private workspace setup](#owner-setup) · [Review change](#review-plan) · [Operation](#operation)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Backup check failed and last point retained | `/dashboard/administration/recovery/backup-overdue` | [Light](design/mockups/dashboard/administration/recovery/backup-overdue/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/backup-overdue/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/backup-overdue/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/backup-overdue/compact-dark.webp) |
| Backup policy verified | `/dashboard/administration/recovery/backup-saved` | [Light](design/mockups/dashboard/administration/recovery/backup-saved/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/backup-saved/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/backup-saved/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/backup-saved/compact-dark.webp) |
| Workspace backup coverage and restore points | `/dashboard/administration/recovery` | [Light](design/mockups/dashboard/administration/recovery/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/compact-dark.webp) |
| No backup policy yet | `/dashboard/administration/recovery/not-configured` | [Light](design/mockups/dashboard/administration/recovery/not-configured/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/not-configured/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/not-configured/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/not-configured/compact-dark.webp) |
| Verify recovered address before DNS cutover | `/dashboard/administration/recovery/offline/cutover` | [Light](design/mockups/dashboard/administration/recovery/offline/cutover/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/cutover/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/offline/cutover/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/cutover/compact-dark.webp) |
| Restore point blocked by missing artifact | `/dashboard/administration/recovery/offline/invalid-point` | [Light](design/mockups/dashboard/administration/recovery/offline/invalid-point/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/invalid-point/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/offline/invalid-point/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/invalid-point/compact-dark.webp) |
| Open recovery while the workspace is down | `/dashboard/administration/recovery/offline/owner-entry` | [Light](design/mockups/dashboard/administration/recovery/offline/owner-entry/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/owner-entry/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/offline/owner-entry/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/owner-entry/compact-dark.webp) |
| Read backup inventory after owner verification | `/dashboard/administration/recovery/offline/owner-verified` | [Light](design/mockups/dashboard/administration/recovery/offline/owner-verified/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/owner-verified/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/offline/owner-verified/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/owner-verified/compact-dark.webp) |
| Verify the owner independently | `/dashboard/administration/recovery/offline/owner-verifying` | [Light](design/mockups/dashboard/administration/recovery/offline/owner-verifying/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/owner-verifying/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/offline/owner-verifying/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/owner-verifying/compact-dark.webp) |
| Review a verified point and coverage | `/dashboard/administration/recovery/offline/point-1030` | [Light](design/mockups/dashboard/administration/recovery/offline/point-1030/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/point-1030/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/offline/point-1030/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/offline/point-1030/compact-dark.webp) |
| Save the owner recovery instructions | `/dashboard/administration/recovery/owner-instructions` | [Light](design/mockups/dashboard/administration/recovery/owner-instructions/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/owner-instructions/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/owner-instructions/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/owner-instructions/compact-dark.webp) |
| Review a restore point from the running workspace | `/dashboard/administration/recovery/point-1030` | [Light](design/mockups/dashboard/administration/recovery/point-1030/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/point-1030/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/point-1030/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/point-1030/compact-dark.webp) |
| Set coverage, cadence, retention and storage | `/dashboard/administration/recovery/policy` | [Light](design/mockups/dashboard/administration/recovery/policy/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/policy/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/policy/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/policy/compact-dark.webp) |
| Storage reachable independently of the workspace | `/dashboard/administration/recovery/storage` | [Light](design/mockups/dashboard/administration/recovery/storage/light.webp) · [Dark](design/mockups/dashboard/administration/recovery/storage/dark.webp) | [Light](design/mockups/dashboard/administration/recovery/storage/compact-light.webp) · [Dark](design/mockups/dashboard/administration/recovery/storage/compact-dark.webp) |

### Teams, integrations, and approvals

#### team

**Overview** · `/dashboard/teams/{teamSlug}` · [Sitemap route](sitemap.yaml#L357)

**Placement and access** `both` · `team_member`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [7.6 Permanently remove an app or private installation](#76-permanently-remove-an-app-or-private-installation) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [9.1 Submit, clarify, and follow feedback](#91-submit-clarify-and-follow-feedback) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`resolveTeam`](openapi.yaml#L788) · [`getTeam`](openapi.yaml#L814) · [`listActivity`](openapi.yaml#L1276)

**spoke operations** [`listApps`](openapi.yaml#L3079) · [`getEnvironment`](openapi.yaml#L3385) · [`listDeployments`](openapi.yaml#L3867) · [`getApp`](openapi.yaml#L3186) · [`listNotifications`](openapi.yaml#L1308)

The team section rail and compact section picker share the team destinations. The spoke Overview summarizes apps, environment health, the latest verified deployment, and open critical notifications scoped to this team. The account-wide dashboard continues to show teams and recent environments.

**hub operations** [`listSpokes`](openapi.yaml#L1758)

**MCP tools pointing to this surface** [`platfolio_get_team`](mcp.yaml#L166)

**MCP tools bound to the same operation** [`platfolio_list_spokes`](mcp.yaml#L598) · [`platfolio_list_apps`](mcp.yaml#L697) · [`platfolio_list_activity`](mcp.yaml#L1651)

**Related surfaces** [Feedback dock](#feedback-dock)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| New team overview | `/dashboard/teams/design-studio` | [Light](design/mockups/dashboard/teams/design-studio/light.webp) · [Dark](design/mockups/dashboard/teams/design-studio/dark.webp) | [Light](design/mockups/dashboard/teams/design-studio/compact-light.webp) · [Dark](design/mockups/dashboard/teams/design-studio/compact-dark.webp) |
| Overview | `/dashboard/teams/fractalsynapse` | [Light](design/mockups/dashboard/teams/fractalsynapse/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/compact-dark.webp) |
| Team overview after verified workspace removal | `/dashboard/teams/fractalsynapse/workspace-retired` | [Light](design/mockups/dashboard/teams/fractalsynapse/workspace-retired/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/workspace-retired/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/workspace-retired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/workspace-retired/compact-dark.webp) |
| Overview | `/dashboard/teams/product-engineering` | [Light](design/mockups/dashboard/teams/product-engineering/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/compact-dark.webp) |

#### members

**Members** · `/dashboard/teams/{teamSlug}/members` · [Sitemap route](sitemap.yaml#L368)

**Placement and access** `both` · `team_member` · changes `team_owner`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listMembers`](openapi.yaml#L880) · [`getMember`](openapi.yaml#L908) · [`changeMemberRole`](openapi.yaml#L942) · [`removeMember`](openapi.yaml#L983)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Members | `/dashboard/teams/fractalsynapse/members` | [Light](design/mockups/dashboard/teams/fractalsynapse/members/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/members/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/compact-dark.webp) |
| Member’s roster | `/dashboard/teams/fractalsynapse/members/member` | [Light](design/mockups/dashboard/teams/fractalsynapse/members/member/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/member/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/members/member/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/member/compact-dark.webp) |
| Review an owner role change | `/dashboard/teams/fractalsynapse/members/review-role` | [Light](design/mockups/dashboard/teams/fractalsynapse/members/review-role/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/review-role/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/members/review-role/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/review-role/compact-dark.webp) |
| Members | `/dashboard/teams/product-engineering/members` | [Light](design/mockups/dashboard/teams/product-engineering/members/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/members/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/members/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/members/compact-dark.webp) |

#### team-invitations

**Team invitations** · `/dashboard/teams/{teamSlug}/members/invitations` · [Sitemap route](sitemap.yaml#L377)

**Placement and access** `both` · `team_owner`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Members](#members)

**OpenAPI operations** [`listTeamInvitations`](openapi.yaml#L1014) · [`inviteMember`](openapi.yaml#L1041) · [`resendInvitation`](openapi.yaml#L1079) · [`revokeInvitation`](openapi.yaml#L1112) · [`replaceInvitation`](openapi.yaml#L1143)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Team invitations | `/dashboard/teams/fractalsynapse/members/invitations` | [Light](design/mockups/dashboard/teams/fractalsynapse/members/invitations/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/invitations/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/members/invitations/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/members/invitations/compact-dark.webp) |
| Team invitations | `/dashboard/teams/product-engineering/members/invitations` | [Light](design/mockups/dashboard/teams/product-engineering/members/invitations/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/members/invitations/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/members/invitations/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/members/invitations/compact-dark.webp) |

#### team-activity

**Activity** · `/dashboard/teams/{teamSlug}/activity` · [Sitemap route](sitemap.yaml#L384)

**Placement and access** `both` · `team_member`

**Workflows** [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listActivity`](openapi.yaml#L1276) · [`streamEvents`](openapi.yaml#L1668)

**MCP tools pointing to this surface** [`platfolio_list_activity`](mcp.yaml#L1651)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Activity | `/dashboard/teams/fractalsynapse/activity` | [Light](design/mockups/dashboard/teams/fractalsynapse/activity/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/activity/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/activity/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/activity/compact-dark.webp) |
| Activity | `/dashboard/teams/product-engineering/activity` | [Light](design/mockups/dashboard/teams/product-engineering/activity/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/activity/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/activity/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/activity/compact-dark.webp) |
| Trace requests and approvals through filtered Activity | `/dashboard/teams/product-engineering/activity/studio-web-staging` | [Light](design/mockups/dashboard/teams/product-engineering/activity/studio-web-staging/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/activity/studio-web-staging/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/activity/studio-web-staging/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/activity/studio-web-staging/compact-dark.webp) |

#### team-settings

**Settings** · `/dashboard/teams/{teamSlug}/settings` · [Sitemap route](sitemap.yaml#L391)

**Placement and access** `both` · `team_owner`

**Workflows** [4.6 Manage people and account settings](#46-manage-people-and-account-settings)

**Parent** [Team overview](#team)

**OpenAPI operations** [`getTeam`](openapi.yaml#L814) · [`updateTeam`](openapi.yaml#L844)

**MCP tools pointing to this surface** —

**MCP tools bound to the same operation** [`platfolio_get_team`](mcp.yaml#L166)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Settings | `/dashboard/teams/fractalsynapse/settings` | [Light](design/mockups/dashboard/teams/fractalsynapse/settings/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/settings/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/settings/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/settings/compact-dark.webp) |
| Settings | `/dashboard/teams/product-engineering/settings` | [Light](design/mockups/dashboard/teams/product-engineering/settings/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/settings/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/compact-dark.webp) |

#### agent-grants

**Agent access** · `/dashboard/teams/{teamSlug}/settings/agent-access` · [Sitemap route](sitemap.yaml#L398)

**Placement and access** `both` · `team_owner`

**Workflows** [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

**Parent** [Settings](#team-settings)

**OpenAPI operations** [`listAgentGrants`](openapi.yaml#L240) · [`getAgentGrant`](openapi.yaml#L268) · [`planAgentGrant`](openapi.yaml#L298) · [`listAgentApiKeys`](openapi.yaml#L343) · [`issueAgentApiKey`](openapi.yaml#L365) · [`revokeAgentApiKey`](openapi.yaml#L408)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Agent access | `/dashboard/teams/fractalsynapse/settings/agent-access` | [Light](design/mockups/dashboard/teams/fractalsynapse/settings/agent-access/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/settings/agent-access/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/settings/agent-access/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/settings/agent-access/compact-dark.webp) |
| Copy a newly issued API key | `/dashboard/teams/product-engineering/settings/agent-access/api-key-created` | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/api-key-created/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/api-key-created/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/api-key-created/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/api-key-created/compact-dark.webp) |
| Agent access | `/dashboard/teams/product-engineering/settings/agent-access` | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/compact-dark.webp) |
| Read the scoped agent grant from the audit record | `/dashboard/teams/product-engineering/settings/agent-access/deployment-assistant` | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/deployment-assistant/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/deployment-assistant/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/deployment-assistant/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/deployment-assistant/compact-dark.webp) |
| Grant active and client connection details | `/dashboard/teams/product-engineering/settings/agent-access/grant-active` | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/grant-active/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/grant-active/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/grant-active/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/grant-active/compact-dark.webp) |
| Create a fallback API key | `/dashboard/teams/product-engineering/settings/agent-access/new-api-key` | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-api-key/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-api-key/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-api-key/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-api-key/compact-dark.webp) |
| Configure a grant | `/dashboard/teams/product-engineering/settings/agent-access/new-grant` | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-grant/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-grant/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-grant/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/settings/agent-access/new-grant/compact-dark.webp) |

#### connections

[Integration workflow mockups](design/mockups/README.md#railway-hub-launch)

[Draft hub Server runner enrollment and inventory](#hub-server-runners-draft)

[Use an enabled package through a scoped connection draft](design/mockups/README.md#use-an-integration-in-an-app)

**Connections** · `/dashboard/teams/{teamSlug}/connections` · [Sitemap route](sitemap.yaml#L407)

**Placement and access** `both` · `team_owner`

**Workflows** [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [6.2 Use the included registry or connect an existing one](#62-use-the-included-registry-or-connect-an-existing-one)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listConnections`](openapi.yaml#L2516) · [`listIntegrations`](openapi.yaml#L2462) · [`beginConnection`](openapi.yaml#L2547)

**spoke operations** [`getMarketplaceConnection`](openapi.yaml#L2219) · [`enrollMarketplace`](openapi.yaml#L2244) · [`planMarketplaceDisconnection`](openapi.yaml#L2292)

**MCP tools pointing to this surface** [`platfolio_list_connections`](mcp.yaml#L420) · [`platfolio_get_marketplace_connection`](mcp.yaml#L482) · [`platfolio_plan_connection_change`](mcp.yaml#L2123) · [`platfolio_plan_marketplace_disconnection`](mcp.yaml#L2161)

**MCP tools bound to the same operation** [`platfolio_list_integrations`](mcp.yaml#L358)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Connections | `/dashboard/teams/fractalsynapse/connections` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/compact-dark.webp) |
| Connections | `/dashboard/teams/product-engineering/connections` | [Light](design/mockups/dashboard/teams/product-engineering/connections/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/connections/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/compact-dark.webp) |

#### connection

[Updated provider mockups](design/mockups/README.md#server-ssh-key-management)

[Integration workflow mockups](design/mockups/README.md#server-ssh-and-rollback)

**Connection** · `/dashboard/teams/{teamSlug}/connections/{connectionId}` · [Sitemap route](sitemap.yaml#L426)

**Placement and access** `both` · `team_owner`

**Workflows** [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [4.2 Inspect or retry a build or deployment](#42-inspect-or-retry-a-build-or-deployment) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [6.2 Use the included registry or connect an existing one](#62-use-the-included-registry-or-connect-an-existing-one)

**Parent** [Connections](#connections)

**OpenAPI operations** [`getConnection`](openapi.yaml#L2586) · [`reauthorizeConnection`](openapi.yaml#L2616) · [`planConnectionChange`](openapi.yaml#L2701)

**Related OpenAPI operations** [`completeIntegration`](openapi.yaml#L2657)

**MCP tools pointing to this surface** [`platfolio_get_connection`](mcp.yaml#L452)

**MCP tools bound to the same operation** [`platfolio_plan_connection_change`](mcp.yaml#L2123)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| GitHub connection and expired repository scope | `/dashboard/teams/fractalsynapse/connections/github/expired` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/github/expired/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/github/expired/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/github/expired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/github/expired/compact-dark.webp) |
| Connect marketplace later from Connections | `/dashboard/teams/fractalsynapse/connections/marketplace/connect-later` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/connect-later/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/connect-later/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/connect-later/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/connect-later/compact-dark.webp) |
| Marketplace disconnection and local access | `/dashboard/teams/fractalsynapse/connections/marketplace/disconnected` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/disconnected/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/disconnected/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/disconnected/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/disconnected/compact-dark.webp) |
| Railway connection | `/dashboard/teams/fractalsynapse/connections/railway` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/railway/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/railway/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/railway/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/railway/compact-dark.webp) |
| Railway connection scope and workloads | `/dashboard/teams/fractalsynapse/connections/railway/ready` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/railway/ready/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/railway/ready/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/railway/ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/railway/ready/compact-dark.webp) |
| Wrong Railway workspace returned | `/dashboard/teams/fractalsynapse/connections/railway/wrong-scope` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/railway/wrong-scope/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/railway/wrong-scope/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/railway/wrong-scope/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/railway/wrong-scope/compact-dark.webp) |
| Connections overview | `/dashboard/teams/fractalsynapse/connections/spoke` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/spoke/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/spoke/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/spoke/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/spoke/compact-dark.webp) |
| Expired GitHub connection | `/dashboard/teams/product-engineering/connections/github` | [Light](design/mockups/dashboard/teams/product-engineering/connections/github/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/github/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/connections/github/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/github/compact-dark.webp) |
| See the source connection from the blocked deployment | `/dashboard/teams/product-engineering/connections/github/workbench-stage-blocker` | [Light](design/mockups/dashboard/teams/product-engineering/connections/github/workbench-stage-blocker/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/github/workbench-stage-blocker/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/connections/github/workbench-stage-blocker/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/github/workbench-stage-blocker/compact-dark.webp) |
| Railway connection | `/dashboard/teams/product-engineering/connections/railway` | [Light](design/mockups/dashboard/teams/product-engineering/connections/railway/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/railway/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/connections/railway/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/railway/compact-dark.webp) |

#### registry

[Integration workflow mockups](design/mockups/README.md#github-source-build-and-registry)

**Container registry** · `/dashboard/teams/{teamSlug}/connections/registry` · [Sitemap route](sitemap.yaml#L433)

**Placement and access** `spoke` · `team_owner`

**Workflows** [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [6.2 Use the included registry or connect an existing one](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3 Sync or retain an acquired release](#63-sync-or-retain-an-acquired-release) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source)

**Parent** [Connections](#connections)

**OpenAPI operations** [`getRegistry`](openapi.yaml#L2739) · [`provisionIncludedRegistry`](openapi.yaml#L2765) · [`attachExistingRegistry`](openapi.yaml#L2798) · [`listRegistryKeys`](openapi.yaml#L2838) · [`issueRegistryKey`](openapi.yaml#L2865) · [`revokeRegistryKey`](openapi.yaml#L2902)

**MCP tools pointing to this surface** [`platfolio_get_registry`](mcp.yaml#L511)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Connect an existing OCI registry | `/dashboard/teams/fractalsynapse/connections/registry/connect-existing` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/connect-existing/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/connect-existing/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/connect-existing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/connect-existing/compact-dark.webp) |
| Connected upstream and workspace CLI instructions | `/dashboard/teams/fractalsynapse/connections/registry/existing-connected` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/existing-connected/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/existing-connected/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/existing-connected/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/existing-connected/compact-dark.webp) |
| Verified denial of the revoked registry key | `/dashboard/teams/fractalsynapse/connections/registry/key-revoked` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/key-revoked/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/key-revoked/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/key-revoked/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/key-revoked/compact-dark.webp) |
| Included registry and workspace keys | `/dashboard/teams/fractalsynapse/connections/registry/ready` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/ready/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/ready/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/ready/compact-dark.webp) |
| Copy the one-time replacement before revocation | `/dashboard/teams/fractalsynapse/connections/registry/replacement-ready` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/replacement-ready/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/replacement-ready/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/replacement-ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/replacement-ready/compact-dark.webp) |
| Review revoking the previous registry key | `/dashboard/teams/fractalsynapse/connections/registry/revoke-old` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/revoke-old/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/revoke-old/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/revoke-old/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/revoke-old/compact-dark.webp) |
| Rotate a workspace key without changing its scope | `/dashboard/teams/fractalsynapse/connections/registry/rotate-key` | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/rotate-key/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/rotate-key/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/connections/registry/rotate-key/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/connections/registry/rotate-key/compact-dark.webp) |
| Container registry | `/dashboard/teams/product-engineering/connections/registry` | [Light](design/mockups/dashboard/teams/product-engineering/connections/registry/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/registry/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/connections/registry/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/registry/compact-dark.webp) |
| Create a scoped registry key | `/dashboard/teams/product-engineering/connections/registry/create-key` | [Light](design/mockups/dashboard/teams/product-engineering/connections/registry/create-key/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/registry/create-key/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/connections/registry/create-key/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/connections/registry/create-key/compact-dark.webp) |

#### review-plan

[Integration store mockups](design/mockups/README.md#integration-storefront-and-management)

[Defaults file and effective deployment review · Draft](#proposed-maintainer-hosting-defaults)

[Compose-to-release candidate and mockups](#proposed-compose-to-release-contract)

**Review change** · `/dashboard/changes/{planId}` · [Sitemap route](sitemap.yaml#L448)

**Placement and access** `both` · `record_policy`

**Workflows** [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.2 Inspect or retry a build or deployment](#42-inspect-or-retry-a-build-or-deployment) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [4.4 Change application-specific settings](#44-change-application-specific-settings) · [5.1 Expose and share a service contract](#51-expose-and-share-a-service-contract) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3 Bind a consumer and verify connectivity](#53-bind-a-consumer-and-verify-connectivity) · [5.4 Replace, revoke, or retire a shared service](#54-replace-revoke-or-retire-a-shared-service) · [5.5 Enable optional hub sign-in and link an account](#55-enable-optional-hub-sign-in-and-link-an-account) · [5.6 Offer sign-in or registration to an app's own users](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.2 Use the included registry or connect an existing one](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3 Sync or retain an acquired release](#63-sync-or-retain-an-acquired-release) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [6.5 Promote the verified candidate to production](#65-promote-the-verified-candidate-to-production) · [7.1 Roll back an image-only change](#71-roll-back-an-image-only-change) · [7.2 Protect a spoke and its apps with continuous backups](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4 Stop an app and resume from retained storage](#74-stop-an-app-and-resume-from-retained-storage) · [7.5 Export or move an app to another operator or provider](#75-export-or-move-an-app-to-another-operator-or-provider) · [7.6 Permanently remove an app or private installation](#76-permanently-remove-an-app-or-private-installation) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem) · [8.6 Connect a seller and reconcile sales](#86-connect-a-seller-and-reconcile-sales) · [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal) · [9.3 Subscribe to development, allocate credits, and publish contributor recognition](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

Use the immutable preview bound to the actor, target, and inputs. Approval is a human UI action. Apply is exposed to MCP only for the eligible plans and grants in the tool contract.

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`getPlan`](openapi.yaml#L5029) · [`approvePlan`](openapi.yaml#L5057) · [`applyPlan`](openapi.yaml#L5097)

**MCP tools pointing to this surface** [`platfolio_get_plan`](mcp.yaml#L1683) · [`platfolio_apply_approved_change`](mcp.yaml#L2410)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Activation blocked pending Stripe verification | `/dashboard/changes/activate-field-notes-021/blocked` | [Light](design/mockups/dashboard/changes/activate-field-notes-021/blocked/light.webp) · [Dark](design/mockups/dashboard/changes/activate-field-notes-021/blocked/dark.webp) | [Light](design/mockups/dashboard/changes/activate-field-notes-021/blocked/compact-light.webp) · [Dark](design/mockups/dashboard/changes/activate-field-notes-021/blocked/compact-dark.webp) |
| Review and activate platform pricing | `/dashboard/changes/activate-field-notes-021` | [Light](design/mockups/dashboard/changes/activate-field-notes-021/light.webp) · [Dark](design/mockups/dashboard/changes/activate-field-notes-021/dark.webp) | [Light](design/mockups/dashboard/changes/activate-field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/changes/activate-field-notes-021/compact-dark.webp) |
| Review and activate a service offer | `/dashboard/changes/activate-workbench-service` | [Light](design/mockups/dashboard/changes/activate-workbench-service/light.webp) · [Dark](design/mockups/dashboard/changes/activate-workbench-service/dark.webp) | [Light](design/mockups/dashboard/changes/activate-workbench-service/compact-light.webp) · [Dark](design/mockups/dashboard/changes/activate-workbench-service/compact-dark.webp) |
| Review and approve a grant | `/dashboard/changes/agent-grant` | [Light](design/mockups/dashboard/changes/agent-grant/light.webp) · [Dark](design/mockups/dashboard/changes/agent-grant/dark.webp) | [Light](design/mockups/dashboard/changes/agent-grant/compact-light.webp) · [Dark](design/mockups/dashboard/changes/agent-grant/compact-dark.webp) |
| Review the setting and same-image redeploy | `/dashboard/changes/apply-studio-web-header-label` | [Light](design/mockups/dashboard/changes/apply-studio-web-header-label/light.webp) · [Dark](design/mockups/dashboard/changes/apply-studio-web-header-label/dark.webp) | [Light](design/mockups/dashboard/changes/apply-studio-web-header-label/compact-light.webp) · [Dark](design/mockups/dashboard/changes/apply-studio-web-header-label/compact-dark.webp) |
| Approve a draft for the local queue | `/dashboard/changes/approve-environment-proposal-locally` | [Light](design/mockups/dashboard/changes/approve-environment-proposal-locally/light.webp) · [Dark](design/mockups/dashboard/changes/approve-environment-proposal-locally/dark.webp) | [Light](design/mockups/dashboard/changes/approve-environment-proposal-locally/compact-light.webp) · [Dark](design/mockups/dashboard/changes/approve-environment-proposal-locally/compact-dark.webp) |
| Review the exact consumer binding and callback | `/dashboard/changes/bind-northline-workbench-staging` | [Light](design/mockups/dashboard/changes/bind-northline-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/bind-northline-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/bind-northline-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/bind-northline-workbench-staging/compact-dark.webp) |
| Review cancellation | `/dashboard/changes/cancel-field-notes-renewal` | [Light](design/mockups/dashboard/changes/cancel-field-notes-renewal/light.webp) · [Dark](design/mockups/dashboard/changes/cancel-field-notes-renewal/dark.webp) | [Light](design/mockups/dashboard/changes/cancel-field-notes-renewal/compact-light.webp) · [Dark](design/mockups/dashboard/changes/cancel-field-notes-renewal/compact-dark.webp) |
| Review capacity change and next charge | `/dashboard/changes/change-development-capacity` | [Light](design/mockups/dashboard/changes/change-development-capacity/light.webp) · [Dark](design/mockups/dashboard/changes/change-development-capacity/dark.webp) | [Light](design/mockups/dashboard/changes/change-development-capacity/compact-light.webp) · [Dark](design/mockups/dashboard/changes/change-development-capacity/compact-dark.webp) |
| Review applying configuration | `/dashboard/changes/configure-workbench-staging` | [Light](design/mockups/dashboard/changes/configure-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/configure-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/configure-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/configure-workbench-staging/compact-dark.webp) |
| Review the Shared Identity binding | `/dashboard/changes/connect-workbench-staging` | [Light](design/mockups/dashboard/changes/connect-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/connect-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/connect-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/connect-workbench-staging/compact-dark.webp) |
| Review the pinned deployment | `/dashboard/changes/deploy-field-notes-021` | [Light](design/mockups/dashboard/changes/deploy-field-notes-021/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-field-notes-021/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-field-notes-021/compact-dark.webp) |
| Compare source, settings, and hosted result | `/dashboard/changes/deploy-field-notes` | [Light](design/mockups/dashboard/changes/deploy-field-notes/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-field-notes/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-field-notes/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-field-notes/compact-dark.webp) |
| Review deployment of the exact retained Shared Identity release | `/dashboard/changes/deploy-shared-identity-130/retained` | [Light](design/mockups/dashboard/changes/deploy-shared-identity-130/retained/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-shared-identity-130/retained/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-shared-identity-130/retained/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-shared-identity-130/retained/compact-dark.webp) |
| Review the first deployment | `/dashboard/changes/deploy-studio-web-first` | [Light](design/mockups/dashboard/changes/deploy-studio-web-first/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-studio-web-first/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-studio-web-first/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-studio-web-first/compact-dark.webp) |
| Approve staging deploy from the verified retry | `/dashboard/changes/deploy-studio-web-retried` | [Light](design/mockups/dashboard/changes/deploy-studio-web-retried/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-studio-web-retried/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-studio-web-retried/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-studio-web-retried/compact-dark.webp) |
| Review marketplace deployment | `/dashboard/changes/deploy-studio-workbench` | [Light](design/mockups/dashboard/changes/deploy-studio-workbench/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-studio-workbench/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-studio-workbench/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-studio-workbench/compact-dark.webp) |
| Railway access expired during deployment | `/dashboard/changes/deploy-workbench-staging-041/railway-expired` | [Light](design/mockups/dashboard/changes/deploy-workbench-staging-041/railway-expired/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-workbench-staging-041/railway-expired/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-workbench-staging-041/railway-expired/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-workbench-staging-041/railway-expired/compact-dark.webp) |
| Railway reconnected, same deployment review | `/dashboard/changes/deploy-workbench-staging-041/resumed` | [Light](design/mockups/dashboard/changes/deploy-workbench-staging-041/resumed/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-workbench-staging-041/resumed/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-workbench-staging-041/resumed/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-workbench-staging-041/resumed/compact-dark.webp) |
| Reuse Railway directly from deployment review | `/dashboard/changes/deploy-workbench-staging-041/reuse-railway` | [Light](design/mockups/dashboard/changes/deploy-workbench-staging-041/reuse-railway/light.webp) · [Dark](design/mockups/dashboard/changes/deploy-workbench-staging-041/reuse-railway/dark.webp) | [Light](design/mockups/dashboard/changes/deploy-workbench-staging-041/reuse-railway/compact-light.webp) · [Dark](design/mockups/dashboard/changes/deploy-workbench-staging-041/reuse-railway/compact-dark.webp) |
| Review disabling hub sign-in | `/dashboard/changes/disable-studio-hub-sign-in` | [Light](design/mockups/dashboard/changes/disable-studio-hub-sign-in/light.webp) · [Dark](design/mockups/dashboard/changes/disable-studio-hub-sign-in/dark.webp) | [Light](design/mockups/dashboard/changes/disable-studio-hub-sign-in/compact-light.webp) · [Dark](design/mockups/dashboard/changes/disable-studio-hub-sign-in/compact-dark.webp) |
| Review affected GitHub workflows | `/dashboard/changes/disconnect-github-studio` | [Light](design/mockups/dashboard/changes/disconnect-github-studio/light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-github-studio/dark.webp) | [Light](design/mockups/dashboard/changes/disconnect-github-studio/compact-light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-github-studio/compact-dark.webp) |
| Review marketplace access and retained releases | `/dashboard/changes/disconnect-marketplace-studio` | [Light](design/mockups/dashboard/changes/disconnect-marketplace-studio/light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-marketplace-studio/dark.webp) | [Light](design/mockups/dashboard/changes/disconnect-marketplace-studio/compact-light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-marketplace-studio/compact-dark.webp) |
| Review affected Railway operations | `/dashboard/changes/disconnect-railway-studio` | [Light](design/mockups/dashboard/changes/disconnect-railway-studio/light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-railway-studio/dark.webp) | [Light](design/mockups/dashboard/changes/disconnect-railway-studio/compact-light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-railway-studio/compact-dark.webp) |
| Review disconnecting the seller | `/dashboard/changes/disconnect-stripe-seller` | [Light](design/mockups/dashboard/changes/disconnect-stripe-seller/light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-stripe-seller/dark.webp) | [Light](design/mockups/dashboard/changes/disconnect-stripe-seller/compact-light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-stripe-seller/compact-dark.webp) |
| Review how disconnect affects upstream and retained images | `/dashboard/changes/disconnect-studio-oci-studio` | [Light](design/mockups/dashboard/changes/disconnect-studio-oci-studio/light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-studio-oci-studio/dark.webp) | [Light](design/mockups/dashboard/changes/disconnect-studio-oci-studio/compact-light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-studio-oci-studio/compact-dark.webp) |
| Review disconnecting the service | `/dashboard/changes/disconnect-workbench-staging` | [Light](design/mockups/dashboard/changes/disconnect-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/disconnect-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/disconnect-workbench-staging/compact-dark.webp) |
| Review the domain change | `/dashboard/changes/domain-studio-sandbox` | [Light](design/mockups/dashboard/changes/domain-studio-sandbox/light.webp) · [Dark](design/mockups/dashboard/changes/domain-studio-sandbox/dark.webp) | [Light](design/mockups/dashboard/changes/domain-studio-sandbox/compact-light.webp) · [Dark](design/mockups/dashboard/changes/domain-studio-sandbox/compact-dark.webp) |
| Review attaching the domain | `/dashboard/changes/domain-studio-workbench-staging` | [Light](design/mockups/dashboard/changes/domain-studio-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/domain-studio-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/domain-studio-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/domain-studio-workbench-staging/compact-dark.webp) |
| Review enabling hub sign-in | `/dashboard/changes/enable-studio-hub-sign-in` | [Light](design/mockups/dashboard/changes/enable-studio-hub-sign-in/light.webp) · [Dark](design/mockups/dashboard/changes/enable-studio-hub-sign-in/dark.webp) | [Light](design/mockups/dashboard/changes/enable-studio-hub-sign-in/compact-light.webp) · [Dark](design/mockups/dashboard/changes/enable-studio-hub-sign-in/compact-dark.webp) |
| Review opt-in public app registration | `/dashboard/changes/enable-workbench-app-registration` | [Light](design/mockups/dashboard/changes/enable-workbench-app-registration/light.webp) · [Dark](design/mockups/dashboard/changes/enable-workbench-app-registration/dark.webp) | [Light](design/mockups/dashboard/changes/enable-workbench-app-registration/compact-light.webp) · [Dark](design/mockups/dashboard/changes/enable-workbench-app-registration/compact-dark.webp) |
| App-only enrollment unavailable | `/dashboard/changes/enable-workbench-app-registration/unsupported` | [Light](design/mockups/dashboard/changes/enable-workbench-app-registration/unsupported/light.webp) · [Dark](design/mockups/dashboard/changes/enable-workbench-app-registration/unsupported/dark.webp) | [Light](design/mockups/dashboard/changes/enable-workbench-app-registration/unsupported/compact-light.webp) · [Dark](design/mockups/dashboard/changes/enable-workbench-app-registration/unsupported/compact-dark.webp) |
| Export blocked by an unverifiable backup reference | `/dashboard/changes/export-workbench-staging/backup-unverified` | [Light](design/mockups/dashboard/changes/export-workbench-staging/backup-unverified/light.webp) · [Dark](design/mockups/dashboard/changes/export-workbench-staging/backup-unverified/dark.webp) | [Light](design/mockups/dashboard/changes/export-workbench-staging/backup-unverified/compact-light.webp) · [Dark](design/mockups/dashboard/changes/export-workbench-staging/backup-unverified/compact-dark.webp) |
| Review export contents, destination, and data cutoff | `/dashboard/changes/export-workbench-staging` | [Light](design/mockups/dashboard/changes/export-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/export-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/export-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/export-workbench-staging/compact-dark.webp) |
| Review restoring marketplace visibility | `/dashboard/changes/field-notes-listing-visibility/published` | [Light](design/mockups/dashboard/changes/field-notes-listing-visibility/published/light.webp) · [Dark](design/mockups/dashboard/changes/field-notes-listing-visibility/published/dark.webp) | [Light](design/mockups/dashboard/changes/field-notes-listing-visibility/published/compact-light.webp) · [Dark](design/mockups/dashboard/changes/field-notes-listing-visibility/published/compact-dark.webp) |
| Review closing new acquisitions | `/dashboard/changes/field-notes-listing-visibility/retired` | [Light](design/mockups/dashboard/changes/field-notes-listing-visibility/retired/light.webp) · [Dark](design/mockups/dashboard/changes/field-notes-listing-visibility/retired/dark.webp) | [Light](design/mockups/dashboard/changes/field-notes-listing-visibility/retired/compact-light.webp) · [Dark](design/mockups/dashboard/changes/field-notes-listing-visibility/retired/compact-dark.webp) |
| Review hiding listing from Explore | `/dashboard/changes/field-notes-listing-visibility/unlisted` | [Light](design/mockups/dashboard/changes/field-notes-listing-visibility/unlisted/light.webp) · [Dark](design/mockups/dashboard/changes/field-notes-listing-visibility/unlisted/dark.webp) | [Light](design/mockups/dashboard/changes/field-notes-listing-visibility/unlisted/compact-light.webp) · [Dark](design/mockups/dashboard/changes/field-notes-listing-visibility/unlisted/compact-dark.webp) |
| Review the complimentary coverage grant | `/dashboard/changes/grant-field-notes-harbor-coverage` | [Light](design/mockups/dashboard/changes/grant-field-notes-harbor-coverage/light.webp) · [Dark](design/mockups/dashboard/changes/grant-field-notes-harbor-coverage/dark.webp) | [Light](design/mockups/dashboard/changes/grant-field-notes-harbor-coverage/compact-light.webp) · [Dark](design/mockups/dashboard/changes/grant-field-notes-harbor-coverage/compact-dark.webp) |
| Approve the launch scope | `/dashboard/changes/launch-studio-sandbox` | [Light](design/mockups/dashboard/changes/launch-studio-sandbox/light.webp) · [Dark](design/mockups/dashboard/changes/launch-studio-sandbox/dark.webp) | [Light](design/mockups/dashboard/changes/launch-studio-sandbox/compact-light.webp) · [Dark](design/mockups/dashboard/changes/launch-studio-sandbox/compact-dark.webp) |
| Review exactly which feedback will be linked | `/dashboard/changes/link-dns-feedback-to-proposal` | [Light](design/mockups/dashboard/changes/link-dns-feedback-to-proposal/light.webp) · [Dark](design/mockups/dashboard/changes/link-dns-feedback-to-proposal/dark.webp) | [Light](design/mockups/dashboard/changes/link-dns-feedback-to-proposal/compact-light.webp) · [Dark](design/mockups/dashboard/changes/link-dns-feedback-to-proposal/compact-dark.webp) |
| Approval recorded for the agent to apply | `/dashboard/changes/mcp-redeploy-studio-web-staging/approved` | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/approved/light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/approved/dark.webp) | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/approved/compact-light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/approved/compact-dark.webp) |
| Review the exact pinned redeploy and the requesting grant | `/dashboard/changes/mcp-redeploy-studio-web-staging` | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/dark.webp) | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/compact-dark.webp) |
| Read the plan as a member without approval rights | `/dashboard/changes/mcp-redeploy-studio-web-staging/member` | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/member/light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/member/dark.webp) | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/member/compact-light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/member/compact-dark.webp) |
| Review needed after the active pin changes | `/dashboard/changes/mcp-redeploy-studio-web-staging/stale` | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/stale/light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/stale/dark.webp) | [Light](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/stale/compact-light.webp) · [Dark](design/mockups/dashboard/changes/mcp-redeploy-studio-web-staging/stale/compact-dark.webp) |
| Votes changed during the merge review | `/dashboard/changes/merge-dns-proposals/changed` | [Light](design/mockups/dashboard/changes/merge-dns-proposals/changed/light.webp) · [Dark](design/mockups/dashboard/changes/merge-dns-proposals/changed/dark.webp) | [Light](design/mockups/dashboard/changes/merge-dns-proposals/changed/compact-light.webp) · [Dark](design/mockups/dashboard/changes/merge-dns-proposals/changed/compact-dark.webp) |
| Review both proposals and the deduplicated supporter count | `/dashboard/changes/merge-dns-proposals` | [Light](design/mockups/dashboard/changes/merge-dns-proposals/light.webp) · [Dark](design/mockups/dashboard/changes/merge-dns-proposals/dark.webp) | [Light](design/mockups/dashboard/changes/merge-dns-proposals/compact-light.webp) · [Dark](design/mockups/dashboard/changes/merge-dns-proposals/compact-dark.webp) |
| Review a successor before changing consumers | `/dashboard/changes/offer-northline-identity-next` | [Light](design/mockups/dashboard/changes/offer-northline-identity-next/light.webp) · [Dark](design/mockups/dashboard/changes/offer-northline-identity-next/dark.webp) | [Light](design/mockups/dashboard/changes/offer-northline-identity-next/compact-light.webp) · [Dark](design/mockups/dashboard/changes/offer-northline-identity-next/compact-dark.webp) |
| Review a partial refund | `/dashboard/changes/partially-refund-pf-1064` | [Light](design/mockups/dashboard/changes/partially-refund-pf-1064/light.webp) · [Dark](design/mockups/dashboard/changes/partially-refund-pf-1064/dark.webp) | [Light](design/mockups/dashboard/changes/partially-refund-pf-1064/compact-light.webp) · [Dark](design/mockups/dashboard/changes/partially-refund-pf-1064/compact-dark.webp) |
| Review pausing new checkout | `/dashboard/changes/pause-field-notes-offers` | [Light](design/mockups/dashboard/changes/pause-field-notes-offers/light.webp) · [Dark](design/mockups/dashboard/changes/pause-field-notes-offers/dark.webp) | [Light](design/mockups/dashboard/changes/pause-field-notes-offers/compact-light.webp) · [Dark](design/mockups/dashboard/changes/pause-field-notes-offers/compact-dark.webp) |
| Review the source project setup | `/dashboard/changes/prepare-studio-web` | [Light](design/mockups/dashboard/changes/prepare-studio-web/light.webp) · [Dark](design/mockups/dashboard/changes/prepare-studio-web/dark.webp) | [Light](design/mockups/dashboard/changes/prepare-studio-web/compact-light.webp) · [Dark](design/mockups/dashboard/changes/prepare-studio-web/compact-dark.webp) |
| Review the pinned starter and CI setup | `/dashboard/changes/prepare-studio-web/review-ci` | [Light](design/mockups/dashboard/changes/prepare-studio-web/review-ci/light.webp) · [Dark](design/mockups/dashboard/changes/prepare-studio-web/review-ci/dark.webp) | [Light](design/mockups/dashboard/changes/prepare-studio-web/review-ci/compact-light.webp) · [Dark](design/mockups/dashboard/changes/prepare-studio-web/review-ci/compact-dark.webp) |
| Review exact-image production promotion | `/dashboard/changes/promote-field-notes-022` | [Light](design/mockups/dashboard/changes/promote-field-notes-022/light.webp) · [Dark](design/mockups/dashboard/changes/promote-field-notes-022/dark.webp) | [Light](design/mockups/dashboard/changes/promote-field-notes-022/compact-light.webp) · [Dark](design/mockups/dashboard/changes/promote-field-notes-022/compact-dark.webp) |
| Production pin changed during review | `/dashboard/changes/promote-field-notes-022/pin-changed` | [Light](design/mockups/dashboard/changes/promote-field-notes-022/pin-changed/light.webp) · [Dark](design/mockups/dashboard/changes/promote-field-notes-022/pin-changed/dark.webp) | [Light](design/mockups/dashboard/changes/promote-field-notes-022/pin-changed/compact-light.webp) · [Dark](design/mockups/dashboard/changes/promote-field-notes-022/pin-changed/compact-dark.webp) |
| Preview and approve a new public proposal | `/dashboard/changes/publish-environment-proposal` | [Light](design/mockups/dashboard/changes/publish-environment-proposal/light.webp) · [Dark](design/mockups/dashboard/changes/publish-environment-proposal/dark.webp) | [Light](design/mockups/dashboard/changes/publish-environment-proposal/compact-light.webp) · [Dark](design/mockups/dashboard/changes/publish-environment-proposal/compact-dark.webp) |
| Review what leaves the private workspace | `/dashboard/changes/publish-field-notes-020` | [Light](design/mockups/dashboard/changes/publish-field-notes-020/light.webp) · [Dark](design/mockups/dashboard/changes/publish-field-notes-020/dark.webp) | [Light](design/mockups/dashboard/changes/publish-field-notes-020/compact-light.webp) · [Dark](design/mockups/dashboard/changes/publish-field-notes-020/compact-dark.webp) |
| Review OCI package and receipt-scoped delivery | `/dashboard/changes/publish-field-notes-023-upstream` | [Light](design/mockups/dashboard/changes/publish-field-notes-023-upstream/light.webp) · [Dark](design/mockups/dashboard/changes/publish-field-notes-023-upstream/dark.webp) | [Light](design/mockups/dashboard/changes/publish-field-notes-023-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/changes/publish-field-notes-023-upstream/compact-dark.webp) |
| Review the exact bundle before publishing to Platfolio’s registry | `/dashboard/changes/publish-field-notes-023-upstream/hub-registry` | [Light](design/mockups/dashboard/changes/publish-field-notes-023-upstream/hub-registry/light.webp) · [Dark](design/mockups/dashboard/changes/publish-field-notes-023-upstream/hub-registry/dark.webp) | [Light](design/mockups/dashboard/changes/publish-field-notes-023-upstream/hub-registry/compact-light.webp) · [Dark](design/mockups/dashboard/changes/publish-field-notes-023-upstream/hub-registry/compact-dark.webp) |
| Review what discovery will expose | `/dashboard/changes/publish-northline-identity` | [Light](design/mockups/dashboard/changes/publish-northline-identity/light.webp) · [Dark](design/mockups/dashboard/changes/publish-northline-identity/dark.webp) | [Light](design/mockups/dashboard/changes/publish-northline-identity/compact-light.webp) · [Dark](design/mockups/dashboard/changes/publish-northline-identity/compact-dark.webp) |
| Review public upstream metadata and exact recipe | `/dashboard/changes/publish-shared-identity-public-upstream` | [Light](design/mockups/dashboard/changes/publish-shared-identity-public-upstream/light.webp) · [Dark](design/mockups/dashboard/changes/publish-shared-identity-public-upstream/dark.webp) | [Light](design/mockups/dashboard/changes/publish-shared-identity-public-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/changes/publish-shared-identity-public-upstream/compact-dark.webp) |
| Review source starter materials and buyer handoff | `/dashboard/changes/publish-starter-web-source` | [Light](design/mockups/dashboard/changes/publish-starter-web-source/light.webp) · [Dark](design/mockups/dashboard/changes/publish-starter-web-source/dark.webp) | [Light](design/mockups/dashboard/changes/publish-starter-web-source/compact-light.webp) · [Dark](design/mockups/dashboard/changes/publish-starter-web-source/compact-dark.webp) |
| Review a cold redeploy on the applied pin | `/dashboard/changes/redeploy-studio-web-staging` | [Light](design/mockups/dashboard/changes/redeploy-studio-web-staging/light.webp) · [Dark](design/mockups/dashboard/changes/redeploy-studio-web-staging/dark.webp) | [Light](design/mockups/dashboard/changes/redeploy-studio-web-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/redeploy-studio-web-staging/compact-dark.webp) |
| Cold redeploy blocked by missing retained digest | `/dashboard/changes/redeploy-studio-web-staging/missing-image` | [Light](design/mockups/dashboard/changes/redeploy-studio-web-staging/missing-image/light.webp) · [Dark](design/mockups/dashboard/changes/redeploy-studio-web-staging/missing-image/dark.webp) | [Light](design/mockups/dashboard/changes/redeploy-studio-web-staging/missing-image/compact-light.webp) · [Dark](design/mockups/dashboard/changes/redeploy-studio-web-staging/missing-image/compact-dark.webp) |
| Review refund before handing off to Stripe | `/dashboard/changes/refund-pf-1048` | [Light](design/mockups/dashboard/changes/refund-pf-1048/light.webp) · [Dark](design/mockups/dashboard/changes/refund-pf-1048/dark.webp) | [Light](design/mockups/dashboard/changes/refund-pf-1048/compact-light.webp) · [Dark](design/mockups/dashboard/changes/refund-pf-1048/compact-dark.webp) |
| Review detaching the domain | `/dashboard/changes/remove-domain-studio-workbench-staging` | [Light](design/mockups/dashboard/changes/remove-domain-studio-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/remove-domain-studio-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/remove-domain-studio-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/remove-domain-studio-workbench-staging/compact-dark.webp) |
| Review the workspace removal scope | `/dashboard/changes/remove-studio-sandbox` | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/dark.webp) | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/compact-light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/compact-dark.webp) |
| Confirm the exact Railway project name | `/dashboard/changes/remove-studio-sandbox/confirm` | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/confirm/light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/confirm/dark.webp) | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/confirm/compact-light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/confirm/compact-dark.webp) |
| Exact project name entered and removal ready | `/dashboard/changes/remove-studio-sandbox/project-name-entered` | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/project-name-entered/light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/project-name-entered/dark.webp) | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/project-name-entered/compact-light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/project-name-entered/compact-dark.webp) |
| Reconnect Railway on the saved removal | `/dashboard/changes/remove-studio-sandbox/reauthorize` | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/reauthorize/light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/reauthorize/dark.webp) | [Light](design/mockups/dashboard/changes/remove-studio-sandbox/reauthorize/compact-light.webp) · [Dark](design/mockups/dashboard/changes/remove-studio-sandbox/reauthorize/compact-dark.webp) |
| Removal blocked by a required consumer | `/dashboard/changes/remove-workbench-staging/blocked` | [Light](design/mockups/dashboard/changes/remove-workbench-staging/blocked/light.webp) · [Dark](design/mockups/dashboard/changes/remove-workbench-staging/blocked/dark.webp) | [Light](design/mockups/dashboard/changes/remove-workbench-staging/blocked/compact-light.webp) · [Dark](design/mockups/dashboard/changes/remove-workbench-staging/blocked/compact-dark.webp) |
| Review permanent removal | `/dashboard/changes/remove-workbench-staging` | [Light](design/mockups/dashboard/changes/remove-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/remove-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/remove-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/remove-workbench-staging/compact-dark.webp) |
| Prepare the successor against the saved callback | `/dashboard/changes/replace-workbench-identity-staging` | [Light](design/mockups/dashboard/changes/replace-workbench-identity-staging/light.webp) · [Dark](design/mockups/dashboard/changes/replace-workbench-identity-staging/dark.webp) | [Light](design/mockups/dashboard/changes/replace-workbench-identity-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/replace-workbench-identity-staging/compact-dark.webp) |
| Review restart of just the web service | `/dashboard/changes/restart-studio-web-web` | [Light](design/mockups/dashboard/changes/restart-studio-web-web/light.webp) · [Dark](design/mockups/dashboard/changes/restart-studio-web-web/dark.webp) | [Light](design/mockups/dashboard/changes/restart-studio-web-web/compact-light.webp) · [Dark](design/mockups/dashboard/changes/restart-studio-web-web/compact-dark.webp) |
| Review which data and release will return | `/dashboard/changes/restore-previous-workbench-staging` | [Light](design/mockups/dashboard/changes/restore-previous-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/restore-previous-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/restore-previous-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/restore-previous-workbench-staging/compact-dark.webp) |
| Restore blocked at the provider target check | `/dashboard/changes/restore-studio-workspace/blocked` | [Light](design/mockups/dashboard/changes/restore-studio-workspace/blocked/light.webp) · [Dark](design/mockups/dashboard/changes/restore-studio-workspace/blocked/dark.webp) | [Light](design/mockups/dashboard/changes/restore-studio-workspace/blocked/compact-light.webp) · [Dark](design/mockups/dashboard/changes/restore-studio-workspace/blocked/compact-dark.webp) |
| Review exact point, target and write cutoff | `/dashboard/changes/restore-studio-workspace` | [Light](design/mockups/dashboard/changes/restore-studio-workspace/light.webp) · [Dark](design/mockups/dashboard/changes/restore-studio-workspace/dark.webp) | [Light](design/mockups/dashboard/changes/restore-studio-workspace/compact-light.webp) · [Dark](design/mockups/dashboard/changes/restore-studio-workspace/compact-dark.webp) |
| Review resuming renewal | `/dashboard/changes/resume-development-renewal` | [Light](design/mockups/dashboard/changes/resume-development-renewal/light.webp) · [Dark](design/mockups/dashboard/changes/resume-development-renewal/dark.webp) | [Light](design/mockups/dashboard/changes/resume-development-renewal/compact-light.webp) · [Dark](design/mockups/dashboard/changes/resume-development-renewal/compact-dark.webp) |
| Review resuming new checkout | `/dashboard/changes/resume-field-notes-offers` | [Light](design/mockups/dashboard/changes/resume-field-notes-offers/light.webp) · [Dark](design/mockups/dashboard/changes/resume-field-notes-offers/dark.webp) | [Light](design/mockups/dashboard/changes/resume-field-notes-offers/compact-light.webp) · [Dark](design/mockups/dashboard/changes/resume-field-notes-offers/compact-dark.webp) |
| Resume blocked by an unreachable identity dependency | `/dashboard/changes/resume-workbench-staging/dependency-blocked` | [Light](design/mockups/dashboard/changes/resume-workbench-staging/dependency-blocked/light.webp) · [Dark](design/mockups/dashboard/changes/resume-workbench-staging/dependency-blocked/dark.webp) | [Light](design/mockups/dashboard/changes/resume-workbench-staging/dependency-blocked/compact-light.webp) · [Dark](design/mockups/dashboard/changes/resume-workbench-staging/dependency-blocked/compact-dark.webp) |
| Review resume with the existing volume and release | `/dashboard/changes/resume-workbench-staging/review-retained` | [Light](design/mockups/dashboard/changes/resume-workbench-staging/review-retained/light.webp) · [Dark](design/mockups/dashboard/changes/resume-workbench-staging/review-retained/dark.webp) | [Light](design/mockups/dashboard/changes/resume-workbench-staging/review-retained/compact-light.webp) · [Dark](design/mockups/dashboard/changes/resume-workbench-staging/review-retained/compact-dark.webp) |
| Retirement is blocked while a consumer still depends on it | `/dashboard/changes/retire-northline-identity/blocked` | [Light](design/mockups/dashboard/changes/retire-northline-identity/blocked/light.webp) · [Dark](design/mockups/dashboard/changes/retire-northline-identity/blocked/dark.webp) | [Light](design/mockups/dashboard/changes/retire-northline-identity/blocked/compact-light.webp) · [Dark](design/mockups/dashboard/changes/retire-northline-identity/blocked/compact-dark.webp) |
| Review retirement after every required consumer has moved | `/dashboard/changes/retire-northline-identity` | [Light](design/mockups/dashboard/changes/retire-northline-identity/light.webp) · [Dark](design/mockups/dashboard/changes/retire-northline-identity/dark.webp) | [Light](design/mockups/dashboard/changes/retire-northline-identity/compact-light.webp) · [Dark](design/mockups/dashboard/changes/retire-northline-identity/compact-dark.webp) |
| Review a revocation | `/dashboard/changes/revoke-agent-grant` | [Light](design/mockups/dashboard/changes/revoke-agent-grant/light.webp) · [Dark](design/mockups/dashboard/changes/revoke-agent-grant/dark.webp) | [Light](design/mockups/dashboard/changes/revoke-agent-grant/compact-light.webp) · [Dark](design/mockups/dashboard/changes/revoke-agent-grant/compact-dark.webp) |
| Review ending the grant and preserving acquired versions | `/dashboard/changes/revoke-field-notes-harbor-grant` | [Light](design/mockups/dashboard/changes/revoke-field-notes-harbor-grant/light.webp) · [Dark](design/mockups/dashboard/changes/revoke-field-notes-harbor-grant/dark.webp) | [Light](design/mockups/dashboard/changes/revoke-field-notes-harbor-grant/compact-light.webp) · [Dark](design/mockups/dashboard/changes/revoke-field-notes-harbor-grant/compact-dark.webp) |
| Review revocation of the previous client | `/dashboard/changes/revoke-old-northline-workbench-client` | [Light](design/mockups/dashboard/changes/revoke-old-northline-workbench-client/light.webp) · [Dark](design/mockups/dashboard/changes/revoke-old-northline-workbench-client/dark.webp) | [Light](design/mockups/dashboard/changes/revoke-old-northline-workbench-client/compact-light.webp) · [Dark](design/mockups/dashboard/changes/revoke-old-northline-workbench-client/compact-dark.webp) |
| Review revoking the app role | `/dashboard/changes/revoke-workbench-app-user` | [Light](design/mockups/dashboard/changes/revoke-workbench-app-user/light.webp) · [Dark](design/mockups/dashboard/changes/revoke-workbench-app-user/dark.webp) | [Light](design/mockups/dashboard/changes/revoke-workbench-app-user/compact-light.webp) · [Dark](design/mockups/dashboard/changes/revoke-workbench-app-user/compact-dark.webp) |
| Image rollback blocked by schema compatibility | `/dashboard/changes/rollback-field-notes-021/checkpoint-required` | [Light](design/mockups/dashboard/changes/rollback-field-notes-021/checkpoint-required/light.webp) · [Dark](design/mockups/dashboard/changes/rollback-field-notes-021/checkpoint-required/dark.webp) | [Light](design/mockups/dashboard/changes/rollback-field-notes-021/checkpoint-required/compact-light.webp) · [Dark](design/mockups/dashboard/changes/rollback-field-notes-021/checkpoint-required/compact-dark.webp) |
| Review the image-only rollback | `/dashboard/changes/rollback-field-notes-021` | [Light](design/mockups/dashboard/changes/rollback-field-notes-021/light.webp) · [Dark](design/mockups/dashboard/changes/rollback-field-notes-021/dark.webp) | [Light](design/mockups/dashboard/changes/rollback-field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/changes/rollback-field-notes-021/compact-dark.webp) |
| Review staging while production stays pinned | `/dashboard/changes/stage-field-notes-022` | [Light](design/mockups/dashboard/changes/stage-field-notes-022/light.webp) · [Dark](design/mockups/dashboard/changes/stage-field-notes-022/dark.webp) | [Light](design/mockups/dashboard/changes/stage-field-notes-022/compact-light.webp) · [Dark](design/mockups/dashboard/changes/stage-field-notes-022/compact-dark.webp) |
| Review the acquired release for staging | `/dashboard/changes/stage-field-notes-022/ready-to-apply` | [Light](design/mockups/dashboard/changes/stage-field-notes-022/ready-to-apply/light.webp) · [Dark](design/mockups/dashboard/changes/stage-field-notes-022/ready-to-apply/dark.webp) | [Light](design/mockups/dashboard/changes/stage-field-notes-022/ready-to-apply/compact-light.webp) · [Dark](design/mockups/dashboard/changes/stage-field-notes-022/ready-to-apply/compact-dark.webp) |
| Review deploying from the buyer-retained copy | `/dashboard/changes/stage-field-notes-023/retained` | [Light](design/mockups/dashboard/changes/stage-field-notes-023/retained/light.webp) · [Dark](design/mockups/dashboard/changes/stage-field-notes-023/retained/dark.webp) | [Light](design/mockups/dashboard/changes/stage-field-notes-023/retained/compact-light.webp) · [Dark](design/mockups/dashboard/changes/stage-field-notes-023/retained/compact-dark.webp) |
| Review first billing date and terms | `/dashboard/changes/start-development-subscription` | [Light](design/mockups/dashboard/changes/start-development-subscription/light.webp) · [Dark](design/mockups/dashboard/changes/start-development-subscription/dark.webp) | [Light](design/mockups/dashboard/changes/start-development-subscription/compact-light.webp) · [Dark](design/mockups/dashboard/changes/start-development-subscription/compact-dark.webp) |
| Review stopping renewal | `/dashboard/changes/stop-development-renewal` | [Light](design/mockups/dashboard/changes/stop-development-renewal/light.webp) · [Dark](design/mockups/dashboard/changes/stop-development-renewal/dark.webp) | [Light](design/mockups/dashboard/changes/stop-development-renewal/compact-light.webp) · [Dark](design/mockups/dashboard/changes/stop-development-renewal/compact-dark.webp) |
| Review stopping with data retained | `/dashboard/changes/stop-workbench-staging` | [Light](design/mockups/dashboard/changes/stop-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/changes/stop-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/changes/stop-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/changes/stop-workbench-staging/compact-dark.webp) |
| Review the exact update package | `/dashboard/changes/update-studio-sandbox` | [Light](design/mockups/dashboard/changes/update-studio-sandbox/light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/dark.webp) | [Light](design/mockups/dashboard/changes/update-studio-sandbox/compact-light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/compact-dark.webp) |
| Reconnect Railway on the saved update | `/dashboard/changes/update-studio-sandbox/reauthorize` | [Light](design/mockups/dashboard/changes/update-studio-sandbox/reauthorize/light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/reauthorize/dark.webp) | [Light](design/mockups/dashboard/changes/update-studio-sandbox/reauthorize/compact-light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/reauthorize/compact-dark.webp) |
| Update blocked by a changed installation | `/dashboard/changes/update-studio-sandbox/stale` | [Light](design/mockups/dashboard/changes/update-studio-sandbox/stale/light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/stale/dark.webp) | [Light](design/mockups/dashboard/changes/update-studio-sandbox/stale/compact-light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/stale/compact-dark.webp) |
| Review withdrawing public recognition | `/dashboard/changes/withdraw-contributor-profile` | [Light](design/mockups/dashboard/changes/withdraw-contributor-profile/light.webp) · [Dark](design/mockups/dashboard/changes/withdraw-contributor-profile/dark.webp) | [Light](design/mockups/dashboard/changes/withdraw-contributor-profile/compact-light.webp) · [Dark](design/mockups/dashboard/changes/withdraw-contributor-profile/compact-dark.webp) |

##### Draft · Exact workspace update review

Proposed states for `/dashboard/changes/{planId}`. [Workspace update workflow](#26-update-the-spoke-itself)

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Exact release ready for owner approval | [Light](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/dark.webp) | [Light](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/compact-light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/compact-dark.webp) |
| Railway needs reauthorization before submission | [Light](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/reauthorize/light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/reauthorize/dark.webp) | [Light](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/reauthorize/compact-light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/reauthorize/compact-dark.webp) |
| Installed release changed | [Light](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/stale/light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/stale/dark.webp) | [Light](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/stale/compact-light.webp) · [Dark](design/mockups/dashboard/changes/update-studio-sandbox/from-spoke/stale/compact-dark.webp) |


#### operation

[Compose-to-release candidate and mockups](#proposed-compose-to-release-contract)

**Operation** · `/dashboard/operations/{operationId}` · [Sitemap route](sitemap.yaml#L458)

**Placement and access** `both` · `record_policy`

**Workflows** [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.2 Inspect or retry a build or deployment](#42-inspect-or-retry-a-build-or-deployment) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [4.4 Change application-specific settings](#44-change-application-specific-settings) · [5.1 Expose and share a service contract](#51-expose-and-share-a-service-contract) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3 Bind a consumer and verify connectivity](#53-bind-a-consumer-and-verify-connectivity) · [5.4 Replace, revoke, or retire a shared service](#54-replace-revoke-or-retire-a-shared-service) · [5.5 Enable optional hub sign-in and link an account](#55-enable-optional-hub-sign-in-and-link-an-account) · [5.6 Offer sign-in or registration to an app's own users](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [6.2 Use the included registry or connect an existing one](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3 Sync or retain an acquired release](#63-sync-or-retain-an-acquired-release) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [6.5 Promote the verified candidate to production](#65-promote-the-verified-candidate-to-production) · [7.1 Roll back an image-only change](#71-roll-back-an-image-only-change) · [7.2 Protect a spoke and its apps with continuous backups](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4 Stop an app and resume from retained storage](#74-stop-an-app-and-resume-from-retained-storage) · [7.5 Export or move an app to another operator or provider](#75-export-or-move-an-app-to-another-operator-or-provider) · [7.6 Permanently remove an app or private installation](#76-permanently-remove-an-app-or-private-installation) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem) · [8.6 Connect a seller and reconcile sales](#86-connect-a-seller-and-reconcile-sales) · [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal) · [9.3 Subscribe to development, allocate credits, and publish contributor recognition](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

Reconcile before retry. Distinguish requested, applied, verified, blocked, and uncertain states. A visible operation does not imply permission to cancel or retry.

**Parent** [Your workspaces](#workspace)

**OpenAPI operations** [`getOperation`](openapi.yaml#L5141) · [`retryOperation`](openapi.yaml#L5050) · [`cancelOperation`](openapi.yaml#L5085)

**Related OpenAPI operations** [`getAppHandover`](openapi.yaml#L3897) · [`recordAppHandoverVerification`](openapi.yaml#L3938) · [`recordWorkerEvent`](openapi.yaml#L5899) · [`recordBuildArtifacts`](openapi.yaml#L6063)

**MCP tools pointing to this surface** [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_retry_operation`](mcp.yaml#L2310) · [`platfolio_cancel_operation`](mcp.yaml#L2347)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Verify the exact next release | `/dashboard/operations/acquire-field-notes-022` | [Light](design/mockups/dashboard/operations/acquire-field-notes-022/light.webp) · [Dark](design/mockups/dashboard/operations/acquire-field-notes-022/dark.webp) | [Light](design/mockups/dashboard/operations/acquire-field-notes-022/compact-light.webp) · [Dark](design/mockups/dashboard/operations/acquire-field-notes-022/compact-dark.webp) |
| Verify a new buyer receipt for the exact release | `/dashboard/operations/acquire-field-notes-023-upstream` | [Light](design/mockups/dashboard/operations/acquire-field-notes-023-upstream/light.webp) · [Dark](design/mockups/dashboard/operations/acquire-field-notes-023-upstream/dark.webp) | [Light](design/mockups/dashboard/operations/acquire-field-notes-023-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/operations/acquire-field-notes-023-upstream/compact-dark.webp) |
| Platform pricing activated | `/dashboard/operations/activate-field-notes-021` | [Light](design/mockups/dashboard/operations/activate-field-notes-021/light.webp) · [Dark](design/mockups/dashboard/operations/activate-field-notes-021/dark.webp) | [Light](design/mockups/dashboard/operations/activate-field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/operations/activate-field-notes-021/compact-dark.webp) |
| Verify the setting on the running app | `/dashboard/operations/apply-studio-web-header-label` | [Light](design/mockups/dashboard/operations/apply-studio-web-header-label/light.webp) · [Dark](design/mockups/dashboard/operations/apply-studio-web-header-label/dark.webp) | [Light](design/mockups/dashboard/operations/apply-studio-web-header-label/compact-light.webp) · [Dark](design/mockups/dashboard/operations/apply-studio-web-header-label/compact-dark.webp) |
| Previous app label still observed | `/dashboard/operations/apply-studio-web-header-label/label-not-observed` | [Light](design/mockups/dashboard/operations/apply-studio-web-header-label/label-not-observed/light.webp) · [Dark](design/mockups/dashboard/operations/apply-studio-web-header-label/label-not-observed/dark.webp) | [Light](design/mockups/dashboard/operations/apply-studio-web-header-label/label-not-observed/compact-light.webp) · [Dark](design/mockups/dashboard/operations/apply-studio-web-header-label/label-not-observed/compact-dark.webp) |
| Verified label and health evidence | `/dashboard/operations/apply-studio-web-header-label/verified` | [Light](design/mockups/dashboard/operations/apply-studio-web-header-label/verified/light.webp) · [Dark](design/mockups/dashboard/operations/apply-studio-web-header-label/verified/dark.webp) | [Light](design/mockups/dashboard/operations/apply-studio-web-header-label/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/apply-studio-web-header-label/verified/compact-dark.webp) |
| Verify app sign-in after local credential placement | `/dashboard/operations/bind-northline-workbench-staging` | [Light](design/mockups/dashboard/operations/bind-northline-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/operations/bind-northline-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/operations/bind-northline-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/bind-northline-workbench-staging/compact-dark.webp) |
| Build the first pinned commit | `/dashboard/operations/build-studio-web-first` | [Light](design/mockups/dashboard/operations/build-studio-web-first/light.webp) · [Dark](design/mockups/dashboard/operations/build-studio-web-first/dark.webp) | [Light](design/mockups/dashboard/operations/build-studio-web-first/compact-light.webp) · [Dark](design/mockups/dashboard/operations/build-studio-web-first/compact-dark.webp) |
| Verify backup and artifact coverage | `/dashboard/operations/checkpoint-workbench-staging` | [Light](design/mockups/dashboard/operations/checkpoint-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/operations/checkpoint-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/operations/checkpoint-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/checkpoint-workbench-staging/compact-dark.webp) |
| Track registration, placement, and reachability | `/dashboard/operations/connect-workbench-staging` | [Light](design/mockups/dashboard/operations/connect-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/operations/connect-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/operations/connect-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/connect-workbench-staging/compact-dark.webp) |
| Diagnose a reachability blocker | `/dashboard/operations/connect-workbench-staging/network` | [Light](design/mockups/dashboard/operations/connect-workbench-staging/network/light.webp) · [Dark](design/mockups/dashboard/operations/connect-workbench-staging/network/dark.webp) | [Light](design/mockups/dashboard/operations/connect-workbench-staging/network/compact-light.webp) · [Dark](design/mockups/dashboard/operations/connect-workbench-staging/network/compact-dark.webp) |
| Test application sign-in | `/dashboard/operations/connect-workbench-staging/sign-in-ready` | [Light](design/mockups/dashboard/operations/connect-workbench-staging/sign-in-ready/light.webp) · [Dark](design/mockups/dashboard/operations/connect-workbench-staging/sign-in-ready/dark.webp) | [Light](design/mockups/dashboard/operations/connect-workbench-staging/sign-in-ready/compact-light.webp) · [Dark](design/mockups/dashboard/operations/connect-workbench-staging/sign-in-ready/compact-dark.webp) |
| Follow the deployment | `/dashboard/operations/deploy-field-notes-021` | [Light](design/mockups/dashboard/operations/deploy-field-notes-021/light.webp) · [Dark](design/mockups/dashboard/operations/deploy-field-notes-021/dark.webp) | [Light](design/mockups/dashboard/operations/deploy-field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/operations/deploy-field-notes-021/compact-dark.webp) |
| Resume the saved configuration after authorization | `/dashboard/operations/deploy-field-notes/authorized` | [Light](design/mockups/dashboard/operations/deploy-field-notes/authorized/light.webp) · [Dark](design/mockups/dashboard/operations/deploy-field-notes/authorized/dark.webp) | [Light](design/mockups/dashboard/operations/deploy-field-notes/authorized/compact-light.webp) · [Dark](design/mockups/dashboard/operations/deploy-field-notes/authorized/compact-dark.webp) |
| Verify the first deployment | `/dashboard/operations/deploy-studio-web-first` | [Light](design/mockups/dashboard/operations/deploy-studio-web-first/light.webp) · [Dark](design/mockups/dashboard/operations/deploy-studio-web-first/dark.webp) | [Light](design/mockups/dashboard/operations/deploy-studio-web-first/compact-light.webp) · [Dark](design/mockups/dashboard/operations/deploy-studio-web-first/compact-dark.webp) |
| Verify staging deployment of the retried build | `/dashboard/operations/deploy-studio-web-retried` | [Light](design/mockups/dashboard/operations/deploy-studio-web-retried/light.webp) · [Dark](design/mockups/dashboard/operations/deploy-studio-web-retried/dark.webp) | [Light](design/mockups/dashboard/operations/deploy-studio-web-retried/compact-light.webp) · [Dark](design/mockups/dashboard/operations/deploy-studio-web-retried/compact-dark.webp) |
| Follow deployment progress | `/dashboard/operations/deploy-studio-workbench/applying` | [Light](design/mockups/dashboard/operations/deploy-studio-workbench/applying/light.webp) · [Dark](design/mockups/dashboard/operations/deploy-studio-workbench/applying/dark.webp) | [Light](design/mockups/dashboard/operations/deploy-studio-workbench/applying/compact-light.webp) · [Dark](design/mockups/dashboard/operations/deploy-studio-workbench/applying/compact-dark.webp) |
| GitHub disconnection verified | `/dashboard/operations/disconnect-github-studio/verified` | [Light](design/mockups/dashboard/operations/disconnect-github-studio/verified/light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-github-studio/verified/dark.webp) | [Light](design/mockups/dashboard/operations/disconnect-github-studio/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-github-studio/verified/compact-dark.webp) |
| Railway revocation confirmation unavailable | `/dashboard/operations/disconnect-railway-studio/pending` | [Light](design/mockups/dashboard/operations/disconnect-railway-studio/pending/light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-railway-studio/pending/dark.webp) | [Light](design/mockups/dashboard/operations/disconnect-railway-studio/pending/compact-light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-railway-studio/pending/compact-dark.webp) |
| Railway disconnection verified | `/dashboard/operations/disconnect-railway-studio/verified` | [Light](design/mockups/dashboard/operations/disconnect-railway-studio/verified/light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-railway-studio/verified/dark.webp) | [Light](design/mockups/dashboard/operations/disconnect-railway-studio/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-railway-studio/verified/compact-dark.webp) |
| Existing registry disconnection verified | `/dashboard/operations/disconnect-studio-oci-studio/verified` | [Light](design/mockups/dashboard/operations/disconnect-studio-oci-studio/verified/light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-studio-oci-studio/verified/dark.webp) | [Light](design/mockups/dashboard/operations/disconnect-studio-oci-studio/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/disconnect-studio-oci-studio/verified/compact-dark.webp) |
| Verify the enabled app-scoped registration policy | `/dashboard/operations/enable-workbench-app-registration/verified` | [Light](design/mockups/dashboard/operations/enable-workbench-app-registration/verified/light.webp) · [Dark](design/mockups/dashboard/operations/enable-workbench-app-registration/verified/dark.webp) | [Light](design/mockups/dashboard/operations/enable-workbench-app-registration/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/enable-workbench-app-registration/verified/compact-dark.webp) |
| Marketplace enrollment verified | `/dashboard/operations/enroll-studio-marketplace/verified` | [Light](design/mockups/dashboard/operations/enroll-studio-marketplace/verified/light.webp) · [Dark](design/mockups/dashboard/operations/enroll-studio-marketplace/verified/dark.webp) | [Light](design/mockups/dashboard/operations/enroll-studio-marketplace/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/enroll-studio-marketplace/verified/compact-dark.webp) |
| **Registry-first handover and destination verification** | `/dashboard/operations/export-workbench-staging` | [Light](design/mockups/dashboard/operations/export-workbench-staging/registry-handover/light.png) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/registry-handover/dark.png) | Use the same order in a single column. |
| Superseded handover package study | `/dashboard/operations/export-workbench-staging` | [Light](design/mockups/dashboard/operations/export-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/operations/export-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/compact-dark.webp) |
| Review DNS cutover and grant retirement separately | `/dashboard/operations/export-workbench-staging/cutover-checklist` | [Light](design/mockups/dashboard/operations/export-workbench-staging/cutover-checklist/light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/cutover-checklist/dark.webp) | [Light](design/mockups/dashboard/operations/export-workbench-staging/cutover-checklist/compact-light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/cutover-checklist/compact-dark.webp) |
| Destination checklist before verification | `/dashboard/operations/export-workbench-staging/destination-checklist` | [Light](design/mockups/dashboard/operations/export-workbench-staging/destination-checklist/light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/destination-checklist/dark.webp) | [Light](design/mockups/dashboard/operations/export-workbench-staging/destination-checklist/compact-light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/destination-checklist/compact-dark.webp) |
| Destination checks reviewed for recording | `/dashboard/operations/export-workbench-staging/destination-checks-complete` | [Light](design/mockups/dashboard/operations/export-workbench-staging/destination-checks-complete/light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/destination-checks-complete/dark.webp) | [Light](design/mockups/dashboard/operations/export-workbench-staging/destination-checks-complete/compact-light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/destination-checks-complete/compact-dark.webp) |
| Record the independent handover rehearsal | `/dashboard/operations/export-workbench-staging/handover-verified` | [Light](design/mockups/dashboard/operations/export-workbench-staging/handover-verified/light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/handover-verified/dark.webp) | [Light](design/mockups/dashboard/operations/export-workbench-staging/handover-verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/handover-verified/compact-dark.webp) |
| Export ready with checksum and authorized access | `/dashboard/operations/export-workbench-staging/package-ready` | [Light](design/mockups/dashboard/operations/export-workbench-staging/package-ready/light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/package-ready/dark.webp) | [Light](design/mockups/dashboard/operations/export-workbench-staging/package-ready/compact-light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/package-ready/compact-dark.webp) |
| Superseded recipient view study | `/dashboard/operations/export-workbench-staging/recipient-view` | [Light](design/mockups/dashboard/operations/export-workbench-staging/recipient-view/light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/recipient-view/dark.webp) | [Light](design/mockups/dashboard/operations/export-workbench-staging/recipient-view/compact-light.webp) · [Dark](design/mockups/dashboard/operations/export-workbench-staging/recipient-view/compact-dark.webp) |
| Retirement verified with prior receipts preserved | `/dashboard/operations/field-notes-listing-visibility/retired` | [Light](design/mockups/dashboard/operations/field-notes-listing-visibility/retired/light.webp) · [Dark](design/mockups/dashboard/operations/field-notes-listing-visibility/retired/dark.webp) | [Light](design/mockups/dashboard/operations/field-notes-listing-visibility/retired/compact-light.webp) · [Dark](design/mockups/dashboard/operations/field-notes-listing-visibility/retired/compact-dark.webp) |
| Unlisted state verified by the hub | `/dashboard/operations/field-notes-listing-visibility/unlisted` | [Light](design/mockups/dashboard/operations/field-notes-listing-visibility/unlisted/light.webp) · [Dark](design/mockups/dashboard/operations/field-notes-listing-visibility/unlisted/dark.webp) | [Light](design/mockups/dashboard/operations/field-notes-listing-visibility/unlisted/compact-light.webp) · [Dark](design/mockups/dashboard/operations/field-notes-listing-visibility/unlisted/compact-dark.webp) |
| Publisher grant verified by the hub | `/dashboard/operations/grant-field-notes-harbor-coverage` | [Light](design/mockups/dashboard/operations/grant-field-notes-harbor-coverage/light.webp) · [Dark](design/mockups/dashboard/operations/grant-field-notes-harbor-coverage/dark.webp) | [Light](design/mockups/dashboard/operations/grant-field-notes-harbor-coverage/compact-light.webp) · [Dark](design/mockups/dashboard/operations/grant-field-notes-harbor-coverage/compact-dark.webp) |
| Linking to existing issue and proposal | `/dashboard/operations/link-dns-feedback` | [Light](design/mockups/dashboard/operations/link-dns-feedback/light.webp) · [Dark](design/mockups/dashboard/operations/link-dns-feedback/dark.webp) | [Light](design/mockups/dashboard/operations/link-dns-feedback/compact-light.webp) · [Dark](design/mockups/dashboard/operations/link-dns-feedback/compact-dark.webp) |
| Linked to the existing issue and proposal | `/dashboard/operations/link-dns-feedback/linked` | [Light](design/mockups/dashboard/operations/link-dns-feedback/linked/light.webp) · [Dark](design/mockups/dashboard/operations/link-dns-feedback/linked/dark.webp) | [Light](design/mockups/dashboard/operations/link-dns-feedback/linked/compact-light.webp) · [Dark](design/mockups/dashboard/operations/link-dns-feedback/linked/compact-dark.webp) |
| Readiness probe timed out after the confirmed redeploy | `/dashboard/operations/mcp-redeploy-studio-web-staging/blocked` | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/blocked/light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/blocked/dark.webp) | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/blocked/compact-light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/blocked/compact-dark.webp) |
| Agent submitted one operation with the human approval | `/dashboard/operations/mcp-redeploy-studio-web-staging` | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/dark.webp) | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/compact-dark.webp) |
| Open a verified operation from Activity and return to its filter | `/dashboard/operations/mcp-redeploy-studio-web-staging/from-activity` | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/from-activity/light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/from-activity/dark.webp) | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/from-activity/compact-light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/from-activity/compact-dark.webp) |
| Inspect the approval digest and the MCP tool references | `/dashboard/operations/mcp-redeploy-studio-web-staging/mcp-references` | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/mcp-references/light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/mcp-references/dark.webp) | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/mcp-references/compact-light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/mcp-references/compact-dark.webp) |
| Retry just the readiness check on the same operation | `/dashboard/operations/mcp-redeploy-studio-web-staging/retry` | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/retry/light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/retry/dark.webp) | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/retry/compact-light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/retry/compact-dark.webp) |
| Verify the exact pin and service readiness | `/dashboard/operations/mcp-redeploy-studio-web-staging/verified` | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verified/light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verified/dark.webp) | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verified/compact-dark.webp) |
| Railway read-back matches the approved digest | `/dashboard/operations/mcp-redeploy-studio-web-staging/verifying` | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verifying/light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verifying/dark.webp) | [Light](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verifying/compact-light.webp) · [Dark](design/mockups/dashboard/operations/mcp-redeploy-studio-web-staging/verifying/compact-dark.webp) |
| Confirm the hub settled the merge | `/dashboard/operations/merge-dns-proposals` | [Light](design/mockups/dashboard/operations/merge-dns-proposals/light.webp) · [Dark](design/mockups/dashboard/operations/merge-dns-proposals/dark.webp) | [Light](design/mockups/dashboard/operations/merge-dns-proposals/compact-light.webp) · [Dark](design/mockups/dashboard/operations/merge-dns-proposals/compact-dark.webp) |
| Verified merge provides the old link and surviving proposal | `/dashboard/operations/merge-dns-proposals/verified` | [Light](design/mockups/dashboard/operations/merge-dns-proposals/verified/light.webp) · [Dark](design/mockups/dashboard/operations/merge-dns-proposals/verified/dark.webp) | [Light](design/mockups/dashboard/operations/merge-dns-proposals/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/merge-dns-proposals/verified/compact-dark.webp) |
| Offer successor while keeping the old client active | `/dashboard/operations/offer-northline-identity-next` | [Light](design/mockups/dashboard/operations/offer-northline-identity-next/light.webp) · [Dark](design/mockups/dashboard/operations/offer-northline-identity-next/dark.webp) | [Light](design/mockups/dashboard/operations/offer-northline-identity-next/compact-light.webp) · [Dark](design/mockups/dashboard/operations/offer-northline-identity-next/compact-dark.webp) |
| CI waiting on a required GitHub check | `/dashboard/operations/prepare-studio-web-repository/ci-blocked` | [Light](design/mockups/dashboard/operations/prepare-studio-web-repository/ci-blocked/light.webp) · [Dark](design/mockups/dashboard/operations/prepare-studio-web-repository/ci-blocked/dark.webp) | [Light](design/mockups/dashboard/operations/prepare-studio-web-repository/ci-blocked/compact-light.webp) · [Dark](design/mockups/dashboard/operations/prepare-studio-web-repository/ci-blocked/compact-dark.webp) |
| Create the private repository | `/dashboard/operations/prepare-studio-web-repository` | [Light](design/mockups/dashboard/operations/prepare-studio-web-repository/light.webp) · [Dark](design/mockups/dashboard/operations/prepare-studio-web-repository/dark.webp) | [Light](design/mockups/dashboard/operations/prepare-studio-web-repository/compact-light.webp) · [Dark](design/mockups/dashboard/operations/prepare-studio-web-repository/compact-dark.webp) |
| Review the CI setup pull request | `/dashboard/operations/prepare-studio-web-repository/waiting-for-pr` | [Light](design/mockups/dashboard/operations/prepare-studio-web-repository/waiting-for-pr/light.webp) · [Dark](design/mockups/dashboard/operations/prepare-studio-web-repository/waiting-for-pr/dark.webp) | [Light](design/mockups/dashboard/operations/prepare-studio-web-repository/waiting-for-pr/compact-light.webp) · [Dark](design/mockups/dashboard/operations/prepare-studio-web-repository/waiting-for-pr/compact-dark.webp) |
| Promotion cancelled before apply | `/dashboard/operations/promote-field-notes-022/cancelled` | [Light](design/mockups/dashboard/operations/promote-field-notes-022/cancelled/light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/cancelled/dark.webp) | [Light](design/mockups/dashboard/operations/promote-field-notes-022/cancelled/compact-light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/cancelled/compact-dark.webp) |
| Apply the approved image in production | `/dashboard/operations/promote-field-notes-022` | [Light](design/mockups/dashboard/operations/promote-field-notes-022/light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/dark.webp) | [Light](design/mockups/dashboard/operations/promote-field-notes-022/compact-light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/compact-dark.webp) |
| Approval recorded and promotion queued | `/dashboard/operations/promote-field-notes-022/queued` | [Light](design/mockups/dashboard/operations/promote-field-notes-022/queued/light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/queued/dark.webp) | [Light](design/mockups/dashboard/operations/promote-field-notes-022/queued/compact-light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/queued/compact-dark.webp) |
| Reconcile after a missing Railway response | `/dashboard/operations/promote-field-notes-022/uncertain` | [Light](design/mockups/dashboard/operations/promote-field-notes-022/uncertain/light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/uncertain/dark.webp) | [Light](design/mockups/dashboard/operations/promote-field-notes-022/uncertain/compact-light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/uncertain/compact-dark.webp) |
| Verify the production image and health | `/dashboard/operations/promote-field-notes-022/verifying` | [Light](design/mockups/dashboard/operations/promote-field-notes-022/verifying/light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/verifying/dark.webp) | [Light](design/mockups/dashboard/operations/promote-field-notes-022/verifying/compact-light.webp) · [Dark](design/mockups/dashboard/operations/promote-field-notes-022/verifying/compact-dark.webp) |
| Proposal publication confirmed | `/dashboard/operations/publish-environment-proposal/published` | [Light](design/mockups/dashboard/operations/publish-environment-proposal/published/light.webp) · [Dark](design/mockups/dashboard/operations/publish-environment-proposal/published/dark.webp) | [Light](design/mockups/dashboard/operations/publish-environment-proposal/published/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-environment-proposal/published/compact-dark.webp) |
| Reconcile uncertain publication before retrying | `/dashboard/operations/publish-environment-proposal/reconciling` | [Light](design/mockups/dashboard/operations/publish-environment-proposal/reconciling/light.webp) · [Dark](design/mockups/dashboard/operations/publish-environment-proposal/reconciling/dark.webp) | [Light](design/mockups/dashboard/operations/publish-environment-proposal/reconciling/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-environment-proposal/reconciling/compact-dark.webp) |
| Wait for publisher CI to submit | `/dashboard/operations/publish-field-notes-020` | [Light](design/mockups/dashboard/operations/publish-field-notes-020/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-020/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/compact-dark.webp) |
| Uploaded digest mismatch | `/dashboard/operations/publish-field-notes-020/digest-mismatch` | [Light](design/mockups/dashboard/operations/publish-field-notes-020/digest-mismatch/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/digest-mismatch/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-020/digest-mismatch/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/digest-mismatch/compact-dark.webp) |
| Verified publication | `/dashboard/operations/publish-field-notes-020/published` | [Light](design/mockups/dashboard/operations/publish-field-notes-020/published/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/published/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-020/published/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/published/compact-dark.webp) |
| Expired upload approval | `/dashboard/operations/publish-field-notes-020/upload-expired` | [Light](design/mockups/dashboard/operations/publish-field-notes-020/upload-expired/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/upload-expired/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-020/upload-expired/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/upload-expired/compact-dark.webp) |
| Verify the submitted image and recipe | `/dashboard/operations/publish-field-notes-020/verifying` | [Light](design/mockups/dashboard/operations/publish-field-notes-020/verifying/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/verifying/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-020/verifying/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-020/verifying/compact-dark.webp) |
| OCI release awaiting its approved publisher workflow | `/dashboard/operations/publish-field-notes-023-upstream` | [Light](design/mockups/dashboard/operations/publish-field-notes-023-upstream/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-023-upstream/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-023-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-023-upstream/compact-dark.webp) |
| Platfolio registry publication and uploaded objects verified | `/dashboard/operations/publish-field-notes-023-upstream/hub-registry-verified` | [Light](design/mockups/dashboard/operations/publish-field-notes-023-upstream/hub-registry-verified/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-023-upstream/hub-registry-verified/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-023-upstream/hub-registry-verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-023-upstream/hub-registry-verified/compact-dark.webp) |
| Private upstream publication and digest verified | `/dashboard/operations/publish-field-notes-023-upstream/verified` | [Light](design/mockups/dashboard/operations/publish-field-notes-023-upstream/verified/light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-023-upstream/verified/dark.webp) | [Light](design/mockups/dashboard/operations/publish-field-notes-023-upstream/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-field-notes-023-upstream/verified/compact-dark.webp) |
| Verify publication for the selected audience | `/dashboard/operations/publish-northline-identity` | [Light](design/mockups/dashboard/operations/publish-northline-identity/light.webp) · [Dark](design/mockups/dashboard/operations/publish-northline-identity/dark.webp) | [Light](design/mockups/dashboard/operations/publish-northline-identity/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-northline-identity/compact-dark.webp) |
| Public upstream publication verified | `/dashboard/operations/publish-shared-identity-public-upstream/verified` | [Light](design/mockups/dashboard/operations/publish-shared-identity-public-upstream/verified/light.webp) · [Dark](design/mockups/dashboard/operations/publish-shared-identity-public-upstream/verified/dark.webp) | [Light](design/mockups/dashboard/operations/publish-shared-identity-public-upstream/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-shared-identity-public-upstream/verified/compact-dark.webp) |
| Source starter awaiting publisher CI | `/dashboard/operations/publish-starter-web-source` | [Light](design/mockups/dashboard/operations/publish-starter-web-source/light.webp) · [Dark](design/mockups/dashboard/operations/publish-starter-web-source/dark.webp) | [Light](design/mockups/dashboard/operations/publish-starter-web-source/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-starter-web-source/compact-dark.webp) |
| Source starter verified at the reviewed commit | `/dashboard/operations/publish-starter-web-source/verified` | [Light](design/mockups/dashboard/operations/publish-starter-web-source/verified/light.webp) · [Dark](design/mockups/dashboard/operations/publish-starter-web-source/verified/dark.webp) | [Light](design/mockups/dashboard/operations/publish-starter-web-source/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/publish-starter-web-source/verified/compact-dark.webp) |
| Hub sign-in disabled | `/dashboard/operations/reconcile-studio-hub-sign-in/disabled` | [Light](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/disabled/light.webp) · [Dark](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/disabled/dark.webp) | [Light](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/disabled/compact-light.webp) · [Dark](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/disabled/compact-dark.webp) |
| Automatic client registration | `/dashboard/operations/reconcile-studio-hub-sign-in/registering` | [Light](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/registering/light.webp) · [Dark](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/registering/dark.webp) | [Light](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/registering/compact-light.webp) · [Dark](design/mockups/dashboard/operations/reconcile-studio-hub-sign-in/registering/compact-dark.webp) |
| Check readiness and a worker read | `/dashboard/operations/recover-studio-vault/checking` | [Light](design/mockups/dashboard/operations/recover-studio-vault/checking/light.webp) · [Dark](design/mockups/dashboard/operations/recover-studio-vault/checking/dark.webp) | [Light](design/mockups/dashboard/operations/recover-studio-vault/checking/compact-light.webp) · [Dark](design/mockups/dashboard/operations/recover-studio-vault/checking/compact-dark.webp) |
| Read back the cold pull and verify health | `/dashboard/operations/redeploy-studio-web-staging` | [Light](design/mockups/dashboard/operations/redeploy-studio-web-staging/light.webp) · [Dark](design/mockups/dashboard/operations/redeploy-studio-web-staging/dark.webp) | [Light](design/mockups/dashboard/operations/redeploy-studio-web-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/redeploy-studio-web-staging/compact-dark.webp) |
| Await provider confirmation after return | `/dashboard/operations/refund-pf-1048` | [Light](design/mockups/dashboard/operations/refund-pf-1048/light.webp) · [Dark](design/mockups/dashboard/operations/refund-pf-1048/dark.webp) | [Light](design/mockups/dashboard/operations/refund-pf-1048/compact-light.webp) · [Dark](design/mockups/dashboard/operations/refund-pf-1048/compact-dark.webp) |
| Customer refund confirmed, marketplace fee return pending | `/dashboard/operations/refund-pf-1048/fee-pending` | [Light](design/mockups/dashboard/operations/refund-pf-1048/fee-pending/light.webp) · [Dark](design/mockups/dashboard/operations/refund-pf-1048/fee-pending/dark.webp) | [Light](design/mockups/dashboard/operations/refund-pf-1048/fee-pending/compact-light.webp) · [Dark](design/mockups/dashboard/operations/refund-pf-1048/fee-pending/compact-dark.webp) |
| Provider accepted removal, inventory check pending | `/dashboard/operations/remove-studio-sandbox` | [Light](design/mockups/dashboard/operations/remove-studio-sandbox/light.webp) · [Dark](design/mockups/dashboard/operations/remove-studio-sandbox/dark.webp) | [Light](design/mockups/dashboard/operations/remove-studio-sandbox/compact-light.webp) · [Dark](design/mockups/dashboard/operations/remove-studio-sandbox/compact-dark.webp) |
| Inventory unavailable after Railway accepted removal | `/dashboard/operations/remove-studio-sandbox/inventory-unavailable` | [Light](design/mockups/dashboard/operations/remove-studio-sandbox/inventory-unavailable/light.webp) · [Dark](design/mockups/dashboard/operations/remove-studio-sandbox/inventory-unavailable/dark.webp) | [Light](design/mockups/dashboard/operations/remove-studio-sandbox/inventory-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/operations/remove-studio-sandbox/inventory-unavailable/compact-dark.webp) |
| Railway confirms the original project is absent | `/dashboard/operations/remove-studio-sandbox/verified` | [Light](design/mockups/dashboard/operations/remove-studio-sandbox/verified/light.webp) · [Dark](design/mockups/dashboard/operations/remove-studio-sandbox/verified/dark.webp) | [Light](design/mockups/dashboard/operations/remove-studio-sandbox/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/remove-studio-sandbox/verified/compact-dark.webp) |
| Confirm removal from provider inventory | `/dashboard/operations/remove-workbench-staging/verified` | [Light](design/mockups/dashboard/operations/remove-workbench-staging/verified/light.webp) · [Dark](design/mockups/dashboard/operations/remove-workbench-staging/verified/dark.webp) | [Light](design/mockups/dashboard/operations/remove-workbench-staging/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/remove-workbench-staging/verified/compact-dark.webp) |
| Restore operation progress | `/dashboard/operations/restore-studio-workspace` | [Light](design/mockups/dashboard/operations/restore-studio-workspace/light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/dark.webp) | [Light](design/mockups/dashboard/operations/restore-studio-workspace/compact-light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/compact-dark.webp) |
| Restore paused until original vault seal is supplied | `/dashboard/operations/restore-studio-workspace/seal-required` | [Light](design/mockups/dashboard/operations/restore-studio-workspace/seal-required/light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/seal-required/dark.webp) | [Light](design/mockups/dashboard/operations/restore-studio-workspace/seal-required/compact-light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/seal-required/compact-dark.webp) |
| Restore verified and ready for cutover review | `/dashboard/operations/restore-studio-workspace/verified` | [Light](design/mockups/dashboard/operations/restore-studio-workspace/verified/light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/verified/dark.webp) | [Light](design/mockups/dashboard/operations/restore-studio-workspace/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/verified/compact-dark.webp) |
| Verify recovered local owner sign-in | `/dashboard/operations/restore-studio-workspace/verify` | [Light](design/mockups/dashboard/operations/restore-studio-workspace/verify/light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/verify/dark.webp) | [Light](design/mockups/dashboard/operations/restore-studio-workspace/verify/compact-light.webp) · [Dark](design/mockups/dashboard/operations/restore-studio-workspace/verify/compact-dark.webp) |
| Approve the volume swap in Railway | `/dashboard/operations/restore-workbench-staging` | [Light](design/mockups/dashboard/operations/restore-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/operations/restore-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/operations/restore-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/restore-workbench-staging/compact-dark.webp) |
| Confirm the restored environment | `/dashboard/operations/restore-workbench-staging/verified` | [Light](design/mockups/dashboard/operations/restore-workbench-staging/verified/light.webp) · [Dark](design/mockups/dashboard/operations/restore-workbench-staging/verified/dark.webp) | [Light](design/mockups/dashboard/operations/restore-workbench-staging/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/restore-workbench-staging/verified/compact-dark.webp) |
| Verify restored data and application health | `/dashboard/operations/restore-workbench-staging/verifying` | [Light](design/mockups/dashboard/operations/restore-workbench-staging/verifying/light.webp) · [Dark](design/mockups/dashboard/operations/restore-workbench-staging/verifying/dark.webp) | [Light](design/mockups/dashboard/operations/restore-workbench-staging/verifying/compact-light.webp) · [Dark](design/mockups/dashboard/operations/restore-workbench-staging/verifying/compact-dark.webp) |
| Resume the saved workloads and verify storage | `/dashboard/operations/resume-workbench-staging` | [Light](design/mockups/dashboard/operations/resume-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/operations/resume-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/operations/resume-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/operations/resume-workbench-staging/compact-dark.webp) |
| Resume verified on the same release and volume | `/dashboard/operations/resume-workbench-staging/verified` | [Light](design/mockups/dashboard/operations/resume-workbench-staging/verified/light.webp) · [Dark](design/mockups/dashboard/operations/resume-workbench-staging/verified/dark.webp) | [Light](design/mockups/dashboard/operations/resume-workbench-staging/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/resume-workbench-staging/verified/compact-dark.webp) |
| Workloads started, sign-in verification pending | `/dashboard/operations/resume-workbench-staging/verify-sign-in` | [Light](design/mockups/dashboard/operations/resume-workbench-staging/verify-sign-in/light.webp) · [Dark](design/mockups/dashboard/operations/resume-workbench-staging/verify-sign-in/dark.webp) | [Light](design/mockups/dashboard/operations/resume-workbench-staging/verify-sign-in/compact-light.webp) · [Dark](design/mockups/dashboard/operations/resume-workbench-staging/verify-sign-in/compact-dark.webp) |
| Verify and retain the OCI package | `/dashboard/operations/retain-field-notes-021` | [Light](design/mockups/dashboard/operations/retain-field-notes-021/light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-021/dark.webp) | [Light](design/mockups/dashboard/operations/retain-field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-021/compact-dark.webp) |
| Retain the exact release in the buyer’s spoke registry | `/dashboard/operations/retain-field-notes-023-private-upstream` | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/dark.webp) | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/compact-dark.webp) |
| Interrupted copy with verified objects saved | `/dashboard/operations/retain-field-notes-023-private-upstream/interrupted` | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/interrupted/light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/interrupted/dark.webp) | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/interrupted/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/interrupted/compact-dark.webp) |
| Resume the copy from its saved progress | `/dashboard/operations/retain-field-notes-023-private-upstream/resumed` | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/resumed/light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/resumed/dark.webp) | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/resumed/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/resumed/compact-dark.webp) |
| Verify an independent pull of the retained copy | `/dashboard/operations/retain-field-notes-023-private-upstream/verified` | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/verified/light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/verified/dark.webp) | [Light](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retain-field-notes-023-private-upstream/verified/compact-dark.webp) |
| Retain a public-upstream release in the workspace registry | `/dashboard/operations/retain-shared-identity-130-public-upstream` | [Light](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/light.webp) · [Dark](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/dark.webp) | [Light](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/compact-dark.webp) |
| Verify the retained Shared Identity pull | `/dashboard/operations/retain-shared-identity-130-public-upstream/verified` | [Light](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/verified/light.webp) · [Dark](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/verified/dark.webp) | [Light](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retain-shared-identity-130-public-upstream/verified/compact-dark.webp) |
| Retired contract and retained operation history | `/dashboard/operations/retire-northline-identity/verified` | [Light](design/mockups/dashboard/operations/retire-northline-identity/verified/light.webp) · [Dark](design/mockups/dashboard/operations/retire-northline-identity/verified/dark.webp) | [Light](design/mockups/dashboard/operations/retire-northline-identity/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retire-northline-identity/verified/compact-dark.webp) |
| Retry the same commit | `/dashboard/operations/retry-studio-web-build-9c1f4c2` | [Light](design/mockups/dashboard/operations/retry-studio-web-build-9c1f4c2/light.webp) · [Dark](design/mockups/dashboard/operations/retry-studio-web-build-9c1f4c2/dark.webp) | [Light](design/mockups/dashboard/operations/retry-studio-web-build-9c1f4c2/compact-light.webp) · [Dark](design/mockups/dashboard/operations/retry-studio-web-build-9c1f4c2/compact-dark.webp) |
| Publisher grant removal verified | `/dashboard/operations/revoke-field-notes-harbor-grant` | [Light](design/mockups/dashboard/operations/revoke-field-notes-harbor-grant/light.webp) · [Dark](design/mockups/dashboard/operations/revoke-field-notes-harbor-grant/dark.webp) | [Light](design/mockups/dashboard/operations/revoke-field-notes-harbor-grant/compact-light.webp) · [Dark](design/mockups/dashboard/operations/revoke-field-notes-harbor-grant/compact-dark.webp) |
| Verify denied old client and working successor | `/dashboard/operations/revoke-old-northline-workbench-client` | [Light](design/mockups/dashboard/operations/revoke-old-northline-workbench-client/light.webp) · [Dark](design/mockups/dashboard/operations/revoke-old-northline-workbench-client/dark.webp) | [Light](design/mockups/dashboard/operations/revoke-old-northline-workbench-client/compact-light.webp) · [Dark](design/mockups/dashboard/operations/revoke-old-northline-workbench-client/compact-dark.webp) |
| Verify the app denies the removed role | `/dashboard/operations/revoke-workbench-app-user/verified` | [Light](design/mockups/dashboard/operations/revoke-workbench-app-user/verified/light.webp) · [Dark](design/mockups/dashboard/operations/revoke-workbench-app-user/verified/dark.webp) | [Light](design/mockups/dashboard/operations/revoke-workbench-app-user/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/revoke-workbench-app-user/verified/compact-dark.webp) |
| Verify rollback health and digest | `/dashboard/operations/rollback-field-notes-021` | [Light](design/mockups/dashboard/operations/rollback-field-notes-021/light.webp) · [Dark](design/mockups/dashboard/operations/rollback-field-notes-021/dark.webp) | [Light](design/mockups/dashboard/operations/rollback-field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/operations/rollback-field-notes-021/compact-dark.webp) |
| Verify staging image and health | `/dashboard/operations/stage-field-notes-022` | [Light](design/mockups/dashboard/operations/stage-field-notes-022/light.webp) · [Dark](design/mockups/dashboard/operations/stage-field-notes-022/dark.webp) | [Light](design/mockups/dashboard/operations/stage-field-notes-022/compact-light.webp) · [Dark](design/mockups/dashboard/operations/stage-field-notes-022/compact-dark.webp) |
| Launch progress | `/dashboard/operations/studio-sandbox-launch` | [Light](design/mockups/dashboard/operations/studio-sandbox-launch/light.webp) · [Dark](design/mockups/dashboard/operations/studio-sandbox-launch/dark.webp) | [Light](design/mockups/dashboard/operations/studio-sandbox-launch/compact-light.webp) · [Dark](design/mockups/dashboard/operations/studio-sandbox-launch/compact-dark.webp) |
| Check the existing submission | `/dashboard/operations/studio-sandbox-launch/reconciling` | [Light](design/mockups/dashboard/operations/studio-sandbox-launch/reconciling/light.webp) · [Dark](design/mockups/dashboard/operations/studio-sandbox-launch/reconciling/dark.webp) | [Light](design/mockups/dashboard/operations/studio-sandbox-launch/reconciling/compact-light.webp) · [Dark](design/mockups/dashboard/operations/studio-sandbox-launch/reconciling/compact-dark.webp) |
| Apply the package to the original project | `/dashboard/operations/update-studio-sandbox` | [Light](design/mockups/dashboard/operations/update-studio-sandbox/light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/dark.webp) | [Light](design/mockups/dashboard/operations/update-studio-sandbox/compact-light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/compact-dark.webp) |
| Completed update operation | `/dashboard/operations/update-studio-sandbox/complete` | [Light](design/mockups/dashboard/operations/update-studio-sandbox/complete/light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/complete/dark.webp) | [Light](design/mockups/dashboard/operations/update-studio-sandbox/complete/compact-light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/complete/compact-dark.webp) |
| Site and API verified, local owner check pending | `/dashboard/operations/update-studio-sandbox/verify-local` | [Light](design/mockups/dashboard/operations/update-studio-sandbox/verify-local/light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/verify-local/dark.webp) | [Light](design/mockups/dashboard/operations/update-studio-sandbox/verify-local/compact-light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/verify-local/compact-dark.webp) |
| Wait for production publication evidence | `/dashboard/operations/verify-dns-proposal-release` | [Light](design/mockups/dashboard/operations/verify-dns-proposal-release/light.webp) · [Dark](design/mockups/dashboard/operations/verify-dns-proposal-release/dark.webp) | [Light](design/mockups/dashboard/operations/verify-dns-proposal-release/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-dns-proposal-release/compact-dark.webp) |
| Verified publication ready to record as delivered | `/dashboard/operations/verify-dns-proposal-release/confirmed` | [Light](design/mockups/dashboard/operations/verify-dns-proposal-release/confirmed/light.webp) · [Dark](design/mockups/dashboard/operations/verify-dns-proposal-release/confirmed/dark.webp) | [Light](design/mockups/dashboard/operations/verify-dns-proposal-release/confirmed/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-dns-proposal-release/confirmed/compact-dark.webp) |
| Verify worker and Railway pull access | `/dashboard/operations/verify-existing-registry` | [Light](design/mockups/dashboard/operations/verify-existing-registry/light.webp) · [Dark](design/mockups/dashboard/operations/verify-existing-registry/dark.webp) | [Light](design/mockups/dashboard/operations/verify-existing-registry/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-existing-registry/compact-dark.webp) |
| Worker pull matches, Railway pull is blocked | `/dashboard/operations/verify-existing-registry/unreachable` | [Light](design/mockups/dashboard/operations/verify-existing-registry/unreachable/light.webp) · [Dark](design/mockups/dashboard/operations/verify-existing-registry/unreachable/dark.webp) | [Light](design/mockups/dashboard/operations/verify-existing-registry/unreachable/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-existing-registry/unreachable/compact-dark.webp) |
| Both verified pulls resolve the pinned digest | `/dashboard/operations/verify-existing-registry/verified` | [Light](design/mockups/dashboard/operations/verify-existing-registry/verified/light.webp) · [Dark](design/mockups/dashboard/operations/verify-existing-registry/verified/dark.webp) | [Light](design/mockups/dashboard/operations/verify-existing-registry/verified/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-existing-registry/verified/compact-dark.webp) |
| Pending SMTP verification | `/dashboard/operations/verify-installation-relay` | [Light](design/mockups/dashboard/operations/verify-installation-relay/light.webp) · [Dark](design/mockups/dashboard/operations/verify-installation-relay/dark.webp) | [Light](design/mockups/dashboard/operations/verify-installation-relay/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-installation-relay/compact-dark.webp) |
| Replacement SMTP rejected | `/dashboard/operations/verify-installation-relay/failed` | [Light](design/mockups/dashboard/operations/verify-installation-relay/failed/light.webp) · [Dark](design/mockups/dashboard/operations/verify-installation-relay/failed/dark.webp) | [Light](design/mockups/dashboard/operations/verify-installation-relay/failed/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-installation-relay/failed/compact-dark.webp) |
| Verify backup policy and connection | `/dashboard/operations/verify-studio-backup-policy` | [Light](design/mockups/dashboard/operations/verify-studio-backup-policy/light.webp) · [Dark](design/mockups/dashboard/operations/verify-studio-backup-policy/dark.webp) | [Light](design/mockups/dashboard/operations/verify-studio-backup-policy/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-studio-backup-policy/compact-dark.webp) |
| Verify the recipe and container images | `/dashboard/operations/verify-workbench-040` | [Light](design/mockups/dashboard/operations/verify-workbench-040/light.webp) · [Dark](design/mockups/dashboard/operations/verify-workbench-040/dark.webp) | [Light](design/mockups/dashboard/operations/verify-workbench-040/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-workbench-040/compact-dark.webp) |
| Verify the successor and its app role | `/dashboard/operations/verify-workbench-identity-next` | [Light](design/mockups/dashboard/operations/verify-workbench-identity-next/light.webp) · [Dark](design/mockups/dashboard/operations/verify-workbench-identity-next/dark.webp) | [Light](design/mockups/dashboard/operations/verify-workbench-identity-next/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-workbench-identity-next/compact-dark.webp) |
| Wrong role blocks cutover | `/dashboard/operations/verify-workbench-identity-next/role-mismatch` | [Light](design/mockups/dashboard/operations/verify-workbench-identity-next/role-mismatch/light.webp) · [Dark](design/mockups/dashboard/operations/verify-workbench-identity-next/role-mismatch/dark.webp) | [Light](design/mockups/dashboard/operations/verify-workbench-identity-next/role-mismatch/compact-light.webp) · [Dark](design/mockups/dashboard/operations/verify-workbench-identity-next/role-mismatch/compact-dark.webp) |

##### Draft · Workspace update progress and verification

Proposed states for `/dashboard/operations/{operationId}`. [Workspace update workflow](#26-update-the-spoke-itself)

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Applying the approved release | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/dark.webp) | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/compact-light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/compact-dark.webp) |
| Saved operation waiting for Railway | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/reauthorize/light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/reauthorize/dark.webp) | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/reauthorize/compact-light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/reauthorize/compact-dark.webp) |
| Provider verified, local owner check due | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/verify-local/light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/verify-local/dark.webp) | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/verify-local/compact-light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/verify-local/compact-dark.webp) |
| Workspace update verified | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/complete/light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/complete/dark.webp) | [Light](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/complete/compact-light.webp) · [Dark](design/mockups/dashboard/operations/update-studio-sandbox/from-spoke/complete/compact-dark.webp) |


### Hub workspaces and commerce

#### new-spoke

[Integration workflow mockups](design/mockups/README.md#railway-hub-launch)

[Draft launch using an approved Server runner](#hub-server-runners-draft)

**Launch private Platfolio** · `/dashboard/teams/{teamSlug}/spokes/new` · [Sitemap route](sitemap.yaml#L494)

**Placement and access** `hub` · `team_owner`

**Workflows** [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

The hub launches one production-only private workspace. It uses the pinned Platfolio package and a reviewed provider scope.

**Parent** [Team overview](#team)

**OpenAPI operations** [`listSpokePackages`](openapi.yaml#L1708) · [`getSpokePackage`](openapi.yaml#L1739) · [`listConnections`](openapi.yaml#L2516) · [`beginConnection`](openapi.yaml#L2547) · [`planSpokeChange`](openapi.yaml#L1830)

**MCP tools pointing to this surface** [`platfolio_list_spoke_packages`](mcp.yaml#L543) · [`platfolio_plan_spoke_change`](mcp.yaml#L1863)

**MCP tools bound to the same operation** [`platfolio_list_connections`](mcp.yaml#L420) · [`platfolio_get_spoke_package`](mcp.yaml#L574)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Configure the workspace | `/dashboard/teams/fractalsynapse/spokes/new` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/compact-dark.webp) |
| Connect Railway when needed | `/dashboard/teams/fractalsynapse/spokes/new/connect-railway` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/connect-railway/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/connect-railway/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/new/connect-railway/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/new/connect-railway/compact-dark.webp) |

#### spoke

[Integration workflow mockups](design/mockups/README.md#railway-hub-launch)

[Draft Server runner deployment and update evidence](#hub-server-runners-draft)

**Private Platfolio** · `/dashboard/teams/{teamSlug}/spokes/{spokeId}` · [Sitemap route](sitemap.yaml#L504)

**Placement and access** `hub` · `team_member` · changes `team_owner`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2 Complete first sign-in, mail, and vault readiness](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.6 Update the spoke itself](#26-update-the-spoke-itself) · [7.6 Permanently remove an app or private installation](#76-permanently-remove-an-app-or-private-installation) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [10.3 Release the hub and rehearse a deployment before promotion](#103-release-the-hub-and-rehearse-a-deployment-before-promotion)

**Parent** [Team overview](#team)

**OpenAPI operations** [`getSpoke`](openapi.yaml#L1800) · [`getSpokePackage`](openapi.yaml#L1739) · [`revealSpokeBootstrap`](openapi.yaml#L1857) · [`planSpokeChange`](openapi.yaml#L1830)

**MCP tools pointing to this surface** [`platfolio_get_spoke_package`](mcp.yaml#L574) · [`platfolio_get_spoke`](mcp.yaml#L636)

**MCP tools bound to the same operation** [`platfolio_plan_spoke_change`](mcp.yaml#L1863)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Installed workspace and lifecycle entry | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/active` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/active/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/active/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/active/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/active/compact-dark.webp) |
| Blocked launch record | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/blocked` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/blocked/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/blocked/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/blocked/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/blocked/compact-dark.webp) |
| Workspace ready for first sign-in | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/compact-dark.webp) |
| Reveal the temporary owner credential | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/first-sign-in` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/first-sign-in/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/first-sign-in/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/first-sign-in/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/first-sign-in/compact-dark.webp) |
| Reconnect the original Railway workspace | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/reconnect` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/reconnect/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/reconnect/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/reconnect/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/reconnect/compact-dark.webp) |
| Resume the same removal from the workspace record | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/removal-pending` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/removal-pending/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/removal-pending/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/removal-pending/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/removal-pending/compact-dark.webp) |
| Resume after confirmation | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/resume` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/resume/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/resume/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/resume/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/resume/compact-dark.webp) |
| Retired workspace history | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/retired` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/retired/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/retired/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/retired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/retired/compact-dark.webp) |
| Updated workspace record | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/updated` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/updated/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/updated/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/updated/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/updated/compact-dark.webp) |

#### spoke-domains

[Integration workflow mockups](design/mockups/README.md#railway-hub-launch)

**Workspace domains** · `/dashboard/teams/{teamSlug}/spokes/{spokeId}/domains` · [Sitemap route](sitemap.yaml#L486)

**Placement and access** `hub` · `team_owner` · feature `custom_domains`

**Workflows** [2.1 Launch or resume a spoke from the hub](#21-launch-or-resume-a-spoke-from-the-hub) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains)

**Parent** [Private Platfolio](#spoke)

**OpenAPI operations** [`listSpokeDomains`](openapi.yaml#L1896) · [`planSpokeDomain`](openapi.yaml#L1928) · [`probeSpokeDomain`](openapi.yaml#L1976)

**MCP tools pointing to this surface** [`platfolio_list_spoke_domains`](mcp.yaml#L659) · [`platfolio_plan_spoke_domain`](mcp.yaml#L1872)

The workspace page groups the four active addresses in one **Current service URLs** disclosure. Each attached service shows DNS, HTTPS, and endpoint evidence alongside compact records and its next action. Site also shows sign-in verification. The attachment form follows the configured services.

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Add a custom domain | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/add` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/add/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/add/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/add/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/add/compact-dark.webp) |
| Copy the provider’s DNS records | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/compact-dark.webp) |
| DNS verified and HTTPS issuing | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/https-issuing` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/https-issuing/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/https-issuing/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/https-issuing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/https-issuing/compact-dark.webp) |
| Site and sign-in verified on the custom address | `/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/verified` | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/verified/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/verified/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains/verified/compact-dark.webp) |

#### hub-publishing

[Integration store mockups](design/mockups/README.md#integration-publisher-and-reviewer-journeys)

[Integration package submission draft](design/mockups/README.md#publish-an-integration-for-review)

**Publishing** · `/dashboard/teams/{teamSlug}/publishing` · [Sitemap route](sitemap.yaml#L494)

**Placement and access** `hub` · `team_member`

**Workflows** [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source)

The hub uses the team’s Publishing path for published results and status. The spoke path at the same address owns drafts and source.

**Parent** [Team overview](#team)

**OpenAPI operations** [`listHubPublishing`](openapi.yaml#L6728)

**Related OpenAPI operations** [`acceptPublication`](openapi.yaml#L5962)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Publishing | `/dashboard/teams/fractalsynapse/publishing` | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/compact-dark.webp) |
| Published release on the hub team | `/dashboard/teams/fractalsynapse/publishing/published` | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/published/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/published/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/publishing/published/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/publishing/published/compact-dark.webp) |

#### orders

**Orders** · `/dashboard/teams/{teamSlug}/orders` · [Sitemap route](sitemap.yaml#L503)

**Placement and access** `hub` · `team_owner` · feature `commerce`

**Workflows** [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem) · [8.6 Connect a seller and reconcile sales](#86-connect-a-seller-and-reconcile-sales)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listOrders`](openapi.yaml#L6152) · [`quoteOffer`](openapi.yaml#L5990) · [`startCheckout`](openapi.yaml#L6185)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Orders · sandbox | `/dashboard/teams/fractalsynapse/orders` | [Light](design/mockups/dashboard/teams/fractalsynapse/orders/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/orders/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/orders/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/orders/compact-dark.webp) |
| Find an active update plan in Orders | `/dashboard/teams/harbor-studio/orders` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/compact-dark.webp) |

#### order

**Order and access** · `/dashboard/teams/{teamSlug}/orders/{orderId}` · [Sitemap route](sitemap.yaml#L511)

**Placement and access** `hub` · `team_owner` · feature `commerce`

**Workflows** [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem) · [8.6 Connect a seller and reconcile sales](#86-connect-a-seller-and-reconcile-sales)

**Parent** [Orders](#orders)

**OpenAPI operations** [`getOrder`](openapi.yaml#L6233) · [`reconcileOrder`](openapi.yaml#L6347) · [`startCheckout`](openapi.yaml#L6185) · [`listOrderInvoices`](openapi.yaml#L6272) · [`quoteOffer`](openapi.yaml#L5990) · [`planCoverageRenewal`](openapi.yaml#L6306)

**Related OpenAPI operations** [`receiveStripeEvent`](openapi.yaml#L6664) · [`receiveConnectEvent`](openapi.yaml#L6696)

**MCP tools pointing to this surface** [`platfolio_get_order`](mcp.yaml#L1493)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Already acquired by this team | `/dashboard/teams/harbor-studio/orders/already-acquired` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/already-acquired/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/already-acquired/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/already-acquired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/already-acquired/compact-dark.webp) |
| Acquired release after update coverage ends | `/dashboard/teams/harbor-studio/orders/pf-1042/coverage-ended` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/coverage-ended/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/coverage-ended/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/coverage-ended/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/coverage-ended/compact-dark.webp) |
| Checkout expired | `/dashboard/teams/harbor-studio/orders/pf-1042/expired` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/expired/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/expired/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/expired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/expired/compact-dark.webp) |
| Resume an open Stripe Checkout session | `/dashboard/teams/harbor-studio/orders/pf-1042/open` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/open/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/open/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/open/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/open/compact-dark.webp) |
| Payment verified, release still preparing | `/dashboard/teams/harbor-studio/orders/pf-1042/paid` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/paid/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/paid/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/paid/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/paid/compact-dark.webp) |
| Confirm payment after returning from Stripe | `/dashboard/teams/harbor-studio/orders/pf-1042/processing` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/processing/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/processing/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/processing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/processing/compact-dark.webp) |
| Purchased release ready to open in the private workspace | `/dashboard/teams/harbor-studio/orders/pf-1042/purchased` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/purchased/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/purchased/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/purchased/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/purchased/compact-dark.webp) |
| Refunded order | `/dashboard/teams/harbor-studio/orders/pf-1042/refunded` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/refunded/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/refunded/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/refunded/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1042/refunded/compact-dark.webp) |
| See the next charge and paid-through date | `/dashboard/teams/harbor-studio/orders/pf-1051/active` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/active/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/active/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/active/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/active/compact-dark.webp) |
| Auto-renewal off, paid coverage still active | `/dashboard/teams/harbor-studio/orders/pf-1051/canceled` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/canceled/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/canceled/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/canceled/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/canceled/compact-dark.webp) |
| Recover a missed monthly payment | `/dashboard/teams/harbor-studio/orders/pf-1051/payment-due` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-due/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-due/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-due/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-due/compact-dark.webp) |
| Payment recovered and update access restored | `/dashboard/teams/harbor-studio/orders/pf-1051/payment-recovered` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-recovered/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-recovered/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-recovered/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1051/payment-recovered/compact-dark.webp) |
| Track the confirmed renewal | `/dashboard/teams/harbor-studio/orders/pf-1059/renewed` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1059/renewed/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1059/renewed/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1059/renewed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1059/renewed/compact-dark.webp) |
| Payment confirmed, service access preparing | `/dashboard/teams/harbor-studio/orders/pf-1062/service-processing` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-processing/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-processing/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-processing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-processing/compact-dark.webp) |
| Service access recorded on the order | `/dashboard/teams/harbor-studio/orders/pf-1062/service-ready` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-ready/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-ready/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-ready/compact-dark.webp) |
| Request the paid service | `/dashboard/teams/harbor-studio/orders/pf-1062/service-request` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-request/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-request/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-request/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/pf-1062/service-request/compact-dark.webp) |
| Buy a new one-time update window | `/dashboard/teams/harbor-studio/orders/renewal` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/renewal/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/renewal/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/renewal/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/renewal/compact-dark.webp) |
| Choose auto-renewing coverage | `/dashboard/teams/harbor-studio/orders/review-renewing` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/review-renewing/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/review-renewing/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/review-renewing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/review-renewing/compact-dark.webp) |
| Review the purchase | `/dashboard/teams/harbor-studio/orders/review-workbench-service` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/review-workbench-service/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/review-workbench-service/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/review-workbench-service/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/review-workbench-service/compact-dark.webp) |
| Choose one-time coverage | `/dashboard/teams/harbor-studio/orders/review` | [Light](design/mockups/dashboard/teams/harbor-studio/orders/review/light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/review/dark.webp) | [Light](design/mockups/dashboard/teams/harbor-studio/orders/review/compact-light.webp) · [Dark](design/mockups/dashboard/teams/harbor-studio/orders/review/compact-dark.webp) |

#### subscriptions

**Development subscriptions** · `/dashboard/teams/{teamSlug}/development` · [Sitemap route](sitemap.yaml#L523)

**Placement and access** `hub` · `team_owner` · feature `commerce`

**Workflows** [9.3 Subscribe to development, allocate credits, and publish contributor recognition](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listSubscriptions`](openapi.yaml#L6386) · [`planSubscription`](openapi.yaml#L6420) · [`getTeamCredits`](openapi.yaml#L7044) · [`setContributor`](openapi.yaml#L7270)

**Related OpenAPI operations** [`receiveStripeEvent`](openapi.yaml#L6664)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Select next month’s capacity | `/dashboard/teams/fractalsynapse/development/change-capacity` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/change-capacity/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/change-capacity/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/change-capacity/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/change-capacity/compact-dark.webp) |
| Capacity change scheduled | `/dashboard/teams/fractalsynapse/development/changed` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/changed/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/changed/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/changed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/changed/compact-dark.webp) |
| Choose monthly capacity | `/dashboard/teams/fractalsynapse/development/choose-plan` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/choose-plan/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/choose-plan/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/choose-plan/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/choose-plan/compact-dark.webp) |
| Subscription and current credit budget | `/dashboard/teams/fractalsynapse/development` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/compact-dark.webp) |
| Contributor profile published | `/dashboard/teams/fractalsynapse/development/contributor-published` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/contributor-published/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/contributor-published/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/contributor-published/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/contributor-published/compact-dark.webp) |
| Preview public contributor profile | `/dashboard/teams/fractalsynapse/development/contributor` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/contributor/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/contributor/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/contributor/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/contributor/compact-dark.webp) |
| Renewal stopped, current credits remain | `/dashboard/teams/fractalsynapse/development/ending` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/ending/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/ending/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/ending/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/ending/compact-dark.webp) |
| Paid invoice and granted credits | `/dashboard/teams/fractalsynapse/development/invoice-december` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoice-december/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoice-december/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoice-december/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoice-december/compact-dark.webp) |
| Recovered invoice and January budget | `/dashboard/teams/fractalsynapse/development/invoice-recovered` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoice-recovered/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoice-recovered/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoice-recovered/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoice-recovered/compact-dark.webp) |
| Refunded invoice and credit history | `/dashboard/teams/fractalsynapse/development/invoice-refunded` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoice-refunded/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoice-refunded/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoice-refunded/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoice-refunded/compact-dark.webp) |
| Invoice history | `/dashboard/teams/fractalsynapse/development/invoices` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoices/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoices/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/invoices/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/invoices/compact-dark.webp) |
| First-time subscription | `/dashboard/teams/fractalsynapse/development/new` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/new/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/new/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/new/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/new/compact-dark.webp) |
| Failed renewal and Stripe payment recovery | `/dashboard/teams/fractalsynapse/development/payment-due` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/payment-due/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/payment-due/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/payment-due/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/payment-due/compact-dark.webp) |
| First invoice scheduled | `/dashboard/teams/fractalsynapse/development/scheduled` | [Light](design/mockups/dashboard/teams/fractalsynapse/development/scheduled/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/scheduled/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/development/scheduled/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/development/scheduled/compact-dark.webp) |

#### seller

**Seller and offers** · `/dashboard/teams/{teamSlug}/seller` · [Sitemap route](sitemap.yaml#L531)

**Placement and access** `hub` · `team_owner` · feature `commerce`

**Workflows** [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.6 Connect a seller and reconcile sales](#86-connect-a-seller-and-reconcile-sales)

**Parent** [Hub publishing](#hub-publishing)

**OpenAPI operations** [`getSeller`](openapi.yaml#L6468) · [`beginSellerOnboarding`](openapi.yaml#L6500) · [`listSellerOffers`](openapi.yaml#L6028) · [`draftOffer`](openapi.yaml#L6061) · [`planOfferChange`](openapi.yaml#L6108) · [`listSellerSettlements`](openapi.yaml#L6543) · [`planRefund`](openapi.yaml#L6581) · [`planSellerDisconnect`](openapi.yaml#L6625)

**Related OpenAPI operations** [`receiveConnectEvent`](openapi.yaml#L6696)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Active pricing and cancellation terms | `/dashboard/teams/fractalsynapse/seller/active-offer` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/active-offer/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/active-offer/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/active-offer/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/active-offer/compact-dark.webp) |
| Seller and offers with both pricing plans | `/dashboard/teams/fractalsynapse/seller` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/compact-dark.webp) |
| Hand off to Stripe onboarding | `/dashboard/teams/fractalsynapse/seller/connect` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/connect/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/connect/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/connect/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/connect/compact-dark.webp) |
| Disconnected with sale history available | `/dashboard/teams/fractalsynapse/seller/disconnected` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/disconnected/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/disconnected/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/disconnected/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/disconnected/compact-dark.webp) |
| Open dispute with response deadline | `/dashboard/teams/fractalsynapse/seller/disputed-sale` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/disputed-sale/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/disputed-sale/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/disputed-sale/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/disputed-sale/compact-dark.webp) |
| Saved offer draft | `/dashboard/teams/fractalsynapse/seller/draft-saved` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/draft-saved/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/draft-saved/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/draft-saved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/draft-saved/compact-dark.webp) |
| Sales needing review | `/dashboard/teams/fractalsynapse/seller/financial-exceptions` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/financial-exceptions/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/financial-exceptions/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/financial-exceptions/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/financial-exceptions/compact-dark.webp) |
| Manage paused offers | `/dashboard/teams/fractalsynapse/seller/manage-paused-offers` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/manage-paused-offers/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/manage-paused-offers/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/manage-paused-offers/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/manage-paused-offers/compact-dark.webp) |
| Manage platform offers | `/dashboard/teams/fractalsynapse/seller/manage-platform-offers` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/manage-platform-offers/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/manage-platform-offers/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/manage-platform-offers/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/manage-platform-offers/compact-dark.webp) |
| Set one-time and auto-renewing platform pricing | `/dashboard/teams/fractalsynapse/seller/new-offer` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/new-offer/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/new-offer/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/new-offer/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/new-offer/compact-dark.webp) |
| Draft a project service offer | `/dashboard/teams/fractalsynapse/seller/new-service-offer` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/new-service-offer/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/new-service-offer/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/new-service-offer/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/new-service-offer/compact-dark.webp) |
| Stripe connection needed | `/dashboard/teams/fractalsynapse/seller/not-connected` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/not-connected/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/not-connected/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/not-connected/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/not-connected/compact-dark.webp) |
| Both Field Notes plans paused | `/dashboard/teams/fractalsynapse/seller/offer-paused` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/offer-paused/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/offer-paused/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/offer-paused/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/offer-paused/compact-dark.webp) |
| Partial refund and fee return reconciled | `/dashboard/teams/fractalsynapse/seller/partial-confirmed` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/partial-confirmed/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/partial-confirmed/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/partial-confirmed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/partial-confirmed/compact-dark.webp) |
| Partial refund awaiting provider confirmation | `/dashboard/teams/fractalsynapse/seller/partial-pending` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/partial-pending/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/partial-pending/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/partial-pending/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/partial-pending/compact-dark.webp) |
| Payout 231 with included orders | `/dashboard/teams/fractalsynapse/seller/payouts/231` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/231/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/231/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/231/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/231/compact-dark.webp) |
| Payout activity | `/dashboard/teams/fractalsynapse/seller/payouts` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/payouts/compact-dark.webp) |
| Connection verified, offer draft ready to review | `/dashboard/teams/fractalsynapse/seller/ready` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/ready/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/ready/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/ready/compact-dark.webp) |
| Resume outstanding Stripe requirements | `/dashboard/teams/fractalsynapse/seller/requirements-due` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/requirements-due/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/requirements-due/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/requirements-due/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/requirements-due/compact-dark.webp) |
| Seller temporarily restricted | `/dashboard/teams/fractalsynapse/seller/restricted` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/restricted/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/restricted/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/restricted/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/restricted/compact-dark.webp) |
| Stripe verification resolved | `/dashboard/teams/fractalsynapse/seller/reverified` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/reverified/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/reverified/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/reverified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/reverified/compact-dark.webp) |
| Sales and status filter | `/dashboard/teams/fractalsynapse/seller/sales` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/compact-dark.webp) |
| Harbor Studio order PF-1042 and fee breakdown | `/dashboard/teams/fractalsynapse/seller/sales/pf-1042` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1042/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1042/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1042/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1042/compact-dark.webp) |
| Cedar Studio order PF-1048 before refund | `/dashboard/teams/fractalsynapse/seller/sales/pf-1048` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/compact-dark.webp) |
| Refund and marketplace fee return reconciled | `/dashboard/teams/fractalsynapse/seller/sales/pf-1048/refunded` | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/refunded/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/refunded/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/refunded/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/seller/sales/pf-1048/refunded/compact-dark.webp) |

### Spoke apps and environments

#### apps

**Apps** · `/dashboard/teams/{teamSlug}/apps` · [Sitemap route](sitemap.yaml#L550)

**Placement and access** `spoke` · `team_member`

**Workflows** [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listApps`](openapi.yaml#L2931)

**MCP tools pointing to this surface** [`platfolio_list_apps`](mcp.yaml#L697)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Apps | `/dashboard/teams/product-engineering/apps` | [Light](design/mockups/dashboard/teams/product-engineering/apps/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/compact-dark.webp) |
| Team Apps shows the latest work per environment | `/dashboard/teams/product-engineering/apps/deployment-work` | [Light](design/mockups/dashboard/teams/product-engineering/apps/deployment-work/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/deployment-work/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/deployment-work/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/deployment-work/compact-dark.webp) |

#### app-new

[Integration workflow mockups](design/mockups/README.md#github-source-build-and-registry)

[Tagged file discovery, optional upload, and invalid-file recovery · Draft](#proposed-maintainer-hosting-defaults)

[Compose-to-release candidate and mockups](#proposed-compose-to-release-contract)

**Add app** · `/dashboard/teams/{teamSlug}/apps/new` · [Sitemap route](sitemap.yaml#L558)

**Placement and access** `spoke` · `team_owner`

**Workflows** [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer)

**Parent** [Apps](#apps)

**OpenAPI operations** [`listPlatforms`](openapi.yaml#L5118) · [`resolveApp`](openapi.yaml#L3007) · [`listConnections`](openapi.yaml#L2516) · [`prepareApp`](openapi.yaml#L3076) · [`getReceipt`](openapi.yaml#L5317) · [`acquireRelease`](openapi.yaml#L5270) · [`retainRelease`](openapi.yaml#L5376) · [`getRetainedRelease`](openapi.yaml#L5347) · [`getAppDeploymentDefinition`](openapi.yaml#L3178) · [`getAppComposeSource`](openapi.yaml#L3243) · [`getHostingMappings`](openapi.yaml#L3587) · [`setHostingMappings`](openapi.yaml#L3615)

**Related OpenAPI operations** [`issueSpokeReceipt`](openapi.yaml#L5805) · [`completeIntegration`](openapi.yaml#L2657)

**MCP tools pointing to this surface** [`platfolio_prepare_app_draft`](mcp.yaml#L2302) · [`platfolio_get_app_deployment_definition`](mcp.yaml#L975)

**MCP tools bound to the same operation** [`platfolio_list_platforms`](mcp.yaml#L230) · [`platfolio_list_connections`](mcp.yaml#L420) · [`platfolio_get_receipt`](mcp.yaml#L1340) · [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_retain_acquired_release`](mcp.yaml#L2235)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Choose a source | `/dashboard/teams/product-engineering/apps/new` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/compact-dark.webp) |
| Select a GitHub repository and Compose file | `/dashboard/teams/product-engineering/apps/new/compose` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/compose/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/compose/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/compose/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/compose/compact-dark.webp) |
| Required database mapping still missing | `/dashboard/teams/product-engineering/apps/new/configure-compose-unmapped` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose-unmapped/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose-unmapped/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose-unmapped/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose-unmapped/compact-dark.webp) |
| Source alongside editable hosting settings | `/dashboard/teams/product-engineering/apps/new/configure-compose` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-compose/compact-dark.webp) |
| Configure a marketplace app | `/dashboard/teams/product-engineering/apps/new/configure-market` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-market/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-market/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-market/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-market/compact-dark.webp) |
| Configure the first staging build | `/dashboard/teams/product-engineering/apps/new/configure-studio-web` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-studio-web/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-studio-web/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/configure-studio-web/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/configure-studio-web/compact-dark.webp) |
| Upload a Compose file | `/dashboard/teams/product-engineering/apps/new/file` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/file/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/file/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/file/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/file/compact-dark.webp) |
| Connect Railway if a usable connection is missing | `/dashboard/teams/product-engineering/apps/new/hosting` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/hosting/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/hosting/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/hosting/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/hosting/compact-dark.webp) |
| Inspect services from an uploaded file | `/dashboard/teams/product-engineering/apps/new/inspect-file` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/inspect-file/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/inspect-file/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/inspect-file/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/inspect-file/compact-dark.webp) |
| Inspect detected services | `/dashboard/teams/product-engineering/apps/new/inspect` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/inspect/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/inspect/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/inspect/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/inspect/compact-dark.webp) |
| Acquire and verify the free release | `/dashboard/teams/product-engineering/apps/new/market` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/market/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/market/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/market/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/market/compact-dark.webp) |
| Configure the purchased app | `/dashboard/teams/product-engineering/apps/new/paid-release` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/paid-release/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/paid-release/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/paid-release/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/paid-release/compact-dark.webp) |
| Choose the destination repository for the starter | `/dashboard/teams/product-engineering/apps/new/starter` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/starter/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/starter/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/starter/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/starter/compact-dark.webp) |
| Find the service blocked by the hosting target | `/dashboard/teams/product-engineering/apps/new/unsupported` | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/unsupported/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/unsupported/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/new/unsupported/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/new/unsupported/compact-dark.webp) |

#### app

**Overview** · `/dashboard/teams/{teamSlug}/apps/{appSlug}` · [Sitemap route](sitemap.yaml#L584)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.4 Change application-specific settings](#44-change-application-specific-settings) · [5.1 Expose and share a service contract](#51-expose-and-share-a-service-contract) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [5.6 Offer sign-in or registration to an app's own users](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [6.5 Promote the verified candidate to production](#65-promote-the-verified-candidate-to-production) · [7.1 Roll back an image-only change](#71-roll-back-an-image-only-change) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

**Parent** [Apps](#apps)

**OpenAPI operations** [`resolveApp`](openapi.yaml#L3007) · [`getApp`](openapi.yaml#L3037) · [`listEnvironments`](openapi.yaml#L3121) · [`createEnvironment`](openapi.yaml#L3152)

**MCP tools pointing to this surface** [`platfolio_get_app`](mcp.yaml#L730) · [`platfolio_list_environments`](mcp.yaml#L760)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Repository and verified CI workflow ready | `/dashboard/teams/product-engineering/apps/studio-web/source-ready` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/source-ready/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/source-ready/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/source-ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/source-ready/compact-dark.webp) |
| Studio Workbench after its first deployment | `/dashboard/teams/product-engineering/apps/studio-workbench` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/compact-dark.webp) |
| Workbench overview with production and staging | `/dashboard/teams/product-engineering/apps/workbench` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/compact-dark.webp) |

#### app-dependencies

**Dependencies** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/dependencies` · [Sitemap route](sitemap.yaml#L592)

**Placement and access** `spoke` · `team_member`

**Workflows** [5.1 Expose and share a service contract](#51-expose-and-share-a-service-contract) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3 Bind a consumer and verify connectivity](#53-bind-a-consumer-and-verify-connectivity) · [5.4 Replace, revoke, or retire a shared service](#54-replace-revoke-or-retire-a-shared-service)

**Parent** [App overview](#app)

**OpenAPI operations** [`getApp`](openapi.yaml#L3037) · [`listEnvironments`](openapi.yaml#L3121)

**MCP tools pointing to this surface** —

**MCP tools bound to the same operation** [`platfolio_get_app`](mcp.yaml#L730) · [`platfolio_list_environments`](mcp.yaml#L760)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Choose an environment for Dependencies | `/dashboard/teams/product-engineering/apps/workbench/dependencies` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/dependencies/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/dependencies/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/dependencies/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/dependencies/compact-dark.webp) |

#### team-deployments

**Deployments** · `/dashboard/teams/{teamSlug}/deployments` · [Sitemap route](sitemap.yaml#L600)

**Placement and access** `spoke` · `team_member`

**Workflows** [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.2 Inspect or retry a build or deployment](#42-inspect-or-retry-a-build-or-deployment) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listDeployments`](openapi.yaml#L3637)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Team Deployments shows both completed and blocked work | `/dashboard/teams/product-engineering/deployments/across-environments` | [Light](design/mockups/dashboard/teams/product-engineering/deployments/across-environments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/across-environments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/deployments/across-environments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/across-environments/compact-dark.webp) |
| Deployments | `/dashboard/teams/product-engineering/deployments` | [Light](design/mockups/dashboard/teams/product-engineering/deployments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/deployments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/compact-dark.webp) |
| Keep the filters visible when a combination has no results | `/dashboard/teams/product-engineering/deployments/no-matching-deployments` | [Light](design/mockups/dashboard/teams/product-engineering/deployments/no-matching-deployments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/no-matching-deployments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/deployments/no-matching-deployments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/no-matching-deployments/compact-dark.webp) |
| Show only staging work needing attention | `/dashboard/teams/product-engineering/deployments/staging-needs-attention` | [Light](design/mockups/dashboard/teams/product-engineering/deployments/staging-needs-attention/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/staging-needs-attention/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/deployments/staging-needs-attention/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/staging-needs-attention/compact-dark.webp) |
| Open the pending agent redeploy in Deployments | `/dashboard/teams/product-engineering/deployments/studio-web-staging` | [Light](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/compact-dark.webp) |
| Return to the exact Studio Web filters after verification | `/dashboard/teams/product-engineering/deployments/studio-web-staging/verified` | [Light](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/verified/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/verified/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/studio-web-staging/verified/compact-dark.webp) |
| Watch Workbench Production and Staging together | `/dashboard/teams/product-engineering/deployments/workbench-across-environments` | [Light](design/mockups/dashboard/teams/product-engineering/deployments/workbench-across-environments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/workbench-across-environments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/deployments/workbench-across-environments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/deployments/workbench-across-environments/compact-dark.webp) |

#### environment

**Environment overview** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/environments/{environment}` · [Sitemap route](sitemap.yaml#L607)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.2 Inspect or retry a build or deployment](#42-inspect-or-retry-a-build-or-deployment) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [4.4 Change application-specific settings](#44-change-application-specific-settings) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [5.3 Bind a consumer and verify connectivity](#53-bind-a-consumer-and-verify-connectivity) · [5.4 Replace, revoke, or retire a shared service](#54-replace-revoke-or-retire-a-shared-service) · [5.6 Offer sign-in or registration to an app's own users](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [6.5 Promote the verified candidate to production](#65-promote-the-verified-candidate-to-production) · [7.1 Roll back an image-only change](#71-roll-back-an-image-only-change) · [7.2 Protect a spoke and its apps with continuous backups](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4 Stop an app and resume from retained storage](#74-stop-an-app-and-resume-from-retained-storage) · [7.5 Export or move an app to another operator or provider](#75-export-or-move-an-app-to-another-operator-or-provider) · [7.6 Permanently remove an app or private installation](#76-permanently-remove-an-app-or-private-installation) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

Use the selected environment even for production-only apps. The Workbench end-user examples in the environment fixture are indexed under the app-owned identity handoff.

**Parent** [App overview](#app)

**OpenAPI operations** [`getEnvironment`](openapi.yaml#L3194) · [`createEnvironment`](openapi.yaml#L3152) · [`checkEnvironment`](openapi.yaml#L3345) · [`planEnvironmentChange`](openapi.yaml#L3922)

**MCP tools pointing to this surface** [`platfolio_get_environment`](mcp.yaml#L792) · [`platfolio_plan_deployment`](mcp.yaml#L1852)

**Related surfaces** [A deployed app’s own sign-in and registration](#app-user-identity)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Resume the authorized production environment | `/dashboard/teams/fractalsynapse/apps/workbench/environments/production/invitation-accepted` | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/production/invitation-accepted/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/production/invitation-accepted/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/production/invitation-accepted/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/production/invitation-accepted/compact-dark.webp) |
| Production outage with an eligible previous release | `/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/degraded` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/degraded/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/degraded/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/degraded/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/degraded/compact-dark.webp) |
| Field Notes staging with its applied Git commit | `/dashboard/teams/product-engineering/apps/field-notes/environments/staging` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/compact-dark.webp) |
| Staging overview and scoped service actions | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/after-cold-redeploy` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/after-cold-redeploy/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/after-cold-redeploy/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/after-cold-redeploy/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/after-cold-redeploy/compact-dark.webp) |
| The new label in Starter Web | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/app-header-verified` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/app-header-verified/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/app-header-verified/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/app-header-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/app-header-verified/compact-dark.webp) |
| Studio Workbench staging after a successful deploy | `/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/compact-dark.webp) |
| Production outage with the applied release still visible | `/dashboard/teams/product-engineering/apps/workbench/environments/production` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/compact-dark.webp) |
| Production health check is overdue | `/dashboard/teams/product-engineering/apps/workbench/environments/production/health-unconfirmed` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/health-unconfirmed/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/health-unconfirmed/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/health-unconfirmed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/health-unconfirmed/compact-dark.webp) |
| Healthy staging with a newer build blocked | `/dashboard/teams/product-engineering/apps/workbench/environments/staging` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/compact-dark.webp) |

#### deployments

[Integration workflow mockups](design/mockups/README.md#github-source-build-and-registry)

**Deployments** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/environments/{environment}/deployments` · [Sitemap route](sitemap.yaml#L615)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.2 Inspect or retry a build or deployment](#42-inspect-or-retry-a-build-or-deployment) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [6.5 Promote the verified candidate to production](#65-promote-the-verified-candidate-to-production) · [7.1 Roll back an image-only change](#71-roll-back-an-image-only-change) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations)

**Parent** [Environment overview](#environment)

**OpenAPI operations** [`listEnvironmentDeployments`](openapi.yaml#L3677) · [`requestBuild`](openapi.yaml#L3872) · [`planEnvironmentChange`](openapi.yaml#L3922)

**MCP tools pointing to this surface** [`platfolio_list_deployments`](mcp.yaml#L823)

**MCP tools bound to the same operation** [`platfolio_plan_deployment`](mcp.yaml#L1852)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Find the previous release in deployment history | `/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/compact-dark.webp) |
| Production history | `/dashboard/teams/product-engineering/apps/workbench/environments/production/deployments` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/deployments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/deployments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/deployments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/production/deployments/compact-dark.webp) |
| Staging history | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/compact-dark.webp) |

#### deployment

[Integration workflow mockups](design/mockups/README.md#railway-spoke-hosting-and-recovery)

**Deployment evidence** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/environments/{environment}/deployments/{deploymentId}` · [Sitemap route](sitemap.yaml#L623)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [1.4 Create, join, and switch teams](#14-create-join-and-switch-teams) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [4.2 Inspect or retry a build or deployment](#42-inspect-or-retry-a-build-or-deployment) · [4.4 Change application-specific settings](#44-change-application-specific-settings) · [4.5 Follow health, notifications, and activity](#45-follow-health-notifications-and-activity) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [6.3 Sync or retain an acquired release](#63-sync-or-retain-an-acquired-release) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [6.5 Promote the verified candidate to production](#65-promote-the-verified-candidate-to-production) · [7.1 Roll back an image-only change](#71-roll-back-an-image-only-change) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4 Stop an app and resume from retained storage](#74-stop-an-app-and-resume-from-retained-storage) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

**Parent** [Environment deployments](#deployments)

**OpenAPI operations** [`getDeployment`](openapi.yaml#L3834) · [`getOperation`](openapi.yaml#L5141) · [`retryOperation`](openapi.yaml#L5050) · [`cancelOperation`](openapi.yaml#L5085)

**MCP tools pointing to this surface** [`platfolio_get_deployment`](mcp.yaml#L937)

**MCP tools bound to the same operation** [`platfolio_get_operation`](mcp.yaml#L1785) · [`platfolio_retry_operation`](mcp.yaml#L2310) · [`platfolio_cancel_operation`](mcp.yaml#L2347)

Show the first recorded blocker and its next action when the viewer can read the underlying operation in the same app and environment. The deployment remains readable when action details are unavailable to that viewer.

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| GitHub access expired during the saved build | `/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/github-expired` | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/github-expired/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/github-expired/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/github-expired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/github-expired/compact-dark.webp) |
| GitHub reconnected, same build review | `/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reconnected` | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reconnected/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reconnected/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reconnected/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reconnected/compact-dark.webp) |
| Reuse GitHub for the same repository and commit | `/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reuse-github` | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reuse-github/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reuse-github/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reuse-github/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/apps/workbench/environments/staging/deployments/example-build/reuse-github/compact-dark.webp) |
| Previous production release restored | `/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-021-rollback` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-021-rollback/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-021-rollback/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-021-rollback/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-021-rollback/compact-dark.webp) |
| Production verified on the staged digest | `/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-022` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-022/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-022/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-022/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/production/deployments/field-notes-022/compact-dark.webp) |
| Verified staging evidence | `/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/field-notes-022` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/field-notes-022/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/field-notes-022/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/field-notes-022/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/field-notes-022/compact-dark.webp) |
| Verify the applied release and image digest | `/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/first-deploy` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/first-deploy/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/first-deploy/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/first-deploy/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes-paid/environments/staging/deployments/first-deploy/compact-dark.webp) |
| Open the verified Compose app | `/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/compact-dark.webp) |
| Start from the verified staging deployment | `/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/publishing-entry` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/publishing-entry/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/publishing-entry/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/publishing-entry/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/first-deploy/publishing-entry/compact-dark.webp) |
| Staging verified on the retried source and image | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/applied-9c1f4c2` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/applied-9c1f4c2/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/applied-9c1f4c2/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/applied-9c1f4c2/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/applied-9c1f4c2/compact-dark.webp) |
| Verify the first source build and retained image | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-88db17a` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-88db17a/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-88db17a/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-88db17a/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-88db17a/compact-dark.webp) |
| Diagnose a failed image upload | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-9c1f4c2` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-9c1f4c2/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-9c1f4c2/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-9c1f4c2/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/build-9c1f4c2/compact-dark.webp) |
| Cold redeploy verified on the same image | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/cold-redeploy-9c1f4c2` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/cold-redeploy-9c1f4c2/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/cold-redeploy-9c1f4c2/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/cold-redeploy-9c1f4c2/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/cold-redeploy-9c1f4c2/compact-dark.webp) |
| Studio Web is running in staging | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/first-deployment` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/first-deployment/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/first-deployment/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/first-deployment/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/first-deployment/compact-dark.webp) |
| Applied deployment evidence and links back to the operation | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/mcp-redeploy-9c1f4c2` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/mcp-redeploy-9c1f4c2/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/mcp-redeploy-9c1f4c2/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/mcp-redeploy-9c1f4c2/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/mcp-redeploy-9c1f4c2/compact-dark.webp) |
| Retry verified, staging stays on the existing release | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/retry-9c1f4c2` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/retry-9c1f4c2/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/retry-9c1f4c2/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/retry-9c1f4c2/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/retry-9c1f4c2/compact-dark.webp) |
| Deployment history with the failed attempt and recovery | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/source-history` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/source-history/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/source-history/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/source-history/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/deployments/source-history/compact-dark.webp) |
| Open the verified marketplace app | `/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/deployments/first-deploy` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/deployments/first-deploy/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/deployments/first-deploy/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/deployments/first-deploy/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/deployments/first-deploy/compact-dark.webp) |
| Blocked staging deployment details | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/compact-dark.webp) |
| Open the exact blocking step on Workbench staging | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/from-team-deployments` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/from-team-deployments/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/from-team-deployments/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/from-team-deployments/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/example-build/from-team-deployments/compact-dark.webp) |
| Verified running environment evidence | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/resume-retained` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/resume-retained/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/resume-retained/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/resume-retained/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/deployments/resume-retained/compact-dark.webp) |

#### configuration

[Updated provider mockups](design/mockups/README.md#server-ssh-key-management)

[Integration workflow mockups](design/mockups/README.md#cloudflare-r2-storage)

[Prefilled values, override source, and required Vault input · Draft](#proposed-maintainer-hosting-defaults)

[Compose-to-release candidate and mockups](#proposed-compose-to-release-contract)

**Configuration** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/environments/{environment}/configuration` · [Sitemap route](sitemap.yaml#L631)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [3.2 Bring an existing Compose project](#32-bring-an-existing-compose-project) · [3.4 Review, deploy, and verify the first environment](#34-review-deploy-and-verify-the-first-environment) · [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [4.4 Change application-specific settings](#44-change-application-specific-settings) · [5.3 Bind a consumer and verify connectivity](#53-bind-a-consumer-and-verify-connectivity) · [5.4 Replace, revoke, or retire a shared service](#54-replace-revoke-or-retire-a-shared-service) · [5.6 Offer sign-in or registration to an app's own users](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [7.5 Export or move an app to another operator or provider](#75-export-or-move-an-app-to-another-operator-or-provider)

**Parent** [Environment overview](#environment)

**OpenAPI operations** [`getConfiguration`](openapi.yaml#L3391) · [`setConfiguration`](openapi.yaml#L3429) · [`placeSecret`](openapi.yaml#L3589) · [`getAppAccess`](openapi.yaml#L3424) · [`listAppAccessGrants`](openapi.yaml#L3460) · [`inviteAppUser`](openapi.yaml#L3497) · [`planAppAccessChange`](openapi.yaml#L3542) · [`getAppDeploymentDefinition`](openapi.yaml#L3178) · [`getAppComposeSource`](openapi.yaml#L3243) · [`getAppReleaseRecipe`](openapi.yaml#L3276) · [`getHostingMappings`](openapi.yaml#L3587) · [`setHostingMappings`](openapi.yaml#L3615)

**MCP tools pointing to this surface** [`platfolio_get_configuration_status`](mcp.yaml#L1082) · [`platfolio_get_hosting_mappings`](mcp.yaml#L1006) · [`platfolio_set_hosting_mappings`](mcp.yaml#L1037)

In the hosting editor, show the supplied Compose as read-only YAML and keep
settings grouped by service. For an acquired release, show the pinned runtime
and input names without offering edits that would change the release recipe.
The deployment review remains the place to confirm the planned resources.
[Acquired deployment review](#review-plan)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Acquired Shared Identity recipe and planned PostgreSQL · Draft | `/dashboard/teams/workspace/apps/shared-identity-phase-6-acceptance/environments/production/configuration?hosting=edit` | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity-phase-6-acceptance/environments/production/configuration/hosting/light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity-phase-6-acceptance/environments/production/configuration/hosting/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/apps/shared-identity-phase-6-acceptance/environments/production/configuration/hosting/compact-light.webp) · [Dark](design/mockups/dashboard/teams/workspace/apps/shared-identity-phase-6-acceptance/environments/production/configuration/hosting/compact-dark.webp) |
| View the applied plan | `/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/applied-plan` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/applied-plan/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/applied-plan/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/applied-plan/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/applied-plan/compact-dark.webp) |
| Find the deployment definition after launch | `/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/compact-dark.webp) |
| Edit the environment’s hosting settings | `/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/hosting` | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/hosting/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/hosting/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/hosting/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/field-notes/environments/staging/configuration/hosting/compact-dark.webp) |
| View the app’s public header label | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/app-settings` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/app-settings/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/app-settings/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/app-settings/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/app-settings/compact-dark.webp) |
| Edit the label and preview it in staging | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/edit-label` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/edit-label/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/edit-label/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/edit-label/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/edit-label/compact-dark.webp) |
| App settings after verified change | `/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/label-verified` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/label-verified/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/label-verified/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/label-verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration/label-verified/compact-dark.webp) |
| Add a nonsensitive variable | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/add-variable` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/add-variable/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/add-variable/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/add-variable/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/add-variable/compact-dark.webp) |
| App access policy and verified identity binding | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-access` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-access/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-access/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-access/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-access/compact-dark.webp) |
| App invitation sent from Configuration | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-invite-sent` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-invite-sent/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-invite-sent/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-invite-sent/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/app-invite-sent/compact-dark.webp) |
| Variables and secret presence | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/compact-dark.webp) |
| Edit an environment override | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/edit-variable` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/edit-variable/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/edit-variable/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/edit-variable/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/edit-variable/compact-dark.webp) |
| Invite a user to the staging app role | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/invite-app-user` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/invite-app-user/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/invite-app-user/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/invite-app-user/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/invite-app-user/compact-dark.webp) |
| Public app registration enabled in Configuration | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/public-registration` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/public-registration/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/public-registration/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/public-registration/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/public-registration/compact-dark.webp) |
| Replace a secret | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/rotate-secret` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/rotate-secret/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/rotate-secret/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/rotate-secret/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/rotate-secret/compact-dark.webp) |
| Secret presence verified | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-saved` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-saved/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-saved/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-saved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-saved/compact-dark.webp) |
| Secret presence unverified | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-unverified` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-unverified/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-unverified/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-unverified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/secret-unverified/compact-dark.webp) |
| Set a declared secret | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/set-secret` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/set-secret/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/set-secret/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/set-secret/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/set-secret/compact-dark.webp) |
| Variable saved for the next deploy | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/variable-saved` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/variable-saved/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/variable-saved/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/variable-saved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/configuration/variable-saved/compact-dark.webp) |

#### app-domains

[Updated provider mockups](design/mockups/README.md#dns-provider-selection-and-switch)

[Integration workflow mockups](design/mockups/README.md#cloudflare-app-dns)

[DNS integration activation, connection, and verification draft](design/mockups/README.md#use-an-integration-in-an-app)

**Domains** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/environments/{environment}/domains` · [Sitemap route](sitemap.yaml#L644)

**Placement and access** `spoke` · `team_member` · changes `team_owner` · feature `custom_domains`

**Workflows** [4.3 Configure secrets and domains](#43-configure-secrets-and-domains) · [7.5 Export or move an app to another operator or provider](#75-export-or-move-an-app-to-another-operator-or-provider)

**Parent** [Environment overview](#environment)

**OpenAPI operations** [`listDomains`](openapi.yaml#L3982) · [`planDomain`](openapi.yaml#L4024) · [`probeDomain`](openapi.yaml#L4076)

**MCP tools pointing to this surface** [`platfolio_list_required_dns_records`](mcp.yaml#L1040) · [`platfolio_plan_domain`](mcp.yaml#L1826)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Enter a hostname | `/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/add` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/add/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/add/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/add/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/add/compact-dark.webp) |
| Custom domains and the existing Railway address | `/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/compact-dark.webp) |
| Copy provider-issued DNS records | `/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/dns-pending` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/dns-pending/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/dns-pending/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/dns-pending/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/dns-pending/compact-dark.webp) |
| DNS verified and HTTPS issuing | `/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/https-issuing` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/https-issuing/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/https-issuing/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/https-issuing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/https-issuing/compact-dark.webp) |
| Custom domain reachable | `/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/verified` | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/verified/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/verified/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/verified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains/verified/compact-dark.webp) |

#### dependencies

**Dependencies** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/environments/{environment}/dependencies` · [Sitemap route](sitemap.yaml#L654)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [5.1 Expose and share a service contract](#51-expose-and-share-a-service-contract) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3 Bind a consumer and verify connectivity](#53-bind-a-consumer-and-verify-connectivity) · [5.4 Replace, revoke, or retire a shared service](#54-replace-revoke-or-retire-a-shared-service) · [5.6 Offer sign-in or registration to an app's own users](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [7.4 Stop an app and resume from retained storage](#74-stop-an-app-and-resume-from-retained-storage) · [7.6 Permanently remove an app or private installation](#76-permanently-remove-an-app-or-private-installation)

**Parent** [Environment overview](#environment)

**OpenAPI operations** [`listBindings`](openapi.yaml#L4338) · [`listProvidedServices`](openapi.yaml#L4203) · [`getIdentityProviderSetup`](openapi.yaml#L9033) · [`configureIdentityProvider`](openapi.yaml#L9053) · [`discoverServices`](openapi.yaml#L4128) · [`getService`](openapi.yaml#L4171) · [`draftService`](openapi.yaml#L4238) · [`planServicePublication`](openapi.yaml#L4286) · [`listServiceRequests`](openapi.yaml#L4374) · [`requestBinding`](openapi.yaml#L4414) · [`decideBindingRequest`](openapi.yaml#L4460) · [`planBindingChange`](openapi.yaml#L4510)

**Related OpenAPI operations** [`discoverSpokeSharedServices`](openapi.yaml#L6756) · [`receiveSharedService`](openapi.yaml#L6795) · [`withdrawSharedService`](openapi.yaml#L6836) · [Cross-spoke relay](#approved-relay-contract)

**MCP tools pointing to this surface** [`platfolio_list_service_bindings`](mcp.yaml#L1080) · [`platfolio_discover_shared_services`](mcp.yaml#L1120) · [`platfolio_get_shared_service`](mcp.yaml#L1166) · [`platfolio_plan_binding`](mcp.yaml#L1916) · [`platfolio_plan_service_publication`](mcp.yaml#L1963)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Provider sees the consumer’s successor verification | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/consumers-moved` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/consumers-moved/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/consumers-moved/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/consumers-moved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/consumers-moved/compact-dark.webp) |
| Draft the scoped service contract | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/draft-contract` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/draft-contract/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/draft-contract/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/draft-contract/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/draft-contract/compact-dark.webp) |
| Provider overview with consumer requests | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/provided` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/provided/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/provided/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/provided/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/provided/compact-dark.webp) |
| Approve Workbench staging only | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-approved` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-approved/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-approved/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-approved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-approved/compact-dark.webp) |
| Decline the request | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-declined` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-declined/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-declined/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-declined/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-declined/compact-dark.webp) |
| Review a cross-spoke request for one app environment | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-workbench-staging` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-workbench-staging/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-workbench-staging/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-workbench-staging/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-workbench-staging/compact-dark.webp) |
| Open the provider’s request queue | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/requests` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/requests/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/requests/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/requests/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/requests/compact-dark.webp) |
| Start from provided services in the provider environment | `/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/unpublished` | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/unpublished/light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/unpublished/dark.webp) | [Light](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/unpublished/compact-light.webp) · [Dark](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/unpublished/compact-dark.webp) |
| Dependencies overview | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/compact-dark.webp) |
| View the verified connection | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/connected` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/connected/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/connected/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/connected/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/connected/compact-dark.webp) |
| Find a compatible service | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/discover` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/discover/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/discover/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/discover/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/discover/compact-dark.webp) |
| Consumer resumes the approved request | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-approved` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-approved/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-approved/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-approved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-approved/compact-dark.webp) |
| Consumer bound and sign-in verified | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-connected` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-connected/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-connected/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-connected/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-connected/compact-dark.webp) |
| Consumer switches to verified successor | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-next-ready` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-next-ready/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-next-ready/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-next-ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-next-ready/compact-dark.webp) |
| Consumer waiting in the original Dependencies page | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-request-pending` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-request-pending/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-request-pending/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-request-pending/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-request-pending/compact-dark.webp) |
| Review a cross-spoke request | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/request` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/request/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/request/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/request/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/request/compact-dark.webp) |
| Wait for the provider to approve access | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/requested` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/requested/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/requested/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/requested/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/requested/compact-dark.webp) |
| Recheck the saved Shared Identity dependency | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/resume-recovery` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/resume-recovery/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/resume-recovery/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/resume-recovery/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/resume-recovery/compact-dark.webp) |
| Consumer sees an available successor | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/successor-available` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/successor-available/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/successor-available/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/successor-available/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/successor-available/compact-dark.webp) |

#### lifecycle

[Integration workflow mockups](design/mockups/README.md#server-ssh-and-rollback)

**Lifecycle** · `/dashboard/teams/{teamSlug}/apps/{appSlug}/environments/{environment}/lifecycle` · [Sitemap route](sitemap.yaml#L675)

**Placement and access** `spoke` · `team_owner`

**Workflows** [5.4 Replace, revoke, or retire a shared service](#54-replace-revoke-or-retire-a-shared-service) · [7.1 Roll back an image-only change](#71-roll-back-an-image-only-change) · [7.2 Protect a spoke and its apps with continuous backups](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4 Stop an app and resume from retained storage](#74-stop-an-app-and-resume-from-retained-storage) · [7.5 Export or move an app to another operator or provider](#75-export-or-move-an-app-to-another-operator-or-provider) · [7.6 Permanently remove an app or private installation](#76-permanently-remove-an-app-or-private-installation) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem)

**Parent** [Environment overview](#environment)

**OpenAPI operations** [`getEnvironment`](openapi.yaml#L3194) · [`getBackupStatus`](openapi.yaml#L4558) · [`listRestorePoints`](openapi.yaml#L4788) · [`getRestorePoint`](openapi.yaml#L4869) · [`requestCheckpoint`](openapi.yaml#L4823) · [`planEnvironmentChange`](openapi.yaml#L3922) · [`planAppHandover`](openapi.yaml#L3855)

**MCP tools pointing to this surface** [`platfolio_list_restore_points`](mcp.yaml#L1231) · [`platfolio_get_restore_point`](mcp.yaml#L1271)

**MCP tools bound to the same operation** [`platfolio_get_environment`](mcp.yaml#L792) · [`platfolio_get_backup_status`](mcp.yaml#L1202) · [`platfolio_plan_deployment`](mcp.yaml#L1852)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| New checkpoint in restore points | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint-saved` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint-saved/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint-saved/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint-saved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint-saved/compact-dark.webp) |
| Create a checkpoint | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/checkpoint/compact-dark.webp) |
| Lifecycle and backup coverage | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/compact-dark.webp) |
| Select the next operator, target, and verified backup | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/prepare-handover` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/prepare-handover/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/prepare-handover/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/prepare-handover/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/prepare-handover/compact-dark.webp) |
| Lifecycle after resume with handover available | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-resumed` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-resumed/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-resumed/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-resumed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-resumed/compact-dark.webp) |
| Open the stopped environment with storage retained | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-stopped` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-stopped/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-stopped/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-stopped/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/retained-and-stopped/compact-dark.webp) |
| Reopen a stopped environment | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/stopped` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/stopped/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/stopped/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/stopped/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle/stopped/compact-dark.webp) |

#### team-backups

**Backups and restore points** · `/dashboard/teams/{teamSlug}/backups` · [Sitemap route](sitemap.yaml#L682)

**Placement and access** `spoke` · `team_owner` · feature `continuous_backups`

**Workflows** [2.4 Discover an integration and reuse its connection](#24-discover-an-integration-and-reuse-its-connection) · [7.2 Protect a spoke and its apps with continuous backups](#72-protect-a-spoke-and-its-apps-with-continuous-backups)

**Parent** [Team overview](#team)

**OpenAPI operations** [`getBackupStatus`](openapi.yaml#L4558) · [`setBackupPolicy`](openapi.yaml#L4595)

**MCP tools pointing to this surface** [`platfolio_get_backup_status`](mcp.yaml#L1202)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Backups and restore points | `/dashboard/teams/product-engineering/backups` | [Light](design/mockups/dashboard/teams/product-engineering/backups/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/backups/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/backups/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/backups/compact-dark.webp) |

### Spoke acquisitions and publishing

#### team-marketplace

[Integration store mockups](design/mockups/README.md#integration-storefront-and-management)

[Integration workflow mockups](design/mockups/README.md#cloudflare-app-dns)

[Spoke integration discovery and activation draft](design/mockups/README.md#enable-an-integration-in-a-private-workspace)

**Marketplace** · `/dashboard/teams/{teamSlug}/marketplace` · [Sitemap route](sitemap.yaml#L690)

**Placement and access** `spoke` · `team_member`

**Workflows** [1.2 Browse and compare platforms](#12-browse-and-compare-platforms) · [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [3.1 Start a new source project from a starter template](#31-start-a-new-source-project-from-a-starter-template) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [5.2 Discover a shared service offered by another spoke](#52-discover-a-shared-service-offered-by-another-spoke) · [6.3 Sync or retain an acquired release](#63-sync-or-retain-an-acquired-release) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source)

**Parent** [Team overview](#team)

**OpenAPI operations** [`listPlatforms`](openapi.yaml#L5118) · [`getPlatform`](openapi.yaml#L5166) · [`listPlatformReleases`](openapi.yaml#L5189) · [`getPlatformRelease`](openapi.yaml#L5339) · [`getMarketplaceConnection`](openapi.yaml#L2219) · [`listPlatformFollows`](openapi.yaml#L1375) · [`followPlatform`](openapi.yaml#L1401) · [`unfollowPlatform`](openapi.yaml#L1428)

**MCP tools pointing to this surface** —

**MCP tools bound to the same operation** [`platfolio_list_platforms`](mcp.yaml#L230) · [`platfolio_get_platform`](mcp.yaml#L268) · [`platfolio_list_platform_releases`](mcp.yaml#L297) · [`platfolio_get_platform_release`](mcp.yaml#L331) · [`platfolio_get_marketplace_connection`](mcp.yaml#L482)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Marketplace | `/dashboard/teams/product-engineering/marketplace` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/compact-dark.webp) |
| Browse releases in the private workspace | `/dashboard/teams/product-engineering/marketplace/deploy` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/deploy/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/deploy/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/deploy/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/deploy/compact-dark.webp) |

#### receipts

**Acquisitions** · `/dashboard/teams/{teamSlug}/marketplace/acquisitions` · [Sitemap route](sitemap.yaml#L701)

**Placement and access** `spoke` · `team_member`

**Workflows** [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.3 Sync or retain an acquired release](#63-sync-or-retain-an-acquired-release) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem)

**Parent** [Spoke marketplace](#team-marketplace)

**OpenAPI operations** [`listReceipts`](openapi.yaml#L5243) · [`getCoverage`](openapi.yaml#L5418)

**MCP tools pointing to this surface** [`platfolio_list_receipts`](mcp.yaml#L1309) · [`platfolio_get_coverage`](mcp.yaml#L1400)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Acquisitions | `/dashboard/teams/product-engineering/marketplace/acquisitions` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/compact-dark.webp) |

#### receipt

**Acquired release** · `/dashboard/teams/{teamSlug}/marketplace/acquisitions/{receiptId}` · [Sitemap route](sitemap.yaml#L708)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [2.3 Connect the marketplace during guided setup](#23-connect-the-marketplace-during-guided-setup) · [2.5 Inspect, repair, or disconnect an integration](#25-inspect-repair-or-disconnect-an-integration) · [3.3 Acquire and prepare a shared service or hosted application](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.2 Use the included registry or connect an existing one](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3 Sync or retain an acquired release](#63-sync-or-retain-an-acquired-release) · [6.4 Review a newer release and stage it](#64-review-a-newer-release-and-stage-it) · [7.3 Restore a checkpoint with the hub offline](#73-restore-a-checkpoint-with-the-hub-offline) · [7.5 Export or move an app to another operator or provider](#75-export-or-move-an-app-to-another-operator-or-provider) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4 Buy a paid release or eligible service offer](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5 Renew coverage or resolve a payment problem](#85-renew-coverage-or-resolve-a-payment-problem)

**Parent** [Acquisitions](#receipts)

**OpenAPI operations** [`getReceipt`](openapi.yaml#L5317) · [`getRetainedRelease`](openapi.yaml#L5347) · [`retainRelease`](openapi.yaml#L5376)

**MCP tools pointing to this surface** [`platfolio_get_receipt`](mcp.yaml#L1340) · [`platfolio_get_retained_release`](mcp.yaml#L1370) · [`platfolio_retain_acquired_release`](mcp.yaml#L2235)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Buyer sees coverage ended and opens an acquired version | `/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-ended` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-ended/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-ended/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-ended/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-ended/compact-dark.webp) |
| Buyer sees a covered update while the old release runs | `/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-granted` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-granted/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-granted/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-granted/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/coverage-granted/compact-dark.webp) |
| Open the exact acquisition receipt | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/compact-dark.webp) |
| Sign in to the selected private workspace | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/local-access` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/local-access/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/local-access/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/local-access/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/local-access/compact-dark.webp) |
| Existing receipt still opens the retained version | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/previously-acquired` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/previously-acquired/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/previously-acquired/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/previously-acquired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/previously-acquired/compact-dark.webp) |
| Verified private copy ready to deploy | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/ready` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/ready/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/ready/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/ready/compact-dark.webp) |
| Find a covered update in the spoke | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/update-available` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/update-available/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/update-available/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/update-available/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-021/update-available/compact-dark.webp) |
| See the new receipt and existing pins | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-022/acquired` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-022/acquired/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-022/acquired/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-022/acquired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-022/acquired/compact-dark.webp) |
| Private-upstream receipt when scoped pulls are blocked | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/access-blocked` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/access-blocked/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/access-blocked/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/access-blocked/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/access-blocked/compact-dark.webp) |
| Private-upstream receipt with verified scoped access | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/compact-dark.webp) |
| Upstream unavailable before a local copy is retained | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/origin-unavailable` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/origin-unavailable/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/origin-unavailable/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/origin-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/origin-unavailable/compact-dark.webp) |
| Available offline on the original receipt and digest | `/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/retained` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/retained/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/retained/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/retained/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/field-notes-023/retained/compact-dark.webp) |
| Public-upstream receipt with anonymous pull verification | `/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/public-upstream` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/public-upstream/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/public-upstream/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/public-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/public-upstream/compact-dark.webp) |
| Shared Identity receipt shows the verified local copy | `/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/retained` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/retained/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/retained/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/retained/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/shared-identity-130/retained/compact-dark.webp) |
| See the verified receipt and configure deployment | `/dashboard/teams/product-engineering/marketplace/acquisitions/workbench-040` | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/workbench-040/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/workbench-040/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/workbench-040/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/marketplace/acquisitions/workbench-040/compact-dark.webp) |

#### publishing

[Integration publishing and review status draft](design/mockups/README.md#publish-an-integration-for-review)

**Publishing** · `/dashboard/teams/{teamSlug}/publishing` · [Sitemap route](sitemap.yaml#L716)

**Placement and access** `spoke` · `team_member` · changes `team_owner`

**Workflows** [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

The spoke uses the same URL pattern as hub Publishing. The installation role selects the view and its data.

**Parent** [Team overview](#team)

**OpenAPI operations** [`listPublishingListings`](openapi.yaml#L5448) · [`createListing`](openapi.yaml#L5598)

**MCP tools pointing to this surface** [`platfolio_list_publishing_listings`](mcp.yaml#L1430)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Publishing | `/dashboard/teams/product-engineering/publishing` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/compact-dark.webp) |
| Open the private team’s Publishing queue | `/dashboard/teams/product-engineering/publishing/from-app` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/from-app/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/from-app/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/from-app/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/from-app/compact-dark.webp) |
| Draft a listing for the app | `/dashboard/teams/product-engineering/publishing/new-from-deployment` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/new-from-deployment/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/new-from-deployment/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/new-from-deployment/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/new-from-deployment/compact-dark.webp) |

#### listing-editor

[Compose-to-release candidate and mockups](#proposed-compose-to-release-contract)

**Listing and releases** · `/dashboard/teams/{teamSlug}/publishing/{listingId}` · [Sitemap route](sitemap.yaml#L724)

**Placement and access** `spoke` · `team_owner`

**Workflows** [6.1 Develop and build through the team's repository](#61-develop-and-build-through-the-teams-repository) · [8.1 Deliver Platfolio first, then onboard Compose projects](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2 Create a listing and publish a release](#82-create-a-listing-and-publish-a-release) · [8.3 Manage a listing, release coverage, and delivery source](#83-manage-a-listing-release-coverage-and-delivery-source) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Spoke publishing](#publishing)

**OpenAPI operations** [`getPublishingListing`](openapi.yaml#L5513) · [`updateListing`](openapi.yaml#L5670) · [`listPublishingReleases`](openapi.yaml#L5589) · [`draftRelease`](openapi.yaml#L5744) · [`planPublication`](openapi.yaml#L5785) · [`planListingVisibility`](openapi.yaml#L5699) · [`planCoverage`](openapi.yaml#L5737)

**Related OpenAPI operations** [`acceptPublication`](openapi.yaml#L5962) · [`recordBuildArtifacts`](openapi.yaml#L6063)

**MCP tools pointing to this surface** [`platfolio_list_publishing_releases`](mcp.yaml#L1461) · [`platfolio_plan_release_publication`](mcp.yaml#L2113) · [`platfolio_plan_listing_visibility`](mcp.yaml#L2047) · [`platfolio_plan_coverage`](mcp.yaml#L2085)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Image unavailable in the private registry | `/dashboard/teams/product-engineering/publishing/field-notes/artifact-unverified` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/artifact-unverified/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/artifact-unverified/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/artifact-unverified/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/artifact-unverified/compact-dark.webp) |
| Buyer coverage and acquired releases | `/dashboard/teams/product-engineering/publishing/field-notes/buyer-coverage` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/buyer-coverage/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/buyer-coverage/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/buyer-coverage/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/buyer-coverage/compact-dark.webp) |
| Choose an already verified deployment | `/dashboard/teams/product-engineering/publishing/field-notes/choose-build` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/choose-build/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/choose-build/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/choose-build/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/choose-build/compact-dark.webp) |
| Open the listing and its release history | `/dashboard/teams/product-engineering/publishing/field-notes` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/compact-dark.webp) |
| Edit public listing details | `/dashboard/teams/product-engineering/publishing/field-notes/edit-listing` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/edit-listing/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/edit-listing/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/edit-listing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/edit-listing/compact-dark.webp) |
| Active publisher grant and eligible versions | `/dashboard/teams/product-engineering/publishing/field-notes/grant-active` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-active/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-active/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-active/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-active/compact-dark.webp) |
| Choose a buyer team and grant end date | `/dashboard/teams/product-engineering/publishing/field-notes/grant-buyer-coverage` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-buyer-coverage/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-buyer-coverage/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-buyer-coverage/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-buyer-coverage/compact-dark.webp) |
| Grant ended, existing coverage contributions remain visible | `/dashboard/teams/product-engineering/publishing/field-notes/grant-ended` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-ended/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-ended/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-ended/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/grant-ended/compact-dark.webp) |
| Listing details saved with release pins preserved | `/dashboard/teams/product-engineering/publishing/field-notes/listing-details-saved` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/listing-details-saved/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/listing-details-saved/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/listing-details-saved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/listing-details-saved/compact-dark.webp) |
| Manage listing and published releases | `/dashboard/teams/product-engineering/publishing/field-notes/manage-listing` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/manage-listing/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/manage-listing/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/manage-listing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/manage-listing/compact-dark.webp) |
| Choose how an OCI release will be delivered | `/dashboard/teams/product-engineering/publishing/field-notes/oci-delivery` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-delivery/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-delivery/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-delivery/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-delivery/compact-dark.webp) |
| Select the OCI package for Platfolio registry upload | `/dashboard/teams/product-engineering/publishing/field-notes/oci-hub-registry` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-hub-registry/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-hub-registry/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-hub-registry/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-hub-registry/compact-dark.webp) |
| Select the private upstream and exact OCI bundle | `/dashboard/teams/product-engineering/publishing/field-notes/oci-private-upstream` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-private-upstream/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-private-upstream/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-private-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/oci-private-upstream/compact-dark.webp) |
| Preview the public listing privately | `/dashboard/teams/product-engineering/publishing/field-notes/preview` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/preview/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/preview/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/preview/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/preview/compact-dark.webp) |
| Public pull is ineligible for a private image | `/dashboard/teams/product-engineering/publishing/field-notes/public-delivery-unavailable` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/public-delivery-unavailable/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/public-delivery-unavailable/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/public-delivery-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/public-delivery-unavailable/compact-dark.webp) |
| Published release in the private listing | `/dashboard/teams/product-engineering/publishing/field-notes/published` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/published/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/published/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/published/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/published/compact-dark.webp) |
| Published release delivery record | `/dashboard/teams/product-engineering/publishing/field-notes/release-delivery-record` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-delivery-record/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-delivery-record/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-delivery-record/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-delivery-record/compact-dark.webp) |
| Draft the version and public release notes | `/dashboard/teams/product-engineering/publishing/field-notes/release-draft` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-draft/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-draft/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-draft/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/release-draft/compact-dark.webp) |
| Release pins and delivery modes | `/dashboard/teams/product-engineering/publishing/field-notes/releases-and-delivery` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/releases-and-delivery/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/releases-and-delivery/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/releases-and-delivery/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/releases-and-delivery/compact-dark.webp) |
| Retired listing record | `/dashboard/teams/product-engineering/publishing/field-notes/retired` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/retired/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/retired/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/retired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/retired/compact-dark.webp) |
| Unlisted listing record | `/dashboard/teams/product-engineering/publishing/field-notes/unlisted` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/unlisted/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/unlisted/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/unlisted/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/unlisted/compact-dark.webp) |
| Choose published, unlisted, or retired | `/dashboard/teams/product-engineering/publishing/field-notes/visibility-options` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/visibility-options/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/visibility-options/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/visibility-options/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/field-notes/visibility-options/compact-dark.webp) |
| Select a verified public upstream for Shared Identity | `/dashboard/teams/product-engineering/publishing/shared-identity/oci-public-upstream` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/shared-identity/oci-public-upstream/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/shared-identity/oci-public-upstream/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/shared-identity/oci-public-upstream/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/shared-identity/oci-public-upstream/compact-dark.webp) |
| Draft the pinned Starter Web source project | `/dashboard/teams/product-engineering/publishing/starter-web/source-draft` | [Light](design/mockups/dashboard/teams/product-engineering/publishing/starter-web/source-draft/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/starter-web/source-draft/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/publishing/starter-web/source-draft/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/publishing/starter-web/source-draft/compact-dark.webp) |

### Support and feedback

#### support

**Support** · `/dashboard/teams/{teamSlug}/support/{projectId}` · [Sitemap route](sitemap.yaml#L741)

**Placement and access** `spoke` · `team_owner`

**Workflows** [9.1 Submit, clarify, and follow feedback](#91-submit-clarify-and-follow-feedback) · [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal)

**Parent** [Team overview](#team)

**OpenAPI operations** [`getEmbed`](openapi.yaml#L7314) · [`configureEmbed`](openapi.yaml#L7343) · [`beginFeedbackHandoff`](openapi.yaml#L7381) · [`listTriageReports`](openapi.yaml#L7753) · [`listProposalDrafts`](openapi.yaml#L8162) · [`listReviewQueue`](openapi.yaml#L8400)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Triage queue | `/dashboard/teams/fractalsynapse/support/platfolio` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/compact-dark.webp) |
| Agent drafts awaiting owner review | `/dashboard/teams/fractalsynapse/support/platfolio/drafts` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/compact-dark.webp) |
| Configure the feedback iframe | `/dashboard/teams/fractalsynapse/support/platfolio/embed` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/embed/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/embed/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/embed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/embed/compact-dark.webp) |

#### support-report

**Feedback and conversation** · `/dashboard/teams/{teamSlug}/support/{projectId}/feedback/{reportId}` · [Sitemap route](sitemap.yaml#L757)

**Placement and access** `spoke` · `team_owner`

**Workflows** [9.1 Submit, clarify, and follow feedback](#91-submit-clarify-and-follow-feedback) · [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Support](#support)

**OpenAPI operations** [`getTriageReport`](openapi.yaml#L7791) · [`listTriageMessages`](openapi.yaml#L7825) · [`getTriageAttachment`](openapi.yaml#L7906) · [`sendClarification`](openapi.yaml#L7860) · [`triageFeedback`](openapi.yaml#L7947) · [`draftProposal`](openapi.yaml#L8193)

**Related OpenAPI operations** [`sendSupportAgentMessage`](openapi.yaml#L8683)

**MCP tools pointing to this surface** —

**Related tools** [`platfolio_support_send_clarification`](mcp.yaml#L2498) (worker)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Open the reporter’s redacted attachment | `/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/attachment` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/attachment/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/attachment/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/attachment/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/attachment/compact-dark.webp) |
| Private feedback and reporter conversation | `/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/compact-dark.webp) |
| Inspect the reporter’s text attachment | `/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/log` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/log/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/log/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/log/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/log/compact-dark.webp) |
| Clarification recorded and waiting for reporter | `/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/waiting` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/waiting/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/waiting/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/waiting/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1047/waiting/compact-dark.webp) |
| Feedback acknowledged without opening work | `/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/acknowledged` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/acknowledged/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/acknowledged/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/acknowledged/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/acknowledged/compact-dark.webp) |
| General feedback ready to acknowledge | `/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/feedback/pf-1053/compact-dark.webp) |

#### proposal-draft

**Proposal draft** · `/dashboard/teams/{teamSlug}/support/{projectId}/drafts/{draftId}` · [Sitemap route](sitemap.yaml#L772)

**Placement and access** `spoke` · `team_owner`

**Workflows** [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

The maintainer reviews the proposed public content. The underlying feedback and issue context remain in the spoke.

**Parent** [Support](#support)

**OpenAPI operations** [`getProposalDraft`](openapi.yaml#L8235) · [`reviseProposalDraft`](openapi.yaml#L8273) · [`planProposalDecision`](openapi.yaml#L8317)

**Related OpenAPI operations** [`writeSupportDraft`](openapi.yaml#L8635) · [`receiveProposal`](openapi.yaml#L5865)

**MCP tools pointing to this surface** —

**Related tools** [`platfolio_support_draft_proposal`](mcp.yaml#L2460) (worker)

**Proposal content** [Markdown proposal template](design/mockups/proposals/proposal-template.md)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Open the agent’s DNS proposal draft | `/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/compact-dark.webp) |
| Compare draft with the existing proposal | `/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/compare` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/compare/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/compare/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/compare/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/compare/compact-dark.webp) |
| Edit the private proposal draft | `/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/edit` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/edit/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/edit/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/edit/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/edit/compact-dark.webp) |
| Revised draft saved for review | `/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/saved` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/saved/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/saved/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/saved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-014/saved/compact-dark.webp) |
| Review a distinct proposal draft | `/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-015` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-015/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-015/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-015/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/drafts/dp-015/compact-dark.webp) |

#### support-agent

[Integration workflow mockups](design/mockups/README.md#codex-support-agent)

**Support agent** · `/dashboard/teams/{teamSlug}/support/{projectId}/agent` · [Sitemap route](sitemap.yaml#L779)

**Placement and access** `spoke` · `team_owner` · feature `support_agent`

**Workflows** [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal)

The UI configures and authorizes the worker. Assigned worker tools run on a separate spoke-local binding.

**Parent** [Support](#support)

**OpenAPI operations** [`getSupportAgent`](openapi.yaml#L7989) · [`configureSupportAgent`](openapi.yaml#L8029) · [`authorizeSupportAgent`](openapi.yaml#L8077) · [`disconnectSupportAgent`](openapi.yaml#L8123) · [`draftRepositoryTemplate`](openapi.yaml#L8362)

**Related OpenAPI operations** [`getSupportIssueEvidence`](openapi.yaml#L8559) · [`readSupportIntake`](openapi.yaml#L8597) · [`writeSupportDraft`](openapi.yaml#L8635) · [`sendSupportAgentMessage`](openapi.yaml#L8683) · [`writeSupportTemplate`](openapi.yaml#L8735)

**MCP tools pointing to this surface** —

**Related tools** [`platfolio_support_read_issue_evidence`](mcp.yaml#L2384) (worker) · [`platfolio_support_read_intake`](mcp.yaml#L2422) (worker) · [`platfolio_support_draft_proposal`](mcp.yaml#L2460) (worker) · [`platfolio_support_send_clarification`](mcp.yaml#L2498) (worker) · [`platfolio_support_draft_repository_template`](mcp.yaml#L2544) (worker)

**Related surfaces** [Feedback and conversation](#support-report) · [Proposal draft](#proposal-draft)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Reconnect after authorization expires | `/dashboard/teams/fractalsynapse/support/platfolio/agent/auth-expired` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/auth-expired/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/auth-expired/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/auth-expired/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/auth-expired/compact-dark.webp) |
| Authorize the Codex App Server worker | `/dashboard/teams/fractalsynapse/support/platfolio/agent/awaiting-auth` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/awaiting-auth/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/awaiting-auth/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/awaiting-auth/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/awaiting-auth/compact-dark.webp) |
| Support agent status and worker activity | `/dashboard/teams/fractalsynapse/support/platfolio/agent` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/compact-dark.webp) |
| Set agent scope, schedule, and allowed actions | `/dashboard/teams/fractalsynapse/support/platfolio/agent/configure` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/configure/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/configure/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/configure/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/configure/compact-dark.webp) |
| Inspect an issue template draft | `/dashboard/teams/fractalsynapse/support/platfolio/agent/issue-template` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/issue-template/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/issue-template/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/issue-template/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/issue-template/compact-dark.webp) |
| Inspect a pull request template draft | `/dashboard/teams/fractalsynapse/support/platfolio/agent/pr-template` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/pr-template/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/pr-template/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/pr-template/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/pr-template/compact-dark.webp) |
| Reviewable issue and PR template drafts | `/dashboard/teams/fractalsynapse/support/platfolio/agent/templates` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/templates/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/templates/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/templates/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/agent/templates/compact-dark.webp) |

#### review-queue

**Technical review** · `/dashboard/teams/{teamSlug}/support/{projectId}/reviews` · [Sitemap route](sitemap.yaml#L794)

**Placement and access** `spoke` · `team_owner`

**Workflows** [9.2 Configure support triage and approve a proposal](#92-configure-support-triage-and-approve-a-proposal) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Support](#support)

**OpenAPI operations** [`listReviewQueue`](openapi.yaml#L8400)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Ranked technical review queue | `/dashboard/teams/fractalsynapse/support/platfolio/reviews` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/compact-dark.webp) |

#### proposal-review

**Review and delivery** · `/dashboard/teams/{teamSlug}/support/{projectId}/reviews/{reviewId}` · [Sitemap route](sitemap.yaml#L801)

**Placement and access** `spoke` · `team_owner`

**Workflows** [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Technical review](#review-queue)

**OpenAPI operations** [`getReview`](openapi.yaml#L8432) · [`setTechnicalReview`](openapi.yaml#L8470) · [`trackProposalDelivery`](openapi.yaml#L8514)

**Related OpenAPI operations** [`receiveProposal`](openapi.yaml#L5865)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Review the decision and public update | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accept` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accept/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accept/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accept/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accept/compact-dark.webp) |
| Proposal accepted for implementation | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accepted` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accepted/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accepted/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accepted/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/accepted/compact-dark.webp) |
| Record feasibility, risks, and the vote snapshot | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/compact-dark.webp) |
| Published release and delivery notifications | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/delivered` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/delivered/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/delivered/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/delivered/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/delivered/compact-dark.webp) |
| Implementation recorded and hub progress shared | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/implementing` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/implementing/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/implementing/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/implementing/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/implementing/compact-dark.webp) |
| Link the implementation pull request | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/link-implementation` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/link-implementation/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/link-implementation/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/link-implementation/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/link-implementation/compact-dark.webp) |
| Open overlapping proposals from technical review | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/merge-candidate` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/merge-candidate/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/merge-candidate/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/merge-candidate/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/merge-candidate/compact-dark.webp) |
| Review why the staging candidate is returned | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/return-for-revisions` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/return-for-revisions/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/return-for-revisions/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/return-for-revisions/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/return-for-revisions/compact-dark.webp) |
| Revised candidate passes staging checks | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revised` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revised/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revised/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revised/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revised/compact-dark.webp) |
| Stage candidate returned with history retained | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revisions` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revisions/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revisions/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revisions/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/revisions/compact-dark.webp) |
| First staging candidate needs review | `/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/staging` | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/staging/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/staging/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/staging/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/support/platfolio/reviews/guided-custom-domains/staging/compact-dark.webp) |

#### feedback-submit

**Submit feedback** · `/embed/support/{projectId}/submit` · [Sitemap route](sitemap.yaml#L808)

**Placement and access** `spoke` · `reporter`

**Workflows** [9.1 Submit, clarify, and follow feedback](#91-submit-clarify-and-follow-feedback) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals)

The iframe uses a reporter-bound handoff and can send optional attachments. The host owns the frozen application snapshot shown in the feedback dock.

**OpenAPI operations** [`exchangeFeedbackHandoff`](openapi.yaml#L7422) · [`uploadFeedbackAttachment`](openapi.yaml#L7456) · [`submitFeedback`](openapi.yaml#L7529)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Submit feedback iframe | `/embed/support/platfolio/submit` | [Light](design/mockups/embed/support/platfolio/submit/light.webp) · [Dark](design/mockups/embed/support/platfolio/submit/dark.webp) | [Light](design/mockups/embed/support/platfolio/submit/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/submit/compact-dark.webp) |

#### feedback-list

**Track my feedback** · `/embed/support/{projectId}/feedback` · [Sitemap route](sitemap.yaml#L816)

**Placement and access** `spoke` · `reporter`

**Workflows** [9.1 Submit, clarify, and follow feedback](#91-submit-clarify-and-follow-feedback) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals)

**Parent** [Submit feedback](#feedback-submit)

**OpenAPI operations** [`listFeedback`](openapi.yaml#L7502)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Track my feedback iframe | `/embed/support/platfolio/feedback` | [Light](design/mockups/embed/support/platfolio/feedback/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/compact-dark.webp) |

#### feedback-thread

**Feedback status** · `/embed/support/{projectId}/feedback/{reportId}` · [Sitemap route](sitemap.yaml#L825)

**Placement and access** `spoke` · `reporter`

**Workflows** [9.1 Submit, clarify, and follow feedback](#91-submit-clarify-and-follow-feedback) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5 Review, implement, and release an approved proposal](#95-review-implement-and-release-an-approved-proposal)

**Parent** [Track my feedback](#feedback-list)

**OpenAPI operations** [`getFeedback`](openapi.yaml#L7569) · [`listFeedbackMessages`](openapi.yaml#L7599) · [`getReporterAttachment`](openapi.yaml#L7716) · [`replyToFeedback`](openapi.yaml#L7630) · [`setFeedbackCredits`](openapi.yaml#L7672)

**Related OpenAPI operations** [`reserveCredits`](openapi.yaml#L6869) · [`settleCredits`](openapi.yaml#L6905)

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Track reservations and conversions alongside report status | `/embed/support/platfolio/feedback/credit-status` | [Light](design/mockups/embed/support/platfolio/feedback/credit-status/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/credit-status/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/credit-status/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/credit-status/compact-dark.webp) |
| Available credits changed before saving | `/embed/support/platfolio/feedback/pf-1047/budget-changed` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/budget-changed/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/budget-changed/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/budget-changed/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/budget-changed/compact-dark.webp) |
| Private feedback response thread | `/embed/support/platfolio/feedback/pf-1047` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/compact-dark.webp) |
| Linked report shows the credits counted toward a proposal | `/embed/support/platfolio/feedback/pf-1047/converted` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/converted/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/converted/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/converted/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/converted/compact-dark.webp) |
| The reservation expires at the monthly boundary | `/embed/support/platfolio/feedback/pf-1047/expired` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/expired/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/expired/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/expired/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/expired/compact-dark.webp) |
| The linked report still opens the surviving proposal | `/embed/support/platfolio/feedback/pf-1047/merged-thread` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/merged-thread/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/merged-thread/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/merged-thread/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/merged-thread/compact-dark.webp) |
| Personal reservation saved | `/embed/support/platfolio/feedback/pf-1047/personal-reserved` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/personal-reserved/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/personal-reserved/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/personal-reserved/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/personal-reserved/compact-dark.webp) |
| After sending, reserve from the private report | `/embed/support/platfolio/feedback/pf-1047/received` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/received/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/received/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/received/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/received/compact-dark.webp) |
| Choose the team budget and see the projected balance | `/embed/support/platfolio/feedback/pf-1047/reserve-team` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve-team/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve-team/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve-team/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve-team/compact-dark.webp) |
| Reserve the free personal credit | `/embed/support/platfolio/feedback/pf-1047/reserve` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/reserve/compact-dark.webp) |
| Team reservation saved on the report | `/embed/support/platfolio/feedback/pf-1047/reserved` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/reserved/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/reserved/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/reserved/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/reserved/compact-dark.webp) |
| Credits returned when support resolves the report locally | `/embed/support/platfolio/feedback/pf-1047/returned` | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/returned/light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/returned/dark.webp) | [Light](design/mockups/embed/support/platfolio/feedback/pf-1047/returned/compact-light.webp) · [Dark](design/mockups/embed/support/platfolio/feedback/pf-1047/returned/compact-dark.webp) |

### Shared screens and app-owned identity

#### global-search

**Search or go to** · `Shared header dialog` · [Sitemap behavior](sitemap.yaml#L76)

**Placement and access** hub and spoke

**Workflows** [4.1 Find the app or issue that needs attention](#41-find-the-app-or-issue-that-needs-attention) · [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations) · [10.2 Let an authorized agent carry out a reviewed workflow](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow)

Search is a shared surface. Results open their canonical routes. Scope, keyboard focus, and the failed-query retry belong to the dialog.

**OpenAPI operations** [`search`](openapi.yaml#L1238)

**MCP tools pointing to this surface** —

**MCP tools bound to the same operation** [`platfolio_search`](mcp.yaml#L195)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Open Search or go to | `/dashboard/search` | [Light](design/mockups/dashboard/search/light.webp) · [Dark](design/mockups/dashboard/search/dark.webp) | [Light](design/mockups/dashboard/search/compact-light.webp) · [Dark](design/mockups/dashboard/search/compact-dark.webp) |
| Results within the current team | `/dashboard/search/current-team` | [Light](design/mockups/dashboard/search/current-team/light.webp) · [Dark](design/mockups/dashboard/search/current-team/dark.webp) | [Light](design/mockups/dashboard/search/current-team/compact-light.webp) · [Dark](design/mockups/dashboard/search/current-team/compact-dark.webp) |
| Results across accessible teams in Studio Sandbox | `/dashboard/search/installation` | [Light](design/mockups/dashboard/search/installation/light.webp) · [Dark](design/mockups/dashboard/search/installation/dark.webp) | [Light](design/mockups/dashboard/search/installation/compact-light.webp) · [Dark](design/mockups/dashboard/search/installation/compact-dark.webp) |
| Results from the hub marketplace | `/dashboard/search/marketplace` | [Light](design/mockups/dashboard/search/marketplace/light.webp) · [Dark](design/mockups/dashboard/search/marketplace/dark.webp) | [Light](design/mockups/dashboard/search/marketplace/compact-light.webp) · [Dark](design/mockups/dashboard/search/marketplace/compact-dark.webp) |
| No matches in the selected scope | `/dashboard/search/no-results` | [Light](design/mockups/dashboard/search/no-results/light.webp) · [Dark](design/mockups/dashboard/search/no-results/dark.webp) | [Light](design/mockups/dashboard/search/no-results/compact-light.webp) · [Dark](design/mockups/dashboard/search/no-results/compact-dark.webp) |
| Search unavailable with the query and scope preserved | `/dashboard/search/unavailable` | [Light](design/mockups/dashboard/search/unavailable/light.webp) · [Dark](design/mockups/dashboard/search/unavailable/dark.webp) | [Light](design/mockups/dashboard/search/unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/search/unavailable/compact-dark.webp) |

#### feedback-dock

**Feedback dock** · `Shared header control and dock` · [Sitemap behavior](sitemap.yaml#L81)

**Placement and access** hub and spoke host shells

**Workflows** [9.1 Submit, clarify, and follow feedback](#91-submit-clarify-and-follow-feedback) · [9.4 Reserve feedback credits and vote on proposals](#94-reserve-feedback-credits-and-vote-on-proposals)

The dock is part of the host layout and contains the spoke feedback iframe. Use the submit, tracking, and thread routes for reporter data and actions.

**OpenAPI operations** —

**Related OpenAPI operations** [`beginFeedbackHandoff`](openapi.yaml#L7381) · [`exchangeFeedbackHandoff`](openapi.yaml#L7422)

**MCP tools pointing to this surface** —

**Related surfaces** [Team overview](#team) · [Submit feedback](#feedback-submit) · [Track my feedback](#feedback-list) · [Feedback status](#feedback-thread)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Feedback on the signed-in hub | `/dashboard/teams/fractalsynapse/feedback/hub` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/hub/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/hub/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/hub/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/hub/compact-dark.webp) |
| Domains with record details open before Feedback | `/dashboard/teams/fractalsynapse/feedback/spoke/closed` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/closed/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/closed/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/closed/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/closed/compact-dark.webp) |
| Follow the counted credits to the hub proposal | `/dashboard/teams/fractalsynapse/feedback/spoke/credits-converted` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-converted/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-converted/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-converted/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-converted/compact-dark.webp) |
| Track the reserved credits without leaving Domains | `/dashboard/teams/fractalsynapse/feedback/spoke/credits-reserved` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-reserved/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-reserved/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-reserved/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-reserved/compact-dark.webp) |
| See returned credits inside the existing report | `/dashboard/teams/fractalsynapse/feedback/spoke/credits-returned` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-returned/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-returned/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-returned/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/credits-returned/compact-dark.webp) |
| See how the feedback was delivered | `/dashboard/teams/fractalsynapse/feedback/spoke/delivered` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/delivered/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/delivered/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/delivered/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/delivered/compact-dark.webp) |
| Follow feedback linked to a public proposal | `/dashboard/teams/fractalsynapse/feedback/spoke/linked-proposal` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/linked-proposal/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/linked-proposal/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/linked-proposal/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/linked-proposal/compact-dark.webp) |
| Reply recorded in the private thread | `/dashboard/teams/fractalsynapse/feedback/spoke/reply-sent` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reply-sent/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reply-sent/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reply-sent/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reply-sent/compact-dark.webp) |
| Inspect the metadata before sending | `/dashboard/teams/fractalsynapse/feedback/spoke/report-context` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/report-context/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/report-context/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/report-context/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/report-context/compact-dark.webp) |
| Reserve from the docked feedback iframe | `/dashboard/teams/fractalsynapse/feedback/spoke/reserve-credits` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reserve-credits/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reserve-credits/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reserve-credits/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/reserve-credits/compact-dark.webp) |
| Submission failed and the draft is preserved | `/dashboard/teams/fractalsynapse/feedback/spoke/retry` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/retry/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/retry/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/retry/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/retry/compact-dark.webp) |
| Expand the redacted preview inside Feedback | `/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-expanded` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-expanded/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-expanded/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-expanded/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-expanded/compact-dark.webp) |
| Capture unavailable, keep reporting | `/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-unavailable` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-unavailable/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-unavailable/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-unavailable/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot-unavailable/compact-dark.webp) |
| Review a redacted screenshot and an attachment | `/dashboard/teams/fractalsynapse/feedback/spoke/screenshot` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/screenshot/compact-dark.webp) |
| Receipt after sending feedback | `/dashboard/teams/fractalsynapse/feedback/spoke/sent` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/sent/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/sent/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/sent/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/sent/compact-dark.webp) |
| Feedback open with the same host menu | `/dashboard/teams/fractalsynapse/feedback/spoke/submit` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/submit/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/submit/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/submit/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/submit/compact-dark.webp) |
| Read a clarification request | `/dashboard/teams/fractalsynapse/feedback/spoke/thread` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/thread/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/thread/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/thread/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/thread/compact-dark.webp) |
| Track your own feedback | `/dashboard/teams/fractalsynapse/feedback/spoke/track` | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/track/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/track/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/track/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/feedback/spoke/track/compact-dark.webp) |

#### app-user-identity

**A deployed app’s own sign-in and registration** · `App-owned identity handoff`

**Placement and access** deployed app or its configured identity service

**Workflows** [5.6 Offer sign-in or registration to an app's own users](#56-offer-sign-in-or-registration-to-an-apps-own-users)

The Workbench realm examples belong to a deployed application. The draft Platfolio contracts cover the owner’s dependency and configuration workflows. The app and issuer own their sign-in, registration, and user-session routes.

**OpenAPI operations** —

**MCP tools pointing to this surface** —

**Related surfaces** [Environment overview](#environment) · [Environment dependencies](#dependencies) · [Configuration](#configuration)

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| First-time invitee opens the app invitation | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/first-time-invite` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/first-time-invite/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/first-time-invite/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/first-time-invite/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/first-time-invite/compact-dark.webp) |
| Signed-in account needs an app invitation | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation-required` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation-required/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation-required/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation-required/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation-required/compact-dark.webp) |
| Accept the app role after identity verification | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invitation/compact-dark.webp) |
| App entry with invite-only access | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invite-only` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invite-only/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invite-only/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invite-only/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/invite-only/compact-dark.webp) |
| Open the app after accepting access | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/projects` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/projects/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/projects/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/projects/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/projects/compact-dark.webp) |
| Public app registration entry | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/public-access` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/public-access/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/public-access/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/public-access/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/public-access/compact-dark.webp) |
| Wait for verified email before granting the app role | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-email` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-email/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-email/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-email/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-email/compact-dark.webp) |
| Verify an invited app account | `/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-invite-email` | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-invite-email/light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-invite-email/dark.webp) | [Light](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-invite-email/compact-light.webp) · [Dark](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/app-user/verify-invite-email/compact-dark.webp) |
| App-scoped identity registration | `/realms/workbench-staging/login-actions/registration` | [Light](design/mockups/realms/workbench-staging/login-actions/registration/light.webp) · [Dark](design/mockups/realms/workbench-staging/login-actions/registration/dark.webp) | [Light](design/mockups/realms/workbench-staging/login-actions/registration/compact-light.webp) · [Dark](design/mockups/realms/workbench-staging/login-actions/registration/compact-dark.webp) |
| Create an app account from the invitation | `/realms/workbench-staging/login-actions/registration/invited` | [Light](design/mockups/realms/workbench-staging/login-actions/registration/invited/light.webp) · [Dark](design/mockups/realms/workbench-staging/login-actions/registration/invited/dark.webp) | [Light](design/mockups/realms/workbench-staging/login-actions/registration/invited/compact-light.webp) · [Dark](design/mockups/realms/workbench-staging/login-actions/registration/invited/compact-dark.webp) |
| App-scoped identity sign-in | `/realms/workbench-staging/protocol/openid-connect/auth` | [Light](design/mockups/realms/workbench-staging/protocol/openid-connect/auth/light.webp) · [Dark](design/mockups/realms/workbench-staging/protocol/openid-connect/auth/dark.webp) | [Light](design/mockups/realms/workbench-staging/protocol/openid-connect/auth/compact-light.webp) · [Dark](design/mockups/realms/workbench-staging/protocol/openid-connect/auth/compact-dark.webp) |

#### page-unavailable

**Page unavailable** · `Shared unavailable and 404 state` · [Sitemap behavior](sitemap.yaml#L62)

**Placement and access** hub and spoke

**Workflows** [10.1 Return directly to familiar operations](#101-return-directly-to-familiar-operations)

Use the state for an unresolved or out-of-scope destination without revealing whether the requested private resource exists. The draft defines a shared fallback.

**OpenAPI operations** —

**MCP tools pointing to this surface** —

| Mockup state | Example path | Desktop | Compact |
| --- | --- | --- | --- |
| Page unavailable `/404` | `/404` | [Light](design/mockups/404/light.webp) · [Dark](design/mockups/404/dark.webp) | [Light](design/mockups/404/compact-light.webp) · [Dark](design/mockups/404/compact-dark.webp) |

## OpenAPI and MCP lookup

HTTP paths are relative to the draft API base `/api/v2`. Placement, actor and effect below come from each OpenAPI operation’s policy. Use the source for exact inputs, outputs, errors, permissions, and feature flags. The MCP column links only tools bound to that exact operation. Worker tools use the private worker transport. Human approval and sensitive actions follow the browser-only policy. [MCP binding policy](mcp.yaml#L46) · [OpenAPI draft](openapi.yaml) · [MCP draft](mcp.yaml)

### Operations for System

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getInstallation`](openapi.yaml#L122) | `GET /system` | `both` · `public` · `read` | [Home](#home) · [Your workspaces](#workspace) (related) | [1.1](#11-understand-the-product-and-choose-a-path) · [10.3](#103-release-the-hub-and-rehearse-a-deployment-before-promotion) | [`platfolio_get_installation`](mcp.yaml#L110) |
| [`search`](openapi.yaml#L1238) | `GET /search` | `both` · `session` · `read` | [Search or go to](#global-search) (related) · [Your workspaces](#workspace) (related) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [10.1](#101-return-directly-to-familiar-operations) | [`platfolio_search`](mcp.yaml#L195) |

### Operations for Account

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getSession`](openapi.yaml#L140) | `GET /account/session` | `both` · `session` · `read` | [Your workspaces](#workspace) · [Sign in](#sign-in) (related) · [Complete sign-in](#auth-callback) (related) | [1.3](#13-register-sign-in-or-recover-access) · [1.4](#14-create-join-and-switch-teams) · [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) · [10.1](#101-return-directly-to-familiar-operations) · [10.3](#103-release-the-hub-and-rehearse-a-deployment-before-promotion) | — |
| [`createContinuation`](openapi.yaml#L161) | `POST /account/continuations` | `both` · `session` · `handoff` | [Sign in](#sign-in) (related) · [Complete sign-in](#auth-callback) (related) | [1.2](#12-browse-and-compare-platforms) · [1.3](#13-register-sign-in-or-recover-access) · [2.4](#24-discover-an-integration-and-reuse-its-connection) · [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) · [10.1](#101-return-directly-to-familiar-operations) | — |
| [`getPublicPerson`](openapi.yaml#L194) | `GET /profiles/people/{handle}` | `both` · `public` · `read` | [Public person profile](#person-profile) | [1.2](#12-browse-and-compare-platforms) · [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`getProfile`](openapi.yaml#L428) | `GET /account/profile` | `both` · `session` · `read` | [Account profile](#account) | [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`updateProfile`](openapi.yaml#L453) | `PUT /account/profile` | `both` · `session` · `record` | [Account profile](#account) | [4.6](#46-manage-people-and-account-settings) | — |
| [`uploadAvatar`](openapi.yaml#L487) | `POST /account/avatar` | `both` · `interactive_operator` · `handoff` | [Account profile](#account) | [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`listEmails`](openapi.yaml#L524) | `GET /account/emails` | `both` · `session` · `read` | [Emails](#account-emails) | [4.5](#45-follow-health-notifications-and-activity) | — |
| [`addEmail`](openapi.yaml#L547) | `POST /account/emails` | `both` · `session` · `record` | [Emails](#account-emails) | [1.3](#13-register-sign-in-or-recover-access) · [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) · [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`removeEmail`](openapi.yaml#L577) | `DELETE /account/emails/{emailId}` | `both` · `session` · `record` | [Emails](#account-emails) | [1.3](#13-register-sign-in-or-recover-access) · [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) · [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`sendEmailVerification`](openapi.yaml#L602) | `POST /account/emails/{emailId}/verification` | `both` · `interactive_operator` · `handoff` | [Emails](#account-emails) | [1.3](#13-register-sign-in-or-recover-access) · [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) · [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`confirmEmailVerification`](openapi.yaml#L634) | `POST /account/emails/{emailId}/confirmation` | `both` · `interactive_operator` · `handoff` | [Emails](#account-emails) | [1.3](#13-register-sign-in-or-recover-access) | — |
| [`setPrimaryEmail`](openapi.yaml#L671) | `POST /account/emails/{emailId}/primary` | `both` · `interactive_operator` · `handoff` | [Emails](#account-emails) | [4.6](#46-manage-people-and-account-settings) | — |
| [`sendPasswordReset`](openapi.yaml#L703) | `POST /account/password-reset` | `both` · `interactive_operator` · `handoff` | [Password](#account-password) | [1.3](#13-register-sign-in-or-recover-access) | — |
| [`listPlatformFollows`](openapi.yaml#L1375) | `GET /account/platform-follows` | `both` · `session` · `read` | [Profile](#account) · [Notification preferences](#account-notifications) · [Platform](#marketplace-listing) · [Spoke marketplace](#team-marketplace) | [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) | — |
| [`followPlatform`](openapi.yaml#L1401) | `PUT /account/platform-follows/{listingId}` | `both` · `session` · `record` | [Platform](#marketplace-listing) · [Spoke marketplace](#team-marketplace) | [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) | — |
| [`unfollowPlatform`](openapi.yaml#L1428) | `DELETE /account/platform-follows/{listingId}` | `both` · `session` · `record` | [Platform](#marketplace-listing) · [Spoke marketplace](#team-marketplace) | [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) | — |

### Operations for Teams

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getPublicTeam`](openapi.yaml#L217) | `GET /profiles/teams/{teamSlug}` | `both` · `public` · `read` | [Public team profile](#team-profile) | [1.2](#12-browse-and-compare-platforms) | — |
| [`listAgentGrants`](openapi.yaml#L240) | `GET /teams/{teamId}/agent-grants` | `both` · `owner` · `read` | [Agent access](#agent-grants) | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) (via page) | — |
| [`getAgentGrant`](openapi.yaml#L268) | `GET /teams/{teamId}/agent-grants/{agentGrantId}` | `both` · `owner` · `read` | [Agent access](#agent-grants) | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) (via page) | — |
| [`planAgentGrant`](openapi.yaml#L298) | `POST /teams/{teamId}/agent-grant-plans` | `both` · `interactive_team_owner` · `preview` | [Agent access](#agent-grants) | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | — |
| [`listAgentApiKeys`](openapi.yaml#L343) | `GET /teams/{teamId}/agent-grants/{agentGrantId}/keys` | `both` · `interactive_team_owner` · `read` | [Agent access](#agent-grants) | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) (via page) | — |
| [`issueAgentApiKey`](openapi.yaml#L365) | `POST /teams/{teamId}/agent-grants/{agentGrantId}/keys` | `both` · `interactive_team_owner` · `handoff` | [Agent access](#agent-grants) | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | — |
| [`revokeAgentApiKey`](openapi.yaml#L408) | `DELETE /teams/{teamId}/agent-grants/{agentGrantId}/keys/{agentApiKeyId}` | `both` · `interactive_team_owner` · `record` | [Agent access](#agent-grants) | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | — |
| [`listTeams`](openapi.yaml#L731) | `GET /teams` | `both` · `session` · `read` | [Your workspaces](#workspace) | [1.4](#14-create-join-and-switch-teams) | [`platfolio_list_teams`](mcp.yaml#L137) |
| [`createTeam`](openapi.yaml#L754) | `POST /teams` | `both` · `session` · `record` | [Create team](#new-team) | [1.4](#14-create-join-and-switch-teams) | — |
| [`resolveTeam`](openapi.yaml#L788) | `GET /team-addresses/{teamSlug}` | `both` · `session` · `read` | [Team overview](#team) | [1.4](#14-create-join-and-switch-teams) · [10.1](#101-return-directly-to-familiar-operations) | — |
| [`getTeam`](openapi.yaml#L814) | `GET /teams/{teamId}` | `both` · `member` · `read` | [Team overview](#team) · [Settings](#team-settings) | [1.4](#14-create-join-and-switch-teams) | [`platfolio_get_team`](mcp.yaml#L166) |
| [`updateTeam`](openapi.yaml#L844) | `PUT /teams/{teamId}` | `both` · `owner` · `record` | [Settings](#team-settings) | [4.6](#46-manage-people-and-account-settings) | — |
| [`listMembers`](openapi.yaml#L880) | `GET /teams/{teamId}/members` | `both` · `member` · `read` | [Members](#members) | [4.6](#46-manage-people-and-account-settings) | — |
| [`getMember`](openapi.yaml#L908) | `GET /teams/{teamId}/members/{memberId}` | `both` · `member` · `read` | [Members](#members) | [1.4](#14-create-join-and-switch-teams) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`changeMemberRole`](openapi.yaml#L942) | `PUT /teams/{teamId}/members/{memberId}` | `both` · `owner` · `record` | [Members](#members) | [4.6](#46-manage-people-and-account-settings) | — |
| [`removeMember`](openapi.yaml#L983) | `DELETE /teams/{teamId}/members/{memberId}` | `both` · `owner` · `record` | [Members](#members) | [4.6](#46-manage-people-and-account-settings) | — |
| [`listTeamInvitations`](openapi.yaml#L1014) | `GET /teams/{teamId}/invitations` | `both` · `owner` · `read` | [Team invitations](#team-invitations) | [1.4](#14-create-join-and-switch-teams) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`inviteMember`](openapi.yaml#L1041) | `POST /teams/{teamId}/invitations` | `both` · `owner` · `record` | [Team invitations](#team-invitations) | [1.4](#14-create-join-and-switch-teams) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`resendInvitation`](openapi.yaml#L1079) | `POST /teams/{teamId}/invitations/{invitationId}/resend` | `both` · `owner` · `record` | [Team invitations](#team-invitations) | [4.6](#46-manage-people-and-account-settings) | — |
| [`revokeInvitation`](openapi.yaml#L1112) | `DELETE /teams/{teamId}/invitations/{invitationId}` | `both` · `owner` · `record` | [Team invitations](#team-invitations) | [4.6](#46-manage-people-and-account-settings) | — |
| [`listInvitations`](openapi.yaml#L1185) | `GET /account/invitations` | `both` · `session` · `read` | [Your workspaces](#workspace) · [Invitations](#invitations) | [1.4](#14-create-join-and-switch-teams) | — |
| [`acceptInvitation`](openapi.yaml#L1209) | `POST /account/invitations/{invitationId}/acceptance` | `both` · `session` · `record` | [Invitations](#invitations) | [1.4](#14-create-join-and-switch-teams) | — |
| [`replaceInvitation`](openapi.yaml#L1143) | `POST /teams/{teamId}/invitations/{invitationId}/replacement` | `both` · `interactive_team_owner` · `record` | [Team invitations](#team-invitations) | [4.6](#46-manage-people-and-account-settings) | — |

### Operations for Activity

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listActivity`](openapi.yaml#L1276) | `GET /teams/{teamId}/activity` | `both` · `member` · `read` | [Team overview](#team) · [Activity](#team-activity) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.5](#45-follow-health-notifications-and-activity) | [`platfolio_list_activity`](mcp.yaml#L1651) |
| [`listNotifications`](openapi.yaml#L1308) | `GET /account/notifications` | `both` · `session` · `read` | [Your workspaces](#workspace) · [Notifications](#notifications) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.5](#45-follow-health-notifications-and-activity) · [9.5](#95-review-implement-and-release-an-approved-proposal) | — |
| [`markNotification`](openapi.yaml#L1341) | `PUT /account/notifications/{notificationId}` | `both` · `session` · `record` | [Notifications](#notifications) | [4.5](#45-follow-health-notifications-and-activity) | — |
| [`getNotificationPreferences`](openapi.yaml#L1456) | `GET /account/notification-preferences` | `both` · `session` · `read` | [Notification preferences](#account-notifications) | [4.5](#45-follow-health-notifications-and-activity) · [4.6](#46-manage-people-and-account-settings) (via page) | — |
| [`setNotificationPreferences`](openapi.yaml#L1481) | `PUT /account/notification-preferences` | `both` · `session` · `record` | [Notification preferences](#account-notifications) | [4.5](#45-follow-health-notifications-and-activity) | — |
| [`listNotificationRules`](openapi.yaml#L1513) | `GET /account/notification-rules` | `both` · `session` · `read` | [Notification preferences](#account-notifications) | [4.5](#45-follow-health-notifications-and-activity) | — |
| [`createNotificationRule`](openapi.yaml#L1536) | `POST /account/notification-rules` | `both` · `session` · `record` | [Notification preferences](#account-notifications) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.5](#45-follow-health-notifications-and-activity) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`getNotificationRule`](openapi.yaml#L1575) | `GET /account/notification-rules/{ruleId}` | `both` · `session` · `read` | [Notification preferences](#account-notifications) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.5](#45-follow-health-notifications-and-activity) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`updateNotificationRule`](openapi.yaml#L1605) | `PUT /account/notification-rules/{ruleId}` | `both` · `session` · `record` | [Notification preferences](#account-notifications) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.5](#45-follow-health-notifications-and-activity) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`removeNotificationRule`](openapi.yaml#L1643) | `DELETE /account/notification-rules/{ruleId}` | `both` · `session` · `record` | [Notification preferences](#account-notifications) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.5](#45-follow-health-notifications-and-activity) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`streamEvents`](openapi.yaml#L1668) | `GET /teams/{teamId}/events` | `both` · `member` · `read` | [Activity](#team-activity) | [4.5](#45-follow-health-notifications-and-activity) | — |

### Operations for Spokes

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listSpokePackages`](openapi.yaml#L1708) | `GET /spoke-packages` | `hub` · `session` · `read` | [Launch private Platfolio](#new-spoke) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) | [`platfolio_list_spoke_packages`](mcp.yaml#L543) |
| [`getSpokePackage`](openapi.yaml#L1739) | `GET /spoke-packages/{releaseId}` | `hub` · `session` · `read` | [Launch private Platfolio](#new-spoke) · [Private Platfolio](#spoke) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.6](#26-update-the-spoke-itself) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) | [`platfolio_get_spoke_package`](mcp.yaml#L574) |
| [`listSpokes`](openapi.yaml#L1758) | `GET /teams/{teamId}/spokes` | `hub` · `member` · `read` | [Team overview](#team) | [1.4](#14-create-join-and-switch-teams) | [`platfolio_list_spokes`](mcp.yaml#L598) |
| [`getSpoke`](openapi.yaml#L1800) | `GET /teams/{teamId}/spokes/{spokeId}` | `hub` · `member` · `read` | [Private Platfolio](#spoke) | [2.6](#26-update-the-spoke-itself) · [7.6](#76-permanently-remove-an-app-or-private-installation) · [10.3](#103-release-the-hub-and-rehearse-a-deployment-before-promotion) | [`platfolio_get_spoke`](mcp.yaml#L636) |
| [`planSpokeChange`](openapi.yaml#L1830) | `POST /teams/{teamId}/spoke-plans` | `hub` · `owner` · `preview` | [Launch private Platfolio](#new-spoke) · [Private Platfolio](#spoke) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.6](#26-update-the-spoke-itself) · [7.6](#76-permanently-remove-an-app-or-private-installation) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) | [`platfolio_plan_spoke_change`](mcp.yaml#L1863) |
| [`revealSpokeBootstrap`](openapi.yaml#L1857) | `POST /teams/{teamId}/spokes/{spokeId}/first-sign-in` | `hub` · `interactive_team_owner` · `handoff` | [Private Platfolio](#spoke) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) | — |
| [`listSpokeDomains`](openapi.yaml#L1896) | `GET /teams/{teamId}/spokes/{spokeId}/domains` | `hub` · `member` · `read` | [Workspace domains](#spoke-domains) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [4.3](#43-configure-secrets-and-domains) (via page) | [`platfolio_list_spoke_domains`](mcp.yaml#L659) |
| [`planSpokeDomain`](openapi.yaml#L1928) | `POST /teams/{teamId}/spokes/{spokeId}/domain-plans` | `hub` · `owner` · `preview` | [Workspace domains](#spoke-domains) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [4.3](#43-configure-secrets-and-domains) | [`platfolio_plan_spoke_domain`](mcp.yaml#L1872) |
| [`probeSpokeDomain`](openapi.yaml#L1976) | `POST /teams/{teamId}/spokes/{spokeId}/domain-probes` | `hub` · `owner` · `record` | [Workspace domains](#spoke-domains) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [4.3](#43-configure-secrets-and-domains) | — |

### Operations for Private setup

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getSetup`](openapi.yaml#L2018) | `GET /setup` | `spoke` · `session` · `read` | [Finish private workspace setup](#owner-setup) | [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.3](#23-connect-the-marketplace-during-guided-setup) | — |
| [`setSetupChoice`](openapi.yaml#L2038) | `PUT /setup` | `spoke` · `local_owner` · `handoff` | [Finish private workspace setup](#owner-setup) | [2.3](#23-connect-the-marketplace-during-guided-setup) | — |
| [`getMail`](openapi.yaml#L2071) | `GET /setup/mail` | `both` · `installation_admin` · `read` | [Finish private workspace setup](#owner-setup) · [Administration](#installation-admin) | [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) | — |
| [`verifyMail`](openapi.yaml#L2096) | `PUT /setup/mail` | `both` · `installation_admin` · `handoff` | [Finish private workspace setup](#owner-setup) · [Administration](#installation-admin) | [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) | — |
| [`getVault`](openapi.yaml#L2132) | `GET /setup/vault` | `spoke` · `session` · `read` | [Finish private workspace setup](#owner-setup) · [Administration](#installation-admin) | [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) | — |
| [`runVaultRecovery`](openapi.yaml#L2153) | `POST /setup/vault/recovery` | `spoke` · `local_owner` · `handoff` | [Finish private workspace setup](#owner-setup) | [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) | — |
| [`downloadVaultRecovery`](openapi.yaml#L2189) | `GET /setup/vault/recovery/{operationId}` | `spoke` · `local_owner` · `read` | [Finish private workspace setup](#owner-setup) | [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) | — |
| [`getMarketplaceConnection`](openapi.yaml#L2219) | `GET /teams/{teamId}/marketplace-connection` | `spoke` · `member` · `read` | [Connections](#connections) · [Spoke marketplace](#team-marketplace) | [2.3](#23-connect-the-marketplace-during-guided-setup) | [`platfolio_get_marketplace_connection`](mcp.yaml#L482) |
| [`enrollMarketplace`](openapi.yaml#L2244) | `POST /teams/{teamId}/marketplace-connection` | `spoke` · `interactive_team_owner` · `handoff` | [Finish private workspace setup](#owner-setup) · [Connections](#connections) | [2.3](#23-connect-the-marketplace-during-guided-setup) | — |
| [`planMarketplaceDisconnection`](openapi.yaml#L2292) | `POST /teams/{teamId}/marketplace-connection/disconnection-plans` | `spoke` · `owner` · `preview` | [Connections](#connections) | [2.5](#25-inspect-repair-or-disconnect-an-integration) | [`platfolio_plan_marketplace_disconnection`](mcp.yaml#L2161) |

### Operations for Identity

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getFederation`](openapi.yaml#L2325) | `GET /identity/federation` | `spoke` · `session` · `read` | [Sign-in methods](#account-sign-in) · [Administration](#installation-admin) | [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) | — |
| [`setFederation`](openapi.yaml#L2351) | `PUT /identity/federation` | `spoke` · `local_owner` · `handoff` | [Administration](#installation-admin) | [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) | — |
| [`beginHubLink`](openapi.yaml#L2393) | `POST /account/hub-link` | `spoke` · `interactive_operator` · `handoff` | [Sign-in methods](#account-sign-in) | [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) | — |
| [`confirmHubLink`](openapi.yaml#L9085) | `POST /account/hub-link/confirmation` | `spoke` · `interactive_operator` · `handoff` | [Complete sign-in](#auth-callback) · [Sign-in methods](#account-sign-in) | [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) | — |
| [`unlinkHubAccount`](openapi.yaml#L2431) | `DELETE /account/hub-link` | `spoke` · `interactive_operator` · `handoff` | [Sign-in methods](#account-sign-in) | [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) | — |

### Operations for Integrations

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listIntegrations`](openapi.yaml#L2462) | `GET /integrations` | `both` · `public` · `read` | [Integrations](#integrations) · [Connections](#connections) | [2.4](#24-discover-an-integration-and-reuse-its-connection) | [`platfolio_list_integrations`](mcp.yaml#L358) |
| [`getIntegration`](openapi.yaml#L2493) | `GET /integrations/{integrationId}` | `both` · `public` · `read` | [Integration](#integration) | [2.4](#24-discover-an-integration-and-reuse-its-connection) | [`platfolio_get_integration`](mcp.yaml#L391) |

### Operations for Connections

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listConnections`](openapi.yaml#L2516) | `GET /teams/{teamId}/connections` | `both` · `member` · `read` | [Connections](#connections) · [Launch private Platfolio](#new-spoke) · [Add app](#app-new) | [2.4](#24-discover-an-integration-and-reuse-its-connection) | [`platfolio_list_connections`](mcp.yaml#L420) |
| [`beginConnection`](openapi.yaml#L2547) | `POST /teams/{teamId}/connections` | `both` · `interactive_team_owner` · `handoff` | [Connections](#connections) · [Launch private Platfolio](#new-spoke) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.4](#24-discover-an-integration-and-reuse-its-connection) · [3.1](#31-start-a-new-source-project-from-a-starter-template) | — |
| [`getConnection`](openapi.yaml#L2586) | `GET /teams/{teamId}/connections/{connectionId}` | `both` · `member` · `read` | [Connection](#connection) | [2.4](#24-discover-an-integration-and-reuse-its-connection) · [2.5](#25-inspect-repair-or-disconnect-an-integration) | [`platfolio_get_connection`](mcp.yaml#L452) |
| [`reauthorizeConnection`](openapi.yaml#L2616) | `POST /teams/{teamId}/connections/{connectionId}/reauthorization` | `both` · `interactive_team_owner` · `handoff` | [Connection](#connection) | [2.5](#25-inspect-repair-or-disconnect-an-integration) · [2.6](#26-update-the-spoke-itself) | — |
| [`completeIntegration`](openapi.yaml#L2657) | `GET /callbacks/integrations/{integrationId}` | `both` · `provider_callback` · `handoff` | [Connection](#connection) (related) · [Add app](#app-new) (related) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.4](#24-discover-an-integration-and-reuse-its-connection) · [2.5](#25-inspect-repair-or-disconnect-an-integration) | — |
| [`planConnectionChange`](openapi.yaml#L2701) | `POST /teams/{teamId}/connection-plans` | `both` · `owner` · `preview` | [Connection](#connection) · [Connections](#connections) (related) | [2.5](#25-inspect-repair-or-disconnect-an-integration) | [`platfolio_plan_connection_change`](mcp.yaml#L2123) |
| [`listGithubRepositoryTags`](openapi.yaml#L2560) | `GET /teams/{teamId}/connections/github/tags` | `spoke` · `owner` · `read` | [Add app](#app-new) · [Configuration](#configuration) · [Listing and releases](#listing-editor) | [3.2](#32-bring-an-existing-compose-project) · [6.1](#61-develop-and-build-through-the-teams-repository) | [`platfolio_list_github_repository_tags`](mcp.yaml#L700) |
| [`listGithubComposeFiles`](openapi.yaml#L2593) | `GET /teams/{teamId}/connections/github/compose-files` | `spoke` · `owner` · `read` | [Add app](#app-new) · [Configuration](#configuration) | [3.2](#32-bring-an-existing-compose-project) · [6.1](#61-develop-and-build-through-the-teams-repository) | [`platfolio_list_github_compose_files`](mcp.yaml#L736) |

### Operations for Registry

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getRegistry`](openapi.yaml#L2739) | `GET /teams/{teamId}/registry` | `spoke` · `member` · `read` | [Container registry](#registry) | [6.2](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3](#63-sync-or-retain-an-acquired-release) | [`platfolio_get_registry`](mcp.yaml#L511) |
| [`provisionIncludedRegistry`](openapi.yaml#L2765) | `POST /teams/{teamId}/registry/included` | `spoke` · `owner` · `record` | [Finish private workspace setup](#owner-setup) · [Container registry](#registry) | [6.2](#62-use-the-included-registry-or-connect-an-existing-one) | — |
| [`attachExistingRegistry`](openapi.yaml#L2798) | `POST /teams/{teamId}/registry/existing` | `spoke` · `interactive_team_owner` · `handoff` | [Finish private workspace setup](#owner-setup) · [Container registry](#registry) | [6.2](#62-use-the-included-registry-or-connect-an-existing-one) | — |
| [`listRegistryKeys`](openapi.yaml#L2838) | `GET /teams/{teamId}/registry/keys` | `spoke` · `owner` · `read` | [Container registry](#registry) | [2.4](#24-discover-an-integration-and-reuse-its-connection) · [2.5](#25-inspect-repair-or-disconnect-an-integration) · [6.1](#61-develop-and-build-through-the-teams-repository) · [6.2](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3](#63-sync-or-retain-an-acquired-release) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) (via page) | — |
| [`issueRegistryKey`](openapi.yaml#L2865) | `POST /teams/{teamId}/registry/keys` | `spoke` · `interactive_team_owner` · `handoff` | [Container registry](#registry) | [6.2](#62-use-the-included-registry-or-connect-an-existing-one) | — |
| [`revokeRegistryKey`](openapi.yaml#L2902) | `DELETE /teams/{teamId}/registry/keys/{registryKeyId}` | `spoke` · `interactive_team_owner` · `handoff` | [Container registry](#registry) | [2.5](#25-inspect-repair-or-disconnect-an-integration) · [6.2](#62-use-the-included-registry-or-connect-an-existing-one) | — |

### Operations for Apps

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listApps`](openapi.yaml#L2931) | `GET /teams/{teamId}/apps` | `spoke` · `member` · `read` | [Team overview](#team) · [Apps](#apps) | [4.1](#41-find-the-app-or-issue-that-needs-attention) | [`platfolio_list_apps`](mcp.yaml#L697) |
| [`prepareApp`](openapi.yaml#L3076) | `POST /teams/{teamId}/apps` | `spoke` · `owner` · `record` | [Add app](#app-new) | [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.2](#32-bring-an-existing-compose-project) · [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [6.1](#61-develop-and-build-through-the-teams-repository) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) | [`platfolio_prepare_app_draft`](mcp.yaml#L2302) |
| [`resolveApp`](openapi.yaml#L3007) | `GET /teams/{teamId}/app-addresses/{appSlug}` | `spoke` · `member` · `read` | [Add app](#app-new) · [App overview](#app) | [10.1](#101-return-directly-to-familiar-operations) | — |
| [`getApp`](openapi.yaml#L3037) | `GET /teams/{teamId}/apps/{appId}` | `spoke` · `member` · `read` | [App overview](#app) · [App dependencies](#app-dependencies) | [1.4](#14-create-join-and-switch-teams) · [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.4](#44-change-application-specific-settings) · [5.1](#51-expose-and-share-a-service-contract) · [5.2](#52-discover-a-shared-service-offered-by-another-spoke) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.1](#61-develop-and-build-through-the-teams-repository) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [8.2](#82-create-a-listing-and-publish-a-release) · [10.1](#101-return-directly-to-familiar-operations) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) (via page) | [`platfolio_get_app`](mcp.yaml#L730) |
| [`getAppDeploymentDefinition`](openapi.yaml#L3178) | `GET /teams/{teamId}/apps/{appId}/deployment-definition` | `spoke` · `member` · `read` | [Add app](#app-new) · [Configuration](#configuration) | [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) | [`platfolio_get_app_deployment_definition`](mcp.yaml#L975) |
| [`getAppComposeSource`](openapi.yaml#L3243) | `GET /teams/{teamId}/apps/{appId}/deployment-definition/compose` | `spoke` · `interactive_team_owner` · `read` | [Add app](#app-new) · [Configuration](#configuration) | [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) | — |
| [`getAppReleaseRecipe`](openapi.yaml#L3276) | `GET /teams/{teamId}/apps/{appId}/deployment-definition/recipe` | `spoke` · `interactive_team_owner` · `read` | [Configuration](#configuration) | [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4](#34-review-deploy-and-verify-the-first-environment) | — |
| [`listEnvironments`](openapi.yaml#L3121) | `GET /teams/{teamId}/apps/{appId}/environments` | `spoke` · `member` · `read` | [App overview](#app) · [App dependencies](#app-dependencies) | [1.4](#14-create-join-and-switch-teams) · [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.4](#44-change-application-specific-settings) · [5.1](#51-expose-and-share-a-service-contract) · [5.2](#52-discover-a-shared-service-offered-by-another-spoke) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.1](#61-develop-and-build-through-the-teams-repository) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [8.2](#82-create-a-listing-and-publish-a-release) · [10.1](#101-return-directly-to-familiar-operations) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) (via page) | [`platfolio_list_environments`](mcp.yaml#L760) |
| [`createEnvironment`](openapi.yaml#L3152) | `POST /teams/{teamId}/apps/{appId}/environments` | `spoke` · `owner` · `record` | [App overview](#app) · [Environment overview](#environment) | [3.4](#34-review-deploy-and-verify-the-first-environment) | — |
| [`getEnvironment`](openapi.yaml#L3194) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}` | `spoke` · `member` · `read` | [Environment overview](#environment) · [Lifecycle](#lifecycle) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.4](#74-stop-an-app-and-resume-from-retained-storage) · [10.1](#101-return-directly-to-familiar-operations) | [`platfolio_get_environment`](mcp.yaml#L792) |
| [`checkEnvironment`](openapi.yaml#L3345) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/checks` | `spoke` · `owner` · `record` | [Environment overview](#environment) | [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [4.3](#43-configure-secrets-and-domains) · [4.4](#44-change-application-specific-settings) · [4.5](#45-follow-health-notifications-and-activity) · [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4](#74-stop-an-app-and-resume-from-retained-storage) | — |
| [`getConfiguration`](openapi.yaml#L3391) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/configuration` | `spoke` · `member` · `read` | [Configuration](#configuration) | [3.2](#32-bring-an-existing-compose-project) · [4.3](#43-configure-secrets-and-domains) · [4.4](#44-change-application-specific-settings) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) | [`platfolio_get_configuration_status`](mcp.yaml#L1082) |
| [`setConfiguration`](openapi.yaml#L3429) | `PUT /teams/{teamId}/apps/{appId}/environments/{environment}/configuration` | `spoke` · `owner` · `record` | [Configuration](#configuration) | [3.2](#32-bring-an-existing-compose-project) · [4.4](#44-change-application-specific-settings) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) | — |
| [`getHostingMappings`](openapi.yaml#L3587) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings` | `spoke` · `member` · `read` | [Add app](#app-new) · [Configuration](#configuration) | [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) | [`platfolio_get_hosting_mappings`](mcp.yaml#L1006) |
| [`setHostingMappings`](openapi.yaml#L3615) | `PUT /teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings` | `spoke` · `owner` · `record` | [Add app](#app-new) · [Configuration](#configuration) | [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) | [`platfolio_set_hosting_mappings`](mcp.yaml#L1037) |
| [`placeSecret`](openapi.yaml#L3589) | `PUT /teams/{teamId}/apps/{appId}/environments/{environment}/secrets/{name}` | `spoke` · `interactive_team_owner` · `handoff` | [Configuration](#configuration) | [4.3](#43-configure-secrets-and-domains) | — |
| [`getAppAccess`](openapi.yaml#L3424) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/app-access` | `spoke` · `owner` · `read` | [Configuration](#configuration) | [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) | — |
| [`listAppAccessGrants`](openapi.yaml#L3460) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/app-access/grants` | `spoke` · `owner` · `read` | [Configuration](#configuration) | [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) | — |
| [`inviteAppUser`](openapi.yaml#L3497) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/app-access/grants` | `spoke` · `interactive_team_owner` · `record` | [Configuration](#configuration) | [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) | — |
| [`planAppAccessChange`](openapi.yaml#L3542) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/app-access/plans` | `spoke` · `interactive_team_owner` · `preview` | [Configuration](#configuration) | [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) | — |

### Operations for Deployments

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listDeployments`](openapi.yaml#L3637) | `GET /teams/{teamId}/deployments` | `spoke` · `member` · `read` | [Team deployments](#team-deployments) | [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.2](#42-inspect-or-retry-a-build-or-deployment) | — |
| [`listEnvironmentDeployments`](openapi.yaml#L3677) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/deployments` | `spoke` · `member` · `read` | [Environment deployments](#deployments) | [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [6.1](#61-develop-and-build-through-the-teams-repository) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) · [10.1](#101-return-directly-to-familiar-operations) (via page) | [`platfolio_list_deployments`](mcp.yaml#L823) |
| [`getDeployment`](openapi.yaml#L3834) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}` | `spoke` · `member` · `read` | [Deployment evidence](#deployment) | [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [6.1](#61-develop-and-build-through-the-teams-repository) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) | [`platfolio_get_deployment`](mcp.yaml#L937) |
| [`requestBuild`](openapi.yaml#L3872) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/builds` | `spoke` · `owner` · `record` | [Configuration](#configuration) · [Environment deployments](#deployments) | [3.1](#31-start-a-new-source-project-from-a-starter-template) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [6.1](#61-develop-and-build-through-the-teams-repository) | [`platfolio_prepare_app_images`](mcp.yaml#L2339) |
| [`planEnvironmentChange`](openapi.yaml#L3922) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/plans` | `spoke` · `owner` · `preview` | [Environment overview](#environment) · [Environment deployments](#deployments) · [Lifecycle](#lifecycle) | [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [4.4](#44-change-application-specific-settings) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4](#74-stop-an-app-and-resume-from-retained-storage) · [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) · [7.6](#76-permanently-remove-an-app-or-private-installation) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | [`platfolio_plan_deployment`](mcp.yaml#L1852) |
| [`planAppHandover`](openapi.yaml#L3855) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/handovers` | `spoke` · `owner` · `preview` | [Lifecycle](#lifecycle) · [Review change](#review-plan) | [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) | — |
| [`getAppHandover`](openapi.yaml#L3897) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/handovers/{handoverId}` | `spoke` · `session` · `read` | [Operation](#operation) | [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) | — |
| [`recordAppHandoverVerification`](openapi.yaml#L3938) | `PUT /teams/{teamId}/apps/{appId}/environments/{environment}/handovers/{handoverId}/verification` | `spoke` · `member` · `write` | [Operation](#operation) | [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) | — |

### Operations for Domains

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listDomains`](openapi.yaml#L3982) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/domains` | `spoke` · `member` · `read` | [Domains](#app-domains) | [4.3](#43-configure-secrets-and-domains) · [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) | [`platfolio_list_required_dns_records`](mcp.yaml#L1040) |
| [`planDomain`](openapi.yaml#L4024) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/domain-plans` | `spoke` · `owner` · `preview` | [Domains](#app-domains) | [4.3](#43-configure-secrets-and-domains) | [`platfolio_plan_domain`](mcp.yaml#L1826) |
| [`probeDomain`](openapi.yaml#L4076) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/domain-probes` | `spoke` · `owner` · `record` | [Domains](#app-domains) | [4.3](#43-configure-secrets-and-domains) | — |

### Operations for Shared services

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`discoverServices`](openapi.yaml#L4128) | `GET /shared-services` | `both` · `session` · `read` | [Environment dependencies](#dependencies) | [5.2](#52-discover-a-shared-service-offered-by-another-spoke) | [`platfolio_discover_shared_services`](mcp.yaml#L1120) |
| [`getService`](openapi.yaml#L4171) | `GET /shared-services/{serviceId}` | `both` · `session` · `read` | [Environment dependencies](#dependencies) | [5.1](#51-expose-and-share-a-service-contract) · [5.2](#52-discover-a-shared-service-offered-by-another-spoke) | [`platfolio_get_shared_service`](mcp.yaml#L1166) |

### Operations for Bindings

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listProvidedServices`](openapi.yaml#L4203) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/services` | `spoke` · `member` · `read` | [Environment dependencies](#dependencies) | [5.1](#51-expose-and-share-a-service-contract) · [5.4](#54-replace-revoke-or-retire-a-shared-service) | — |
| [`draftService`](openapi.yaml#L4238) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/services` | `spoke` · `owner` · `record` | [Environment dependencies](#dependencies) | [5.1](#51-expose-and-share-a-service-contract) | — |
| [`planServicePublication`](openapi.yaml#L4286) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/service-publication-plans` | `spoke` · `owner` · `preview` | [Environment dependencies](#dependencies) | [5.1](#51-expose-and-share-a-service-contract) · [5.4](#54-replace-revoke-or-retire-a-shared-service) | [`platfolio_plan_service_publication`](mcp.yaml#L1963) |
| [`listBindings`](openapi.yaml#L4338) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/bindings` | `spoke` · `member` · `read` | [Environment dependencies](#dependencies) | [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [7.4](#74-stop-an-app-and-resume-from-retained-storage) · [7.6](#76-permanently-remove-an-app-or-private-installation) | [`platfolio_list_service_bindings`](mcp.yaml#L1080) |
| [`listServiceRequests`](openapi.yaml#L4374) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/services/{serviceId}/requests` | `spoke` · `owner` · `read` | [Environment dependencies](#dependencies) | [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`requestBinding`](openapi.yaml#L4414) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/binding-requests` | `spoke` · `owner` · `record` | [Environment dependencies](#dependencies) | [5.2](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`decideBindingRequest`](openapi.yaml#L4460) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/services/{serviceId}/requests/{requestId}/decision` | `spoke` · `interactive_team_owner` · `record` | [Environment dependencies](#dependencies) | [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`planBindingChange`](openapi.yaml#L4510) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/binding-plans` | `spoke` · `owner` · `preview` | [Environment dependencies](#dependencies) | [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) | [`platfolio_plan_binding`](mcp.yaml#L1916) |

### Operations for Recovery

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getBackupStatus`](openapi.yaml#L4558) | `GET /teams/{teamId}/backups` | `spoke` · `member` · `read` | [Backups and restore points](#team-backups) · [Lifecycle](#lifecycle) | [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) | [`platfolio_get_backup_status`](mcp.yaml#L1202) |
| [`setBackupPolicy`](openapi.yaml#L4595) | `PUT /teams/{teamId}/backups/policy` | `spoke` · `owner` · `record` | [Backups and restore points](#team-backups) | [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) | — |
| [`getSpokeBackupStatus`](openapi.yaml#L4641) | `GET /recovery/backup-status` | `spoke` · `local_owner` · `read` | [Private workspace recovery](#installation-recovery) | [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [10.3](#103-release-the-hub-and-rehearse-a-deployment-before-promotion) | — |
| [`setSpokeBackupPolicy`](openapi.yaml#L4673) | `PUT /recovery/backup-policy` | `spoke` · `local_owner` · `record` | [Private workspace recovery](#installation-recovery) | [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) | — |
| [`listSpokeRestorePoints`](openapi.yaml#L4717) | `GET /recovery/restore-points` | `spoke` · `local_owner` · `read` | [Private workspace recovery](#installation-recovery) | [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) | — |
| [`planSpokeRestore`](openapi.yaml#L4747) | `POST /recovery/spoke-restore-plans` | `spoke` · `local_owner` · `preview` | [Private workspace recovery](#installation-recovery) | [7.3](#73-restore-a-checkpoint-with-the-hub-offline) | — |
| [`listRestorePoints`](openapi.yaml#L4788) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/restore-points` | `spoke` · `member` · `read` | [Lifecycle](#lifecycle) | [7.1](#71-roll-back-an-image-only-change) · [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) | [`platfolio_list_restore_points`](mcp.yaml#L1231) |
| [`requestCheckpoint`](openapi.yaml#L4823) | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/restore-points` | `spoke` · `owner` · `record` | [Lifecycle](#lifecycle) | [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) | — |
| [`getRestorePoint`](openapi.yaml#L4869) | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/restore-points/{restorePointId}` | `spoke` · `member` · `read` | [Lifecycle](#lifecycle) | [7.3](#73-restore-a-checkpoint-with-the-hub-offline) | [`platfolio_get_restore_point`](mcp.yaml#L1271) |

### Operations for Change journal

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getPlan`](openapi.yaml#L5029) | `GET /plans/{planId}` | `both` · `session` · `read` | [Review change](#review-plan) | [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | [`platfolio_get_plan`](mcp.yaml#L1683) |
| [`approvePlan`](openapi.yaml#L5057) | `POST /plans/{planId}/approvals` | `both` · `interactive_operator` · `approval` | [Review change](#review-plan) | [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [5.1](#51-expose-and-share-a-service-contract) · [5.4](#54-replace-revoke-or-retire-a-shared-service) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [7.6](#76-permanently-remove-an-app-or-private-installation) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | — |
| [`applyPlan`](openapi.yaml#L5097) | `POST /plans/{planId}/applications` | `both` · `session` · `apply` | [Review change](#review-plan) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.6](#26-update-the-spoke-itself) · [3.2](#32-bring-an-existing-compose-project) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [5.1](#51-expose-and-share-a-service-contract) · [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4](#74-stop-an-app-and-resume-from-retained-storage) · [7.6](#76-permanently-remove-an-app-or-private-installation) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | [`platfolio_apply_approved_change`](mcp.yaml#L2410) |
| [`getOperation`](openapi.yaml#L5141) | `GET /operations/{operationId}` | `both` · `session` · `read` | [Operation](#operation) · [Deployment evidence](#deployment) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.5](#25-inspect-repair-or-disconnect-an-integration) · [2.6](#26-update-the-spoke-itself) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [4.4](#44-change-application-specific-settings) · [6.1](#61-develop-and-build-through-the-teams-repository) · [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) · [7.6](#76-permanently-remove-an-app-or-private-installation) · [10.1](#101-return-directly-to-familiar-operations) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [10.3](#103-release-the-hub-and-rehearse-a-deployment-before-promotion) | [`platfolio_get_operation`](mcp.yaml#L1785) |
| [`retryOperation`](openapi.yaml#L5050) | `POST /operations/{operationId}/retries` | `both` · `session` · `retry` | [Operation](#operation) · [Deployment evidence](#deployment) | [4.2](#42-inspect-or-retry-a-build-or-deployment) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) | [`platfolio_retry_operation`](mcp.yaml#L2310) |
| [`cancelOperation`](openapi.yaml#L5085) | `POST /operations/{operationId}/cancellation` | `both` · `session` · `cancel` | [Operation](#operation) · [Deployment evidence](#deployment) | [4.2](#42-inspect-or-retry-a-build-or-deployment) | [`platfolio_cancel_operation`](mcp.yaml#L2347) |

### Operations for Catalog

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listPlatforms`](openapi.yaml#L5118) | `GET /platforms` | `both` · `public` · `read` | [Explore platforms](#marketplace) · [Add app](#app-new) · [Spoke marketplace](#team-marketplace) | [1.1](#11-understand-the-product-and-choose-a-path) · [1.2](#12-browse-and-compare-platforms) | [`platfolio_list_platforms`](mcp.yaml#L230) |
| [`getPlatform`](openapi.yaml#L5166) | `GET /platforms/{listingId}` | `both` · `public` · `read` | [Platform](#marketplace-listing) · [Spoke marketplace](#team-marketplace) | [1.1](#11-understand-the-product-and-choose-a-path) · [1.2](#12-browse-and-compare-platforms) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) | [`platfolio_get_platform`](mcp.yaml#L268) |
| [`listPlatformReleases`](openapi.yaml#L5189) | `GET /platforms/{listingId}/releases` | `both` · `public` · `read` | [Platform](#marketplace-listing) · [Releases](#marketplace-releases) · [Spoke marketplace](#team-marketplace) | [1.2](#12-browse-and-compare-platforms) | [`platfolio_list_platform_releases`](mcp.yaml#L297) |
| [`getPlatformRelease`](openapi.yaml#L5339) | `GET /platforms/{listingId}/releases/{releaseId}` | `both` · `public` · `read` | [Release](#marketplace-release) · [Spoke marketplace](#team-marketplace) | [1.2](#12-browse-and-compare-platforms) · [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [8.2](#82-create-a-listing-and-publish-a-release) · [10.3](#103-release-the-hub-and-rehearse-a-deployment-before-promotion) | [`platfolio_get_platform_release`](mcp.yaml#L331) |
| [`listHubPublishing`](openapi.yaml#L6728) | `GET /teams/{teamId}/published-platforms` | `hub` · `member` · `read` | [Hub publishing](#hub-publishing) | [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) (via page) | — |

### Operations for Acquisitions

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listReceipts`](openapi.yaml#L5243) | `GET /teams/{teamId}/receipts` | `spoke` · `member` · `read` | [Acquisitions](#receipts) | [2.3](#23-connect-the-marketplace-during-guided-setup) · [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.3](#63-sync-or-retain-an-acquired-release) · [6.4](#64-review-a-newer-release-and-stage-it) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) (via page) | [`platfolio_list_receipts`](mcp.yaml#L1309) |
| [`acquireRelease`](openapi.yaml#L5270) | `POST /teams/{teamId}/receipts` | `spoke` · `owner` · `record` | [Add app](#app-new) | [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.4](#64-review-a-newer-release-and-stage-it) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | — |
| [`getReceipt`](openapi.yaml#L5317) | `GET /teams/{teamId}/receipts/{receiptId}` | `spoke` · `member` · `read` | [Add app](#app-new) · [Acquired release](#receipt) | [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.3](#63-sync-or-retain-an-acquired-release) · [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4](#84-buy-a-paid-release-or-eligible-service-offer) | [`platfolio_get_receipt`](mcp.yaml#L1340) |
| [`getRetainedRelease`](openapi.yaml#L5347) | `GET /teams/{teamId}/receipts/{receiptId}/retention` | `spoke` · `member` · `read` | [Add app](#app-new) · [Acquired release](#receipt) | [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.2](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3](#63-sync-or-retain-an-acquired-release) · [6.4](#64-review-a-newer-release-and-stage-it) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | [`platfolio_get_retained_release`](mcp.yaml#L1370) |
| [`retainRelease`](openapi.yaml#L5376) | `POST /teams/{teamId}/receipts/{receiptId}/retention` | `spoke` · `owner` · `record` | [Add app](#app-new) · [Acquired release](#receipt) | [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.3](#63-sync-or-retain-an-acquired-release) | [`platfolio_retain_acquired_release`](mcp.yaml#L2235) |
| [`getCoverage`](openapi.yaml#L5418) | `GET /teams/{teamId}/coverage/{listingId}` | `spoke` · `member` · `read` | [Acquisitions](#receipts) | [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [6.4](#64-review-a-newer-release-and-stage-it) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | [`platfolio_get_coverage`](mcp.yaml#L1400) |

### Operations for Publishing

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listPublishingListings`](openapi.yaml#L5448) | `GET /teams/{teamId}/listings` | `spoke` · `member` · `read` | [Spoke publishing](#publishing) | [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | [`platfolio_list_publishing_listings`](mcp.yaml#L1430) |
| [`createListing`](openapi.yaml#L5598) | `POST /teams/{teamId}/listings` | `spoke` · `owner` · `record` | [Spoke publishing](#publishing) | [8.2](#82-create-a-listing-and-publish-a-release) | — |
| [`getPublishingListing`](openapi.yaml#L5513) | `GET /teams/{teamId}/listings/{listingId}` | `spoke` · `member` · `read` | [Listing and releases](#listing-editor) | [6.1](#61-develop-and-build-through-the-teams-repository) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`updateListing`](openapi.yaml#L5670) | `PUT /teams/{teamId}/listings/{listingId}` | `spoke` · `owner` · `record` | [Listing and releases](#listing-editor) | [8.2](#82-create-a-listing-and-publish-a-release) | — |
| [`listPublishingReleases`](openapi.yaml#L5589) | `GET /teams/{teamId}/listings/{listingId}/releases` | `spoke` · `member` · `read` | [Listing and releases](#listing-editor) | [6.1](#61-develop-and-build-through-the-teams-repository) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | [`platfolio_list_publishing_releases`](mcp.yaml#L1461) |
| [`draftRelease`](openapi.yaml#L5744) | `POST /teams/{teamId}/release-drafts` | `spoke` · `owner` · `record` | [Listing and releases](#listing-editor) | [6.1](#61-develop-and-build-through-the-teams-repository) · [8.2](#82-create-a-listing-and-publish-a-release) | [`platfolio_draft_release`](mcp.yaml#L2082) |
| [`planPublication`](openapi.yaml#L5785) | `POST /teams/{teamId}/publication-plans` | `spoke` · `owner` · `preview` | [Listing and releases](#listing-editor) | [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [9.5](#95-review-implement-and-release-an-approved-proposal) | [`platfolio_plan_release_publication`](mcp.yaml#L2113) |
| [`planListingVisibility`](openapi.yaml#L5699) | `POST /teams/{teamId}/listing-visibility-plans` | `spoke` · `owner` · `preview` | [Listing and releases](#listing-editor) | [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) | [`platfolio_plan_listing_visibility`](mcp.yaml#L2047) |
| [`planCoverage`](openapi.yaml#L5737) | `POST /teams/{teamId}/coverage-plans` | `spoke` · `owner` · `preview` | [Listing and releases](#listing-editor) | [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) | [`platfolio_plan_coverage`](mcp.yaml#L2085) |

### Operations for Installation bridge

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`redeemEnrollment`](openapi.yaml#L5775) | `POST /bridge/marketplace/enrollments` | `hub` · `installation` · `record` | [Finish private workspace setup](#owner-setup) (related) | [2.3](#23-connect-the-marketplace-during-guided-setup) | — |
| [`issueSpokeReceipt`](openapi.yaml#L5805) | `POST /bridge/marketplace/acquisitions` | `hub` · `installation` · `record` | [Add app](#app-new) (related) | [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) | — |
| [`acceptPublication`](openapi.yaml#L5962) | `POST /bridge/marketplace/publications` | `hub` · `installation` · `record` | [Hub publishing](#hub-publishing) (related) · [Listing and releases](#listing-editor) (related) | [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) | — |
| [`receiveProposal`](openapi.yaml#L5865) | `PUT /bridge/proposals/{proposalId}` | `hub` · `installation` · `record` | [Proposal draft](#proposal-draft) (related) · [Review and delivery](#proposal-review) (related) · [Proposal](#proposal) (related) | [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.5](#95-review-implement-and-release-an-approved-proposal) | — |
| [`discoverSpokeSharedServices`](openapi.yaml#L6756) | `GET /bridge/shared-services` | `hub` · `installation` · `read` | [Environment dependencies](#dependencies) (related) | [5.2](#52-discover-a-shared-service-offered-by-another-spoke) | — |
| [`receiveSharedService`](openapi.yaml#L6795) | `PUT /bridge/shared-services/{serviceId}` | `hub` · `installation` · `record` | [Environment dependencies](#dependencies) (related) | [5.2](#52-discover-a-shared-service-offered-by-another-spoke) | — |
| [`withdrawSharedService`](openapi.yaml#L6836) | `DELETE /bridge/shared-services/{serviceId}` | `hub` · `installation` · `record` | [Environment dependencies](#dependencies) (related) · [Operation](#operation) (related) | [5.4](#54-replace-revoke-or-retire-a-shared-service) | — |
| [`registerServiceRelayKey`](openapi.yaml#L8816) | `PUT /bridge/service-relay/key` | `hub` · `installation` · `record` | [Environment dependencies](#dependencies) (related) | [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`getServiceRelayTarget`](openapi.yaml#L8851) | `GET /bridge/shared-services/{serviceId}/relay-target` | `hub` · `installation` · `read` | [Environment dependencies](#dependencies) (related) | [5.2](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`listServiceRelayMessages`](openapi.yaml#L8886) | `GET /bridge/service-relay/messages` | `hub` · `installation` · `read` | [Environment dependencies](#dependencies) (related) | [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`sendServiceRelayMessage`](openapi.yaml#L8915) | `PUT /bridge/service-relay/messages/{messageId}` | `hub` · `installation` · `record` | [Environment dependencies](#dependencies) (related) | [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`acknowledgeServiceRelayMessage`](openapi.yaml#L8955) | `PUT /bridge/service-relay/messages/{messageId}/acknowledgment` | `hub` · `installation` · `record` | [Environment dependencies](#dependencies) (related) | [5.3](#53-bind-a-consumer-and-verify-connectivity) | — |
| [`reserveCredits`](openapi.yaml#L6869) | `POST /bridge/priority-credit-reservations` | `hub` · `installation` · `record` | [Feedback status](#feedback-thread) (related) · [Proposal](#proposal) (related) | [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) | — |
| [`settleCredits`](openapi.yaml#L6905) | `PUT /bridge/priority-credit-reservations/{reservationId}` | `hub` · `installation` · `record` | [Feedback status](#feedback-thread) (related) · [Proposal](#proposal) (related) | [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) | — |

### Operations for Worker ingress

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`recordWorkerEvent`](openapi.yaml#L5899) | `POST /worker/operation-events` | `spoke` · `worker` · `record` | [Operation](#operation) (related) | [2.1](#21-launch-or-resume-a-spoke-from-the-hub) · [2.2](#22-complete-first-sign-in-mail-and-vault-readiness) · [2.3](#23-connect-the-marketplace-during-guided-setup) · [2.4](#24-discover-an-integration-and-reuse-its-connection) · [2.5](#25-inspect-repair-or-disconnect-an-integration) · [2.6](#26-update-the-spoke-itself) · [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.2](#32-bring-an-existing-compose-project) · [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.1](#41-find-the-app-or-issue-that-needs-attention) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [4.3](#43-configure-secrets-and-domains) · [4.4](#44-change-application-specific-settings) · [5.1](#51-expose-and-share-a-service-contract) · [5.2](#52-discover-a-shared-service-offered-by-another-spoke) · [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) · [5.5](#55-enable-optional-hub-sign-in-and-link-an-account) · [5.6](#56-offer-sign-in-or-registration-to-an-apps-own-users) · [6.1](#61-develop-and-build-through-the-teams-repository) · [6.2](#62-use-the-included-registry-or-connect-an-existing-one) · [6.3](#63-sync-or-retain-an-acquired-release) · [6.4](#64-review-a-newer-release-and-stage-it) · [6.5](#65-promote-the-verified-candidate-to-production) · [7.1](#71-roll-back-an-image-only-change) · [7.2](#72-protect-a-spoke-and-its-apps-with-continuous-backups) · [7.3](#73-restore-a-checkpoint-with-the-hub-offline) · [7.4](#74-stop-an-app-and-resume-from-retained-storage) · [7.5](#75-export-or-move-an-app-to-another-operator-or-provider) · [7.6](#76-permanently-remove-an-app-or-private-installation) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) · [8.6](#86-connect-a-seller-and-reconcile-sales) · [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) · [10.1](#101-return-directly-to-familiar-operations) · [10.2](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [10.3](#103-release-the-hub-and-rehearse-a-deployment-before-promotion) (via page) | — |
| [`recordBuildArtifacts`](openapi.yaml#L6063) | `POST /worker/release-artifacts` | `spoke` · `worker` · `record` | [Operation](#operation) (related) · [Listing and releases](#listing-editor) (related) | [3.1](#31-start-a-new-source-project-from-a-starter-template) · [4.2](#42-inspect-or-retry-a-build-or-deployment) · [6.1](#61-develop-and-build-through-the-teams-repository) · [9.5](#95-review-implement-and-release-an-approved-proposal) | — |
| [`recordWorkerProcessingReport`](openapi.yaml#L8783) | `PUT /worker/processing-report` | `spoke` · `worker` · `record` | [Environment overview](#environment) (evidence) | [3.4](#34-review-deploy-and-verify-the-first-environment) · [4.5](#45-follow-health-notifications-and-activity) | — |
| [`reconcileServiceBindingPeer`](openapi.yaml#L8983) | `POST /bridge/service-bindings/{requestId}/reconcile` | `spoke` · `installation` · `apply` | [Environment dependencies](#dependencies) (related) | [5.3](#53-bind-a-consumer-and-verify-connectivity) · [5.4](#54-replace-revoke-or-retire-a-shared-service) | — |
| [`getSupportIssueEvidence`](openapi.yaml#L8559) | `GET /teams/{teamId}/support/projects/{projectId}/worker/issue-evidence` | `spoke` · `worker` · `read` | [Support agent](#support-agent) (related) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | [`platfolio_support_read_issue_evidence`](mcp.yaml#L2384) (worker) |
| [`readSupportIntake`](openapi.yaml#L8597) | `GET /teams/{teamId}/support/projects/{projectId}/worker/intake` | `spoke` · `worker` · `read` | [Support agent](#support-agent) (related) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | [`platfolio_support_read_intake`](mcp.yaml#L2422) (worker) |
| [`writeSupportDraft`](openapi.yaml#L8635) | `POST /teams/{teamId}/support/projects/{projectId}/worker/proposal-drafts` | `spoke` · `worker` · `record` | [Support agent](#support-agent) (related) · [Proposal draft](#proposal-draft) (related) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | [`platfolio_support_draft_proposal`](mcp.yaml#L2460) (worker) |
| [`sendSupportAgentMessage`](openapi.yaml#L8683) | `POST /teams/{teamId}/support/projects/{projectId}/worker/reports/{reportId}/messages` | `spoke` · `worker` · `record` | [Support agent](#support-agent) (related) · [Feedback and conversation](#support-report) (related) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | [`platfolio_support_send_clarification`](mcp.yaml#L2498) (worker) |
| [`writeSupportTemplate`](openapi.yaml#L8735) | `POST /teams/{teamId}/support/projects/{projectId}/worker/template-drafts` | `spoke` · `worker` · `record` | [Support agent](#support-agent) (related) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | [`platfolio_support_draft_repository_template`](mcp.yaml#L2544) (worker) |

### Operations for Commerce

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listOffers`](openapi.yaml#L5959) | `GET /platforms/{listingId}/offers` | `hub` · `public` · `read` | [Platform](#marketplace-listing) | [1.1](#11-understand-the-product-and-choose-a-path) · [1.2](#12-browse-and-compare-platforms) · [3.1](#31-start-a-new-source-project-from-a-starter-template) · [3.3](#33-acquire-and-prepare-a-shared-service-or-hosted-application) · [4.5](#45-follow-health-notifications-and-activity) · [5.1](#51-expose-and-share-a-service-contract) · [5.2](#52-discover-a-shared-service-offered-by-another-spoke) · [8.1](#81-deliver-platfolio-first-then-onboard-compose-projects) · [8.2](#82-create-a-listing-and-publish-a-release) · [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.6](#86-connect-a-seller-and-reconcile-sales) (via page) | [`platfolio_list_public_offers`](mcp.yaml#L1523) |
| [`quoteOffer`](openapi.yaml#L5990) | `GET /teams/{teamId}/offers/{offerId}/quote` | `hub` · `owner` · `read` | [Orders](#orders) | [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | — |
| [`listSellerOffers`](openapi.yaml#L6028) | `GET /teams/{teamId}/offers` | `hub` · `owner` · `read` | [Seller and offers](#seller) | [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.6](#86-connect-a-seller-and-reconcile-sales) (via page) | — |
| [`draftOffer`](openapi.yaml#L6061) | `POST /teams/{teamId}/offers` | `hub` · `owner` · `record` | [Seller and offers](#seller) | [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.6](#86-connect-a-seller-and-reconcile-sales) (via page) | — |
| [`planOfferChange`](openapi.yaml#L6108) | `POST /teams/{teamId}/offer-plans` | `hub` · `owner` · `preview` | [Seller and offers](#seller) | [8.3](#83-manage-a-listing-release-coverage-and-delivery-source) · [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.6](#86-connect-a-seller-and-reconcile-sales) (via page) | — |
| [`listOrders`](openapi.yaml#L6152) | `GET /teams/{teamId}/orders` | `hub` · `owner` · `read` | [Orders](#orders) | [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) · [8.6](#86-connect-a-seller-and-reconcile-sales) (via page) | — |
| [`startCheckout`](openapi.yaml#L6185) | `POST /teams/{teamId}/orders` | `hub` · `interactive_team_owner` · `handoff` | [Orders](#orders) · [Order and access](#order) | [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | — |
| [`getOrder`](openapi.yaml#L6233) | `GET /teams/{teamId}/orders/{orderId}` | `hub` · `owner` · `read` | [Order and access](#order) | [8.5](#85-renew-coverage-or-resolve-a-payment-problem) · [8.6](#86-connect-a-seller-and-reconcile-sales) | [`platfolio_get_order`](mcp.yaml#L1493) |
| [`reconcileOrder`](openapi.yaml#L6347) | `POST /teams/{teamId}/orders/{orderId}/reconciliation` | `hub` · `owner` · `record` | [Order and access](#order) | [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | — |
| [`listSubscriptions`](openapi.yaml#L6386) | `GET /teams/{teamId}/subscriptions` | `hub` · `owner` · `read` | [Development subscriptions](#subscriptions) | [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) | — |
| [`planSubscription`](openapi.yaml#L6420) | `POST /teams/{teamId}/subscriptions/{subscriptionId}/plans` | `hub` · `owner` · `preview` | [Development subscriptions](#subscriptions) | [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) | — |
| [`getSeller`](openapi.yaml#L6468) | `GET /teams/{teamId}/seller` | `hub` · `owner` · `read` | [Seller and offers](#seller) | [8.6](#86-connect-a-seller-and-reconcile-sales) | — |
| [`beginSellerOnboarding`](openapi.yaml#L6500) | `POST /teams/{teamId}/seller/onboarding` | `hub` · `interactive_team_owner` · `handoff` | [Seller and offers](#seller) | [8.6](#86-connect-a-seller-and-reconcile-sales) | — |
| [`listSellerSettlements`](openapi.yaml#L6543) | `GET /teams/{teamId}/seller/settlements` | `hub` · `owner` · `read` | [Seller and offers](#seller) | [8.6](#86-connect-a-seller-and-reconcile-sales) | — |
| [`planRefund`](openapi.yaml#L6581) | `POST /teams/{teamId}/seller/refund-plans` | `hub` · `owner` · `preview` | [Seller and offers](#seller) | [8.6](#86-connect-a-seller-and-reconcile-sales) | — |
| [`planSellerDisconnect`](openapi.yaml#L6625) | `POST /teams/{teamId}/seller/disconnection-plans` | `hub` · `owner` · `preview` | [Seller and offers](#seller) | [8.6](#86-connect-a-seller-and-reconcile-sales) | — |
| [`receiveStripeEvent`](openapi.yaml#L6664) | `POST /webhooks/stripe` | `hub` · `stripe` · `ingress` | [Order and access](#order) (related) · [Development subscriptions](#subscriptions) (related) | [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.5](#85-renew-coverage-or-resolve-a-payment-problem) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) | — |
| [`receiveConnectEvent`](openapi.yaml#L6696) | `POST /webhooks/stripe-connect` | `hub` · `stripe` · `ingress` | [Order and access](#order) (related) · [Seller and offers](#seller) (related) | [8.4](#84-buy-a-paid-release-or-eligible-service-offer) · [8.6](#86-connect-a-seller-and-reconcile-sales) | — |
| [`listOrderInvoices`](openapi.yaml#L6272) | `GET /teams/{teamId}/orders/{orderId}/invoices` | `hub` · `owner` · `read` | [Order and access](#order) | [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | — |
| [`planCoverageRenewal`](openapi.yaml#L6306) | `POST /teams/{teamId}/orders/{orderId}/renewal-plans` | `hub` · `interactive_team_owner` · `preview` | [Order and access](#order) | [8.5](#85-renew-coverage-or-resolve-a-payment-problem) | — |

### Operations for Proposals

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listProposals`](openapi.yaml#L6947) | `GET /proposals` | `hub` · `public` · `read` | [Proposals](#proposals) | [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | [`platfolio_list_proposals`](mcp.yaml#L1554) |
| [`getProposal`](openapi.yaml#L6987) | `GET /proposals/{proposalId}` | `hub` · `public` · `read` | [Proposal](#proposal) | [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | [`platfolio_get_proposal`](mcp.yaml#L1590) |
| [`getPersonalCredits`](openapi.yaml#L7012) | `GET /account/projects/{projectId}/credits` | `hub` · `session` · `read` | [Proposal](#proposal) | [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`getTeamCredits`](openapi.yaml#L7044) | `GET /teams/{teamId}/projects/{projectId}/credits` | `hub` · `owner` · `read` | [Proposal](#proposal) · [Development subscriptions](#subscriptions) | [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) | — |
| [`getPersonalVote`](openapi.yaml#L7080) | `GET /account/proposals/{proposalId}/vote` | `hub` · `session` · `read` | [Proposal](#proposal) | [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) | — |
| [`setPersonalVote`](openapi.yaml#L7111) | `PUT /account/proposals/{proposalId}/vote` | `hub` · `session` · `record` | [Proposal](#proposal) | [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) | — |
| [`getTeamVote`](openapi.yaml#L7151) | `GET /teams/{teamId}/proposals/{proposalId}/vote` | `hub` · `owner` · `read` | [Proposal](#proposal) | [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) | — |
| [`setTeamVote`](openapi.yaml#L7186) | `PUT /teams/{teamId}/proposals/{proposalId}/vote` | `hub` · `owner` · `record` | [Proposal](#proposal) | [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) | — |
| [`listContributors`](openapi.yaml#L7233) | `GET /projects/{projectId}/contributors` | `hub` · `public` · `read` | [Contributors](#contributors) | [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) | [`platfolio_list_contributors`](mcp.yaml#L1619) |
| [`setContributor`](openapi.yaml#L7270) | `PUT /teams/{teamId}/projects/{projectId}/contributor` | `hub` · `owner` · `record` | [Development subscriptions](#subscriptions) | [9.3](#93-subscribe-to-development-allocate-credits-and-publish-contributor-recognition) | — |

### Operations for Feedback

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getEmbed`](openapi.yaml#L7314) | `GET /teams/{teamId}/support/projects/{projectId}/embed` | `spoke` · `member` · `read` | [Support](#support) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) (via page) | — |
| [`configureEmbed`](openapi.yaml#L7343) | `PUT /teams/{teamId}/support/projects/{projectId}/embed` | `spoke` · `owner` · `record` | [Support](#support) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) (via page) | — |
| [`beginFeedbackHandoff`](openapi.yaml#L7381) | `POST /teams/{teamId}/support/projects/{projectId}/embed/handoffs` | `spoke` · `interactive_team_owner` · `handoff` | [Support](#support) · [Feedback dock](#feedback-dock) (related) | [9.1](#91-submit-clarify-and-follow-feedback) | — |
| [`exchangeFeedbackHandoff`](openapi.yaml#L7422) | `POST /support/projects/{projectId}/session` | `spoke` · `provider_callback` · `handoff` | [Submit feedback](#feedback-submit) · [Feedback dock](#feedback-dock) (related) | [9.1](#91-submit-clarify-and-follow-feedback) | — |
| [`uploadFeedbackAttachment`](openapi.yaml#L7456) | `POST /support/projects/{projectId}/attachments` | `spoke` · `reporter` · `record` | [Submit feedback](#feedback-submit) | [9.1](#91-submit-clarify-and-follow-feedback) | — |
| [`listFeedback`](openapi.yaml#L7502) | `GET /support/projects/{projectId}/reports` | `spoke` · `reporter` · `read` | [Track my feedback](#feedback-list) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) (via page) | — |
| [`submitFeedback`](openapi.yaml#L7529) | `POST /support/projects/{projectId}/reports` | `spoke` · `reporter` · `record` | [Submit feedback](#feedback-submit) | [9.1](#91-submit-clarify-and-follow-feedback) | — |
| [`getFeedback`](openapi.yaml#L7569) | `GET /support/projects/{projectId}/reports/{reportId}` | `spoke` · `reporter` · `read` | [Feedback status](#feedback-thread) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`listFeedbackMessages`](openapi.yaml#L7599) | `GET /support/projects/{projectId}/reports/{reportId}/messages` | `spoke` · `reporter` · `read` | [Feedback status](#feedback-thread) | [9.1](#91-submit-clarify-and-follow-feedback) | — |
| [`replyToFeedback`](openapi.yaml#L7630) | `POST /support/projects/{projectId}/reports/{reportId}/messages` | `spoke` · `reporter` · `record` | [Feedback status](#feedback-thread) | [9.1](#91-submit-clarify-and-follow-feedback) | — |
| [`setFeedbackCredits`](openapi.yaml#L7672) | `PUT /support/projects/{projectId}/reports/{reportId}/credits` | `spoke` · `reporter` · `record` | [Feedback status](#feedback-thread) | [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) | — |
| [`getReporterAttachment`](openapi.yaml#L7716) | `GET /support/projects/{projectId}/reports/{reportId}/attachments/{attachmentId}` | `spoke` · `reporter` · `read` | [Feedback status](#feedback-thread) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`listTriageReports`](openapi.yaml#L7753) | `GET /teams/{teamId}/support/projects/{projectId}/reports` | `spoke` · `owner` · `read` | [Support](#support) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) (via page) | — |
| [`getTriageReport`](openapi.yaml#L7791) | `GET /teams/{teamId}/support/projects/{projectId}/reports/{reportId}` | `spoke` · `owner` · `read` | [Feedback and conversation](#support-report) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`listTriageMessages`](openapi.yaml#L7825) | `GET /teams/{teamId}/support/projects/{projectId}/reports/{reportId}/messages` | `spoke` · `owner` · `read` | [Feedback and conversation](#support-report) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`sendClarification`](openapi.yaml#L7860) | `POST /teams/{teamId}/support/projects/{projectId}/reports/{reportId}/messages` | `spoke` · `owner` · `record` | [Feedback and conversation](#support-report) | [9.1](#91-submit-clarify-and-follow-feedback) | — |
| [`getTriageAttachment`](openapi.yaml#L7906) | `GET /teams/{teamId}/support/projects/{projectId}/reports/{reportId}/attachments/{attachmentId}` | `spoke` · `owner` · `read` | [Feedback and conversation](#support-report) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`triageFeedback`](openapi.yaml#L7947) | `PUT /teams/{teamId}/support/projects/{projectId}/reports/{reportId}/triage` | `spoke` · `owner` · `record` | [Feedback and conversation](#support-report) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |

### Operations for Support agent

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`getSupportAgent`](openapi.yaml#L7989) | `GET /teams/{teamId}/support/projects/{projectId}/agent` | `spoke` · `owner` · `read` | [Support agent](#support-agent) | [9.2](#92-configure-support-triage-and-approve-a-proposal) (via page) | — |
| [`configureSupportAgent`](openapi.yaml#L8029) | `PUT /teams/{teamId}/support/projects/{projectId}/agent` | `spoke` · `owner` · `record` | [Support agent](#support-agent) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | — |
| [`authorizeSupportAgent`](openapi.yaml#L8077) | `POST /teams/{teamId}/support/projects/{projectId}/agent/authorization` | `spoke` · `interactive_team_owner` · `handoff` | [Support agent](#support-agent) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | — |
| [`disconnectSupportAgent`](openapi.yaml#L8123) | `DELETE /teams/{teamId}/support/projects/{projectId}/agent/authorization` | `spoke` · `interactive_team_owner` · `handoff` | [Support agent](#support-agent) | [9.2](#92-configure-support-triage-and-approve-a-proposal) (via page) | — |
| [`listProposalDrafts`](openapi.yaml#L8162) | `GET /teams/{teamId}/support/projects/{projectId}/proposals/drafts` | `spoke` · `owner` · `read` | [Support](#support) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) (via page) | — |
| [`draftProposal`](openapi.yaml#L8193) | `POST /teams/{teamId}/support/projects/{projectId}/proposals/drafts` | `spoke` · `owner` · `record` | [Feedback and conversation](#support-report) | [9.1](#91-submit-clarify-and-follow-feedback) · [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`getProposalDraft`](openapi.yaml#L8235) | `GET /teams/{teamId}/support/projects/{projectId}/proposals/drafts/{draftId}` | `spoke` · `owner` · `read` | [Proposal draft](#proposal-draft) | [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`reviseProposalDraft`](openapi.yaml#L8273) | `PUT /teams/{teamId}/support/projects/{projectId}/proposals/drafts/{draftId}` | `spoke` · `owner` · `record` | [Proposal draft](#proposal-draft) | [9.2](#92-configure-support-triage-and-approve-a-proposal) · [9.4](#94-reserve-feedback-credits-and-vote-on-proposals) · [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`planProposalDecision`](openapi.yaml#L8317) | `POST /teams/{teamId}/support/projects/{projectId}/proposal-decision-plans` | `spoke` · `owner` · `preview` | [Proposal draft](#proposal-draft) | [9.2](#92-configure-support-triage-and-approve-a-proposal) | — |
| [`draftRepositoryTemplate`](openapi.yaml#L8362) | `POST /teams/{teamId}/support/projects/{projectId}/templates/drafts` | `spoke` · `owner` · `record` | [Support agent](#support-agent) | [9.2](#92-configure-support-triage-and-approve-a-proposal) (via page) | — |

### Operations for Technical reviews

| OpenAPI operation | Method and path | Placement · actor · effect | Page references | Workflows | MCP bindings |
| --- | --- | --- | --- | --- | --- |
| [`listReviewQueue`](openapi.yaml#L8400) | `GET /teams/{teamId}/support/projects/{projectId}/review-queue` | `spoke` · `owner` · `read` | [Support](#support) · [Technical review](#review-queue) | [9.5](#95-review-implement-and-release-an-approved-proposal) | — |
| [`getReview`](openapi.yaml#L8432) | `GET /teams/{teamId}/support/projects/{projectId}/review-queue/{reviewId}` | `spoke` · `owner` · `read` | [Review and delivery](#proposal-review) | [9.5](#95-review-implement-and-release-an-approved-proposal) (via page) | — |
| [`setTechnicalReview`](openapi.yaml#L8470) | `PUT /teams/{teamId}/support/projects/{projectId}/review-queue/{reviewId}` | `spoke` · `owner` · `record` | [Review and delivery](#proposal-review) | [9.5](#95-review-implement-and-release-an-approved-proposal) | — |
| [`trackProposalDelivery`](openapi.yaml#L8514) | `PUT /teams/{teamId}/support/projects/{projectId}/review-queue/{reviewId}/delivery` | `spoke` · `owner` · `record` | [Review and delivery](#proposal-review) | [9.5](#95-review-implement-and-release-an-approved-proposal) | — |

## Contract review

Use the [staging review policy](sitemap.yaml#L4) for new revisions. The entries below retain the review history for earlier decisions.

### Proposed staging candidate admission and rehearsal

**Status.** The maintainer approved revision `99ee1523bc6af5ea4708d5527bffa5ba50151d11`
for Sitemap `0.1.28`, OpenAPI `0.1.51` and MCP `0.1.39`. Existing browser paths, public release catalog,
production admission and stable npm publication stay on their approved
contracts. The new candidate admission action and status are scoped to
eligible staging reviews. Candidate evidence is retained separately from
publications, with stable pins eligible as retained rollback targets.

| Operation | Browser surface | MCP |
| --- | --- | --- |
| [`importStagingIntegrationCandidate`](openapi.yaml#L3788) | Integration reviews in Administration | Browser only |
| [`listStagingIntegrationCandidates`](openapi.yaml#L3326) | Installed in Team Marketplace | [`platfolio_list_staging_integration_candidates`](mcp.yaml#L662) |
| [`decideStagingIntegrationCandidate`](openapi.yaml#L3826) | Exact digest-bound candidate admission in Integration reviews | Browser only |
| [`planIntegrationActivation`](openapi.yaml#L3453) | Review upgrade or exact rollback | [`platfolio_plan_integration_activation`](mcp.yaml#L701) previews only |

[Draft states and workflow](#staging-integration-candidates-draft) ·
[Rollout evidence and isolation](design/30-integration-journeys.md#required-evidence-before-declaring-an-upgrade-verified) ·
[Sitemap](sitemap.yaml) · [OpenAPI](openapi.yaml) · [MCP](mcp.yaml)

### Proposed recipe inspection and shared provisioning

**Status.** The maintainer approved exact revision `b2ec572d98f2d84881b3b69d139b908c3649708e` for Sitemap `0.1.7`, OpenAPI `0.1.29`, and MCP `0.1.17`. The common installation topology uses the existing provider contract. [Shared provisioning architecture](architecture.md#shared-installation-provisioning-draft)

**Before review.** Configuration pairs the exact definition with the selected environment's hosting settings. An uploaded or linked project opens its unchanged source files. An acquired app opens its retained Compose, any saved overlay, and its inventory in one read-only viewer. Show the full release and image pins in details. Render a row for every resolved workload and managed database. A source database already represented by a managed mapping has one row. A release-declared managed database gets a row even when it has no container entry in Compose. Show the logical input references and current saved settings without showing resolved credential values. [Configuration](#configuration) · [First deployment workflow](#34-review-deploy-and-verify-the-first-environment)

**Contract.** `getAppReleaseRecipe` adds an interactive-owner read on the existing app definition. Resolve through the local acquisition for the exact app and requested digest. Return admitted files byte-for-byte using the recipe's existing verification rules and call out missing or mismatched records instead of falling back to another version. `getHostingMappings` adds an optional `managedDatabases` read projection for the current definition and mapping revision. Each database reports its origin, consumer, input name, and provider output name. Render the same facts to authorized MCP callers through its existing tool. The recipe read has no MCP binding. Keep the source read, existing clients, deep links, save and review approval, and provider mutations on their current paths. [OpenAPI](openapi.yaml) · [MCP](mcp.yaml) · [Configuration route](sitemap.yaml)

**Acceptance.** Open Shared Identity `0.1.1` with a saved acquisition and no deployment review. Confirm the Compose, overlay, inventory, and image pins against the receipt. See `keycloak` and private `keycloak-db` with all five references before any provider operation. Check the complete recipe with the hub offline. Exercise members, owners, MCP grants, an unrelated team, and an outdated digest. Confirm the read contains no resolved secrets. Reopen an imported multi-service Compose app, switch between environments, and change a database mapping. Keep each draft scoped and report unresolved resources honestly. Assert that review projects the same database and wiring from the same mapping revision. Keep success and blocker states accessible on desktop and at 360 px in both themes.

**Exact example.** The Shared Identity draft uses release `release-dd425f3820f55fdc7e` and recipe digest `sha256:40c98fba7071dc3c31a148d41a1f626ea0341c0f3f6da76fd20e96ba8af58afe`. The preview compiles the same image and database references as the staging recipe. Its Railway selection and public access controls illustrate the proposed edit state. [Interactive preview](design/mockups/dashboard/teams/workspace/apps/shared-identity-phase-6-acceptance/environments/production/configuration/hosting/preview.html) · [Staging release](https://preview.platfolio.dev/marketplace/platform-shared-identity-staging/releases/release-dd425f3820f55fdc7e)

### Install with saved workspace access

**Status.** Implemented for supported releases and identity issuers. The TreeSeed and TreeDX names are fixture values from
Marketplace records. Platfolio reads portable app requirements and uses generic Cordis
capabilities. Providers own their provisioning APIs and applications own their access policies.

| Surface | Contract | Behavior |
| --- | --- | --- |
| [Marketplace and Add app](#app-new) | `prepareApp`, exact acquisitions and release recipes | Open the same draft at **App and target** or **Workspace services**. Choose eligible workspace connections and review the identity registration, invitation, repository, and scoped credential they set up. The worker uses the readiness check from the release. Return to the affected tab after repair or provider setup. Breadcrumbs lead to the listing and exact release. |
| [Connection](#connection) | `getConnection`, `reauthorizeConnection`, workspace token repair | Show the blocked target and the return to the same draft. Recheck scope and invalidate a stale review when its authority changes. |
| [Review change](#review-plan) and [Operation](#operation) | `planEnvironmentChange`, `approvePlan`, `applyPlan`, `getOperation`, `getAppReviewRecipient` | Review the exact release, app environment, target, same-workspace grant and optional first administrator. Edit links reopen the corresponding form and changed choices require a fresh plan. Result evidence distinguishes provisioned, verified, awaiting approval, and invitation delivery. |
| [Configuration and App access](#configuration) | `getAppAccess`, `listAppAccessGrants`, `inviteAppUser`, `planAppAccessChange`, `getAppRecoveryDelegation`, `setAppRecoveryDelegation` | Review recovery for the exact signed, active app grant. The spoke verifies and stores a dedicated delegation in Vault. The issuer sends the link to the matching verified account after approval. |
| [Dependencies](#dependencies) | `discoverServices`, `requestBinding`, `decideBindingRequest`, `listBindings`, `planBindingChange` | A reviewed provider capability supplies typed outputs to the exact consumer before startup. Review credential rotation and verify the replacement before revocation. Show scope and status only. |
| [App-owned identity](#app-user-identity) | Existing recipient sign-in and acceptance | Reuse the app's sign-in and enrollment surface. Successful sign-in grants no additional workspace membership. |

Same-workspace approval can be included in deployment review when the caller holds both
authorities. Other provider approvals remain separate. The hub receives catalog and receipt
metadata and permitted outcomes. The spoke holds durable authorization and credential
values in Vault. Agent-facing operation evidence excludes invitation recipients, recovery
actions, grant material, and the provider's private output values.

[Workflow](workflows.md#install-a-platform-with-saved-workspace-access) ·
[Marketplace and starter mockups](design/mockups/README.md#marketplace-and-starter-templates)

### Workspace domain sign-in recheck

**Review status.** The maintainer approved exact revision `064cf01f6c6c665ce61b518ef8a55acb08119fb2` for Sitemap `0.1.6`. OpenAPI and MCP are unchanged.

After an in-place spoke update, all four active addresses can still be ready
while the Site sign-in evidence for the new build is pending. The existing
**Sign in on custom address** action currently sends a signed-in operator to
the dashboard without exercising Keycloak.

Use the existing sign-in link with `purpose=verify-workspace-domain`. On the
exact configured custom Site, finish a local Keycloak round trip if proof for
the current attachment, origin, and build is pending. Let Keycloak reuse the
session when available. Use the ordinary sign-in redirect for known verified
proof, other origins, and ordinary dashboard access. The signed-in hub Domains
page picks up the result on its existing ten-second refresh. The canonical
address remains active during recheck.

Acceptance keeps a signed-in browser session while invalidating the old build's
proof. The domain action completes the callback and verifies the current
build. An unrelated origin, a different attachment, or an ordinary sign-in
navigation cannot substitute for the verified round trip. No API or MCP
action, provider permission, DNS write, migration, or new page is needed.
The existing workspace Domains and Keycloak screens still apply.
[Workspace Domains](#spoke-domains) · [Sign in](#sign-in) · [Session evidence](../packages/web-session/specs/session.yaml)

### Proposed exact source starter publication

**Review status.** The maintainer approved exact revision `0fe509e9ca78388cd53a651f7771a97d0a7359ab`
for OpenAPI 0.1.26 and MCP 0.1.15. The existing sitemap routes and privileges serve this flow. [Publishing workflow](#82-create-a-listing-and-publish-a-release) ·
[Buyer repository handoff](workflows.md#source-starter-publication-review-candidate)

| Step | Existing screen and evidence | Contract |
| --- | --- | --- |
| Draft privately | [Listing and releases](#listing-editor) and [Review source publication](design/mockups/dashboard/changes/publish-starter-web-source/light.webp) ([dark](design/mockups/dashboard/changes/publish-starter-web-source/dark.webp)). Show the tag in the source row where the mockup shows the commit. | `draftRelease` resolves public source materials. `planPublication` binds them to the exact listing, tag, visibility, and reviewed notes. |
| Approve and watch | [Waiting for publisher CI](design/mockups/dashboard/operations/publish-starter-web-source/light.webp) ([dark](design/mockups/dashboard/operations/publish-starter-web-source/dark.webp)). Show the exact run, waiting state, or next action on the shared progress screen. | Browser-only `approvePlan` and `applyPlan`, followed by `getOperation`. The operation refresh rules are shared with OCI publication. |
| Verify and list | [Publication verified](design/mockups/dashboard/operations/publish-starter-web-source/verified/light.webp) ([dark](design/mockups/dashboard/operations/publish-starter-web-source/verified/dark.webp)) and [Release](#marketplace-release). | The spoke worker uses signed `acceptPublication` begin and finalize. Source intake has no OCI upload grant. |
| Acquire and start | [Receipt](#receipt) and [Review source and CI](design/mockups/dashboard/changes/prepare-studio-web/review-ci/light.webp) ([dark](design/mockups/dashboard/changes/prepare-studio-web/review-ci/dark.webp)). | Acquire the existing release, then use the existing destination repository review. Fetch the saved commit and verify the approved files before any destination write. |

**Exact materials.** Resolve the selected tag on the connected GitHub repository and confirm the
same numeric repository identity, public visibility, and resolved commit without the publisher's
credentials. Read regular files at that commit. Bind the base Compose file, ordered overrides,
selected profiles, any public input inventory, and reviewed Actions workflow files by path and
content digest. Keep the full commit for verification. Use the tag in browser headings and buttons.
Build the draft release pin from the tag and canonical materials. The base file digest remains
available on the source pin. The reviewed projection carries public metadata and those coordinates.
The original Compose, source tree, and workflow bytes come from GitHub. Publisher grants,
source connection IDs, local hosting settings, and secret values stay on the spoke.
[GitHub Git references](https://docs.github.com/en/rest/git/refs) ·
[GitHub repository contents](https://docs.github.com/en/rest/repos/contents)

**Publisher run and hub intake.** Interactive apply authorizes dispatch of the exact reviewed
workflow from the spoke's repository-scoped GitHub connection. Dispatch using the tagged version
and a non-secret operation marker. The workflow exposes the marker in its run name so the spoke
can recover a lost dispatch response without guessing. Record the returned run ID with the
operation and verify its repository, workflow, exact head commit, and successful completion
before starting bridge intake. If the run cannot be identified uniquely, keep the operation
blocked and reconcile before offering a retry. A success from another run or commit
cannot satisfy the operation. Recheck the tag and source at intake and before first finalization.
The hub checks public repository identity, tag, and file evidence independently with public read
access. It records the approved source pin and metadata together and returns the saved result on
a matching finalized retry, even if GitHub has changed since that success. A conflicting
same-tag projection requires a new tag. MCP can draft and preview within the same scopes.
The bridge, run authorization, and interactive approval are outside product MCP.
[GitHub workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event) ·
[GitHub workflow runs](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run)

**Acceptance.** Verify a tagged starter with ordered Compose inputs and CI materials. Exercise
a moved tag, a replaced or inaccessible repository, a missing or changed file, a mismatched
run, and a lost finalization response. Confirm that no unapproved draft, private connection or
source, or artifact arrives at the hub. With a real existing starter repository and separate
publication approval, use the staging UI to verify that progress updates before the public
release appears. Acquire it into the buyer spoke and verify the original saved pin.
If the approved source becomes unavailable later, the receipt still identifies it and the
repository setup reports the blocker without selecting a different revision. Exercise exact-match
acquisition and failed checks in local Playwright and live HTTP and MCP acceptance. TreeDX's
existing OCI listing and scope are unchanged by this proposal.

### Open app destination and private Railway access

The maintainer approved exact contract revision `a190e182528998ede8e2175f794e84adff814a5f`. The existing Configuration, environment, deployment result, and Railway connection routes are reused. The Configure secrets and domains and integration reuse workflows gain the behaviors below. [Configuration](#configuration) · [Connection](#connection) · [Workflow guide](workflows.md)

**Open app.** Put an optional destination in the environment's Configuration, separate from the deployment definition. Show the applied public service, a path field, and a preview of the address. `setOpenAppDestination` saves or clears that preference for an owner. The existing environment read returns the preference and the computed link. The corresponding MCP read and owner-delegated write use the same policy and result. Every generic Open app action uses this resolved link. Resolve it from the selected service's current verified address and the saved path, so it follows a custom-domain cutover. Saving the local record takes effect without a deployment. Resolve the link using the service’s existing domain and readiness evidence. Compose, release recipes, callback URLs, and readiness settings are separate. Existing environments use their normal link until the owner saves a destination. If that service is removed or stops being publicly addressable, show that the destination needs attention. [OpenAPI](openapi.yaml) · [MCP](mcp.yaml) · [Configuration mockups](#configuration)

**Private Railway connection.** Use a Railway workspace token as the default for new spoke connections. The owner selects the authorized workspace and supplies the token once in the existing Railway connection screen. The browser seals it to the local worker using the existing Vault handoff. Only the local worker decrypts, verifies, and stores the token, and only that worker uses it for eligible provider operations. Require provider evidence of the credential type and exact workspace before activation. Reject personal account tokens and project-environment tokens, and reject changes to an already-pinned workspace through token replacement. The spoke separately enforces the authorized app and operation scope. MCP sees method and safe rotation status through the existing connection read. The credential operation is browser-only. Existing spoke OAuth can continue until its owner switches. The hub's installation consent stays a separate authorization. [Railway token types](https://docs.railway.com/integrations/api#choosing-a-token-type) · [Railway workspace token authority](https://docs.railway.com/enterprise/access-groups) · [Connection mockups](#connection)

**Rotation and recovery.** Set a 30-day replacement schedule in Platfolio. Automatic rotation requires staging proof that a workspace token can create a successor within the same scope, verify its scope and permissions, and retire the old token without additional credentials. Serialize replacement per connection across workers. Promote the verified candidate with a Vault revision check, allow in-flight work to settle as needed, and confirm that Railway revoked the superseded token. Preserve the current credential on candidate failure. If rotation cannot run or old-token revocation cannot be confirmed, show **Action needed** and give the owner the exact replacement or revocation step. Authentication rejection requires owner action if no verified replacement exists. A transient provider or Vault failure keeps its own status and never starts OAuth. Disconnect uses the existing impact review and verifies provider revocation or reports it as outstanding.

**Acceptance.** On an existing staging environment, use an API service whose root returns 404. Check that Open app follows the saved path on both the overview and deployment result, follows a verified address change, and preserves the original readiness path and image pin. Reject absolute URLs, encoded separators, dot segments, and private or no-longer-applied targets. Check environment isolation, clearing the setting, and live API/MCP parity. Verify one workspace token across two eligible app operations, then a failed and successful rotation without relaunching a workspace. Verify wrong-scope and revoked-token behavior, concurrent replacement, continuation after setup, and credential absence from hub, API responses, MCP, records and logs. Test workspace-token verification and rotation against Railway before marking either capability available.


### Railway workspace token discovery (draft)

The maintainer approved exact contract revision `29cab1b0841391bc8b4b9192cdeaf2801028e4fa`. An owner of a private workspace can use the existing [Connection](#connection) page or enter from app hosting setup. The worker checks a token before the owner sees the workspace name and decides whether to connect. Only confirmation writes the grant to the spoke's Vault. The hub's temporary project consent uses its existing flow. [Workflow](workflows.md) · [Sitemap](sitemap.yaml) · [OpenAPI](openapi.yaml) · [MCP](mcp.yaml) · [Railway token types](https://docs.railway.com/integrations/api#choosing-a-token-type)

| Interface | Contract |
| --- | --- |
| Web | Existing `connection` route. Check a token, confirm the provider name, then view a verified connection. Existing connection and rotation actions stay available. Resume an authorized app task at its existing review after confirmation. |
| HTTP | `prepareRailwayWorkspaceTokenReview` and `decideRailwayWorkspaceTokenReview` are new owner-browser operations on spokes. `setRailwayWorkspaceToken` remains available to compatible callers using a verified explicit ID. |
| MCP | `platfolio_get_connection` can return the verified workspace name and existing rotation status to a team member with connection read access. Preparation and decisions are browser-only. |

**Acceptance after approval.** Check a real staging workspace token against Railway before enabling the path. Verify first connection, cancel, expiry, retry, app continuation, same-ID replacement after a name change, and duplicate names on different IDs. Exercise account, project, revoked, missing and ambiguous token scope. Check isolation across owners, teams, browser sessions and installations, and a concurrent replacement or disconnect between review and confirmation. Verify that failed promotion preserves the active Vault grant and that review and token data stay out of MCP, hub traffic and logs. Check the verified name through the existing authorized MCP read.

| State | Desktop light | Desktop dark | 360 px light | 360 px dark |
| --- | --- | --- | --- | --- |
| [Paste a workspace token](design/mockups/marketplace/integrations/preview.html#review-railway-token/spoke/railway-token?event=token) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/entry/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/entry/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/entry/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/entry/compact-dark.webp) |
| [Confirm the Railway workspace name](design/mockups/marketplace/integrations/preview.html#review-railway-token/spoke/railway-token?event=confirm) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/confirm/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/confirm/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/confirm/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/confirm/compact-dark.webp) |
| [Verified connection](design/mockups/marketplace/integrations/preview.html#review-railway-token/spoke/railway-token?event=connected) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/connected/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/connected/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/connected/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/connected/compact-dark.webp) |
| [Replace the workspace token](design/mockups/marketplace/integrations/preview.html#review-railway-token/spoke/railway-token?event=replace) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/replace/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/replace/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/replace/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/replace/compact-dark.webp) |
| [Replacement belongs to another workspace](design/mockups/marketplace/integrations/preview.html#review-railway-token/spoke/railway-token?event=wrong-workspace) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/wrong-workspace/light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/wrong-workspace/dark.webp) | [Light](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/wrong-workspace/compact-light.webp) | [Dark](design/mockups/dashboard/teams/workspace/connections/railway/token-discovery/wrong-workspace/compact-dark.webp) |

### Approved private hosting mappings for development Compose

The Fractal Synapse website’s original Compose defines a managed database candidate, a local Mailpit service, a one-shot schema migration, and the public website. Docker Compose resolves the PostgreSQL settings inherited by the website. The import fix restores that behavior. Its development memory settings, host gateway alias, and password defaults still surface as blockers. The current private hosting mapping can select managed PostgreSQL, exposure, ports, and input sources. It cannot omit a development service or move a required one-shot dependency to the provider’s pre-deploy phase. [Preflight evidence](checklist.md#private-platform-production-pilot) · [Compose workflow](#32-bring-an-existing-compose-project) · [Current mappings](openapi.yaml#L10175)

The maintainer approved this contract change on December 9, 2026, for OpenAPI `0.1.22` and MCP `0.1.11`. Let a spoke owner explicitly omit a local-only service in the selected environment and map a declared `service_completed_successfully` dependency to a pre-deploy command on the dependent service. Only map the declared command when both workloads use the same verified image and the job requires no application volume. Keep dependencies on the managed database and fail the deployment if the migration fails. Offer database name, username, and password as managed PostgreSQL references. Show the reference names without values, and keep the current refusal for inline credentials. Review any ignored host alias or incompatible resource setting before provisioning. Show the omissions and pre-deploy action next to the original Compose in the deployment review. [Configuration mockups](#configuration) · [Railway pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command)

Acceptance preserves the original Compose digest and compiles the exact reviewed image, private database, and pre-deploy job. Verify the inherited PostgreSQL input names across the UI, HTTP, and MCP. On staging, prove that a failed migration blocks the new app, a successful migration permits readiness, and production settings stay independent. The company website separately needs its hosted TeamSeed origins and verified inquiry delivery before receiving real traffic. The app environment and operator capability remain scoped to the existing hosting mappings and plan approval. [Environment review](#review-plan) · [MCP hosting mappings](mcp.yaml#L964)

### Proposed hosted variable declaration

Starter Web declares `UI_BRAND` for its `web` service in its repository inventory. Its pinned Compose file declares only `NODE_ENV`. The hosted source importer therefore hides App settings, and the plan compiler rejects a mapping for the public label. A local replay used the exact hosted Compose digest and accepted the verified image with the saved mapping. It rejected the same mapping after adding `UI_BRAND`. The acquired-release workflow gets its declared inputs from a separate release inventory and passed its local browser test. [Pinned Compose](https://github.com/fractalsynapse/platfolio-starter-web/blob/9416f8b940e83ae6d4da5e6275bc07f073e89578/compose.yaml) · [App inventory](https://github.com/fractalsynapse/platfolio-starter-web/blob/9416f8b940e83ae6d4da5e6275bc07f073e89578/environment.yaml#L21) · [Staging rehearsal](checklist.md#p63-staging-checkpoint)

Proposed for approval. In source app hosting settings, let an owner declare an additional nonsecret environment variable for a selected container service. Use a same-name variable entry in the existing `HostingInputMapping` shape and record the value through `setConfiguration`. Show the service and environment before saving the mapping. Reject duplicates, aliases, secret-like names, and conflicts with inputs owned by Compose or a managed integration. Acquired releases continue to use the pinned inventory. The inspected Compose bytes and digest stay intact. [Edit hosting settings](#configuration) · [Hosting mappings](openapi.yaml#L3360) · [MCP mapping tool](mcp.yaml#L964)

The owner uses the existing configuration-only review to apply the saved value on the verified image. Before deploying, validate the mapping revision, the selected service, and the current deployment pin. Verify the public label on the running Starter Web successor in staging, read back the same Compose digest and image, and verify that another environment retains its prior configuration. Reject a variable assignment that collides with Shared Identity, a managed database output, or a placed secret. Until approval, the published contracts describe the current behavior. [App settings workflow](#44-change-application-specific-settings) · [Configuration review](openapi.yaml#L3802)

### Shared service publication and access review

P6.1 starts with spoke-local drafts. `draftService` and `listProvidedServices` use the selected app and environment. A draft stays out of discovery until a matching owner-approved publication is applied. Verify that siblings and teams outside the scope cannot read or change the record and that identical retries preserve its identity. [Provider workflow](#51-expose-and-share-a-service-contract) · [Provider mockups](#dependencies)

Three gaps affect the reviewed screens and cross-spoke acceptance. The provider request list returns `ServiceRequest` rows without a request ID for `decideBindingRequest`. `ServiceContract` has no publication state for the Draft and Published states shown on the Dependencies page. The existing hub bridge accepts service advertisements but defines no authenticated relay for provider requests or decisions. Keep credentials, endpoints and private consumer details in the spokes. Review the smallest explicit contract changes for these gaps before extending the locked interfaces. [Provider requests](openapi.yaml#L4376) · [Service contract](openapi.yaml#L10378) · [Hub advertisement ingress](openapi.yaml#L6797)

The maintainer approved `ServiceContract.publicationState` (`draft`, `published`, or `retired`), `ServiceRequest.id` (an opaque ID accepted by the decision operation), and `ServiceAdvertisement.name` (the display name shown in the owner's publication review) for OpenAPI `0.1.12` and MCP `0.1.8`. The existing MCP result schemas inherit the approved service projection. External discovery exposes only published contracts in the selected audience. The relay design needs its own review before changing the bridge endpoints.

Use the existing Plan, Approval, and Operation records for publication. Bind the review digest to the approved service version, description, intended audience, and provider environment. For a running service, recheck that the current deployment still matches the review before applying. For an installable service, resolve the release before advertising it. A failed hub read-back leaves external publication unconfirmed. Verify that a retry reuses the same publication and that deployment pins stay usable. [Publication plan](openapi.yaml#L4288) · [Review change](#review-plan) · [Operation](#operation)

Before the first hub write, persist the approved attempt with its publication ID. The worker sends the reviewed advertisement to the enrolled hub team and reads the exact service back through discovery. The hub compares the complete advertisement on an identical PUT retry, including the description and eligible teams that its discovery response omits. The spoke records verification only when the returned public fields match. A repeat resumes the original attempt and rechecks the current owner and deployment. Approval expiry prevents starting a new attempt. [Advertisement ingress](openapi.yaml#L6795) · [Discovery bridge](openapi.yaml#L6756)

### Cross-spoke discovery contract

The locked `receiveSharedService` operation accepts reviewed advertisements from a marketplace-enrolled spoke. The locked discovery operations expect an operator authenticated by the serving installation. A spoke's local operator credential cannot sign in to the hub. Hub sign-in linking remains optional and should stay independent of marketplace enrollment. [Advertisement ingress](openapi.yaml#L6797) · [Discovery](openapi.yaml#L4130) · [Hub sign-in](#55-enable-optional-hub-sign-in-and-link-an-account)

The maintainer approved the hub-only `discoverSpokeSharedServices` operation in OpenAPI `0.1.13`. It uses `InstallationGrant` and the `cross_spoke_services` feature. The proof binds the query and endpoint, including the optional service ID for exact lookup. The hub resolves the team from the active enrollment, filters the audience before pagination, and returns the locked `ServiceContractPage` fields. The spoke worker makes the request on behalf of the locally signed-in operator. The existing operator routes and MCP tools serve local and eligible hub results. [Discovery bridge](openapi.yaml#L6756) · [Placement proof](../packages/workspaces/src/marketplace-enrollment.ts) · [Consumer discover mockups](#dependencies)

### Cross-spoke access relay design

For that relay review, use the existing marketplace enrollment to authenticate each sender and recipient. Bind messages to the advertised service, contract version, intended receiving spoke, request ID, and message purpose. Keep consumer app and environment details inside the sealed message addressed to the provider spoke. The provider's approved decision returns to the original consumer scope. Each spoke writes its own durable request state. Replaying a message must leave the same state, and a revoked enrollment must lose relay access. A sealed message alone does not authenticate the sender. Prove sender identity separately and verify the claimed scope after decryption. [Existing enrollment proof](../packages/workspaces/src/marketplace-enrollment.ts) · [Sealed box sender properties](https://doc.libsodium.org/doc/classical_cryptography/sealed_boxes.md)

Treat approval, credential delivery, and network verification as separate results. The hub routes discovery and control messages. The installed worker must verify the reviewed connection from the consumer's hosting environment. Railway private addresses are reachable within the same project environment. If there is no approved endpoint reachable from a different project, show the network blocker and leave the connection unverified. [Railway network isolation](https://docs.railway.com/networking/private-networking/how-it-works#network-isolation) · [Binding acceptance](#53-bind-a-consumer-and-verify-connectivity)

#### Approved relay contract

The maintainer approved these five hub-only operations in OpenAPI `0.1.14`. Each requires an active `InstallationGrant` scoped to the exact endpoint and canonical request and the `cross_spoke_services` feature. Operators continue using `requestBinding`, `listServiceRequests` and `decideBindingRequest` on their spoke. [OpenAPI relay operations](openapi.yaml#L8816) · [Envelope schema](openapi.yaml#L12483)

| Operation | Method and path | Authority and result |
| --- | --- | --- |
| `registerServiceRelayKey` | `PUT /bridge/service-relay/key` | Register the caller's relay public encryption key with an algorithm and key ID. The worker keeps the private key in its own Vault. The hub associates the key with the authenticated enrollment. |
| `getServiceRelayTarget` | `GET /bridge/shared-services/{serviceId}/relay-target` | Resolve the advertised contract version to an active provider installation and relay key. The hub checks the caller's audience and returns an opaque installation ID with the public key. |
| `sendServiceRelayMessage` | `PUT /bridge/service-relay/messages/{messageId}` | Enqueue a bounded encrypted request or decision. Resolve the source from the grant. Bind the routing metadata and ciphertext to that source. A request must address the enrolled publisher of the reviewed version. A decision must come from that publisher and address the original requesting installation. |
| `listServiceRelayMessages` | `GET /bridge/service-relay/messages` | Page over the caller's unacknowledged messages. Use audience-scoped cursors and apply enrollment and recipient checks before pagination. |
| `acknowledgeServiceRelayMessage` | `PUT /bridge/service-relay/messages/{messageId}/acknowledgment` | Accept only the authenticated recipient's acknowledgment after it records the message durably on the spoke. Remove the ciphertext and retain the scoped receipt needed to reject changed replays. |

The outer envelope carries the message and request IDs, purpose (`request` or `decision`), service ID, contract version, recipient installation ID, key ID and expiry. The hub records the authenticated sender and enforces payload size and expiry. A separate origin-authenticated envelope is essential because sealed encryption alone does not identify the sender. The sender encrypts the consumer environment, request details or decision for the enrolled recipient and binds the outer metadata inside the ciphertext. Keep generated service credentials and runtime configuration out of these messages. The recipient checks both the hub-authenticated routing and the decrypted scope before accepting it. A rotated recipient key stays readable at its original spoke until messages encrypted to it expire. Dispatch uses a persisted message ID and byte-identical retries. A duplicate returns the same receipt. Neither a request delivery receipt nor an approved decision establishes connectivity. [Sealed boxes](https://doc.libsodium.org/doc/classical_cryptography/sealed_boxes.md) · [Hybrid Public Key Encryption](https://www.rfc-editor.org/info/rfc9180/)

The hub accepts messages with an expiry of at most 24 hours. Acknowledgment and expiry remove ciphertext from the live queue and preserve the receipt and its payload digest. A new enrollment grant requires a new relay key. Revoking or replacing either grant removes its queued messages from delivery. Rotating a key under the same enrollment preserves messages addressed to earlier keys. Decisions use the consumer key recorded with the original request. Each request can receive one decision. PostgreSQL locks the relevant enrollment rows in a consistent order during writes so rotation and revocation are checked against the same state as the queue update. [Hub relay storage](../packages/contracts/src/postgres-service-relay.ts) · [PostgreSQL row locks](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-ROWS)

The provider worker stores its key pair in the existing marketplace grant in its own Vault and registers the public key before advertising a running service. The spoke request workflow must persist the reviewed consumer environment and the outgoing encrypted envelope before posting it. The receiver must verify that the envelope matches the sender identified by the hub, retain the decision or request in the matching environment, and acknowledge only after that commit. The UI and MCP project their existing access states from the spoke’s durable records. [Worker registration](../packages/deployments/src/hosting/customer-marketplace-connection.ts) · [Sealed message scope](../packages/contracts/src/service-relay-crypto.ts)

The spoke API reconciles its local request journal through the private installation worker. It resumes dispatch from the saved envelope and retains the hub receipt on acceptance. It decrypts received messages in the worker and acknowledges them after the matching request or decision is durable. The provider can decide a request only from its published service environment. The consumer sees an approved decision on its original Dependencies scope and through `platfolio_list_service_bindings`. Connectivity and credential placement still need their own verification. [Spoke request contract](../packages/deployments/specs/service-requests.yaml) · [Dependencies mockups](#dependencies) · [Two-spoke acceptance](../apps/api/test/fixtures/spoke-service-request-acceptance.ts)

### Shared service request display review

The reviewed provider screens identify the consumer's team, app, workspace, environment, and requested contract before the owner decides. The earlier `ServiceRequest` schema provided IDs, state, evidence, and the environment slug. The provider cannot resolve names in the consumer's private directory. [Review access request](design/mockups/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies/request-workbench-staging/light.webp) · [ServiceRequest schema](openapi.yaml#L11861)

The maintainer approved optional `consumerDisplay` on the provider-only `ServiceRequest`, with the requesting team, app, and workspace display names, and `contractVersion` from the saved request. The consumer reviews the names before the spoke includes them in the encrypted message. The provider derives the requested environment from the authenticated scope. Existing opaque IDs remain the authority for decisions. Credentials, private endpoints, and names stay outside the hub's relay projection. No new MCP operation or browser route is needed. For the publisher name on the consumer page, use the existing optional `ServiceContract.provider` populated from the publisher's public team profile. [Consumer review](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/request/light.webp) · [ServiceContract schema](openapi.yaml#L10378)

### Binding execution and verification

Use the existing `planBindingChange` operation and `platfolio_plan_binding` tool to review a binding from its original consumer app environment. Bind the review to the provider approval, exact contract version, active consumer deployment, approved input mappings, and exact application callback when the service is OpenID Connect. Recheck both sides when the interactive owner applies. Keep the existing release pin throughout placement and retries. [Binding workflow](#53-bind-a-consumer-and-verify-connectivity) · [Binding interface](openapi.yaml#L4511)

Begin with the supported Shared Identity and Starter Web input contract. Reuse the private worker's verified Keycloak client provisioning and scoped credential placement. The provider owns client registration and revocation. The consumer owns placement and read-back of its configured app inputs. Cross-workspace placement needs an authenticated path between those workers. The hub request and decision relay contains no runtime credentials. Resolve reachability before making a provider write. Railway private networking covers one project environment. A service in another project or environment needs a verified reachable endpoint. [Retained identity adapter](../apps/control-plane/src/identity-client.ts) · [Railway network isolation](https://docs.railway.com/networking/private-networking/how-it-works#network-isolation) · [Keycloak client access settings](https://www.keycloak.org/docs/latest/server_admin/index.html#_clients)

Separate receipt of approval, credential placement, and live verification in the operation timeline. Test a real application sign-in, loss and retry of the placement response, incorrect environment rejection, preservation of the existing image pin, and provider retirement blocked by an active dependency. Confirm the previous client fails after revocation. Keep the Dependencies views for those outcomes linked in the design index. [Dependencies mockups](#dependencies) · [Replacement workflow](#54-replace-revoke-or-retire-a-shared-service)

The consumer review checks the retained artifact or verified build, the exact applied image and callback, and the live provider and consumer targets. Apply journals the approved operation before dispatch and uses the app deployment lock so a second identity connection cannot take over the same environment. The worker verifies issuer discovery, stores the named inputs in the consumer Vault, and places them in the approved web service. Dependencies shows the verified app redirect, a retryable operation, or confirmed revocation. The redirect establishes readiness for user sign-in. A browser session with an app user verifies the rest of the flow. [Consumer review](../packages/deployments/src/service-binding-changes.ts) · [Worker placement](../packages/deployments/src/hosting/customer-service-binding-consumer.ts) · [Consumer acceptance](../apps/api/test/fixtures/service-binding-consumer-acceptance.ts)

Provider setup verifies the application-realm manager before the owner can approve access. For replacement, review both bindings and their exact environments, verify the successor before revoking the previous client, and keep the provider-removal fence until all dependent environments are accounted for. Use the existing review operations to expose approval and progress. [Provider setup contract](#approved-provider-setup-contract) · [Replacement review](design/mockups/dashboard/changes/replace-workbench-identity-staging/light.webp) · [Provider worker](../packages/deployments/src/hosting/customer-service-binding-provider.ts)

#### Approved hub withdrawal contract

The maintainer approved the hub withdrawal operation in OpenAPI `0.1.19` on December 8, 2026. The existing retirement review, browser routes, and MCP tools cover the owner workflow. [Withdrawal operation](openapi.yaml#L6836)

The reviewed Retirement screen closes discovery and future access for one published service. The existing `planBindingChange` action `retire_service` supplies the owner review. Apply checks the exact service and its dependants again under the provider app's execution lock. The provider spoke closes admission before requesting withdrawal. A contract that is published only in the workspace can finish this operation locally. [Retirement workflow](#54-replace-revoke-or-retire-a-shared-service) · [Blocked review](design/mockups/dashboard/changes/retire-northline-identity/blocked/light.webp) · [Verified retirement](design/mockups/dashboard/operations/retire-northline-identity/verified/light.webp)

For a service advertised across spokes, the hub handles `DELETE /bridge/shared-services/{serviceId}` using an installation grant signed for the hub origin, exact service, method, and idempotency key. Only the installation and hub team that published the advertisement may withdraw it. The existing `ServiceContract` projection returns `publicationState` set to `retired`. A permanent withdrawal record gives retries the same result and keeps the service closed after a delayed publication. Discovery omits the retired service and relay admission refuses new access requests. Prior request receipts and decision handling remain available. If the hub is unavailable, the approved retirement remains retryable and provider admission stays closed. Credentials, consumer names, and dependency evidence stay on the spoke. [Existing discovery contract](#cross-spoke-discovery-contract) · [Binding review](openapi.yaml#L4511)

#### Successor verification and cutover

The replacement review names the active binding and the approved successor for the exact consumer deployment. The current Starter Web OIDC handler accepts one issuer and reports the signed-in subject. This proves a basic callback but cannot prove that an existing app user keeps the intended role on a successor. The replacement needs application-side support for testing a candidate issuer and client through the exact callback while the active binding serves normal sign-in. The application must attest the selected account mapping and role after completing the callback. Keep the raw account and token on the app or spoke. Bind evidence to both bindings, the consumer environment, the applied image, and a fresh verification attempt. A stale result or wrong role leaves the original binding active. [Replacement workflow](#54-replace-revoke-or-retire-a-shared-service) · [Candidate confirmation](design/mockups/dashboard/operations/verify-workbench-identity-next/light.webp) · [Role mismatch](design/mockups/dashboard/operations/verify-workbench-identity-next/role-mismatch/light.webp)

#### Approved application identity hosting setting

The hosted Starter Web successor imports and builds directly from its own Compose file. That file declares `NODE_ENV` for `web`. The deployment review has the correct registry image but lacks the named identity inputs that the binding and replacement operations require. The local successor rehearsal used a fixture with those inputs already present in the saved plan. This finding applies to Compose imports with the same shape. [Staging evidence](checklist.md#p63-staging-checkpoint) · [Compose inspection](#32-bring-an-existing-compose-project) · [Binding workflow](#53-bind-a-consumer-and-verify-connectivity)

The maintainer approved `ServiceHostingMapping.sharedIdentity` in OpenAPI `0.1.20` and MCP `0.1.9` on December 8, 2026. In Edit hosting settings, an owner can enable Shared Identity for the selected public web service. The reviewed deployment plan reserves provider-managed OIDC inputs for the exact service. The setting checks for conflicting input ownership and preserves the original Compose file and image. The private worker places credentials after the owner approves a separate binding. The hub, UI, and MCP responses carry no credential values. Test unselected environments, conflicting inputs, first deployment without a bound issuer, real sign-in, successor and revocation on the same digest. [Configuration mockups](#configuration) · [Hosting mappings](openapi.yaml#L3360) · [MCP mapping tool](mcp.yaml#L964) · [Direct worker placement](#approved-direct-worker-placement-contract)

Switch only after that proof and an owner decision. Verify the successor again on the active path before revoking the old client, and scope revocation to its original credential slot so it cannot remove the successor's inputs. An approved operation must resume from its persisted stage after interruption. The provider's retirement can then rely on confirmed revocation of each old client or a recorded disposition for unused access. Complete the product contract review for any new proof handoff before changing the locked interfaces. [Consumer ready state](design/mockups/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies/northline-next-ready/light.webp) · [Revocation evidence](design/mockups/dashboard/operations/revoke-old-northline-workbench-client/light.webp)

The reference app keeps the active and candidate OpenID Connect configurations separate and shares the exact app callback. Bind issuer, state, PKCE, nonce, and initiating app session to each attempt. For the shared callback, require the issuer in the authorization response before exchanging the code in either flow. The app compares the issuer and subject pair against its own account links. It checks the application-selected account's role from a verified ID token. The candidate callback leaves the active app session intact. The proof reader retrieves a short-lived verdict from the exact app origin using a per-attempt read key. The verdict carries the challenge, time, and outcome. The challenge binds both grants and the observed image and deployment. Another app, another deployment, or an expired test cannot produce evidence for this review. App account links and identity tokens remain in the application. [Application proof contract](../packages/workspaces/specs/identity-successor.yaml) · [RFC 9207 issuer validation](https://www.rfc-editor.org/rfc/rfc9207.html#section-2.4)

The private worker journals the approved preparation before registering a client or writing the two candidate inputs. The original inputs stay in place. Before writing, the hosting adapter verifies the original image, callback, app account policy, and hosted deployment. After the rollout, the worker checks that the app still redirects normal sign-in to the original issuer and that the exact proof challenge is available. It records the new hosted deployment ID so a later image or deployment change invalidates the verification. Retry accepts the previously placed challenge or reconciles the same provider registration with its original key. [Placement contract](../packages/workspaces/specs/identity-successor.yaml) · [Railway deployment health checks](https://docs.railway.com/deployments/healthchecks)

Dependencies uses the existing `replace` binding plan to review preparation with the current service, one approved successor, and the exact deployed image and callback. The owner approves in the spoke. The spoke saves the work before asking the worker to stage the candidate. The operation opens the app’s test sign-in, reports an account or role mismatch, and displays verified evidence on success. An expired preparation requires a fresh review for the same successor. Sign-in stays on the original service during preparation. [Review](design/mockups/dashboard/changes/replace-workbench-identity-staging/light.webp) · [Verification](design/mockups/dashboard/operations/verify-workbench-identity-next/light.webp) · [HTTP and MCP evidence](../apps/api/test/fixtures/service-successor-acceptance.ts) · [Browser evidence](../apps/web/test/browser/service-successor.ts)

The verified preparation offers a separate owner-approved switch using the existing binding plan. The worker changes only the selected web service and redeploys its pinned image with the successor as the active client. The app verifies a fresh sign-in with that client and creates the normal app session after confirming the selected account and role. The worker compares a privately keyed policy tag from both checks to detect changes to the account or role. The previous client remains available until the exact active deployment and sign-in have been confirmed. The worker then verifies revocation, rechecks the new sign-in route, and removes only the predecessor’s Vault credential. The spoke records both binding states in one transaction. [Worker flow](../packages/deployments/src/hosting/customer-service-binding-activation.ts) · [Proof contract](../packages/workspaces/specs/identity-successor.yaml) · [OpenID Connect authentication request](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest)

While the switched sign-in still needs verification, the owner who approved the switch can choose **Restore previous sign-in** from the operation. The existing cancellation operation also accepts an authorized MCP request. The worker verifies that the previous client is still active at its provider, restores the reviewed identity inputs on the same image, and checks the app's original sign-in redirect and its new deployment challenge. A changed deployment blocks the restore. The spoke marks cancellation complete once these checks pass and keeps the candidate credential for a fresh reviewed attempt. After the worker journals the start of revocation, it can only reconcile that revocation. [Cancel an operation](openapi.yaml#L5087) · [MCP cancellation](mcp.yaml#L2347) · [Restoration worker](../packages/deployments/src/hosting/customer-service-binding-restoration.ts)

#### Approved provider setup contract

The maintainer approved the interactive-owner read and write in OpenAPI `0.1.17`. Use the existing Dependencies route and the deployed provider’s verified HTTPS address. The owner selects a realm and submits the role-limited service-account credential encrypted to this spoke's worker. Bind the envelope to the team, app, environment, and current deployment. The worker validates the exact realm discovery, checks the client-management grant against Keycloak, and persists it in this spoke's Vault only after verification. Reject the control-plane issuer and the Keycloak `master` realm. Return setup state and safe verification evidence to the owner. Apply and verify any resubmission in the original scope and preserve the prior usable credential if validation fails. The hub and MCP receive no management credential. [Read setup](openapi.yaml#L9033) · [Configure the provider](openapi.yaml#L9053) · [Provider workflow](#51-expose-and-share-a-service-contract) · [Existing encrypted secret handoff](openapi.yaml#L3587) · [Keycloak realm-specific roles](https://www.keycloak.org/docs/latest/server_admin/index.html#realm-specific-roles)

#### Approved direct worker placement contract

The hub relay provides discovery and owner decisions. The maintainer approved the spoke-only `POST /bridge/service-bindings/{requestId}/reconcile` operation and the reviewed callback in OpenAPI `0.1.16`. It accepts a signed request to check, place, or revoke the exact approved binding. The consumer worker signs the provider origin, request and approval IDs, placement intent, operation key, and expiry. It publishes the verification key and requested app callback inside the encrypted access request. The approving owner sees the exact callback. Only the consumer worker can retrieve a credential sealed to its recorded relay encryption key. [Binding and approval workflow](#53-bind-a-consumer-and-verify-connectivity) · [Exact Keycloak redirect matching](https://www.keycloak.org/docs/26.4.7/server_admin/index.html)

An approval can disclose the provider spoke's public HTTPS API origin inside the encrypted decision. Use only that approved origin. Verify the address and transport before connecting and refuse redirects, private address resolution, changed identities, unapproved callbacks, and expired proofs. The provider resolves the approval and eligibility from its own saved state and checks the exact request before replay or any provider write. A timed-out retry uses the original operation key. Only sockets reachable through both hosting placements can become ready. [Railway isolation model](https://docs.railway.com/networking/private-networking/how-it-works#network-isolation) · [Spoke request records](../packages/deployments/specs/service-requests.yaml)

The provider spoke creates or revokes the client for its exact deployed issuer. The consumer spoke opens the sealed placement result in its own worker and applies named inputs to the approved deployment through its own Vault and hosting connection. The raw credential and provider-side issuer administration access stay outside the hub, browser, operator API, and MCP. The proposed endpoint is spoke-only. The existing browser and MCP operations remain the entry points for review. The locked operation covers worker reconciliation only. Consumer approval and status continue to use the existing product operations. [Approved hub relay contract](#approved-relay-contract) · [Shared Identity execution](../apps/control-plane/src/identity-client.ts)

### Baseline approval and amendments

The maintainer approved the three contracts together at `b986011f586211c4645d05d66da5ffc4582216e3`. Version `0.1.0` is the implementation baseline. The following scenarios describe the expected contract behavior. Local schema validation supports this review. Hosted results belong to implementation acceptance. [Shared governance](sitemap.yaml#L4) · [Architecture](architecture.md)

The maintainer approved `Invitation.teamDisplayName` on December 5, 2026 for OpenAPI `0.1.1`. It is an optional display field for owners and verified invite recipients. The existing route, acceptance proof, and MCP tool surface stay as specified. [Invitation schema](openapi.yaml#L9340) · [Invitations](#invitations)

The maintainer approved the OpenBao recovery contract update on December 5, 2026. OpenAPI `0.1.2` exposes the spoke worker’s public encryption key in `VaultStatus` and lets the original local owner download the encrypted recovery file for its initialization operation. Sitemap `0.1.1` binds the download to guided owner setup. The private key stays in the owner's browser and saved key file. The hub and MCP have no recovery access. [OpenAPI](openapi.yaml#L2153) · [Owner setup](#owner-setup)

The maintainer approved the Compose and hosting contract update on December 5, 2026. OpenAPI `0.1.3` adds spoke app inspection, interactive owner access to the original file, and revisioned environment mappings. MCP `0.1.1` lets authorized callers inspect source metadata and read or edit the mappings. Those tools carry only the detected resources and named input references. Saving mappings requires the inspected digest and the current revision. Applying them still requires a separate deployment review. [`getAppDeploymentDefinition`](openapi.yaml#L3178) · [`getAppComposeSource`](openapi.yaml#L3243) · [`platfolio_set_hosting_mappings`](mcp.yaml#L1037)

The maintainer approved the attached volume picker on December 6, 2026. OpenAPI `0.1.4` and MCP `0.1.2` expose eligible disks to owners in the existing hosting mapping read. Resolve choices from the applied app, environment, service, and exact mount. Saving and applying must still verify ownership and attachment. [Configuration](#configuration) · [Compose import workflow](#32-bring-an-existing-compose-project) · [Hosting mapping read](openapi.yaml#L3360)

The maintainer approved the private registry connection on December 6, 2026. OpenAPI `0.1.5` allows the interactive spoke owner to identify an HTTPS registry, repository, and exact digest. The browser encrypts the pull credential and its scope to the spoke worker. The worker verifies the image before saving the connection in its Vault. OpenAPI and MCP `0.1.3` return repository scope and verification evidence. Existing included storage and retained release pins keep their own delivery path. [Container registry](#registry) · [Registry connection workflow](#62-use-the-included-registry-or-connect-an-existing-one)

The maintainer approved the receipt display update for OpenAPI `0.1.6`. The spoke saves the verified platform display title when available and the exact version from the acquired descriptor. HTTP and the existing MCP tools share the same saved receipt fields. A previously acquired receipt can always show its version from the saved descriptor. [Acquired release](#receipt) · [OpenAPI receipt](openapi.yaml#L10922)

The maintainer approved the read-only domain evidence fields for OpenAPI `0.1.7` and MCP `0.1.4`. App domain listings include the observed provider addresses of the deployed public services. DNS records carry the provider’s zone, full name, and record status. Both gateways show the scoped evidence. [App domains](#app-domains) · [Workspace domains](#spoke-domains)

The maintainer approved the configuration-only review for OpenAPI `0.1.8` and MCP `0.1.5`. The plan names one saved nonsensitive setting and binds it to the current deployment, selected service, and applied pin. Both gateways show the proposed literal, the prior recorded literal when available, and the exact service image. An interactive owner must approve the exact plan before it can change provider state. [App settings workflow](#44-change-application-specific-settings)

The maintainer approved spoke-only private worker reporting for OpenAPI `0.1.9`. An assignment allows the deployed worker to report readiness, completed jobs, and sample time to its own spoke. The spoke checks the exact applied service and keeps the original pin. Existing scoped REST and MCP environment reads show the report and age. The hub and MCP accept no report writes or credentials. [Worker ingress](openapi.yaml#L8783) · [Environment overview](#environment) · [Launch workflow](#34-review-deploy-and-verify-the-first-environment)

| Review item | Candidate behavior and what to verify during implementation |
| --- | --- |
| Sign-in and verification | Existing sessions continue directly. Open a verification link in a different browser and show confirmed verification with direct sign-in, preserving the invitation or safe destination. Expired links offer a fresh request. Compact Keycloak edge states still need a design pass. [Sign in](#sign-in) · [Complete sign-in](#auth-callback) · [Keycloak error](#keycloak-auth-error) |
| Private workspace entry | Find, launch, or resume from the authorized hub team's Overview. Launch and detail stay addressable. [Team overview](#team) · [Launch private Platfolio](#new-spoke) |
| Deployment history fields · Approved | The team Deployments mockup needs a status filter, a safe row summary, and an entry for a review awaiting owner approval. [Deployment history proposal](#deployment-history-proposal) |
| Application handover · Approved | The Lifecycle flow needs an owner’s review, registry delivery of exact image digests, and a destination confirmation for the named recipient. [Application handover proposal](#application-handover-proposal) |
| Marketplace and feedback surfaces | Verify searchable listings and the dated changelog, including deploy from a chosen release after auth. In compact feedback, dock below the host and preserve an open menu while drafting. [Platform](#marketplace-listing) · [Releases](#marketplace-releases) · [Feedback dock](#feedback-dock) |
| Team access and personal rules | Reject last-owner removal even on concurrent changes. Atomically replace a pending invitation, and keep the new record if delivery fails. Edit rules from Account. An unverified explicit recipient stops email for its rule while inbox delivery continues. [Members](#members) · [Team invitations](#team-invitations) · [Notification preferences](#account-notifications) |
| App end-user access | App-scoped invitations, opt-in public registration, and revocation use the selected environment. Prove issuer, callback, and role isolation. Reject a provider unable to isolate enrollment. Revoking access affects only the intended app role. [Configuration](#configuration) · [App user views](#app-user-identity) |
| Proposal and contributors | Render the reviewed Markdown ahead of public progress. Compare discovery and public tool results. Check four fixed project tiers using net paid credit units over the trailing 12 months. Keep exact totals and private feedback out of public results. [Proposal](#proposal) · [Contributors](#contributors) |
| Commerce | Exercise one-time and monthly coverage, paid-through cancellation, invoice retry, and scoped service delivery in sandbox. Keep buyer receipts and deployment pins on expiry, renewal, and the applicable refund cases. Production payment activation remains a separate decision. [Order and access](#order) · [Seller](#seller) |
| Other execution boundaries | Verify cross-spoke access with exact consumer and provider scope, credit conversion and ballot merges with immutable accounting, agent apply with exact human approval, and offline restore with the original pin. [Shared services](#52-discover-a-shared-service-offered-by-another-spoke) · [Credits and votes](#94-reserve-feedback-credits-and-vote-on-proposals) · [Agent delegation](#102-let-an-authorized-agent-carry-out-a-reviewed-workflow) · [Offline recovery](#73-restore-a-checkpoint-with-the-hub-offline) |

### Deployment history proposal

The maintainer approved the history proposal for OpenAPI `0.1.10` and MCP `0.1.6`. The [Needs attention mockup](design/mockups/dashboard/teams/product-engineering/deployments/staging-needs-attention/light.webp) includes both a build blocked on GitHub access and a redeploy still awaiting owner approval. The current journal query pages builds and applied deployments. The pending review lives separately, before apply creates a deployment record. [History query](../packages/deployments/src/deployment-history.ts) · [Review journal](../packages/contracts/src/workspace-review.ts)

- Add an optional `state` filter to `listDeployments`, `listEnvironmentDeployments`, and `platfolio_list_deployments`. Omission means **Any status**. Accept an exact operation state or the `needs_attention` group. The group includes a current review needing owner action, a blocked build or deployment, and a deployment needing confirmation. Apply scope and filters before the page limit. Bind the cursor to the installation, caller, team, app, environment, and filter. [Deployment reads](openapi.yaml#L3637) · [Environment deployment tool](mcp.yaml#L823)
- Keep the existing desired and applied pins. Add a row summary with the journal’s change kind and update time and a bounded blocker from Platfolio’s own descriptions. Display the actor’s known name and origin when existing authorization and durable provenance support both. Omit unknown attribution. Keep provider messages, secret values, and private operation details within their authorized detail views. [Row projection](../packages/deployments/src/deployment-evidence.ts)
- Project outstanding reviews as review rows with a scoped **Review plan** link. An unexpired unapproved review can show **Awaiting approval** to an actor authorized to open the plan. When applying it creates a deployment, show the deployment row under the same record identity. Keep expired reviews out of the active queue. Preview or approval alone supplies no deployment health or provider timestamp. [Review page](#review-plan) · [Plan read and approval](openapi.yaml#L4905)
- Verify that an awaiting-approval review and a blocked build both appear in **Staging · Needs attention**, with a verified run between them excluded before pagination. Open each authorized action and return to the same filters. Check cursor mismatch, cross-team denial, and one history entry after apply. Compare the scoped HTTP and MCP rows and the two browser layouts. [Team deployments](#team-deployments) · [Environment deployments](#deployments)

### Application handover proposal

The maintainer approved this registry-first handover for Sitemap `0.1.2`, OpenAPI `0.1.11`, and MCP `0.1.7`, with the light and dark recipient mockups. Start on Lifecycle and use the existing Review change and Operation pages for approval, preparation, and destination confirmation on the source spoke. The same workflow applies to a named current teammate or another spoke the team controls. [Handover workflow](#75-export-or-move-an-app-to-another-operator-or-provider) · [Docker and Podman instructions](workflows.md#pull-a-retained-image-with-docker-or-podman) · [Light mockup](design/mockups/dashboard/operations/export-workbench-staging/registry-handover/light.png) · [Dark mockup](design/mockups/dashboard/operations/export-workbench-staging/registry-handover/dark.png)

| Proposed operation | Behavior |
| --- | --- |
| `planAppHandover` | `POST /teams/{teamId}/apps/{appId}/environments/{environment}/handovers`. The owner selects a current team member, destination label, exact applied release or commit, and a verified restore point when data must move. Bind the approving owner, recipient, source deployment revision, checkpoint and cutoff, and each required image digest to the review. |
| `getPlan`, `approvePlan`, and `applyPlan` | Reuse the immutable review journal. An interactive current owner approves the exact plan and checks the chosen delivery path. Applying prepares the checklist and its registry references. Replay returns the same operation. Preparing the handover keeps the source running. |
| `getAppHandover` | `GET /teams/{teamId}/apps/{appId}/environments/{environment}/handovers/{handoverId}`. Show the approved registry references by service, receipt or source revision, Compose and deployment inputs, DNS and secret names, and any backup cutoff. Resolve the published record from its operation. Only the approving current owner and named current team member can read it. Show copyable digest references and the CLI guide alongside the registry access action. Offer a destination link when it resolves to a verified workspace. |
| `recordAppHandoverVerification` | `PUT` on the same path plus `/verification`. The named current recipient records the intended destination and confirms the expected digest for every image, app health, and applicable data, dependency, and identity checks. Exact retry returns the existing record. A changed confirmation conflicts. |

For a published release, the destination spoke acquires the exact release from the hub under its own access, verifies and retains it in its private registry, then deploys from that private registry. The existing receipt and retention workflow carries the hub authorization. For an unpublished image, the source owner approves a scoped, revocable pull grant on the source spoke. The recipient uses that registry route and verifies the exact digest in the destination registry before deploying. Keep the private image in the spokes. The handover view carries copyable references. Operators use Docker or Podman, and the source owner manages credentials through the existing registry key flow. Backups and secret values move through their owners’ separate recovery and custody flows. [Private registry and retention](workflows.md#sync-or-retain-an-acquired-release) · [Existing registry behavior](#registry)

Verify through the browser as the owner and a separate recipient. Check that a different team member and a removed recipient cannot read the handover. Reject a changed source pin, expired review, wrong image digest, or different destination. Confirm that each image cold-pulls from the destination registry with the hub unavailable after retention. Rehearse data and applicable sign-in before moving traffic or revoking the source connection. Use the approved registry-first recipient view and the Docker and Podman instructions for browser acceptance. [Destination mockups](design/mockups/README.md#registry-first-handover) · [Stateful rehearsal](MAINTAINING.md#rehearse-a-stateful-app-handover)

Update the affected workflow, page, and reverse-lookup entries together after an approved source change. The [mockup checklist](design/mockups/remaining.md) tracks the shared visual states that still need review.

### Hosting readiness path proposal

Railway rejected the staged Shared Identity release’s HTTP readiness path before attaching its image. Repeating the exact nonsecret service settings through Railway returned `BAD_USER_INPUT` for `healthcheckPath`. The same pinned Keycloak image served `/realms/master`, OIDC discovery, and signing keys locally. [Configure secrets and domains](#43-configure-secrets-and-domains) · [Railway health checks](https://docs.railway.com/deployments/healthchecks)

The maintainer approved this contract change on December 8, 2026, for OpenAPI `0.1.21` and MCP `0.1.10`. An optional per-service HTTP readiness path belongs to the existing hosting mapping and deployment review. The existing MCP tools inherit both fields. The spoke’s Configuration page exposes the override for a selected public HTTP container. It accepts a same-service absolute path with no scheme, query, fragment, or traversal. The resolved path is bound to the provider plan and a change requires a new approval. Omission preserves the published Compose and release behavior. [Configuration](#configuration) · [Hosting mappings](openapi.yaml#L3360) · [MCP mapping tool](mcp.yaml#L964)

On staging, use `/realms/master` for Railway and check issuer discovery and signing keys independently over the public HTTPS address. Verify the original image digest, saved hostname, bootstrap secret presence, and database attachment. Refuse stale approvals and leave the immutable release recipe intact.

The additive `healthPath` field advances the package contract to `46.9.0`. The API and worker packages deploy together for the hosted check.


### Proposed public service addresses

The [Workspace domains](#spoke-domains) and [App domains](#app-domains) pages cover
[private workspace launch](#21-launch-or-resume-a-spoke-from-the-hub) and
[configuring secrets and domains](#43-configure-secrets-and-domains). The workspace
page currently covers only the site. The app page already scopes attachments to
each deployed public service. Both pages should use the same service grouping,
DNS record list, verification states, and reviewed change layout.

- **Starting addresses.** For an app's primary web service use
  `platfolio-{team}-{app}-{env}.up.railway.app`. For additional public services
  include the service in the app segment, for example
  `platfolio-fractalsynapse-portal-api-production.up.railway.app`. Derive names from
  the approved team, app, service, and environment slugs. Validate DNS label limits
  and provider availability and show the exact provisioned hostname. Report a
  naming conflict with a next action. The private Platfolio workspace has one
  Production environment and public Site, API, Identity, and Registry endpoints.
  The hub's own addresses are supplied by CI for its selected environment.
- **One custom hostname per public service.** Show the approved service and port,
  active address, and provider-supplied CNAME and TXT records. Verify DNS, TLS, and
  the exact service before using the custom hostname in links or configuration.
  Stage a replacement separately until it can take over. A domain mismatch or an
  unverified fallback blocks removal. Database, Vault, worker control, and registry
  storage stay on private networking.
- **Activation.** Keep `listSpokeDomains`, `planSpokeDomain`, and `probeSpokeDomain`
  on the hub's existing team-scoped routes. Add active address evidence per service
  to both domain listings. The workspace plan selects Site, API, Identity, or
  Registry and can attach, activate, or detach. Apply through the existing
  reviewed-plan approval. MCP exposes the same read and preview operations, with
  changes applied by a human. Keep the app deployment pin and original Compose file.
- **Functional checks.** For Site and API, check generated links, page access,
  origin policy, and a real browser round trip. For Identity, verify discovery,
  signing keys, exact redirects, and existing local and linked users. For Registry,
  verify the OCI authentication challenge and cold pull the existing digest.
  Change public OAuth callback and registry references with their dependencies.
  Existing images and clients must remain recoverable when addresses change.
- **Migration and rollback.** Read the exact service IDs and installed pins before
  a write. Keep the previous effective address and necessary callbacks during
  verification. Commit the active address only when the checks pass. A failed
  change restores the previous configuration and reports the failed check. Check
  retries, stale reviews, tenant isolation, and the verified end state through
  the staging UI, HTTP, and MCP on existing resources.

The maintainer approved contract revision `6e9fca834744fe660d870433dbb788d3c9db5f00`
for Sitemap `0.1.3`, OpenAPI `0.1.23`, and MCP `0.1.12`. The approved single-site
mockups document the DNS and verification pattern for each service.

### Private workspace Identity administrator handoff

The [Private Platfolio record](#spoke) adds **Identity administrator** to
[workspace setup](#22-complete-first-sign-in-mail-and-vault-readiness). Its
console link uses the workspace’s active Identity address.

- Add the browser-only `POST /teams/{teamId}/spokes/{spokeId}/identity-admin/first-sign-in`
  on the hub. Require the original verified owner, a fresh interactive hub
  sign-in, and a disclosure bound to the same setup browser. Return `admin`,
  its temporary password, the console link, and the reveal expiry with
  `Cache-Control: no-store`. Keep this separate from the Platfolio owner password.
- Seed `admin` in the existing spoke’s own Keycloak administrator realm through
  the reviewed installation or update. Deliver a workspace-specific password
  verifier to Keycloak. Require a password change on first use and preserve an
  existing administrator and their password. Disclose the password only while
  the spoke confirms the managed bootstrap credential is still active.
- Include the handoff on the existing workspace route and explicitly exclude
  it from MCP. Keep the secret out of URLs, operational evidence, registry data,
  and logs. Verify first sign-in, forced rotation, and refusal after rotation.

The maintainer approved contract revision `7604c40ad9673854181cb84b5e518a6000999eea`
for Sitemap `0.1.4`, OpenAPI `0.1.24`, and MCP `0.1.13`. The handoff uses the
reviewed First sign-in dialog pattern on the existing workspace record.

### Browser owner setup for Server-hosted workspaces

The maintainer approved revision `ecf6385e22907c8994b710b97b1dabaa3305ff44`
for Sitemap 0.1.30, OpenAPI 0.1.53, and MCP 0.1.41. The existing
[private workspace record](sitemap.yaml#L716) shows service addresses and fleet
DNS evidence. The original owner starts a browser-bound handoff and sets the
password on the verified private Site. The password stays on the spoke. The maintainer approved revision
`1e59f2eab9db8676499c85a7c41826cb286f9ce6` for Sitemap 0.1.31, OpenAPI 0.1.54,
and MCP 0.1.42. The enrolled runner confirms the local bootstrap state for the
current verified placement so the hub can offer setup for private-network spokes. Use the existing first-sign-in layout and DNS facts on the workspace
detail screen. [Workflow and acceptance](workflows.md#proposed-browser-owner-setup-for-server-hosted-workspaces)

### Shared first sign-in and Identity administrator

The maintainer approved revision `4807e2f659512ecadc580ed66b2d56252a7187e5`
for Sitemap 0.1.32, OpenAPI 0.1.55, and MCP 0.1.43. The revision defines one
workspace access presentation for Railway and Server.
From the [Private Platfolio record](#spoke), owners reveal separate temporary
credentials for Platfolio and Keycloak. Reuse the existing disclosure,
[Keycloak sign-in](#keycloak-sign-in), and
[reviewed password-change design](#keycloak-update-password). Workspace
and application launch destinations open in a new tab.

The Server adapter seeds or retains only managed local bootstrap accounts
and reports independent, fresh evidence for both. An existing Server
deployment may use its still-active managed owner credential if the
matching local secret is available. Seed a managed Keycloak administrator on
an existing placement only when the account is absent. Preserve a current
administrator and mark it unmanaged. Use the shared Keycloak theme for
managed administrator first use. A private Site discloses the selected
credential only after a purpose-bound, one-use hub handoff has been
redeemed. Retire local bootstrap material after Keycloak verifies rotation. Keep Railway’s existing credential mechanism, private ingress
for Server, and the current local setup route for already-open sessions.
The new local disclosure is excluded from MCP. No new MCP tools are needed.

[Workflow and acceptance](workflows.md#proposed-shared-first-sign-in-for-private-workspaces) ·
[Screen inventory](design/mockups/README.md#shared-first-sign-in-for-private-workspaces) ·
[Interactive review](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/preview.html#server/ready)

| State | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Workspace access ready | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/ready/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/ready/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/ready/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/ready/compact-dark.webp) |
| Server temporary owner password | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/disclosure/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/disclosure/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/disclosure/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/disclosure/compact-dark.webp) |
| Owner credential awaiting verification | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/blocked/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/blocked/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/blocked/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/blocked/compact-dark.webp) |
| First sign-in complete | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/complete/light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/complete/dark.webp) | [Light](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/complete/compact-light.webp) · [Dark](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/complete/compact-dark.webp) |

### Proposed browser session and password prompts

The proposed policy keeps explicit change review in the active browser session.
The existing workspace access design covers owner and administrator reveals.
The mockup also covers an exact workspace update and the return after session
expiry. [Session review and evidence](design/mockups/dashboard/teams/fractalsynapse/spokes/studio-sandbox/access/review.md#proposed-session-policy)

### Independently deployed spoke marketplace pairing

The maintainer approved exact revision `0b94abd0c08654787e3554f1aae08ceb1888fa6c` for Sitemap 0.1.9, OpenAPI 0.1.31, and MCP 0.1.19. The first-party hub and spoke deployments
use the shared installation provisioning capability. A repository CI deployment
keeps its hosting authority after optional marketplace enrollment. The hub
never receives a Railway credential, a CI token, or permission to update or
remove the spoke.
The shared gateway loads the hub or spoke plugin bundle at startup and provides
capabilities to the browser, REST and MCP paths in this workflow.
[Gateway profile and route boundaries](design/28-installation-ci-role-audit.md#runtime-role-audit)

| Step | Route or operation | Authority |
| --- | --- | --- |
| Start from [setup](#owner-setup) or [Connections](#connections) | `startMarketplacePairing` | Local spoke owner and a ready Vault |
| Register the challenge | `registerMarketplacePairing` | Local worker generates the key pair, uses the configured hub and stores private keys in the spoke Vault |
| Review and approve | [Hub team pairing review](sitemap.yaml#L374), `getMarketplacePairingReview`, `approveMarketplacePairing` | Verified hub account and current owner of the selected team, with recent sign-in for approval |
| Poll and redeem | `redeemMarketplacePairing` | Worker proves control of the same signing key over the exact hub challenge |
| Read the outcome | `getMarketplaceConnection`, `platfolio_get_marketplace_connection` | Local team member gets the existing status and team ID |

The ten-minute challenge uses random 256-bit pairing and nonce values. Only the
opaque pairing ID travels in browser navigation. The hub shows the selected team,
workspace name and key fingerprint. Review digests cover the pairing ID, hub
team ID, spoke ID, both public keys and expiry. Only one current team can approve
a pairing. Recheck ownership and verified email on redemption. The proof signs
the UTF-8 bytes of a JSON tuple containing a versioned protocol label
`platfolio-marketplace-pairing/v1`, the exact configured hub HTTPS origin,
pairing ID, nonce, spoke ID and expiry from the challenge. Keep proof comparisons
and codes scoped to their pairing. Rate-limit registration and redemption.
Repeated identical redemption can recover the already sealed result until
expiry. Store only the encrypted credential and the existing grant digest in
the hub, and record team and installation ownership atomically with redemption.
Reuse marketplace grants for catalog, acquisition and revocation. Refuse an
installation ID already belonging to another team or backed by a hub deployment
journal. Expiry or disconnection leaves the local spoke usable.

The UI starts from the existing [setup pending screens](design/mockups/dashboard/setup/marketplace-blocked/light.webp)
and [Connections entry](design/mockups/dashboard/teams/fractalsynapse/connections/marketplace/connect-later/light.webp).
The hub confirmation uses the shared review layout. Playwright checks the round
trip across wide and compact light and dark views. Live local API checks cover
lost replies, revocation and team access. MCP reports the same connection state.
Hosted acceptance includes an update from repository CI after enrollment. The pending-approval mockups label deployment control **Repository CI**. [Repository CI setup](MAINTAINING.md#deploy-your-spoke-from-github-actions)

| Route and state | Desktop · 1440 px | Compact · 360 px |
| --- | --- | --- |
| Hub team pairing review · pending approval | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace-pairings/workspace-access/light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace-pairings/workspace-access/dark.png) | [Light](design/mockups/dashboard/teams/fractalsynapse/marketplace-pairings/workspace-access/compact-light.png) · [Dark](design/mockups/dashboard/teams/fractalsynapse/marketplace-pairings/workspace-access/compact-dark.png) |
