import { type Locator, type Page, expect, test } from '@playwright/test';

// The theme switch (src/components/ThemeSelect.astro). Its icon is one drawing
// whose disc is smaller as the sun than as the moon. At rest it is the current
// theme's icon, in grey; under a mouse it is the other theme's, in colour.

const DOCS = '/docs/getting-started/';
const DISC = { sun: '6px', moon: '9px' };
const GREY = { light: 'rgb(53, 56, 65)', dark: 'rgb(193, 195, 200)' };
/** Under the pointer: the light theme shows the moon, the dark one the sun. */
const HOVERED = { light: 'rgb(179, 64, 95)', dark: 'rgb(255, 179, 71)' };

const SWITCHES = [
  { where: 'header', width: 1280, selector: 'header theme-toggle button' },
  {
    where: 'phone menu',
    width: 375,
    selector: '#mermaid-lint-menu theme-toggle button',
  },
];

/** Opens the home page in a theme, with the switch at `where` showing. */
async function open(
  page: Page,
  theme: 'light' | 'dark',
  { where, width, selector }: (typeof SWITCHES)[number],
): Promise<Locator> {
  await page.setViewportSize({ width, height: 800 });
  await page.emulateMedia({ colorScheme: theme });
  await page.goto('/');
  if (where === 'phone menu')
    await page.locator('button[popovertarget="mermaid-lint-menu"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  return page.locator(selector).filter({ visible: true });
}

/** The contrast between the switch's icon and what is behind it. */
function contrast(button: Locator): Promise<number> {
  return button.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d');
    const icon = el.querySelector('svg');
    if (!ctx || !icon) throw new Error('no canvas or icon');
    // Paints the colours over each other, so see-through ones come out right.
    const luminance = (colours: string[]) => {
      for (const colour of colours) {
        ctx.fillStyle = colour;
        ctx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const behind: string[] = [];
    for (let at: Element | null = el; at; at = at.parentElement)
      behind.unshift(getComputedStyle(at).backgroundColor);
    const [low, high] = [
      luminance(behind),
      luminance([...behind, getComputedStyle(icon).color]),
    ].sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05);
  });
}

for (const at of SWITCHES) {
  for (const [theme, next, own, other] of [
    ['light', 'dark', 'sun', 'moon'],
    ['dark', 'light', 'moon', 'sun'],
  ] as const) {
    test(`the ${at.where}'s switch shows the other theme's icon under the pointer, ${theme} theme`, async ({
      page,
    }) => {
      const button = await open(page, theme, at);
      const icon = button.locator('svg');
      const disc = icon.locator('.disc');
      await expect(disc).toHaveCSS('r', DISC[own]);
      await expect(icon).toHaveCSS('color', GREY[theme]);

      await button.hover();
      await expect(disc).toHaveCSS('r', DISC[other]);
      await expect(icon).toHaveCSS('color', HOVERED[theme]);
      await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      expect(await contrast(button)).toBeGreaterThanOrEqual(3);

      // A click makes that icon the new theme's own: grey, however the pointer
      // moves on the button, until it has left and come back.
      await button.click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', next);
      const box = await button.boundingBox();
      if (!box) throw new Error('switch not drawn');
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.mouse.move(middle.x + 4, middle.y, { steps: 3 });
      await expect(button).not.toHaveAttribute('data-preview');
      await expect(disc).toHaveCSS('r', DISC[other]);
      await expect(icon).toHaveCSS('color', GREY[next]);

      await page.mouse.move(100, 400);
      await button.hover();
      await expect(disc).toHaveCSS('r', DISC[own]);
      await expect(icon).toHaveCSS('color', HOVERED[next]);
    });
  }
}

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap changes the theme without showing the other icon', async ({
    page,
  }) => {
    const button = await open(page, 'light', SWITCHES[1]);
    await button.evaluate((el) => {
      new MutationObserver(() => {
        el.dataset.previewed = '';
      }).observe(el, { attributes: true, attributeFilter: ['data-preview'] });
    });
    await button.tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(button.locator('.disc')).toHaveCSS('r', DISC.moon);
    await expect(button.locator('svg')).toHaveCSS('color', GREY.dark);
    await expect(button).not.toHaveAttribute('data-previewed');
  });
});

test('with reduced motion the icon changes at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const button = await open(page, 'light', SWITCHES[0]);
  await button.hover();
  // Not polled: there is nothing to wait for.
  const drawn = await button.evaluate((el) => {
    const icon = el.querySelector('svg');
    const disc = el.querySelector('.disc');
    if (!icon || !disc) throw new Error('no icon');
    return [getComputedStyle(disc).r, getComputedStyle(icon).color];
  });
  expect(drawn).toEqual([DISC.moon, HOVERED.light]);
});

// The keyboard has no pointer over the button, so the icon stays the current
// theme's own.
test('the keyboard presses the switch, and the choice is kept', async ({
  page,
}) => {
  const button = await open(page, 'light', SWITCHES[0]);
  await expect(button).toHaveAttribute('aria-checked', 'false');
  await button.focus();
  await page.keyboard.press('Space');
  await expect(button).toHaveAttribute('aria-checked', 'true');
  await expect(button.locator('.disc')).toHaveCSS('r', DISC.moon);
  await expect(button.locator('svg')).toHaveCSS('color', GREY.dark);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

// The switch is on a page twice, in the header and in the phone's menu, and its
// icon is drawn with masks: with the same ids, one would use the other's.
test("each switch's icon has masks of its own", async ({ page }) => {
  for (const path of ['/', DOCS]) {
    await page.goto(path);
    const ids = await page
      .locator('theme-toggle mask')
      .evaluateAll((masks) => masks.map((mask) => mask.id));
    expect(ids, path).toHaveLength(4);
    expect(new Set(ids).size, path).toBe(4);
  }
});
