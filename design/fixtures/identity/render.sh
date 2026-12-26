#!/bin/sh
# Run from the repository root. Read the exact local image used to build apps/identity.
# No container is started. The generated examples require neither Docker nor Java at review time.
set -eu
image=$(awk '/^FROM keycloak\/keycloak:/ {print $2}' apps/identity/Dockerfile)
case "$image" in keycloak/keycloak:*@sha256:*) ;; *) exit 1 ;; esac
scratch=$(mktemp -d)
id=
cleanup() {
  if [ -n "$id" ]; then docker rm "$id" >/dev/null; fi
  rm -rf "$scratch"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
id=$(docker create --pull=never --network none "$image")
docker cp "$id":/opt/keycloak/lib/lib/main/. - | tar -x -C "$scratch" --wildcards '*freemarker*.jar' '*keycloak-themes-[0-9]*.jar'
java --class-path "$scratch/*" design/fixtures/identity/Render.java login.ftl register.ftl login-verify-email.ftl \
  login-reset-password.ftl login-update-password.ftl info.ftl login-page-expired.ftl error.ftl \
  login.ftl:github login.ftl:private login.ftl:private-github login-update-password.ftl:private
