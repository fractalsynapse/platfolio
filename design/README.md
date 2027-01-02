# Platfolio product design guide

This guide defines the visual language and interaction rules for the redesigned hosting experience. The mockup index records the public and signed-in design baselines and the later workflow examples. The new interfaces build on the existing control-plane capabilities. [Public mockup baseline](mockups/README.md#public-design-baseline)

Platfolio should feel familiar to someone who has opened a repository, joined a team, or followed a deployment in GitHub or GitLab. The app and its environment anchor the experience. The first screen of any operational page should identify the owner, the active environment, and the next available action.

## Interactive review

Run `pnpm run design` from the repository root and open the [viewer](http://127.0.0.1:4328/viewer).
The [readable index](http://127.0.0.1:4328/reference) is generated from [index.yaml](index.yaml).
Search by a route ID, HTTP operation, MCP tool, screen or workflow. Choose **Workspace home** to try
[workflow 1.4](workflows.md#create-join-and-switch-teams). Create a team, change its settings and search for its new name.
Try **Feedback**, switch to the simulated Chat tab, then return to the same draft.

Only the [initial gateway](http://127.0.0.1:4328/viewer) opens with the controls visible.
Use **Expand** to choose a screen, change theme or set the preview width. Browser width is fluid.
Desktop, Tablet and Mobile use 1440, 768 and 360 CSS pixels. Narrower windows scale the preview
to fit while keeping its layout and form edits. A tablet preview renders the same document as the other sizes. The viewer remembers theme and viewport in host-only cookies scoped to `/viewer` for one year. The mobile preset retains the `compact` bookmark key.
Each directly selected fixture gets an independent world. Navigation within that world preserves linked edits.
Reopening its starting screen restores that world in the same browser tab. Open the viewer in a fresh independent tab for a clean session.
Sessions expire after an hour of inactivity or a design server restart. Use synthetic input only.

### Catalog coverage

Every screen belongs to a workflow, including studies once listed under Additional references.
Every workflow entry and route opens an HTML preview or an explicit local handoff.
The viewer no longer draws screen images. The readable index links directly to the
archived originals, including [standalone captures of composed screens](reference/composed/).
A workflow’s ordered screens link to pages, handoffs, expected outcomes and recovery steps.
The page records the layout family and the paths of applicable Astro views under
`apps/web/src/pages`. A view path identifies production source, not preview readiness.
The sitemap owns the access policy and scope. Each state has its own required evidence
in addition to the page acceptance criterion. Both describe what a reviewer should check. A passing
catalog check establishes these links, not visual acceptance or successful interaction.
The standalone historic previews also identify their owning page.

The `comparisons` section records 87 groups of previously matching screens. For example,
the two seller orders share a page, but their receipts must identify different orders.
The original and surviving proposal links intentionally reach the same proposal. Keep such
bookmarks in one state list. Put states that need to look different in separate lists.
Run `pnpm run design:check` for a linked review list in `test-results/design/comparisons.md`.
The comparison checks cover visible content and controls. Compare layout, copy and states against
the linked evidence before marking a design reviewed.

### How to change a screen

1. Look up its permanent ID and workflow in [index.yaml](index.yaml). Check the [sitemap](sitemap.yaml),
   [HTTP operations](openapi.yaml), [agent tools](mcp.yaml) and linked [historical references](mockups/README.md).
2. Edit the component, layout, style or copy in `packages/ui/src`. Both sites consume that source.
   Use the browser preview to check live edits. Keep the viewing controls separate in `design/viewer`.
3. For a new state, register its scenario under `design/fixtures/scenarios`. Build related records
   in the fixture world. Implement local reads and writes by operation ID and exercise the SDK in
   `design/nav/test`. Add a page to the design route allowlist only after checking its server dependencies.
4. Add its screen definition and ordered workflow membership to the YAML catalog. Keep old IDs
   as aliases. Add the first blocker, recovery and expected result. Mark proposals as drafts.
   For a redirect such as sign-in, set the page’s `handoff` to the visible destination screen.
   The coverage report lists direct screens and handoffs under `byPage`. Open a route with
   [the sign-in example](http://127.0.0.1:4328/viewer#reviewed-route/sign-in) or substitute its sitemap ID.
5. Follow the [verification procedure](../docs/MAINTAINING.md#review-an-interface-change).
   A direct screen visit checks rendering. A replay proves the recorded interactions. Separate both from platform acceptance.

### Migration status and discrepancies

The migration review covers 185 former draft states. Each `visualReview` in [index.yaml](index.yaml)
identifies its evidence and the design choice. The [readable index](http://127.0.0.1:4328/reference)
shows those findings next to the original links. The comparison used desktop light renders for
visual inspection. Browser replay checks responsive behavior separately. Of the 185 states, 112
had standalone originals and 47 had preserved composite captures. The remaining 26 had no
dedicated image. Those reviews used workflow requirements, related fleet prototypes or the
pinned identity templates. No new baseline was substituted for a missing original.

Mark a new state `draft` until reviewed. Set `proposed: true` for proposed behavior even after
visual review. Keep archive status, local interaction evidence and live acceptance separate.
Use `pnpm run mockups:verify` to check the [archive](mockups/assets/mockup-viewer/audit.md).

The shared invitation form names a saved app and environment when available. The existing
acceptance and authorization checks still decide the destination. The contributor directory
shows the selected project, tiered teams, profile links and recognition rules. Project choices
are limited to known projects. Invoices use current $25 grants of 50 credits instead of the
archived $2 for 20. On wide screens the current balance appears beside the receipt.
Invoice history remains a proposed local preview.

In [workflow 4.6](workflows.md#manage-people-and-account-settings), change the primary address in **Emails**.
Use the account menu to check **Password** and **Notification preferences** in the same session.
The offline sign-in handoff uses example values. No mail is sent. A relay outage shows delivery guidance. A verified address can show confirmation when the
returned address record matches the verification link.
In [workflow 4.2](workflows.md#inspect-or-retry-a-build-or-deployment), open
[staging work needing attention](http://127.0.0.1:4328/viewer#reviewed/dashboard-teams-product-engineering-deployments-staging-needs-attention-3ca4b383).
Open the Workbench blocker and use **Deployments** in the breadcrumb to return with both filters.
Use **View deployment activity** to inspect verification events. Select **Approvals** to see who authorized a change. The historical Activity table combined both event types.
For a verified acquired update, open [Field Notes on Staging](http://127.0.0.1:4328/viewer#reviewed/dashboard-teams-product-engineering-apps-field-notes-environments-staging-configuration-applied-plan-4eb21110).
Set the optional **EXCHANGE_SECRET** for the web service using a synthetic value. Saving verifies
presence only. Choose **Review apply** and confirm that the restart keeps release 0.2.2.
The fixture discards the entered value and records only whether the input is set.
The **Team Apps shows the latest work per environment** and **Checkout paused** previews test proposed
presentation. Production keeps its current list and release actions. Choose a private workspace from the
Workbench or Starter Web release and the selection follows you to the local team chooser. Release details include a release selector.
Paused checkout shows the simulated offer terms without purchase or deployment controls.
The proposed Apps table uses real deployment states for each environment. The ordinary list
keeps environment counts when deployment data is absent. The shared deployment list includes older revisions and uses abbreviated release
digests. A failed Studio Web upload and its retry are separate selectable scenarios. A successful
retry leaves the running image unchanged until the deployment is applied.
In owner setup, use the prefilled example relay password. Start at **Prepare secret storage** to
download the matching example owner key before the recovery file. Both files are local stand-ins.
The offline client rejects other files and skips real mail delivery and vault operations.
The server fleet and feedback settings use the real page adapters with local registrations,
certificate policy, access offers, approved origins and drafts. Registration review places approval and
rejection on one page. The offline owner setup uses a read-only example password. Installer downloads,
provider calls and publication stay outside this simulation.
For rollback, open [the previous production deployment](http://127.0.0.1:4328/viewer#reviewed/dashboard-teams-product-engineering-apps-field-notes-paid-environments-production-deployments-field-notes-021-rollback-cf2d0a40).
Expand **Deployment options** and choose **Review image rollback**. The schema mismatch scenario
blocks approval. Under Workbench staging, create a checkpoint from **Lifecycle** and inspect its
verification before reviewing a restore. The local progress states simulate provider checks.
The [Starlight article](http://127.0.0.1:4328/viewer#reviewed/docs-launch-private-platfolio-15509668)
uses the same permissions guidance, owner handoff, navigation and hosting charge notice in both
applications. Keep the explicit Search button on the documentation landing for keyboard users.

The Starter Web production bookmark shows the verified domain, DNS records and active address.
Provider verification alone cannot establish an installed integration. Show the actual evidence
and keep installed connections in the team inventory. Feedback uses the current inline DNS records
in place of a blocking modal so keyboard users can move between the host and the dock.
The Starter Web example uses a local host with no operator navigation. An unapproved origin
shows recovery guidance and hides the form.

The identity examples use offline HTML from the pinned Keycloak theme. Regenerate with
`sh design/fixtures/identity/render.sh` using a local copy of the pinned image and a JDK.
The design server blocks typing and handles submissions locally without sending credentials.
Use `pnpm run ui:parity --workflow 1.3` to compare the offline examples with independently
rendered challenges. See [UI parity](../docs/MAINTAINING.md#investigate-ui-parity) for prerequisites.
The local session keeps HTTP and MCP audit records separately at its `trace` path. For a simulated tool call,
POST JSON with `name` and `arguments` to the sibling `mcp` path in that session.
Product read tools use the path and query bindings declared in [mcp.yaml](mcp.yaml) and the
same fixture handlers as the web SDK. Worker tools stay outside the reviewer session. Only the
reviewed Studio Web change supports simulated agent execution, retry and cancellation. The
user approves it in the web form. Unsupported actions return a local diagnostic.

For a queued change, try **Review exact-image production promotion**. The production page polls
the local operation, advancing from queued to applying, verifying and succeeded. Cancel before
apply or open the uncertain scenario to exercise reconciliation. An ordinary refresh preserves the record.
Use **3.5** to inspect the TreeSeed or TreeDX releases, configure a prepared app and
review deployment using the platform pages. The public release and private installation
are separate fixture contexts. Choose **App and target** in the installation to begin
a deployment, then select workspace services and optionally invite a first administrator.
Approval and verification update the simulated operation and app access records.
The mail relay, provider actions and recovery are simulated. Check the selected recipient
before requesting a recovery email. Proposed scenarios remain labelled in the viewer.
In App access, inviting a user records a pending grant for one app environment. A separate
Workbench invitation scenario lets the reviewer register, verify their example address and
explicitly accept the role. An existing account without an invitation remains outside the
app. External sign-in, provider authorization, payment and deployment outcomes are local
simulations. A fixture preview grants no live access.

The HTTP and MCP cross-references include operations performed by workers and providers.
They describe which interfaces participate in each workflow. The viewer simulates the
subset exercised by the UI. An unhandled operation produces a local diagnostic.
The [old Markdown index](history.md) preserves the historical renderer inputs. Keep reviewed originals,
sliced references and composed scenes available until replacement journeys and captures have passed review.

## Evidence from GitHub and GitLab

On December 3, 2026, I inspected the visible desktop interfaces and navigation landmarks for a project, its build history, a group or organization, and a personal profile on each service. GitHub showed its signed-in shell around public content. GitLab showed its signed-out shell around public content. The study records the observed UI and separately draws from the products' published interaction and styling guidelines. These are comparative observations. The mockup review will test the resulting choices with Platfolio users.

| Surface | Observed in GitHub | Observed in GitLab | Platfolio decision |
| --- | --- | --- | --- |
| Project shell | `primer/react` puts owner and repository in the global header. A local row takes users to Code, Issues, Pull requests, or Actions. The file list is central, with a quieter About pane alongside it. | `gitlab-ui` puts project context and grouped work in a persistent left sidebar. The content surface has a breadcrumb and title. It announces the sampled project's archived, read-only state before the file list. | Use a stable global header, a short workspace sidebar, and one row of tabs on an app detail page. Put the selected environment in the app header so it stays legible when either auxiliary pane is absent. Show lifecycle constraints before the controls they affect. [GitHub project](https://github.com/primer/react) · [GitLab project](https://gitlab.com/gitlab-org/gitlab-ui) |
| Repeated work | Actions opens inside the same repository, with a left workflow filter and a list of runs in the content area. The global search and local navigation stay distinct. | Pipelines stays under project navigation. Its table puts status, pipeline reference, commit, and stage summary next to each other. The sampled project also surfaced Pipelines among pinned entries. | Give teams one Deployments history. A row explains status and target at a glance. Its detail page carries a step timeline and links to the exact upstream run. Keep the top-level nav short even when an app has many workflows. [GitHub Actions](https://github.com/primer/react/actions) · [GitLab Pipelines](https://gitlab.com/gitlab-org/gitlab-ui/-/pipelines) |
| Organization and group | Primer's organization puts identity and selected work on Overview, with Repositories and People as dedicated views. A public overview and membership tasks have different purposes. | GitLab.org shows a namespace overview with projects and subgroups, share-related views, and Members reachable within the group. | Use a public team profile as the publisher's storefront and an authenticated team workspace as the home for members, hosting, connections, and audit history. Keep public team identity recognizable across both. [GitHub organization](https://github.com/primer) · [GitLab group](https://gitlab.com/gitlab-org) |
| Person | The profile anchors on a name, handle, avatar, and bio. Featured work and contribution history sit in the content area. The avatar menu is a separate entry point to account settings. | The profile gives name and handle a visible header. Contextual navigation gives Activity, Groups, and project views durable destinations. The published account guide treats emails and identity settings as separate destinations. | Show a person's chosen identity and published work on their public profile. Put sign-in methods, verified emails, and preferences inside Account. Make the profile preview show what an anonymous visitor can actually see. [GitHub profile](https://github.com/gaearon) · [GitLab profile](https://gitlab.com/stanhu) · [GitLab account guide](https://docs.gitlab.com/user/profile/) |
| Visual hierarchy | Primer separates canvas, header, content, and supporting panes. In the observed dark repository, the actions that mattered had stronger contrast than metadata and the thin borders defined the rows. | Pajamas documents a neutral canvas and layered panels, an 8 px rhythm, semantic color roles, and sparse type weights. The observed dark project used a quieter outer shell and raised content panels. | Use cool-neutral surfaces, restrained borders, one blue action family, and readable lists. Typography and spacing carry the hierarchy. Reserve saturated status color for the state it describes. [Primer layout](https://primer.github.io/design/foundations/layout/) · [Pajamas layout](https://design.gitlab.com/product-foundations/layout/) · [Pajamas spacing](https://design.gitlab.com/product-foundations/spacing/) |
| Component composition | Primer distinguishes URL-backed local navigation, page headings, actions, contextual menus, and content layouts. Its tab guidance moves overflow into a menu and keeps tabs in the context they change. | Pajamas documents a stable sidebar frame with groups suited to the current area, plus patterns for filtering, progressive disclosure, and feedback. | Compose a limited family of shells and content patterns. One region owns each action or destination. Place secondary and infrequent actions in context and keep the next step visible on the page. [Primer components](https://primer.github.io/design/components/) · [Primer local navigation](https://primer.github.io/design/components/underline-nav/) · [Pajamas patterns](https://design.gitlab.com/patterns/) · [GitLab navigation tutorial](https://docs.gitlab.com/tutorials/left_sidebar/) |

In both samples, one visible project-level action opened build history and kept the project identity in view. GitHub reached it from a fixed repository tab. GitLab reached it through the project's pinned sidebar entry and also places it under Build in the documented hierarchy. These patterns give repeat operators a short path and new users a predictable home. In Platfolio, Deployments belongs in the workspace sidebar and the app context links to the scoped view of that same history. [GitHub Actions](https://github.com/primer/react/actions) · [GitLab pipeline navigation](https://docs.gitlab.com/ci/pipelines/#view-pipelines)

The platform-specific design choices are the explicit environment selector, the difference between an app and a catalog release, the preview of a deployment plan, and the evidence that an app is healthy. Keep the Platfolio wordmark, type, palette, icon family, and layout details recognizable on their own. Use vendor marks only to identify real integrations.

## Visual language

### Surfaces, color, and contrast

The application uses an ink-on-slate palette with a blue primary action. Light mode has a pale canvas and white working surface. Dark mode gives the canvas a deep slate and moves the working surface one step lighter. Borders divide dense information. Elevation is reserved for floating menus, sheets, and other overlapping surfaces. Public marketplace covers and the Platfolio mark supply artwork at places where a person is choosing an app or publisher. Use a quieter treatment in the workspace.

The colors below are original proposed role values. Mockups use these roles in both themes from the start. Implementation maps them into shared CSS custom properties after review. Use the OS theme on first visit and honor an explicit **System**, **Light**, or **Dark** preference. Pair foreground and background by role. [Primer color](https://primer.github.io/design/foundations/color/) · [Pajamas color](https://design.gitlab.com/product-foundations/color/)

![Light and dark Platfolio palette swatches showing text, links, primary actions, selected and focused controls, and four labeled status colors. The table below gives the exact values.](palette.png)

| Color role | Light | Dark | Placement |
| --- | --- | --- | --- |
| Canvas | `#F4F6FB` | `#101825` | Background beyond the working surface |
| Surface | `#FFFFFF` | `#172233` | Primary pane, forms, lists |
| Subtle surface | `#EDF1F8` | `#1E2B40` | Toolbar, low-emphasis context, hover grouping |
| Raised surface | `#FFFFFF` | `#233249` | Popover, menu, dialog |
| Text | `#18243A` | `#EFF4FF` | Headings, primary text, values |
| Secondary text | `#4E5D75` | `#AFBBD0` | Supporting copy, row metadata, timestamps |
| Divider | `#D8E0ED` | `#34445D` | Decorative separation between visually grouped items |
| Control border | `#7D899F` | `#7588A4` | An interactive boundary that must be discernible |
| Primary action / hover | `#234D9A` / `#1A3C7B` | `#9BBBFF` / `#B1C9FF` | The recommended action in a page or form |
| On primary | `#FFFFFF` | `#102349` | Primary button label and icon |
| Link | `#1B4A91` | `#AAC7FF` | Inline links and selected-state text |
| Focus | `#265BB4` | `#AAC7FF` | Outer focus ring offset from the control |
| Selected surface | `#E6EEFC` | `#243956` | Current sidebar item or selected row |
| Success text / surface | `#176342` / `#E4F4EB` | `#94DAB6` / `#16372E` | Verified healthy or completed |
| Attention text / surface | `#72430E` / `#FFF1D8` | `#F8CB85` / `#402C20` | Waiting for an operator, degraded, or needs review |
| Failure text / surface | `#932B41` / `#FBE9EE` | `#FFA9B6` / `#482A36` | Failed, denied inside an authorized scope, or destructive |
| Information text / surface | `#284D83` / `#E6F0FD` | `#B1CEFF` / `#203958` | Preparing, queued, or a contextual notice |

On the proposed flat colors, primary action text measures **8.08:1 light / 8.06:1 dark**, secondary text on the main surface **6.67:1 / 8.26:1**, and the lowest of the four colored status pairs **6.36:1 / 6.99:1**. The control border on the subtle surface measures **3.12:1 / 3.94:1**. Recheck rendered hover, focus, disabled, error, and overlay states as components are built. The contrast target is at least 4.5:1 for normal text and 3:1 for relevant graphical controls and large text. Use text, an icon, or a visible marker along with color. A green check and the label **Healthy** describe health. **Production** is a scope label with its own outline, including when healthy. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

### Installing with saved workspace access

Use the reviewed Marketplace overview, changelog, and exact release layouts. The overview
explains what the project does, its setup, and where to get support. Release detail shows
what changed, what the release requires, and how to deploy it. Keep verification details
behind a disclosure. Keep the listing and release visible in the deployment breadcrumbs and
reuse the selected-release summary beside the configuration form.

Split installation into **App and target** and **Workspace services**, then go to
**Review deployment**. Use the readiness check from the release recipe or Compose and
show its result during deployment verification.
Show **Production** by default. Starter templates use **Staging** and **Production**.
Other releases can offer **Staging** in addition to **Production**. Hosting adapters map
these fixed names to provider environments. Show enabled, compatible bindings inline by
deployment or repository name for each declared requirement. Team sign-in selects the spoke
Keycloak or a deployed Shared Identity service. A GitHub repository requirement uses the
workspace’s GitHub integration. TreeSeed book storage uses the release’s TreeDX requirement.
Put setup, repair, and required provider consent beside the affected choice. Show who gets
an invitation, which sign-in service registers the app, what repository access is created,
and where the spoke holds the generated credential. Provision the app’s own bundled resources
and resolve their inputs from the release. The setup form focuses on the owner’s decisions.
In review, return to the corresponding form for an edit and recheck scope and pins before approval.

App access shows app-environment grants beside verified sign-in. Account recovery and app grant
removal show their different scopes before the owner acts. Dependencies shows credential scope,
verification, and rotation state. Keep credential values out of the page.
[Workflow](workflows.md#install-a-platform-with-saved-workspace-access) ·
[Marketplace and starter mockups](mockups/README.md#marketplace-and-starter-templates) ·
[Mockup regions](mockups/README.md#install-with-saved-workspace-access-draft) · [Open the walkthrough](mockups/viewer.html#reviewed-workflow/35-install-a-platform-with-saved-workspace-access)

### Typography, shape, and spacing

- Use **Instrument Sans** or the system sans fallback for interface text, and **IBM Plex Mono** or the system mono fallback for DNS values, revision hashes, and code. Include licensed fonts locally when implementing them so the interface works without a font service. Use tabular numerals for aligned metrics, durations, and timestamps. Use sentence case.
- Use 14/20 for default labels and interface text, 15/24 for reading and help, and 13/18 for secondary metadata. Use 24/32 at compact widths and 28/36 when there is space for the page title. Section titles use 18/24. Card titles and row titles use 14/20 or 16/24 with medium weight. The numbers describe font size/line height at a 16 px root. Implement text sizes in relative units. Weight 400 for body, 500 for actionable labels, and 600 for headings.
- Use space tokens of 4, 8, 12, 16, 24, 32, and 48 px. Keep a label near its field, related controls 8–12 px apart, and separate sections by 24–32 px. Use 12 px page gutters in compact containers, 24 px by default, and 32 px where the working surface can spare the space. Limit long reading to roughly 68 characters per line. Data views can use the full working surface.
- Standard controls are 36 px high at pointer density with room for a 44 px touch target at comfortable density. On compact screens keep the underlying control reachable at that larger target. Reviewed list rows start at 44 px and grow with wrapped text or error detail. Use 6 px corner radii on controls and 10 px on panels. Chips use a shallow radius and clear text. The circle is reserved for personal avatars and small status icons. Team avatars and catalog icons use rounded squares.
- Use the four-color ring as the hamburger’s base and the favicon. Render the compact wordmark text in black in light mode and white in dark mode, including on Keycloak pages. Make the wordmark link to the appropriate home. Use one stroke-icon family, 16 px in controls and 20 px for standalone actions. Label icon-only actions for assistive technology and provide tooltips on focus as well as on hover. Icons supplement action labels on consequential controls. [Primer typography](https://primer.github.io/design/foundations/typography/) · [Pajamas type fundamentals](https://design.gitlab.com/product-foundations/type-fundamentals/)

## Navigation and page anatomy

Use the same layout vocabulary for the hub and each private spoke. The wide hub header identifies the installation with **Hub** beside the wordmark. Page headings provide the installation and team context for the current task.

```text
Global header       Menu · Platfolio wordmark · Hub (hub only) · Team selector
                    Search                     Notifications · Feedback · Account

                    Content header             Optional evidence pane
                    Breadcrumb · App title     Source revision · Provider links
                    Environment · Next action   Verification time · Dependencies
                    App tabs
                    Content and activity
```

| Region | Placement and behavior |
| --- | --- |
| Global header | A single 56 px row where it fits. From the leading edge, menu, wordmark, optional Hub label, then team selector. Search has a labeled button at compact widths and an input affordance when there is room. Notifications, the feedback icon, and Account sit at the trailing edge. Keep the anonymous **Sign in** entry in the header. Help and documentation live in the menu. |
| Global menu | Lists Home, accessible workspaces, Marketplace where available, invitations, and help. It remains the entry to global navigation from compact or wide layouts. Group choices by purpose. Show site and team destinations together. At compact widths, the menu includes **Switch team**. Both switchers preserve the selected section when the destination team supports it. |
| Account menu | Put personal settings, installation administration, and sign-out under the avatar. Show administrative links when the current operator has access. The launcher, a destination, an outside click, and Escape close their menu. |
| Content header | Display the parent path, the primary title, active environment when relevant, and one recommended action. Place view-level status next to the title. Order a contextual breadcrumb as team, app, and destination. Use real links for ancestors. |
| App views | Use one line of local links such as **Overview**, **Deployments**, **Configuration**, **Domains**, and **Lifecycle**. Show **Dependencies** when an app exposes or consumes bindings. These are URL-backed pages. The selected environment has its own explicit route and stays in the URL on each relevant view. A worker with no public endpoint can omit Domains. |
| Evidence pane | Optional aside for provenance, observations, dependencies, and related documents. Aim for 248–288 px. At smaller container widths it becomes an inline section after the primary evidence or a labeled disclosure. |

Use a short row of app links plus **More** when the links overflow. The current page remains visible by label. The site and team menu uses the same destinations at wide and compact widths. On a narrow view, opening a record from a list replaces the list with a detail page and preserves filters and return position. Keep search, launch progress, and the current environment available at every supported width. Use the existing container-driven layouts from the [UI architecture rules](../docs/ui-architecture.md).

**Search and scope.** `/` opens **Search or go to** when focus is outside an editable element. Give the search dialog a scope selector for the current team, all accessible teams in this installation, or the hub marketplace. Group results by apps, deployments, teams, documentation, and catalog listings as available. Show result type and scope on every row. Selecting a result navigates to its canonical address. Permissions filter the results before rendering. Search and the global menu navigate. Actions with side effects stay on their own scoped page and go through the same review step for every client.

**Feedback.** Keep an icon-only control in the existing header with the accessible name **Feedback**. The web shell places the dock beside the site on wide screens and below it on compact screens, outside the site's modal layer. Preserve the site's layout viewport and fit or scroll it inside the available region. Keep its route, scroll, edits, dialogs and menus live in the same state. The same feedback iframe runs in Platfolio and approved hosted applications. It has its own focus, scrolling and navigation. Offer a file picker and a screenshot of the preserved site viewport. Let the reporter inspect redactions at full size, hide more content, and attach or discard the final image before sending. Show file names and status with removal and retry. [Feedback dock](history.md#feedback-dock)

## Accounts, teams, and profiles

Keep the object model stable across surfaces. A **person** signs in. A **team** is the ownership and authorization boundary. On the hub a team acts like a GitHub organization or GitLab group. It launches and connects spokes and can publish to the marketplace. On the spoke a team represents the internal people who own and operate their applications. An **app** is an installed platform in that team. A **release** is the immutable version offered in the catalog. An **environment** is the deployment target within the app. A Railway workspace is a provider resource and appears by name under Connections and deployment review. [Platfolio object model](reference/17-object-model.md) · [Hub and spoke roles](reference/18-hub-and-private-installations.md) · [GitHub organization membership](https://docs.github.com/en/account-and-profile/how-tos/organization-membership/viewing-peoples-roles-in-an-organization) · [GitLab groups](https://docs.gitlab.com/user/group/)

| Surface | Main layout | Privacy and action rules |
| --- | --- | --- |
| Public person profile | Avatar, name, handle, optional short bio and links. Use a narrow identity rail on wide screens and put the same block above the content on compact screens. Show shared follows and a dated list of public proposals, endorsements, feedback acknowledgments, and credited work when present. | Preview as a visitor. A private identity can participate in a workspace without a public profile. Email verification, private memberships, ballots, private feedback, internal activity, and application activity are account or workspace data. The profile view has a direct **Edit profile** action for its owner. |
| Account settings | Account navigation contains **Profile**, **Emails**, **Password**, **Sign-in methods**, and **Notification preferences**. Show the account and installation at the top. Use visible field labels, examples where necessary, inline outcomes, and a preview of the public profile. Show per-platform sharing controls beside the list of follows. | Distinguish display name and username from the sign-in email. Support an avatar upload or HTTPS image URL subject to storage policy. Keep sign-in autofill compatible while isolating editable Profile fields from password managers. Show verified email status persistently, allow signed-in verification links and verified addresses to become primary, and send recovery to the verified primary where enabled. New follows start private. |
| Notification preferences | Show each rule's event, scope, email frequency, and verified recipient in one row. Open **Add rule** and **Edit** in the same inline editor. Link between preferences, the inbox, and email address settings. | Scope operational events to authorized teams in the current spoke. Use public events for marketplace follows. Show delivery blockers separately from the saved rule and keep inbox updates available when email is disabled. [Notification workflow](workflows.md#follow-health-notifications-and-activity) |
| Public team profile | Team avatar, title, handle, short description, optional site, featured listings, and a link to the team's catalog. A year of daily activity dots opens the team's published events for the selected date. | The preview shows the same data as the anonymous profile. Include activity and maintainers explicitly published by the team. Private spokes, members, infrastructure, logs, and amounts are internal. The team owner can edit the public description separately from infrastructure configuration. |
| Authenticated team workspace | Team overview starts with a next action and a concise operating summary. **Members** has a name-first roster with role, invitation state where relevant, and an owner-visible role menu. **Connections** shows status and scope for each connected system. **Settings** owns display name, stable address, role policy, and lifecycle actions. | Show the logged-in person's role in context. Invite by email with explicit recipient and role. Show pending invitations, re-send or revoke, and link the recipient to accept after proving their address. A pending invitation is visibly separate from a claimed membership. Use a server-owned role model and show only permissions granted on this installation. |

Use the same team header, navigation, and page components across the hub and spokes. The wide header shows a team selector with the current team’s name and a chevron. On compact screens, **Switch team** lives in the main menu. Both controls list the teams the current account can access. Use **Fractal Synapse** for first-party walkthroughs on the hub and its **Studio Sandbox** private workspace. Workflows that exercise a different buyer, publisher, or permission scope can name a separate team.

The profile menu shows **View profile**, **Account settings**, **Your teams**, **Invitations**, **Appearance**, and **Sign out**. The account menu never edits a team setting. Profiles use a small avatar there, a 64–80 px avatar at profile entry, and 24–32 px in lists. Use a meaningful initials fallback. Provide a clear profile-link copy action when there is a public address. [GitHub profile concepts](https://docs.github.com/en/account-and-profile/concepts/personal-profile) · [GitLab account guide](https://docs.gitlab.com/user/profile/)

**Sign in and return.** Resolve whether a session exists before showing anonymous controls. A protected URL opens the direct sign-in journey when the session is missing. The identity page offers **Forgot password** and, on the hub or an explicitly public spoke, **Create an account**. An authenticated user returns to the authorized team and action they started from, including after connecting a provider or following an invitation. Expired operations show which action has to be resumed. Keep verified email state independent of browser-session expiry. For a new managed spoke, first sign-in leads to changing the temporary password and completing its SMTP setup. Local owner sign-in and recovery use the spoke's identity and SMTP. Optional linked hub sign-in is distinct from local team authorization. [Identity design](reference/05-identity.md) · [Spoke setup and identity](reference/18-hub-and-private-installations.md)

## Component patterns and state language

| Pattern | Composition and placement | Use when |
| --- | --- | --- |
| Page header | Breadcrumb or parent link, H1, optional status and short summary, a primary action, then at most two common secondary actions and **More** | Every durable workspace page starts with known scope and one place to begin |
| List and toolbar | Title or result count, search and filter controls, then rows with a name link, scope, status, and trailing actions. Provide **Clear filters** and retain the filter state in the URL where practical | Apps, members, deployments, and activity. Use a semantic table for comparison and a labeled stacked row when the container is narrow |
| Catalog card | Optional cover, name, publisher, platform kind, one-line purpose, and a single destination. Put requirements, release provenance, and compatibility in the listing detail | Choosing a reusable platform from a marketplace. Use rows when comparing many operational records |
| Status label | Icon, state text, and if relevant the source or an observation timestamp adjacent to it | State such as **Queued**, **Needs approval**, **Applying**, **Verifying**, **Healthy**, **Degraded**, **Failed**, or **Unknown** |
| Setup or change review | Ordered steps in the page. Lead with the current step and its blocker, then the proposed target, resources, and next action. Keep completed steps visible with their evidence | Long-running first install, provider authorization, deploy, update, rollback, and restore |
| Details or audit timeline | A timestamped list of requested action, actor, approval, provider work, and verified result. Show the relevant revision and a link to its source. Expand details within the record | Following an operation or explaining a failure without switching between multiple destination types |
| Form and validation | Persistent labels above fields. Help says what value is valid or where to get it. Field errors and a summary link back to the failed fields. Preserve safe inputs on a retry. A saved confirmation names the result | Account and connection settings, new apps, domains, and registration |
| Menu, sheet, or dialog | A menu is a short list of scoped actions. A sheet handles a quick task that needs surrounding context. A modal asks for a consequential decision, states the exact effect, and offers a clear cancel path | Quick tasks and confirmation. Durable multi-step flows are pages with stable URLs |
| Notice or empty state | Inline near the affected data by default. State the result or blocker, what can be recovered, and the next available action. Use a persistent banner for a problem that affects the whole active scope | Empty, no matches, access denied, unavailable dependency, stale observations, or rejected action |

Label buttons as verbs with an object, such as **Connect Railway**, **Deploy to staging**, or **Review removal**. Name what the next click will do when it grants access, moves a deployment, or changes data. Use a neutral or outlined destructive action until the confirmation step, where the final action can use a filled danger treatment. Show team, app, environment, actual provider target, data impact, and recovery consequences. A user choosing **Keep data** sees the volumes and exports that remain. A user choosing **Permanently delete** confirms the exact app or project. Link to the audit record when work is accepted. Show success only when the observed result supports it. [Primer components](https://primer.github.io/design/components/) · [Pajamas patterns](https://design.gitlab.com/patterns/)

Distinguish **No apps yet**, **No apps match**, **You don't have access**, **Still checking**, and **Couldn’t check**. In cross-team scope, use a generic unavailable state where revealing the resource would leak its existence. A confirmed empty state shows one next action or a link to an owner. A stale operating observation shows its source and last check time. **Job succeeded** says what CI observed. **Healthy** requires a provider or health observation for the named deployment. A time label can show **Checked 35 seconds ago** with an absolute time available on focus and in the record.

## Core hosting journeys

### 1. Start, join, or switch teams

The first authenticated home displays team choices, pending invitations, and **Create team**. Selecting a team takes the user to the same named entity consistently. An invitation deep link identifies the team and the invited address only after it is safe to show them. If a new account is needed, registration explains that joining still requires accepting the invitation. Once verified, return directly to the invitation. Switching team or installation updates the address, data, and permissions together. If a same-purpose destination exists in the new context, it can be offered explicitly. [GitHub organization roles](https://docs.github.com/en/account-and-profile/how-tos/organization-membership/viewing-peoples-roles-in-an-organization) · [GitLab groups](https://docs.gitlab.com/user/group/)

### 2. Launch a private spoke from the hub

An owner chooses **Launch private workspace** on the hub team’s **Overview**, names the workspace, and selects its Railway target. Private Platfolio launches as a single production deployment of the pinned installer. Keep the provider, workspace name, expected image revision, and services visible on the review page. When Railway hands control back, resume the same launch record. Show service health, exact DNS instructions, and the next owner setup step. First-sign-in credentials are revealed only through the authorized setup journey. Subsequent setup covers password change, SMTP, vault readiness, and separately authorized marketplace enrollment. Once the spoke is enrolled, link out to its own workspace. [Hub and spoke setup](reference/18-hub-and-private-installations.md)

### 3. Deploy an app from standard Docker Compose

An owner chooses a standard Compose definition or an acquired release from their private spoke. Show detected services and flag unsupported hosting requirements. Keep the app's normal Compose definition intact. Platfolio-specific domains, secret references, environment settings, and provider selection sit alongside it. The setup review shows the chosen source, exact pin, environment, and resource changes. Reuse an eligible hosting connection or guide the owner to connect one at deployment. Developers can run their app locally with the same Compose file, and Platfolio maintainers use local Compose for validation. [Compose-first hosting](reference/13-compose-first-and-execution.md) · [Platform catalog](reference/20-platform-catalog-phase-one.md)

For a Compose import, **Configure deployment** pairs the read-only source with editable **Platfolio hosting settings** by service. A port declared in Compose identifies where the container listens. The owner chooses whether that port is exposed publicly. Show how each built or supplied image resolves to a pinned artifact, how storage is provisioned, and how each required input gets a value or reference. In **Review app deployment**, show the Compose declaration, the hosting choice, and the resolved provider resource together. After deployment, the environment's **Configuration → Deployment definition** links to the applied plan and hosting settings. [Compose-to-hosting mockups](mockups/README.md#compose-and-platfolio-hosting-settings)

### 4. Diagnose, promote, and recover a deployment

The app overview starts with the selected environment, currently applied release or source revision, last verified health, and latest operation. In **Deployments**, put **environment**, **result**, **source revision**, and **time** on the row. A detail page puts the first incomplete step and a relevant action above the remaining trace. When production is selected, surface the desired and applied pins separately. Promotion reviews the verified staging digest, the current production pin, any declared migration and backup requirements, and the resulting plan. Recovery identifies the target checkpoint and stored artifact, explains who can access it, and records provider confirmation separately from app health. Preserve the current environment when copying a link or returning from GitHub or GitLab. [GitHub deployment monitoring](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) · [GitLab pipeline stages](https://docs.gitlab.com/ci/pipelines/) · [Platfolio recovery and release pins](reference/22-maintained-releases-phase-three.md)

### 5. Connect services and prove readiness

Start provider setup at the first blocked task, using Marketplace for activation and Connections for resource authorization. Show whether the task runs on the hub or in a private workspace, and return there after consent. [First-party integration journeys](reference/30-integration-journeys.md)

Show **Connections** as a list of independent provider, vault, marketplace, and identity connections. Each row says who authorized the connection, what it can access, whether it is still valid, and the next action. Begin consent from a named action and return to that action after authorization. For app domains, copy the provider's exact DNS type, name, and value. Report DNS recognition and certificate issuance separately. For secrets, show names and placement status to the appropriate team, with a write-only value field and an explicit verification step. Keep hosted provider credentials and local vault records out of search, previews, and feedback captures. [DNS design](reference/12-domains-and-dns.md) · [Shared services](reference/21-shared-services-phase-two.md)

## UI, OpenAPI, and MCP design together

Start each workflow at the interface. Define how a person or agent identifies a target, learns what will happen, approves the change where required, and verifies the result. Use the three matched contracts for destinations, typed operations, and MCP tools. They share operation IDs and reuse the existing permission checks, deployment journals, provider drivers, and release pins. [Sitemap](sitemap.yaml) · [OpenAPI](openapi.yaml) · [MCP](mcp.yaml) · [UI architecture](../docs/ui-architecture.md)

Update affected contracts with implementation and verification through the [staging review policy](sitemap.yaml#L4). Reuse the working backend and worker capabilities. [Backend architecture](reference/02-architecture.md)

## Mockup and implementation acceptance

The [page mockup index](mockups/README.md) records the approved baselines and groups the images by web and identity path. The design index links the current contracts and page states. Each reviewed state in the migration has its comparison finding in the index.

1. **Design review.** Review the palette and typography, wide and narrow shell, account and team profile anatomy, and the five hosting journeys. Build component studies after accepting the language. Include light and dark, 360 px and wide layouts, error and stale states, and a keyboard-only walkthrough. Use the same sample app, environment labels, and profile data across the studies. In the walkthrough, ask a new operator to find a failed staging deploy from the app, confirm which version production is running, and find the primary email setting from the avatar menu. Record navigation steps and points of confusion during review.
2. **Interface contract review.** Complete the role-aware sitemap, Keycloak screens, screen and component inventory, OpenAPI operation map, and product MCP tool catalog. For each operation, list actor, scope, input, response, errors, and confirmation rules. Test that a user can explain which environment will be affected before clicking apply, and that another team's URLs and tool calls reveal no private data.
3. **Local Docker Compose first.** Bring up fresh hub and spoke roles with isolated identity, storage, and test SMTP. Exercise registration or managed owner setup, team invitation, free installation, app deployment, provider or local readiness, configuration, domains where applicable, MCP equivalents, retry, and restore. Verify the commands and UI against the real local stack using test credentials.
4. **Staging on the same contract.** Rehearse first sign-in, password recovery, provider consent, pinned app deployment, a spoke dependency, and a pinned release restore. Verify authorized deep links and provider returns using the new routes. Check 360 px, wide, 200 percent zoom, screen reader navigation, keyboard focus, reduced motion, and both themes. Staging continues as the sandbox for payments.
5. **Production promotion.** Promote the tested revision with a verified rollback path. Recheck registration, private launch, and free marketplace installation on the public release. Use the [production commerce rollout](reference/24-production-commerce-rollout.md) for any later move from disabled commerce to live transactions.

## Reviewing the interactive design

Open **Review** in the viewer. The right panel becomes a bottom drawer on smaller screens. Adjust its size without changing the chosen product width. Use **Workflow** or **All** to jump to a queue or filter by status. Each workflow gets its own decision, even when several workflows use the same screen.

Hold **Ctrl** and click an element to comment without activating it. Use **Select element** for touch or keyboard selection, then focus a control and press Enter. Choose an enclosing element when the pointer lands on an icon. Escape cancels selection. **Ctrl+Enter** submits. Use **Add feedback** for a whole-screen comment. **More options** controls priority, scope and whether a comment blocks acceptance. Review the affected count before applying feedback beyond one workflow.

**Locate** and **Edit** return to the saved display. Restore a missing menu or intermediate state before reassociating. The original target stays in history. Use **Permalink** to share a saved item with someone on the same revision. Save and commit review files before changing machines.

Only confirm **Accepted** after checking the intended scenario. Choosing a shared address after navigation may require reopening the exact indexed scenario. The default decision covers both themes at desktop, tablet and mobile sizes. The confirmation shows which you opened in this session. Narrow the scope when needed. Automated parity does not grant acceptance. See the [review queue](reviews/README.md) for agent commands.

### Display time zone

The site footer defaults to the browser time zone. A reviewer or user can choose an IANA zone or UTC for this browser and origin, or return to Automatic. Render an instant as a semantic `time` with an offset-bearing `datetime` and a readable UTC fallback. Restore-point options carry the same instant separately from their submitted ID. Calendar dates, period IDs and explicitly UTC form inputs keep their contract meaning.

### Review a shared change

Open **Review → Changes**. Filter by component or intent, choose a group and compare each distinct variant. The counts include overlapping screens. Inspect both images and check the diff and node details for changes outside the component. Use **Open screen** to interact or **Request changes** to open a draft. Follow the [shared review procedure](reviews/README.md#shared-changes) for approval. Screen acceptance remains independent.
