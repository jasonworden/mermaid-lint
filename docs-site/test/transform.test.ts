import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PAGES, type PageEntry } from '../src/content-sync/manifest.js';
import {
  dropSoleHeading,
  listH2,
  readmeOwnersFrom,
  renderPage,
  resolveLink,
  rewriteLinks,
  sliceSections,
  stripDocHeader,
} from '../src/content-sync/transform.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel: string) => readFileSync(root + rel, 'utf8');
const page = (slug: string): PageEntry => {
  const found = PAGES.find((p) => p.slug === slug);
  if (!found) throw new Error(`no page ${slug}`);
  return found;
};

const gettingStarted = page('docs/getting-started');
const cliPage = page('docs/cli');
const remarkPage = page('docs/integrations/remark');
const readmePage: PageEntry = {
  source: 'README.md',
  slug: 'readme-like',
  title: 'README',
  group: 'Start',
};

describe('listH2 and sliceSections', () => {
  it('ignores ## lines and links inside fenced code', () => {
    const md =
      '## A\n\n```md\n## Not a heading\n[x](docs/cli.md)\n```\n\n## B\n\ntext\n';
    expect(listH2(md)).toEqual(['A', 'B']);
    expect(sliceSections(md, ['A'], 'README.md')).toContain('[x](docs/cli.md)');
    expect(rewriteLinks(md, readmePage).markdown).toContain('[x](docs/cli.md)');
  });

  it('concatenates the named sections in the order given', () => {
    const md = '# T\n\n## A\n\na\n\n## B\n\nb\n\n## C\n\nc\n';
    expect(sliceSections(md, ['C', 'A'], 'README.md')).toBe(
      '## C\n\nc\n\n## A\n\na\n',
    );
  });

  it('throws naming the source and heading for a missing section', () => {
    expect(() => sliceSections('## A\n', ['Nope'], 'README.md')).toThrow(
      'README.md: no "## Nope" section',
    );
  });
});

describe('stripDocHeader', () => {
  it('drops the H1 and the image-only nodes right after it', () => {
    const md =
      '# Pkg\n\n<img src="a.svg" width="64">\n\n[![b](https://x/y.svg)](https://x)\n\nIntro text.\n\n![late](z.png)\n';
    expect(stripDocHeader(md)).toBe('Intro text.\n\n![late](z.png)\n');
  });

  it('keeps a document that does not start with an H1', () => {
    expect(stripDocHeader('Intro\n\n# Later\n')).toBe('Intro\n\n# Later\n');
  });
});

