// Test-only provider. Installed only in a disposable Keycloak, never in the identity image.
package design;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.Provider;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import org.keycloak.Config;
import org.keycloak.forms.login.LoginFormsProvider;
import org.keycloak.models.*;
import org.keycloak.models.utils.FormMessage;
import org.keycloak.services.resource.RealmResourceProvider;
import org.keycloak.services.resource.RealmResourceProviderFactory;

@Provider
public final class Review implements RealmResourceProviderFactory, RealmResourceProvider {
  private KeycloakSession session;
  public String getId() { return "design"; }
  public void init(Config.Scope config) {}
  public void postInit(KeycloakSessionFactory factory) {}
  public void close() {}
  public Object getResource() { return this; }
  public RealmResourceProvider create(KeycloakSession session) {
    var resource = new Review();
    resource.session = session;
    return resource;
  }

  @GET @Path("{step}") @Produces(MediaType.TEXT_HTML)
  public Response document(@PathParam("step") String step) {
    var context = session.getContext();
    var realm = context.getRealm();
    if (!realm.getName().equals("platfolio")) return Response.status(404).build();
    var client = realm.getClientByClientId("review");
    context.setClient(client);
    var authentication = session.authenticationSessions().createRootAuthenticationSession(realm)
        .createAuthenticationSession(client);
    authentication.setProtocol("openid-connect");
    context.setAuthenticationSession(authentication);
    var user = session.users().getUserByUsername(realm, "reviewer@example.test");
    var form = session.getProvider(LoginFormsProvider.class).setAuthenticationSession(authentication)
        .setActionUri(URI.create("/identity/continue")).setUser(user);
    var spoke = Set.of("first","required","private","provider","hub","unavailable").contains(step);
    // Provide synthetic inputs before Keycloak renders the production theme.
    // Resolve actions locally so that no broker credentials or session URLs
    // can escape to the independently served offline examples.
    form.setAttributeMapper(data -> {
      var props = new Properties();
      props.putAll((Properties)data.get("properties"));
      props.setProperty("platfolioInstallationRole",spoke ? "spoke" : "hub");
      props.setProperty("platfolioSiteOrigin","");
      data.put("properties", props);
      if (step.equals("register")) data.put("passwordRequired",true);
      data.put("client",Map.of("baseUrl","/sign-in","clientId","review"));
      if (spoke) data.put("registrationDisabled",true);
      if (Set.of("github","provider","retry").contains(step))
        data.put("social",Map.of("providers",List.of(Map.of("alias","github",
          "loginUrl","/identity/provider","displayName","Continue with GitHub"))));
      if (step.equals("separate")) data.put("pageRedirectUri","/sign-in?step=resume");
      if (step.equals("verified")) data.put("pageRedirectUri","/marketplace/starter-web/releases/0.1.0");
      if (step.equals("linked")) data.put("pageRedirectUri","/integrations");
      if (step.equals("sent")) data.put("pageRedirectUri","/identity/update-password?step=update");
      return data;
    });
    return switch (step) {
      case "login","private","provider","github","hub" -> form.createLoginUsernamePassword();
      case "invalid" -> form.setErrors(List.of(new FormMessage("username","invalidUserMessage"))).createLoginUsernamePassword();
      case "resume" -> form.setInfo("Returning to Starter Web · 0.1.0").createLoginUsernamePassword();
      case "first" -> form.setInfo("Use the owner email and temporary password shown on your launch record.").createLoginUsernamePassword();
      case "retry" -> form.setError("GitHub sign-in could not finish. Try GitHub again or use your local Platfolio account.").createLoginUsernamePassword();
      case "register" -> form.createRegistration();
      case "verify" -> form.createResponse(UserModel.RequiredAction.VERIFY_EMAIL);
      case "recovery" -> form.createPasswordReset();
      case "required" -> form.setInfo("Choose a new password for Studio Sandbox before continuing setup.").createResponse(UserModel.RequiredAction.UPDATE_PASSWORD);
      case "update" -> form.createResponse(UserModel.RequiredAction.UPDATE_PASSWORD);
      case "timeout" -> form.createLoginExpiredPage();
      case "verified","separate" -> form.setSuccess("emailVerifiedMessage").createInfoPage();
      case "updated" -> form.setSuccess("accountPasswordUpdatedMessage").createInfoPage();
      case "sent" -> form.setSuccess("emailSentMessage").createInfoPage();
      case "linked" -> form.setSuccess("GitHub account verified").createInfoPage();
      case "expired" -> form.setError("This reset link has expired. Request a fresh link to reset your password.").createErrorPage(Response.Status.OK);
      case "error" -> form.setError("Sign-in could not finish. Sign in again to resume your task.").createErrorPage(Response.Status.OK);
      case "unavailable" -> form.setError("This workspace cannot send recovery mail. Contact the local owner to restore mail delivery.").createErrorPage(Response.Status.OK);
      default -> Response.status(404).build();
    };
  }
}
