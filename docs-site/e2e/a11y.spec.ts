import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';

// axe on a page of each kind the site builds, in both themes: any violation
// fails. header-contrast.spec.ts stays: it checks the header buttons on hover
// too, which axe never sees.

const PAGES = [
  // The home page: the hero, the demo and its diagrams.
  { path: '/', name: 'home page' },
  // A docs page with a Mermaid figure.
  { path: '/docs/concepts/how-it-works/', name: 'docs page' },
  // A generated API reference page, with its import line.
  { path: '/api/functions/lintdocument/', name: 'API page' },
  // A generated rule page, with its correct and incorrect diagrams.
  { path: '/rules/prefer-flowchart/', name: 'rule page' },
  // The playground: the CodeMirror editor, findings and preview.
  { path: '/playground/', name: 'playground' },
  // Every shared piece, in a light and a dark panel, so each run covers both.
  { path: '/style-guide/', name: 'style guide' },
];

/** Opens a page in a theme and waits until it has settled. */
async function open(page: Page, path: string, theme: 'light' | 'dark') {
  // Starlight reads the stored choice before first paint.
  await page.addInitScript((t) => {
    localStorage.setItem('starlight-theme', t);
  }, theme);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  if (path === '/playground/') {
    await expect(page.locator('.playground')).toHaveAttribute(
      'data-state',
      'ready',
    );
    await expect(page.locator('.cm-content')).toBeVisible();
  }
  // Every Mermaid figure has drawn its diagram.
  await expect(page.locator('pre.mermaid:not(:has(svg))')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  // Expressive Code's script makes each code block that overflows focusable
  // (tabindex) once the browser is idle; before that, axe reports it.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [...document.querySelectorAll('.expressive-code pre')].filter(
            (pre) =>
              pre.scrollWidth > pre.clientWidth &&
              !pre.hasAttribute('tabindex'),
          ).length,
      ),
    )
    .toBe(0);
}

/** axe on the page, less what this site cannot fix itself. */
function axe(page: Page) {
  return (
    new AxeBuilder({ page })
      // Starlight's search button is named "Search" but also shows its
      // shortcut (Ctrl K), so axe reports label-content-name-mismatch. The
      // button is Starlight's, used unchanged.
      .exclude('button[data-open-modal]')
      // Mermaid draws each diagram as an <svg role="img"> with no name unless
      // the diagram sets accTitle; the figure's caption is beside it, not
      // linked to it. A fix belongs in astro-mermaid-kit (or the diagrams'
      // sources), not here.
      .disableRules(['svg-img-alt'])
  );
}

test.use({ viewport: { width: 1280, height: 800 } });

for (const theme of ['light', 'dark'] as const) {
  for (const { path, name } of PAGES) {
    test(`axe finds no violations on the ${name} (${path}), ${theme} theme`, async ({
      page,
    }) => {
      await open(page, path, theme);
      const { violations } = await axe(page).analyze();
      const summary = violations.map(
        (v) =>
          `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
      );
      expect(summary).toEqual([]);
    });
  }
}
