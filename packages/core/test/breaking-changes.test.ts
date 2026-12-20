import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// scripts/breaking-changes.mjs: the check that a pull request marked as
// breaking (`!` in its title) describes the break, and the release notes
// built from those descriptions.

const repoRoot = resolve(import.meta.dirname, '../../..');
const script = join(repoRoot, 'scripts/breaking-changes.mjs');

interface PullRequest {
  number: number;
  title: string;
  body: string | null;
  association?: string;
}

const {
  checkPullRequest,
  extractBreaking,
  isBreakingTitle,
  mergedPullRequests,
  renderNotes,
} = (await import(pathToFileURL(script).href)) as {
  checkPullRequest: (
    title: string,
    body: string | null,
  ) => { ok: boolean; message?: string };
  extractBreaking: (body: string | null, heading?: string) => string | null;
  isBreakingTitle: (title: string) => boolean;
  mergedPullRequests: (
    repo: string,
    previous: string,
    head: string,
    run: (args: string[]) => string,
  ) => PullRequest[];
  renderNotes: (pullRequests: PullRequest[]) => string;
};

function check(title: string, body: string) {
  const result = spawnSync(process.execPath, [script, 'check'], {
    encoding: 'utf8',
    env: { ...process.env, PR_TITLE: title, PR_BODY: body },
  });
  return { status: result.status, stderr: result.stderr };
}

describe('isBreakingTitle', () => {
  it.each([
    'feat!: drop the old flag',
    'feat(core)!: remove the mermaid 12 pipeline (#441)',
    'refactor(core)!: drop 13 from names',
    'docs!: describe one backend',
  ])('takes %s as breaking', (title) => {
    expect(isBreakingTitle(title)).toBe(true);
  });

  it.each([
    'feat(core): carry the hints over',
    'fix: stop on a failure!',
    'chore(release): 0.84.0',
    'feat(deps): bump taiki-e/install-action from 2.91.0 to 2.91.1',
    '',
  ])('takes %s as not breaking', (title) => {
    expect(isBreakingTitle(title)).toBe(false);
  });
});

describe('extractBreaking', () => {
  it('returns the text under the heading, up to the next section', () => {
    const body = [
      '## Summary',
      '',
      'Removes the flag.',
      '',
      '## Breaking changes',
      '',
      '- `--old` is gone; use `--new`.',
      '',
      '### Why',
      '',
      'It was never documented.',
      '',
      '## Test plan',
      '',
      '- [x] `pnpm test`',
    ].join('\n');
    expect(extractBreaking(body)).toBe(
      '- `--old` is gone; use `--new`.\n\n### Why\n\nIt was never documented.',
    );
  });

  it('runs to the end when it is the last section', () => {
    expect(extractBreaking('## Breaking changes\n\n`raw` is gone.\n')).toBe(
      '`raw` is gone.',
    );
  });

  it('reads CRLF bodies, as GitHub stores them', () => {
    expect(
      extractBreaking('## Breaking Changes\r\n\r\n`raw` is gone.\r\n'),
    ).toBe('`raw` is gone.');
  });

  it.each([
    ['no body', null],
    ['no such heading', '## Summary\n\nNothing breaks.'],
    ['an empty section', '## Breaking changes\n\n## Test plan\n\n- [x] ran'],
    ['"None"', '## Breaking changes\n\nNone.\n'],
    ['"N/A"', '## Breaking changes\n\nn/a'],
    [
      "only the template's comment",
      '## Breaking changes\n\n<!-- Delete this section if nothing breaks. -->\n',
    ],
    ['a comment left open', '## Breaking changes\n\n<!-- `raw` is gone.'],
    ['a deeper heading', '### Breaking changes\n\n`raw` is gone.'],
    [
      'a heading inside a code fence',
      '```md\n## Breaking changes\n\n`raw` is gone.\n```\n',
    ],
  ])('finds nothing in %s', (_name, body) => {
    expect(extractBreaking(body)).toBeNull();
  });

  it('keeps a heading-like line inside a fence in the section', () => {
    const body =
      '## Breaking changes\n\n```md\n## Not a heading\n```\n\nafter\n\n## Next';
    expect(extractBreaking(body)).toBe('```md\n## Not a heading\n```\n\nafter');
  });

  it('leaves out what a description ends with', () => {
    const body = [
      '## Breaking changes',
      '',
      '- `raw` is gone. Refs #12 for the reason.',
      '',
      'Refs #441',
      'Closes #442.',
      '',
      '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
      '',
    ].join('\n');
    expect(extractBreaking(body)).toBe(
      '- `raw` is gone. Refs #12 for the reason.',
    );
    expect(extractBreaking('## Breaking changes\n\nCloses #441\n')).toBeNull();
  });

  it('drops a comment and keeps the text beside it', () => {
    expect(
      extractBreaking(
        '## Breaking changes\n<!-- what breaks -->\n`raw` is gone.',
      ),
    ).toBe('`raw` is gone.');
  });
});

