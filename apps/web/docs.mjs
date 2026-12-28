import starlight from '@astrojs/starlight';
import { fileURLToPath } from 'node:url';

const articles = () => starlight({
  title: 'Platfolio', pagefind: false, prerender: false, disable404Route: true,
  // ComposeCode uses Astro's Code component outside the documentation renderer.
  expressiveCode: { removeUnusedThemes: false },
  customCss: ['@platfolio/ui/styles/guide.css'],
  components: { Search: fileURLToPath(new URL('../../packages/ui/src/components/GuideSearch.astro',import.meta.url)) },
});

// Starlight configures the entire site. Preserve the gateway's normal component
// specificity and navigation behavior outside the documentation routes.
export const documentation = () => [articles(), {
  name: 'platfolio:page-styles',
  hooks: {
    'astro:config:setup'({ updateConfig }) {
      updateConfig({ scopedStyleStrategy: 'attribute', prefetch: false });
    },
  },
}];
