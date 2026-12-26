# platfolio's control-plane image -- the one API (apps/status-api, which this replaced, was deleted in the
# same change that moved this build over: two services where one was intended meant two request paths, one of
# them validated against the OpenAPI document and one not).
#
# Single stage on purpose: an earlier two-stage build copied installed workspace links and then re-copied
# sources over them, and ran as `node` against root-owned files -- both failures were invisible to
# `docker build` and only showed up when the container started. A build is not a test; the container has to serve.
#
# No secret is read at build time and none is baked in: a platfolio container that could hold a tenant
# credential would defeat the custody model.
# Verify npm release provenance using the pinned GitHub CLI. Only its binary reaches the runtime image.
FROM node:22-bookworm-slim AS integration-attestation-cli
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) checksum=3ff57ee1d323cf8ccb836f8fa4e59b9490aec0ebf596478e90f2ddd796bbb270 ;; \
      arm64) checksum=2aa49071b5cc4665ae6f3af7d513f874fa9a648daf0aa4107f0630444ffbca1f ;; \
      *) exit 1 ;; \
    esac; \
    asset="gh_2.107.0_linux_$TARGETARCH"; \
    curl --fail --silent --show-error --location --retry 3 "https://github.com/cli/cli/releases/download/v2.107.0/$asset.tar.gz" --output /tmp/gh.tar.gz; \
    printf '%s  %s\n' "$checksum" /tmp/gh.tar.gz | sha256sum -c -; \
    tar -xzf /tmp/gh.tar.gz -C /tmp "$asset/bin/gh"; \
    install "/tmp/$asset/bin/gh" /usr/local/bin/gh

FROM node:22-bookworm-slim AS control-plane-runtime

# git is a RUNTIME dependency of the source-control seam, not a build nicety: the `git` driver (D50) shells out
# to the binary. Without it the driver fails with ENOENT inside a container, which is exactly what happened on
# the first live run -- and the discovery came from calling the endpoint, not from reading the Dockerfile. A
# capability the configuration advertises has to be something the artifact can perform.
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates openssh-client && rm -rf /var/lib/apt/lists/*

COPY --from=integration-attestation-cli /usr/local/bin/gh /usr/local/bin/gh

WORKDIR /app
ENV PNPM_HOME=/app/.pnpm-home NODE_ENV=production PORT=8080 HOST=0.0.0.0
RUN corepack enable
# node-linker=hoisted: pnpm's default symlink farm is hostile to image layers (links pointing at store
# paths survive a COPY only by accident). Real directories, same lockfile.
RUN echo 'node-linker=hoisted' > /app/.npmrc
COPY package.json pnpm-workspace.yaml tsconfig.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/kernel/package.json packages/kernel/
COPY packages/integration-marketplace/package.json packages/integration-marketplace/
COPY packages/manifest/package.json packages/manifest/
COPY packages/api-contract/package.json packages/api-contract/
COPY packages/catalog/package.json packages/catalog/
COPY packages/accounts/package.json packages/accounts/
COPY packages/deployments/package.json packages/deployments/
COPY packages/teams/package.json packages/teams/
COPY packages/workspaces/package.json packages/workspaces/
COPY packages/web-session/package.json packages/web-session/
COPY apps/control-plane/package.json apps/control-plane/
COPY apps/api/package.json apps/api/
COPY apps/mcp/package.json apps/mcp/
COPY apps/installation-worker/package.json apps/installation-worker/
COPY apps/support-worker/package.json apps/support-worker/
COPY integrations/server/package.json integrations/server/
COPY pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod --filter @platfolio/api... --filter @platfolio/installation-worker... --filter @platfolio/support-worker... --filter @platfolio/server
# The migrations are a runtime file, not a build-time extra: a deployment with PLATFOLIO_DB_MIGRATE=true cannot
# migrate without `db/`, and `docker build` reports no problem when it is missing. The OpenAPI document no
# longer needs its own COPY because it lives inside apps/control-plane (moved there with the app it governs),
# so the layer that copies the app carries the spec -- which is the same fact the container had to learn the
# hard way once already, when the document sat outside the app and the image omitted it.
COPY db ./db
COPY scripts/spoke-package-admission.ts ./scripts/spoke-package-admission.ts
COPY packages/contracts ./packages/contracts
COPY packages/kernel ./packages/kernel
COPY packages/integration-marketplace ./packages/integration-marketplace
COPY packages/plugin-sdk ./packages/plugin-sdk
COPY .platfolio/plugins ./.platfolio/plugins
COPY packages/api-contract ./packages/api-contract
COPY packages/catalog ./packages/catalog
COPY packages/accounts ./packages/accounts
COPY packages/deployments ./packages/deployments
COPY packages/teams ./packages/teams
COPY packages/workspaces ./packages/workspaces
COPY integrations/server/src/fleet ./integrations/server/src/fleet
COPY integrations/server/src/runner/installer.ts ./integrations/server/src/runner/
COPY packages/web-session ./packages/web-session
COPY packages/manifest ./packages/manifest
COPY apps/control-plane ./apps/control-plane
COPY apps/api ./apps/api
COPY apps/mcp ./apps/mcp
COPY design/openapi.yaml design/mcp.yaml design/sitemap.yaml ./design/
COPY apps/identity/src/operator-profile.ts apps/identity/src/installation-owner-policy.ts apps/identity/src/browser-identity.ts \
  apps/identity/src/browser-auth-policy.ts apps/identity/src/operator-session.ts ./apps/identity/src/
# CI records the commit and build time; a verified release tag is supplied at deployment.
# Defaults that satisfy the published schema. The inherited values here were `unknown`, copied from the
# status-api Dockerfile, and the OpenAPI spec for /version requires a hex commit and a date-time build time --
# so a container run without build args answered 500 with `response-violates-spec`. CI always passes them; this
# is about the image a person runs by hand, and about a contract that must hold either way. A build identity
# that is absent is reported as epoch-and-zeros, which is unmistakably synthetic; one that is a lie is not.
ARG PLATFOLIO_COMMIT=0000000000000000000000000000000000000000
ARG PLATFOLIO_BUILD_TIME=1970-01-01T00:00:00.000Z
ENV PLATFOLIO_COMMIT=$PLATFOLIO_COMMIT PLATFOLIO_BUILD_TIME=$PLATFOLIO_BUILD_TIME
# Everything the runtime reads must be owned by the unprivileged user, or the drop to `USER node` turns a
# missing read permission into a MODULE_NOT_FOUND that looks like a packaging bug.
RUN chown -R node:node /app
EXPOSE 8080
USER node
# node can reach its own health endpoint, so the image needs no curl/wget to be checkable.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/src/index.ts"]

FROM control-plane-runtime AS support-worker
USER root
COPY --chown=node:node apps/support-worker ./apps/support-worker
RUN npm install --global --ignore-scripts --no-audit --no-fund @openai/codex@0.173.0 \
    && codex --version \
    && install -d -o node -g node -m 0700 /var/lib/platfolio/codex
USER node
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/support-worker/src/index.ts"]

FROM control-plane-runtime AS control-plane
COPY --chown=node:node apps/installation-worker ./apps/installation-worker
