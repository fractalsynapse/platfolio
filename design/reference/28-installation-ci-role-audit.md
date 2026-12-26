# Installation CI and role boundaries

The repository’s four Actions workflows are entry points for development checks,
staging integration, main verification, and tagged releases. Integration and
Release bind a GitHub environment, then invoke the same installation action.
The action resolves the profile once from the environment. The default is a
spoke. The hosting provider and the installation plan still verify the selected
placement before writes. [Setup and environment settings](../../docs/MAINTAINING.md#official-hub-and-private-spoke-release)

## Workflow inventory

| Previous entry point | Consolidated path |
| --- | --- |
| Development | Feature-branch verification and review checks for PRs to staging |
| Integration | Staging checks, build, deploy and public readiness |
| Production | Main’s full suite and immutable candidate. Tag policy moved to Release |
| Image | Composite image build, smoke and publication, called by Integration and Production |
| Deploy Platfolio installation | Environment-bound composite used by Integration and Release |
| Platfolio managed | Generated workflow for separately connected application repositories, including repositories that use the existing action and callback. The self-management copy in this repository had staging dispatches in November. Routine hub and spoke deployments now use the four entry points |

| Composite action | Responsibility |
| --- | --- |
| [platfolio-tests](../../.github/actions/platfolio-tests/action.yml) | Runs the requested check suite. The full suite includes Compose, PostgreSQL, SMTP and Playwright |
| [platfolio-build](../../.github/actions/platfolio-build/action.yml) | Builds and smoke-tests the containers, then publishes a commit-bound inventory from the current repository |
| [platfolio-main-candidate](../../.github/actions/platfolio-main-candidate/action.yml) | Loads the image inventory from a passing Production run of the exact tagged commit |
| [platfolio-installation](../../.github/actions/platfolio-installation/action.yml) | Reads the environment settings, loads the verified candidate, selects the provider entry point and checks the deployment |
| [platfolio-managed](../../.github/actions/platfolio-managed/action.yml) | Runs an approved app operation in a connected repository and returns scoped evidence to Platfolio |

The ad hoc image preview and bootstrap workflow dispatches have been removed.
The existing [hub project bootstrap](../../scripts/hub-railway-project.ts)
can reserve the validated target separately. Re-run failed jobs in the original
Integration or Release run to retry an exact installation candidate.
[Generated app workflow and dispatch contract](04-execution-plane-github-workflows.md#maintained-workflow)

CI places staging services first when staging is the first enabled target.
The other environment uses the same project ID and owner journal. It places
only its own services and leaves the sibling environment attached. The journal
keeps one checkpoint per environment and checks the sibling’s project, team
and verification before reconciling. CI staging uses its Railway environment ID for marketplace identity so enrolling it cannot replace the production grant. The GitHub job serializes installation
writes across both workflows. The portal continues to place production only.
A CI repository retains its placement authority after marketplace enrollment.
[Portal launch workflow](../workflows.md#2-create-and-prepare-a-private-workspace) · [Spoke journal](../../packages/workspaces/src/ci-spoke-operation.ts)

## Runtime role audit

The shared API executable and Astro application use the same [gateway profile
loader](../../packages/kernel/src/gateway-profile-node.ts). Each process selects
`hub` or `spoke` from `PLATFOLIO_DEPLOY_PROFILE`, the same value used to provision
its infrastructure. The loader translates `spoke` to `private` at the existing
machine-ingress contract boundary. The bundle supplies marketplace eligibility. Hosting placement,
environment and release pin are separate deployment inputs.

### Plugin bundles

[DeepSeek Harness’s base bundle](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/bundle/base/cordis.patch.yml)
and [web bundle](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/bundle/web-app/cordis.patch.yml)
use stable entry IDs to compose plugins and apply patches. Platfolio uses the
same base-and-patch pattern with a typed list of source-registered capabilities.
Both gateways load the same files.

| Bundle | Capabilities |
| --- | --- |
| [Base](../../packages/kernel/profiles/cordis.yml) | Accounts and notifications |
| [Hub patch](../../packages/kernel/profiles/hub/cordis.patch.yml) | Public marketplace, workspace launch, public team profile links, adding account email addresses and support intake |
| [Spoke patch](../../packages/kernel/profiles/spoke/cordis.patch.yml) | Local apps and connections, guided setup, marketplace enrollment, domain sign-in, federation, recovery and support publishing |

Each base entry has an `id` and `name`. A patch can `insert` entries or address
an existing `id` to replace its `name` or set `disabled`. Unknown names and
patch targets, duplicate IDs and duplicate active capabilities fail startup.
Add a capability through the [typed profile](../../packages/kernel/src/gateway-profile.ts)
and its gateway binding. Then select it in the appropriate patch. Validate
both shipped profiles after a roster change.

### Gateway responsibilities

| Boundary | Responsibility |
| --- | --- |
| [Cordis kernel](../../packages/kernel/src/gateway-profile-service.ts) | Provides the resolved `gatewayProfile` service to extensions. |
| [Product gateway](../../apps/api/src/product.ts) | Binds providers and features from the profile and registers eligible REST endpoints and MCP tools. The OpenAPI and MCP contracts still govern availability. Each operation checks its own authentication, installation, team and resource scope. |
| [Astro gateway](../../apps/web/src/server/gateway.ts) | Supplies route eligibility, startup handoffs, navigation and page presentation to middleware and page locals. Pages consume capabilities and presentation from the gateway. Team membership, owner permissions and setup progress still govern what each visitor can do. |
| [Machine ingress](../../apps/control-plane/src/routes.ts) and [Keycloak provider](../../apps/identity/providers/src/HubSignInResource.java) | Validate the receiving installation and realm at their respective trust boundaries. Keycloak’s separately deployed login theme reads its installation configuration for sign-in copy and registration affordances. Hub discovery validates the role and origin returned by the remote installation. |
| [Installation deployment](../../packages/workspaces/src/installation-plan.ts) | Uses the installation profile for provisioning. The rendering and placement adapters bind service inventory, targets and credentials before a write. |

The existing Sitemap, OpenAPI, MCP and screen contracts continue to define
what each installation exposes. Use the [design index](../history.md#independently-deployed-spoke-marketplace-pairing)
for the owner setup and marketplace handoffs.
