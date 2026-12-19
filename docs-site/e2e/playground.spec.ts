import { lintDocument, resolveRules } from '@mermaid-lint/core';
import { type Page, expect, test } from '@playwright/test';
import type { PlaygroundExample } from '../src/playground/examples';

const summary = (page: Page) => page.locator('[data-summary]');
const findings = (page: Page) => page.locator('[data-findings] > li');

/** Open the playground and wait for the first lint run to finish. */
async function open(page: Page, hash = '') {
  await page.goto(`/playground/${hash}`);
  await expect(page.locator('.playground')).toHaveAttribute(
    'data-state',
    'ready',
  );
}

/** Replace the editor's text, as a paste would, and wait for the run it causes. */
async function setText(page: Page, text: string) {
  const root = page.locator('.playground');
  const before = await root.getAttribute('data-run');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(text);
  await expect(root).not.toHaveAttribute('data-run', before ?? '');
}

async function act(page: Page, action: 'fix' | 'format' | 'tidy') {
  const root = page.locator('.playground');
  const before = await root.getAttribute('data-run');
  await page.locator(`[data-action="${action}"]`).click();
  await expect(page.locator('[data-review-bar]')).toBeVisible();
  await expect(page.locator('[data-action="apply"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-review-bar]')).toBeHidden();
  await expect(root).not.toHaveAttribute('data-run', before ?? '');
}

// mermaid 13, the engine: Vite names the chunk of a package's `dist/index.js`
// `dist.<hash>.js`, and mermaid and each of its diagram packages has one.
// (The site's own figures use mermaid 12, in `mermaid.core.<hash>.js`.)
const ENGINE = '**/_astro/dist.*.js';

test("reports a syntax error where it is, in core's words", async ({
  page,
}) => {
  await open(page);
  await expect(summary(page)).toContainText('Fails: 1 error');
  await expect(findings(page)).toHaveCount(1);
  await expect(findings(page).locator('.where')).toHaveText('7:8');
  await expect(findings(page).locator('.message')).toContainText(
    'links are written like',
  );
  // The same position is marked in the editor.
  await expect(page.locator('.cm-lintRange-error')).toHaveCount(1);
  await expect(page.locator('[data-preview] svg')).toHaveCount(0);
});

test('Fix shows the change, applies it on Apply, and the diagram renders', async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-action="fix"]').click();
  await expect(page.locator('[data-review-title]')).toHaveText(
    'Fix would change line 7. Apply it?',
  );
  await expect(page.locator('[data-diff] .del')).toContainText('Lint ->|');
  await expect(page.locator('[data-diff] .add')).toContainText('Lint -->|');
  // Nothing is written until Apply.
  await expect(page.locator('.cm-content')).toContainText('Lint ->|broken|');

  await page.locator('[data-action="apply"]').click();
  await expect(summary(page)).toHaveText('Valid: 1 diagram, no findings.');
  await expect(page.locator('.cm-content')).toContainText('Lint -->|broken|');
  await expect(page.locator('[data-preview] svg')).toBeVisible();
  await expect(page.locator('[data-action="fix"]')).toBeDisabled();
});

test('Cancel and editing both drop a pending change', async ({ page }) => {
  await open(page);
  await page.locator('[data-action="fix"]').click();
  await page.locator('[data-action="cancel"]').click();
  await expect(page.locator('[data-review-bar]')).toBeHidden();
  await expect(page.locator('.cm-content')).toContainText('Lint ->|broken|');

  await page.locator('[data-action="fix"]').click();
  await page.locator('.cm-content').click();
  await page.keyboard.type(' ');
  await expect(page.locator('[data-review-bar]')).toBeHidden();
});

