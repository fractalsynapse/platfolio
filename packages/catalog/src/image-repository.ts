export function repositoryAtDigest(reference: string, digest: string): string | undefined {
  const at = reference.lastIndexOf('@');
  if (at < 1 || reference.slice(at + 1) !== digest) return;
  const name = reference.slice(0, at);
  const colon = name.lastIndexOf(':');
  const repository = colon > name.lastIndexOf('/') ? name.slice(0, colon) : name;
  if (repository && repository.length <= 256) return repository;
}
