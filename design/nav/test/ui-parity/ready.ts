import { expect, type Page, type FrameLocator } from '@playwright/test';

// The dock has just reopened and the embedded document can still be laying
// out its attachments. Confirm focus before Enter and verify both sides of
// the asynchronous handoff before recording an approval.
export async function attachScreenshot(page: Page, product: Page | FrameLocator = page) {
  // Observe the real postMessage transfer without replacing either endpoint.
  // Keep only a digest of the synthetic preview outside the browser.
  const approved = await product.locator('[data-capture-preview] canvas').evaluate(async (element) => {
    const canvas = element as HTMLCanvasElement;
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
    const hash = await crypto.subtle.digest('SHA-256', pixels);
    return { width, height, hash: Array.from(new Uint8Array(hash)) };
  });
  const widget = product.frameLocator('[data-dock-app=feedback]');
  const received = await widget.locator('body').evaluateHandle(() => {
    const packet: { image?: Blob } = {};
    window.addEventListener('message', (event) => {
      if (event.source === window.parent && event.data?.type === 'platfolio-feedback-screenshot')
        packet.image = event.data.image;
    });
    return packet;
  });
  const attach = product.getByRole('button', { name: 'Attach screenshot', exact: true });
  await attach.scrollIntoViewIfNeeded();
  await expect(attach).toBeInViewport();
  await attach.focus();
  await expect(attach).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    product.locator('[data-feedback-dock] > [role=status]'),
    'The dock must finish encoding the approved capture',
  ).toHaveText('Redacted screenshot ready for your report.');
  await expect(product.locator('[data-capture-preview]')).toBeHidden();
  await expect(
    widget.locator('[data-feedback-screenshot]'),
    'The feedback document must confirm the screenshot attachment',
  ).toBeVisible();
  const attached = await received.evaluate(async ({ image }) => {
    if (!(image instanceof Blob) || image.type !== 'image/png') throw Error('Missing screenshot PNG');
    const bitmap = await createImageBitmap(image);
    const { width, height } = bitmap;
    const context = new OffscreenCanvas(width, height).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = context.getImageData(0, 0, width, height).data;
    const hash = await crypto.subtle.digest('SHA-256', pixels);
    return { width, height, hash: Array.from(new Uint8Array(hash)) };
  });
  await received.dispose();
  expect(attached, 'The attached PNG must preserve every reviewed pixel').toEqual(approved);
}

// Await user-visible outcomes, including secondary documents and asynchronous
// operations. Equal blank frames or two spinners must not count as a match.
export async function feedbackReady(page: Page, scenario: string) {
  const mode = scenario.replace(/^report-/, '');
  const widget = page.frameLocator('[data-dock-app=feedback]');
  const status = widget.locator('[data-feedback-status]');
  await widget.locator('main').waitFor();
  if (mode === 'rejected') return status.and(widget.locator('[role=alert]')).waitFor();
  if (mode === 'metadata') return status.filter({ hasText: 'Studio Workbench' }).waitFor();
  if (['unsupported', 'unavailable'].includes(mode))
    return page
      .locator('[data-feedback-dock] [role=status]')
      .filter({ hasText: /capture/i })
      .waitFor();
  if (['failed', 'upload-retry', 'sent'].includes(mode))
    return status
      .filter({ hasText: mode === 'sent' ? 'Feedback sent.' : 'Feedback could not be sent.' })
      .waitFor();
  if (['redacted', 'dock-attachment'].includes(mode))
    return widget.locator('[data-feedback-screenshot]').waitFor();
  if (['preview', 'dock-preview', 'expand'].includes(mode))
    return page.locator('[data-zoom-capture][aria-pressed="' + String(mode === 'expand') + '"]').waitFor();
  if (['dock-list', 'list', 'mine'].includes(mode))
    return widget.locator('[data-feedback-list] article button').first().waitFor();
  if (['dock', 'form', 'files', 'feedback', 'feedback-submit'].includes(mode))
    return widget.locator('[data-feedback-submit] button[type=submit]:enabled').waitFor();
  await widget.locator('[data-feedback-list] h2').waitFor();
}

export async function settledInputs(page: Page, scenario: string) {
  if (scenario === 'priorities-edit') {
    const allocation = page.getByRole('link',{name:'Team priorities',exact:true});
    await expect(allocation).toHaveAttribute('href','/dashboard/teams/harbor-studio/projects/platfolio/priorities');
    await expect(allocation).toBeFocused();
    await expect(allocation).toBeInViewport();
  }
  if (scenario === 'admin-key-issued') await page.locator('#new-key').waitFor();
  if (scenario === 'commerce-development-contributor') await expect(page.locator('#contributor')).toBeInViewport();
  if (scenario.startsWith('search-')) {
    const target =
      scenario === 'search-unavailable' || scenario === 'search-no-results'
        ? '.search-results [role=status] strong'
        : '.search-results section a';
    await page.locator(target).first().waitFor();
  }
  await submittedState(page, scenario, scenario);
  if (scenario === 'triage-authorize') await page.getByRole('link', { name: 'Codex sign-in' }).waitFor();
  if (['launch-waiting', 'launch-credential', 'launch-reveal'].includes(scenario))
    await page.locator('.credential-page').waitFor();
}

export async function submittedState(product: Page | FrameLocator, scenario: string, id: string) {
  if (scenario === 'access-confirm')
    await expect(product.getByRole('button', { name: 'Connect Internal Platfolio' })).toBeVisible();
  if (scenario === 'access-mismatch')
    await expect(product.locator('main')).toContainText('different Railway workspace');
  if (scenario === 'access-replacement') await expect(product.locator('#oci-key-token')).toBeVisible();
  // The preview submits these forms after the first document loads. A heading
  // is already visible on the form. Compare only the resulting document.
  if (
    [
      'app-taken',
      'app-invalid',
      'edition-unavailable',
      'edition-ineligible',
      'edition-package-rejected',
      'store-spoke-npm-blocked-package',
      'store-spoke-npm-sdk',
    ].includes(scenario)
  ) {
    await expect(product.locator('main [role=alert]'), id).toBeVisible();
  }
  if (['store-spoke-npm-validated', 'store-spoke-npm-imported'].includes(scenario)) {
    await expect(product.getByText('Package verified', { exact: true }), id).toBeVisible();
  }
}

// Starlight uses independent IntersectionObservers for the desktop and mobile
// outlines. Neither the load event nor island hydration implies they have run.
export async function launchGuideReady(page: Page) {
  await Promise.all(['starlight-toc', 'mobile-starlight-toc'].map(tag =>
    page.locator(tag+' a[href="#_top"][aria-current="true"]').waitFor({state:'attached', timeout:5000})
  ));
  const label = await page.locator('mobile-starlight-toc .display-current').innerText();
  if (label.trim() !== 'Overview') throw Error('Launch guide did not open on Overview');
}

export async function settleLayout(p:Page) {
  await p.evaluate(async () => {
    document.documentElement.getBoundingClientRect();
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await document.fonts.ready;
  });
}
