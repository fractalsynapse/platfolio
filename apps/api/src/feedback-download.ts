import type { StagedSupportFile } from '@platfolio/contracts';

export function downloadSupportFile(file: { metadata: StagedSupportFile; content: Uint8Array }) {
  const name = encodeURIComponent(file.metadata.name).replaceAll("'", '%27');
  return new Response(new Blob([Uint8Array.from(file.content)], { type: 'application/octet-stream' }), {
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': "attachment; filename*=UTF-8''" + name },
  });
}
