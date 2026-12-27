import { getCollection } from 'astro:content';
import type { APIRoute, GetStaticPaths } from 'astro';
import { markdownPath, pageMarkdown } from '../page-markdown';

// Each page's Markdown version, at the page's URL with `.md` for its last
// slash (/docs/cli/ → /docs/cli.md). See "Markdown pages" in AGENTS.md.
export const prerender = true;

export const getStaticPaths = (async () => {
  const pages = await getCollection('docs', (page) => !page.data.draft);
  const withMarkdown = pages.filter((page) => markdownPath(page));
  const markdownPaths = new Set(withMarkdown.map((p) => `/${p.id}.md`));
  return withMarkdown.map((page) => ({
    params: { slug: page.id },
    props: { page, markdownPaths },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props, site }) =>
  new Response(pageMarkdown(props.page, String(site), props.markdownPaths), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