describe('resolveLink', () => {
  it('sends a whole-file page to its slug and keeps the anchor', () => {
    expect(resolveLink('docs/cli.md#watch-mode', gettingStarted)).toEqual({
      kind: 'site',
      url: '/docs/cli/#watch-mode',
    });
    expect(resolveLink('cli.md', page('docs/cli/json-output'))).toEqual({
      kind: 'site',
      url: '/docs/cli/',
    });
  });

  it('resolves relative paths against the directory of the source', () => {
    expect(
      resolveLink('../semantic-rules.md', page('docs/integrations/astro')),
    ).toEqual({
      kind: 'site',
      url: '/rules/',
    });
  });

  it('sends a README anchor to the page or alias that owns the section', () => {
    expect(resolveLink('#performance', gettingStarted)).toEqual({
      kind: 'site',
      url: '/docs/concepts/performance/',
    });
    // A ### inside an aliased section goes where that section's alias goes.
    expect(resolveLink('#vitest', gettingStarted)).toEqual({
      kind: 'site',
      url: '/',
    });
    expect(resolveLink('docs/mermaid-version.md', readmePage)).toEqual({
      kind: 'site',
      url: '/docs/configuration/mermaid-version/',
    });
    expect(resolveLink('../../README.md#configuration', remarkPage)).toEqual({
      kind: 'site',
      url: '/docs/configuration/',
    });
    expect(resolveLink('#configuration', gettingStarted)).toEqual({
      kind: 'site',
      url: '/docs/configuration/',
    });
  });

  it('keeps an anchor on the current page and sends no anchor to the landing page', () => {
    expect(resolveLink('#why-mermaid-lint', gettingStarted)).toEqual({
      kind: 'site',
      url: '#why-mermaid-lint',
    });
    expect(resolveLink('../../README.md', remarkPage)).toEqual({
      kind: 'site',
      url: '/',
    });
  });

  it('sends an excluded README section to GitHub', () => {
    expect(resolveLink('#development', gettingStarted)).toEqual({
      kind: 'github',
      url: 'https://github.com/jasonworden/mermaid-lint/blob/main/README.md#development',
    });
  });

  it('keeps an in-page anchor on a whole-file page', () => {
    expect(resolveLink('#watch-mode', cliPage)).toEqual({ kind: 'keep' });
  });

  it("turns a link to the site itself into a path, so it's checked like any internal link", () => {
    expect(
      resolveLink('https://mermaidlint.com/rules/duplicate-ids/', cliPage),
    ).toEqual({ kind: 'site', url: '/rules/duplicate-ids/' });
    expect(
      resolveLink('https://mermaidlint.com/rules/#suppressions', cliPage),
    ).toEqual({ kind: 'site', url: '/rules/#suppressions' });
    // The old docs. host redirects to the apex, so it counts as the site too.
    expect(
      resolveLink('https://docs.mermaidlint.com/rules/duplicate-ids/', cliPage),
    ).toEqual({ kind: 'site', url: '/rules/duplicate-ids/' });
    // The bare origin is not a page path; it stays as written.
    expect(resolveLink('https://mermaidlint.com', cliPage)).toEqual({
      kind: 'keep',
    });
  });

  it('keeps absolute URLs, mailto: and protocol-relative links', () => {
    for (const href of [
      'https://example.com/x',
      'mailto:a@b.c',
      '//cdn.example.com/x',
    ]) {
      expect(resolveLink(href, cliPage)).toEqual({ kind: 'keep' });
    }
  });

  it('maps images to assets, directories to tree and other files to blob', () => {
    expect(resolveLink('packages/core/assets/favicon.svg', readmePage)).toEqual(
      {
        kind: 'asset',
        url: '/repo-assets/packages/core/assets/favicon.svg',
        repoPath: 'packages/core/assets/favicon.svg',
      },
    );
    expect(resolveLink('packages/core/', readmePage)).toEqual({
      kind: 'github',
      url: 'https://github.com/jasonworden/mermaid-lint/tree/main/packages/core',
    });
    expect(resolveLink('packages/cli/README.md#install', readmePage)).toEqual({
      kind: 'github',
      url: 'https://github.com/jasonworden/mermaid-lint/blob/main/packages/cli/README.md#install',
    });
  });

  it('throws by source and href on a link to a missing file', () => {
    expect(() => resolveLink('docs/nope.md', readmePage)).toThrow(
      'README.md: broken link docs/nope.md',
    );
  });
});

describe('rewriteLinks', () => {
  it('rewrites links, images and definitions', () => {
    const md =
      'See [the CLI](docs/cli.md#fmt "title") and ![logo](packages/core/assets/favicon.svg).\n';
    const out = rewriteLinks(md, readmePage);
    expect(out.markdown).toBe(
      'See [the CLI](/docs/cli/#fmt "title") and ![logo](/repo-assets/packages/core/assets/favicon.svg).\n',
    );
    expect(out.assets).toEqual(['packages/core/assets/favicon.svg']);
  });

  it('rewrites reference definitions and raw <img>', () => {
    const md =
      '[a][r]\n\n<img src="packages/core/assets/favicon.svg" width="96">\n\n[r]: docs/cli.md#fmt\n';
    const out = rewriteLinks(md, readmePage);
    expect(out.markdown).toContain('[r]: /docs/cli/#fmt');
    expect(out.markdown).toContain(
      'src="/repo-assets/packages/core/assets/favicon.svg"',
    );
    expect(out.assets).toEqual(['packages/core/assets/favicon.svg']);
  });

  it('rewrites href in raw <a> and leaves other attributes alone', () => {
    const out = rewriteLinks(
      '<a class="x" href="docs/cli.md">cli</a>\n',
      readmePage,
    );
    expect(out.markdown).toBe('<a class="x" href="/docs/cli/">cli</a>\n');
  });

  it('leaves everything but URLs byte-identical', () => {
    const md = [
      '| a | b |',
      '| - | - |',
      '| `x` | [ok](https://example.com) |',
      '',
      '- one',
      '  - nested *em*   spaced',
      '',
      '<details>',
      '<summary>More</summary>',
      '',
      'body',
      '</details>',
      '',
    ].join('\n');
    const out = rewriteLinks(md, readmePage);
    expect(out.markdown).toBe(md);
    expect(out.assets).toEqual([]);
  });

  it('rewrites several links on one line without shifting offsets', () => {
    const out = rewriteLinks(
      '[a](docs/cli.md) [b](docs/json-output.md#x)\n',
      readmePage,
    );
    expect(out.markdown).toBe(
      '[a](/docs/cli/) [b](/docs/cli/json-output/#x)\n',
    );
  });
});

