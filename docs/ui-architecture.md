# Platfolio UI architecture

## Shared application and design views

The web gateway and the local design application render the same Astro page views and React islands. Put reusable visuals, styles, assets, text and typed inputs in `packages/ui/src`. Keep identity, permission checks, loading, submissions and redirects in the gateway. The design server supplies local request state and substitutes a typed fixture transport for the production SDK transport. Both Astro applications own a physical page tree with the same paths. Production middleware, callbacks and machine ingress stay outside the design runtime. Review changes using the [design workspace](../design/README.md#interactive-review).

Put page compositions in `packages/ui/src/views/pages`. Use typed inputs for
alternate states of a route. Only the gateway resolves which input the caller may
receive. Keep proposed actions in the fixture server and expose no production
query switch for them. Layouts receive a request-scoped presentation adapter via
`Astro.locals.presentation`. The two gateways provide their own session and
navigation context. Share the brand artwork and stylesheet from the UI package
with the identity theme when assembling the Keycloak image.

The [UI parity validator](MAINTAINING.md#investigate-ui-parity) compares physical files, exported HTTP methods, Astro source after rebasing imports, and the presentation contract of paired handlers. Data loading, authentication, links and component input values belong to adapters. Component identities, nesting, order, guards, named slots, hydration and literal markup are comparable. The dependency report follows static imports and includes conditional branches. It does not establish that a branch was rendered. Preserve the product asset root and shared styles in both builds.

Use a local `/external/` address for application-owned documents. Record the
operator URL in the screen's `gateway` field. The impact report follows both
documents. The validator compares the operator handler against the same route
and checks the separate application handoff without granting operator access.
An app-user document cannot establish visual parity with the operator dashboard.

Compare the assembled web and design gateways against separate copies of the same synthetic records. The browser audit fixes the clock, holds operation polling at entry and blocks external requests. It disables partial rasterization on both sides to avoid differences in rounded borders from reusing painted tiles. Pixel comparison remains exact. It compares the document title, accessible snapshot, visible geometry and computed styles, controls, text, resolved artwork and exact full-page pixels. It strips local origin and preview prefixes, omits hidden inputs and excludes the fixture-only Chat tab and its two-tab selector. A second comparison for differences removes only the preview initialization scripts from the design response. Keep the primary observation visible. The validator preserves rendering with equivalent inputs separately from fixture approval. For a declared browser task, reproduce the state on the ordinary web bundle without the preview initializer. Keep named fixture exceptions narrow and compare the complete documents again after isolating the exception in the preview. A matching capture says nothing about unexercised branches or live services. See [fixture review and reachability](MAINTAINING.md#investigate-ui-parity).

Compose the signed-in shell from a global header, scope, contextual sidebar, page context, content, optional aside, footer and independent application dock. Use the same ordered destinations for wide and compact navigation. Let regions wrap or collapse as their container narrows. Preserve the site document and each mounted application when selecting another dock tab. Only the design fixture registers Chat. Never give fixture code a production import path.

Documentation articles use the same Starlight custom page, catalog, search form, tokens and navigation
in both builds. Register the integration through `apps/web/docs.mjs`. Keep article content and section
links in `packages/catalog`. Both page trees use the same routes and reading components.

Keep review controls in the viewer. The selected theme and viewport persist in cookies scoped to `/viewer`.
The design server keeps each session in memory. Every file under `apps/web/src/pages`
has a regular file at the same relative path in `design/nav/src/pages`. The adapter
list in `design/nav/routes.mjs` defines which Astro handlers are safe to synchronize.
Review the production handler and run `pnpm run design:sync` after changing it.
Keep fixture bindings in the design Vite configuration and request middleware.
Supply proposed page inputs through `design/nav/src/server/projection.ts`. Keep the
viewer and simulated handoff documents under `design/nav/src/review`. Only these
auxiliary routes use Astro route injection. Keep production session callbacks outside
the design server. Maintain a local implementation of each browser endpoint or
delegate to a reviewed handler with its data transport bound to the fixture session.
The app setup and configuration pages reuse the web forms and resolve their SDK calls through the session’s fixture
transport. Provider and app-user handoffs stay in the design server. Changes to an app role affect
only the selected environment. Keep identity registration separate from invitation acceptance.
Use shared review components for proposed changes and show the resulting provider evidence
after verification. The viewer never loads the historical renderer to fill missing routes.

Workflow 3.5 opens the public marketplace, team marketplace, configuration, review and operation
handlers. The [managed fixtures](../design/fixtures/managed/) seed applications, hosting mappings,
dependencies, access grants and change records for these pages. After deployment, use the app
and environment identifiers for access, recovery and team inventory. Use the optional
`WorkspaceOutcome` region for an action receipt on a returning page. Its copy lives in the
UI package. Supply the relevant record from the gateway only while that receipt applies.

## Visual references

Use this guide to assemble new pages from patterns in the reviewed mockups. Start with the route and workflow in the [design index](../design/index.yaml). Open that page’s wide and compact references in both themes, including its normal outcome and its first actionable blocker. The [product design](../design/README.md) defines the visual rules and the [palette](../design/palette.png) shows the color roles. The [application architecture](architecture.md#astro-and-react) defines the gateway and package boundaries.

The [draft Hosting settings view](../design/history.md#proposed-recipe-inspection-and-shared-provisioning) reuses the source and settings comparison for both imported Compose and acquired recipes. Use the same read-only code viewer for each exact file and the same service group for a container, job, or managed resource. On compact layouts, keep links to all planned resources above the bounded recipe pane. Show provider credentials and secret inputs by reference or presence.

For [maintainer hosting defaults](../design/history.md#proposed-maintainer-hosting-defaults), reuse the import form, file notice, bounded recipe pane, and per-service settings. Show one source label beside each effective setting. Remove an override through the same field and show the resulting default immediately.

### Matched states

Preserve direct entry evidence for every paired route. When entry differs, replay
the intended form, disclosure, search, or dock interaction against the web
gateway. Test the ordinary web route with its authenticated SDK and the same
synthetic records first. The separate local replay build can reproduce a
screen with request-scoped presentation inputs to locate a difference. That
replay alone never proves reachability. Compare all six theme and width
combinations and retain the original observations and proposal labels.

The [HTTP contract](../design/openapi.yaml) carries optional domain data for
decision records, resource requirements, DNS verification, checkout status,
deployment activity, owner diagnostics, host enrollment, ballots and grant
management. Absence of a capability leaves its proposed view unavailable.
An active team in the session identifies a selection. The gateway checks
membership and role again. Plan and operation IDs, action and scope must agree.
No query parameter can supply the decision, set an authorization bit, or
issue a credential. Issuing a fallback API key requires an explicit owner
submission, an active API-key grant and a fresh operation authorized by the
service. Keep the returned secret out of the session and mark the response
private and uncached.

A saved result can be shown again when the session references a verified
activity record. The gateway rereads that record under the current identity
and checks the actor, installation, team, freshness and precise destination.
The viewer seeds the prior transaction as a linked fixture. Use the
[return checks](MAINTAINING.md#investigate-ui-parity) for the visible result
and separate workflow tests for the underlying operation.

## Reuse decisions

| Layer | What belongs there | Reuse decision |
| --- | --- | --- |
| Shared Astro layouts | Document landmarks and metadata, global chrome, layout slots, and server-owned scope | Choose a shell and a content layout below. Compose the same shell for hub and spoke with capabilities, navigation and presentation from [gateway page locals](../design/reference/28-installation-ci-role-audit.md#gateway-responsibilities). |
| Shared React components | Accessible controls, rows, panels, and interactive compositions with explicit inputs and events | Reuse the same pattern wherever interaction and semantics match. Use a variant or slots for content, arrangement, and emphasis. |
| Feature views | Workflow-specific content, form fields, view data, and permitted actions | Supply the domain data to shared components. A deployment plan and a refund plan share a review layout and have distinct feature fields. |
| Route modules | Route, session, scope, data loading, and page composition | Resolve the contracted location and stitch together existing components. Keep provider behavior and authorization in feature packages. |

Reuse starts with the closest reviewed screen. A state change usually calls for different data and actions in the same page. For example, an expired Railway grant replaces the active connection status and next action inside the existing task. A new layout is warranted when reading order, navigation, or focus behavior changes across a family of screens. Keep each source file within the architecture’s 500-line ceiling and split by responsibility. [Source organization](architecture.md#source-organization-and-reuse)

## Layouts

### Document shells

| Shell | Slots and behavior | References |
| --- | --- | --- |
| Public | Shared wordmark, public navigation, theme and anonymous sign-in controls, main landmark, and footer. The signed-in landing request resolves to the dashboard before paint. | [Home](../design/history.md#home) · [Help and documentation](../design/history.md#help) · [Unavailable page](../design/history.md#page-unavailable) |
| Signed-in workspace | Global header, installation and team context, optional section navigation, main content and evidence, and consistent footer. Team, account, app, and administration use one section-navigation pattern with their own destinations. Put the compact section selector below the named scope. | [Dashboard](../design/history.md#workspace) · [Team overview](../design/history.md#team) · [Account](../design/history.md#account) · [Administration](../design/history.md#installation-admin) |
| Identity | Keycloak-owned sign-in, registration, verification, reset, result, and recovery views share a Keycloak form layout, wordmark, and theme roles. Pair the narrow form with a contextual panel where there is room. On compact screens put form and recovery actions first. An app or its chosen issuer owns the app’s end-user views. | [Keycloak views](../design/history.md#sign-in-and-keycloak) · [App end-user identity](../design/history.md#app-user-identity) |
| Embedded feedback | Standalone iframe document with its own tabs, form, thread, and status. The host owns space, focus, and screenshot capture. The same embed works in Platfolio and in a deployed app. | [Feedback dock](../design/history.md#feedback-dock) · [Feedback walkthrough](../design/mockups/README.md#round-20-feedback-in-platfolio) |

### Content layouts

| Layout | Wide arrangement | Compact arrangement and use |
| --- | --- | --- |
| Marketing sections | Hero with primary action, generous sections, feature cards, screenshots or walkthrough, and final action. Use full-width bands for emphasis. | Stack heading, copy, action, and illustration in that order. Keep the same story and make images legible without sideways page scrolling. [Home](../design/history.md#home) · [Run private Platfolio](../design/history.md#run-spoke) |
| Catalog | Introduction and search, filter area, results, and ordered card grid. Contributors use centered tier headings and centered size-based grids within the content width. | Inline search and a labeled filter disclosure or sheet, selected filters and result count, then cards. Keep reading order and preserve selection on return. [Marketplace](../design/history.md#marketplace) · [Integrations](../design/history.md#integrations) · [Contributors](../design/history.md#contributors) |
| Entity detail | Identity strip with name, publisher or owner, action, and local navigation. Primary content holds the document, overview, or changelog. An aside holds facts, related links, or voting. | Place identity and primary action first. Put supplementary facts after the section they explain or in a labeled disclosure. [Platform](../design/history.md#marketplace-listing) · [Release changelog](../design/history.md#marketplace-releases) · [Integration](../design/history.md#integration) · [Profiles](../design/mockups/README.md#round-4-public-team-and-person-profiles) |
| Reading and documentation | Section navigation, readable article column, and optional contents aside. Proposal detail adds a framed Markdown document followed by progress and an adjacent ballot where space allows. | Move article navigation into a menu and contents into an **On this page** disclosure. Keep the main document ahead of progress. Place the ballot beside its relevant source or after the document in reading order. [Help article](../design/history.md#help-article) · [Proposal](../design/history.md#proposal) |
| Dashboard and overview | Page heading and prominent inbox count. Critical alerts above workspaces. Use summary sections for teams, recent app work, invitations, or deployment health. | Order by urgency and relevance, keeping alerts and scoped next actions before summaries. Use the same groups for first use, invited, and returning users. [Dashboard](../design/history.md#workspace) · [Team overview](../design/history.md#team) · [Environment overview](../design/history.md#environment) |
| Collection and record | Filter toolbar, sectioned rows or table, and linked detail. A nearby evidence pane can carry secondary details. | Use labeled stacked rows when columns would hide meaning. Keep a table for information whose relationships require columns and contain any necessary scrolling. Open the full record and restore originating filters and position on return. [Deployments](../design/history.md#team-deployments) · [Notifications](../design/history.md#notifications) · [Orders](../design/history.md#orders) |
| Settings and task form | Heading and scope, form groups or inline editor, contextual facts, and action row. Use a step indicator for sustained tasks such as launch, deployment, and owner setup. | Single-column groups in task order. Place validation beside fields and keep recovery and submission accessible. An inline edit stays with its setting. Long tasks retain a resumable page and record. [Configuration](../design/history.md#configuration) · [Owner setup](../design/history.md#owner-setup) · [Notification preferences](../design/history.md#account-notifications) |
| Change review | Scope and purpose, exact change, impact and blockers, evidence or authority aside, and one confirm action if eligible. | Place critical consequences, prior and proposed values, and authority before confirmation. Stack evidence or use a labeled disclosure for secondary details. [Review change](../design/history.md#review-plan) |
| Operation and verification | Outcome, first incomplete check, progress and evidence, operation references, and next action. Preserve the scope and source of every observation. | Show the outcome and first blocker immediately. Follow with verification steps, essential record facts, and then optional references. [Operation](../design/history.md#operation) · [Deployment evidence](../design/history.md#deployment) |
| Conversation and triage | Filtered queue links to a report with status, thread, attachments, and related issue or proposal. Keep maintainer tools in a scoped supporting section. | Open a full thread from the list, preserve filter and return path, and place reply and attachments with the relevant message. The iframe version uses the same reading order in its pane. [Support and feedback](../design/history.md#support-and-feedback) |

All layouts derive from shared stack, inline group, columns, grid, and readable text primitives. Keep landmarks and logical reading order stable. Density and column count respond to available container width, so the same view can reflow when it is inside a narrow dashboard or when Feedback opens. Keep equivalent capabilities at 360 px, then test the compact behavior using the actual container. Use CSS custom properties and semantic color roles for both themes. Treat high-information boards, tables, log or code snippets as bounded regions. [Visual language](../design/README.md#visual-language) · [WCAG reflow guidance](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

## Component patterns

### Navigation and actions

| Pattern | Contract for reuse | References |
| --- | --- | --- |
| Global header and switcher | The labeled hamburger uses the four-color ring, followed by the theme-specific wordmark. Put site and team navigation in that menu, and personal settings and installation administration under the avatar. Use a short Hub label and a team disclosure on wide screens, with team selection in the hamburger at compact widths. Keep search, inbox, feedback, and account on the trailing edge when authorized. Scope selection updates URL, data, and permissions together. | [Dashboard](../design/history.md#workspace) · [Navigation design](../design/README.md#navigation-and-page-anatomy) |
| Scope header and breadcrumb | One reusable presentation for installation, team, app, environment, and provider target. Show stable identities with human labels, and link authorized ancestors. Environment and role are distinct from outcome. | [Team overview](../design/history.md#team) · [Environment](../design/history.md#environment) · [Review change](../design/history.md#review-plan) |
| Section navigation and local links | Use the same options in the rail, compact section selector, and overflow. URL-backed destinations use links and mark the current location. Reuse `LineIcon` for decorative icons beside visible navigation labels. Tabs within an iframe or inline panel may own local view state. | [Account](../design/history.md#account) · [App overview](../design/history.md#app) · [Feedback](../design/history.md#feedback-dock) |
| Launch a deployed workspace or app | Open runtime addresses and their first-sign-in or administrator consoles in a new tab without an opener. Keep the originating dashboard, operation, or workspace record in place. Continue setup within the tab that opened it. | [Private workspace](../design/history.md#spoke) · [Environment](../design/history.md#environment) |
| Search and filter controls | Search dialog groups scoped results and shows item type, location and selected scope. Collection filters use shared controls and a clear/reset affordance. Reflect supported filters in the URL and restore them after a linked task. | [Shared search](../design/history.md#global-search) · [Marketplace](../design/history.md#marketplace) · [Team deployments](../design/history.md#team-deployments) |
| Action group and menu | One recommended action per task or section. Use a link for navigation and a button for a mutation or local control. Overflow carries supplementary actions and preserves focus on close. Destructive actions name the exact target. | [Private workspace](../design/history.md#spoke) · [Lifecycle](../design/history.md#lifecycle) |
| Dialog, sheet, and disclosure | Dialogs handle focused decisions and one-time reveal. A confirmation dialog keeps the original setting visible, focuses Cancel, and returns focus to the opener on dismissal. The same confirmation can post through its existing review URL. Sheets keep nearby context for quick choices. Disclosures expand local facts without losing scope. Durable reviews, provider handoffs, and long tasks belong on their existing routes. | [Sign-in methods](../design/history.md#account-sign-in) · [Agent access](../design/history.md#agent-grants) · [Shared search](../design/history.md#global-search) |

### Records, cards, and evidence

| Pattern | Contract for reuse | References |
| --- | --- | --- |
| Identity block and card | Compose avatar or logo, accessible title link, kind, description, and follow-up link. Marketplace cards may show publisher artwork, or a type-specific default. Integrations use their own icon and linked maintainer. Contributor tier affects card size, with position conveying order. | [Marketplace](../design/history.md#marketplace) · [Integrations](../design/history.md#integrations) · [Contributors](../design/history.md#contributors) |
| Key-value facts and evidence pane | Reuse labeled facts for scope, exact pins, provider IDs, timestamps, retention, prices, and grants. Format identifiers consistently. Preserve full values in details or authorized copy controls and give links descriptive labels. | [App configuration](../design/history.md#configuration) · [Review change](../design/history.md#review-plan) · [Order](../design/history.md#order) |
| Record rows and table | Provide title link, scope, status, timestamp, and secondary row actions in consistent positions. Use the same content model for wide rows and compact records. Keep selection, sorting, pagination, empty results, and state announcement on the collection. | [Inbox](../design/history.md#notifications) · [Team deployments](../design/history.md#team-deployments) · [Members](../design/history.md#members) |
| Status label and notice | A compact label states the record or observation. A notice gives the consequence and recovery action. Distinguish information, verified success, attention, and failure by text and icon as well as color. Reserve persistent banners for scope-wide effects. | [Product design](../design/README.md#component-patterns-and-state-language) · [Operation](../design/history.md#operation) |
| Progress, observed checks, and history | A step indicator describes the planned sequence. A dated timeline records who did what. A verification list shows independently observed outcomes. Reuse the items with typed status, timestamp, source, and link. Incomplete state names the earliest step the user can act on. | [Release promotion](../design/mockups/README.md#promote-the-exact-digest-to-production) · [Operations](../design/history.md#operation) · [Proposal](../design/history.md#proposal) |
| Build, release, and receipt summary | Show a source revision or exact version and image digests with observation time. Use the same summary in review, deployment history, registry, order, and recovery. Distinguish desired, applied, and observed pins, and separate payment, coverage, acquisition, verification, and running state. | [Deployment evidence](../design/history.md#deployment) · [Acquired release](../design/history.md#receipt) · [Changelog](../design/history.md#marketplace-releases) |
| Markdown, changelog, and public activity | A shared safe Markdown renderer supports README, changelog, documentation, and reviewed proposal content. Team profiles show the annual activity grid and linked details. Person profiles show permitted shared follows and dated public activity rows. | [Platform](../design/history.md#marketplace-listing) · [Proposal](../design/history.md#proposal) · [Team profile](../design/history.md#team-profile) · [Person profile](../design/history.md#person-profile) |

### Forms, verification, and handoffs

| Pattern | Contract for reuse | References |
| --- | --- | --- |
| Labeled field, field group, and form actions | Share labels, help, required and invalid states, field and summary errors, pending, save outcome, and cancel. Use fieldsets for choices with a common question. Reuse inline editors for rule, variable, and display settings. Keep typed form values separate from the current observation. | [Account](../design/history.md#account) · [Notification preferences](../design/history.md#account-notifications) · [Configuration](../design/history.md#configuration) |
| Option selection and resumable task | Choice cards and radio lists show trade-offs and eligibility. A task sequence carries its target, source, and incomplete step into review and return. A provider handoff uses the same selection state for allowed reuse, consent, reconnect, wrong scope, and resumed work. | [Launch](../design/history.md#new-spoke) · [Add app](../design/history.md#app-new) · [Connections and registries](../design/mockups/README.md#round-25-connections-and-registries) |
| Copyable value and proof | Show the exact authorized value, label, destination and copy feedback. DNS shares type, name, and value rows, with DNS recognition, HTTPS issuance, and endpoint readiness as separate observations. Copy instructions also serve registry clients and the embed snippet. | [App domains](../design/history.md#app-domains) · [Spoke domains](../design/history.md#spoke-domains) · [Registry](../design/history.md#registry) |
| Credential entry, reveal, and recovery | Reuse a write-only input for supported secret placement, a one-time reveal view for approved bootstrap or scoped keys, and a recovery-material checkpoint for saving the file. Presence and verification are separate fields. Scope the action and outcome without exposing values to generic read, search, history, or feedback. | [Configuration](../design/history.md#configuration) · [Agent grants](../design/history.md#agent-grants) · [Installation recovery](../design/history.md#installation-recovery) |
| Change comparison and affected resources | Show before, after, and observed values in labeled pairs, with explicit effects on other resources and any held backup. The Compose variant shows the untouched source, per-service hosting choices, and resulting provider plan. Reuse for edits, promotions, restores, coverage, bindings, and removal. | [Compose and hosting settings](../design/mockups/README.md#compose-and-platfolio-hosting-settings) · [Review change](../design/history.md#review-plan) |
| Scope and permission review | Show actor or agent grant, allowed target, expected result, approval requirement, and expiry. Render member read view and owner controls from the same safe facts. Changes to pin, grant, or planned target need fresh evidence and the applicable review action. | [Agent-initiated redeploy](../design/mockups/README.md#review-an-mcp-initiated-redeploy) · [Members](../design/history.md#members) |
| Attachment, capture preview, and thread | Shared attachment rows show type, size, preview, removal, and retry. A redacted screenshot is reviewable before submission. Private support conversation, linked public proposal, and delivery state remain distinct in the same report. | [Screenshot and report](../design/mockups/README.md#review-the-screenshot-and-report) · [Support report](../design/history.md#support-report) |
| Ballot and allocation editor | Show selected project, budget and period, current allocation, amount to change, and remaining balance. A preview explains conversion or return and any canonical proposal target. A saved state reports the resulting allocation and counted status. | [Feedback credits and voting](../design/mockups/README.md#round-30-feedback-credits-and-proposal-voting) · [Proposal](../design/history.md#proposal) |

## Shared state behavior

| State | Placement and behavior |
| --- | --- |
| First use and verified empty | Keep the page title and scope. Explain the next useful action. A dashboard without teams and a team without apps use the same empty-state structure with different action authority. |
| No search or filter matches | Keep filters, query and count in view. Let the user clear or revise filters without losing the collection context. |
| Loading, pending, or reconciling | Keep the selected scope and known facts. Announce what is checking, when the previous value was observed, and whether an operation can be resumed. |
| Needs attention or stale | Name the first blocker, source and observed time. Link directly to recovery in the same scope. A completed step retains its evidence as the view progresses. |
| Unavailable or denied | Use the shared unavailable view for private or absent records where existence is sensitive. Where the user can see the record, name the missing permission or prerequisite and the permitted next action. |
| Critical or destructive | Put an authorized open critical alert above routine updates and keep it independent of read state. For consequential changes, disclose precise targets, dependency impact and retained data before confirming. |
| Saved, accepted, and verified | Give each state its own label. A saved draft, approved plan, provider job, health result, and verified effect each need their own factual basis. Link the durable operation and exact observed result as available. |

Mount the feedback iframe in a sibling dock region in Platfolio's existing web shell. Keep the host application mounted as its normal site layout. Scope shared modal focus trapping, background interaction locks, dismissal and keyboard handling to the host region so the dock can be operated while a site dialog is open. Adapt participating dialog surfaces that apply browser-wide modal behavior. Preserve host viewport dimensions, scroll, open layers and unsaved edits before transferring focus. Resizing the split changes the presentation of the preserved viewport. The iframe owns its own navigation, scrolling, file selection and local actions. Return focus on close. Approved hosted apps integrate the same widget and coordinate the same host behavior through their adapter. Composite open layers in the capture, keep originals local, burn in automatic and reporter-added masks, and pass only approved redacted image bytes to the reporter frame. If the adapter cannot preserve the actual rendering or mask sensitive pixels, show the file picker and keep the report draft. [Feedback design](../design/README.md#navigation-and-page-anatomy) · [Feedback walkthrough](../design/mockups/README.md#use-feedback-inside-platfolio)

## Runtime rules

1. **One route context and typed SDK.** Resolve the installation, session, route, and authorized resource scope on the server. Pass a safe serializable view model to Astro’s React islands. All product reads and actions use the shared OpenAPI-based SDK. Keep private identifiers, plan eligibility, and credentials within their authorized boundaries. [Astro islands](https://docs.astro.build/en/concepts/islands/) · [Application architecture](architecture.md#astro-and-react)
2. **Responsive by container.** Share token and layout definitions. Maintain the same task and navigation at 360 px, including when the shell reflows around an open dock. Use the same component tree and accessible meaning in both themes. [Product design](../design/README.md#visual-language)
3. **Typed messages and scoped state.** Share React context within a connected island. Use an explicit page-scoped store only when independent islands need to coordinate. Declare which signals are replayable. Commands and credential-bearing signals stay transient. Scope asynchronous results by installation, active resource, and operation so a previous view cannot overwrite a newly selected target. [Astro shared island state](https://docs.astro.build/en/recipes/sharing-state-islands/)
4. **Safe local drafts.** Allowlist non-secret draft fields per user, resource, and task. Expire them and clear on sign-out or successful submission. Durable continuation state comes from the authorized server record. [Session and continuation design](architecture.md#astro-and-react)
5. **Honest freshness.** Use one SDK mechanism for event updates or polling. Label observations with source and time. Distinguish a queued operation from a completed one and a stale observation from a current one. The same progress poller and milestone list serve first launch and workspace update. Their milestone labels and actions come from the operation, and a change in evidence refreshes the page even within the same operation state. [Shared operations](architecture.md#hono-and-the-shared-operation-boundary) · [Operation mockups](../design/history.md#operation)
6. **Build-time composition.** Register reusable components at build time. Validate any declarative page data against the registered component and its props. Keep browser code in its own TypeScript target and keep the backend target free of DOM dependencies. [Runtime layout](architecture.md#runtime-and-repository-layout)

## Mockup families and assembly

This map covers the 31 review rounds and the shared unavailable screen. The linked round holds the individual comparison states. For the exact route and operations, follow its entry in the [design index](../design/index.yaml). Folder suffixes often represent example states within the same page. Use the [locked sitemap](../design/sitemap.yaml) to determine which addresses are actual routes.

| Review set | Reusable assembly |
| --- | --- |
| [1 · Home and authentication](../design/mockups/README.md#round-1-public-home-and-anonymous-authentication) | Public shell and marketing sections for Home, with the shared identity shell for sign-in, verification and recovery. |
| [2 · Marketplace](../design/mockups/README.md#round-2-public-marketplace) | Catalog grid, filter toolbar, entity detail, readable body, and release notes with exact Deploy action. |
| [3 · Private launch and integrations](../design/mockups/README.md#round-3-private-launch-and-integrations) | Marketing sections for launch and a catalog and entity-detail pair for integrations. |
| [4 · Profiles](../design/mockups/README.md#round-4-public-team-and-person-profiles) | Identity block, linked project cards, team activity grid, and person activity rows. |
| [5 · Documentation and community](../design/mockups/README.md#round-5-documentation-and-community) | Reading layout, search and filtered collection, proposal document and ballot, and centered tier cards. |
| [Shared unavailable screen](../design/mockups/README.md#shared-public-404) | Shared unavailable state and one useful return action in the applicable shell. |
| [6 · Account](../design/mockups/README.md#round-6-personal-account-settings) | Settings rail, field and inline rule editor, verification notice, and confirmation dialog. |
| [7 · Inbox](../design/mockups/README.md#round-7-notification-inbox) | Critical and routine notification sections, record rows, filters and rules link. |
| [8 · Dashboard](../design/mockups/README.md#round-8-signed-in-dashboard) | Overview, critical alerts, inbox count, invitations, team and workspace rows, and scoped shortcuts to recently opened environments. |
| [9 · Teams](../design/mockups/README.md#round-9-signed-in-team-workspaces) | Scoped shell, settings and roster, review, grant and one-time key reveal. |
| [10 · Launch and setup](../design/mockups/README.md#round-10-private-workspace-launch-and-setup) | Resumable task, provider handoff, review and operation, DNS copy rows, credential reveal, and first-owner setup. |
| [11 · Deployment entry](../design/mockups/README.md#round-11-deploy-an-app) | Source choices, import inspection, Compose and hosting comparison, exact target review and verified outcome. |
| [12 · App and environment views](../design/mockups/README.md#round-12-app-overview-and-environments) | Scope header, local page links, health and pin summary, deployment table and evidence detail. |
| [13 · Configuration and domains](../design/mockups/README.md#round-13-environment-configuration-and-domains) | Inline forms, write-only secrets, applied definition comparison, copyable DNS and verification checklist. |
| [14 · Dependencies and lifecycle](../design/mockups/README.md#round-14-environment-dependencies-and-lifecycle) | Service selection, eligibility and access review, checkpoint list, restore and removal review, and operation evidence. |
| [15 · Publishing](../design/mockups/README.md#round-15-publish-an-app-to-the-marketplace) | Draft editor, source and release selection, public preview, publication approval and result. |
| [16 · Purchase and deploy](../design/mockups/README.md#round-16-marketplace-purchases-and-orders) | Offer and order facts, provider handoff, receipt access, and exact release deployment. |
| [17 · Seller and offers](../design/mockups/README.md#round-17-seller-and-offers) | Offer form, Connect status, sales and payout collection, refund review and settlement evidence. |
| [18 · Remaining ecommerce](../design/mockups/README.md#round-18-remaining-ecommerce-workflows) | Plan and invoice details, coverage expiry, service handoff, owner review and financial exception states. |
| [19 · Administration and recovery](../design/mockups/README.md#round-19-installation-administration-and-recovery) | Settings, SMTP and identity observations, stateful vault setup, backup policy and offline owner recovery. |
| [20 · Feedback](../design/mockups/README.md#round-20-feedback-in-platfolio) | Resizable dock, standalone iframe, redacted capture, attachments, tracker and private thread. |
| [21 · Support and proposals](../design/mockups/README.md#round-21-spoke-support-and-proposals) | Queue and report, draft editor and comparison, agent status, technical review and delivery timeline. |
| [22 · Invitations and search](../design/mockups/README.md#round-22-incoming-invitations-and-shared-search) | Scoped search dialog, invitation record and direct continuation, expired and empty states. |
| [23 · Promotion and rollback](../design/mockups/README.md#round-23-verify-promote-and-roll-back-a-release) | Digest comparison, review evidence, checkpoint blocker, verification and deployment history. |
| [24 · Private workspace lifecycle](../design/mockups/README.md#round-24-private-workspace-lifecycle) | Scoped update and removal plans, reconnect and approval, verification of operation and provider inventory. |
| [25 · Connections and registries](../design/mockups/README.md#round-25-connections-and-registries) | Connection and registry records, reuse or reconnect, key rotation, impact review and pull verification. |
| [26 · Source to running app](../design/mockups/README.md#round-26-from-source-to-a-running-app) | Repository and CI handoff, failed build to verified retry, same-pin redeploy, and inline app setting. |
| [27 · Resume and handover](../design/mockups/README.md#round-27-resume-and-hand-over-an-app) | Saved pin and retained storage, export contents and access, target and dependency verification. |
| [28 · Shared services and app identity](../design/mockups/README.md#round-28-shared-services-and-app-identity) | Scoped service publication, access request, successor and retirement reviews, plus app-owned identity handoffs. |
| [29 · Marketplace delivery](../design/mockups/README.md#round-29-marketplace-publishing-and-delivery) | Reused listing and release editor, visibility and coverage reviews, source versus OCI, upstream versus locally retained evidence. |
| [30 · Feedback credits](../design/mockups/README.md#round-30-feedback-credits-and-proposal-voting) | Inline credit editor, scoped balance detail, receipt-like conversion evidence, ballot review and merge link. |
| [31 · Agent operations](../design/mockups/README.md#round-31-agent-and-power-user-operations) | Common operation lists, human approval and result views, actor and grant evidence, and scoped return links. |

## Implementation acceptance

- Review the screen’s source workflow, route placement, actor, data, and first blocker. State which shell, layout, and components the implementation uses. Tie each new pattern to an observed need and check existing uses before adding it.
- Verify desktop and compact behavior in both themes. Exercise keyboard navigation, visible focus, meaningful control names, form errors, tab or link semantics, and focus restoration. Check narrow containers with long labels, large text, and translations. Confirm the dock keeps the original state and leaves both regions usable. [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/) · [Design acceptance](../design/README.md#mockup-and-implementation-acceptance)
- Exercise scoped navigation, normal and blocked states, resume after consent or sign-in, stale evidence, and authorized recovery. Check that API and MCP expose the same authorized outcome where both exist, with browser-only steps kept within the first-party flow. [Acceptance walkthroughs](../design/history.md#acceptance-walkthroughs)
- The review covered 705 screen states and walkthroughs, 2,792 screen images, and eight artwork assets. Thirteen Keycloak states have wide-only references, and the homepage motion study also has wide-only references. Use the shared identity layout to implement and review remaining compact recovery states. Keep visual gaps in the [mockup handoff checklist](../design/mockups/remaining.md#final-shared-state-pass).

## Design review boundaries

The mockup viewer owns inspection, highlighting, editing and review state. The product iframe keeps its fixed CSS width and existing navigation. Capture mode bypasses the inspector. The local Astro review route reads and writes versioned YAML under the design workspace. It has no production counterpart. Keep the design API outside both product page trees.

Give frequently reused controls stable `data-review-id` values, e.g. `team.create.submit`. Group related controls with `data-review-component`. In lists use `data-review-record` only for stable, non-sensitive public identifiers. Keep region names stable. Never put credentials, addresses, transient session or request IDs in these attributes. Never resolve a repeated selector by choosing the first hit. The viewer reports missing and ambiguous targets and allows explicit reassociation.

Fresh paired comparisons supply the six presentation fingerprints. The capture input signature excludes tracked review decisions and comments. Review history never authorizes a baseline update. The [review procedure](../design/reviews/README.md) describes how to check accepted combinations.

### Shared change evidence

Behavioral identity binds a named scenario to browser-observed records, control semantics, navigation and paired operation history. It excludes unrelated decoration. Full paired semantic, layout and pixel checks remain mandatory. The capture also retains tokens, named regions, component instances, record context and control states. See [shared review](../design/reviews/README.md#shared-changes).

Controlled builds reproduce the protected and proposed matrices and isolate intervening edits. A representative stands for a measured variant, with an explicit inventory of all members. The proposal binds both matrices, that inventory, the representative evidence and original action identities. Approval is an overlay on the immutable reference files, applied only when every contributing group has a matching decision. A prior screen acceptance carries forward only from the exact protected state to the exact authorized state in the same scenario.
