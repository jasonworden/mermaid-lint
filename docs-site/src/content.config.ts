import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { z } from 'astro/zod';

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        // The link above the home page's headline (components/Hero.astro).
        announcement: z
          .object({ label: z.string(), text: z.string(), link: z.string() })
          .optional(),
      }),
    }),
  }),
};
