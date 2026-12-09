<#macro signIn label>
    <#if (properties.platfolioSiteOrigin!"")?has_content>
        <a class="ui-workspace-primary ui-hit-primary" href="${properties.platfolioSiteOrigin}/sign-in">${label}</a>
    <#elseif (client.baseUrl)?has_content>
        <a class="ui-workspace-primary ui-hit-primary" href="${client.baseUrl}">${label}</a>
    </#if>
</#macro>
