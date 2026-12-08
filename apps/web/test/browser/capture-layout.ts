import { expect, type Page, type TestInfo } from '@playwright/test';

export async function captureLayout(page: Page, info: TestInfo, name: string,
  options: { widths?: number[]; prepare?: () => Promise<void> } = {}) {
  const viewport = page.viewportSize();
  const previous = await page.evaluate(() => localStorage.getItem('platfolio.theme'));
  try {
    for (const width of options.widths ?? [1440, 360]) {
      await page.setViewportSize({ width, height: 920 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate((appearance) => localStorage.setItem('platfolio.theme', appearance), theme);
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await options.prepare?.();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(`${name}-${width}-${theme}.png`), fullPage: true });
      }
    }
  } finally {
    if (viewport) await page.setViewportSize(viewport);
    await page.evaluate((appearance) => appearance === null ? localStorage.removeItem('platfolio.theme') :
      localStorage.setItem('platfolio.theme', appearance), previous);
    await page.reload();
  }
}
