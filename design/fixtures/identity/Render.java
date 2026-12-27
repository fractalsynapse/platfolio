// Offline rendering only. The Keycloak image supplies FreeMarker and the parent login themes.
import freemarker.cache.*;
import freemarker.core.HTMLOutputFormat;
import freemarker.template.*;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.text.MessageFormat;
import java.util.*;

class Render {
  static Map<String,Object> attribute(String name, String label) {
    return Map.of("name",name, "displayName",label, "required",true,"readOnly",false,
      "multivalued",false, "annotations",Map.of(), "html5DataAnnotations",Map.of(), "validators",Map.of(),
      "autocomplete",name.equals("email") ? "email" : "off");
  }

  static void load(Properties values, InputStream stream) throws Exception {
    if (stream != null) try (var input = new InputStreamReader(stream,StandardCharsets.UTF_8)) { values.load(input); }
  }

  public static void main(String[] args) throws Exception {
    var original = Path.of("apps/identity/themes/platfolio/login");
    var config = new Configuration(Configuration.VERSION_2_3_34);
    config.setOutputFormat(HTMLOutputFormat.INSTANCE);
    config.setDefaultEncoding("UTF-8");
    config.setLocale(Locale.ENGLISH);
    config.setTemplateLoader(new MultiTemplateLoader(new TemplateLoader[]{
      new FileTemplateLoader(original.toFile()), new ClassTemplateLoader(Render.class,"/theme/keycloak/login"),
      new ClassTemplateLoader(Render.class,"/theme/base/login")
    }));
    var props = new Properties();
    var messages = new Properties();
    for (var base : List.of("base","keycloak")) {
      var path = "/theme/"+base+"/login/";
      load(props,Render.class.getResourceAsStream(path+"theme.properties"));
      load(messages,Render.class.getResourceAsStream(path+"messages/messages_en.properties"));
    }
    load(props,Files.newInputStream(original.resolve("theme.properties")));
    load(messages,Files.newInputStream(original.resolve("messages/messages_en.properties")));
    props.setProperty("platfolioInstallationRole","hub");
    props.setProperty("platfolioSiteOrigin","/");
    TemplateMethodModelEx no = values -> false;
    TemplateMethodModelEx msg = values -> {
      String key = values.get(0).toString();
      String text = messages.getProperty(key,key);
      return values.size()==1 ? text : new MessageFormat(text,Locale.ENGLISH).format(values.subList(1,values.size()).toArray());
    };
    var data = new HashMap<String,Object>();
    data.put("lang","en");
    data.put("title","Platfolio · Offline identity preview");
    data.put("properties",props);
    data.put("msg",msg);
    data.put("advancedMsg",msg);
    data.put("kcSanitize",(TemplateMethodModelEx) values -> values.get(0).toString());
    data.put("auth",Map.of("showUsername",no,"showTryAnotherWayLink",no));
    data.put("messagesPerField",Map.of("exists",no,"existsError",no));
    data.put("login",Map.of());
    data.put("client",Map.of("baseUrl","/sign-in"));
    data.put("passwordRequired",true);
    data.put("profile",Map.of("html5DataAnnotations",Map.of(),"attributes",List.of(attribute("email","Email"),attribute("firstName","First name"),attribute("lastName","Last name"))));
    data.put("user",Map.of("email","reviewer@example.test"));
    data.put("url",Map.of("resourcesPath","/identity-assets", "resourcesCommonPath","/identity-assets",
      "ssoLoginInOtherTabsUrl","/sign-in","loginUrl","/sign-in", "loginAction","/identity/continue",
      "loginRestartFlowUrl","/sign-in","loginResetCredentialsUrl","/identity/forgot-password",
      "registrationUrl","/identity/register","registrationAction","/identity/verify-email"));
    for (String sample : args) {
      var parts = sample.split(":");
      String source = parts[0];
      String variant = parts.length == 2 ? parts[1] : "";
      boolean spoke = variant.startsWith("private");
      props.setProperty("platfolioInstallationRole",spoke ? "spoke" : "hub");
      data.put("realm",Map.of("internationalizationEnabled",false, "name","platfolio", "displayName","Platfolio",
        "password",true, "registrationAllowed",!spoke, "loginWithEmailAllowed",true,
        "duplicateEmailsAllowed",false, "registrationEmailAsUsername",true, "rememberMe",false, "resetPasswordAllowed",true));
      if (variant.endsWith("github")) data.put("social",Map.of("providers",List.of(Map.of(
        "alias","github","loginUrl","/identity/provider","displayName","Continue with GitHub"))));
      else data.remove("social");
      data.put("pageId",source.replace(".ftl",""));
      boolean error = source.equals("error.ftl");
      if (error || source.equals("info.ftl")) data.put("message",Map.of("type",error?"error":"success",
        "summary",error?"This link has expired. Sign in to try again.":"Your password has been updated."));
      else data.remove("message");
      var html = new StringWriter();
      config.getTemplate(source).process(data,html);
      // Remove the upstream session poller, provider actions, imports and form event handlers.
      String out = html.toString().replaceAll("(?s)<script[^>]*>.*?</script>","")
        .replaceAll(" on[a-z]+=\\\"[^\\\"]*\\\"","").replace("href=\"//","href=\"/")
        .replaceAll("(?m)^[ \\t]+$","").replaceAll("\\n{2,}","\n");
      Files.writeString(Path.of("design/fixtures/identity/"+source.replace(".ftl",variant.isEmpty() ? ".html" : "-"+variant+".html")),out.replaceAll("(?m)[ \t]+$","").strip()+"\n");
    }
  }
}
