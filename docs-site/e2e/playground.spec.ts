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

test("reports a syntax error where it is, in core's words", async ({
  page,
}) => {
  await open(page);
  await expect(summary(page)).toContainText('Fails: 1 error');
  await expect(findings(page)).toHaveCount(1);
  await expect(findings(page).locator('.where')).toHaveText('7:8');
  await expect(findings(page).locator('.message')).toContainText(
    'is not a flowchart arrow',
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

test('an engine that fails to load is an error, never a pass', async ({
  page,
}) => {
  await page.route('**/*.wasm', (route) => route.abort());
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
