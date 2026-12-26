import { defineCollection } from 'astro:content';
import { docsSchema } from '@astrojs/starlight/schema';
import { articles } from '@platfolio/catalog/help';

// Custom pages render the live catalog. Index its metadata without duplicating article content.
export const collections = {
  docs: defineCollection({
    schema: docsSchema(),
    loader: async () => Object.entries(articles).map(([slug,article])=>({
      id:'docs/'+slug, title:article.title, description:article.summary,
    })),
  }),
};
