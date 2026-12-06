export function installationRole(): 'hub' | 'spoke' {
  const role = process.env.PLATFOLIO_INSTALLATION_ROLE;
  if (role === 'hub') return role;
  if (role === 'private') return 'spoke';
  throw new Error('Configure the Platfolio web installation role');
}

export function spokePackageLabel(version?: string, revision?: string) {
  if (version && !version.startsWith('Build ')) return 'Platfolio ' + version;
  if (revision && process.env.PLATFOLIO_SPOKE_RELEASE_TAGS) {
    try {
      const tags: unknown = JSON.parse(process.env.PLATFOLIO_SPOKE_RELEASE_TAGS);
      const tag = tags && typeof tags === 'object' && Object.hasOwn(tags, revision) && (tags as Record<string, unknown>)[revision];
      if (typeof tag === 'string') return 'Platfolio ' + tag;
    } catch {
      // A missing label never prevents access to the pinned workspace.
    }
  }
  return revision ? 'Platfolio build ' + revision.slice(0, 8) : 'Pinned Platfolio build';
}
