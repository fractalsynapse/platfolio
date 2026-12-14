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

type Package = import('@platfolio/api-contract/product-types').components['schemas']['SpokePackage'];
type Client = ReturnType<typeof import('./product.ts').productClient>;

export function installerLabel(installer: Package) {
  return installer.displayName ? installer.displayName + ' ' + installer.version
    : spokePackageLabel(installer.version, installer.pin.sourceCommit);
}

export function installerChoice(installer: Package) {
  return installer.id + '|' + (installer.buildEvidence?.digest ?? '');
}

export async function readSpokePackages(client: Client, teamId: string) {
  const packages: Package[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const response = await client.GET('/spoke-packages', { params: { query: { teamId, limit: 100, ...(cursor ? { cursor } : {}) } } });
    if (!response.data) return [];
    packages.push(...response.data.items);
    cursor = response.data.nextCursor;
    if (cursor) {
      if (cursors.has(cursor)) return [];
      cursors.add(cursor);
    }
  } while (cursor);
  return packages;
}
