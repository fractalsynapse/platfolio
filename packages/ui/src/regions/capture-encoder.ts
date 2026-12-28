// Dedicated worker. The only input is the already masked preview at approval.
self.onmessage = async ({ data: image }: MessageEvent<ImageBitmap>) => {
  try {
    const canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(image);
    self.postMessage(await canvas.convertToBlob({ type: 'image/png' }));
  } catch {
    self.postMessage(null);
  }
};
