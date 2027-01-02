import type { APIContext } from 'astro';
import { safeDestination } from './session.ts';

type Step = 'target' | 'services';
interface SetupReturn {
  href: string;
  pathname: string;
  step: Step;
  label: string;
}
type Location = Pick<APIContext, 'cookies' | 'request' | 'url'> & Partial<Pick<APIContext,'locals'>>;
const cookiePath = (location:Location,teamPath:string) => (location.locals?.cookiePathPrefix ?? '') + teamPath;
const cookie = (step: Step) => 'platfolio-deployment-setup-' + step;

export function deploymentSetupReturn(candidate: string | null | undefined, teamPath: string): SetupReturn | undefined {
  const href = safeDestination(candidate ?? null, '');
  if (!href || href !== candidate || !href.startsWith(teamPath + '/apps/')) return;
  const separator = href.indexOf('?');
  if (separator < 0) return;
  const pathname = href.slice(0, separator);
  const relative = pathname.slice(teamPath.length);
  if (!/^\/apps\/[a-z0-9][a-z0-9-]*\/environments\/(?:production|staging)\/configuration$/.test(relative)) return;

  const parameters = new URLSearchParams(href.slice(separator + 1));
  const step = parameters.get('setup');
  if (step !== 'target' && step !== 'services') return;
  const review = parameters.get('fromPlan');
  if (review !== null && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(review)) return;
  if (parameters.size !== (review ? 2 : 1)) return;

  return { href, pathname, step, label: step === 'target' ? 'Return to app and target' : 'Return to workspace services' };
}

export function rememberDeploymentSetup(location: Location, teamPath: string, step?: Step) {
  if (location.request.method !== 'GET') return;
  const setup = deploymentSetupReturn(location.url.searchParams.get('from'), teamPath);
  if (!setup || (step && setup.step !== step)) return;
  location.cookies.set(cookie(setup.step), setup.href, {
    path: cookiePath(location,teamPath), httpOnly: true, sameSite: 'lax', secure: location.url.protocol === 'https:', maxAge: 20 * 60,
  });
}

export function readDeploymentSetup(location: Location, teamPath: string, step?: Step) {
  const read = (tab: Step) => {
    const setup = deploymentSetupReturn(location.cookies.get(cookie(tab))?.value, teamPath);
    if (setup?.step === tab) return setup;
  };
  return step ? read(step) : read('target') ?? read('services');
}

export function clearDeploymentSetup(location: Location, teamPath: string) {
  const step = location.url.searchParams.get('setup');
  if (step !== 'target' && step !== 'services') return;
  const setup = readDeploymentSetup(location, teamPath, step);
  if (setup?.pathname === location.url.pathname) location.cookies.delete(cookie(step), { path: cookiePath(location,teamPath) });
}
