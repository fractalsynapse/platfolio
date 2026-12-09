<#-- Adapted from Keycloak 26.8.2 theme/base/login/login.ftl, licensed under Apache-2.0. -->
<#import "template.ftl" as layout>
<#import "passkeys.ftl" as passkeys>
<#assign isHub = (properties.platfolioInstallationRole!"") == "hub">
<#assign showRegistration = (isHub || realm.registrationAllowed) && realm.name == "platfolio" && !registrationDisabled?? && !usernameHidden??>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('username','password'); section>
    <#if section = "header">
        ${msg("loginAccountTitle")}
    <#elseif section = "form">
        <p class="ui-workspace-meta auth-description">${msg(isHub?then("platfolioHubSignIn", "platfolioPrivateSignIn"))}</p>
        <div id="kc-form">
          <div id="kc-form-wrapper">
            <#if realm.password>
                <form id="kc-form-login" onsubmit="login.disabled = true; return true;" action="${url.loginAction}" method="post">
                    <#if !usernameHidden??>
                        <div class="${properties.kcFormGroupClass!}">
                            <label for="username" class="${properties.kcLabelClass!}"><#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if></label>

                            <input tabindex="2" id="username" class="${properties.kcInputClass!}" name="username" value="${(login.username!'')}"  type="text"
                                   autofocus autocomplete="${(enableWebAuthnConditionalUI?has_content)?then('username webauthn', 'username')}"
                                   aria-invalid="<#if messagesPerField.existsError('username','password')>true</#if>"
                                   dir="ltr"
                            />

                            <#if messagesPerField.existsError('username','password')>
                                <span id="input-error" class="${properties.kcInputErrorMessageClass!}" aria-live="polite">
                                        ${kcSanitize(messagesPerField.getFirstError('username','password'))?no_esc}
                                </span>
                            </#if>

                        </div>
                    </#if>

                    <div class="${properties.kcFormGroupClass!}">
                        <label for="password" class="${properties.kcLabelClass!}">${msg("password")}</label>

                        <div class="${properties.kcInputGroup!}" dir="ltr">
                            <input tabindex="3" id="password" class="${properties.kcInputClass!}" name="password" type="password" autocomplete="current-password"
                                   aria-invalid="<#if messagesPerField.existsError('username','password')>true</#if>"
                            />
                            <button class="${properties.kcFormPasswordVisibilityButtonClass!}" type="button" aria-label="${msg("showPassword")}"
                                    aria-controls="password" data-password-toggle tabindex="4"
                                    data-icon-show="${properties.kcFormPasswordVisibilityIconShow!}" data-icon-hide="${properties.kcFormPasswordVisibilityIconHide!}"
                                    data-label-show="${msg('showPassword')}" data-label-hide="${msg('hidePassword')}">
                                <i class="${properties.kcFormPasswordVisibilityIconShow!}" aria-hidden="true"></i>
                            </button>
                        </div>

                        <#if usernameHidden?? && messagesPerField.existsError('username','password')>
                            <span id="input-error" class="${properties.kcInputErrorMessageClass!}" aria-live="polite">
                                    ${kcSanitize(messagesPerField.getFirstError('username','password'))?no_esc}
                            </span>
                        </#if>

                    </div>

                    <div id="kc-form-options" class="${properties.kcFormGroupClass!} ${properties.kcFormSettingClass!}">
                        <#if realm.rememberMe && !usernameHidden??>
                            <div class="checkbox">
                                <label>
                                    <input tabindex="5" id="rememberMe" name="rememberMe" type="checkbox"<#if login.rememberMe?? || realm.name == "platfolio"> checked</#if>> ${msg("rememberMe")}
                                </label>
                            </div>
                        </#if>
                        <a tabindex="6" id="kc-forgot-password"
                           href="<#if realm.resetPasswordAllowed>${url.loginResetCredentialsUrl}<#else>#kc-recovery-help</#if>">${msg("doForgotPassword")}</a>
                    </div>

                    <div id="kc-form-buttons" class="${properties.kcFormButtonsClass!}">
                        <input type="hidden" id="id-hidden-input" name="credentialId" <#if auth.selectedCredential?has_content>value="${auth.selectedCredential}"</#if>/>
                        <input tabindex="7" class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!} ${properties.kcButtonLargeClass!}" name="login" id="kc-login" type="submit" value="${msg("doLogIn")}"/>
                    </div>
                </form>
                <#if !isHub>
                    <p id="platfolio-hub-denied" class="platfolio-auth-notice" role="status" hidden>${msg("platfolioHubLinkRequired")}</p>
                    <p id="platfolio-hub-option" hidden><a id="platfolio-hub-link" class="ui-workspace-primary" href="#">${msg("platfolioContinueWithHub")}</a></p>
                    <script type="module" src="${url.resourcesPath}/js/hub-sign-in.js"></script>
                </#if>
                <#if !realm.resetPasswordAllowed>
                    <section id="kc-recovery-help" class="platfolio-auth-notice platfolio-auth-help" tabindex="-1" aria-labelledby="kc-recovery-title">
                        <h2 id="kc-recovery-title">${msg("emailForgotTitle")}</h2>
                        <p>${msg("platfolioRecoveryEmailUnavailable")}</p>
                        <p>${msg("platfolioRecoveryOwnerHelp")}</p>
                    </section>
                </#if>
                <#if showRegistration>
                    <p id="kc-registration-container">
                        <span>${msg("platfolioNewAccount")}</span>
                        <a tabindex="8" id="kc-register" href="<#if realm.registrationAllowed>${url.registrationUrl}<#else>#kc-registration-help</#if>">${msg("doRegister")}</a>
                    </p>
                    <#if !realm.registrationAllowed>
                        <section id="kc-registration-help" class="platfolio-auth-notice platfolio-auth-help" tabindex="-1" aria-labelledby="kc-registration-title">
                            <h2 id="kc-registration-title">${msg("registerTitle")}</h2>
                            <p>${msg("platfolioRegistrationUnavailable")}</p>
                        </section>
                    </#if>
                </#if>
            </#if>
            </div>
        </div>
        <@passkeys.conditionalUIData />
        <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
    <#elseif section = "socialProviders" >
        <#if realm.password && social?? && social.providers?has_content>
            <div id="kc-social-providers" class="${properties.kcFormSocialAccountSectionClass!}">
                <hr/>
                <h2>${msg("identity-provider-login-label")}</h2>

                <ul class="${properties.kcFormSocialAccountListClass!} <#if social.providers?size gt 3>${properties.kcFormSocialAccountListGridClass!}</#if>">
                    <#list social.providers as p>
                        <li>
                            <a data-once-link data-disabled-class="${properties.kcFormSocialAccountListButtonDisabledClass!}" id="social-${p.alias}"
                                    class="${properties.kcFormSocialAccountListButtonClass!} <#if social.providers?size gt 3>${properties.kcFormSocialAccountGridItem!}</#if>"
                                    type="button" href="${p.loginUrl}">
                                <#if p.iconClasses?has_content>
                                    <i class="${properties.kcCommonLogoIdP!} ${p.iconClasses!}" aria-hidden="true"></i>
                                    <span class="${properties.kcFormSocialAccountNameClass!} kc-social-icon-text">${p.displayName!}</span>
                                <#else>
                                    <span class="${properties.kcFormSocialAccountNameClass!}">${p.displayName!}</span>
                                </#if>
                            </a>
                        </li>
                    </#list>
                </ul>
            </div>
        </#if>
    </#if>

</@layout.registrationLayout>
