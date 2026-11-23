# Platfolio workspace mockup

This is the interactive draft of the public shell, workspace navigation, and account workflows. See the [sitemap](../../sitemap.md) for route scope and the [UI guidance](../../ui-architecture.md) for layout and component constraints.

## Preview

From the repository root, run `node docs/design/mockup/serve.mjs`. Open [the fractalsynapse workspace](http://localhost:4173/dashboard/teams/fractalsynapse) to start as Adrian Webb. The preview binds to loopback. Use a narrow browser pane to see the menu and stacked panels, or widen it for the navigation rail and contextual panels.

- **Workspace.** The Platfolio menu groups Home and Templates above the divider and Team workspace, Members, and Team settings below it. The Team selector opens the chosen workspace. A breadcrumb on an environment page links to its instance. Your teams and Invitations are in the avatar menu, where Invitations shows the pending count.
- **Authentication.** Hover over the user icon or open it by tap or keyboard, then choose Log out. Review branded sign-in, sign-up, password reset, and email verification with test values. Adrian's username is `adrianwebb` and his primary email is `adrian@example.test`. The mock links represent opening the recovery and verification emails.
- **Account.** Use Profile to edit username and display name or set a local photo. Use Emails to add and verify addresses and choose the primary address. Use Password to try the change form. Use Notifications to choose a verified destination for each team. Switch the primary or default address before removing it.
- **Teams and members.** Open Members or Team settings from the workspace or Platfolio menu. Team settings shows the stable URL Name first, followed by the editable Display name. In Members, try changing Morgan Lee's role or removing Jamie Chen. The last owner stays on the team.
- **External invitation.** In Members → Invitations, Active lists invitations awaiting a response. History keeps revoked, expired, and accepted entries. Each record shows when it was created and its email status. Try inviting `new-member@example.test`, then open the demo invitation from the email preview, create and verify an account, and accept from the user's Invitations page. To return as owner, log out and continue as Adrian.
- **Templates.** Open Templates from the home page or logo menu. Search by name, publisher, or capability, filter by category and operating mode, and sort by last updated or name. Compare the three published platforms and inspect their pinned source files. The team picker uses the same search and cards.
- **Instance setup.** In the team workspace, choose a template and continue to connections. Simulate GitHub App and Railway workspace access, select the demo targets, and name the instance. Set deployment branches and the starter's non-secret settings for each environment. The plan preview shows the proposed resources, credential requirements, and the install pull request handoff. The setup draft is held in memory until reload or sign-out.
- **Publish template.** Open Publish template in the team navigation. As Adrian, use the platfolio source snapshot, set a free or one-time template price, and choose whether to offer optional publisher management at no extra charge or for a monthly USD price. Review the pricing and inclusions before publishing. The demo listing appears in Templates for the browser session, including its detail page and team picker.

A reload resets the walkthrough to its starting data. Sign-in, invitations, profile changes, and team creation are simulated in memory.

The Account and authentication pages preview D69 and D70 in the [decision register](../01-product-and-decisions.md#decision-register). Keycloak remains the authority for sign-in and credentials. The prototype keeps verified notification addresses and team destinations separate from the sign-in address. It simulates email links and password submission locally. Test password values are discarded when forms are closed or submitted.

## Data and structure

`fixtures.mjs` includes the user-specified Adrian Webb, fractalsynapse team, and platfolio instance. The account identity, owner role, and Design review invitation are mock data. Production release `0.5.0` at `4942dd9` and the untagged staging build `36442bc` are historical Railway smoke observations from November 22, 2026. The snapshot timestamps use the capture files' modification times. Each run verified the candidate images, build identity, public status probes, database and site routes, and reported six passing identity protocol checks. See the [production release](https://github.com/fractalsynapse/platfolio/releases/tag/0.5.0) and [staging candidate PR](https://github.com/fractalsynapse/platfolio/pull/275) for provenance.

The fixtures contain only the fields displayed in the mockup. The site runs locally without provider requests. `mockup.mjs` holds the routes, shared page sections, and simulated account actions. `team-management.mjs` contains the team screens and local membership actions. `mockup.css` defines the mobile stack and wider workspace container. `serve.mjs` serves the static files and routes for local preview.

Team invitation creation, revocation and verified-address acceptance are described in the [OpenAPI contract](../../../apps/control-plane/openapi.yaml). Email previews do not contain an acceptance token. Display-name edits, roster reads, and changing or removing memberships are proposed contract work. See the [team wireframes](../wireframes/team.md) for the planned states.

The template cards use presentation snapshots of the [published catalog](../../../packages/manifest/src/template-catalog.ts). The starter listings show the source commit date. A demo listing shows when it was published and links to the pinned platfolio source. Actual instance setup will resolve and record its own source ref. The publisher preview simulates listing creation. See the [catalog wireframe](../wireframes/public.md#template-catalog) and [publisher wireframe](../wireframes/team.md#publish-template).

The setup flow is a local walkthrough using demo targets and template snapshots. The existing instance and environment pages show captured run evidence. The walkthrough ends at plan review, before an instance record, install pull request, or provider deployment is created.

## Catalog artwork

The mockup uses WebP artwork generated with the built-in image tool. The artwork illustrates the template categories.

- [Web apps](template-art/web-apps.webp)
  Generate a wide 16:9 premium software marketplace card illustration. On a pale mint studio background, an elegant translucent green browser panel floats beside a small brushed-metal database cylinder on an off-white plinth. Orthographic product photography with realistic glass, a restrained editorial aesthetic, soft daylight, crisp forms, subtle shadows. Arrange the compact group across the middle third vertically so it fits a wide cropped banner. No text, logos, letters, watermark, or any other content.
- [Background workers](template-art/background-workers.webp)
  Generate a wide 16:9 premium software marketplace card illustration. On a pale warm amber studio background, a horizontal stack of three rounded brushed-metal task modules and one small amber status light sits on an off-white plinth. Orthographic product photography with realistic materials, a restrained editorial aesthetic, soft daylight, crisp forms, subtle shadows. Arrange the compact group across the middle third vertically so it fits a wide cropped banner. No text, logos, letters, watermark, or any other content.
- [Identity](template-art/identity.webp)
  Generate a wide 16:9 premium software marketplace card illustration. On a pale lavender studio background, a frosted purple access key and two overlapping translucent credential tiles rest on an off-white plinth. Orthographic product photography with realistic glass, a restrained editorial aesthetic, soft daylight, crisp forms, subtle shadows. Arrange the compact group across the middle third vertically so it fits a wide cropped banner. No text, logos, letters, watermark, or any other content.
