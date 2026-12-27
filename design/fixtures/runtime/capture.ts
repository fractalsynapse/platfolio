// Install the local source before calling the same capture and redaction
// implementation as the site. Never fall through to a workstation display.
import { syntheticDisplay } from './display.ts';
import { captureHost as capture } from '../../../packages/ui/src/regions/capture.ts';
export { previewCapture } from '../../../packages/ui/src/regions/capture.ts';
export function captureSupported() {
  return !['unsupported', 'unavailable'].includes(document.documentElement.dataset.report ?? '');
}
export async function captureHost(host: HTMLElement) {
  if (window.top !== window && !location.pathname.startsWith('/preview/')) throw Error('Unsupported frame');
  syntheticDisplay('example');
  return capture(host);
}
