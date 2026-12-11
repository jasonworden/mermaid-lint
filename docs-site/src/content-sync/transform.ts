import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

/** Parses with GFM so tables and autolinks do not change node boundaries. */
function parse(markdown: string) {
  return fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

/** Texts of the top-level `##` headings; fenced `## ` lines are not headings. */
export function listH2(markdown: string): string[] {
  const out: string[] = [];
  for (const node of parse(markdown).children) {
    if (node.type !== 'heading' || node.depth !== 2) continue;
    const start = node.children[0]?.position?.start.offset;
    const end = node.children.at(-1)?.position?.end.offset;
    out.push(
      start === undefined || end === undefined
        ? ''
        : markdown.slice(start, end),
    );
  }
  return out;
}
