# Platfolio wireframes

These proposed desktop and mobile layouts cover all 27 routes in the [merged sitemap](https://github.com/fractalsynapse/platfolio/blob/e372c00c61f75a289c3d879caa253f26ed88c4ed/docs/sitemap.md). The 17 MVP routes are marked in the index. Each route has two screen diagrams and a note on where the workflow goes next.

## How to read the boxes

- The outer box is the screen. Inner boxes name navigation, layout containers, and components. Labels inside a component identify the information or actions it contains.
- On desktop, a split shows the main stack beside a contextual rail. On mobile, a labeled control opens the same rail content in a sheet. A diagram marked **When opened** shows an alternate state within the same screen. Multiple sheets on one diagram are shown as separate states.
- Short forms use the page-level sheet on mobile and a dialog on desktop. Keep an equivalent action on both sizes. Long workflows and consequential action reviews use the full page.
- The workspace scope comes from the route. The same team, instance, and environment stay visible when an action is reviewed. All server-derived status includes its observation source and age. Component labels are candidates for planning.
- Navigation shows the destinations available to the person and scope. Account, Members, Activity, and dedicated deployment history appear when those routes are enabled.

See the [UI rules](../../ui-architecture.md) and [layout contract](../11-ui-components-and-page-model.md#2-layout-contract).

## Components to reuse

| Area | Reuse from the current UI | Components to draft |
| --- | --- | --- |
| Workspace navigation | `context.switcher` for scoped selection | Shared shell, breadcrumbs, and section links derived from the selected scope |
| Instance and environment status | `instance.list`, `instance.row`, `instance.state`, `instance.detail`, and `freshness.label` | Environment rows, service status rows, setup blockers, and source or revision summaries |
| Deployment evidence | The latest attestation presentation in `instance.detail` | A common Deployment result for setup, environment overview, history, and run record. Environment-scoped reads and GitHub links need contract work. |
| Lists and details | The existing instance master-detail placement | Shared list and detail layout for teams, invitations, domains, runs, and events. Keep resource-specific fields in their own components. |
| Setup and verification | The existing freshness component for observed evidence | Step checklist, blocker with next action, outcome, DNS records, and required-secret checklist |
| Forms and consequence review | The layout primitives and declarative component contracts | Form fields and validation, sheet or dialog host, and action review that names the target and its effects. Keep operation-specific fields and confirmations visible. |
| Public and guide content | Astro shell and existing content layout primitives | Public navigation, template summary, guide contents, and reference block |

Use the existing generated SDK and build-time component registry. Treat component names in these drafts as proposals. See the [OpenAPI contract](../../../apps/control-plane/openapi.yaml) and the [open UI decisions](../11-ui-components-and-page-model.md#open-decisions).

## Walk through the workflows

| Workflow | Route sequence and evidence |
| --- | --- |
| Sign in and subscribe | [Sign-in](public.md#sign-in) → [Callback](public.md#callback) → [Team selection](account.md#team-selection) → [Create team](account.md#create-team) → [Billing](team.md#billing). A deep link returns to its authorized target after sign-in. Billing eligibility is checked before activation. |
| Install and verify | [Connections](team.md#connections) → [Create instance](team.md#create-instance) → [Setup](instance.md#setup) → [Environment overview](environment.md#environment-overview). The tenant reviews the install PR in GitHub and follows the first verified run. Setup links back to the exact blocking step. |
| Operate an environment | [Environment overview](environment.md#environment-overview) → [Configuration](environment.md#configuration) or [Domains](environment.md#domains) → overview. Show secret presence separately from verified health. Show DNS, certificate, and HTTPS readiness independently. An ordinary push updates the matching environment and GitHub commit check. |
| Cancel, export, and restore | [Billing](team.md#billing) → [Lifecycle](instance.md#lifecycle) → [Compose and restore guide](public.md#compose-and-restore-guide). The owner's export link remains usable during the post-cancellation window. Compare suspension and keep-running ejection before confirmation. |
| Collaborate and inspect | [Members](team.md#members) → [My invitations](account.md#my-invitations) → [Team instances](team.md#team-instances). [Dependencies](instance.md#dependencies), [Team activity](team.md#team-activity), and [Deployment history](environment.md#deployment-history) provide dedicated views later. |

The layouts show the intended workflow. Delivery dependencies and the ten criteria remain in the [sitemap acceptance section](https://github.com/fractalsynapse/platfolio/blob/e372c00c61f75a289c3d879caa253f26ed88c4ed/docs/sitemap.md#mvp-delivery-and-acceptance).

## Route index

### [Public site and sign-in](public.md)

- [Landing](public.md#landing) · MVP
- [Template catalog](public.md#template-catalog) · Later
- [Template detail](public.md#template-detail) · Later
- [Guides](public.md#guides) · MVP
- [Compose and restore guide](public.md#compose-and-restore-guide) · MVP
- [API reference](public.md#api-reference) · Later
- [Sign-in](public.md#sign-in) · MVP
- [Callback](public.md#callback) · MVP

### [Account and team selection](account.md)

- [Team selection](account.md#team-selection) · MVP
- [Create team](account.md#create-team) · MVP
- [My invitations](account.md#my-invitations) · Later
- [Account](account.md#account) · Later

### [Team workspace](team.md)

- [Team instances](team.md#team-instances) · MVP
- [Create instance](team.md#create-instance) · MVP
- [Members](team.md#members) · Later
- [Connections](team.md#connections) · MVP
- [Team activity](team.md#team-activity) · Later
- [Billing](team.md#billing) · MVP

### [Instance workspace](instance.md)

- [Instance overview](instance.md#instance-overview) · MVP
- [Setup](instance.md#setup) · MVP
- [Dependencies](instance.md#dependencies) · Later
- [Lifecycle](instance.md#lifecycle) · MVP

### [Environment workspace](environment.md)

- [Environment overview](environment.md#environment-overview) · MVP
- [Deployment history](environment.md#deployment-history) · Later
- [Deployment record](environment.md#deployment-record) · Later
- [Configuration](environment.md#configuration) · MVP
- [Domains](environment.md#domains) · MVP
