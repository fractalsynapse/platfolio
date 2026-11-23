# Platfolio workspace mockup

This is the interactive draft of the public shell, workspace navigation, and account workflows. See the [sitemap](../../sitemap.md) for route scope and the [UI guidance](../../ui-architecture.md) for layout and component constraints.

## Preview

From the repository root, run `node docs/design/mockup/serve.mjs`. Open [the fractalsynapse workspace](http://localhost:4173/dashboard/teams/fractalsynapse) to start as Adrian Webb. The preview binds to loopback. Use a narrow browser pane to see the menu and stacked panels, or widen it for the navigation rail and contextual panels.

- **Workspace.** Click the Platfolio logo for navigation. The Team selector chooses the active workspace and opens that team's instance list. Open the platfolio instance and follow Production or Staging. The logo menu links back to the instance list and the current instance.
- **Authentication.** Hover over the user icon or open it by tap or keyboard, then choose Log out. Review branded sign-in, sign-up, password reset, and email verification with test values. Adrian's username is `adrianwebb` and his primary email is `adrian@example.test`. The mock links represent opening the recovery and verification emails.
- **Account.** Use Profile to edit username and display name or set a local photo. Use Emails to add and verify addresses and choose the primary address. Use Password to try the change form. Use Notifications to choose a verified destination for each team. Switch the primary or default address before removing it.
- **Team membership.** Create a team from Your teams, or accept the example Design review invitation as Adrian. The new team appears in Your teams. Both operations update the current browser session.

A reload resets the walkthrough to its starting data. Sign-in, invitations, profile changes, and team creation are simulated in memory.

The Account and authentication pages preview D69 and D70 in the [decision register](../01-product-and-decisions.md#decision-register). Keycloak remains the authority for sign-in and credentials. The prototype keeps verified notification addresses and team destinations separate from the sign-in address. It simulates email links and password submission locally. Test password values are discarded when forms are closed or submitted.

## Data and structure

`fixtures.mjs` includes the user-specified Adrian Webb, fractalsynapse team, and platfolio instance. The account identity, owner role, and Design review invitation are mock data. Production release `0.5.0` at `4942dd9` and the untagged staging build `36442bc` are historical Railway smoke observations from November 22, 2026. The snapshot timestamps use the capture files' modification times. Each run verified the candidate images, build identity, public status probes, database and site routes, and reported six passing identity protocol checks. See the [production release](https://github.com/fractalsynapse/platfolio/releases/tag/0.5.0) and [staging candidate PR](https://github.com/fractalsynapse/platfolio/pull/275) for provenance.

The fixtures contain only the fields displayed in the mockup. The site runs locally without provider requests. `mockup.mjs` holds the routes, shared page sections, and simulated account actions. `mockup.css` defines the mobile stack and the wider workspace container. `serve.mjs` serves the static files and routes for local preview.

Future workflow drafts can add page sections and fixtures alongside this shell. The instance and environment destinations in this pass establish navigation and show the captured run evidence.
