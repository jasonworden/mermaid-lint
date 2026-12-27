import { tokenize } from './tokenize.ts';

export const SITE = 'https://mermaidlint.com';

/** One page's Markdown version: `text.slice(start, end)` of the whole docs. */
export interface Page {
  /** `/docs/cli.md` */
  path: string;
  title: string;
  start: number;
  end: number;
}

/** A stretch of a page that search can return on its own. */
export interface Section {
  /** Index of its page in `pages`. */
  page: number;
  /** Empty for the part of a page above its first section. */
  heading: string;
  anchor: string;
  start: number;
  end: number;
}

/** What the build writes as JSON, beside the postings and the text. */
export interface IndexData {
  pages: Page[];
  sections: Section[];
  /** Every indexed term, sorted by code unit. */
  terms: string[];
  /** Where each term's postings start in `postings`, and one past the last. */
  offsets: number[];
}

/**
 * The docs with their search index. `postings` holds pairs: the number of a
 * section that has the term, and the term's weight there. All scoring is done
 * at build time, so a search only adds weights up.
 */
export interface Docs extends IndexData {
  postings: Uint16Array;
  text: string;
}

export interface SearchResult {
  title: string;
  heading: string;
  /** The page's Markdown version, as `getPage` takes it. */
  path: string;
  /** The page on the site, at the section. */
  url: string;
  snippet: string;
}

/** More terms than any question needs; the rest are ignored. */
const MAX_TERMS = 16;
/** How many longer terms an unknown word stands for, as `flowch` does. */
const MAX_COMPLETIONS = 20;
const SNIPPET_LENGTH = 400;
/** A snippet comes from the start of a section, so a long one costs no more. */
const SNIPPET_SOURCE_LENGTH = 3000;

/** The first position in sorted `terms` that is not before `term`. */
function lowerBound(terms: readonly string[], term: string): number {
  let low = 0;
  let high = terms.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((terms[middle] as string) < term) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** How much a term in `uses` of `count` sections tells them apart (BM25's idf). */
export function termRarity(uses: number, count: number): number {
  return Math.log(1 + (count - uses + 0.5) / (uses + 0.5));
}

/**
 * The `limit` best pages for `query`, each at the section that fits it best.
 * A page is ranked by how well its best section for each term covers that
 * term, so a question whose words are spread over a page still finds it.
 */
export function searchDocs(
  docs: Docs,
  query: string,
  limit: number,
): SearchResult[] {
  const { pages, sections, postings, offsets } = docs;
  const terms = [...new Set(tokenize(query))].slice(0, MAX_TERMS);
  const sectionScores = new Float64Array(sections.length);
  const pageScores = new Float64Array(pages.length);
  // How much of the query each page has, a rare term counting for more.
  const covered = new Float64Array(pages.length);

  for (const term of terms) {
    const matches = matchingTerms(docs.terms, term);
    // The term's best weight on each page.
    const best = new Map<number, number>();
    let uses = 0;
    for (const at of matches) {
      const start = offsets[at] as number;
      const end = offsets[at + 1] as number;
      uses += (end - start) / 2;
      for (let p = start; p < end; p += 2) {
        const section = postings[p] as number;
        const weight = (postings[p + 1] as number) / matches.length;
        const { page } = sections[section] as Section;
        sectionScores[section] = (sectionScores[section] as number) + weight;
        if (weight > (best.get(page) ?? 0)) best.set(page, weight);
      }
    }
    const rarity = termRarity(Math.min(uses, sections.length), sections.length);
    for (const [page, weight] of best) {
      pageScores[page] = (pageScores[page] as number) + weight;
      covered[page] = (covered[page] as number) + rarity;
    }
  }

  const bestSection = new Map<number, number>();
  sections.forEach(({ page }, section) => {
    const score = sectionScores[section] as number;
    const current = bestSection.get(page);
    if (score > (current === undefined ? 0 : (sectionScores[current] ?? 0))) {
      bestSection.set(page, section);
    }
  });
  return [...bestSection]
    .map(([page, section]) => ({
      section,
      score:
        ((pageScores[page] as number) + (sectionScores[section] as number)) *
        (covered[page] as number),
    }))
    .sort((a, b) => b.score - a.score || a.section - b.section)
    .slice(0, limit)
    .map(({ section }) => {
      const found = sections[section] as Section;
      const { path, title } = pages[found.page] as Page;
      return {
        title,
        heading: found.heading,
        path,
        url: pageUrl(path, found.anchor),
        snippet: snippet(docs.text, found, terms),
      };
    });
}

/**
 * Where `term` is in the sorted `terms`; when it is not there, the terms it
 * begins, so that `flowch` still finds `flowchart`.
 */
function matchingTerms(terms: readonly string[], term: string): number[] {
  const at = lowerBound(terms, term);
  if (terms[at] === term) return [at];
  const longer: number[] = [];
  if (term.length < 3) return longer;
  for (let t = at; longer.length < MAX_COMPLETIONS; t++) {
    if (!terms[t]?.startsWith(term)) break;
    longer.push(t);
  }
  return longer;
}

/** The page a Markdown version belongs to: `/docs/cli.md` is `/docs/cli/`. */
function pageUrl(path: string, anchor: string): string {
  const url = `${SITE}${path.replace(/\.md$/, '/')}`;
  return anchor ? `${url}#${anchor}` : url;
}

/** Some of a section's text on one line, from near its first matched word. */
function snippet(text: string, section: Section, terms: string[]): string {
  const { start, end } = section;
  const flat = text
    .slice(start, Math.min(end, start + SNIPPET_SOURCE_LENGTH))
    .replace(/^#+ .*\n/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= SNIPPET_LENGTH) return flat;
  const lower = flat.toLowerCase();
  // A term is letters, digits, - and _, so it needs no escaping.
  const found = terms
    .map((term) => lower.search(new RegExp(`\\b${term}`)))
    .filter((at) => at >= 0);
  const first = found.length > 0 ? Math.min(...found) : 0;
  const from = Math.max(0, Math.min(first - 80, flat.length - SNIPPET_LENGTH));
  const to = from + SNIPPET_LENGTH;
  return `${from > 0 ? '…' : ''}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`;
}

/**
 * The page `path` names, in any form an agent is likely to hold: its Markdown
 * path, its path on the site, or either as a URL, with or without a fragment.
 */
export function findPage(docs: Docs, path: string): Page | undefined {
  let url: URL;
  try {
    url = new URL(path.trim(), `${SITE}/`);
  } catch {
    return undefined;
  }
  if (url.host !== new URL(SITE).host) return undefined;
  const name = url.pathname.replace(/(?:\/|\.md|\/index\.html)$/, '');
  return docs.pages.find((page) => page.path === `${name}.md`);
}

export function pageText(docs: Docs, page: Page): string {
  return docs.text.slice(page.start, page.end);
}
