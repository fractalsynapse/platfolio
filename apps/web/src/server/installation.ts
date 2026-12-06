export function installationRole(): 'hub' | 'spoke' {
  const role = process.env.PLATFOLIO_INSTALLATION_ROLE;
  if (role === 'hub') return role;
  if (role === 'private') return 'spoke';
  throw new Error('Configure the Platfolio web installation role');
}

export function spokePackageLabel(version?: string, revision?: string) {
  if (version && !version.startsWith('Build ')) return 'Platfolio ' + version;
  return revision ? 'Platfolio build ' + revision.slice(0, 8) : 'Pinned Platfolio build';
}
