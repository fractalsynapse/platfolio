#!/usr/bin/env bash
# Start a disposable renderer with only the pinned product libraries and theme.
# The caller owns the returned container and removes it before deleting scratch.
set -euo pipefail
tmp=$1
image=$(awk '/^FROM keycloak\// {print $2}' apps/identity/Dockerfile)
[[ "$image" == keycloak/keycloak:*@sha256:* ]]
mkdir -p "$tmp"/{classes/META-INF/services,libs,theme}
holder=$(docker create --pull=never --network none "$image")
trap 'docker rm "$holder" >/dev/null' EXIT
for collection in main boot; do
  docker cp "$holder:/opt/keycloak/lib/lib/$collection/." "$tmp/libs/"
done
java -m jdk.compiler/com.sun.tools.javac.Main -source 21 -target 21 -Xlint:-options -proc:none \
  -cp "$(printf '%s:' "$tmp"/libs/*.jar)" -d "$tmp/classes" design/nav/test/issuer/Review.java
echo design.Review >"$tmp/classes/META-INF/services/org.keycloak.services.resource.RealmResourceProviderFactory"
touch "$tmp/classes/META-INF/beans.xml"
(cd "$tmp/classes" && zip -qr ../provider.jar .)
cp -r apps/identity/themes/platfolio/. "$tmp/theme"
resources="$tmp/theme/login/resources"
cp packages/ui/src/styles/{brand,palette}.css "$resources/css/"
sed -i 's|../assets/|../img/|g' "$resources/css/brand.css"
mkdir -p "$resources/img"
cp packages/ui/src/assets/{favicon.ico,platfolio-wordmark.png} "$resources/img/"
cp packages/ui/src/assets/home-hero.webp "$resources/img/workspace-auth.webp"
docker run --rm -d --pull=never --memory=1400m -e JAVA_OPTS_KC_HEAP='-Xms128m -Xmx768m' \
  -p 127.0.0.1::8080 -v "$tmp/theme:/opt/keycloak/themes/platfolio:ro" \
  -v "$tmp/provider.jar:/opt/keycloak/providers/review.jar:ro" \
  -v "$PWD/design/nav/test/issuer/realm.json:/opt/keycloak/data/import/platfolio-realm.json:ro" \
  "$image" start-dev --import-realm --cache=local
