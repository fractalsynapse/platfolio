type CaptureHandle = { origin?: string; handle: string };
type TabTrack = MediaStreamTrack & {
  getCaptureHandle?: () => CaptureHandle | null;
  cropTo?: (target: unknown) => Promise<void>;
};
type CaptureDevices = MediaDevices & {
  setCaptureHandleConfig?: (config: { handle: string; exposeOrigin: boolean; permittedOrigins: string[] }) => void;
};
type CropConstructor = { fromElement?: (element: Element) => Promise<unknown> };
type Mask = { left: number; top: number; right: number; bottom: number };

const cropTarget = () => (window as Window & { CropTarget?: CropConstructor }).CropTarget;
const selector = '[data-feedback-redact], [data-private], input, textarea, select, [contenteditable], iframe, object, embed, video, canvas';
const fileLimit = 8 * 1024 * 1024;

export function captureSupported() {
  const devices = navigator.mediaDevices as CaptureDevices | undefined;
  return Boolean(typeof devices?.setCaptureHandleConfig === 'function' && typeof devices.getDisplayMedia === 'function' && typeof cropTarget()?.fromElement === 'function');
}

function geometry(host: HTMLElement) {
  const bounds = host.getBoundingClientRect();
  const viewport = window.visualViewport;
  if (!viewport || viewport.scale !== 1 || viewport.offsetLeft !== 0 || viewport.offsetTop !== 0 ||
      bounds.left < 0 || bounds.top < 0 || bounds.width < 1 || bounds.height < 1 ||
      bounds.right > document.documentElement.clientWidth || bounds.bottom > document.documentElement.clientHeight) {
    throw new Error('Capture geometry is unavailable');
  }
  const ratio = window.devicePixelRatio;
  const masks: Mask[] = [];
  for (const element of host.querySelectorAll(selector)) {
    for (const rect of element.getClientRects()) {
      // Include antialiasing around the bounds of private input and content.
      const left = Math.max(0, Math.floor((rect.left - bounds.left) * ratio) - 3);
      const top = Math.max(0, Math.floor((rect.top - bounds.top) * ratio) - 3);
      const right = Math.ceil((Math.min(rect.right, bounds.right) - bounds.left) * ratio) + 3;
      const bottom = Math.ceil((Math.min(rect.bottom, bounds.bottom) - bounds.top) * ratio) + 3;
      if (right > left && bottom > top) masks.push({ left, top, right, bottom });
    }
  }
  // Positions and focus are checked again after browser permission and capture.
  const state = JSON.stringify([bounds.toJSON(), ratio, masks, host.scrollTop, host.scrollLeft,
    [...host.querySelectorAll('dialog[open], details[open], :popover-open')].map(el => el.getBoundingClientRect().toJSON())]);
  return { state, masks, width: Math.round(bounds.width * ratio), height: Math.round(bounds.height * ratio) };
}

function paintMasks(context: CanvasRenderingContext2D, masks: Mask[]) {
  context.fillStyle = '#202632';
  for (const { left, top, right, bottom } of masks) context.fillRect(left, top, right - left, bottom - top);
}

export async function captureHost(host: HTMLElement): Promise<HTMLCanvasElement> {
  if (!captureSupported()) throw new Error('Unsupported browser');
  const original = geometry(host);
  if (original.width * original.height > 16_000_000) throw new Error('Capture too large');
  const devices = navigator.mediaDevices as CaptureDevices;
  const handle = crypto.randomUUID();
  const controller = new AbortController();
  const observer = new MutationObserver(() => controller.abort());
  observer.observe(host, { attributes: true, childList: true, subtree: true, characterData: true });
  const focus = document.activeElement;
  let stream: MediaStream | undefined;
  const video = document.createElement('video');
  try {
    devices.setCaptureHandleConfig!({ exposeOrigin: true, permittedOrigins: [location.origin], handle });
    // The permission prompt must start within the user activation.
    const options = { video: { displaySurface: 'browser', width: { ideal: screen.width * devicePixelRatio },
      height: { ideal: screen.height * devicePixelRatio } }, audio: false, preferCurrentTab: true, surfaceSwitching: 'exclude' } as const;
    stream = await devices.getDisplayMedia(options);
    const track = stream.getVideoTracks()[0] as TabTrack | undefined;
    const matchesHost = () => {
      const selected = track?.getCaptureHandle?.();
      return selected?.origin === location.origin && selected.handle === handle && track?.getSettings().displaySurface === 'browser';
    };
    if (!track?.cropTo || !matchesHost()) throw new Error('Select this tab');
    track.addEventListener('capturehandlechange', () => controller.abort(), { signal: controller.signal });
    await track.cropTo(await cropTarget()!.fromElement!(host));
    video.muted = true;
    video.srcObject = new MediaStream([track]);
    await video.play();
    await new Promise<void>((resolve, reject) => {
      const callback = video.requestVideoFrameCallback(() => { window.clearTimeout(timer); resolve(); });
      const timer = window.setTimeout(() => {
        video.cancelVideoFrameCallback(callback);
        reject(new Error('Capture timed out'));
      }, 2000);
    });
    if (observer.takeRecords().length || controller.signal.aborted || !matchesHost() || focus !== document.activeElement ||
        original.state !== geometry(host).state || video.videoWidth !== original.width || video.videoHeight !== original.height) {
      throw new Error('The host did not stay at its original viewport');
    }
    const canvas = document.createElement('canvas');
    canvas.width = original.width;
    canvas.height = original.height;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    ctx.drawImage(video, 0, 0);
    paintMasks(ctx, original.masks);
    return canvas;
  } finally {
    observer.disconnect();
    controller.abort();
    video.srcObject = null;
    for (const track of stream?.getTracks() ?? []) track.stop();
    devices.setCaptureHandleConfig?.({ exposeOrigin: false, permittedOrigins: [], handle: '' });
  }
}

