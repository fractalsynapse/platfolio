package dev.platfolio.identity;

import java.net.URI;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.stream.Collectors;

import org.keycloak.models.ClientModel;

final class PrivateBrowserOrigins {
    private PrivateBrowserOrigins() {}

    static void apply(ClientModel web, String callbackPath) {
        URI canonical = exactOrigin(System.getenv("PLATFOLIO_SITE_ORIGIN"));
        Set<String> origins = new LinkedHashSet<>();
        origins.add(canonical.toString());
        String additional = System.getenv("PLATFOLIO_ADDITIONAL_SITE_ORIGIN");
        if (additional != null && !additional.isEmpty()) {
            URI alias = exactOrigin(additional);
            if (!canonical.getScheme().equals(alias.getScheme())) {
                throw new IllegalStateException("The additional site origin must use the installation transport");
            }
            origins.add(alias.toString());
        }
        Set<String> callbacks = origins.stream().map(origin -> origin + callbackPath).collect(Collectors.toSet());
        if (!origins.equals(web.getWebOrigins())) web.setWebOrigins(origins);
        if (!callbacks.equals(web.getRedirectUris())) web.setRedirectUris(callbacks);
    }

    private static URI exactOrigin(String value) {
        URI origin = value == null ? URI.create("") : URI.create(value);
        String host = origin.getHost();
        String scheme = origin.getScheme();
        boolean https = "https".equals(scheme);
        boolean loopback = "http".equals(scheme) && Set.of("localhost", "127.0.0.1", "[::1]").contains(host == null ? "" : host);
        int port = origin.getPort();
        String authority = host + (port == -1 ? "" : ":" + port);
        if ((!https && !loopback) || host == null || !host.matches("[a-z0-9.:-]+|\\[::1\\]")
                || port == 0 || port > 65535 || port == (https ? 443 : 80) || !value.equals(scheme + "://" + authority)) {
            throw new IllegalStateException("Configure an exact HTTPS or local site origin");
        }
        return origin;
    }
}
