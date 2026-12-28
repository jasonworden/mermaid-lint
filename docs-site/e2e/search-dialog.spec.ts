import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';

// The search dialog is rows from edge to edge: the field at the top, which
// stays put, and "Load more results" at the end (src/styles/site.css). Its
// markup is Pagefind's, so a Starlight or Pagefind bump can break the styles.

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} not drawn`);
  return box;
}

/** Opens the dialog and searches for a word with more than one page of results. */
async function search(page: Page) {
  await page.goto('/docs/getting-started/');
  // Pagefind draws the field once the browser is idle.
  await expect(page.locator('.pagefind-ui__search-input')).toBeAttached();
  await page.locator('button[data-open-modal]').click();
  await page.locator('.pagefind-ui__search-input').fill('config');
  await expect(page.locator('.pagefind-ui__result').first()).toBeVisible();
}

for (const { name, viewport } of [
  { name: 'a desktop', viewport: { width: 1280, height: 800 } },
  { name: 'a phone', viewport: { width: 375, height: 812 } },
]) {
  test(`the field stays put and the last row reaches both edges on ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await search(page);
    const field = page.locator('.pagefind-ui__search-input');
    const more = page.locator('.pagefind-ui__button');
    const results = page.locator('.pagefind-ui__result');
    const before = await boxOf(field);
    const count = await results.count();

    await more.scrollIntoViewIfNeeded();
    expect(await boxOf(field)).toEqual(before);

    const frame = await boxOf(page.locator('.dialog-frame'));
    const row = await boxOf(more);
    expect(row.x).toBeCloseTo(frame.x, 0);
    // Less a scrollbar, where one takes up room.
    const width = await page
      .locator('.pagefind-ui__drawer')
      .evaluate((el) => el.clientWidth);
    expect(row.width).toBeCloseTo(width, 0);

    await more.click();
    await expect.poll(() => results.count()).toBeGreaterThan(count);
  });
}

test('the dialog does not flash small while it searches again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await search(page);
  const dialog = page.locator('site-search dialog');
  const { height } = await boxOf(dialog);
  // Hold the next query open, to look at the dialog while it runs.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/pagefind/**', async (route) => {
    await held;
    await route.continue();
  });
  await page.locator('.pagefind-ui__search-input').fill('sequence');
  await expect(page.locator('.pagefind-ui__results')).toHaveCount(0);
  expect((await boxOf(dialog)).height).toBe(height);
  release();
  await expect(page.locator('.pagefind-ui__result').first()).toBeVisible();
});

test('matched words are highlighted in the results', async ({ page }) => {
  await search(page);
  const mark = page.locator('.pagefind-ui__result-excerpt mark').first();
  await expect(mark).toBeVisible();
  await expect(mark).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('on a phone, clear and Cancel do not overlap', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await search(page);
  const clear = await boxOf(page.locator('.pagefind-ui__search-clear'));
  const cancel = await boxOf(page.locator('button[data-close-modal]'));
  expect(clear.x + clear.width).toBeLessThanOrEqual(cancel.x);
});

test('pages to start from show until something is typed', async ({ page }) => {
  await page.goto('/docs/getting-started/');
  const field = page.locator('.pagefind-ui__search-input');
  await expect(field).toBeAttached();
  await page.locator('button[data-open-modal]').click();
  const start = page.getByRole('navigation', { name: 'Start here' });
  await expect(start).toBeVisible();
  // Straight from the field to the list: the clear button is not there yet.
  await expect(field).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(start.getByRole('link').first()).toBeFocused();

  const links = await start.getByRole('link').all();
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    const href = await link.getAttribute('href');
    expect((await page.request.get(href ?? '')).status(), `${href}`).toBe(200);
  }

  await field.fill('config');
  await expect(page.locator('.pagefind-ui__result').first()).toBeVisible();
  await expect(start).toBeHidden();
  await page.locator('.pagefind-ui__search-clear').click();
  await expect(start).toBeVisible();

  await start.getByRole('link', { name: 'Configuration' }).click();
  await expect(page).toHaveURL('/docs/configuration/');
});

