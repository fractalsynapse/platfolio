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
export const startingTeams = [
  {
    slug: "fractalsynapse",
    name: "fractalsynapse",
    memberships: { adrian: "Owner" },
    instances: [{ slug: "platfolio", name: "platfolio", repository: "fractalsynapse/platfolio" }],
  },
];

export const startingInvitations = [
  { id: "review", personId: "adrian", team: "Design review", slug: "design-review", role: "Member" },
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
