# Platfolio page mockups

## Public design baseline

The maintainer approved the public mockup set on December 3, 2026. It includes the homepage, anonymous Keycloak views, marketplace and releases, private launch introduction, integrations, public profiles, documentation, proposals, contributor recognition, and the shared 404. Use the route-based images below as the public design reference. Changes to the approved public design go through maintainer review. [Public design review and staging integration](https://github.com/fractalsynapse/platfolio/pull/407)

## Signed-in design baseline

The maintainer approved the reviewed account, notification inbox, dashboard, and team workspace mockups on December 4, 2026. Rounds 6–9 are the design reference for these screens, including notification rules, critical dashboard alerts, team entry and access, and the agent grant and API key flows. Changes to this baseline go through maintainer review.

The sitemap, OpenAPI, and MCP contracts remain drafts while the remaining workflows and contract gaps are reviewed. The earlier interactive preview remains available during the mockup rounds. [Product design guide](../../design.md) · [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml) · [Draft MCP](../../mcp.yaml)

## Round 9 · Signed-in team workspaces

The team pages use the dashboard’s global header and keep the installation, team, and effective role in view. The team rail becomes a **Team section** selector at narrow widths. The first destination is **Overview** and the last owner destination is **Settings**. [Design guide](../../design.md#navigation-and-page-anatomy) · [Service workflows](../../workflows.md) · [Draft sitemap](../../sitemap.yaml)

### Team entry

| Screen | Mockups |
| --- | --- |
| Create team `/dashboard/create-team` | Desktop [Light](dashboard/create-team/light.webp) · [Dark](dashboard/create-team/dark.webp)<br>Compact [Light](dashboard/create-team/compact-light.webp) · [Dark](dashboard/create-team/compact-dark.webp) |
| Review invitation `/dashboard/invitations?invitationId=…` | Desktop [Light](dashboard/invitations/review/light.webp) · [Dark](dashboard/invitations/review/dark.webp)<br>Compact [Light](dashboard/invitations/review/compact-light.webp) · [Dark](dashboard/invitations/review/compact-dark.webp) |
| New team overview | Desktop [Light](dashboard/teams/design-studio/light.webp) · [Dark](dashboard/teams/design-studio/dark.webp)<br>Compact [Light](dashboard/teams/design-studio/compact-light.webp) · [Dark](dashboard/teams/design-studio/compact-dark.webp) |

### Team home and administration

| Screen | Hub team | Private workspace team |
| --- | --- | --- |
| Overview | Desktop [Light](dashboard/teams/fractalsynapse/light.webp) · [Dark](dashboard/teams/fractalsynapse/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/light.webp) · [Dark](dashboard/teams/product-engineering/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/compact-light.webp) · [Dark](dashboard/teams/product-engineering/compact-dark.webp) |
| Members | Desktop [Light](dashboard/teams/fractalsynapse/members/light.webp) · [Dark](dashboard/teams/fractalsynapse/members/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/members/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/members/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/members/light.webp) · [Dark](dashboard/teams/product-engineering/members/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/members/compact-light.webp) · [Dark](dashboard/teams/product-engineering/members/compact-dark.webp) |
| Team invitations | Desktop [Light](dashboard/teams/fractalsynapse/members/invitations/light.webp) · [Dark](dashboard/teams/fractalsynapse/members/invitations/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/members/invitations/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/members/invitations/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/members/invitations/light.webp) · [Dark](dashboard/teams/product-engineering/members/invitations/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/members/invitations/compact-light.webp) · [Dark](dashboard/teams/product-engineering/members/invitations/compact-dark.webp) |
| Activity | Desktop [Light](dashboard/teams/fractalsynapse/activity/light.webp) · [Dark](dashboard/teams/fractalsynapse/activity/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/activity/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/activity/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/activity/light.webp) · [Dark](dashboard/teams/product-engineering/activity/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/activity/compact-light.webp) · [Dark](dashboard/teams/product-engineering/activity/compact-dark.webp) |
| Settings | Desktop [Light](dashboard/teams/fractalsynapse/settings/light.webp) · [Dark](dashboard/teams/fractalsynapse/settings/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/settings/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/settings/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/settings/light.webp) · [Dark](dashboard/teams/product-engineering/settings/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/settings/compact-light.webp) · [Dark](dashboard/teams/product-engineering/settings/compact-dark.webp) |
| Agent access | Desktop [Light](dashboard/teams/fractalsynapse/settings/agent-access/light.webp) · [Dark](dashboard/teams/fractalsynapse/settings/agent-access/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/settings/agent-access/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/settings/agent-access/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/settings/agent-access/light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/settings/agent-access/compact-light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/compact-dark.webp) |
| Connections | Desktop [Light](dashboard/teams/fractalsynapse/connections/light.webp) · [Dark](dashboard/teams/fractalsynapse/connections/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/connections/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/connections/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/connections/light.webp) · [Dark](dashboard/teams/product-engineering/connections/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/connections/compact-light.webp) · [Dark](dashboard/teams/product-engineering/connections/compact-dark.webp) |
| Railway connection | Desktop [Light](dashboard/teams/fractalsynapse/connections/railway/light.webp) · [Dark](dashboard/teams/fractalsynapse/connections/railway/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/connections/railway/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/connections/railway/compact-dark.webp) | Desktop [Light](dashboard/teams/product-engineering/connections/railway/light.webp) · [Dark](dashboard/teams/product-engineering/connections/railway/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/connections/railway/compact-light.webp) · [Dark](dashboard/teams/product-engineering/connections/railway/compact-dark.webp) |

### Permission and action states

| Screen | Mockups |
| --- | --- |
| Member’s roster | Desktop [Light](dashboard/teams/fractalsynapse/members/member/light.webp) · [Dark](dashboard/teams/fractalsynapse/members/member/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/members/member/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/members/member/compact-dark.webp) |
| Review an owner role change | Desktop [Light](dashboard/teams/fractalsynapse/members/review-role/light.webp) · [Dark](dashboard/teams/fractalsynapse/members/review-role/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/members/review-role/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/members/review-role/compact-dark.webp) |
| Expired GitHub connection | Desktop [Light](dashboard/teams/product-engineering/connections/github/light.webp) · [Dark](dashboard/teams/product-engineering/connections/github/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/connections/github/compact-light.webp) · [Dark](dashboard/teams/product-engineering/connections/github/compact-dark.webp) |
| Container registry | Desktop [Light](dashboard/teams/product-engineering/connections/registry/light.webp) · [Dark](dashboard/teams/product-engineering/connections/registry/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/connections/registry/compact-light.webp) · [Dark](dashboard/teams/product-engineering/connections/registry/compact-dark.webp) |
| Create a scoped registry key | Desktop [Light](dashboard/teams/product-engineering/connections/registry/create-key/light.webp) · [Dark](dashboard/teams/product-engineering/connections/registry/create-key/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/connections/registry/create-key/compact-light.webp) · [Dark](dashboard/teams/product-engineering/connections/registry/create-key/compact-dark.webp) |

### Agent grant flow

Open **Settings → Agent access**. Choose a registered OAuth client or name a client that uses API keys. Select its scope, allowed actions, and grant expiry, then review the exact grant. The example authorizes read-only access to Workbench staging. The active view shows copyable REST API and MCP URLs for the selected installation.

| State | Desktop | Compact |
| --- | --- | --- |
| Configure a grant | [Light](dashboard/teams/product-engineering/settings/agent-access/new-grant/light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/new-grant/dark.webp) | [Light](dashboard/teams/product-engineering/settings/agent-access/new-grant/compact-light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/new-grant/compact-dark.webp) |
| Review and approve a grant | [Light](dashboard/changes/agent-grant/light.webp) · [Dark](dashboard/changes/agent-grant/dark.webp) | [Light](dashboard/changes/agent-grant/compact-light.webp) · [Dark](dashboard/changes/agent-grant/compact-dark.webp) |
| Grant active and client connection details | [Light](dashboard/teams/product-engineering/settings/agent-access/grant-active/light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/grant-active/dark.webp) | [Light](dashboard/teams/product-engineering/settings/agent-access/grant-active/compact-light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/grant-active/compact-dark.webp) |
| Review a revocation | [Light](dashboard/changes/revoke-agent-grant/light.webp) · [Dark](dashboard/changes/revoke-agent-grant/dark.webp) | [Light](dashboard/changes/revoke-agent-grant/compact-light.webp) · [Dark](dashboard/changes/revoke-agent-grant/compact-dark.webp) |
| Create a fallback API key | [Light](dashboard/teams/product-engineering/settings/agent-access/new-api-key/light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/new-api-key/dark.webp) | [Light](dashboard/teams/product-engineering/settings/agent-access/new-api-key/compact-light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/new-api-key/compact-dark.webp) |
| Copy a newly issued API key | [Light](dashboard/teams/product-engineering/settings/agent-access/api-key-created/light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/api-key-created/dark.webp) | [Light](dashboard/teams/product-engineering/settings/agent-access/api-key-created/compact-light.webp) · [Dark](dashboard/teams/product-engineering/settings/agent-access/api-key-created/compact-dark.webp) |

OAuth is the default. An owner can issue an expiring API key against an active grant and select **REST API** or **MCP server** as its audience. Copy the key from its one-time display to the client’s secret store. MCP fallback requires a client that can configure an HTTP bearer header. Both interfaces enforce the grant’s scope and allowed actions. Revoking a key ends that credential’s access. Revoking the grant ends access for all attached keys. The example endpoints, key, and approval outcomes are fixtures. [OpenAPI draft](../../openapi.yaml) · [MCP draft](../../mcp.yaml)

### Team workspace destinations

| Hub destination | Mockups | Private workspace destination | Mockups |
| --- | --- | --- | --- |
| — | — | Apps | Desktop [Light](dashboard/teams/product-engineering/apps/light.webp) · [Dark](dashboard/teams/product-engineering/apps/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/apps/compact-light.webp) · [Dark](dashboard/teams/product-engineering/apps/compact-dark.webp) |
| Publishing | Desktop [Light](dashboard/teams/fractalsynapse/publishing/light.webp) · [Dark](dashboard/teams/fractalsynapse/publishing/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/publishing/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/publishing/compact-dark.webp) | Deployments | Desktop [Light](dashboard/teams/product-engineering/deployments/light.webp) · [Dark](dashboard/teams/product-engineering/deployments/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/deployments/compact-light.webp) · [Dark](dashboard/teams/product-engineering/deployments/compact-dark.webp) |
| Orders · sandbox | Desktop [Light](dashboard/teams/fractalsynapse/orders/light.webp) · [Dark](dashboard/teams/fractalsynapse/orders/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/orders/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/orders/compact-dark.webp) | Backups and restore points | Desktop [Light](dashboard/teams/product-engineering/backups/light.webp) · [Dark](dashboard/teams/product-engineering/backups/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/backups/compact-light.webp) · [Dark](dashboard/teams/product-engineering/backups/compact-dark.webp) |
| Development subscriptions · sandbox | Desktop [Light](dashboard/teams/fractalsynapse/development/light.webp) · [Dark](dashboard/teams/fractalsynapse/development/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/development/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/development/compact-dark.webp) | Marketplace | Desktop [Light](dashboard/teams/product-engineering/marketplace/light.webp) · [Dark](dashboard/teams/product-engineering/marketplace/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/marketplace/compact-light.webp) · [Dark](dashboard/teams/product-engineering/marketplace/compact-dark.webp) |
| Seller and offers · sandbox | Desktop [Light](dashboard/teams/fractalsynapse/seller/light.webp) · [Dark](dashboard/teams/fractalsynapse/seller/dark.webp)<br>Compact [Light](dashboard/teams/fractalsynapse/seller/compact-light.webp) · [Dark](dashboard/teams/fractalsynapse/seller/compact-dark.webp) | Acquisitions | Desktop [Light](dashboard/teams/product-engineering/marketplace/acquisitions/light.webp) · [Dark](dashboard/teams/product-engineering/marketplace/acquisitions/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/marketplace/acquisitions/compact-light.webp) · [Dark](dashboard/teams/product-engineering/marketplace/acquisitions/compact-dark.webp) |
| — | — | Publishing | Desktop [Light](dashboard/teams/product-engineering/publishing/light.webp) · [Dark](dashboard/teams/product-engineering/publishing/dark.webp)<br>Compact [Light](dashboard/teams/product-engineering/publishing/compact-light.webp) · [Dark](dashboard/teams/product-engineering/publishing/compact-dark.webp) |

### Interaction decisions

- **Create and join.** Suggest an editable team address from the name. Creation lands on the new team’s overview with its first launch and invitation actions. A verified invitation shows the named team, recipient, and offered role before acceptance.
- **Overview.** The first issue links to its exact environment or recovery operation. On the hub, **Overview** is the home for the private workspace list, launch, and recovery actions. It also shows published listings. The private workspace shows its own apps, environment health, and deployment evidence. Team-level status shows where and when it was observed.
- **Members and invitations.** A link in **Members** opens the invitation form directly. Email delivery and acceptance have separate labels. Owners review role changes and removals. The only owner is protected, and a member’s roster gives them the team’s people and roles without exposing controls they cannot use.
- **Settings and agents.** Team settings show the stable team address and edit the team’s display name and eligible public profile. Agent grants show client, scope, capabilities, and expiry. Revocation continues into the scoped change review.
- **Connections and registry.** Reauthorize the original provider scope and show the resources and workflows that depend on it. Registry keys use an explicit repository, access level, and expiry. The endpoint is for Docker or Podman.
- **Commerce.** The workspace rail displays commerce destinations when the installation and the person’s role allow them. Commerce mockups use example sandbox records.

The data and actions shown here are fixtures. App environments, individual workspace launches and records, published listing editors, and project support each have their own workflows. The draft contract review still needs display projections for environment observations, granted-resource names, and authorized summaries where the current response does not expose them directly. [Draft OpenAPI](../../openapi.yaml) · [Draft MCP](../../mcp.yaml)

## Round 8 · Signed-in dashboard

**Your workspaces** is the signed-in home at `/dashboard`. The global header matches Account and Notifications. The installation name stays visible even when the layout is compact. [Create, join, and switch teams](../../workflows.md#create-join-and-switch-teams)

| State | Desktop | Compact |
| --- | --- | --- |
| Returning to the hub | [Light](dashboard/light.webp) · [Dark](dashboard/dark.webp) | [Light](dashboard/compact-light.webp) · [Dark](dashboard/compact-dark.webp) |
| First sign-in without a team or invitation | [Light](dashboard/first-sign-in/light.webp) · [Dark](dashboard/first-sign-in/dark.webp) | [Light](dashboard/first-sign-in/compact-light.webp) · [Dark](dashboard/first-sign-in/compact-dark.webp) |
| First sign-in with a pending invitation | [Light](dashboard/invited/light.webp) · [Dark](dashboard/invited/dark.webp) | [Light](dashboard/invited/compact-light.webp) · [Dark](dashboard/invited/compact-dark.webp) |
| Returning to a private workspace | [Light](dashboard/private-workspace/light.webp) · [Dark](dashboard/private-workspace/dark.webp) | [Light](dashboard/private-workspace/compact-light.webp) · [Dark](dashboard/private-workspace/compact-dark.webp) |
| Workspace navigation open | [Light](dashboard/workspace-switcher/light.webp) · [Dark](dashboard/workspace-switcher/dark.webp) | [Light](dashboard/workspace-switcher/compact-light.webp) · [Dark](dashboard/workspace-switcher/compact-dark.webp) |

- **First sign-in.** With no invitation, **Create team** is primary. An invited user opens the exact invitation in one step and confirms membership there. Someone expecting an invitation can copy their verified account email for the team owner. Marketplace browsing is available from either state.
- **Critical notifications and Inbox.** The dashboard shows every open critical alert the person is authorized to see, above the team and workspace lists. Each red row names the scope and next action. An alert remains visible after it is read and clears when the issue resolves. The **Inbox** button counts all unread messages from the current installation, including routine updates. When there are zero critical alerts, the dashboard keeps the Inbox button and omits the alert section.
- **Returning on the hub.** **Your teams** shows memberships and roles, with the last opened team first when it is still accessible. **Private workspaces** shows each visible installation's owning team and environment. **Open workspace** goes to the installation, **Launch details** opens the hub record, and **Review launch** opens the setup record for a blocked launch. The hub examples show an incomplete rollback and a partially applied launch. A pending invite stays visible below the user's existing destinations.
- **Returning on a spoke.** The team list is local. **Recently opened** links back to the specific app environment when that destination is still authorized. The header switcher and compact menu group teams and private installations separately. A hub workspace link lands at the destination's normal sign-in and authorization boundary.

The team names, roles, invitations, workspace destinations, recent records, and critical alerts are examples. The draft dashboard contract covers session, teams, and invitations. It needs review for authorized workspace summaries, recent destinations, open critical alerts, and the installation's total unread count. Counts describe the full inbox, including entries outside the current page. Team-scoped spoke listing remains the source for managed installations. [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml)

## Round 7 · Notification inbox

The header bell opens the current installation's **Notifications** inbox. **Notification rules** opens the rules section in Account, with an **Open notification inbox** link back. [Notification workflow](../../workflows.md#follow-health-notifications-and-activity)

| Screen | Desktop | Compact |
| --- | --- | --- |
| Spoke inbox `/dashboard/notifications` | [Light](dashboard/notifications/light.webp) · [Dark](dashboard/notifications/dark.webp) | [Light](dashboard/notifications/compact-light.webp) · [Dark](dashboard/notifications/compact-dark.webp) |
| Hub inbox | [Light](dashboard/notifications/hub/light.webp) · [Dark](dashboard/notifications/hub/dark.webp) | [Light](dashboard/notifications/hub/compact-light.webp) · [Dark](dashboard/notifications/hub/compact-dark.webp) |
| Unread marketplace updates | [Light](dashboard/notifications/unread-marketplace/light.webp) · [Dark](dashboard/notifications/unread-marketplace/dark.webp) | [Light](dashboard/notifications/unread-marketplace/compact-light.webp) · [Dark](dashboard/notifications/unread-marketplace/compact-dark.webp) |
| Caught up on unread items | [Light](dashboard/notifications/caught-up/light.webp) · [Dark](dashboard/notifications/caught-up/dark.webp) | [Light](dashboard/notifications/caught-up/compact-light.webp) · [Dark](dashboard/notifications/caught-up/compact-dark.webp) |

- **Needs attention** leads with open critical alerts, once per issue. The private workspace example names Workbench, its owning team and production environment, and the latest health-check time. **Open environment** goes directly to that environment. The hub example links to the recovery or launch record for operations managed by the hub. Reading a notification leaves its open alert visible in **All**.
- **Recent updates** shows the rest in time order, including releases, failed deployments, and recoveries. Release links open the exact published version. **Unread** and **Activity** can be combined. The hub combines its own management alerts and public marketplace updates. Private app alerts stay in the private workspace.
- Opening a notification marks it read, and each row offers an explicit **Mark read** or **Mark unread** action. Browser Back from the linked record returns to the same filters. **View all notifications** gives an immediate way out of an empty unread view.

The incident, check times, deployment, and release versions are examples. The inbox mockup uses the current route. Active incident grouping, filtered paging, and hub event projection need review in the draft contracts. [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml)

## Round 6 · Personal account settings

The account menu opens **Profile**. The five account pages share a local navigation rail, folded into a labeled selector at compact widths. The name and active installation stay visible. These settings apply to the signed-in person's account on that installation, regardless of which team they were viewing. [Design guide](../../design.md#accounts-teams-and-profiles) · [Service workflows](../../workflows.md) · [Draft sitemap](../../sitemap.yaml)

| Page | Desktop | Compact |
| --- | --- | --- |
| Profile `/dashboard/account` | [Light](dashboard/account/light.webp) · [Dark](dashboard/account/dark.webp) | [Light](dashboard/account/compact-light.webp) · [Dark](dashboard/account/compact-dark.webp) |
| Emails `/dashboard/account/emails` | [Light](dashboard/account/emails/light.webp) · [Dark](dashboard/account/emails/dark.webp) | [Light](dashboard/account/emails/compact-light.webp) · [Dark](dashboard/account/emails/compact-dark.webp) |
| Password `/dashboard/account/password` | [Light](dashboard/account/password/light.webp) · [Dark](dashboard/account/password/dark.webp) | [Light](dashboard/account/password/compact-light.webp) · [Dark](dashboard/account/password/compact-dark.webp) |
| Sign-in methods `/dashboard/account/sign-in-methods` | [Light](dashboard/account/sign-in-methods/light.webp) · [Dark](dashboard/account/sign-in-methods/dark.webp) | [Light](dashboard/account/sign-in-methods/compact-light.webp) · [Dark](dashboard/account/sign-in-methods/compact-dark.webp) |
| Notification preferences `/dashboard/account/notifications` | [Light](dashboard/account/notifications/light.webp) · [Dark](dashboard/account/notifications/dark.webp) | [Light](dashboard/account/notifications/compact-light.webp) · [Dark](dashboard/account/notifications/compact-dark.webp) |

### Decisions and outcomes to review

| State | Desktop | Compact |
| --- | --- | --- |
| Return from an email verification link | [Light](dashboard/account/emails/verified/light.webp) · [Dark](dashboard/account/emails/verified/dark.webp) | [Light](dashboard/account/emails/verified/compact-light.webp) · [Dark](dashboard/account/emails/verified/compact-dark.webp) |
| Confirm a new primary email | [Light](dashboard/account/emails/confirm-primary/light.webp) · [Dark](dashboard/account/emails/confirm-primary/dark.webp) | [Light](dashboard/account/emails/confirm-primary/compact-light.webp) · [Dark](dashboard/account/emails/confirm-primary/compact-dark.webp) |
| Password reset requested | [Light](dashboard/account/password/reset-requested/light.webp) · [Dark](dashboard/account/password/reset-requested/dark.webp) | [Light](dashboard/account/password/reset-requested/compact-light.webp) · [Dark](dashboard/account/password/reset-requested/compact-dark.webp) |
| Password reset without a verified primary email | [Light](dashboard/account/password/no-verified-primary/light.webp) · [Dark](dashboard/account/password/no-verified-primary/dark.webp) | [Light](dashboard/account/password/no-verified-primary/compact-light.webp) · [Dark](dashboard/account/password/no-verified-primary/compact-dark.webp) |
| Password reset when the spoke relay is unavailable | [Light](dashboard/account/password/relay-unavailable/light.webp) · [Dark](dashboard/account/password/relay-unavailable/dark.webp) | [Light](dashboard/account/password/relay-unavailable/compact-light.webp) · [Dark](dashboard/account/password/relay-unavailable/compact-dark.webp) |
| Spoke with hub sign-in enabled, before linking | [Light](dashboard/account/sign-in-methods/spoke-unlinked/light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-unlinked/dark.webp) | [Light](dashboard/account/sign-in-methods/spoke-unlinked/compact-light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-unlinked/compact-dark.webp) |
| Spoke with a linked hub account | [Light](dashboard/account/sign-in-methods/spoke-linked/light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-linked/dark.webp) | [Light](dashboard/account/sign-in-methods/spoke-linked/compact-light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-linked/compact-dark.webp) |
| Confirm unlinking a hub account | [Light](dashboard/account/sign-in-methods/spoke-confirm-unlink/light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-confirm-unlink/dark.webp) | [Light](dashboard/account/sign-in-methods/spoke-confirm-unlink/compact-light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-confirm-unlink/compact-dark.webp) |
| Spoke with hub sign-in disabled | [Light](dashboard/account/sign-in-methods/spoke-disabled/light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-disabled/dark.webp) | [Light](dashboard/account/sign-in-methods/spoke-disabled/compact-light.webp) · [Dark](dashboard/account/sign-in-methods/spoke-disabled/compact-dark.webp) |
| Hub notification rules | [Light](dashboard/account/notifications/hub/light.webp) · [Dark](dashboard/account/notifications/hub/dark.webp) | [Light](dashboard/account/notifications/hub/compact-light.webp) · [Dark](dashboard/account/notifications/hub/compact-dark.webp) |
| Add an outage rule | [Light](dashboard/account/notifications/add-rule/light.webp) · [Dark](dashboard/account/notifications/add-rule/dark.webp) | [Light](dashboard/account/notifications/add-rule/compact-light.webp) · [Dark](dashboard/account/notifications/add-rule/compact-dark.webp) |
| Edit a release digest rule | [Light](dashboard/account/notifications/edit-follow-rule/light.webp) · [Dark](dashboard/account/notifications/edit-follow-rule/dark.webp) | [Light](dashboard/account/notifications/edit-follow-rule/compact-light.webp) · [Dark](dashboard/account/notifications/edit-follow-rule/compact-dark.webp) |
| Notification preference when the spoke relay is unavailable | [Light](dashboard/account/notifications/relay-unavailable/light.webp) · [Dark](dashboard/account/notifications/relay-unavailable/dark.webp) | [Light](dashboard/account/notifications/relay-unavailable/compact-light.webp) · [Dark](dashboard/account/notifications/relay-unavailable/compact-dark.webp) |

- **Profile.** Use one save for name, username, bio, website, visibility, avatar, and shared follows. Offer upload, HTTPS image link, and removal with an initials fallback. Keep credential autofill on the sign-in form and give the public username a separate field identity. Under **Following on your public profile**, each marketplace follow has a visible **Shared** or **Private** control, with new follows private by default. The visitor preview shows the public listing name, publisher, and platform type as a link. In the example, Starter Web appears in **Following** and Shared Identity is private. [GitLab profile settings](https://docs.gitlab.com/user/profile/)
- **Emails.** **Add and send link** adds the address and requests verification in one action. If sending fails after the address is added, keep the unverified entry and offer a retry beside it. A verification link returns to Emails and marks the row verified after confirming the signed-in account. The verified state persists. Only a verified alternate can become primary. Confirm the exact new destination for recovery and for rules set to use the primary address. Keep the primary address until a successor is selected. [GitHub email verification and primary address](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/adding-an-email-address-to-your-github-account)
- **Password.** Request a link in one click at the displayed verified primary address. The confirmation reports that the request was accepted. The existing recovery page handles the password change. If mail setup is unavailable, explain who can restore delivery. If there is no verified primary, link directly to Emails to finish verification.
- **Sign-in methods.** The hub shows its password method. An opted-in spoke offers **Link hub account**, which takes the user directly to hub authorization and returns to the same page with the link result. Linking requires an authenticated local account and proof of the hub account. Local membership still controls access, and local password sign-in works during a hub outage. Unlinking confirms that it removes only this alternate sign-in method.
- **Notification preferences.** Show the event, team or publisher, platform scope, frequency, and recipient together in each rule. **Add rule** and **Edit** open the same in-page form. **Pause** and **Resume** stay on the row. The examples show an immediate production outage email to a verified alternate, a daily digest for team-owned shared services, and a weekly digest for a followed starter template. The global email checkbox preserves the inbox. The inbox links back here, and a relay failure has a separate status. [Notification workflow](../../workflows.md#follow-health-notifications-and-activity)

The images use example account records and digest times. The draft contracts need review for notification rule placement, team and follow scopes, event and digest scheduling, verified recipient selection, and per-follow visibility. The existing account review items also include the signed-in person's hub link state, safe account hints, mail readiness, and how to apply the avatar on **Save profile**. Each state folder contains variants of its parent page. [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml) · [Draft MCP](../../mcp.yaml)

## Shared public 404

| Screen | Desktop | Compact |
| --- | --- | --- |
| Page unavailable `/404` | [Light](404/light.webp) · [Dark](404/dark.webp) | [Light](404/compact-light.webp) · [Dark](404/compact-dark.webp) |

The `404` folder identifies the shared layout for review. Serve it with HTTP 404 at the requested address for an unmatched public page or a listing, release, or profile that is unavailable to the visitor. Use generic copy and omit the requested record or URL from the page. Offer the current site's homepage and documentation, plus a route to the public marketplace. On a private installation, the marketplace link points to the hub. [Draft sitemap](../../sitemap.yaml) · [Design guide](../../design.md#component-patterns-and-state-language)

## Round 5 · Documentation and community

These pages show how a visitor finds a guide, follows a proposal from public voting to delivery, and sees which teams support a project’s development.

| Screen | Desktop | Compact |
| --- | --- | --- |
| Documentation `/docs` | [Light](docs/light.webp) · [Dark](docs/dark.webp) | [Light](docs/compact-light.webp) · [Dark](docs/compact-dark.webp) |
| Launch private Platfolio guide `/docs/launch-private-platfolio` | [Light](docs/launch-private-platfolio/light.webp) · [Dark](docs/launch-private-platfolio/dark.webp) | [Light](docs/launch-private-platfolio/compact-light.webp) · [Dark](docs/launch-private-platfolio/compact-dark.webp) |
| Proposals `/proposals` | [Light](proposals/light.webp) · [Dark](proposals/dark.webp) | [Light](proposals/compact-light.webp) · [Dark](proposals/compact-dark.webp) |
| Guide custom domain setup `/proposals/guided-custom-domains` | [Light](proposals/guided-custom-domains/light.webp) · [Dark](proposals/guided-custom-domains/dark.webp) | [Light](proposals/guided-custom-domains/compact-light.webp) · [Dark](proposals/guided-custom-domains/compact-dark.webp) |
| Contributors `/contributors` | [Light](contributors/light.webp) · [Dark](contributors/dark.webp) | [Light](contributors/compact-light.webp) · [Dark](contributors/compact-dark.webp) |

- **Documentation.** Browse by task or search published guides. The article places the readable procedure between document navigation and its own table of contents. The compact article puts section links in an **On this page** disclosure. The launch guide links back to the public launch intro and to the Railway permissions.
- **Proposals.** The project and status filters keep scope visible. Priority order places proposals open for voting or technical review first. Newest and most supporters give visitors other ways to browse. Each result shows status, total credits, distinct supporters, and how many of those credits came from feedback. Filters and sort are reflected in the URL.
- **Proposal detail.** The public Markdown document uses the shared proposal template and sits in a frame above Progress. The voting panel shows totals for the active period, with feedback credits included in the total. Anonymous visitors choosing **Vote** start sign-in and return to the same proposal. Eligible signed-in participants review their allocation before saving. A delivered proposal can link its published release. Private reports, ballots, and internal review evidence remain with their authorized workflows. [Proposal template](proposals/proposal-template.md)
- **Contributors.** Opt-in teams appear in four card sizes ordered by priority-credit spend, top to bottom and left to right. Each card shows the team's logo, name, description, and chosen website. Position conveys order. The mockup treats spend as credits the team actually allocated to proposals in the selected project's active period. Exact amounts stay private. Teams with equal spend share a size. [Earlier contributor recognition plan](../23-checkout-and-seller-settlement-phase-four.md)

The sample teams, links, spending order, proposal history, and vote counts are illustrative. Proposal Markdown, alternate search and sort modes, approved public timeline entries, and the exact-proposal voting continuation need contract review. Contributor cards can reuse the existing public profile fields for name, logo, description, and website. Contract review needs to reconcile the draft capacity field and five-level enum with the new public order and four tiers, and define the spend period and bucket cutoffs. [Workflows](../../workflows.md#9-give-feedback-and-guide-development) · [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml)

## Round 4 · Public team and person profiles

The team profile is the public home for what a team publishes and ships. The person profile shows who someone is and what they contributed publicly.

| Screen | Desktop | Compact |
| --- | --- | --- |
| Fractal Synapse team `/teams/fractalsynapse` | [Light](teams/fractalsynapse/light.webp) · [Dark](teams/fractalsynapse/dark.webp) | [Light](teams/fractalsynapse/compact-light.webp) · [Dark](teams/fractalsynapse/compact-dark.webp) |
| Adrian Webb profile `/people/adrianwebb` | [Light](people/adrianwebb/light.webp) · [Dark](people/adrianwebb/dark.webp) | [Light](people/adrianwebb/compact-light.webp) · [Dark](people/adrianwebb/compact-dark.webp) |

- **Team.** The header identifies the publisher. The main column features published platforms and a link to the team’s full marketplace catalog, then shows a year of public activity across the team. Each dot represents a UTC date and its activity level. Selecting a dot or choosing a date filters the event feed below. Arrow keys move between dots, Enter selects a date, and **Clear date** returns to recent events. Compact visitors can scroll the calendar or pick an exact date directly. Public maintainers and maintained integrations link to their own pages.
- **Person.** The identity rail shows the avatar, bio, handle, public links, and teams the person has chosen to display. **Following** lists the public platforms the person has chosen to share. The dated activity feed shows public proposals, feedback credits linked to published proposals, public endorsements, and credited project contributions. Both profiles offer **Copy profile link**.
- **Team activity source.** The calendar and event list use the same published records. A platform release belongs to the publishing team. Proposal status and documentation updates are team events when published. A person appears for a release or documentation contribution when there is an explicit public credit for their role, such as release coordinator or documentation author.

### Public credit and tracking

| What a visitor sees | How Platfolio would attribute it |
| --- | --- |
| Followed platform | The person uses **Follow** on a marketplace listing. An anonymous visitor completes sign-in and returns to the same listing. Following is private by default and the person can share a follow on their public profile. |
| Proposal or feedback credit | Credit an authenticated person for a public proposal they authored. A proposal published by a team can name contributors through explicit credits. After private feedback contributes to a published proposal, show a public acknowledgment only with the reporter’s permission. The acknowledgment links to the proposal. The feedback text, conversation, and attachments stay with the support record. |
| Public endorsement | The person explicitly shares support for a public proposal. Ballot choices, personal and team allocations, and credit amounts remain private. Show aggregate voting results on the proposal. |
| Platform contributor | Use an approved, public project credit for work such as maintenance, code, documentation, review, or feedback. The same credit can appear on the platform and the person’s profile. The contributor’s name links to their public profile when available. Financial supporter recognition uses its own contributor page. |

The mockup feed uses example records. A later forge integration can suggest project credits from merged public pull requests or merge requests in a publisher-approved repository. Link the contributor’s GitHub or GitLab account by provider and stable account ID, including the GitLab instance when applicable. Verified commit email aliases, including forge-managed noreply addresses bound to the linked account, can help find older commits. Keep those addresses private. Git’s author name and email are configurable metadata. Prefer the forge’s authenticated pull request author or an explicit maintainer-approved credit before showing a person publicly. A CI publication records team work, and the release can name people separately through public credits. [Git commit identity fields](https://git-scm.com/docs/git-commit#_commit_information) · [GitHub commit email attribution](https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/troubleshooting-missing-contributions#your-local-git-commit-email-isnt-connected-to-your-account)

Follows, the public activity read model, forge identity linking, and project credits are proposals for contract review. The biography copy, follows, contributor entries, year counts, and activity in the mockups are examples. [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml)

GitHub’s organization overview gives pinned work a prominent place below the organization identity. GitLab’s group view emphasizes projects, group description, and activity. Their personal profiles pair identity with recent work, and both document a contribution calendar on the personal profile. Platfolio brings that calendar to the team profile and gives the person a chronological list. [GitHub organization overview](https://github.com/primer) · [GitHub personal profile](https://docs.github.com/en/account-and-profile/concepts/personal-profile) · [GitLab groups](https://docs.gitlab.com/user/group/) · [GitLab contribution calendar](https://docs.gitlab.com/user/profile/contributions_calendar/)

The mockups reuse the public GitHub avatars for these two example profiles. [Team avatar](assets/profile-fractalsynapse.webp) · [Person avatar](assets/profile-adrianwebb.webp) · [Fractal Synapse on GitHub](https://github.com/fractalsynapse) · [Adrian Webb on GitHub](https://github.com/adrianwebb)

## Round 3 · Private launch and integrations

These pages cover the public path from learning about a private workspace to understanding what a provider connection does. The launch and connection forms belong to the signed-in flows.

| Screen | Desktop | Compact |
| --- | --- | --- |
| Run private Platfolio `/run-private` | [Light](run-private/light.webp) · [Dark](run-private/dark.webp) | [Light](run-private/compact-light.webp) · [Dark](run-private/compact-dark.webp) |
| Integration catalog `/integrations` | [Light](integrations/light.webp) · [Dark](integrations/dark.webp) | [Light](integrations/compact-light.webp) · [Dark](integrations/compact-dark.webp) |
| Railway integration `/integrations/railway` | [Light](integrations/railway/light.webp) · [Dark](integrations/railway/dark.webp) | [Light](integrations/railway/compact-light.webp) · [Dark](integrations/railway/compact-dark.webp) |

- **Run private Platfolio.** The page shows how a team can bring its Compose definition, test releases in staging, reuse a shared service, and restore from an existing backup. One **Before you deploy** section covers what to have ready and what happens next. **Deploy private Platfolio** goes directly to sign-in for an anonymous visitor or to the authorized launch for a signed-in visitor. Team selection or creation resumes the same task and retains any release selected in the marketplace. [Workflows](../../workflows.md#2-create-and-prepare-a-private-workspace)
- **Integration catalog.** Search and category filters share a URL. Entries show purpose and availability. Planned entries show their status. Integrations connect capabilities to existing tasks. The marketplace is where visitors look for apps and shared services to deploy.
- **Railway integration.** Section dividers separate hub launch, private app hosting, access and billing, and the authorization steps. **Maintained by** links to the public Fractal Synapse team profile. Starting from an existing deployment can reuse an eligible connection or request approval and return to the same task. The scope and resource list shown before approval come from the authorized task. [Browser launch and consent](../18-hub-and-private-installations.md#browser-launch)

The catalog and detail use the same optional integration logo, with a theme variant when supplied and an initials fallback for a missing image. The provider name remains visible beside it. The current draft integration metadata needs a logo reference and a public maintainer reference at contract review. The Railway mockups use the provider's own assets. [Light mockup asset](assets/railway-logo-light.webp) · [Dark mockup asset](assets/railway-logo-dark.webp) · [Railway light logo](https://railway.com/brand/logo-light.png) · [Railway dark logo](https://railway.com/brand/logo-dark.png)

The workspace preview and integration availability labels are illustrative. Railway is the example detail page for this round. The signed-in launch and connection actions are represented as handoffs. [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml)

## Round 2 · Public marketplace

Follow Starter Web from the public catalog to the project overview and changelog. The folders mirror the proposed public URL paths.

| Screen | Desktop | Compact |
| --- | --- | --- |
| Browse platforms `/marketplace` | [Light](marketplace/light.webp) · [Dark](marketplace/dark.webp) | [Light](marketplace/compact-light.webp) · [Dark](marketplace/compact-dark.webp) |
| Starter Web overview `/marketplace/starter-web` | [Light](marketplace/starter-web/light.webp) · [Dark](marketplace/starter-web/dark.webp) | [Light](marketplace/starter-web/compact-light.webp) · [Dark](marketplace/starter-web/compact-dark.webp) |
| Starter Web changelog `/marketplace/starter-web/releases` | [Light](marketplace/starter-web/releases/light.webp) · [Dark](marketplace/starter-web/releases/dark.webp) | [Light](marketplace/starter-web/releases/compact-light.webp) · [Dark](marketplace/starter-web/releases/compact-dark.webp) |
| Changelog with 0.1.0 selected `/marketplace/starter-web/releases/0.1.0` | [Light](marketplace/starter-web/releases/0.1.0/light.webp) · [Dark](marketplace/starter-web/releases/0.1.0/dark.webp) | [Light](marketplace/starter-web/releases/0.1.0/compact-light.webp) · [Dark](marketplace/starter-web/releases/0.1.0/compact-dark.webp) |

- **Marketplace.** The first row shows publisher artwork, and the second row shows the three fallback treatments. Starter templates use layered blue grids, shared services use violet rings, and hosted applications use teal arcs. Cards always show the type in text. Search covers titles, descriptions, and publishers. Visitors can combine platform type, topic, technology, and price, then sort by recently posted, most popular, or name. Filters are reflected in the catalog URL. Price refers to the marketplace offer. The example ranks popularity by distinct successful installs in the previous 30 days.
- **Platform overview.** Starter Web uses the same fallback artwork as its catalog card. The main column gives the publisher’s README room below **How to use it**. About, source, support, browsable topics and technology, contributors with their roles, and release dates sit alongside it. Environment and hosting placement are chosen in the private deployment flow.
- **Changelog.** One page lists releases newest first with date, time, change notes, and a link to the source revision. A version permalink opens the same changelog with that version highlighted. **Deploy** in the overview selects the latest published release, shown alongside the button. **Deploy** on a changelog entry selects that entry’s version. Signed-in visitors continue to the private deployment gateway or their eligible private workspace. Anonymous visitors go to sign-in, where they can register and resume with the same listing and version.

Names, release dates and times, README contents, and availability are example data. The changelog route, richer discovery fields and sorting, publisher artwork and README, and the exact-release sign-in continuation are design proposals for the contract review. [Workflows](../../workflows.md) · [Draft sitemap](../../sitemap.yaml) · [Draft OpenAPI](../../openapi.yaml)

<details>
<summary>Marketplace artwork</summary>

Generated with built-in ImageGen. Each prompt used this shared direction, with the subject supplied below.

> Landscape 3:2 editorial marketplace cover for Platfolio. Product-photography realism with a crafted isometric architectural object on a subdued navy studio backdrop and subtle drafting grid. Subject: [SUBJECT] Center the complete subject in the middle of the composition with moderate margins and allow cropping to a wide 2:1 card. High-contrast detail, no generic server rack and no people. No names, logos, letters, numbers, icons, readable text, buttons or watermarks.

- [Starter Web](assets/marketplace-starter.webp) — Three slightly offset, slim cobalt glass plates hold a precise architectural model of a web project: a central rectangular frame with two small panes and a physical etched circuit trace leading to a separate flat module. Saturated sapphire edge light and small warm copper reflections on the edges. Distinct geometry suggesting a source project, its web interface, and its build pipeline.
- [Shared Identity](assets/marketplace-identity.webp) — One dark steel central connector and several transparent indigo-blue modules, arranged as a simple radial service topology on an architectural drafting surface. Delicate illuminated lavender lines connect each module through the central connector. Use abstract shape and light to convey a shared identity service. Slight periwinkle edge lighting, small copper accent, refined and understated.
- [Workspace Notes](assets/marketplace-hosted.webp) — A small architectural model of three layered notebook-like glass cards with rounded corners and subtle etched horizontal rules (abstract markings only), in a midnight petroleum-teal studio. A polished dark metal base and cool teal edges make the object look like a finished deployable web application. Clean confident geometry, no literal screen UI.

</details>

## Round 1 · Public home and anonymous authentication

These images are the first review set. Each row links to the light and dark desktop mockups. Compact images show the 360 px layout for the home, hub sign-in, registration, and password recovery entry. Review the actions and outcomes alongside the styling before approving this round. [Product design guide](../../design.md) · [Service design guide](../../workflows.md) · [Sitemap](../../sitemap.yaml)

The home images live at this directory’s root, corresponding to `/`. Keycloak images are under `realms/platfolio/`, using the identity handler path followed by a folder for the view or state when several states share a handler. Keycloak supplies the actual URLs and session parameters. These are mockups for the hub and spoke identity origins. [Keycloak login action routes](https://github.com/keycloak/keycloak/blob/main/services/src/main/java/org/keycloak/services/resources/LoginActionsService.java) · [Keycloak account settings and actions](https://www.keycloak.org/docs/latest/server_admin/)

### Public home

| Screen | Desktop | Compact | Review |
| --- | --- | --- | --- |
| Home `/` | [Light](light.webp) · [Dark](dark.webp) | [Light](compact-light.webp) · [Dark](compact-dark.webp) | Start with the public product promise and two clear paths. As the visitor scrolls, large pictures show release selection, deployment review, Compose import, service binding, and recovery. Cards explain what a feature helps someone accomplish. **Explore platforms** opens the marketplace. **Run private Platfolio** opens the private launch introduction. |
| Home walkthrough | [Light motion study](walkthrough-light.webp) · [Dark motion study](walkthrough-dark.webp) | Use the same steps in the compact layout. | Follow Starter Web 0.1.0 from the marketplace through the private launch review, staging deployment, and verified result. Keep the workspace, environment, and version visible when the view changes. |

GitLab’s public page builds its case in sections, moving from the main promise to capabilities, use cases, and evidence. GitHub gives specific features their own product views and uses motion in the homepage demonstration. The Platfolio mockup uses those approaches with its own workspace UI and a single example that visitors can follow. [GitLab homepage](https://about.gitlab.com/) · [GitHub homepage](https://github.com/)

The opening introduces private deployment before the visitor sees workspace controls. The walkthrough opens on a readable still below the introduction. Visitors can choose any of the four steps or play them in order. Playback stops at the verified result and can be paused. Reduced-motion preferences keep step changes manual. The motion studies show the proposed transitions. All screen values and status are from the example.

The scroll continues from choosing a platform to bringing existing source, connecting services, and recovering an exact release. Separate cards cover publishing, feedback, and the proposed product MCP workflow. Hosting and privacy explain what each installation does, where it keeps data, and what Railway bills.

<details>
<summary>Homepage artwork</summary>

[Editorial hero image](assets/home-hero.webp), generated with built-in ImageGen.

> Wide editorial 3:2 hero artwork for the public website of Platfolio, open-source private hosting, artwork only. Imagine a refined architectural photograph of several distinct, interlocking rectangular slabs made of translucent sapphire glass and satin dark steel, floating at subtly different levels over a midnight-blue technical drafting surface. Three connected groups, each with a different shape footprint, linked by thin precise blue-white routed light lines. The plates have believable visible thickness, delicate etched traces, soft studio shadows, crisp machined edges, and a little warm copper light reflected in two corners. Camera is overhead-oblique, intimate enough to see the craft, with a simple strong overall form. Art-direction is calm modern industrial editorial product imagery, not stock server racks, no cubes in space, no cloud icon, no globe, no people. Place the main mass right of center with the leftmost fifth entirely deep midnight #101a2e with low detail for blending into a website. Fill the right side and height without cutting the whole form off. Layer navy #101a2e, cobalt #3353a1, indigo #536fe5 and muted copper #e39f76. Dark and high contrast with light tracing only within the shapes. No words, glyphs, numbers, icons, badges, UI, or watermarks.

</details>

Resolve the session before choosing the home view. Anonymous visitors see the public home with its single header sign-in entry. A signed-in visit to `/` goes straight to `/dashboard` before the public page renders. The pictures use sample environments, releases, and status.

### Sign-in and registration

| Screen | Desktop | Mechanics |
| --- | --- | --- |
| Hub sign-in | [Light](realms/platfolio/protocol/openid-connect/auth/hub/light.webp) · [Dark](realms/platfolio/protocol/openid-connect/auth/hub/dark.webp) | `/sign-in` goes directly to the hub issuer. Keep username or email and password fields compatible with autofill. Keep me signed in starts checked under the current operator realm policy. Show **Forgot password?** and **Create an account**. |
| Private spoke sign-in | [Light](realms/platfolio/protocol/openid-connect/auth/spoke/light.webp) · [Dark](realms/platfolio/protocol/openid-connect/auth/spoke/dark.webp) | Name the actual installation and present its local sign-in and recovery. Registration is hidden on a default spoke. |
| Private spoke with optional hub sign-in | [Light](realms/platfolio/protocol/openid-connect/auth/spoke/linked-hub-option/light.webp) · [Dark](realms/platfolio/protocol/openid-connect/auth/spoke/linked-hub-option/dark.webp) | Show the hub option only when enabled locally. It uses a linked account and the same local authorization policy. |
| Invalid sign-in | [Light](realms/platfolio/login-actions/authenticate/invalid-credentials/light.webp) · [Dark](realms/platfolio/login-actions/authenticate/invalid-credentials/dark.webp) | Keep the entered identifier for retry. Clear the password and keep the recovery link in place. |
| Create an account | [Light](realms/platfolio/login-actions/registration/light.webp) · [Dark](realms/platfolio/login-actions/registration/dark.webp) | The proposed form uses the realm’s name, username, email, and password fields. Verification follows account creation. A received team invitation is accepted separately. |
| Verify your email | [Light](realms/platfolio/login-actions/required-action/verify-email/light.webp) · [Dark](realms/platfolio/login-actions/required-action/verify-email/dark.webp) | Show where the email was sent and offer resend. Name the release, invitation, or workspace the user will continue to when the return intent is valid. |
| Email verified · same session | [Light](realms/platfolio/login-actions/action-token/email-verified/light.webp) · [Dark](realms/platfolio/login-actions/action-token/email-verified/dark.webp) | Show confirmation and a direct action to the selected release. A valid authenticated return can go straight to the destination. |
| Email verified · different session | [Light](realms/platfolio/login-actions/action-token/email-verified/sign-in-required/light.webp) · [Dark](realms/platfolio/login-actions/action-token/email-verified/sign-in-required/dark.webp) | Confirm verification happened. **Sign in to continue** opens the issuer directly and resumes the saved destination. |

Compact references: hub sign-in [light](realms/platfolio/protocol/openid-connect/auth/hub/compact-light.webp) · [dark](realms/platfolio/protocol/openid-connect/auth/hub/compact-dark.webp), registration [light](realms/platfolio/login-actions/registration/compact-light.webp) · [dark](realms/platfolio/login-actions/registration/compact-dark.webp).

### Recovery and interrupted sign-in

| Screen | Desktop | Mechanics |
| --- | --- | --- |
| Forgot password | [Light](realms/platfolio/login-actions/reset-credentials/light.webp) · [Dark](realms/platfolio/login-actions/reset-credentials/dark.webp) | Request a link using the email on the account. Use the recovery relay for the installation the person tried to open. |
| Private recovery unavailable | [Light](realms/platfolio/login-actions/reset-credentials/spoke-mail-unavailable/light.webp) · [Dark](realms/platfolio/login-actions/reset-credentials/spoke-mail-unavailable/dark.webp) | Explain how to reach the workspace owner or return to its hub launch record during setup. |
| Check your email after requesting a reset | [Light](realms/platfolio/login-actions/reset-credentials/check-your-email/light.webp) · [Dark](realms/platfolio/login-actions/reset-credentials/check-your-email/dark.webp) | Show the same confirmation whether or not the address has an eligible account. |
| Choose a new password from the recovery link | [Light](realms/platfolio/login-actions/required-action/update-password/light.webp) · [Dark](realms/platfolio/login-actions/required-action/update-password/dark.webp) | Offer password visibility and confirmation. Keycloak validates the link before showing the form. |
| Password updated | [Light](realms/platfolio/login-actions/required-action/password-updated/light.webp) · [Dark](realms/platfolio/login-actions/required-action/password-updated/dark.webp) | Continue to the same installation and offer direct sign-in when needed. |
| Sign-in session expired | [Light](realms/platfolio/login-actions/authenticate/session-expired/light.webp) · [Dark](realms/platfolio/login-actions/authenticate/session-expired/dark.webp) | Restart the issuer’s sign-in flow. Restore the saved destination when its continuation remains valid. |
| Expired reset link | [Light](realms/platfolio/login-actions/action-token/expired-link/light.webp) · [Dark](realms/platfolio/login-actions/action-token/expired-link/dark.webp) | Explain the session-independent error and offer a fresh request on the same installation. |
| Sign-in could not finish | [Light](realms/platfolio/login-actions/authenticate/authorization-error/light.webp) · [Dark](realms/platfolio/login-actions/authenticate/authorization-error/dark.webp) | Return to Platfolio if the authorization cannot safely resume. Keep token, credential, and provider error details out of the page. |

Compact password recovery entry: [light](realms/platfolio/login-actions/reset-credentials/compact-light.webp) · [dark](realms/platfolio/login-actions/reset-credentials/compact-dark.webp).

### Points for review

- The example starts on an exact marketplace release and shows **Starter Web 0.1.0** as the return destination. Show this context only after the intended destination has been validated. For a direct sign-in with no originating task, the destination is the user’s dashboard. The draft continuation contract still needs a way to carry the exact selection from an anonymous visit through sign-in. [Draft continuation operation](../../openapi.yaml)
- The compact authentication views place the form and primary action first, then show the installation and return context without the decorative artwork.
- The pictures cover the eight customer-facing Keycloak views in the sitemap, with variants for the hub, private spoke, and important outcomes. First-owner workspace setup and signed-in account management are later review rounds.
- The authentication illustration reuses the artwork from the [existing interactive mockup](../../mockups/hub/preview.css). Keep that prototype available until the image mockup set is complete.
