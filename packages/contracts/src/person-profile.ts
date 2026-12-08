export interface PersonProfile {
  handle: string;
  displayName: string;
  public: boolean;
  avatarUrl?: string;
  bio?: string;
  website?: string;
  sharedFollowIds?: string[];
}

export interface ProfileSnapshot {
  profile: PersonProfile;
  revision: number;
}

export interface PersonProfileWrite {
  personId: string;
  revision: number;
  profile: PersonProfile;
  avatar?: ProfileAvatar;
  proof: { id: string; contentHash: string };
}

export interface ProfileAvatar {
  id: string;
  image: Uint8Array;
}

export const ineligibleSharedFollows = 'Select only eligible platforms you follow.';
export const staleProfile = 'Your profile changed. Refresh before saving again.';
