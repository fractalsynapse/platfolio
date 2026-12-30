// Independent actions for the ordinary web bundle. The scenario selects a task,
// never DOM from the preview. Do not import initialControls or write browser state.
import type { Locator, Page } from '@playwright/test';
import type { Screen } from '../../../viewer/catalog/index.ts';
import { attachScreenshot, feedbackReady, settledInputs } from './ready.ts';

export const regions = {
  search: 'header',
  account: 'header',
  switcher: 'header',
  feedback: 'dock',
  disclosure: 'content',
  upload: 'content',
  mail: 'content',
  capacity: 'content',
  scroll: 'content',
  service: 'content',
  workspace: 'content',
  app: 'content',
  edition: 'content',
  marketplace: 'content',
  'agent-key': 'content',
  allocation: 'page',
  shortlist: 'content',
  hostname: 'content',
  credential: 'content',
  support: 'content',
  authorize: 'content',
  rejection: 'content',
  role: 'content',
  outcome: 'outcome',
  route: 'content',
} as const;

export function invalidPolicy(s: Screen) {
  const p = s.parity;
  if (p === undefined) return;
  if (
    !p ||
    typeof p.journey !== 'string' ||
    !Object.hasOwn(regions, p.journey) ||
    typeof p.reason !== 'string' ||
    !p.reason.trim() ||
    Object.keys(p).some((k) => !['region', 'journey', 'reason', 'exception'].includes(k))
  )
    return 'Expected a named parity journey, region and reason';
  const expected =
    p.journey === 'disclosure' && s.scenario === 'managed-public'
      ? 'page'
      : regions[p.journey as keyof typeof regions];
  const allowed: Record<string, string> = {
    mail: 'synthetic-password',
    account: 'synthetic-password',
    feedback: 'chat-registration',
    authorize: 'provider-handoff',
  };
  if (p.exception !== undefined && p.exception !== allowed[p.journey])
    return 'Invalid fixture exception for ' + p.journey;
  if (p.region !== expected) return 'Expected ' + expected + ' for ' + p.journey;
}

async function feedbackTask(page: Page, scenario: string, steps: string[]) {
  const mode = scenario.replace(/^report-/, '');
  const widget = page.frameLocator('[data-region=dock] [data-dock-app=feedback]');
  await page.locator('[data-feedback-toggle]').click();
  steps.push('Open Feedback');
  if (mode === 'rejected') return feedbackReady(page, scenario);
  await widget.locator('[data-feedback-submit] button[type=submit]:enabled').waitFor();
  if (['feedback', 'feedback-submit', 'dock', 'form'].includes(mode)) return;
  if (
    [
      'files',
      'upload-retry',
      'failed',
      'sent',
      'metadata',
      'unsupported',
      'unavailable',
      'dock-attachment',
      'redacted',
      'expand',
      'preview',
      'dock-preview',
    ].includes(mode)
  ) {
    await widget.locator('textarea').fill('DNS verification status disappears after I reopen Domains');
    await widget.locator('textarea').blur();
    steps.push('Enter report');
    if (['files', 'upload-retry', 'dock-attachment'].includes(mode)) {
      await widget.locator('input[type=file]').setInputFiles({
        name: 'domain-details.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('CNAME preview.studio.example'),
      });
      steps.push('Attach local example');
    }
    if (['failed', 'upload-retry', 'sent'].includes(mode)) {
      await widget.locator('[data-feedback-submit] button[type=submit]').click();
      steps.push('Submit report');
    }
    if (
      ['unsupported', 'unavailable'].includes(mode) &&
      (await page.locator('[data-capture-host]').isEnabled())
    )
      throw Error('Browser supports capture. The preview simulates a missing capability.');
    if (['redacted', 'dock-attachment', 'expand', 'preview', 'dock-preview'].includes(mode)) {
      // Never request access to a workstation display.
      const capture = page.locator('[data-capture-host]');
      if (
        !(await page.evaluate(
          () =>
            Object.hasOwn(navigator, 'mediaDevices') &&
            !!(navigator.mediaDevices as MediaDevices & { synthetic?: boolean })?.synthetic,
        ))
      )
        throw Error('Refusing to access a real display');
      await capture.click();
      await page.locator('[data-capture-preview]').waitFor();
      steps.push('Capture the synthetic tab through the product redaction pipeline');
      if (mode === 'expand') await page.locator('[data-zoom-capture]').click();
      if (['redacted', 'dock-attachment'].includes(mode)) {
        await attachScreenshot(page);
        steps.push('Approve the masked capture');
      }
    }
  } else {
    await widget.locator('[data-feedback-tab=list]').click();
    steps.push('Open report list');
    if (!['list', 'mine', 'dock-list'].includes(mode)) {
      await widget.locator('[data-feedback-list] article button').first().click();
      steps.push('Open report');
      if (['allocate', 'reserve', 'dock-reserve', 'choose', 'free', 'changed'].includes(mode)) {
        const amount = widget.locator('[data-feedback-list] input[type=number]');
        await amount.fill(mode === 'free' ? '1' : mode === 'choose' ? '2' : '3');
        steps.push('Choose credit amount');
        if (mode.includes('reserve') || mode === 'changed') {
          await amount.press('Enter');
          steps.push('Submit reservation');
        }
      }
    }
  }
  await feedbackReady(page, scenario);
}

