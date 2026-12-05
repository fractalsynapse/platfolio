<#macro content>
    <#if (properties.platfolioSiteOrigin!"")?has_content>
        <nav class="platfolio-auth-footer" aria-label="Platfolio">
            <a href="${properties.platfolioSiteOrigin}">${msg("platfolioBackToSite")}</a>
            <a href="${properties.platfolioSiteOrigin}/docs">Help and documentation</a>
        </nav>
    </#if>
</#macro>
