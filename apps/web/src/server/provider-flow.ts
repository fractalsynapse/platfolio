import { redirect } from './session.ts';

export function openProviderFlow(href: string | undefined) {
  const target = href && URL.parse(href);
  if (target && target.protocol === 'https:' && !target.username && !target.password) return redirect(target);
}