// Filling a field or pressing a button may auto-scroll even without a user
// scroll. Match the screenshot origin used by the entry/control capture.
async function top(page: Page) {
  await page.locator('main').evaluate((main) => {
    for (let owner = main.parentElement; owner; owner = owner.parentElement)
      if (owner.scrollTop) owner.scrollTo({ top: 0, behavior: 'instant' });
  });
}

export async function follow(page: Page, screen: Screen, steps: string[], saveBallot: () => Promise<void>) {
  const policy = screen.parity!,
    scenario = screen.scenario!;
  const invalid = invalidPolicy(screen);
  if (invalid) throw Error(invalid);
  const { region, journey } = policy;
  const root = page.locator('[data-region="' + region + '"]');
  await page.locator('astro-island[client="load"][ssr]').first().waitFor({ state: 'detached' });
  await root.waitFor({ state: 'attached' });
  steps.push(journey + ' @' + region);
  const action = async (label: string, target: Locator) => {
    await target.click();
    steps.push(label);
  };
  const field = (key: string) => root.locator('[name="' + key + '"]:not([type=hidden])').first();
  const edit = async (key: string, value: string, optional = false) => {
    const input = field(key);
    if (optional && !(await input.count())) return;
    const details = input.locator('xpath=ancestor::details[not(@open)][1]');
    if (await details.count()) await action('Expand options', details.locator(':scope > summary'));
    if (await input.evaluate((e) => e.localName === 'select')) await input.selectOption(value);
    else await input.fill(value);
    steps.push('Edit ' + key);
    if (
      (await details.count()) === 0 &&
      (key === 'slug' || key === 'composePath') &&
      !['app-invalid', 'app-detected'].includes(scenario)
    ) {
      const summary = input.locator('xpath=ancestor::details[1]/summary');
      if (await summary.count()) await action('Close options', summary);
    }
  };
  const draft = async (fields: Record<string, string>) => {
    for (const [key, value] of Object.entries(fields)) await edit(key, value);
  };
  const submit = async (key: string) => {
    const form = field(key).locator('xpath=ancestor::form[1]');
    await action('Submit ' + key, form.locator('button[type=submit],button:not([type])').first());
  };
  const scroll = async (item: Locator, block: ScrollLogicalPosition = 'start') => {
    await item.evaluate((el, b) => el.scrollIntoView({ block: b, behavior: 'instant' }), block);
    steps.push('Scroll to selection');
  };
  const focus = async (key: string) => {
    await field(key).focus();
    steps.push('Focus ' + key);
  };
  let keepFocus = false;
  switch (journey) {
    case 'search': {
      await action('Open search', root.locator('.search-trigger'));
      const scope = {
        'search-current-team': 'team',
        'search-marketplace': 'marketplace',
        'search-installation': 'installation',
      }[scenario as string];
      if (scope) {
        await root.locator('.workspace-search select').selectOption(scope);
        steps.push('Choose ' + scope);
      }
      if (scenario !== 'search') {
        const query =
          scenario === 'search-no-results'
            ? 'No such service'
            : scenario === 'search-marketplace'
              ? 'Field Notes'
              : 'Workbench';
        await root.locator('.workspace-search input').fill(query);
        steps.push('Search for ' + query);
      }
      keepFocus = true;
      break;
    }
    case 'account':
      if (policy.exception === 'synthetic-password') {
        await page.locator('[data-smtp-settings] input[name=password]').fill('example-only');
        steps.push('Type synthetic SMTP password');
        await top(page);
      }
      await action('Open account', root.locator('details.account-menu summary').first());
      break;
    case 'switcher':
      await action('Open workspace selector', root.locator('details.link-disclosure summary').first());
      break;
    case 'disclosure':
      await action(
        'Expand details',
        root
          .locator(
            scenario === 'managed-public'
              ? 'details.release-verification > summary'
              : 'details:has(summary):not(:has(a)) > summary',
          )
          .first(),
      );
      break;
    case 'feedback':
      await feedbackTask(page, scenario, steps);
      keepFocus = true;
      break;
    case 'mail': {
      const password = root.locator('[data-smtp-settings] input[name=password]');
      await password.fill('example-only');
      steps.push('Type synthetic SMTP password');
      if (['admin-hub-mail', 'admin-relay', 'admin-relay-status'].includes(scenario)) {
        await scroll(root.locator('#mail'));
        if (scenario === 'admin-relay') {
          await edit('host', 'mail.studio.example');
          keepFocus = true;
        }
      }
      break;
    }
    case 'scroll':
      if (scenario === 'commerce-development-contributor') {
        await root.locator('#contributor').evaluate(async (section) => {
          await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          section.scrollIntoView({ block: 'start', behavior: 'instant' });
        });
        steps.push('Scroll to selection');
      } else {
        await scroll(
          root
            .locator(scenario === 'domains-details' ? '.domain-records-block, .domain-records' : '#contributor')
            .first(),
        );
      }
      break;
    case 'capacity':
      await root.locator('#next-quantity').fill('100');
      steps.push('Change capacity');
      keepFocus = true;
      break;
    case 'rejection':
      await focus('reason');
      keepFocus = true;
      break;
    case 'role':
      await edit('role', 'owner');
      break;
    case 'hostname':
      await edit('hostname', scenario === 'domains-add' ? 'preview.studio.example' : 'studio.example.test');
      break;
    case 'workspace':
      if (scenario === 'launch-configure') {
        await edit('name', 'studio-sandbox');
        break;
      }
      {
        const [popup] = await Promise.all([
          page.waitForEvent('popup'),
          action('Open first sign-in', root.locator('button[value=first-sign-in]')),
        ]);
        await popup.waitForLoadState('load');
        await settledInputs(popup, scenario);
        return popup;
      }
    case 'service':
      await draft({
        capability: 'identity',
        version: '2.1.0',
        audience: 'allowed_teams',
        allowedHubTeamIds: 'product-engineering',
        publicDescription: 'Share verified sign-in with approved applications.',
      });
      break;
    case 'upload':
      await field('hostingDefaults').setInputFiles({
        name: 'hosting.yaml',
        mimeType: 'application/yaml',
        buffer: Buffer.from('services: {}\n'),
      });
      steps.push('Select hosting.yaml');
      break;
    case 'app': {
      if (scenario === 'app-edit-label') await edit('variableValue', 'Studio Field Log');
      else if (scenario === 'app-add-variable')
        await draft({ variableName: 'LOG_LEVEL', variableValue: 'info' });
      else if (scenario === 'app-invite') await draft({ address: 'guest@studio.example', role: 'member' });
      else {
        await edit('displayName', 'Studio Notes');
        await edit('repositoryName', scenario === 'app-taken' ? 'studio-web' : 'studio-notes', true);
        await edit('repository', 'fractalsynapse/platfolio-starter-web', true);
        await edit('tag', 'v0.1.0', true);
        await edit('composePath', 'compose.yaml', true);
        await edit('slug', 'studio-notes', true);
        if (['app-invalid', 'app-detected'].includes(scenario))
          await edit(
            'hostingDefaultsPath',
            scenario === 'app-invalid' ? 'invalid.yaml' : 'platfolio/hosting.yaml',
          );
        if (['app-taken', 'app-invalid'].includes(scenario)) await submit('displayName');
      }
      break;
    }
    case 'edition': {
      if (scenario.startsWith('edition-review-')) {
        await edit('reason', 'The release matches the declared capabilities and verified digest.');
        if (scenario === 'edition-review-stale')
          await action('Approve release', root.locator('button[value=approve_and_publish]'));
      } else if (scenario.startsWith('edition-package-')) {
        await draft({
          package: scenario === 'edition-package-rejected' ? '@platfolio/github' : '@northline/zone-tools',
          version: '1.2.0',
          notes: 'Manage records only for approved zones.',
          source: 'https://example.test/northline/zone-tools',
        });
        if (scenario !== 'edition-package-verify') await edit('proof', 'package_control_challenge');
        if (scenario === 'edition-package-rejected') await submit('package');
      } else if (['edition-expired', 'edition-grant'].includes(scenario)) {
        await draft({
          buyerTeamId: 'product-engineering',
          localEnd: scenario === 'edition-expired' ? '2026-10-01T12:00' : '2027-04-01T12:00',
        });
      } else {
        await edit('version', '0.2.4', true);
        await edit(
          'delivery',
          scenario === 'edition-upstream'
            ? 'mixed'
            : ['edition-upload', 'edition-release'].includes(scenario)
              ? 'hub_registry'
              : 'public_upstream',
          true,
        );
        await edit(
          'changes',
          scenario === 'edition-upload'
            ? ''
            : 'Keep the verified application state after reopening the workspace.',
        );
        if (['edition-unavailable', 'edition-ineligible'].includes(scenario)) await submit('delivery');
      }
      break;
    }
    case 'marketplace': {
      if (scenario.endsWith('-enable')) await edit('platformId', 'product-engineering-workbench');
      else if (scenario.includes('-npm-')) {
        const blocked = scenario.endsWith('-sdk') || scenario.endsWith('-blocked-package');
        await draft({ package: '@northline/dns', version: blocked ? '0.8.0' : '1.3.0' });
        await submit('package');
        if (!blocked) await edit('platformId', 'product-engineering-workbench');
      } else await action('Expand workspace pin', root.locator('.workspace-list details summary').first());
      break;
    }
    case 'agent-key':
      await action(
        'Request a fallback API key',
        root.getByRole('button', { name: 'Create API key', exact: true }),
      );
      await page.locator('#new-key').waitFor();
      break;
    case 'allocation':
      await page.evaluate(async () => { await document.fonts.ready; });
      await root.locator('input[name=guided-custom-domains]').focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.type('7');
      keepFocus = true;
      steps.push('Edit proposed allocation');
      break;
    case 'shortlist':
      if (scenario === 'priorities-collapsed')
        await action('Collapse shortlist', root.locator('[data-priority-workspace] details summary').first());
      else if (scenario === 'priorities-remove') {
        await root.locator('[data-interest=guided-custom-domains]').first().uncheck();
        steps.push('Remove funded proposal');
      } else {
        await root.locator('[data-credits=guided-custom-domains]').first().fill('7');
        await root.locator('[data-credits=dns-alert]').first().fill('2');
        steps.push('Redistribute 7 and 2 credits');
        if (scenario === 'priorities-changed') {
          await root.locator('[data-credits=dns-alert]').first().blur();
          await saveBallot();
          await page.reload();
          await root.locator('[data-draft-status]').filter({ hasText: 'team ballot changed' }).waitFor();
          await root.locator('[data-save-priority] button:disabled').waitFor();
          steps.push('Reload the local draft after another client saves the team ballot');
        }
      }
      break;
    case 'credential':
      if (scenario === 'access-replacement')
        await action('Rotate registry key', root.locator('button[value=rotate]'));
      else {
        const form = root.locator('form[aria-label="Railway workspace token"]');
        await form.locator('input[type=password]').fill('example-only-workspace');
        steps.push('Enter synthetic workspace token');
        if (['access-confirm', 'access-mismatch'].includes(scenario))
          await action('Check token', form.locator('button[type=submit]'));
      }
      break;
    case 'authorize':
      await action('Request authorization', root.locator('button[value=authorize]'));
      break;
    case 'support': {
      switch (scenario) {
        case 'support-owner':
          await focus('title');
          keepFocus = true;
          break;
        case 'triage-configure':
          await focus('yaml');
          keepFocus = true;
          break;
        case 'triage-compare':
          await edit('disposition', 'merge');
          await field('canonicalProposalId').click();
          await page.keyboard.type('guided-custom-domains');
          steps.push('Type canonical proposal');
          keepFocus = true;
          break;
        case 'triage-boosted':
          await draft({
            kind: 'substantive',
            message: 'We reproduced the missing status and are checking the refresh.',
          });
          break;
        case 'triage-decision':
        case 'triage-risks':
          await draft({
            decision: 'accepted',
            rationale: 'The verified status must survive navigation.',
            feasibility: 'Keep the latest observation during refresh.',
            cost: 'One interface change and a regression check.',
            risk: 'Do not hide stale evidence.',
          });
          break;
        case 'triage-link':
          await edit('pullRequest', 'https://example.test/review/14');
          break;
        case 'triage-return':
          await edit('reason', 'Status resets when reopening Domains.');
          break;
        case 'triage-candidate':
          await draft({ listingId: 'field-notes', releaseId: '0.2.1' });
          break;
        default: {
          const details = root.locator('section.workspace-block > details').first();
          await action('Expand task', details.locator(':scope > summary'));
          await scroll(details, 'center');
        }
      }
      break;
    }
    default:
      throw Error('Unrecognized browser journey ' + journey);
  }
  await settledInputs(page, scenario);
  await page.mouse.move(0, 0);
  if (!keepFocus) {
    if (await page.locator(':focus').count()) await page.locator(':focus').blur();
    // Playwright brings each input into view. Restore the starting scroll position
    // after typing unless the requested state is a particular scroll destination.
    if (
      journey !== 'scroll' &&
      !['admin-hub-mail', 'admin-relay-status'].includes(scenario) &&
      !steps.includes('Expand task')
    )
      await top(page);
  }
  return page;
}

