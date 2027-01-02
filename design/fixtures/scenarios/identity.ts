// Local equivalents of emailed links and broker returns. No account or token is issued.
const release = '/marketplace/starter-web/releases/0.1.0';
const owner = '/dashboard/setup';
export const identityStudies = {
  verified: { path: '/identity/action-result', next: release },
  separate: { path: '/identity/action-result', next: '/sign-in?step=resume' },
  expired: { path: '/identity/auth-error', next: '/identity/forgot-password?step=recovery' },
  error: { path: '/identity/auth-error' },
  first: { path: '/sign-in', next: '/identity/update-password?step=required' },
  invalid: { path: '/sign-in', next: release },
  timeout: { path: '/identity/session-expired' },
  register: { path: '/identity/register', next: '/identity/verify-email?step=verify' },
  updated: { path: '/identity/action-result', next: '/sign-in' },
  update: { path: '/identity/update-password', next: '/identity/action-result?step=updated' },
  required: { path: '/identity/update-password', next: owner },
  verify: { path: '/identity/verify-email', next: '/identity/action-result?step=verified' },
  sent: { path: '/identity/action-result', next: '/identity/update-password?step=update' },
  recovery: { path: '/identity/forgot-password', next: '/identity/action-result?step=sent' },
  unavailable: { path: '/identity/auth-error', next: '/sign-in?step=private' },
  resume: { path: '/sign-in', next: release },
  retry: { path: '/sign-in' },
  github: { path: '/sign-in' },
  linked: { path: '/identity/action-result', next: '/integrations' },
  private: { path: '/sign-in', next: '/dashboard' },
  provider: { path: '/sign-in', next: '/dashboard' },
  hub: { path: '/sign-in', next: '/dashboard', hub: true },
} as const;

export interface Example {
  path: string;
  next?: string;
  hub?: boolean;
}
export function identityExample(step: string, path: string): Example | undefined {
  if (!Object.hasOwn(identityStudies, step)) return;
  const example = identityStudies[step as keyof typeof identityStudies];
  if (example.path === path) return example;
}

// Each named document maps to a concrete Keycloak form context. The same
// context can be entered at the start of a workflow or via a continuation.
export const initialIdentity = {
  '/sign-in': 'login',
  '/identity/register': 'register',
  '/identity/verify-email': 'verify',
  '/identity/forgot-password': 'recovery',
  '/identity/update-password': 'update',
  '/identity/action-result': 'updated',
  '/identity/session-expired': 'timeout',
  '/identity/auth-error': 'error',
} as const;
export const contexts = {
  ...initialIdentity,
  ...Object.fromEntries(Object.keys(identityStudies).map((step) => [step, step])),
};
export function formContext(path: keyof typeof initialIdentity, step: string) {
  return identityExample(step, path) ? step : initialIdentity[path];
}

export type LoginFailure='credentials-rejected'|'session-expired'|'access-denied';
// The issuer can fail before or after an unsuccessful attempt to resume a
// release. Only the latter has a continuation to carry through recovery.
export function loginFailure(step:string,event?:string) {
  if (step!=='login' && step!=='invalid') return;
  const resume=step==='invalid';
  if (event==='credentials-rejected' && !resume) return identityStudies.invalid.path+'?step=invalid';
  if (event==='session-expired') return identityStudies.timeout.path+(resume?'?step=timeout':'');
  if (event==='access-denied') return identityStudies.error.path+(resume?'?step=error':'');
}

// A standalone realm has no client task to resume. Only default contexts
// have a standalone address. Preserve errors, receipts and provider returns.
export function standaloneAddress(path:string,search:string) {
  if (!Object.hasOwn(initialIdentity,path)) return;
  const step=initialIdentity[path as keyof typeof initialIdentity];
  if (['register','recovery','verify','update','updated'].includes(step) && search==='?step='+step)
    return path;
}