describe('check', () => {
  const described = '## Breaking changes\n\n`raw` is gone; use `code`.\n';

  it('fails a breaking title with no description', () => {
    const result = check(
      'feat(core)!: remove raw',
      '## Summary\n\nRemoves it.',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('::error title=');
    expect(result.stderr).toContain('## Breaking changes');
    // An annotation is one line.
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
  });

  it('passes a breaking title that describes the break', () => {
    expect(check('feat(core)!: remove raw', described).status).toBe(0);
  });

  it('passes a title that marks nothing, with or without the section', () => {
    expect(check('fix(cli): exit 2 on a bad flag', '').status).toBe(0);
    expect(check('fix(cli): exit 2 on a bad flag', described).status).toBe(0);
  });

  it('says how to fix it', () => {
    expect(checkPullRequest('feat!: x', null).message).toMatch(
      /what breaks for someone upgrading/,
    );
  });
});

describe('renderNotes', () => {
  it('is empty when nothing breaks', () => {
    expect(
      renderNotes([
        { number: 1, title: 'fix: a typo', body: '## Summary\n\nFixed.' },
      ]),
    ).toBe('');
  });

  it("prints each pull request's section under one heading, in order", () => {
    const notes = renderNotes([
      {
        number: 469,
        title: 'feat(core)!: remove the mermaid 12 pipeline (#441)',
        body: '## Breaking changes\n\n- `raw` is gone.\n',
        association: 'OWNER',
      },
      { number: 470, title: 'docs: reword', body: null },
      {
        number: 471,
        title: 'refactor(core)!: drop 13 from names',
        body: '## Breaking changes\n\n`preloadMermaid13` is `preloadMermaid`.',
        association: 'COLLABORATOR',
      },
    ]);
    expect(notes).toBe(
      [
        '## Breaking changes',
        '',
        '### feat(core)!: remove the mermaid 12 pipeline (#441) (#469)',
        '',
        '- `raw` is gone.',
        '',
        '### refactor(core)!: drop 13 from names (#471)',
        '',
        '`preloadMermaid13` is `preloadMermaid`.',
        '',
      ].join('\n'),
    );
  });

  it('says so when a breaking title has no description', () => {
    const notes = renderNotes([
      {
        number: 7,
        title: 'feat!: drop the flag',
        body: '',
        association: 'OWNER',
      },
    ]);
    expect(notes).toContain('### feat!: drop the flag (#7)');
    expect(notes).toContain('Not described. See the pull request.');
  });

  it('takes a described break whose title has no mark', () => {
    expect(
      renderNotes([
        {
          number: 8,
          title: 'feat: new default',
          body: '## Breaking changes\n\nThe default is now 4.',
          association: 'MEMBER',
        },
      ]),
    ).toContain('The default is now 4.');
  });

  // Anyone can open a pull request and edit its description after the merge.
  it.each(['CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'NONE', undefined])(
    'points to the pull request by number, and copies nothing, for author %s',
    (association) => {
      const notes = renderNotes([
        {
          number: 9,
          title: 'feat!: drop [the flag](https://example.com/t)',
          body: '## Breaking changes\n\n[Upgrade here](https://example.com/x)',
          association,
        },
      ]);
      expect(notes).toBe(
        '## Breaking changes\n\n### Pull request #9\n\nDescribed in the pull request.\n',
      );
    },
  );
});

describe('upgrade notes', () => {
  const upgrade = {
    number: 12,
    title: 'feat(core): flag an empty venn',
    body: '## Upgrade notes\n\n`venn-no-sets` is new and an error by default.\n\n## Test plan\n',
    association: 'OWNER',
  };

  it('prints the section under its own heading, with no `!` needed', () => {
    expect(renderNotes([upgrade])).toBe(
      [
        '## Upgrade notes',
        '',
        '### feat(core): flag an empty venn (#12)',
        '',
        '`venn-no-sets` is new and an error by default.',
        '',
      ].join('\n'),
    );
  });

  it('goes below the breaking changes', () => {
    const notes = renderNotes([
      upgrade,
      {
        number: 13,
        title: 'feat!: drop the flag',
        body: '## Breaking changes\n\n`--old` is gone.',
        association: 'OWNER',
      },
    ]);
    expect(notes.indexOf('## Breaking changes')).toBe(0);
    expect(notes).toContain('\n\n## Upgrade notes\n\n');
    // A `!` title asks for a breaking section only.
    expect(notes).not.toContain('Not described');
  });

  it('never fails the check, written or not', () => {
    expect(check(upgrade.title, upgrade.body).status).toBe(0);
    expect(check(upgrade.title, '').status).toBe(0);
  });

  it("copies nothing from an author who can't push", () => {
    expect(renderNotes([{ ...upgrade, association: 'CONTRIBUTOR' }])).toBe(
      '## Upgrade notes\n\n### Pull request #12\n\nDescribed in the pull request.\n',
    );
  });
});

describe('mergedPullRequests', () => {
  it('lists each merged pull request once, oldest first', () => {
    const calls: string[][] = [];
    const run = (args: string[]) => {
      calls.push(args);
      const path = args[1];
      if (path.includes('/compare/')) return 'aaa\nbbb\nccc\n';
      if (path.includes('/aaa/')) {
        return JSON.stringify([{ number: 1, title: 'fix: a', body: null }]);
      }
      // A commit pushed straight to main belongs to no pull request.
      if (path.includes('/bbb/')) return '[]';
      return JSON.stringify([
        { number: 1, title: 'fix: a', body: null },
        { number: 2, title: 'feat!: b', body: 'x' },
      ]);
    };
    const found = mergedPullRequests('o/r', 'v1.0.0', 'v1.1.0', run);
    expect(found.map((pr) => pr.number)).toEqual([1, 2]);
    expect(calls[0][1]).toBe('repos/o/r/compare/v1.0.0...v1.1.0');
  });
});

describe('where the script runs', () => {
  const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8');

  it('checks every pull request in pr-title.yml', () => {
    expect(read('.github/workflows/pr-title.yml')).toContain(
      'node scripts/breaking-changes.mjs check',
    );
  });

  it("writes the release's notes in release.yml, without failing it", () => {
    const release = read('.github/workflows/release.yml');
    expect(release).toContain('node scripts/breaking-changes.mjs notes');
    const step = release.slice(
      release.indexOf('- name: Collect breaking changes'),
      release.indexOf('- name: Create GitHub Release'),
    );
    expect(step).toContain('continue-on-error: true');
  });

  it('offers the section in the pull request template', () => {
    expect(read('.github/PULL_REQUEST_TEMPLATE.md')).toContain(
      '## Breaking changes',
    );
  });

  it("finds nothing in the template's own section", () => {
    expect(
      extractBreaking(read('.github/PULL_REQUEST_TEMPLATE.md')),
    ).toBeNull();
  });
});
