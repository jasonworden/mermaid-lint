import { existsSync, readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import GithubSlugger from 'github-slugger';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import {
  PAGES,
  type PageEntry,
  README_ALIASES,
  README_EXCLUDED,
} from './manifest.js';

/** The slice of an mdast node these transforms read. */
interface MdNode {
  type: string;
  value?: string;
  url?: string;
  depth?: number;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const GITHUB = 'https://github.com/jasonworden/mermaid-lint';
const SITE = 'https://mermaidlint.com';
// The site's old host, which now redirects to SITE. Links to it still count as
// links to the site.
const OLD_SITE = 'https://docs.mermaidlint.com';
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const IMAGE_EXT = /\.(?:png|svg|gif|jpe?g|webp)$/i;

/** Parses with GFM so tables and autolinks do not change node boundaries. */
function parse(markdown: string): MdNode {
  return fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  }) as unknown as MdNode;
}

const startOf = (n: MdNode) => n.position?.start.offset ?? 0;
const endOf = (n: MdNode) => n.position?.end.offset ?? 0;

/** Plain text of a node, as GitHub sees it when it slugs a heading. */
function textOf(node: MdNode): string {
  if (node.children) return node.children.map(textOf).join('');
  return node.value ?? '';
}

/** A top-level `##` heading and the offset where its section begins. */
function h2Sections(markdown: string) {
  const top = parse(markdown).children ?? [];
  const out: { text: string; start: number; end: number }[] = [];
  for (const [i, node] of top.entries()) {
    if (node.type !== 'heading' || node.depth !== 2) continue;
    const first = node.children?.[0];
    const last = node.children?.at(-1);
    const next = top
      .slice(i + 1)
      .find((n) => n.type === 'heading' && n.depth === 2);
    out.push({
      text: first && last ? markdown.slice(startOf(first), endOf(last)) : '',
      start: startOf(node),
      end: next ? startOf(next) : markdown.length,
    });
  }
  return out;
}

/** Texts of the top-level `##` headings; fenced `## ` lines are not headings. */
export function listH2(markdown: string): string[] {
  return h2Sections(markdown).map((s) => s.text);
}

/** The named `##` sections, concatenated in the order given. */
export function sliceSections(
  markdown: string,
  headings: string[],
  source: string,
): string {
  const sections = h2Sections(markdown);
  const parts = headings.map((heading) => {
    const found = sections.find((s) => s.text === heading);
    if (!found) throw new Error(`${source}: no "## ${heading}" section`);
    return markdown.slice(found.start, found.end).trimEnd();
  });
  return `${parts.join('\n\n')}\n`;
}

/**
 * A one-section slice without its own `## ` line (Starlight shows the page
 * title), every other heading raised one level. Reads mdast positions, so
 * fenced `#` lines are never touched.
 */