describe('renderPage', () => {
  it('slices a README page and rewrites its links', () => {
    const { body } = renderPage(
      read('README.md'),
      page('docs/getting-started'),
    );
    expect(body.startsWith('## Quick start')).toBe(true);
    expect(body).not.toContain('## Configuration');
  });

  it('renders every manifest page from the real repo without throwing', () => {
    for (const p of PAGES) {
      expect(() => renderPage(read(p.source), p)).not.toThrow();
    }
  });
});

describe('review fixes', () => {
  it('resolves README anchors against the README text it is given', () => {
    const before = '# T\n\n## GitHub Actions\n\n### Old\n';
    const after = '# T\n\n## GitHub Actions\n\n### New\n';
    expect(readmeOwnersFrom(before).has('new')).toBe(false);
    expect(readmeOwnersFrom(after).get('new')).toBe('GitHub Actions');
    expect(() => resolveLink('#new', gettingStarted, before)).toThrow(
      'broken link #new',
    );
    expect(resolveLink('#new', gettingStarted, after)).toEqual({
      kind: 'site',
      url: '/docs/cli/github-action/#new',
    });
  });

  const sectioned: PageEntry = {
    source: 'README.md',
    sections: ['A'],
    slug: 'a',
    title: 'A',
    group: 'Start',
  };

  it('pulls in a definition that sits in another section, rewritten', () => {
    const md =
      '## A\n\nSee [the CLI][cli].\n\n## B\n\ntext\n\n[cli]: docs/cli.md#fmt\n[unused]: docs/cli.md\n';
    const { body } = renderPage(md, sectioned);
    expect(body).toContain('[cli]: /docs/cli/#fmt');
    expect(body).not.toContain('[unused]');
    expect(body).not.toContain('## B');
  });

  it('throws when a used reference has no definition anywhere', () => {
    expect(() => renderPage('## A\n\nSee [x][nope].\n', sectioned)).toThrow(
      'README.md: undefined reference [nope]',
    );
  });

  it('does not strip prose that follows a lone <img> line', () => {
    const md = '# T\n\n<img src="a.svg">\nProse right after.\n';
    expect(stripDocHeader(md)).toBe(md.slice(md.indexOf('<img')));
  });

  it('leaves data-src and empty src alone in raw HTML', () => {
    const md = '<img data-src="docs/cli.md" src="" alt="x">\n';
    expect(rewriteLinks(md, readmePage).markdown).toBe(md);
  });
});

describe('single-section pages', () => {
  it('drops the sole heading and raises the rest, leaving fences alone', () => {
    expect(
      dropSoleHeading(
        '## A\n\nIntro\n\n### B\n\nb\n\n#### C\n\n```md\n## not\n### not\n```\n',
      ),
    ).toBe('Intro\n\n## B\n\nb\n\n### C\n\n```md\n## not\n### not\n```\n');
  });

  it('renders a one-section page without its own heading', () => {
    const { body } = renderPage(
      read('README.md'),
      page('docs/cli/github-action'),
    );
    expect(body).not.toMatch(/^## GitHub Actions/m);
  });

  it('leaves a two-section page untouched', () => {
    const { body } = renderPage(
      read('README.md'),
      page('docs/getting-started'),
    );
    expect(body.startsWith('## Quick start')).toBe(true);
  });

  it('sends a link to the section itself to the page, without a fragment', () => {
    expect(resolveLink('../../README.md#github-actions', remarkPage)).toEqual({
      kind: 'site',
      url: '/docs/cli/github-action/',
    });
    expect(resolveLink('#github-actions', gettingStarted)).toEqual({
      kind: 'site',
      url: '/docs/cli/github-action/',
    });
    expect(
      resolveLink('#how-it-works', page('docs/concepts/how-it-works')),
    ).toEqual({ kind: 'site', url: '/docs/concepts/how-it-works/' });
  });
});
