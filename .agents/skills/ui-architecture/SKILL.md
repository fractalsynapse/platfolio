---
name: ui-architecture
description: Use when building or reviewing Platfolio UI, including components, layouts, page documents, signals, drafts, freshness, or the API SDK.
---

# Build and review Platfolio UI

Start with the [UI architecture rules](../../../docs/ui-architecture.md),
[product design](../../../design/README.md), [workflows](../../../design/workflows.md),
and [design index](../../../design/index.yaml). Run `pnpm run design` for local review. Use the approved
versions of the [sitemap](../../../design/sitemap.yaml), [OpenAPI](../../../design/openapi.yaml),
and [MCP contract](../../../design/mcp.yaml) as a set.

1. Identify the route, installation, team, actor, normal outcome, and first blocker.
2. Reuse the shared components. Keep the feature reachable at 1440, 768 and 360 px and verify both themes.
3. Route data through the typed SDK. Keep capability authorization and verification on the server.
4. Exercise the route through its normal entry, keyboard navigation, scope changes, and return links.
5. Report the actual checks run and the evidence each check covers.
   [Verification skill](../verification-before-completion/SKILL.md)
