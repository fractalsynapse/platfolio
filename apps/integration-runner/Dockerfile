FROM node:22.22.1-slim
COPY --chown=65532:65532 apps/integration-runner/src/guest.mjs /opt/platfolio/guest.mjs
USER 65532:65532
ENTRYPOINT ["node", "--max-old-space-size=96", "/opt/platfolio/guest.mjs"]
