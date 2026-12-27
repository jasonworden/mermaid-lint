import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { apiSymbol } from './api-symbol';

/** The fields of a `docs` collection entry these functions read. */
export interface PageSource {
  id: string;
  body?: string | undefined;
  filePath?: string | undefined;
  data: { title: string; description?: string | undefined };
}

/** The slice of an mdast node the link rewrite reads. */
interface MdNode {
  type: string;
  url?: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/**
 * The path of a page's Markdown version: `/docs/cli/` has `/docs/cli.md`.
 * Undefined for a page with no Markdown source: the hand-written MDX pages
 * (the home page, the playground) are components, and Starlight's 404 page has
 * nothing to read.
 */
export function markdownPath(
  page: Pick<PageSource, 'id' | 'filePath'>,
): string | undefined {
  if (page.id === '404' || !page.filePath?.endsWith('.md')) return undefined;
  return `/${page.id}.md`;
}

/**
 * Makes each link to a page of this site absolute, so it still works once the
 * text is out of the page, and points it at the target's Markdown version when
 * it has one (`markdownPaths`). Raw `<a href>` and `<img src>` count too: the
 * content sync writes site paths into them. Edits by source offset, so code
 * that looks like a link is left alone.
 */
export function absoluteLinks(
  markdown: string,
  site: string,
  markdownPaths: ReadonlySet<string>,
): string {
  const edits: { start: number; end: number; text: string }[] = [];
  const retarget = (url: string, start: number) => {
    const { pathname, search, hash } = new URL(url, site);
    const twin = `${pathname.replace(/\/$/, '')}.md`;
    const path = markdownPaths.has(twin) ? twin : pathname;
    edits.push({
      start,
      end: start + url.length,
      text: new URL(path + search + hash, site).href,
    });
  };
  const visit = (node: MdNode) => {
    for (const child of node.children ?? []) visit(child);
    if (node.type === 'html') {
      // The source, not the node's value: inside a quote or a list the value
      // has lost each line's prefix, so its offsets are not the document's.
      const base = node.position?.start.offset ?? 0;
      const source = markdown.slice(base, node.position?.end.offset ?? base);
      for (const m of source.matchAll(
        /(?<![\w:-])(?:href|src)\s*=\s*(["'])(\/(?!\/).*?)\1/gi,
      )) {
        const url = m[2] ?? '';
        retarget(url, base + m.index + m[0].length - url.length - 1);
      }
      return;
    }
    const { url } = node;
    if (!url?.startsWith('/') || url.startsWith('//')) return;
    // A link's URL comes after its text; a definition's, after its label.
    const from =
      node.children?.at(-1)?.position?.end.offset ??
      node.position?.start.offset ??
      0;
    const marker = node.type === 'definition' ? ']:' : '](';
    const start = markdown.indexOf(url, markdown.indexOf(marker, from));
    if (start < 0 || start >= (node.position?.end.offset ?? 0)) {
      throw new Error(`cannot locate the URL ${url} in a page's Markdown`);
    }
    retarget(url, start);
  };
  visit(
    fromMarkdown(markdown, {
      extensions: [gfm()],
      mdastExtensions: [gfmFromMarkdown()],
    }) as unknown as MdNode,
  );
  let out = markdown;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return out;
}

/** A page as one Markdown document, from the source the page is built from. */
export function pageMarkdown(
  page: PageSource,
  site: string,
  markdownPaths: ReadonlySet<string>,
): string {
  const { title, description } = page.data;
  const symbol = apiSymbol(page.id, title);
  const parts = [`# ${title}`];
  if (description) parts.push(`> ${description}`);
  if (symbol) parts.push(`\`\`\`ts\n${symbol.importLine}\n\`\`\``);
  parts.push(absoluteLinks(page.body ?? '', site, markdownPaths).trim());
  return `${parts.join('\n\n')}\n`;
}

/** One `##` list in `/llms.txt` per topic, named for its URL folder. */
const TOPICS = [
  { heading: 'Docs pages', folder: 'docs' },
  { heading: 'Rules pages', folder: 'rules' },
  { heading: 'Core API pages', folder: 'api' },
];

/** The part of `/llms.txt` that lists every page's Markdown version. */
export function pageList(pages: readonly PageSource[], site: string): string {
  const sorted = [...pages].sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const listed = new Set<PageSource>();
  const sections = TOPICS.map(({ heading, folder }) => {
    const lines = sorted.flatMap((page) => {
      const path = markdownPath(page);
      if (!path || page.id.split('/')[0] !== folder) return [];
      listed.add(page);
      const { title, description } = page.data;
      const link = `- [${title}](${new URL(path, site).href})`;
      return [description ? `${link}: ${description}` : link];
    });
    return `## ${heading}\n\n${lines.join('\n')}`;
  });
  const missed = sorted.find((page) => markdownPath(page) && !listed.has(page));
  if (missed) throw new Error(`${missed.id} is in no topic of /llms.txt`);
  return `${sections.join('\n\n')}\n`;
}
