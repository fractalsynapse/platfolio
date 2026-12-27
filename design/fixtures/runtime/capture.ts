// Supply a harmless input to the production mask editor. Never request display access.
export { previewCapture } from '../../../packages/ui/src/regions/capture.ts';
export function captureSupported() {
  return !['unsupported','unavailable'].includes(document.documentElement.dataset.report??'');
}
export async function captureHost(host:HTMLElement) {
  const sample=document.createElement('canvas');
  sample.width=900;
  sample.height=480;
  const brush=sample.getContext('2d')!;
  brush.fillStyle='#f2f5fa';
  brush.fillRect(0,0,900,480);
  brush.fillStyle='#162444';
  brush.font='bold 32px system-ui';
  brush.fillText(host.querySelector('h1')?.textContent??'Domains',48,68);
  brush.font='22px system-ui';
  brush.fillText('Studio Workbench · Staging',48,110);
  brush.fillStyle='#fff';
  brush.fillRect(48,155,804,270);
  brush.fillStyle='#162444';
  brush.fillText('DNS records',78,204);
  brush.fillText('CNAME     preview.studio.example',78,270);
  brush.fillText('TXT          _verify',78,330);
  brush.fillRect(537,306,275,30);
  brush.fillText('Redacted preview · Example data',48,460);
  return sample;
}
