export function serverOwnerHub(): string | undefined {
  try {
    const { hubSite } = JSON.parse(process.env.PLATFOLIO_SERVER_OWNER_SETUP ?? '{}') as { hubSite?: unknown };
    if (typeof hubSite !== 'string') return;
    const url = new URL(hubSite);
    if (url.protocol === 'https:' && url.origin === hubSite) return hubSite;
  } catch { /* Owner setup is disabled without a reviewed binding. */ }
}

export function serverOwnerReturn(hub: string, input: unknown): string {
  if (typeof input !== 'string' || input.length > 1024) return hub;
  const url = URL.parse(input);
  if (!url || url.origin !== hub || url.username || url.password || url.search || url.hash ||
      !/^\/dashboard\/teams\/[a-z0-9-]+\/spokes\/[a-zA-Z0-9_-]+$/.test(url.pathname)) return hub;
  return url.href;
}
