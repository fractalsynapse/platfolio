#!/bin/sh
# Regenerate offline examples from the pinned production Keycloak renderer.
set -eu
exec pnpm exec tsx design/nav/test/issuer/generate.ts
