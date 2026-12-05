type InstallationSetupStatus = { smtpRequired: boolean; smtpConfigured: boolean; temporaryPasswordActive: boolean };

/** A hub may read only the readiness projection of its recorded private API origin. */
export async function readInstallationSetupStatus(origin: string, request: typeof fetch = fetch): Promise<InstallationSetupStatus> {
  if (!/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(origin)) throw new Error('The private API origin could not be verified');
  const response = await request(origin + '/api/v1/setup', { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error('Private setup status is unavailable');
  const value = await response.json() as Partial<InstallationSetupStatus> | null;
  if (typeof value?.smtpRequired !== 'boolean' || typeof value.smtpConfigured !== 'boolean' || typeof value.temporaryPasswordActive !== 'boolean') {
    throw new Error('Private setup status could not be verified');
  }
  return { smtpRequired: value.smtpRequired, smtpConfigured: value.smtpConfigured, temporaryPasswordActive: value.temporaryPasswordActive };
}
