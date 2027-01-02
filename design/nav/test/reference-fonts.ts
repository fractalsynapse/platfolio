// Font files alone cannot pin glyph selection. Verify Chromium's actual
// fallbacks for the external-link arrow and the keyboard shortcut symbol.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<div style="font:600 13px system-ui,sans-serif">↗</div>' +
    '<div style="font:400 16px system-ui,sans-serif">⌘</div>');
  await page.evaluate(async () => { await document.fonts.ready; });
  const client = await page.context().newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('CSS.enable');
  const { root } = await client.send('DOM.getDocument');
  const { nodeIds } = await client.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'div' });
  const actual = await Promise.all(nodeIds.map(async nodeId => {
    const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId });
    return fonts.map(font => font.postScriptName);
  }));
  console.log('Chromium fallbacks for ↗ and ⌘', actual);
  assert.deepEqual(actual, [['NotoSansMath-Regular'], ['DejaVuSans']],
    'Check fonts-noto-core, fonts-dejavu-core and the Ubuntu language-selector-common font preferences.');
} finally {
  await browser.close();
}