// Main-thread canvas.toBlob can leave the callback queued under load.
// Snapshot only the reviewed pixels, and stop the encoder if the review ends.
async function encodePreview(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<Blob | null> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ||
      typeof createImageBitmap === 'undefined' || !OffscreenCanvas.prototype.convertToBlob) {
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }
  const bitmap = await createImageBitmap(canvas);
  try {
    if (signal.aborted) return null;
    const worker = new Worker(new URL('./capture-encoder.ts', import.meta.url), { type: 'module' });
    try {
      return await new Promise<Blob | null>(resolve => {
        signal.addEventListener('abort', () => resolve(null), { once: true });
        worker.onerror = worker.onmessageerror = () => resolve(null);
        worker.onmessage = ({ data }) => resolve(data instanceof Blob && data.type === 'image/png' ? data : null);
        worker.postMessage(bitmap, [bitmap]);
      });
    } finally {
      worker.terminate();
    }
  } finally {
    bitmap.close();
  }
}

export function previewCapture(root: HTMLElement, captured: HTMLCanvasElement, accept: (blob: Blob) => void,
  notify: (message: string) => void) {
  const preview = root.querySelector<HTMLCanvasElement>('canvas')!;
  preview.width = captured.width;
  preview.height = captured.height;
  const context = preview.getContext('2d', { alpha: false })!;
  const zoom = root.querySelector<HTMLButtonElement>('[data-zoom-capture]');
  const masks: Mask[] = [];
  const abort = new AbortController();
  const { signal } = abort;
  const draw = () => {
    context.drawImage(captured, 0, 0);
    paintMasks(context, masks);
  };
  function toggleZoom(expanded: boolean) {
    if (!zoom) return;
    zoom.setAttribute('aria-pressed',String(expanded));
    zoom.textContent = expanded ? 'Fit screenshot' : 'Actual size';
    preview.parentElement?.scrollTo(0,0);
    start = undefined;
  }
  zoom?.addEventListener('click', () => toggleZoom(zoom.getAttribute('aria-pressed') !== 'true'), { signal });
  function discard() {
    toggleZoom(false);
    abort.abort();
    root.hidden = true;
    preview.width = 0;
    captured.width = 0;
  }
  root.hidden = false;
  draw();
  const point = (event: PointerEvent) => {
    const bounds = preview.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(preview.width, (event.clientX - bounds.left) * preview.width / bounds.width)),
      y: Math.max(0, Math.min(preview.height, (event.clientY - bounds.top) * preview.height / bounds.height)),
    };
  };
  let start: ReturnType<typeof point> | undefined;
  preview.addEventListener('pointerdown', event => {
    if (event.pointerType==='touch' && zoom?.getAttribute('aria-pressed')==='true') return;
    start = point(event);
    preview.setPointerCapture(event.pointerId);
  }, { signal });
  preview.addEventListener('pointerup', event => {
    if (!start) return;
    const finish = point(event);
    masks.push({ left: Math.floor(Math.min(start.x, finish.x)), top: Math.floor(Math.min(start.y, finish.y)),
      right: Math.ceil(Math.max(start.x, finish.x)), bottom: Math.ceil(Math.max(start.y, finish.y)) });
    start = undefined;
    draw();
  }, { signal });
  preview.addEventListener('pointercancel', () => { start = undefined; }, { signal });
  root.querySelector('[data-undo-mask]')!.addEventListener('click', () => { masks.pop(); draw(); }, { signal });
  root.querySelector('[data-discard-capture]')!.addEventListener('click', discard, { signal });
  const approve = root.querySelector<HTMLButtonElement>('[data-approve-capture]')!;
  approve.disabled = false;
  approve.addEventListener('click', async () => {
    approve.disabled = true;
    const blob = await encodePreview(preview, signal).catch(() => null);
    if (signal.aborted) return;
    approve.disabled = false;
    if (!blob || !blob.size || blob.size > fileLimit) {
      notify(blob?.size ? 'This redacted image exceeds the attachment limit. Discard it or attach another file.'
        : 'The screenshot could not be encoded. Discard it or attach another file.');
      return;
    }
    accept(blob);
    discard();
  }, { signal });
  return discard;
}
