<#import "template.ftl" as layout>
<#import "user-profile-commons.ftl" as profileFields>
<#import "register-commons.ftl" as registration>

<#macro newPassword field label>
    <div class="${properties.kcFormGroupClass!}">
        <label for="${field}" class="${properties.kcLabelClass!}">${label}</label>
        <div class="${properties.kcInputGroup!}" dir="ltr">
            <input type="password" id="${field}" name="${field}" autocomplete="new-password" required
                   class="${properties.kcInputClass!}"
                   <#if messagesPerField.existsError(field)>aria-invalid="true" aria-describedby="input-error-${field}"</#if>>
            <button class="${properties.kcFormPasswordVisibilityButtonClass!}" type="button" aria-label="${msg('showPassword')}"
                    aria-controls="${field}" data-password-toggle
                    data-icon-show="${properties.kcFormPasswordVisibilityIconShow!}"
                    data-icon-hide="${properties.kcFormPasswordVisibilityIconHide!}"
                    data-label-show="${msg('showPassword')}" data-label-hide="${msg('hidePassword')}">
                <i class="${properties.kcFormPasswordVisibilityIconShow!}" aria-hidden="true"></i>
            </button>
        </div>
        <#if messagesPerField.existsError(field)>
            <span id="input-error-${field}" class="${properties.kcInputErrorMessageClass!}" aria-live="polite">
                ${kcSanitize(messagesPerField.get(field))?no_esc}
            </span>
        </#if>
    </div>
</#macro>

<@layout.registrationLayout displayMessage=messagesPerField.exists('global'); section>
    <#if section == "header">
        ${msg("registerTitle")}
    <#elseif section == "form">
        <p class="ui-workspace-meta">${msg("platfolioRegistrationVerify")}</p>
        <form id="kc-register-form" class="${properties.kcFormClass!}" action="${url.registrationAction}" method="post">
            <@profileFields.userProfileFormFields; callback, attribute></@profileFields.userProfileFormFields>
            <#if passwordRequired??>
                <@newPassword field="password" label=msg("password")/>
                <@newPassword field="password-confirm" label=msg("passwordConfirm")/>
            </#if>
            <@registration.termsAcceptance/>
            <#if recaptchaRequired?? && (recaptchaVisible!false)>
                <div class="g-recaptcha" data-size="compact" data-sitekey="${recaptchaSiteKey}" data-action="${recaptchaAction}"></div>
            </#if>
            <div class="${properties.kcFormButtonsClass!}">
                <#if recaptchaRequired?? && !(recaptchaVisible!false)>
                    <script>
                        function onSubmitRecaptcha() { document.getElementById("kc-register-form").requestSubmit(); }
                    </script>
                    <button class="ui-workspace-primary ui-hit-primary g-recaptcha" type="submit"
                            data-sitekey="${recaptchaSiteKey}" data-action="${recaptchaAction}" data-callback="onSubmitRecaptcha">${msg("doRegister")}</button>
                <#else>
                    <button class="ui-workspace-primary ui-hit-primary" type="submit">${msg("doRegister")}</button>
                </#if>
                <a href="${url.loginUrl}">${msg("backToLogin")}</a>
            </div>
        </form>
        <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
    </#if>
</@layout.registrationLayout>