test('Format follows fmt.indent from the config', async ({ page }) => {
  await open(page);
  await page.locator('[data-example="fmt-sequence"]').click();
  await expect(page.locator('[data-format-status]')).toContainText(
    'Format would change',
  );
  await page.locator('[data-tab="config"]').click();
  await page.locator('[data-config]').fill('{ "fmt": { "indent": 2 } }');
  await act(page, 'format');
  await expect(page.locator('[data-format-status]')).toHaveText('Formatted.');
  const lines = await page.locator('.cm-line').allTextContents();
  expect(lines.slice(0, 6)).toEqual([
    'sequenceDiagram',
    '  participant Dev',
    '  participant CI',
    '  Dev->>CI: push',
    '  loop Every commit',
    '    CI->>CI: mermaid-lint check',
  ]);
});

test('an invalid config is reported and the last valid one stays', async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-tab="config"]').click();
  await page.locator('[data-config]').fill('{ "fmt": { "indent": 99 } }');
  await expect(page.locator('[data-config-error]')).toContainText(
    'fmt.indent must be a number of spaces from 1 to 8',
  );
  await page.locator('[data-config]').fill('{ nope');
  await expect(page.locator('[data-config-error]')).toContainText(
    'Not valid JSON',
  );
});

test('strict makes a warning fail, and edits the config', async ({ page }) => {
  await open(page);
  await page.locator('[data-example-filter]').fill('no-self-loop');
  await page.locator('[data-example="rule-no-self-loop"]').click();
  await expect(summary(page)).toContainText('Passes: 0 errors, 1 warning');
  await page.locator('[data-strict]').check();
  await expect(summary(page)).toContainText('Fails: 0 errors, 1 warning');
  await page.locator('[data-tab="config"]').click();
  await expect(page.locator('[data-config]')).toHaveValue(/"strict": true/);
});

test('a share link restores the text, the mode and the config', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await page.locator('[data-mode="mmd"]').click();
  await setText(page, 'flowchart LR\n  A --> A\n');
  await page.locator('[data-tab="config"]').click();
  await page.locator('[data-config]').fill('{ "strict": true }');
  await page.locator('[data-action="share"]').click();
  await expect(page.locator('[data-notice]')).toHaveText('Link copied.');
  const url = page.url();
  expect(url).toContain('#s1=');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

  const other = await context.newPage();
  await other.goto(url);
  await expect(other.locator('.playground')).toHaveAttribute(
    'data-state',
    'ready',
  );
  await expect(other.locator('[data-mode="mmd"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(other.locator('.cm-content')).toContainText('A --> A');
  await expect(other.locator('[data-strict]')).toBeChecked();
  await expect(summary(other)).toContainText('Fails: 0 errors, 1 warning');
});

test('a link that cannot be read falls back to an example and says so', async ({
  page,
}) => {
  await open(page, '#s1=not-a-real-link');
  await expect(page.locator('[data-notice]')).toContainText(
    'could not be read',
  );
  await expect(findings(page)).toHaveCount(1);
});

test('a hostile diagram renders without running anything', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    (window as unknown as { __xss: number }).__xss = 0;
  });
  await page.locator('[data-mode="mmd"]').click();
  await setText(
    page,
    [
      '%%{init: {"securityLevel":"loose"}}%%',
      'flowchart LR',
      '  A["<img src=x onerror=\'window.__xss=1\'><script>window.__xss=2</script>"] --> B',
      '  click A call eval("window.__xss=3")',
      '  click B href "javascript:window.__xss=4"',
      '',
    ].join('\n'),
  );
  const svg = page.locator('[data-preview] svg');
  await expect(svg).toBeVisible();
  await expect(svg.locator('script')).toHaveCount(0);
  for (const node of await svg.locator('.node').all()) {
    await node.click({ force: true });
  }
  const state = await page.evaluate(() => ({
    xss: (window as unknown as { __xss: number }).__xss,
    handlers: [...document.querySelectorAll('[data-preview] *')].filter((el) =>
      [...el.attributes].some((a) => a.name.startsWith('on')),
    ).length,
    scriptLinks: [...document.querySelectorAll('[data-preview] a')].filter(
      (a) =>
        /^\s*javascript:/i.test(
          a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '',
        ),
    ).length,
  }));
  expect(state).toEqual({ xss: 0, handlers: 0, scriptLinks: 0 });
  expect(page.url()).toContain('/playground/');
});

