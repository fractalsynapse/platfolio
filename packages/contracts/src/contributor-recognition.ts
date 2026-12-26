export interface ContributorRecognitionProfile {
  handle: string;
  displayName: string;
  public: true;
  bio?: string;
  avatarUrl?: string;
  website?: string;
}

export interface ContributorRecognitionScope {
  teamId: string;
  projectId: string;
  personId: string;
}

export interface ContributorRecognition {
  id: string;
  profile: ContributorRecognitionProfile;
  paidUnits: number;
}

export type ContributorRecognitionUpdate = { profile?: ContributorRecognitionProfile; key: string };
export type ContributorRecognitionResult = { status: 200 | 404 | 409 };