export function dropSoleHeading(slice: string): string {
  const edits: Edit[] = [];
  let dropped = false;
  const visit = (node: MdNode) => {
    if (node.type === 'heading') {
      if (!dropped && node.depth === 2) {
        dropped = true;
        const rest = slice.slice(endOf(node));
        const gap = /^\s*/.exec(rest)?.[0].length ?? 0;
        edits.push({ start: startOf(node), end: endOf(node) + gap, text: '' });
      } else if ((node.depth ?? 0) >= 3) {
        const at = slice.indexOf('#', startOf(node));
        edits.push({ start: at, end: at + 1, text: '' });
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(parse(slice));
  let out = slice;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return out;
}

/** True for a node that holds only images, badges or raw `<img>`. */
function isImageOnly(node: MdNode): boolean {
  if (node.type === 'html') {
    return /^\s*(?:<img\b[^>]*>\s*)+$/i.test(node.value ?? '');
  }
  if (node.type !== 'paragraph') return false;
  const onlyImages = (n: MdNode): boolean => {
    if (n.type === 'image' || n.type === 'imageReference') return true;
    if (n.type === 'html') return /^<img\b/i.test(n.value ?? '');
    if (n.type === 'text') return (n.value ?? '').trim() === '';
    if (n.type === 'break') return true;
    if (n.type === 'link' || n.type === 'linkReference') {
      return (n.children ?? []).every(onlyImages);
    }
    return false;
  };
  return (node.children ?? []).every(onlyImages);
}

/** Drops the leading `# H1` and any directly following nodes that hold only images, badges or raw <img>. */
export function stripDocHeader(markdown: string): string {
  const top = parse(markdown).children ?? [];
  const [h1] = top;
  if (!h1 || h1.type !== 'heading' || h1.depth !== 1) return markdown;
  let end = endOf(h1);
  for (const node of top.slice(1)) {
    if (!isImageOnly(node)) break;
    end = endOf(node);
  }
  return markdown.slice(end).replace(/^\s*\n/, '');
}

export type LinkTarget =
  | { kind: 'site'; url: string }
  | { kind: 'github'; url: string }
  | { kind: 'asset'; url: string; repoPath: string }
  | { kind: 'keep' };

/**
 * Which `##` section (null: before the first) owns each heading slug of a
 * README's text. Built from the text given, so an edited README is never stale.
 */
export function readmeOwnersFrom(markdown: string): Map<string, string | null> {
  const owners = new Map<string, string | null>();
  const slugger = new GithubSlugger();
  let owner: string | null = null;
  const visit = (node: MdNode) => {
    if (node.type === 'heading') {
      const slug = slugger.slug(textOf(node));
      if (!owners.has(slug)) owners.set(slug, owner);
    }
    for (const child of node.children ?? []) visit(child);
  };
  for (const node of parse(markdown).children ?? []) {
    if (node.type === 'heading' && node.depth === 2) {
      const first = node.children?.[0];
      const last = node.children?.at(-1);
      owner = first && last ? markdown.slice(startOf(first), endOf(last)) : '';
    }
    visit(node);
  }
  return owners;
}

let ownersCache:
  | { text: string; owners: Map<string, string | null> }
  | undefined;

/** The owners map for `text`, rebuilt only when the README text changes. */
function readmeOwnerOf(
  anchor: string,
  text: string,
): string | null | undefined {
  if (ownersCache?.text !== text) {
    ownersCache = { text, owners: readmeOwnersFrom(text) };
  }
  return ownersCache.owners.get(anchor);
}

const site = (url: string): LinkTarget => ({ kind: 'site', url });
const github = (
  kind: 'blob' | 'tree',
  path: string,
  anchor: string,
): LinkTarget => ({
  kind: 'github',
  url: `${GITHUB}/${kind}/main/${path}${anchor ? `#${anchor}` : ''}`,
});

/** The slug GitHub gives a `##` heading written as `text`. */
const ownSlug = (text: string) =>
  new GithubSlugger().slug(textOf(parse(`## ${text}`)));

/** Where a link into the root README's `anchor` lands on the site. */
function readmeAnchor(
  anchor: string,
  page: PageEntry,
  broken: Error,
  readme: string,
): LinkTarget {
  if (!anchor) return site('/');
  const owner = readmeOwnerOf(anchor, readme);
  if (owner === undefined) throw broken;
  if (owner === null) return site('/');
  const home = PAGES.find(
    (p) => p.source === 'README.md' && p.sections?.includes(owner),
  );
  if (home) {
    if (home.sections?.length === 1 && anchor === ownSlug(owner)) {
      return site(`/${home.slug}/`);
    }
    return site(
      home.slug === page.slug ? `#${anchor}` : `/${home.slug}/#${anchor}`,
    );
  }
  const alias = README_ALIASES[owner];
  if (alias !== undefined) return site(alias === '' ? '/' : `/${alias}/`);
  if (README_EXCLUDED.includes(owner))
    return github('blob', 'README.md', anchor);
  throw broken;
}

/** `readme` is the root README's text; it defaults to the file on disk. */
export function resolveLink(
  href: string,
  page: PageEntry,
  readme?: string,
  repoRoot: string = REPO_ROOT,
): LinkTarget {
  const readmeText = () =>
    readme ?? readFileSync(`${repoRoot}README.md`, 'utf8');
  // A link to the site itself, which source Markdown uses for pages that have
  // no file in the repo (one per rule), becomes a path: it then works in a
  // dev server and preview, and the link validator checks it.
  if (href.startsWith(`${SITE}/`)) return site(href.slice(SITE.length));
  if (href.startsWith(`${OLD_SITE}/`)) {
    return site(href.slice(OLD_SITE.length));
  }
  if (EXTERNAL.test(href)) return { kind: 'keep' };
  const broken = new Error(`${page.source}: broken link ${href}`);
  const hash = href.indexOf('#');
  const rawPath = hash < 0 ? href : href.slice(0, hash);
  const anchor = hash < 0 ? '' : href.slice(hash + 1);

  if (rawPath === '') {
    if (page.source === 'README.md')
      return readmeAnchor(anchor, page, broken, readmeText());
    return { kind: 'keep' };
  }

  let path = rawPath;
  try {
    path = decodeURI(rawPath);
  } catch {
    // keep the raw path
  }
  const target = path.startsWith('/')
    ? posix.normalize(path.slice(1))
    : posix.join(posix.dirname(page.source), path);
  const clean = posix.normalize(target).replace(/\/$/, '');
  if (clean.startsWith('..')) throw broken;

  if (clean === 'README.md')
    return readmeAnchor(anchor, page, broken, readmeText());
  const whole = PAGES.find((p) => p.source === clean && !p.sections);
  if (whole) return site(`/${whole.slug}/${anchor ? `#${anchor}` : ''}`);

  const onDisk = `${repoRoot}${clean}`;
  if (!existsSync(onDisk)) throw broken;
  if (statSync(onDisk).isDirectory()) return github('tree', clean, anchor);
  if (IMAGE_EXT.test(clean)) {
    return { kind: 'asset', url: `/repo-assets/${clean}`, repoPath: clean };
  }
  return github('blob', clean, anchor);
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

/** Rewrites every link, image, definition and raw `<img src>`/`<a href>` URL. Returns the text and the assets to copy. */
export function rewriteLinks(
  markdown: string,
  page: PageEntry,
  repoRoot?: string,
): { markdown: string; assets: string[] } {
  const edits: Edit[] = [];
  const assets = new Set<string>();

  /** Replaces the URL found by `find` when the link needs rewriting. */
  const retarget = (href: string, find: () => number) => {
    const target = resolveLink(href, page, undefined, repoRoot);
    if (target.kind === 'keep') return;
    if (target.kind === 'asset') assets.add(target.repoPath);
    const start = find();
    edits.push({ start, end: start + href.length, text: target.url });
  };

  const locate = (node: MdNode, marker: string, from: number) => {
    const url = node.url ?? '';
    const at = markdown.indexOf(marker, from);
    const start = at < 0 ? -1 : markdown.indexOf(url, at + marker.length);
    if (start < 0 || start >= endOf(node)) {
      throw new Error(`${page.source}: cannot locate the URL ${url}`);
    }
    return start;
  };

  const visit = (node: MdNode) => {
    const url = node.url;
    if (url && node.type === 'link') {
      // A bare URL or `<url>` autolink has no `](`: its text is its target,
      // so it stays as written.
      if (!markdown.slice(startOf(node), endOf(node)).includes('](')) return;
      const last = node.children?.at(-1);
      retarget(url, () =>
        locate(node, '](', last ? endOf(last) : startOf(node)),
      );
    } else if (url && node.type === 'image') {
      retarget(url, () => locate(node, '](', startOf(node)));
    } else if (url && node.type === 'definition') {
      retarget(url, () => locate(node, ']:', startOf(node)));
    } else if (node.type === 'html') {
      const base = startOf(node);
      const raw = markdown.slice(base, endOf(node));
      for (const m of raw.matchAll(
        /(?<![\w:-])(?:src|href)\s*=\s*(["'])(.*?)\1/gi,
      )) {
        const value = m[2] ?? '';
        if (value === '') continue;
        const valueStart = base + m.index + m[0].length - value.length - 1;
        retarget(value, () => valueStart);
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(parse(markdown));

  let out = markdown;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return { markdown: out, assets: [...assets] };
}

/** Every `[text][label]` that stayed literal text because `label` has no definition. */
function undefinedReference(markdown: string): string | undefined {
  let found: string | undefined;
  const visit = (node: MdNode) => {
    if (node.type === 'text' && found === undefined) {
      found = /\[[^\]]*\]\[([^\]]+)\]/.exec(node.value ?? '')?.[1];
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(parse(markdown));
  return found;
}

/**
 * The slice, plus the reference definitions it uses that sit in other
 * sections of the source (appended, so they are rewritten like any other).
 */
function withDefinitions(slice: string, source: string, page: PageEntry) {
  const defs = new Map<string, string>();
  const collect = (text: string) => {
    for (const node of parse(text).children ?? []) {
      if (node.type === 'definition') {
        const id = (node as MdNode & { identifier?: string }).identifier ?? '';
        defs.set(id, text.slice(startOf(node), endOf(node)));
      }
    }
  };
  collect(source);
  const inSlice = new Set<string>();
  for (const node of parse(slice).children ?? []) {
    if (node.type === 'definition') {
      inSlice.add((node as MdNode & { identifier?: string }).identifier ?? '');
    }
  }
  const missing = [...defs].filter(([id]) => !inSlice.has(id));
  const candidate = `${slice}\n${missing.map(([, raw]) => raw).join('\n\n')}\n`;
  const used = new Set<string>();
  const visit = (node: MdNode) => {
    if (node.type === 'linkReference' || node.type === 'imageReference') {
      used.add((node as MdNode & { identifier?: string }).identifier ?? '');
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(parse(candidate));
  const unresolved = undefinedReference(candidate);
  if (unresolved !== undefined) {
    throw new Error(`${page.source}: undefined reference [${unresolved}]`);
  }
  const extra = missing.filter(([id]) => used.has(id)).map(([, raw]) => raw);
  return extra.length ? `${slice}\n${extra.join('\n')}\n` : slice;
}

/** Slice or strip, then rewrite. */
export function renderPage(
  sourceText: string,
  page: PageEntry,
  repoRoot?: string,
): { body: string; assets: string[] } {
  let text: string;
  if (page.sections) {
    const slice = sliceSections(sourceText, page.sections, page.source);
    text = withDefinitions(
      page.sections.length === 1 ? dropSoleHeading(slice) : slice,
      sourceText,
      page,
    );
  } else {
    text = stripDocHeader(sourceText);
  }
  const { markdown, assets } = rewriteLinks(text, page, repoRoot);
  return { body: markdown, assets };
}