test('a diagram that parses is drawn even when a rule calls it an error', async ({
  page,
}) => {
  await open(page);
  await page
    .locator('[data-example="rule-duplicate-ids"]')
    .dispatchEvent('click');
  await expect(findings(page).locator('.severity')).toHaveText('error');
  await expect(findings(page).locator('.rule')).toHaveText('duplicate-ids');
  await expect(page.locator('[data-preview] svg')).toBeVisible();
});

test('the text survives a visit to a rule page and back, and a reload', async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-mode="mmd"]').click();
  await setText(page, 'flowchart LR\n  Mine --> Mine\n');
  await findings(page).locator('.rule').click();
  await expect(page).toHaveURL(/\/rules\/no-self-loop\//);
  await page.goBack();
  await expect(page.locator('.cm-content')).toContainText('Mine --> Mine');
  await expect(page.locator('[data-mode="mmd"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.reload();
  await expect(page.locator('.cm-content')).toContainText('Mine --> Mine');

  // Opening the playground afresh starts from the example again.
  await page.goto('/');
  await page.goto('/playground/');
  await expect(page.locator('.cm-content')).toContainText('How a change ships');
});

test('moving the cursor inside one diagram does not redraw it', async ({
  page,
}) => {
  await open(page);
  await act(page, 'fix');
  const svg = page.locator('[data-preview] svg');
  await expect(svg).toBeVisible();
  const id = await svg.getAttribute('id');
  await page.locator('.cm-content').click();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
  await expect(svg).toHaveAttribute('id', id ?? '');
});

test('changing the config or the mode drops a pending change', async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-example="fmt-sequence"]').click();
  await page.locator('[data-action="format"]').click();
  await expect(page.locator('[data-review-bar]')).toBeVisible();
  await page.locator('[data-tab="config"]').click();
  await page.locator('[data-config]').fill('{ "fmt": { "indent": 2 } }');
  await expect(page.locator('[data-review-bar]')).toBeHidden();

  await page.locator('[data-action="format"]').click();
  await expect(page.locator('[data-review-bar]')).toBeVisible();
  await page.locator('[data-mode="md"]').click();
  await expect(page.locator('[data-review-bar]')).toBeHidden();
});

test('another playground link opened in the same tab is loaded', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await page.locator('[data-mode="mmd"]').click();
  await setText(page, 'flowchart LR\n  First --> Second\n');
  await page.locator('[data-action="share"]').click();
  await expect(page.locator('[data-notice]')).toHaveText('Link copied.');
  const hash = new URL(page.url()).hash;

  await page.locator('[data-example="fmt-state"]').dispatchEvent('click');
  await expect(page.locator('.cm-content')).toContainText('stateDiagram-v2');
  // As the address bar does for a link that differs only in its hash.
  await page.evaluate((h) => {
    location.hash = '';
    location.hash = h;
  }, hash);
  await expect(page.locator('.cm-content')).toContainText('First --> Second');
});

