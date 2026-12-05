FROM node:22-bookworm-slim AS build

WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @platfolio/web...
COPY apps/web ./apps/web
RUN pnpm --filter @platfolio/web build

FROM node:22-bookworm-slim
WORKDIR /app
ARG PLATFOLIO_COMMIT=0000000000000000000000000000000000000000
ENV PLATFOLIO_COMMIT=$PLATFOLIO_COMMIT HOST=0.0.0.0 PORT=4321 NODE_ENV=production
COPY --from=build /app/apps/web/dist ./dist
EXPOSE 4321
USER node
CMD ["node", "dist/server/entry.mjs"]