for (const { name, viewport } of [
  { name: 'a phone on its side', viewport: { width: 667, height: 340 } },
  { name: 'a short window', viewport: { width: 1000, height: 320 } },
]) {
  test(`the pages to start from stay below the field on ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/docs/getting-started/');
    const field = page.locator('.pagefind-ui__search-input');
    await expect(field).toBeAttached();
    await page.locator('button[data-open-modal]').click();
    const start = page.locator('.search-start');
    const { y, height } = await boxOf(field);
    const top = (await boxOf(start)).y;
    expect(top).toBeGreaterThanOrEqual(y + height);
    // And before Pagefind has drawn the field, they are already there.
    await page.locator('.pagefind-ui').evaluate((el) => el.remove());
    expect((await boxOf(start)).y).toBe(top);
  });
}

// The keys (src/search-keys.ts): focus stays in the field, and one highlight
// moves through the results and "Load more results".

const field = (page: Page) => page.locator('.pagefind-ui__search-input');
const options = (page: Page) =>
  page.locator('site-search dialog').getByRole('option');
const lit = (page: Page) =>
  page.locator('site-search dialog [aria-selected="true"]');
const hints = (page: Page) => page.locator('site-search .search-keys');

/** Until the results are those of this search, each with its link drawn. */
async function drawn(page: Page, term: string) {
  await expect(page.locator('.pagefind-ui__message')).toHaveText(
    new RegExp(`for ${term}$`),
  );
  await expect(page.locator('.pagefind-ui__result-link').first()).toBeVisible();
  await expect(page.locator('.pagefind-ui__result:not(:has(a))')).toHaveCount(
    0,
  );
}

async function expectLit(page: Page, index: number) {
  const option = options(page).nth(index);
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(lit(page)).toHaveCount(1);
  await expect(field(page)).toHaveAttribute(
    'aria-activedescendant',
    (await option.getAttribute('id')) ?? 'no id',
  );
}

/** The address of a search's first result, leaving an empty field. */
async function topResult(page: Page, term: string) {
  await field(page).fill(term);
  await drawn(page, term);
  const href = await options(page).first().getAttribute('href');
  await field(page).fill('');
  return href ?? '';
}

/** Holds back what Pagefind fetches from here on, until the call returned. */
async function hold(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/pagefind/**', async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test('arrow keys move one highlight, and focus stays in the field', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  const count = await options(page).count();
  await expect(options(page).last()).toHaveText('Load more results');
  await expectLit(page, 0);
  await page.keyboard.press('ArrowDown');
  await expectLit(page, 1);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expectLit(page, count - 1);
  await page.keyboard.press('ArrowDown');
  await expectLit(page, 0);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute('role', 'combobox');
  await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('listbox', { name: 'Results' })).toBeVisible();
});

test('one row at most is tinted, and its title keeps its color', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  const rows = page.locator(
    '.pagefind-ui__result-title:not(.pagefind-ui__result-nested *), .pagefind-ui__result-nested',
  );
  const tints = () =>
    rows.evaluateAll((all) =>
      all.map((row) => getComputedStyle(row).backgroundColor),
    );
  const tinted = async () => {
    const all = await tints();
    // What most rows have is the color at rest.
    const rest = all.at(-1);
    return all.flatMap((color, i) => (color === rest ? [] : [i]));
  };
  const titles = () =>
    page
      .locator('.pagefind-ui__result-link')
      .evaluateAll((all) => [
        ...new Set(all.map((link) => getComputedStyle(link).color)),
      ]);
  expect(await tinted()).toEqual([0]);
  await page.keyboard.press('ArrowDown');
  await expect.poll(tinted).toEqual([1]);
  // Also under the pointer, with focus elsewhere in the dialog.
  await page.locator('.pagefind-ui__search-clear').focus();
  expect(await tinted()).toEqual([1]);
  expect(await titles()).toHaveLength(1);
});

test('a page to start from is lit by the tint alone, one at most', async ({
  page,
}) => {
  await open(page);
  const rows = page.locator('.search-start li');
  const looks = () =>
    rows.evaluateAll((all) =>
      all.map((row) => {
        const { backgroundColor, outlineColor, outlineStyle } =
          getComputedStyle(row);
        return {
          background: backgroundColor,
          ring: outlineStyle !== 'none' && outlineColor !== 'rgba(0, 0, 0, 0)',
        };
      }),
    );
  const rest = (await looks())[0].background;
  const lit = async () => {
    const all = await looks();
    expect(all.some(({ ring }) => ring)).toBe(false);
    return all.flatMap(({ background }, i) => (background === rest ? [] : [i]));
  };
  expect(await lit()).toEqual([]);
  await rows.nth(2).hover();
  expect(await lit()).toEqual([2]);
  // Focus takes it from the pointer.
  await page.keyboard.press('ArrowDown');
  await expect(rows.first().locator('a')).toBeFocused();
  expect(await lit()).toEqual([0]);
});

test('the highlight is an outline under forced colors', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await search(page);
  await drawn(page, 'config');
  await page.keyboard.press('ArrowUp');
  const more = page.locator('.pagefind-ui__button');
  await expect(more).toHaveAttribute('aria-selected', 'true');
  await expect(more).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.pagefind-ui__result-title').first()).toHaveCSS(
    'outline-style',
    'solid',
  );
});

test('Enter opens the highlighted result', async ({ page }) => {
  await search(page);
  await drawn(page, 'config');
  const href = await options(page).nth(1).getAttribute('href');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(href ?? 'no href');
});

test('typing goes on after moving, and highlights the first result', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type(' file');
  await expect(field(page)).toHaveValue('config file');
  await drawn(page, 'config file');
  await expectLit(page, 0);
});

test('Enter before the results arrive opens the first once they do', async ({
  page,
}) => {
  await search(page);
  const href = await topResult(page, 'sarif');
  await field(page).fill('config');
  await drawn(page, 'config');
  await page.keyboard.press('ArrowDown');
  await field(page).fill('sarif');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(href);
});

test('Enter after deleting letters waits for the new results', async ({
  page,
}) => {
  await search(page);
  const href = await topResult(page, 'conf');
  await field(page).fill('config');
  await drawn(page, 'config');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  // The old highlight is on "Load more results", which Enter would press.
  await expect(page).toHaveURL(href);
});

for (const { name, cancel, after } of [
  { name: 'Escape', cancel: 'Escape', after: '' },
  { name: 'an edit', cancel: 's', after: 'sarifs' },
]) {
  test(`${name} cancels an Enter that is waiting`, async ({ page }) => {
    await page.goto('/docs/getting-started/');
    await expect(field(page)).toBeAttached();
    await page.locator('button[data-open-modal]').click();
    const release = await hold(page);
    await field(page).fill('sarif');
    await expect(page.locator('.pagefind-ui__message')).toContainText('sarif');
    await page.keyboard.press('Enter');
    await page.keyboard.press(cancel);
    release();
    if (cancel === 'Escape') {
      await expect(page.locator('site-search dialog')).toBeHidden();
      await page.locator('button[data-open-modal]').click();
      await field(page).fill('sarif');
    }
    await drawn(page, after || 'sarif');
    await expect(page).toHaveURL('/docs/getting-started/');
  });
}

test('Enter on "Load more results" highlights the first new result', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  const links = page.locator('.pagefind-ui__result-link');
  const count = await links.count();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect.poll(() => links.count()).toBeGreaterThan(count);
  await expectLit(page, count);
  await expect(options(page).nth(count)).toBeInViewport();
  await expect(field(page)).toBeFocused();
});

test('a mouse moves the same highlight', async ({ page }) => {
  await search(page);
  await drawn(page, 'config');
  await options(page).nth(2).hover();
  await expectLit(page, 2);
  await page.keyboard.press('ArrowDown');
  await expectLit(page, 3);
});

test('pressing on a result keeps focus in the field', async ({ page }) => {
  await search(page);
  await drawn(page, 'config');
  await options(page).nth(1).hover();
  await page.mouse.down();
  await expect(field(page)).toBeFocused();
  await page.mouse.up();
});

test('a click still opens a result, and loads more', async ({ page }) => {
  await search(page);
  await drawn(page, 'config');
  const links = page.locator('.pagefind-ui__result-link');
  const count = await links.count();
  await page.locator('.pagefind-ui__button').click();
  await expect.poll(() => links.count()).toBeGreaterThan(count);
  await expectLit(page, count);
  await expect(field(page)).toBeFocused();
  const href = await options(page).nth(1).getAttribute('href');
  await options(page).nth(1).click();
  await expect(page).toHaveURL(href ?? 'no href');
});

test('pressing between two rows keeps focus in the field', async ({ page }) => {
  await search(page);
  await drawn(page, 'config');
  const results = page.locator('.pagefind-ui__result');
  const above = await boxOf(results.first());
  const below = await boxOf(results.nth(1));
  const y = (above.y + above.height + below.y) / 2;
  expect(below.y).toBeGreaterThan(above.y + above.height);
  await page.mouse.click(above.x + above.width / 2, y);
  await expect(field(page)).toBeFocused();
});

test('the highlight stays in view, whatever a resting mouse is over', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await search(page);
  await drawn(page, 'config');
  // The mouse rests here from the start, and rows scroll under it.
  await options(page).nth(1).hover();
  await expectLit(page, 1);
  const count = await options(page).count();
  for (let i = 2; i < count; i++) {
    await page.keyboard.press('ArrowDown');
    await expectLit(page, i);
    await expect(options(page).nth(i)).toBeInViewport({ ratio: 1 });
  }
});

test('arrow keys from elsewhere in the dialog go back to the field', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  await page.locator('.pagefind-ui__search-clear').focus();
  await expectLit(page, 0);
  await page.keyboard.press('ArrowDown');
  await expect(field(page)).toBeFocused();
  await expectLit(page, 1);
});

test('⌘-click opens a result in a new tab', async ({ page, context }) => {
  await search(page);
  await drawn(page, 'config');
  const opened = context.waitForEvent('page');
  await options(page)
    .nth(1)
    .click({ modifiers: ['ControlOrMeta'] });
  await (await opened).close();
  await expect(page.locator('site-search dialog')).toBeVisible();
  await expect(page).toHaveURL('/docs/getting-started/');
});

const escKey = (page: Page) =>
  page.getByRole('button', { name: 'Esc to close' });
/** The hints for the arrow keys and Enter. */
const moving = (page: Page) => hints(page).locator('[aria-hidden="true"]');
/** Every button to see that closes the dialog. */
const closers = (page: Page) =>
  page
    .locator('site-search dialog')
    .getByRole('button', { name: /^(Cancel|Esc to close)$/ });

async function open(page: Page) {
  await page.goto('/docs/getting-started/');
  await expect(field(page)).toBeAttached();
  await page.locator('button[data-open-modal]').click();
}

/** Types a search that finds nothing. */
async function findNothing(page: Page) {
  await field(page).fill('qqqqzzzz');
  await expect(page.locator('.pagefind-ui__message')).toHaveText(
    /No results for qqqqzzzz$/,
  );
}

test('the line of keys is the bottom row, whatever the search', async ({
  page,
}) => {
  await open(page);
  // Where Esc is, from the dialog's end and bottom.
  const place = async () => {
    const frame = await boxOf(page.locator('.dialog-frame'));
    const esc = await boxOf(escKey(page));
    const line = await boxOf(hints(page));
    expect(line.y + line.height).toBeCloseTo(frame.y + frame.height, 0);
    return [
      frame.x + frame.width - (esc.x + esc.width),
      frame.y + frame.height - (esc.y + esc.height),
    ].map(Math.round);
  };
  const before = await place();
  // The button's own padding reaches into the dialog's, so its words don't.
  expect(before[0]).toBeCloseTo(24 - 6, 0);
  for (const hint of await moving(page).all()) await expect(hint).toBeVisible();

  await field(page).fill('config');
  await drawn(page, 'config');
  expect(await place()).toEqual(before);
  for (const hint of await moving(page).all()) await expect(hint).toBeVisible();
  // It stays put while the results scroll.
  const row = await boxOf(hints(page));
  await page.locator('.pagefind-ui__button').scrollIntoViewIfNeeded();
  expect(await boxOf(hints(page))).toEqual(row);

  await findNothing(page);
  expect(await place()).toEqual(before);
  await expect(moving(page)).toHaveCount(2);
  for (const hint of await moving(page).all()) await expect(hint).toBeHidden();
});

test('there is nothing to move through while a search runs', async ({
  page,
}) => {
  await open(page);
  const release = await hold(page);
  await field(page).fill('config');
  await expect(page.locator('.pagefind-ui__message')).toContainText('config');
  await expect(escKey(page)).toBeVisible();
  for (const hint of await moving(page).all()) await expect(hint).toBeHidden();
  release();
  await drawn(page, 'config');
  for (const hint of await moving(page).all()) await expect(hint).toBeVisible();
});

test('Esc in the line closes the dialog and gives focus back', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  const esc = escKey(page);
  await expect(esc).toHaveAttribute('type', 'button');
  const box = await boxOf(esc);
  expect(box.height).toBeGreaterThanOrEqual(24);
  const key = await boxOf(esc.locator('kbd'));
  expect(key.height).toBe(22);
  expect(key.width).toBeGreaterThanOrEqual(key.height);
  // In the site's font, not a browser's for keys.
  const font = (el: Element) => getComputedStyle(el).fontFamily;
  expect(await esc.locator('kbd').evaluate(font)).toBe(
    await esc.evaluate(font),
  );
  await esc.click();
  await expect(page.locator('site-search dialog')).toBeHidden();
  await expect(page.locator('button[data-open-modal]')).toBeFocused();
  await expect(page.locator('body')).not.toHaveAttribute(
    'data-search-modal-open',
  );
});

test('pressing on the line of keys keeps focus in the field', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  await moving(page).first().click();
  await page.keyboard.type('s');
  await expect(field(page)).toHaveValue('configs');
  // And on its blank part.
  const line = await boxOf(hints(page));
  const esc = await boxOf(escKey(page));
  await page.mouse.click(esc.x - 40, line.y + line.height / 2);
  await page.keyboard.type('x');
  await expect(field(page)).toHaveValue('configsx');
});

for (const theme of ['light', 'dark'] as const) {
  test(`Esc is tinted under the pointer, ${theme} theme`, async ({ page }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('starlight-theme', t);
    }, theme);
    await search(page);
    await drawn(page, 'config');
    await escKey(page).hover();
    // As pixels: a mixed color and a plain one are written differently.
    const rgba = (el: Element) => {
      const canvas = document.createElement('canvas').getContext('2d');
      if (!canvas) return '';
      canvas.fillStyle = getComputedStyle(el).backgroundColor;
      canvas.fillRect(0, 0, 1, 1);
      return canvas.getImageData(0, 0, 1, 1).data.join();
    };
    const hovered = await escKey(page).evaluate(rgba);
    expect(hovered).not.toBe('0,0,0,0');
    expect(hovered).not.toBe(
      await page.locator('site-search dialog').evaluate(rgba),
    );
  });
}

test('Tab reaches Esc after the results, with a ring', async ({ page }) => {
  await search(page);
  await drawn(page, 'config');
  // The field, the clear button, then past the results.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    if (await escKey(page).evaluate((el) => el === document.activeElement)) {
      break;
    }
  }
  await expect(escKey(page)).toBeFocused();
  await expect(escKey(page)).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(page.locator('site-search dialog')).toBeHidden();
});

for (const { name, viewport, touch, line } of [
  { name: 'a desktop', viewport: { width: 1280, height: 800 }, line: true },
  {
    name: 'a narrow desktop',
    viewport: { width: 700, height: 600 },
    line: true,
  },
  { name: 'a narrow window', viewport: { width: 375, height: 812 } },
  { name: 'a short wide window', viewport: { width: 1280, height: 400 } },
  { name: 'a short window', viewport: { width: 1000, height: 320 } },
  { name: 'a phone', viewport: { width: 375, height: 812 }, touch: true },
  {
    name: 'a wide touch screen',
    viewport: { width: 1280, height: 800 },
    touch: true,
  },
]) {
  test(`${name} has exactly one button that closes the dialog`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport,
      hasTouch: !!touch,
      isMobile: !!touch,
    });
    const page = await context.newPage();
    await open(page);
    const one = async () => {
      await expect(closers(page)).toHaveCount(1);
      await expect(closers(page)).toHaveText(line ? /to close/ : 'Cancel');
      await expect(closers(page)).toBeInViewport({ ratio: 1 });
      await expect(hints(page).filter({ visible: true })).toHaveCount(
        line ? 1 : 0,
      );
    };
    await one();
    await field(page).fill('config');
    await drawn(page, 'config');
    await one();
    // Clear and close don't overlap.
    const clear = await boxOf(page.locator('.pagefind-ui__search-clear'));
    const close = await boxOf(closers(page));
    expect(
      clear.x + clear.width <= close.x || close.y >= clear.y + clear.height,
    ).toBe(true);
    await findNothing(page);
    await one();
    await closers(page).click();
    await expect(page.locator('site-search dialog')).toBeHidden();
    await context.close();
  });
}

test('the keys and their words are evenly spaced', async ({ page }) => {
  await search(page);
  await drawn(page, 'config');
  const [up, down, enter] = await Promise.all(
    [0, 1, 2].map((i) => boxOf(hints(page).locator('kbd').nth(i))),
  );
  for (const key of [up, down, enter]) {
    expect(key.height).toBe(up.height);
    expect(key.width).toBeGreaterThanOrEqual(key.height);
  }
  expect(down.x - (up.x + up.width)).toBeCloseTo(4, 0);
  // Where each hint's words start and end.
  const words = await hints(page).evaluate((line) =>
    [...line.children].map((hint) => {
      const range = document.createRange();
      range.selectNodeContents(hint.lastChild as Node);
      const { left, right, top, height } = range.getBoundingClientRect();
      return { left, right, middle: top + height / 2 };
    }),
  );
  expect(words[0].left - (down.x + down.width)).toBeCloseTo(8, 0);
  expect(enter.x - words[0].right).toBeCloseTo(20, 0);
  expect(words[1].left - (enter.x + enter.width)).toBeCloseTo(8, 0);
  expect(Math.abs(words[0].middle - (up.y + up.height / 2))).toBeLessThan(2);
  const line = await boxOf(hints(page));
  const pad = await page
    .locator('.pagefind-ui__message')
    .evaluate((el) => el.getBoundingClientRect().x);
  expect(up.x).toBeCloseTo(pad, 0);
  // The line above the row is one of the pixels.
  expect(up.y - line.y).toBeCloseTo(13, 0);
  expect(line.y + line.height - (up.y + up.height)).toBeCloseTo(12, 0);
});

// The old count line has the new text in it: "37 results for config".
test('Enter never opens a result of an older search', async ({ page }) => {
  await search(page);
  const href = await topResult(page, 'result');
  await field(page).fill('config');
  await drawn(page, 'config');
  await field(page).fill('result');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(href);
});

test('Enter opens a result after a letter is deleted', async ({ page }) => {
  await search(page);
  await field(page).fill('results');
  await drawn(page, 'results');
  await page.keyboard.press('Backspace');
  await drawn(page, 'result');
  const href = await options(page).first().getAttribute('href');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(href ?? 'no href');
});

test('Enter waits for a search started while a slow one runs', async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await search(other);
  const href = await topResult(other, 'sarif');
  await other.close();

  await page.goto('/docs/getting-started/');
  await expect(field(page)).toBeAttached();
  await page.locator('button[data-open-modal]').click();
  const release = await hold(page);
  const message = page.locator('.pagefind-ui__message');
  await field(page).fill('config');
  await expect(message).toContainText('config');
  await field(page).fill('sarif');
  await expect(message).toContainText('sarif');
  await page.keyboard.press('Enter');
  release();
  await expect(page).toHaveURL(href);
});

test('a waiting Enter is dropped once focus leaves the field', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/');
  await expect(field(page)).toBeAttached();
  await page.locator('button[data-open-modal]').click();
  const release = await hold(page);
  await field(page).fill('sarif');
  await expect(page.locator('.pagefind-ui__message')).toContainText('sarif');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(field(page)).not.toBeFocused();
  release();
  await drawn(page, 'sarif');
  await expect(page).toHaveURL('/docs/getting-started/');
});

// Safari ends a composition with an Enter that isn't marked as composing.
test('an Enter that ends an input method composition opens nothing', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  await field(page).dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
  await expect(page.locator('site-search dialog')).toBeVisible();
  await expect(page).toHaveURL('/docs/getting-started/');
});

test('"Load more results" keeps its tint under the pointer', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  const more = page.locator('.pagefind-ui__button');
  await page.keyboard.press('ArrowUp');
  // Past the color's transition.
  await more.evaluate((el) => {
    el.style.transition = 'none';
  });
  const color = () =>
    more.evaluate((el) => getComputedStyle(el).backgroundColor);
  const tint = await color();
  expect(tint).not.toBe('rgba(0, 0, 0, 0)');
  await more.hover();
  await expect(more).toHaveAttribute('aria-selected', 'true');
  expect(await color()).toBe(tint);
});

type Spot = { spot: { x: number; y: number } };

// WebKit sends pointermove when rows scroll under a mouse at rest.
test('a pointermove that did not move leaves the highlight', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/');
  await expect(field(page)).toBeAttached();
  // The mouse comes to rest before the dialog opens over it.
  await page.evaluate(() => {
    document.addEventListener('pointermove', (event) => {
      (window as unknown as Spot).spot = {
        x: event.screenX,
        y: event.screenY,
      };
    });
  });
  await page.mouse.move(5, 5);
  const at = await page.evaluate(() => (window as unknown as Spot).spot);
  await page.keyboard.press('Control+k');
  await field(page).fill('config');
  await drawn(page, 'config');
  await expectLit(page, 0);
  // The same place on the screen, now over a row.
  const move = (by: number) =>
    options(page)
      .nth(3)
      .evaluate(
        (el, [x, y]) => {
          el.dispatchEvent(
            new PointerEvent('pointermove', {
              bubbles: true,
              pointerType: 'mouse',
              screenX: x,
              screenY: y,
            }),
          );
        },
        [at.x + by, at.y],
      );
  await move(0);
  await expectLit(page, 0);
  await move(1);
  await expectLit(page, 3);
});

test('the keys are the last row, after the pages to start from', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/');
  await expect(page.locator('.search-start')).toBeAttached();
  await expect(page.locator('.dialog-frame > :last-child')).toHaveClass(
    'search-keys',
  );
});

test('the list is named by the template, for a copy to translate', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  const name = await page
    .locator('template#search-keys')
    .getAttribute('data-results');
  expect(name).toBe('Results');
  await expect(page.getByRole('listbox', { name: name ?? '' })).toBeVisible();
});

test('each arrow is drawn in the middle of its square key', async ({
  page,
}) => {
  await search(page);
  await drawn(page, 'config');
  const keys = await moving(page)
    .locator('kbd')
    .evaluateAll((all) =>
      all.map((key) => {
        const box = key.getBoundingClientRect();
        // What is drawn, which may not fill the svg around it.
        const lines = [...key.querySelectorAll('polyline')].map((line) =>
          line.getBoundingClientRect(),
        );
        const middle = (from: number[], to: number[]) =>
          (Math.min(...from) + Math.max(...to)) / 2;
        return {
          width: box.width,
          height: box.height,
          lines: lines.length,
          x:
            middle(
              lines.map((l) => l.left),
              lines.map((l) => l.right),
            ) -
            (box.left + box.width / 2),
          y:
            middle(
              lines.map((l) => l.top),
              lines.map((l) => l.bottom),
            ) -
            (box.top + box.height / 2),
        };
      }),
    );
  expect(keys).toHaveLength(3);
  for (const key of keys) {
    expect(key.width).toBe(22);
    expect(key.height).toBe(22);
    expect(key.lines).toBe(2);
    expect(Math.abs(key.x)).toBeLessThanOrEqual(0.25);
    expect(Math.abs(key.y)).toBeLessThanOrEqual(0.25);
  }
});

test('without a mouse, search is as it was', async ({ browser }) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  await search(page);
  await drawn(page, 'config');
  await expect(hints(page)).toHaveCount(0);
  await expect(options(page)).toHaveCount(0);
  await expect(field(page)).not.toHaveAttribute('role', 'combobox');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(lit(page)).toHaveCount(0);
  await expect(page).toHaveURL('/docs/getting-started/');
  await context.close();
});

test('arrow keys reach the pages to start from', async ({ page }) => {
  await page.goto('/docs/getting-started/');
  await expect(field(page)).toBeAttached();
  await page.locator('button[data-open-modal]').click();
  const links = page
    .getByRole('navigation', { name: 'Start here' })
    .getByRole('link');
  await page.keyboard.press('ArrowDown');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(links.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(field(page)).toBeFocused();
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds no violations in the dialog, ${theme} theme`, async ({
    page,
  }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('starlight-theme', t);
    }, theme);
    await search(page);
    const axe = () =>
      new AxeBuilder({ page })
        .include('site-search dialog')
        // Pagefind names its field with a title and a placeholder only.
        .disableRules(['label-title-only'])
        .analyze();
    expect((await axe()).violations).toEqual([]);
    // With a section highlighted, and "Load more results".
    await drawn(page, 'config');
    await page.keyboard.press('ArrowDown');
    expect((await axe()).violations).toEqual([]);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect((await axe()).violations).toEqual([]);
    // With no results.
    await findNothing(page);
    expect((await axe()).violations).toEqual([]);
    // And before a search.
    await page.locator('.pagefind-ui__search-clear').click();
    await expect(page.locator('.search-start')).toBeVisible();
    expect((await axe()).violations).toEqual([]);
  });
}