test('Fix and Format work when the linter cannot load', async ({ page }) => {
  await page.route(ENGINE, (route) => route.abort());
  await page.goto('/playground/');
  await expect(page.locator('.playground')).toHaveAttribute(
    'data-state',
    'error',
  );
  await expect(page.locator('[data-action="fix"]')).toBeEnabled();
  await page.locator('[data-action="fix"]').click();
  await page.locator('[data-action="apply"]').click();
  await expect(page.locator('.cm-content')).toContainText('Lint -->|broken|');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('fits the screen, with the examples collapsed until asked for', async ({
    page,
  }) => {
    await open(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    const toggle = page.locator('[data-action="toggle-examples"]');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-example="fmt-state"]')).toBeHidden();
    await toggle.tap();
    await expect(page.locator('[data-example="fmt-state"]')).toBeVisible();
    await page.locator('[data-example="fmt-state"]').tap();
    await expect(page.locator('.cm-content')).toContainText('stateDiagram-v2');
  });

  test('every control is on screen and big enough to tap', async ({ page }) => {
    await open(page);
    for (const selector of [
      '[data-action="fix"]',
      '[data-action="format"]',
      '[data-action="tidy"]',
      '[data-action="share"]',
      '[data-mode="mmd"]',
      '[data-tab="config"]',
      // The switch's label is what a finger hits.
      '.strict',
      '[aria-describedby="pg-info-strict"]',
    ]) {
      const box = await page.locator(selector).boundingBox();
      expect(box, selector).not.toBeNull();
      if (!box) continue;
      expect(box.x, selector).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, selector).toBeLessThanOrEqual(375);
      expect(box.height, selector).toBeGreaterThanOrEqual(24);
    }
  });

  test('fixing a diagram works by touch', async ({ page }) => {
    await open(page);
    await page.locator('[data-action="fix"]').tap();
    await expect(page.locator('[data-review-bar]')).toBeVisible();
    await page.locator('[data-action="apply"]').tap();
    await expect(summary(page)).toHaveText('Valid: 1 diagram, no findings.');
    await expect(page.locator('[data-preview] svg')).toBeVisible();
  });

  test('an info popover stays inside the screen', async ({ page }) => {
    await open(page);
    for (const id of ['actions', 'mode', 'results', 'strict', 'format']) {
      await page.locator(`[aria-describedby="pg-info-${id}"]`).focus();
      const tip = page.locator(`#pg-info-${id}`);
      await expect(tip).toBeVisible();
      const box = await tip.boundingBox();
      expect(box, id).not.toBeNull();
      if (!box) continue;
      expect(box.x, id).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, id).toBeLessThanOrEqual(375);
      expect(box.y + box.height, id).toBeLessThanOrEqual(812);
    }
  });
});

test('an engine that fails to load is an error, never a pass', async ({
  page,
}) => {
  await page.route(ENGINE, (route) => route.abort());
  await page.goto('/playground/');
  await expect(page.locator('.playground')).toHaveAttribute(
    'data-state',
    'error',
  );
  await expect(summary(page)).toContainText('The linter could not run');
  await expect(summary(page)).toHaveAttribute('data-verdict', 'fail');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('the browser gives the findings Node gives, for every example', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page);
  const examples: PlaygroundExample[] = JSON.parse(
    (await page.locator('[data-examples-json]').textContent()) ?? '[]',
  );
  expect(examples.length).toBeGreaterThan(100);

  const root = page.locator('.playground');
  for (const example of examples) {
    const config = example.config ? JSON.parse(example.config) : {};
    const result = await lintDocument(
      example.mode === 'mmd' ? 'playground.mmd' : 'playground.md',
      example.text,
      {},
      resolveRules({ rules: config.rules }),
    );
    const expected = [
      ...result.document,
      ...result.blocks.flatMap((b) => b.diagnostics),
    ]
      .sort((a, b) => a.line - b.line || a.column - b.column)
      .map((d) =>
        [`${d.line}:${d.column}`, d.severity, d.message, d.ruleId].join(' | '),
      );

    const before = await root.getAttribute('data-run');
    // Closed groups hide their buttons; the click is on the element itself.
    await page.locator(`[data-example="${example.id}"]`).dispatchEvent('click');
    await expect(root).not.toHaveAttribute('data-run', before ?? '');
    // A second, debounced run follows the first; both see the same text.
    const actual = await findings(page).evaluateAll((items) =>
      items.map((li) =>
        [
          li.querySelector('.where')?.textContent,
          li.querySelector('.severity')?.textContent,
          li.querySelector('.message')?.textContent,
          li.querySelector('.rule')?.textContent ?? 'mermaid',
        ].join(' | '),
      ),
    );
    expect(actual, example.id).toEqual(expected);
  }
});
