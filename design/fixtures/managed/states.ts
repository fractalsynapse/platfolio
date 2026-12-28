export const teamSlug = 'product-engineering';
export const platforms = {
  treeseed: { title: 'TreeSeed', version: '0.1.0', kind: 'hosted_application',
    previous: '0.0.9', summary: 'Write books and publish shared knowledge collections in your workspace.' },
  treedx: { title: 'TreeDX', version: '0.3.0', kind: 'shared_service',
    previous: '0.2.0', summary: 'Give apps a shared Git-backed service for versioned documents.' },
} as const;
export type Platform = keyof typeof platforms;
