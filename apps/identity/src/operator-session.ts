/** Session lifetime for the hub and spoke operator realm, in seconds. */
export const operatorSessionSeconds = 30 * 24 * 60 * 60;
export const operatorSessionSettings = {
  rememberMe: true,
  ssoSessionIdleTimeout: operatorSessionSeconds,
  ssoSessionMaxLifespan: operatorSessionSeconds,
  ssoSessionIdleTimeoutRememberMe: operatorSessionSeconds,
  ssoSessionMaxLifespanRememberMe: operatorSessionSeconds,
};
