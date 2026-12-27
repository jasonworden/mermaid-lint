import GithubSlugger from 'github-slugger';
import type { Docs, Page, Section } from './docs.ts';
import { termRarity } from './docs.ts';
import { tokenize } from './tokenize.ts';

/**
 * What the terms of a title or heading share out, beside the most its use in the text
 * can add (`K1 + 1`). Kept apart from the text, so that a long page is not
 * marked down for the words in its own title.
 */
const NAMED_IN = { title: 6, titleOfSubsection: 1, heading: 2 };
/**
 * How much of its weight a page keeps, where that is not all of it. The two
 * references that say how to set anything up are terse tables, so they need
 * help; the rest here should come below a guide that answers as well.
 */
const PAGE_SHARE: [path: RegExp, share: number][] = [
  [/^\/(?:docs\/configuration|rules)\.md$/, 1.6],
  [/^\/api\//, 0.5],
  [/^\/docs\/(?:concepts\/|release-history)/, 0.7],
  [/^\/rules\//, 0.7],
];
/** Postings are 16-bit: weights are scaled to keep two decimals. */
const SCALE = 100;
const MAX_UINT16 = 0xffff;
/**
 * A heading on this many pages (`See also`, `Parameters`) names a part of a
 * template, not a subject, so its text stays in the section above it.
 */
const TEMPLATE_HEADING_PAGES = 10;
/** A term in more than this share of sections tells them apart no better. */
const COMMON_TERM_SHARE = 0.5;
// BM25's usual constants: how soon repeats stop counting, and how much a long
// section is marked down.
const K1 = 1.2;
const B = 0.4;

interface Heading {
  text: string;
  anchor: string;
  start: number;
}

/** A page's `##` and deeper headings, with the anchors the site gives them. */
export function headings(markdown: string): Heading[] {
  const slugger = new GithubSlugger();
  const found: Heading[] = [];
  let fence = '';
  let start = 0;
  for (const line of markdown.split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      const [, ticks = '', info = ''] = marker;
      if (!fence) fence = ticks;
      else if (ticks.startsWith(fence) && !info.trim()) fence = '';
    } else if (!fence) {
      const heading = /^#{2,6} +(.*?)(?: +#+)?\s*$/.exec(line)?.[1];
      if (heading !== undefined) {
        const text = heading
          .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/<[^>]+>|[`*\\]/g, '');
        found.push({ text, anchor: slugger.slug(text), start });
      }
    }
    start += line.length + 1;
  }
  return found;
}

/**
 * The docs and their search index, from each page's path and Markdown. The
 * same pages always give the same index.
 */
export function buildDocs(
  sources: readonly { path: string; markdown: string }[],
): Docs {
  const pages: Page[] = [];
  const sections: Section[] = [];
  const bodies: SectionTerms[] = [];
  let text = '';

  const parsed = [...sources]
    .sort((a, b) => (a.path < b.path ? -1 : 1))
    .map((source) => ({ ...source, headings: headings(source.markdown) }));
  const pagesWith = new Map<string, number>();
  for (const page of parsed) {
    for (const heading of new Set(page.headings.map((h) => h.text))) {
      pagesWith.set(heading, (pagesWith.get(heading) ?? 0) + 1);
    }
  }

  for (const { path, markdown, headings: all } of parsed) {
    const title = /^# (.+)/.exec(markdown)?.[1];
    if (!title) throw new Error(`${path} does not start with a # title`);
    const base = text.length;
    const page = pages.length;
    const share = PAGE_SHARE.find(([paths]) => paths.test(path))?.[1] ?? 1;
    pages.push({ path, title, start: base, end: base + markdown.length });
    text += markdown;

    const kept = all.filter(
      (h) => (pagesWith.get(h.text) ?? 0) < TEMPLATE_HEADING_PAGES,
    );
    const starts = [{ text: '', anchor: '', start: 0 }, ...kept];
    starts.forEach(({ text: heading, anchor, start }, i) => {
      const end = starts[i + 1]?.start ?? markdown.length;
      const named = new Map<string, number>();
      const name = (words: string, by: number) => {
        const terms = new Set(tokenize(words));
        for (const term of terms) {
          named.set(term, (named.get(term) ?? 0) + by / Math.sqrt(terms.size));
        }
      };
      name(heading, NAMED_IN.heading);
      name(title, heading ? NAMED_IN.titleOfSubsection : NAMED_IN.title);
      sections.push({
        page,
        heading,
        anchor,
        start: base + start,
        end: base + end,
      });
      bodies.push({ body: tokenize(markdown.slice(start, end)), named, share });
    });
  }

  return { pages, sections, text, ...index(bodies) };
}

interface SectionTerms {
  body: string[];
  /** What each term adds for being in the title or heading. */
  named: Map<string, number>;
  /** The share of the weights to keep, from `PAGE_SHARE`. */
  share: number;
}

/** Each term's weight in each section that has it: BM25, plus `named`. */
function index(
  sections: readonly SectionTerms[],
): Pick<Docs, 'terms' | 'offsets' | 'postings'> {
  const count = sections.length;
  if (count > MAX_UINT16) throw new Error(`${count} sections do not fit`);
  const average = sections.reduce((sum, s) => sum + s.body.length, 0) / count;

  const found = new Map<string, [section: number, weight: number][]>();
  sections.forEach(({ body, named, share }, section) => {
    const uses = new Map<string, number>();
    for (const term of body) uses.set(term, (uses.get(term) ?? 0) + 1);
    const long = 1 - B + (B * body.length) / average;
    for (const term of new Set([...uses.keys(), ...named.keys()])) {
      const tf = uses.get(term) ?? 0;
      const weight =
        (tf * (K1 + 1)) / (tf + K1 * long) + (named.get(term) ?? 0);
      const list = found.get(term) ?? [];
      list.push([section, weight * share]);
      found.set(term, list);
    }
  });

  const terms: string[] = [];
  const offsets = [0];
  const postings: number[] = [];
  for (const [term, list] of [...found].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (count > 2 && list.length > count * COMMON_TERM_SHARE) continue;
    const rarity = termRarity(list.length, count);
    terms.push(term);
    for (const [section, weight] of list) {
      const scaled = Math.max(1, Math.round(weight * rarity * SCALE));
      if (scaled > MAX_UINT16) throw new Error(`${term} weighs ${scaled}`);
      postings.push(section, scaled);
    }
    offsets.push(postings.length);
  }
  return { terms, offsets, postings: Uint16Array.from(postings) };
}
