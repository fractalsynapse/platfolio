import { createHash } from 'node:crypto';
import { avatarAssetPrefix } from '@platfolio/api-contract/avatars';
import type { components } from '@platfolio/api-contract/product-types';
import { ineligibleSharedFollows, staleProfile, type Person, type PersonProfileWrite, type Store } from '@platfolio/contracts';

type Profile = components['schemas']['AccountProfile'];
type Listing = components['schemas']['Listing'];
type PublicFollow = components['schemas']['PublicFollow'];
type FollowCatalog = { listing(id: string): Promise<Listing | undefined>; origin(): Promise<string> };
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

export function accountProfiles(store: Pick<Store, 'readPersonProfile' | 'readPublicPersonProfile' | 'writePersonProfile' | 'personalNotifications'>,
  siteOrigin: string, catalog: FollowCatalog) {
  async function readSharedListings(ids: string[]) {
    const visible: Listing[] = [];
    for (let index = 0; index < ids.length; index += 10) {
      for (const listing of await Promise.all(ids.slice(index, index + 10).map((id) => catalog.listing(id)))) {
        if (listing) visible.push(listing);
      }
    }
    return visible;
  }
  async function publicFollowing(ids: string[]): Promise<PublicFollow[]> {
    if (!ids.length) return [];
    try {
      const [origin, entries] = await Promise.all([catalog.origin(), readSharedListings(ids)]);
      return entries.map(({ id: listingId, title, publisher, kind }) => ({ listingId, title, publisher, kind,
        link: { rel: 'platform', label: title, href: new URL('/marketplace/' + encodeURIComponent(listingId), origin).href } }));
    } catch {
      return [];
    }
  }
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
      if (result.code === 'conflict' && result.reason === ineligibleSharedFollows) return { status: 422 as const, reason: ineligibleSharedFollows };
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
      const selected = profile.sharedFollowIds;
      if (selected?.length) {
        const { follows } = await store.personalNotifications.read(person.id);
        if (selected.some((id) => !follows.includes(id))) return { status: 422 as const, reason: ineligibleSharedFollows };
        if ((await readSharedListings(selected)).length !== selected.length) return { status: 422 as const, reason: ineligibleSharedFollows };
      }
      return persist({
        personId: person.id, revision: Number(revision), profile: { ...profile, displayName },
        proof: { id: digest([person.id, key]), contentHash: digest([etag, profile]) },
      });
    },
    async upload(owner: ProfileOwner, image: Uint8Array, key: string) {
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
      const following = await publicFollowing(record.sharedFollowIds ?? []);
      return { handle, displayName, public: visible, ...(avatarUrl ? { avatarUrl } : {}),
        ...(bio ? { bio } : {}), ...(website ? { website } : {}), ...(following.length ? { following } : {}) };
    },
  };
}
