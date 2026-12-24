FROM node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS node
FROM treeseed/treedx:0.3.0-rc.18@sha256:f82c355ea03b7d542b391f019bf87dce422ccb1cb68808a64849d9aeb6316d93
ENV TREEDX_AUTH_MODE=connected TREEDX_REGISTRY_MODE=local TREEDX_EXEC_BACKEND=container_sandbox
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY apps/treedx-companion/bootstrap.ts /app/platfolio-bootstrap.ts
ENTRYPOINT ["node", "/app/platfolio-bootstrap.ts"]
CMD ["/app/erts-current/bin/erlexec", "+fnu", "-noshell", "-s", "elixir", "start_cli", "-mode", "embedded", "-setcookie", "treedx", "-config", "/app/releases/current/sys", "-boot", "/app/releases/current/start", "-boot_var", "RELEASE_LIB", "/app/lib", "-args_file", "/app/releases/current/vm.args", "-extra", "--no-halt"]
