# Platfolio workspace mockup

This is the interactive draft of the public shell, workspace navigation, and account workflows. See the [sitemap](../../sitemap.md) for route scope and the [UI guidance](../../ui-architecture.md) for layout and component constraints.

## Preview

From the repository root, run `node docs/design/mockup/serve.mjs`. Open [the fractalsynapse workspace](http://localhost:4173/dashboard/teams/fractalsynapse) to start as Adrian Webb. The preview binds to loopback. Use a narrow browser pane to see the menu and stacked panels, or widen it for the navigation rail and contextual panels.

- **Workspace.** Open the platfolio instance. Follow Production or Staging and use the breadcrumbs to return.
- **Account.** Edit username, display name, and email on Account. Use the demo verification action to finish an email change, or open Change password and use test values. Sign out, then continue as Adrian or create a demo account.
- **Team membership.** Create a team from Your teams, or accept the example Design review invitation as Adrian. The new team appears in Your teams. Both operations update the current browser session.

A reload resets the walkthrough to its starting data. Sign-in, invitations, profile changes, and team creation are simulated in memory.

The Account page previews D69 in the [decision register](../01-product-and-decisions.md#decision-register). Keycloak remains the source for account data and credentials. Use the Platfolio theme for sign-in and any required authentication step. This mockup simulates email verification and password submission locally. It clears test password values when the editor is closed or submitted.

## Data and structure

`fixtures.mjs` includes the user-specified Adrian Webb, fractalsynapse team, and platfolio instance. The account identity, owner role, and Design review invitation are mock data. Production release `0.5.0` at `4942dd9` and the untagged staging build `36442bc` are historical Railway smoke observations from November 22, 2026. The snapshot timestamps use the capture files' modification times. Each run verified the candidate images, build identity, public status probes, database and site routes, and reported six passing identity protocol checks. See the [production release](https://github.com/fractalsynapse/platfolio/releases/tag/0.5.0) and [staging candidate PR](https://github.com/fractalsynapse/platfolio/pull/275) for provenance.

The fixtures contain only the fields displayed in the mockup. The site runs locally without provider requests. `mockup.mjs` holds the routes, shared page sections, and simulated account actions. `mockup.css` defines the mobile stack and the wider workspace container. `serve.mjs` serves the static files and routes for local preview.

Future workflow drafts can add page sections and fixtures alongside this shell. The instance and environment destinations in this pass establish navigation and show the captured run evidence.
