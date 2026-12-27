import { getCollection } from 'astro:content';
import { defineMiddleware } from 'astro:middleware';
import { pageList } from './page-markdown';

/**
 * Adds the list of Markdown pages to /llms.txt. starlight-llms-txt writes the
 * file and links only its sets, and its options are read before the content
 * collection, and so the generated API pages, exist.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();
  if (context.url.pathname !== '/llms.txt') return response;
  const pages = await getCollection('docs', (page) => !page.data.draft);
  const list = pageList(pages, String(context.site));
  return new Response(`${await response.text()}\n${list}`, response);
});
