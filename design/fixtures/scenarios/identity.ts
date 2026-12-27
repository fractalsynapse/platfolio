// Local equivalents of emailed links and broker returns. No account or token is issued.
const release = '/marketplace/starter-web/releases/0.1.0';
const owner = '/dashboard/setup';
export const identityStudies = {
  verified: {path:'/identity/action-result',heading:'Email verified',next:release,action:'Continue to Starter Web'},
  separate: {path:'/identity/action-result',heading:'Email verified',next:'/sign-in?step=resume',action:'Sign in to continue'},
  expired: {path:'/identity/auth-error',heading:'This reset link has expired',message:'Request a fresh link to reset your password.',next:'/identity/forgot-password?step=recovery',action:'Request a new reset link'},
  error: {path:'/identity/auth-error',message:'Sign-in could not finish. Sign in again to resume your task.'},
  first: {path:'/sign-in',heading:'Sign in to Studio Sandbox',message:'Use the owner email and temporary password shown on your launch record.',next:'/identity/update-password?step=required'},
  invalid: {path:'/sign-in',message:'Sign-in failed. Check your email and password or request a reset link.',next:release},
  timeout: {path:'/identity/session-expired'},
  register: {path:'/identity/register',next:'/identity/verify-email?step=verify'},
  updated: {path:'/identity/action-result',next:'/sign-in',action:'Back to sign in'},
  update: {path:'/identity/update-password',next:'/identity/action-result?step=updated'},
  required: {path:'/identity/update-password',message:'Choose a new password for Studio Sandbox before continuing setup.',next:owner},
  verify: {path:'/identity/verify-email',message:'Open the verification link in this browser or sign in again on another device.',action:'Open verification link',next:'/identity/action-result?step=verified'},
  sent: {path:'/identity/action-result',heading:'Check your email',action:'Open reset link',next:'/identity/update-password?step=update'},
  recovery: {path:'/identity/forgot-password',next:'/identity/action-result?step=sent'},
  unavailable: {path:'/identity/auth-error',heading:'Password recovery unavailable',message:'This workspace cannot send recovery mail. Contact the local owner to restore mail delivery.',next:'/sign-in?step=private',action:'Back to sign in'},
  resume: {path:'/sign-in',message:'Returning to Starter Web · 0.1.0',next:release},
  retry: {path:'/sign-in',github:true,message:'GitHub sign-in could not finish. Try GitHub again or use your local Platfolio account.'},
  github: {path:'/sign-in',github:true},
  linked: {path:'/identity/action-result',heading:'GitHub account verified',action:'Continue to integrations',next:'/integrations'},
  private: {path:'/sign-in',heading:'Sign in to Studio Platform'},
  provider: {path:'/sign-in',github:true,heading:'Sign in to Studio Platform'},
  hub: {path:'/sign-in',hub:true,heading:'Sign in to Studio Platform'},
} as const;

export interface Example {
  path:string;
  next?:string;
  heading?:string;
  action?:string;
  message?:string;
  github?:boolean;
  hub?:boolean;
}
export function identityExample(step:string,path:string): Example | undefined {
  if (!Object.hasOwn(identityStudies,step)) return;
  const example = identityStudies[step as keyof typeof identityStudies];
  if (example.path===path) return example;
}
