package dev.platfolio.identity;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.keycloak.Config;
import org.keycloak.models.ClientScopeModel;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;
import org.keycloak.models.ProtocolMapperModel;
import org.keycloak.models.RealmModel;
import org.keycloak.services.resource.RealmResourceProvider;
import org.keycloak.services.resource.RealmResourceProviderFactory;

public final class HubSignInResource implements RealmResourceProviderFactory {
    private static final String PROTOCOL = "openid-connect";
    private static final String SCOPE = "platfolio.hub-sign-in";
    private static final String MANAGED_ORIGIN = "platfolio.managed-spoke-origin";
    private static final String ID_PATTERN = "platfolio-spoke-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-(staging|production)";
    private static final String ORIGIN_PATTERN = "https://[a-z0-9-]+\\.up\\.railway\\.app";

    @Override public String getId() { return "platfolio-hub-sign-in"; }
    @Override public void init(Config.Scope config) {}
    @Override public void postInit(KeycloakSessionFactory factory) {}
    @Override public void close() {}

    @Override public RealmResourceProvider create(KeycloakSession session) {
        return new RealmResourceProvider() {
            @Override public Object getResource() { return new Resource(session); }
            @Override public void close() {}
        };
    }

    public record Registration(String clientId, String origin) {}

    public static class Resource {
        private final KeycloakSession session;
        private final RealmModel realm;

        public Resource(KeycloakSession session) {
            this.session = session;
            this.realm = session.getContext().getRealm();
        }

        @POST
        @Consumes(MediaType.APPLICATION_JSON)
        @Produces(MediaType.APPLICATION_JSON)
        public Response register(@HeaderParam("Authorization") String credential, Registration input) {
            if (!"hub".equals(System.getenv("PLATFOLIO_INSTALLATION_ROLE")) ||
                    !"platfolio".equals(realm.getName()) || !authorized(credential)) return status(404);
            if (input == null || input.clientId() == null || !input.clientId().matches(ID_PATTERN) ||
                    input.origin() == null || !input.origin().matches(ORIGIN_PATTERN)) return status(400);

            // Reconcile a single deterministic client under a shared realm transaction lock.
            OperatorEmailUniqueness.lock(session, realm);
            var client = realm.getClientByClientId(input.clientId());
            if (client != null && !input.origin().equals(client.getAttribute(MANAGED_ORIGIN))) return status(409);
            var basic = scopeNamed("basic");
            if (basic == null || !PROTOCOL.equals(basic.getProtocol())) return status(503);
            var signIn = scopeNamed(SCOPE);
            if (signIn == null) {
                signIn = realm.addClientScope(SCOPE);
                signIn.setProtocol(PROTOCOL);
                signIn.setAttribute("include.in.token.scope", "true");
                signIn.setAttribute("display.on.consent.screen", "false");
                signIn.setAttribute("include.in.openid.provider.metadata", "false");
            } else if (!PROTOCOL.equals(signIn.getProtocol()) ||
                    !"true".equals(signIn.getAttribute("include.in.token.scope")) ||
                    signIn.getProtocolMappersStream().findAny().isPresent() ||
                    signIn.getScopeMappingsStream().findAny().isPresent()) return status(409);

            if (client == null) {
                client = realm.addClient(input.clientId());
                client.setAttribute(MANAGED_ORIGIN, input.origin());
            }
            client.setProtocol(PROTOCOL);
            client.setPublicClient(true);
            client.setStandardFlowEnabled(true);
            client.setImplicitFlowEnabled(false);
            client.setDirectAccessGrantsEnabled(false);
            client.setServiceAccountsEnabled(false);
            client.setFullScopeAllowed(false);
            client.setConsentRequired(false);
            client.setAttribute("pkce.code.challenge.method", "S256");
            client.setRedirectUris(Set.of(input.origin() + "/callback"));
            client.setWebOrigins(Set.of(input.origin()));
            for (var scope : new ArrayList<>(client.getClientScopes(true).values())) {
                if (!scope.getId().equals(basic.getId()) && !scope.getId().equals(signIn.getId())) client.removeClientScope(scope);
            }
            for (var scope : new ArrayList<>(client.getClientScopes(false).values())) client.removeClientScope(scope);
            var defaults = client.getClientScopes(true);
            if (!defaults.containsKey(basic.getName())) client.addClientScope(basic, true);
            if (!defaults.containsKey(signIn.getName())) client.addClientScope(signIn, true);

            var expected = Map.of("included.custom.audience", input.clientId(),
                "access.token.claim", "true", "id.token.claim", "false", "introspection.token.claim", "false");
            var audience = client.getProtocolMapperByName(PROTOCOL, "platfolio-spoke-audience");
            for (var mapper : client.getProtocolMappersStream().toList()) {
                if (audience == null || !audience.getId().equals(mapper.getId())) client.removeProtocolMapper(mapper);
            }
            if (audience == null) {
                audience = new ProtocolMapperModel();
                audience.setName("platfolio-spoke-audience");
                audience.setProtocol(PROTOCOL);
                audience.setProtocolMapper("oidc-audience-mapper");
                audience.setConfig(expected);
                client.addProtocolMapper(audience);
            } else if (!"oidc-audience-mapper".equals(audience.getProtocolMapper()) || !expected.equals(audience.getConfig())) {
                audience.setProtocolMapper("oidc-audience-mapper");
                audience.setConfig(expected);
                client.updateProtocolMapper(audience);
            }
            client.setEnabled(true);
            return status(204);
        }

        private ClientScopeModel scopeNamed(String name) {
            return realm.getClientScopesStream().filter(scope -> name.equals(scope.getName())).findFirst().orElse(null);
        }
    }

    private static Response status(int code) {
        return Response.status(code).type(MediaType.APPLICATION_JSON_TYPE).header("Cache-Control", "no-store").build();
    }

    private static boolean authorized(String credential) {
        var key = System.getenv("PLATFOLIO_HUB_SIGN_IN_KEY");
        if (key == null || !key.matches("[A-Za-z0-9_-]{43}") ||
                credential == null || !credential.matches("Bearer [A-Za-z0-9_-]{43}")) return false;
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            var expected = Base64.getUrlEncoder().withoutPadding()
                .encode(mac.doFinal("hub-keycloak-client-registration-v1:".getBytes(StandardCharsets.UTF_8)));
            return MessageDigest.isEqual(expected, credential.substring(7).getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException unavailable) {
            return false;
        }
    }
}
