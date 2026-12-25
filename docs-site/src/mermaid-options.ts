import type { StarlightMermaidOptions } from '@merfolk-js/starlight-mermaid';
import { definePalette } from '@merfolk-js/starlight-mermaid/mermaid-config';

/**
 * The options `astro.config.ts` passes to `starlightMermaid()`. The playground's
 * preview (`playground/client.ts`) passes the same object to the kit's
 * `resolveMermaidConfig`, so it draws as the site's figures do.
 *
 * The palette is the kit's `rose-teal` preset, which grew out of this site's
 * own palette (three light colours are a little darker, for contrast), with
 * its dark `page` at Tailwind's slate-900.
 * Validation asks this workspace's `@mermaid-lint/core` whether each fence
 * parses; a rejected one stays an ordinary code block, since the docs may show
 * broken diagrams on purpose. The site has no feed yet, so `feed` does nothing
 * until one is added.
 */
export const MERMAID_OPTIONS: StarlightMermaidOptions = {
  palette: definePalette({ preset: 'rose-teal', dark: { page: '#0f172b' } }),
  validate: 'mermaid-lint',
  feed: { mode: 'image-and-source' },
};
