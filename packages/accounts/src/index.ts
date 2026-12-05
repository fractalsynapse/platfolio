import { createHash } from 'node:crypto';
import { avatarAssetPrefix } from '@platfolio/api-contract/avatars';
import type { components } from '@platfolio/api-contract/product-types';
import { staleProfile, type Person, type PersonProfileWrite, type Store } from '@platfolio/contracts';

type Profile = components['schemas']['AccountProfile'];
type ProfileOwner = { person: Person; handleHint?: string };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const tag = (revision: number) => `"profile-${revision}"`;

function address(value: string): string {
  return value.split('@')[0]!.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 63);
}

function allowedExternalUrl(value: string | undefined): boolean {
  if (!value) return true;
  const parsed = URL.parse(value);
  return Boolean(parsed?.protocol === 'https:' && !parsed.username && !parsed.password);
}

export function accountProfiles(store: Pick<Store, 'readPersonProfile' | 'readPublicPersonProfile' | 'writePersonProfile'>, siteOrigin?: string) {
  async function current({ person, handleHint }: ProfileOwner) {
    const record = await store.readPersonProfile(person.id);
    const handle = address(handleHint ?? person.label ?? '') || 'person-' + digest(person.id).slice(0, 12);
    const initial: Profile = { handle, displayName: person.label ?? (handleHint ? handle : 'Your profile'), public: false };
    return record ?? { profile: initial, revision: 0 };
  }
  async function persist(input: PersonProfileWrite) {
    const result = await store.writePersonProfile(input);
    if (!result.ok) {
      if (result.code === 'not-found') return { status: 404 as const };
      if (result.code === 'conflict' && result.reason === staleProfile) return { status: 412 as const, reason: staleProfile };
      return { status: 409 as const, reason: result.code === 'conflict' ? result.reason : 'The profile could not be saved' };
    }
    return { status: 200 as const, body: result.value.profile, etag: tag(result.value.revision) };
  }
  return {
    async read(owner: ProfileOwner) {
      const { profile, revision } = await current(owner);
      return { status: 200 as const, body: profile, etag: tag(revision) };
    },
    async write({ person }: ProfileOwner, profile: Profile, etag: string, key: string) {
      const revision = /^"profile-(\d+)"$/.exec(etag)?.[1];
      if (!revision) return { status: 412 as const, reason: staleProfile };
      const displayName = profile.displayName.trim();
      const retained = (await store.readPersonProfile(person.id))?.profile.avatarUrl;
      const internal = profile.avatarUrl && siteOrigin && profile.avatarUrl.startsWith(siteOrigin + avatarAssetPrefix + '/');
      const allowedAvatar = internal ? profile.avatarUrl === retained : allowedExternalUrl(profile.avatarUrl);
      if (!displayName || !allowedAvatar || !allowedExternalUrl(profile.website)) {
        return { status: 422 as const, reason: 'Enter a display name and HTTPS links for your avatar or website' };
      }
      if (profile.sharedFollowIds?.length) return { status: 422 as const, reason: 'Select only eligible platforms you follow' };
      return persist({
        personId: person.id, revision: Number(revision), profile: { ...profile, displayName },
        proof: { id: digest([person.id, key]), contentHash: digest([etag, profile]) },
      });
    },
    async upload(owner: ProfileOwner, image: Uint8Array, key: string) {
      if (!siteOrigin) return { status: 503 as const };
      const { id: personId } = owner.person;
      const id = createHash('sha256').update(personId).update('\0').update(image).digest('hex');
      const { profile, revision } = await current(owner);
      const saved = await persist({ personId, revision, profile: { ...profile, avatarUrl: siteOrigin + avatarAssetPrefix + '/' + id },
        avatar: { id, image }, proof: { id: digest([personId, key]), contentHash: digest(['avatar', id]) } });
      return saved.status === 412 ? { status: 409 as const, reason: saved.reason } : saved;
    },
    async published(handle: string): Promise<components['schemas']['PublicPersonProfile'] | undefined> {
      const record = await store.readPublicPersonProfile(handle);
      if (!record) return;
      const { displayName, public: visible, avatarUrl, bio, website } = record;
      return { handle, displayName, public: visible, ...(avatarUrl ? { avatarUrl } : {}),
        ...(bio ? { bio } : {}), ...(website ? { website } : {}) };
    },
  };
}
