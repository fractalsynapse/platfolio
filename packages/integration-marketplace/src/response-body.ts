export async function boundedBody(response: Response, limit: number, source: string) {
  if (!response.body) throw new Error(source + ' returned an empty response');
  const reader = response.body.getReader();
  let complete = false;
  try {
    const length = Number(response.headers.get('content-length'));
    if (length > limit) throw new Error(source + ' response exceeds the size limit');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        return Buffer.concat(chunks, size);
      }
      size += value.byteLength;
      if (size > limit) throw new Error(source + ' response exceeds the size limit');
      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
