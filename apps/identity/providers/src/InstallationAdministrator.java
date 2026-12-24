package dev.platfolio.identity;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.Map;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import jakarta.ws.rs.core.Response;

import org.keycloak.Config;
import org.keycloak.models.AdminRoles;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.models.UserModel;
import org.keycloak.models.credential.PasswordCredentialModel;

import static dev.platfolio.identity.OperatorEmailResource.Resource.status;

/** A private installation's first administrator lives in Keycloak's master realm. */
final class InstallationAdministrator {
    private static final String NAME = "admin";
    private static final String INITIAL_ADMIN = "platfolio.initialIdentityAdministrator";
    private static final String VERIFIER = "PLATFOLIO_IDENTITY_ADMIN_VERIFIER";
    private static final String SALT = "PLATFOLIO_IDENTITY_ADMIN_SALT";
    private static final String UPDATE = "UPDATE_PASSWORD";

    static void provision(KeycloakSession session, RealmModel master) {
        var verifier = System.getenv(VERIFIER);
        var salt = System.getenv(SALT);
        if (verifier == null && salt == null) return;
        if (verifier == null || !verifier.matches("[A-Za-z0-9+/]{86}==")
                || salt == null || !salt.matches("[A-Za-z0-9+/]{22}==")) {
            throw new IllegalStateException("Invalid private Identity administrator credential material");
        }
        if (master == null) throw new IllegalStateException("The Keycloak master realm is missing");
        if (master.getAttribute(INITIAL_ADMIN) != null) return;
        session.getContext().setRealm(master);
        if (session.users().getUserByUsername(master, NAME) != null) return;
        var role = master.getRole(AdminRoles.ADMIN);
        if (role == null) throw new IllegalStateException("The Keycloak administrator role is missing");
        var user = session.users().addUser(master, NAME);
        user.setEnabled(true);
        var credential = PasswordCredentialModel.createFromValues(
            "pbkdf2-sha256", Base64.getDecoder().decode(salt), 600_000, verifier);
        credential.setCreatedDate(System.currentTimeMillis());
        user.credentialManager().createStoredCredential(credential);
        user.addRequiredAction(UPDATE);
        user.grantRole(role);
        // Keep the marker even if the installed administrator is subsequently deleted.
        master.setAttribute(INITIAL_ADMIN, user.getId());
    }

    static Response read(KeycloakSession session, RealmModel realm, String authorization) {
        var verifier = System.getenv(VERIFIER);
        if (!"platfolio".equals(realm.getName()) || verifier == null || authorization == null ||
                !MessageDigest.isEqual(statusAuthorization(verifier), authorization.getBytes(StandardCharsets.US_ASCII))) {
            return status(401);
        }
        var master = session.realms().getRealmByName(Config.getAdminRealm());
        var marker = master == null ? null : master.getAttribute(INITIAL_ADMIN);
        if (master == null) return status(404);
        session.getContext().setRealm(master);
        try {
            if (marker == null) {
                return session.users().getUserByUsername(master, NAME) == null ? status(404)
                    : Response.status(404).entity(Map.of("managed", false)).header("Cache-Control", "no-store").build();
            }
            var admin = session.users().getUserById(master, marker);
            var role = master.getRole(AdminRoles.ADMIN);
            var active = admin != null && role != null && admin.hasRole(role) && isTemporary(admin, verifier);
            return Response.ok(Map.of("temporaryPasswordActive", active)).header("Cache-Control", "no-store").build();
        } finally {
            session.getContext().setRealm(realm);
        }
    }

    private static boolean isTemporary(UserModel admin, String verifier) {
        if (!admin.isEnabled() || !NAME.equals(admin.getUsername()) ||
                admin.getRequiredActionsStream().noneMatch(UPDATE::equals)) return false;
        try (var credentials = admin.credentialManager().getStoredCredentialsByTypeStream(PasswordCredentialModel.TYPE)) {
            return credentials.anyMatch(credential -> {
                var data = PasswordCredentialModel.createFromCredentialModel(credential).getPasswordSecretData();
                return data != null && verifier.equals(data.getValue());
            });
        }
    }

    private static byte[] statusAuthorization(String verifier) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(Base64.getDecoder().decode(verifier), "HmacSHA256"));
            var digest = mac.doFinal("platfolio-identity-admin-status-v1".getBytes(StandardCharsets.US_ASCII));
            return ("Bearer " + Base64.getUrlEncoder().withoutPadding().encodeToString(digest)).getBytes(StandardCharsets.US_ASCII);
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Could not verify the Identity administrator status request", exception);
        }
    }
}
