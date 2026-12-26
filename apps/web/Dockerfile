FROM node:22-bookworm-slim AS build

WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY apps/web/package.json apps/web/
COPY packages/kernel/package.json packages/kernel/
COPY packages/api-contract/package.json packages/api-contract/
COPY packages/catalog/package.json packages/catalog/
COPY packages/contracts/package.json packages/contracts/
COPY packages/ui/package.json packages/ui/
COPY packages/web-session/package.json packages/web-session/
COPY packages/workspaces/package.json packages/workspaces/
COPY integrations/server/package.json integrations/server/
RUN pnpm install --frozen-lockfile --filter @platfolio/web... --filter @platfolio/server...
COPY apps/web ./apps/web
COPY apps/identity/src/browser-identity.ts apps/identity/src/browser-auth-policy.ts apps/identity/src/operator-session.ts ./apps/identity/src/
COPY apps/identity/themes/platfolio/login/resources/img ./apps/identity/themes/platfolio/login/resources/img
COPY apps/identity/themes/platfolio/login/resources/css/brand.css ./apps/identity/themes/platfolio/login/resources/css/
COPY packages/ui ./packages/ui
COPY packages/kernel ./packages/kernel
COPY packages/contracts/src/app-bucket-inputs.ts packages/contracts/src/installation-runtime.ts packages/contracts/src/support-attachment.ts ./packages/contracts/src/
COPY packages/contracts/src/app-recovery-handoff.ts packages/contracts/src/deployment-dependency.ts ./packages/contracts/src/
COPY packages/web-session ./packages/web-session
COPY packages/workspaces/src/recovery-crypto.ts packages/workspaces/src/github-connection.ts packages/workspaces/src/spoke-pin.ts ./packages/workspaces/src/
COPY packages/contracts/src/github-connection.ts packages/contracts/src/marketplace-source.ts packages/contracts/src/scm-github.ts ./packages/contracts/src/
COPY packages/contracts/src/generated/contract-version.ts ./packages/contracts/src/generated/
COPY packages/api-contract/src ./packages/api-contract/src
COPY packages/catalog/src/help.ts ./packages/catalog/src/
COPY integrations/server/src/fleet/server-runner-wire.ts integrations/server/src/fleet/installer-filename.ts ./integrations/server/src/fleet/
COPY integrations/server/src/runner/installer.ts ./integrations/server/src/runner/
COPY integrations/server/web ./integrations/server/web
COPY docs/openapi.yaml ./docs/
COPY docs/design/mockups/assets ./docs/design/mockups/assets
RUN pnpm --filter @platfolio/web build

FROM node:22-bookworm-slim
WORKDIR /app
ARG PLATFOLIO_COMMIT=0000000000000000000000000000000000000000
ENV PLATFOLIO_COMMIT=$PLATFOLIO_COMMIT HOST=0.0.0.0 PORT=4321 NODE_ENV=production
COPY --from=build /app/apps/web/dist ./dist
COPY --from=build /app/packages/kernel/profiles ./packages/kernel/profiles
EXPOSE 4321
USER node
CMD ["node", "dist/server/entry.mjs"]
