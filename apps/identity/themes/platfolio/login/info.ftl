<#import "template.ftl" as layout>
<#import "identity-actions.ftl" as identity>
<#assign verificationHeader = msg("confirmEmailAddressVerificationHeader")>
<#assign confirmingEmail = (messageHeader!"") == "confirmEmailAddressVerificationHeader" ||
    (messageHeader!"") == verificationHeader || (!messageHeader?? && message.summary == verificationHeader)>

<@layout.registrationLayout displayMessage=false; section>
    <#if section == "header">
        <#if messageHeader??>${msg(messageHeader)}<#else>${message.summary}</#if>
    <#elseif section == "form">
        <#if messageHeader??><p>${message.summary}</p></#if>
        <#if requiredActions??>
            <ul><#list requiredActions as action><li>${msg("requiredAction." + action)}</li></#list></ul>
        </#if>
        <#if !skipLink??>
            <div id="kc-info-message" class="platfolio-auth-actions">
                <#if pageRedirectUri?has_content>
                    <a class="ui-workspace-primary ui-hit-primary" href="${pageRedirectUri}">${msg(confirmingEmail?then("platfolioVerifyAddress", "platfolioContinue"))}</a>
                <#elseif actionUri?has_content>
                    <a class="ui-workspace-primary ui-hit-primary" href="${actionUri}">${msg(confirmingEmail?then("platfolioVerifyAddress", "platfolioContinue"))}</a>
                <#else>
                    <@identity.signIn label=msg("backToLogin")/>
                </#if>
            </div>
        </#if>
    </#if>
</@layout.registrationLayout>
