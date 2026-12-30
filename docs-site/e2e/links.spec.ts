import { expect, type Page, test } from '@playwright/test';
import { contrastOf } from './contrast';

// Links and the contrast axe does not see: a link under the pointer, the edge
// of a control, and the demo's line numbers, which are hidden from it.
// DESIGN.md has the rules.

async function open(page: Page, path: string, theme: 'light' | 'dark') {
  // Colors are read once they have settled.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((t) => {
    localStorage.setItem('starlight-theme', t);
  }, theme);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** The accent as the browser computes it. */
const linkColor = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--sl-color-text-accent)';
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });

for (const theme of ['dark', 'light'] as const) {
  test.describe(`${theme} theme`, () => {
    test('a link in text is in the text color, and its underline turns green', async ({
      page,
    }) => {
      await open(page, '/docs/cli/', theme);
      const link = page.locator('.sl-markdown-content p > a').first();
      const text = await link.evaluate(
        (el) => getComputedStyle(el.parentElement as Element).color,
      );
      await expect(link).toHaveCSS('color', text);
      await expect(link).toHaveCSS('text-decoration-line', 'underline');
      await expect(link).toHaveCSS('text-decoration-thickness', '1px');
      await link.hover();
      await expect(link).toHaveCSS('color', text);
      await expect(link).toHaveCSS(
        'text-decoration-color',
        await linkColor(page),
      );
      await expect(link).toHaveCSS('text-decoration-thickness', '2px');
      expect(
        await contrastOf(link, 'textDecorationColor'),
      ).toBeGreaterThanOrEqual(3);
    });

    test("a post card's title turns green, with no underline", async ({
      page,
    }) => {
      await open(page, '/', theme);
      for (const card of await page.locator('.posts > li').all()) {
        const title = card.getByRole('link');
        await card.hover();
        await expect(title).toHaveCSS('color', await linkColor(page));
        await expect(title).toHaveCSS('text-decoration-line', 'none');
        expect(await contrastOf(title, 'color')).toBeGreaterThanOrEqual(4.5);
      }
    });

    test('a sidebar link turns green, and it and the current one can be read', async ({
      page,
    }) => {
      await open(page, '/docs/cli/', theme);
      const list = page.locator('.sidebar-content .top-level');
      const current = list.locator('a[aria-current="page"]');
      expect(await contrastOf(current, 'color')).toBeGreaterThanOrEqual(4.5);
      const link = list.getByRole('link', { name: 'Diagram types' });
      const green = await linkColor(page);
      await expect(link).not.toHaveCSS('color', green);
      await link.hover();
      await expect(link).toHaveCSS('color', green);
      expect(await contrastOf(link, 'color')).toBeGreaterThanOrEqual(4.5);
    });

    test("the demo's line numbers can be read", async ({ page }) => {
      await open(page, '/', theme);
      const numbers = page.locator('.line > .no:visible');
      expect(await numbers.count()).toBeGreaterThan(0);
      for (const number of await numbers.all())
        expect(await contrastOf(number, 'color')).toBeGreaterThanOrEqual(4.5);
    });

    test('the edge of a control stands out', async ({ page }) => {
      await open(page, '/playground/', theme);
      await expect(page.locator('.playground')).toHaveAttribute(
        'data-state',
        'ready',
      );
      await page.locator('[data-tab="config"]').click();
      for (const control of [
        '.sidebar input',
        '[data-strict]',
        '[data-config]',
        '[data-action="copy-config"]',
        '[data-mode="mmd"]',
      ])
        expect(
          await contrastOf(page.locator(control), 'borderTopColor'),
          control,
        ).toBeGreaterThanOrEqual(3);

      // A diagram's buttons are icons with no edge, so the icon has to stand out.
      await open(page, '/rules/prefer-flowchart/', theme);
      for (const control of ['.mermaid-enlarge', '.mermaid-source-toggle'])
        expect(
          await contrastOf(page.locator(control).first(), 'color'),
          control,
        ).toBeGreaterThanOrEqual(3);
    });
  });
}

test('only a table wider than its column is a tab stop', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/rules/');
  const tables = page.locator('.sl-markdown-content table');
  const wrong = () =>
    tables.evaluateAll(
      (all) =>
        all.filter(
          (t) => t.scrollWidth > t.clientWidth !== t.hasAttribute('tabindex'),
        ).length,
    );
  await expect.poll(wrong).toBe(0);
  const wide = page.locator('.sl-markdown-content table[tabindex="0"]').first();
  await wide.focus();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => wide.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  // A wider window has room for some of them.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(wrong).toBe(0);
});
