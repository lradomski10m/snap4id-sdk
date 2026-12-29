import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { defineCollection, z } from 'astro:content';

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    // `documents`: the packages a page documents; PageTitle shows them with the versions in src/versions.json, so
    // every page names the version it documents. Optional only for the Partner API pages that starlight-openapi
    // renders (PageTitle fills `partner-api` in); tests/site.test.mjs requires it on every content page.
    schema: docsSchema({
      extend: z.object({
        documents: z
          .array(z.enum(['app-embed', 'embed-protocol', 'partner-api', 'purchase-verifier', 'web-embed']))
          .min(1)
          .optional(),
        // Polish pages: the first 12 hex digits of the SHA-256 of the English page they translate (site tests).
        sourceHash: z
          .string()
          .regex(/^[0-9a-f]{12}$/)
          .optional(),
      }),
    }),
  }),
};
