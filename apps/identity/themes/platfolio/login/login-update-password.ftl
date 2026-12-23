<#import "template.ftl" as layout>
<#import "password-commons.ftl" as passwordCommons>

<#macro passwordField id label field autofocus=false>
    <div class="platfolio-auth-field">
        <label for="${id}" class="${properties.kcLabelClass!}">${msg(label)}</label>
        <div class="platfolio-auth-password" dir="ltr">
            <input class="${properties.kcInputClass!}" type="password" id="${id}" name="${id}"
                autocomplete="new-password" required <#if autofocus>autofocus</#if>
                <#if messagesPerField.existsError(field)>aria-invalid="true" aria-describedby="${id}-error"</#if>>
            <button type="button" class="ui-workspace-secondary ui-hit-primary" aria-controls="${id}"
                aria-label="${msg('showPassword')}" data-password-toggle
                data-label-show="${msg('showPassword')}" data-label-hide="${msg('hidePassword')}"
                data-icon-show="password-show" data-icon-hide="password-hide">
                <span class="password-show">
                    <span data-show>${msg("platfolioShowPassword")}</span>
                    <span data-hide>${msg("platfolioHidePassword")}</span>
                </span>
            </button>
        </div>
        <#if messagesPerField.existsError(field)>
            <p class="platfolio-auth-error" id="${id}-error" role="alert">${kcSanitize(messagesPerField.get(field))?no_esc}</p>
        </#if>
    </div>
</#macro>

<#assign siteOrigin = properties.platfolioSiteOrigin!''>
<#assign privateWorkspace = (properties.platfolioInstallationRole!'') == 'spoke'>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('password', 'password-confirm'); section>
    <#if section == "header">
        ${msg("updatePasswordTitle")}
    <#elseif section == "form">
        <form id="kc-passwd-update-form" class="platfolio-auth-form" method="post" action="${url.loginAction}">
            <@passwordField id="password-new" label="passwordNew" field="password" autofocus=true />
            <@passwordField id="password-confirm" label="passwordConfirm" field="password-confirm" />
            <@passwordCommons.logoutOtherSessions />
            <div class="platfolio-auth-actions password-actions">
                <button class="ui-workspace-primary ui-hit-primary" type="submit" name="login">${msg("platfolioSaveNewPassword")}</button>
                <#if isAppInitiatedAction??>
                    <button class="ui-workspace-secondary ui-hit-primary" name="cancel-aia" value="true"
                        type="submit" formnovalidate>${msg("doCancel")}</button>
                </#if>
            </div>
        </form>
        <aside class="password-workspace">
            <h2>${msg(privateWorkspace?then('platfolioPrivateWorkspace', 'loginTitle'))}</h2>
            <#if siteOrigin?has_content>
                <dl>
                    <dt>${msg("platfolioWorkspaceAddress")}</dt>
                    <dd>${siteOrigin?remove_beginning("https://")?remove_beginning("http://")}</dd>
                </dl>
            </#if>
        </aside>
        <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
    </#if>
</@layout.registrationLayout>
