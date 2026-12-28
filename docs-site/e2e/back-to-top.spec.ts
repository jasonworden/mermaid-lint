import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// "Back to top": hidden at the top of a page, in the corner once its title is
// out of view, over everything there, and never over text at the page's end,
// where nothing can be scrolled out from under it.

const PAGES = [
  '/docs/cli/',
  '/rules/',
  '/api/functions/lintdocument/',
  '/style-guide/',
];

/** Scrolls whatever scrolls: the window, or the style guide's content. */
const scrollTo = (page: Page, top: number) =>
  page.evaluate((y) => {
    const scroller =
      document.querySelector('.sg-main') ?? document.documentElement;
    scroller.scrollTo({ top: y, behavior: 'instant' });
  }, top);
const scrolled = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('.sg-main') ?? document.documentElement)
        .scrollTop,
  );

for (const path of PAGES)
  test(`${path} has it once its title is out of view`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const button = page.getByRole('button', {
      name: 'Back to top',
      exact: true,
    });
    // Phones, where the notes at the end wrap; a tablet; and a window where
    // "On this page" is under it.
    for (const width of [320, 390, 480, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      // The site's or, in the style guide, astro-lookbooklet's. Never both.
      await expect(page.locator('.back-to-top, .sg-top')).toHaveCount(1);
      await expect(button, `${width}px, top`).toBeHidden();
      await scrollTo(page, 1e6);
      await expect(button, `${width}px, end`).toBeVisible();
      const { onTop, covers } = await button.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const at = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        const covers: string[] = [];
        const texts = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        while (texts.nextNode()) {
          const text = texts.currentNode as Text;
          if (
            !text.data.trim() ||
            el.contains(text) ||
            !text.parentElement?.checkVisibility({ visibilityProperty: true })
          )
            continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          for (const line of range.getClientRects())
            if (
              line.width > 1 &&
              line.right > box.left &&
              line.left < box.right &&
              line.bottom > box.top &&
              line.top < box.bottom
            )
              covers.push(text.data.trim());
        }
        return { onTop: el.contains(at), covers };
      });
      expect(onTop, `${width}px, on top`).toBe(true);
      expect(covers, `${width}px, covers`).toEqual([]);
      await button.click();
      await expect.poll(() => scrolled(page), `${width}px`).toBe(0);
      await expect(button, `${width}px, back`).toBeHidden();
    }
  });

for (const path of ['/', '/playground/'])
  test(`${path} is short, and has none`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('.back-to-top')).toHaveCount(0);
  });

for (const theme of ['light', 'dark'] as const)
  test(`axe finds no violations with it in view, ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((t) => {
      localStorage.setItem('starlight-theme', t);
    }, theme);
    for (const path of ['/docs/cli/', '/style-guide/']) {
      await page.goto(path);
      await scrollTo(page, 1e6);
      await expect(page.locator('.back-to-top, .sg-top')).toBeVisible();
      const { violations } = await new AxeBuilder({ page })
        .include('main button:is(.back-to-top, .sg-top)')
        .analyze();
      expect(
        violations.map((v) => v.id),
        path,
      ).toEqual([]);
    }
  });

test('it scrolls smoothly, unless the reader asked for less motion', async ({
  page,
}) => {
  await page.goto('/docs/cli/');
  const behaviour = () =>
    page.evaluate(() => {
      let asked: ScrollBehavior | undefined;
      const el = document.documentElement;
      el.scrollTo = ((options: ScrollToOptions) => {
        asked = options.behavior;
      }) as typeof el.scrollTo;
      document.querySelector<HTMLElement>('.back-to-top')?.click();
      return asked;
    });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await behaviour()).toBe('smooth');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await behaviour()).toBe('instant');
});
