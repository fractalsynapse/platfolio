export const startingPerson = {
  id: "adrian",
  username: "adrianwebb",
  name: "Adrian Webb",
  emails: [
    { address: "adrian@example.test", verified: true },
    { address: "adrian-work@example.test", verified: true },
  ],
  primaryEmail: "adrian@example.test",
  defaultEmail: "adrian@example.test",
  teamEmails: { fractalsynapse: "adrian-work@example.test" },
};

// Team membership and account operations are fixtures for reviewing the interface.
export const otherPeople = [
  {
    id: "review-owner",
    name: "Morgan Lee",
    username: "morgan",
    emails: [{ address: "morgan@example.test", verified: true }],
    primaryEmail: "morgan@example.test",
    defaultEmail: "morgan@example.test",
    teamEmails: {},
  },
];

export const startingTeams = [
  {
    slug: "fractalsynapse",
    name: "fractalsynapse",
    memberships: { adrian: "Owner" },
    instances: [{ slug: "platfolio", name: "platfolio", repository: "fractalsynapse/platfolio" }],
  },
  { slug: "design-review", name: "Design review", memberships: { "review-owner": "Owner" }, instances: [] },
];

const invitationExpiry = Date.now() + 14 * 24 * 60 * 60 * 1000;
export const startingInvitations = [
  { id: "review", address: "adrian@example.test", slug: "design-review", role: "Member", status: "Pending", expiresAt: invitationExpiry, delivery: "Demo email prepared" },
  { id: "guest", address: "alex@example.test", slug: "fractalsynapse", role: "Member", status: "Pending", expiresAt: invitationExpiry, delivery: "Demo email prepared" },
  { id: "prior", address: "previous@example.test", slug: "fractalsynapse", role: "Member", status: "Revoked", expiresAt: invitationExpiry, delivery: "Delivery unavailable" },
];

// Historical, allowlisted facts from the two Railway smoke runs. These are snapshots.
export const deploymentSnapshots = {
  production: {
    label: "Production",
    release: "0.5.0",
    commit: "4942dd9",
    observedAt: "2026-11-22T08:43:05Z",
    protocolChecks: 6,
  },
  staging: {
    label: "Staging",
    release: null,
    commit: "36442bc",
    observedAt: "2026-11-22T06:48:40Z",
    protocolChecks: 6,
  },
};
