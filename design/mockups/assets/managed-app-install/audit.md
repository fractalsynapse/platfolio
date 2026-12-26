# Install with saved workspace access

Design draft prepared December 25, 2026. Use the [Platfolio mockup viewer](../../viewer.html#reviewed-workflow/35-install-a-platform-with-saved-workspace-access).
The viewer uses its existing workflow, screen, theme, viewport, and region controls. The public
and workspace home links use the existing reviewed landings.

## Fixtures and boundaries

- The Product Engineering workspace owner has an exact acquired release and the authority to
  install it. The ready case exposes two verified hosting connections, two eligible Shared Identity
  choices, and two approved storage choices. One hosting connection is disabled for the TreeSeed
  example because it cannot supply the database required by that release. The TreeDX service
  offer branch includes its own deployment settings and a separate owner decision.
- The initial administrator defaults to an example address. The lifecycle examples use preloaded app users. Password reset is
  an issuer email action for the shared account. Removal targets one app grant. The existing
  [app-owned sign-in and enrollment](../../../history.md#app-user-identity) serves
  recipients. App-owned book operations are acceptance work against a running app.
- The blocked cases keep the same app draft and scope. The repair view reuses the existing
  connection and identity setup patterns. In-screen links lead to deterministic example states.
  Invite delivery, authentication, hosting and credential changes are simulated for review.
- Recipe, provider choice, first administrator, operation evidence and credential lifecycle are
  proposed behavior. The [contract map](../../../history.md#install-with-saved-workspace-access)
  identifies existing operations and the draft additions. The artifact changes no product
  operation, tool, routes, or runtime policy.

## Current preview

Use `pnpm run design` and workflow 3.5. The Astro pages render directly from
`design/nav/src/managed` and `design/fixtures/managed`. Use `pnpm run design:replay` for the
interactive journey. The archive retains the image replay. The capture tool now uses the same
design server, without copying the site or rewriting a product component.

## Historical region sources

`preview-server.ts` renders the same Astro workspace, navigation, theme, layout, and shared
controls that Platfolio uses. The server runs on loopback in a disposable copy. Existing
project screens use the product public layout, listing header, catalog art, and Markdown renderer.
The Starter Web overview and changelog are the reviewed Marketplace references. The Workbench
marketplace configuration capture supplies the selected-release layout. The preview combines the
existing Marketplace tabs and catalog cards with the published search and filter layout.
Integrations and Installed open the original reviewed storefront screens. The App access
views use the product's existing component with a preview-only reset action. The other
draft states use the real Workspace heading, environment navigation, facts, and progress
components. The configuration screens use the same workspace form styles, ScopeTabs,
and forms used by the product. The viewer layers native
controls at their captured positions. Fixture edits last for the open viewer tab, appear in
review, and are scoped separately to TreeSeed and TreeDX. Configuration fixtures use local
example values. The mocked repair surfaces never capture token input.

`render.ts` captures the rendered pages at the viewer's two viewport sizes in both themes.
It crops the header, workspace scope, navigation, page, and footer using their actual DOM
bounds. Shared chrome is deduplicated across states. Existing reviewed artwork retains
its original recipes. The viewer's catalog generator assembles the captured regions.

## Historical replay

The commands below document the original image pipeline. Rendering and migration overwrite the archive.

```sh
pnpm exec tsx design/mockups/assets/managed-app-install/render.ts
node design/mockups/assets/mockup-viewer/migrate.mjs
pnpm exec tsx design/mockups/assets/managed-app-install/replay.ts
pnpm run mockups:verify
pnpm run product:check
```

| Journey | Clicked path | Direct fixture |
| --- | --- | --- |
| Install | Platforms → TreeSeed card → Releases → Exact release → App and target → Workspace services → Review → Edit → Review → Progress → Verified → App access | Save alternative hosting, identity and storage choices, add Staging to Production, and edit the app name and administrator. Check the selected identity service, repository credential scope and administrator. The release supplies the readiness check. |
| Starter project | Configure starter deployment → Select a GitHub repository → Review Staging and Production | Only repositories exposed through the workspace connection are offered. |
| Missing or ambiguous service | Missing → TreeDX release → Configure → Review → Service verified → Resume. Storage approval required → Request access → Waiting. | The omitted storage and separate provider owner cases use the screen picker. |
| Repair | Hosting blocked → Connection repair → Verified connection → App and target | Identity not configured → Shared Identity setup → Workspace services. |
| People | App access → Invite → Sent. App access → Reset review → Sent. App access → Removal review → Verified. | Recipient sign-in uses the existing app-owned reference. |
| Credential | Dependencies → Rotation review → Verified | Replacement verification pending → Retry → Verified. |

The focused replay opens each new state in all four variants, checks region loading and
hotspot targets, and clicks each journey at both viewport widths. The standard mockup gate
checks approved comparison frames and shared artwork independently.

## Resize service memory

The resize states use the same service-memory form as the application, with Shared Identity Smoke
on Railway and the workspace owner as the actor. The fixture selects keycloak and 1,536 MiB.
The review shows the transition from 512 MiB and the same-image redeploy. The verified state
shows the applied memory per replica. The viewer links these states in workflow 3.5, with separate
light and dark captures for desktop and compact widths.

```sh
pnpm exec tsx design/mockups/assets/managed-app-install/render.ts managed-app-resize-service managed-app-resize-review managed-app-resize-verified
node design/mockups/assets/mockup-viewer/migrate.mjs
```
