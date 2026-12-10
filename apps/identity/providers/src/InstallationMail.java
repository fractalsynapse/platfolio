package dev.platfolio.identity;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.GeneralSecurityException;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import jakarta.ws.rs.core.Response;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.keycloak.email.EmailException;
import org.keycloak.email.EmailSenderProvider;
import org.jboss.logging.Logger;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.models.UserModel;

import static dev.platfolio.identity.OperatorEmailResource.Resource.status;

/** The realm owns its SMTP password. This resource exposes delivery and presence, never credential read-back. */
public final class InstallationMail {
    private static final Logger LOG = Logger.getLogger(InstallationMail.class);
    static final String VERIFIED_SETUP = "platfolio.smtp-verified";
    private static final String ADMIN_SUBJECT = "platfolio.mailAdminSubject";
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9_-]{32,128}");
    private static final Pattern ADDRESS = Pattern.compile("[^<>(),;:\\s@]+@[^<>(),;:\\s@]+\\.[^<>(),;:\\s@]+");
    private static final Pattern HOST = Pattern.compile("[a-zA-Z0-9.-]{1,253}");
    private final KeycloakSession session;
    private final RealmModel realm;

    public InstallationMail(KeycloakSession session, RealmModel realm) {
        this.session = session;
        this.realm = realm;
    }

    public record Relay(String host, Integer port, String user, String password, String from, String transport) {}
    public record Settings(boolean canConfigure, boolean configured, boolean verified, RelaySettings relay) {}
    public record RelaySettings(String host, int port, String user, String from, String transport) {}
    public record Message(List<String> to, String subject, String text, String html, String replyTo, String correlationId) {}
    public record VerifiedPrimary(String email) {}

    boolean configured() {
        return !realm.getSmtpConfig().getOrDefault("host", "").isBlank();
    }

    boolean verifiedSetup() {
        return configured() && realm.getAttribute(VERIFIED_SETUP, false);
    }

    boolean authorized(String credential) {
        var key = relayKey();
        if (!"platfolio".equals(realm.getName()) || key == null || !KEY.matcher(key).matches()
                || credential == null || !credential.startsWith("Bearer ")) return false;
        var candidate = credential.substring(7);
        return KEY.matcher(candidate).matches() && MessageDigest.isEqual(
            key.getBytes(StandardCharsets.US_ASCII), candidate.getBytes(StandardCharsets.US_ASCII));
    }

    private static String relayKey() {
        var configured = System.getenv("PLATFOLIO_MAIL_RELAY_KEY");
        if (configured != null && !configured.isEmpty()) return configured;
        var setup = System.getenv("PLATFOLIO_PRIVATE_SETUP_KEY");
        if (setup == null || !KEY.matcher(setup).matches()) return null;
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(setup.getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal("platfolio-mail-relay-v1".getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Could not derive the installation mail credential", exception);
        }
    }

    private boolean canConfigure(UserModel user) {
        var subject = realm.getAttribute(ADMIN_SUBJECT);
        if (subject == null) subject = System.getenv("PLATFOLIO_MAIL_ADMIN_SUBJECT");
        if (subject == null) subject = System.getenv("PLATFOLIO_INSTALL_OWNER_SUBJECT");
        return user.getId().equals(subject);
    }

    Response settings(UserModel user) {
        boolean administrator = canConfigure(user);
        boolean available = administrator && configured();
        return Response.ok(new Settings(administrator, available, available && verifiedSetup(), available ? relaySettings() : null))
            .header("Cache-Control", "no-store").build();
    }

    private RelaySettings relaySettings() {
        var config = realm.getSmtpConfig();
        int fallbackPort = "true".equals(config.get("ssl")) ? 465 : 25;
        int port;
        try {
            port = Integer.parseInt(config.getOrDefault("port", Integer.toString(fallbackPort)));
        } catch (NumberFormatException exception) {
            port = fallbackPort;
        }
        var transport = "true".equals(config.get("ssl")) ? "tls" : "true".equals(config.get("starttls")) ? "starttls" : null;
        return new RelaySettings(config.get("host"), port, config.get("user"), config.get("from"), transport);
    }

    void bootstrap(boolean publicHub) {
        var host = System.getenv("PLATFOLIO_SMTP_HOST");
        if (host == null || host.isBlank() || verifiedSetup() || (publicHub && configured())) return;
        var port = System.getenv("PLATFOLIO_SMTP_PORT");
        var transport = "true".equals(System.getenv("PLATFOLIO_SMTP_SECURE")) ? "tls" : null;
        var input = new Relay(host, port != null && port.matches("[0-9]{1,5}") ? Integer.parseInt(port) : null,
            System.getenv("PLATFOLIO_SMTP_USER"), System.getenv("PLATFOLIO_SMTP_PASSWORD"),
            System.getenv("PLATFOLIO_EMAIL_FROM"), transport);
        var owner = System.getenv("PLATFOLIO_INSTALL_OWNER_EMAIL");
        if (!validRelay(input) || (publicHub && (!address(owner) || !verifyAndSave(input, owner)))) {
            if (!publicHub) throw new IllegalStateException("The operator mail relay needs a valid host, port, sender and credentials");
            LOG.warn("Platfolio could not verify its bootstrap mail relay. Check the SMTP settings and retry.");
        } else if (!publicHub) {
            realm.setSmtpConfig(relayConfig(input));
            realm.setResetPasswordAllowed(true);
        }
    }

    private static boolean validRelay(Relay input) {
        if (input == null || input.host() == null || !HOST.matcher(input.host()).matches()
                || input.port() == null || input.port() < 1 || input.port() > 65535
                || !singleLine(input.user(), 320) || !singleLine(input.password(), 4096)
                || !address(input.from())) return false;
        var transport = input.transport();
        return transport == null || "tls".equals(transport) || "starttls".equals(transport);
    }

    Response save(UserModel user, Relay input) {
        if (!canConfigure(user)) return status(403);
        if (user.getRequiredActionsStream().anyMatch("UPDATE_PASSWORD"::equals)) return status(409);
        if (!validRelay(input) || !address(user.getEmail())) return status(400);
        return status(verifyAndSave(input, user.getEmail()) ? 204 : 503);
    }

    private static Map<String, String> relayConfig(Relay input) {
        var transport = input.transport();
        boolean implicitTls = transport == null ? input.port() == 465 : "tls".equals(transport);
        return Map.of("host", input.host(), "port", input.port().toString(), "user", input.user(),
            "password", input.password(), "from", input.from(), "fromDisplayName", "Platfolio",
            "auth", "true", "authType", "basic", "ssl", Boolean.toString(implicitTls), "starttls", Boolean.toString(!implicitTls));
    }

    private boolean verifyAndSave(Relay input, String recipient) {
        var config = relayConfig(input);
        try {
            smtp().send(config, recipient, "Platfolio SMTP test", "Platfolio can send mail using this relay.", "");
        } catch (EmailException exception) {
            return false;
        }
        realm.setSmtpConfig(config);
        realm.setAttribute(VERIFIED_SETUP, "true");
        realm.setResetPasswordAllowed(true);
        if (realm.getAttribute(OperatorEmailResource.PUBLIC_POLICY, false)) realm.setRegistrationAllowed(true);
        return true;
    }

    Response deliver(Message message) {
        if (!configured()) return status(503);
        if (message == null || message.to() == null || message.to().isEmpty() || message.to().size() > 50
                || message.to().stream().anyMatch(to -> !address(to))
                || !singleLine(message.subject(), 998) || message.text() == null || message.text().isEmpty() || message.text().length() > 200_000
                || (message.html() != null && message.html().length() > 400_000)
                || (message.replyTo() != null && !address(message.replyTo()))) return status(400);
        var config = new HashMap<>(realm.getSmtpConfig());
        if (message.replyTo() != null) config.put("replyTo", message.replyTo());
        try {
            var sender = smtp();
            for (var recipient : message.to()) sender.send(config, recipient, message.subject(), message.text(), message.html());
            return status(204);
        } catch (EmailException exception) {
            return status(503);
        }
    }

    private EmailSenderProvider smtp() {
        return session.getProvider(EmailSenderProvider.class);
    }

    private static boolean singleLine(String value, int max) {
        return value != null && !value.isBlank() && value.length() <= max
            && value.chars().noneMatch(Character::isISOControl);
    }

    private static boolean address(String value) {
        return value != null && value.length() <= 320 && ADDRESS.matcher(value).matches();
    }
}
