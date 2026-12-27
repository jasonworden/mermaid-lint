import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { markdownPath } from './page-markdown';

/** Points each page's `<head>` at its Markdown version. */
export const onRequest = defineRouteMiddleware((context) => {
  const { entry, head } = context.locals.starlightRoute;
  const path = markdownPath(entry);
  if (!path) return;
  head.push({
    tag: 'link',
    attrs: {
      rel: 'alternate',
      type: 'text/markdown',
      href: new URL(path, context.site).href,
    },
  });
});
