export function federationTitle(action: string, state: string) {
  const enable = action === 'enable_hub_sign_in';
  const verified = state === 'succeeded';
  return verified ? enable ? 'Hub sign-in is ready' : 'Hub sign-in disabled' : enable ? 'Register hub sign-in' : 'Disable hub sign-in';
}
