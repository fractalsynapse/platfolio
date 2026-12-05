<#import "template.ftl" as layout>
<@layout.registrationLayout; section>
    <#if section == "header">
        ${msg("platfolioSignInExpired")}
    <#elseif section == "form">
        <p>${msg("platfolioSignInExpiredHelp")}</p>
        <a id="loginRestartLink" class="ui-workspace-primary ui-hit-primary" href="${url.loginRestartFlowUrl}">${msg("platfolioResumeSignIn")}</a>
    </#if>
</@layout.registrationLayout>
