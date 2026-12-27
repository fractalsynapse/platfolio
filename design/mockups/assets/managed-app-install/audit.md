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

Run `pnpm run design` and open workflow 3.5. The interactive pages use shared views with
`design/nav/src/managed` and `design/fixtures/managed`. Run `pnpm run design:replay` to
exercise selection, repair, configuration, deployment, access, memory and credential changes.
The [archived compositions](../../../reference/composed/) preserve the former preview.
The original authoring procedure is retained in Git history at `0eee7621`.
