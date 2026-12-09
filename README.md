# Platfolio

Platfolio deploys and manages Docker Compose projects in private workspaces. The
public hub provides the marketplace and launches pinned Platfolio workspaces.
Inside a private workspace, teams operate their apps, environments, shared
services, credentials, and retained releases.

## Build the new application

1. Start with the [design guide](docs/design.md), [color palette](docs/design/platfolio-color-palette.png),
   and [workflow guide](docs/workflows.md). Find the reviewed page and state in the
   [mockup index](docs/design/mockups/README.md).
2. Review the [sitemap](docs/sitemap.yaml), [OpenAPI](docs/openapi.yaml), and
   [MCP](docs/mcp.yaml) together. They are drafts pending human approval.
3. Reuse the [hosting backend](docs/design/02-architecture.md) and its Cordis
   capabilities. The [UI architecture guide](docs/ui-architecture.md) covers
   the frontend boundary.

The current site image provides health and build identity. The product UI,
HTTP API, and MCP server are the interfaces this work will build.

## Develop locally

Use the Node version in [`.nvmrc`](.nvmrc), Docker Compose, and the pnpm version
pinned in [`package.json`](package.json).

```sh
corepack enable
pnpm install --frozen-lockfile
docker compose -f compose.yaml -f compose.dev.yaml up --build --wait
curl --fail http://localhost:8082/readyz
```

See the [local development guide](docs/MAINTAINING.md#local-docker-compose) for
service URLs, identity seeding, optional profiles, and shutdown. Run
`pnpm run verify` before review. Platfolio is licensed under [Apache-2.0](LICENSE).
