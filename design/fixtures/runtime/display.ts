// A synthetic media device for the local viewer and browser tests. It only
// paints invented records. This self-contained function also runs in Playwright.
export function syntheticDisplay(mode: string) {
  if (window.top !== window && !location.pathname.startsWith('/preview/')) return;
  let handle = '';
  const devices = {
    synthetic: true,
    setCaptureHandleConfig(config: { handle: string }) {
      handle = config.handle;
    },
    async getDisplayMedia() {
      const host = document.querySelector<HTMLElement>('[data-feedback-host]')!;
      const bounds = host.getBoundingClientRect();
      const sample = document.createElement('canvas');
      sample.width = 900;
      sample.height = 480;
      const brush = sample.getContext('2d')!;
      brush.fillStyle = '#f2f5fa';
      brush.fillRect(0, 0, 900, 480);
      brush.fillStyle = '#162444';
      brush.font = 'bold 32px system-ui';
      brush.fillText(host.querySelector('h1')?.textContent ?? 'Domains', 48, 68);
      brush.font = '22px system-ui';
      brush.fillText('Studio Workbench · Staging', 48, 110);
      brush.fillStyle = '#fff';
      brush.fillRect(48, 155, 804, 270);
      brush.fillStyle = '#162444';
      brush.fillText('DNS records', 78, 204);
      brush.fillText('CNAME     preview.studio.example', 78, 270);
      brush.fillText('TXT          _verify', 78, 330);
      brush.fillRect(537, 306, 275, 30);
      brush.fillText('Redacted preview · Example data', 48, 460);

      const surface = document.createElement('canvas');
      surface.width = Math.round(bounds.width * devicePixelRatio);
      surface.height = Math.round(bounds.height * devicePixelRatio);
      const ctx = surface.getContext('2d')!;
      const draw = () => {
        ctx.fillStyle = '#f2f5fa';
        ctx.fillRect(0, 0, surface.width, surface.height);
        const scale = Math.min(1, surface.width / 900, surface.height / 480);
        ctx.drawImage(sample, 0, 0, 900 * scale, 480 * scale);
      };
      draw();
      const stream = surface.captureStream(12);
      const track = stream.getVideoTracks()[0]!;
      const settings = track.getSettings.bind(track);
      Object.assign(track, {
        getCaptureHandle: () => ({ handle, origin: location.origin }),
        getSettings: () => ({ ...settings(), displaySurface: 'browser' }),
        async cropTo(target: unknown) {
          if (target !== host) throw Error('Unexpected synthetic crop target');
          const paint = () => {
            if (track.readyState === 'ended') return;
            draw();
            requestAnimationFrame(paint);
          };
          paint();
        },
      });
      return stream;
    },
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: mode === 'unsupported' ? {} : mode === 'unavailable' ? undefined : devices,
  });
  Object.defineProperty(window, 'CropTarget', {
    configurable: true,
    value: { fromElement: async (el: Element) => el },
  });
}
