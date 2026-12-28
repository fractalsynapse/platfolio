FROM keycloak/keycloak:26.8.2@sha256:c126f032d43b941ed7c5ccca7d6571596d8eab84d748afd7c86989e48ef07b8f AS keycloak

FROM node:22-bookworm-slim AS private-realm
WORKDIR /build
COPY package.json ./
COPY apps/identity/src/ ./apps/identity/src/
COPY packages/web-session/src/policy.ts ./packages/web-session/src/policy.ts
COPY packages/contracts/src/team-identity.ts ./packages/contracts/src/team-identity.ts
RUN mkdir /realm \
    && node --experimental-strip-types --disable-warning=ExperimentalWarning apps/identity/src/operator-profile-migration.ts \
         > /realm/platfolio-operator-profile.json \
    && node --experimental-strip-types --disable-warning=ExperimentalWarning apps/identity/src/team-application-realm.ts \
         > /realm/platfolio-apps-realm.json \
    && for owner in '' '-with-verifier'; do \
         for mail in '' '-with-mail'; do \
           for setup in '' '-with-setup'; do \
             node --experimental-strip-types --disable-warning=ExperimentalWarning apps/identity/src/private-operator-realm.ts \
               ${owner:+--owner-verifier} ${mail:+--password-recovery} ${setup:+--with-setup} > "/realm/platfolio-realm$owner$mail$setup.json" || exit; \
           done; \
         done; \
       done

FROM eclipse-temurin:21-jdk-jammy@sha256:b2711c65970c1227197c29c46e669bfdbb137524e9da0e664703a140ec25a040 AS provider
WORKDIR /build
COPY --from=keycloak /opt/keycloak/lib/lib/main /keycloak-libs
COPY --from=keycloak /opt/keycloak/lib/lib/boot /keycloak-boot
COPY --from=private-realm /realm/platfolio-operator-profile.json ./resources/
COPY apps/identity/providers/src/ ./src/
RUN mkdir classes \
    && javac --release 21 -cp '/keycloak-libs/*:/keycloak-boot/*' -d classes src/*.java \
    && jar --create --file /operator-profile.jar -C classes . -C src META-INF -C resources .

FROM keycloak

# Keep the operator realm's heap bounded when the host exposes a large memory budget.
ENV JAVA_OPTS_KC_HEAP="-Xms128m -Xmx1024m"

# Platfolio owns the account UI. The account REST API is a separate Keycloak feature.
COPY --chown=1000:0 apps/identity/keycloak.conf /opt/keycloak/conf/keycloak.conf

COPY --chown=1000:0 apps/identity/themes/ /opt/keycloak/themes/
COPY --chown=1000:0 packages/ui/src/styles/palette.css packages/ui/src/styles/brand.css /opt/keycloak/themes/platfolio/login/resources/css/
COPY --chown=1000:0 packages/ui/src/assets/favicon.ico packages/ui/src/assets/platfolio-wordmark.png /opt/keycloak/themes/platfolio/login/resources/img/
COPY --chown=1000:0 packages/ui/src/assets/home-hero.webp /opt/keycloak/themes/platfolio/login/resources/img/workspace-auth.webp
RUN cd /opt/keycloak/themes/platfolio/login \
    && fingerprint() { digest=$(sha256sum "$1") && printf '%.16s' "$digest"; } \
    && sed -i 's|../assets/|../img/|g' resources/css/brand.css \
    && wordmark="platfolio-wordmark-$(fingerprint resources/img/platfolio-wordmark.png).png" \
    && mv resources/img/platfolio-wordmark.png "resources/img/$wordmark" \
    && sed -i "s/platfolio-wordmark\.png/$wordmark/" resources/css/brand.css \
    && for style in palette tokens components brand auth; do \
         asset="$style-$(fingerprint "resources/css/$style.css").css"; \
         mv "resources/css/$style.css" "resources/css/$asset" \
           && sed -i "s|css/$style\.css|css/$asset|" theme.properties || exit; \
       done \
    && appearance="appearance-$(fingerprint resources/js/appearance.js).js" \
    && mv resources/js/appearance.js "resources/js/$appearance" \
    && sed -i "s|js/appearance\.js|js/$appearance|" theme.properties
COPY --from=private-realm --chown=1000:0 /realm/ /opt/keycloak/platfolio-private/
COPY --from=provider --chown=1000:0 /operator-profile.jar /opt/keycloak/providers/
COPY --chmod=755 apps/identity/entrypoint.sh /opt/keycloak/bin/platfolio-entrypoint.sh
ENTRYPOINT ["/opt/keycloak/bin/platfolio-entrypoint.sh"]
