<#import "template.ftl" as layout>
<#import "identity-actions.ftl" as identity>

<@layout.registrationLayout displayMessage=false; section>
    <#if section == "header">
        ${msg("platfolioIdentityError")}
    <#elseif section == "form">
        <div id="kc-error-message">
            <p>${kcSanitize(message.summary)?no_esc}</p>
            <#if traceId??><p class="ui-workspace-meta" id="traceId">${msg("traceIdSupportMessage", traceId)}</p></#if>
            <#if !skipLink??><@identity.signIn label=msg("backToLogin")/></#if>
        </div>
    </#if>
</@layout.registrationLayout>
