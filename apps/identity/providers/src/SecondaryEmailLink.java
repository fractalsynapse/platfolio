package dev.platfolio.identity;

import java.net.URI;

import jakarta.ws.rs.core.Response;

import org.keycloak.TokenVerifier.Predicate;
import org.keycloak.authentication.actiontoken.AbstractActionTokenHandler;
import org.keycloak.authentication.actiontoken.ActionTokenContext;
import org.keycloak.authentication.actiontoken.DefaultActionToken;
import org.keycloak.authentication.actiontoken.TokenUtils;
import org.keycloak.events.Errors;
import org.keycloak.events.EventType;
import org.keycloak.forms.login.LoginFormsProvider;
import org.keycloak.services.ErrorPage;
import org.keycloak.services.managers.AuthenticationManager;

public final class SecondaryEmailLink extends DefaultActionToken {
    private static final String TYPE = "platfolio-verify-secondary-email";
    private static final String PROOF = "proof";
    private static final String SIGN_IN = "platfolioSecondaryEmailSignIn";
    private static final String UNAVAILABLE = "platfolioSecondaryEmailUnavailable";

    public SecondaryEmailLink() {}

    SecondaryEmailLink(String userId, String proof, int expiry) {
        super(userId, TYPE, expiry, null);
        issuedFor = OperatorEmailResource.WEB_CLIENT;
        setNote(PROOF, proof);
    }

    public static final class Handler extends AbstractActionTokenHandler<SecondaryEmailLink> {
        public Handler() {
            super(TYPE, SecondaryEmailLink.class, UNAVAILABLE, EventType.VERIFY_EMAIL, Errors.INVALID_TOKEN);
        }

        @Override
        public Predicate<? super SecondaryEmailLink>[] getVerifiers(ActionTokenContext<SecondaryEmailLink> context) {
            return TokenUtils.predicates(TokenUtils.checkThat(token -> {
                var active = AuthenticationManager.authenticateIdentityCookie(context.getSession(), context.getRealm(), true);
                return active != null && token.getUserId().equals(active.user().getId());
            }, Errors.NOT_ALLOWED, SIGN_IN));
        }

        @Override
        public boolean canUseTokenRepeatedly(SecondaryEmailLink token, ActionTokenContext<SecondaryEmailLink> context) {
            return false;
        }

        @Override
        public Response handleToken(SecondaryEmailLink token, ActionTokenContext<SecondaryEmailLink> context) {
            var session = context.getSession();
            var auth = context.getAuthenticationSession();
            var emails = new OperatorEmailResource.Resource(session);
            try (var result = emails.verifyLinkedAddress(auth.getAuthenticatedUser(), token.getNote(PROOF))) {
                if (result.getStatus() != 200) {
                    return ErrorPage.error(session, auth, Response.Status.BAD_REQUEST, UNAVAILABLE);
                }
            }
            context.getEvent().success();
            var callbacks = auth.getClient().getRedirectUris();
            if (callbacks.size() == 1) {
                var callback = URI.create(callbacks.iterator().next());
                if ("/callback".equals(callback.getPath()) && callback.getHost() != null && callback.getUserInfo() == null
                        && ("https".equals(callback.getScheme()) || ("http".equals(callback.getScheme())
                            && ("127.0.0.1".equals(callback.getHost()) || "localhost".equals(callback.getHost()))))) {
                    return Response.seeOther(callback.resolve("/dashboard/account/emails"))
                        .header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer").build();
                }
            }
            return session.getProvider(LoginFormsProvider.class)
                .setSuccess("platfolioSecondaryEmailVerified").createInfoPage();
        }
    }
}