// This intervention runs on the preview only, after the unmodified comparison.
// Require an exact, known fixture feature. Never hide an entire changed region.
export async function isolate(preview: Page, exception: NonNullable<Screen['parity']>['exception']) {
  switch (exception) {
    case 'synthetic-password':
      return preview
        .locator('[data-region=content] [data-smtp-settings] input[name=password][type=password]')
        .evaluate((field: HTMLInputElement) => {
          if (!field.readOnly || field.value !== 'example-only')
            throw Error('Expected one protected synthetic SMTP password');
          field.readOnly = false;
        });
    case 'provider-handoff':
      return preview
        .locator('[data-region=content] a[href="/support-authorization"]')
        .evaluate((link: HTMLAnchorElement) => {
          if (link.textContent?.trim() !== 'Codex sign-in') throw Error('Unexpected provider link');
          // A synthetic address in a local fixture. Never navigate to it.
          link.href = 'https://auth.openai.com/example-only';
        });
    case 'chat-registration':
      return preview.locator('[data-region=dock]:not([hidden])').evaluate((dock) => {
        const tabs = dock.querySelectorAll(':scope > nav[aria-label="Dock applications"]');
        const chat = dock.querySelectorAll(':scope > iframe[data-dock-app=chat][hidden][title=Chat]');
        const controls = tabs[0]?.children;
        if (
          tabs.length !== 1 ||
          chat.length !== 1 ||
          !controls ||
          controls.length !== 2 ||
          !controls[0]?.matches('button[data-dock-tab=feedback][aria-pressed=true]') ||
          !controls[1]?.matches('button[data-dock-tab=chat][aria-pressed=false]') ||
          controls[0].textContent?.trim() !== 'Feedback' ||
          controls[1].textContent?.trim() !== 'Chat' ||
          controls[0].childElementCount ||
          controls[1].childElementCount ||
          !dock.querySelector(':scope > iframe[data-dock-app=feedback]:not([hidden])')
        )
          throw Error('Unexpected dock application registration');
        tabs[0]!.remove();
        chat[0]!.remove();
      });
    default:
      throw Error('No named preview exception');
  }
}
