import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from './cli-helpers.js';

// Markdoc files are read as Markdown: a fence inside a tag, or with an
// annotation, is an ordinary fence. Markdoc's own syntax is not evaluated.

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-markdoc-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

describe('Markdoc files', () => {
  it.each(['page.mdoc', 'page.markdoc'])(
    'finds %s without --ext, and reports a broken fence inside a tag at its line',
    (name) => {
      const dir = project({
        [name]:
          '# Page\n\n{% callout type="note" %}\n\n```mermaid\nflowchart LR\n  A[oops --> B\n```\n\n{% /callout %}\n',
      });
      const r = run(['--all'], dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain(`${name}:7:`);
    },
  );

  it('lints a fence with a Markdoc annotation', () => {
    const dir = project({
      'page.mdoc':
        '```mermaid {% caption="Flow" %}\nflowchart LR\n  A[oops --> B\n```\n',
    });
    const r = run(['page.mdoc'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('page.mdoc:3:');
  });

  it('keeps the annotation and the tags around a fence when fmt rewrites it', () => {
    const page = (body: string) =>
      `{% callout %}\n\n\`\`\`mermaid {% caption="Flow" %}\nflowchart LR\n${body}\n\`\`\`\n\n{% /callout %}\n`;
    const dir = project({ 'page.mdoc': page('A --> B') });
    expect(run(['fmt', 'page.mdoc'], dir).status).toBe(0);
    expect(readFileSync(join(dir, 'page.mdoc'), 'utf8')).toBe(
      page('    A --> B'),
    );
  });

  // The documented limit: mermaid is handed the source as written.
  it.each([
    ['a variable', '  A[{% $name %}] --> B'],
    ['a tag', '  {% if $x %}\n  A --> B\n  {% /if %}'],
  ])('reports %s inside a diagram as a parse error', (_, body) => {
    const dir = project({
      'page.mdoc': `\`\`\`mermaid\nflowchart LR\n${body}\n\`\`\`\n`,
    });
    const r = run(['page.mdoc'], dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('page.mdoc:3:');
  });
});
