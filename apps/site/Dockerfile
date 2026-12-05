FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS static-server
FROM node:22-bookworm-slim

WORKDIR /app
COPY --from=static-server /usr/bin/caddy /usr/local/bin/caddy
COPY apps/site/Caddyfile ./
ARG PLATFOLIO_COMMIT=0000000000000000000000000000000000000000
RUN node -e 'require("node:fs").writeFileSync("version.json", JSON.stringify({ commit: process.env.PLATFOLIO_COMMIT }))'
EXPOSE 4321
USER node
CMD ["caddy", "run", "--config", "/app/Caddyfile", "--adapter", "caddyfile"]
