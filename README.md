# Platfolio

Platfolio deploys and manages Docker Compose projects in private workspaces. The public
hub provides the marketplace and launches pinned Platfolio workspaces. In a private
workspace, local teams control their apps, environments, shared services, secrets, and
release recovery.

## Design and development

- [Product design](docs/design.md), [workflows](docs/workflows.md), and
  [mockups](docs/design/mockups/README.md)
- Draft [sitemap](docs/sitemap.yaml), [OpenAPI](docs/openapi.yaml), and
  [MCP](docs/mcp.yaml)
- [Backend architecture](docs/design/02-architecture.md) and
  [maintenance and release policy](docs/MAINTAINING.md)

The hosting backend and provider integrations are the foundation for the redesigned
application. The product UI and product APIs are being rebuilt from the drafts.

## Run the local stack

Use the Node version in [`.nvmrc`](.nvmrc), Docker Compose, and the pnpm version
pinned in [`package.json`](package.json).

```sh
corepack enable
pnpm install --frozen-lockfile
docker compose -f compose.yaml -f compose.dev.yaml up --build
```

The control plane serves health and build identity on port 8082. The site container
serves its health and build identity on port 5173. Postgres, Keycloak, and Mailpit
are configured in the Compose overlay. Optional hub, artifact, and worker profiles
are documented in the [maintenance guide](docs/MAINTAINING.md).

Run `pnpm run verify` before review. Platfolio is licensed under [Apache-2.0](LICENSE).
