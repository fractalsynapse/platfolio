export const teamSlug = 'product-engineering';
export const platforms = {
  treeseed: { title: 'TreeSeed', version: '0.1.0', kind: 'hosted_application',
    previous: '0.0.9', summary: 'Write books and publish shared knowledge collections in your workspace.' },
  treedx: { title: 'TreeDX', version: '0.3.0', kind: 'shared_service',
    previous: '0.2.0', summary: 'Give apps a shared Git-backed service for versioned documents.' },
} as const;
export type Platform = keyof typeof platforms;

// Direct review and the first submission of this exact installation use the
// same record. A different target or service must produce a distinct plan.
export const researchDeployment = {
  id: '10000000-0000-4000-a000-000000000001',
  administrator: 'jordan@example.test',
  change: 'TreeSeed 0.1.0 · Research Library · TreeDX and Team Keycloak',
  hosting: 'Railway · Internal Platfolio · Research Library · Production',
};

export const treeDxDeployment = {
  id: 'managed-provide',
  change: 'TreeDX 0.3.0 · Offer the workspace service',
  hosting: 'Railway · Internal Platfolio · TreeDX · Production',
};
