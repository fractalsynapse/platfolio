# UI architecture

Use the [design guide](design.md), [workflow guide](workflows.md), and
[reviewed mockups](design/mockups/README.md) for layout and behavior. Use the
draft [sitemap](sitemap.yaml), [OpenAPI](openapi.yaml), and [MCP](mcp.yaml)
together during human contract review. [Decision register](design/01-product-and-decisions.md#decision-register)

1. Reach HTTP operations through a typed SDK from the approved OpenAPI contract.
   Resolve session, installation and team scope before rendering privileged actions.
2. Build the UI from shared components and CSS custom properties. Use the available
   container width to adapt layout, and keep each capability reachable at 360 px.
3. Type communication between components. Declare which signals are replayable and
   keep commands and credential-bearing signals transient.
4. Keep drafts local and scoped to their user and resource. Allowlist non-secret
   fields, expire drafts, and clear them on sign-out or successful submission.
5. Report when each result was observed. Use a shared freshness mechanism and
   distinguish polling from pushed events.
6. Compile the component registry into the application. Validate declarative page
   data against the registered components and their props.

Put browser code in its own TypeScript project. Keep the backend DOM-free.
Verify keyboard access, focus, screen reader labels, both themes, compact layouts,
and retained task context before accepting a screen. Exercise the same permissions
and verification evidence through UI, HTTP, and MCP entry points where applicable.
