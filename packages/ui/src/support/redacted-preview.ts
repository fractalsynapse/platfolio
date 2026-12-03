/** Draw geometry only. No DOM serialization, glyphs, screenshots of pixels, or external assets. */
export function captureRedactedPreview(root: HTMLElement): Promise<Blob | null> {
  const view = root.ownerDocument.defaultView;
  if (!view) return Promise.resolve(null);
  const rootBounds = root.getBoundingClientRect();
  const width = Math.min(rootBounds.width, view.innerWidth);
  const height = Math.min(rootBounds.bottom, view.innerHeight) - Math.max(rootBounds.top, 0);
  if (width < 1 || height < 1) return Promise.resolve(null);
  const ratio = Math.min(1, 1100 / width, 850 / height);
  const canvas = root.ownerDocument.createElement('canvas');
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.scale(ratio, ratio);
  const left = Math.max(0, rootBounds.left);
  const top = Math.max(0, rootBounds.top);
  const paint = (rect: DOMRect, color: string, text = false) => {
    if (rect.width < 1 || rect.height < 1 || rect.right <= left || rect.left >= left + width ||
        rect.bottom <= top || rect.top >= top + height) return;
    ctx.fillStyle = color;
    ctx.fillRect(rect.left - left, rect.top - top + (text ? rect.height * 0.23 : 0),
      rect.width, rect.height * (text ? 0.54 : 1));
  };
  ctx.fillStyle = '#f4f6fa';
  ctx.fillRect(0, 0, width, height);
  const range = root.ownerDocument.createRange();
  let remaining = 4000;
  const draw = (node: Node, style?: CSSStyleDeclaration) => {
    if (--remaining < 0) return;
    if (node instanceof view.Element) {
      if (node.matches('script,style,template,noscript,[hidden],[data-feedback-toggle]')) return;
      const computed = view.getComputedStyle(node);
      if (computed.visibility !== 'visible' || computed.display === 'none' || Number(computed.opacity) === 0) return;
      const bounds = node.getBoundingClientRect();
      ctx.save();
      if (['hidden', 'clip', 'auto', 'scroll'].includes(computed.overflowX) &&
          ['hidden', 'clip', 'auto', 'scroll'].includes(computed.overflowY)) {
        ctx.beginPath();
        ctx.rect(bounds.left - left, bounds.top - top, bounds.width, bounds.height);
        ctx.clip();
      }
      paint(bounds, computed.backgroundColor);
      if (node.matches('img,svg,canvas,video,audio,iframe,object,embed,input,select,textarea')) {
        paint(bounds, '#d8dfe7');
      } else {
        for (const child of node.childNodes) draw(child, computed);
      }
      ctx.restore();
    } else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      range.selectNodeContents(node);
      for (const bounds of range.getClientRects()) paint(bounds, style?.color ?? '#607189', true);
    }
  };
  draw(root);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}
