export function serverOwnerHub(): string | undefined {
  try {
    const { hubSite } = JSON.parse(process.env.PLATFOLIO_SERVER_OWNER_SETUP ?? '{}') as { hubSite?: unknown };
    if (typeof hubSite !== 'string') return;
    const url = new URL(hubSite);
    if (url.protocol === 'https:' && url.origin === hubSite) return hubSite;
  } catch { /* Owner setup is disabled without a reviewed binding. */ }
}
