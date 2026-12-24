import { webSessionIdleSeconds } from '../../../packages/web-session/src/policy.ts';

/** Issuer maximum and browser-cookie retention. The installation enforces the shorter idle window. */
export const operatorSessionSeconds = 30 * 24 * 60 * 60;
export const operatorSessionSettings = {
  rememberMe: true,
  ssoSessionIdleTimeout: webSessionIdleSeconds,
  ssoSessionMaxLifespan: operatorSessionSeconds,
  ssoSessionIdleTimeoutRememberMe: webSessionIdleSeconds,
  ssoSessionMaxLifespanRememberMe: operatorSessionSeconds,
};
