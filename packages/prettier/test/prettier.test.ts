import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { MermaidLintConfig } from '@mermaid-lint/core';
import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import plugin from '../src/index.js';

const CLI_BIN = resolve(import.meta.dirname, '../../cli/dist/cli.js');
const PRETTIER_BIN = resolve(
  import.meta.dirname,
  '../node_modules/prettier/bin/prettier.cjs',
);
const PLUGIN_DIST = resolve(import.meta.dirname, '../dist/index.js');

/** A fresh directory holding `files`, and `config` as `.mermaidlintrc.json`. */
function project(
  files: Record<string, string>,
  config?: MermaidLintConfig,
): string {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-lint-prettier-'));
  // A package.json stops the config search from climbing out of the project.
  writeFileSync(join(dir, 'package.json'), '{}\n');
  if (config) {
    writeFileSync(join(dir, '.mermaidlintrc.json'), JSON.stringify(config));
  }
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

/** Format `text` through Prettier with the plugin, as if it were `file`. */
function format(
  file: string,
  text: string,
  options: prettier.Options = {},
): Promise<string> {
  return prettier.format(text, {
    filepath: file,
    plugins: [plugin],
    ...options,
  });
}

/** `mermaid-lint fmt` on `dir`: what it writes, and what `--check` says. */
function fmtRun(dir: string, files: string[]) {
  const check = spawnSync(
    process.execPath,
    [CLI_BIN, 'fmt', '--check', '--quiet', ...files],
    { cwd: dir, encoding: 'utf8' },
  );
  const copy = mkdtempSync(join(tmpdir(), 'mermaid-lint-prettier-fmt-'));
  cpSync(dir, copy, { recursive: true });
  const write = spawnSync(
    process.execPath,
    [CLI_BIN, 'fmt', '--quiet', ...files],
    { cwd: copy, encoding: 'utf8' },
  );
  expect(write.status, write.stderr).toBe(0);
  return {
    status: check.status,
    stdout: check.stdout,
    written: Object.fromEntries(
      files.map((f) => [f, readFileSync(join(copy, f), 'utf8')]),
    ),
  };
}

// Every fixture is already Prettier's own Markdown outside its diagrams, so
// any disagreement between `prettier --check` and `fmt --check` comes from
// the diagrams themselves.
const FIXTURES: Record<string, string> = {
  'flowchart.md': [
    '# Flowchart',
    '',
    '```mermaid',
    'flowchart TD',
    'A-->B',
    'subgraph S ',
    'C-->D',
    'end',
    '',
    '',
    'E-->F',
    '```',
    '',
  ].join('\n'),
  'list.md': [
    '- A step:',
    '',
    '  ```mermaid',
    '  sequenceDiagram',
    '  loop every minute',
    '  A->>B: ping',
    '',
    '  alt ok',
    '  B-->>A: pong',
    '  else down',
    '  B-->>A: nothing',
    '  end',
    '  end',
    '  ```',
    '',
  ].join('\n'),
  'state.md': [
    '```mermaid',
    'stateDiagram-v2',
    'state Moving {',
    '[*] --> Slow',
    'Slow --> Fast',
    '}',
    '```',
    '',
  ].join('\n'),
  'declined.md': [
    'Unbalanced:',
    '',
    '```mermaid',
    'flowchart TD',
    '  subgraph S',
    'A-->B',
    '```',
    '',
    'An open string:',
    '',
    '```mermaid',
    'flowchart TD',
    '  subgraph S',
    'A["open]',
    'end',
    '```',
    '',
  ].join('\n'),
  'off.md': [
    '```mermaid',
    'flowchart TD',
    '%% mermaid-lint-fmt: off',
    'subgraph S',
    '      A-->B',
    'end',
    '```',
    '',
  ].join('\n'),
  'other-type.md': [
    '```mermaid',
    'mindmap',
    '  root  ',
    '',
    '',
    '      child',
    '```',
    '',
  ].join('\n'),
  'flat.md': [
    '```mermaid',
    'pie title Pets  ',
    '      "Dogs" : 386\t',
    '',
    '',
    '  "Cats" : 85',
    '```',
    '',
    '```mermaid',
    'gantt',
    '  title Plan  ',
    '  todayMarker off  ',
    '',
    '',
    '  section Build ',
    '    Code :a1, 2024-01-01, 3d  ',
    '    Test :a2, after a1, 2d',
    '```',
    '',
  ].join('\n'),
  'newer-types.md': [
    '```mermaid',
    'timeline',
    'title History  ',
    '2002 : LinkedIn',
    'section Later',
    '2004 : Facebook',
    ': Google',
    '```',
    '',
    '```mermaid',
    'zenuml',
    'if(x) {',
    'A->B: m',
    '} else {',
    'B->A: n',
    '}',
    '```',
    '',
    '- A map:',
    '',
    '  ```mermaid',
    '  wardley-beta',
    '  pipeline Kettle {',
    '  component "Electric" [0.62]',
    '',
    '',
    '  }',
    '  ```',
    '',
    '```mermaid',
    'xychart',
    'x-axis A; line [1]; line [2]',
    '',
    '',
    'title Q1',
    '```',
    '',
    '```mermaid',
    'cynefin-beta',
    'complex',
    '"Probe"',
    'clear --> chaotic : "Complacency"',
    '```',
    '',
  ].join('\n'),
  'styles.md': [
    '```mermaid',
    'swimlane-beta',
    'a --> b',
    'classDef c fill:#f00, ',
    'stroke:#0f0',
    'class a c',
    '```',
    '',
  ].join('\n'),
  'tails.md': [
    '```mermaid',
    'stateDiagram-v2',
    'A --> ',
    'B',
    'B : ',
    'desc',
    '```',
    '',
    '```mermaid',
    'sequenceDiagram',
    'A->> ',
    'B: hi',
    'title ',
    'T',
    '```',
    '',
  ].join('\n'),
  'formatted.md': [
    '```mermaid',
    'flowchart TD',
    '    subgraph S',
    '        A-->B',
    '    end',
    '```',
    '',
  ].join('\n'),
  // Source shown as code: neither tool formats a fence tagged `mmd`.
  'shown.md': '# Before\n\n```mmd\nflowchart LR\nsubgraph S\nA-->B\nend\n```\n',
  'diagram.mmd': 'flowchart LR\nsubgraph S\nA-->B\nend\n\n\n',
  'diagram.mermaid': 'flowchart LR\nsubgraph S\nA-->B\nend\n',
  'declined.mmd': 'flowchart LR\nsubgraph S\nA-->B\n',
  'off.mmd': 'flowchart LR\n%% mermaid-lint-fmt: off\nsubgraph S\nA-->B\nend\n',
  'no-newline.mmd': 'sequenceDiagram\nloop x\nA->>B: hi\nend',
  'flat.mmd': 'sankey-beta\nA,B,10  \n\n\nB,C,5\t\n\n',
  'agentflow.mmd': 'agentflow-beta LR\nflow f \na --> b  \nend\n',
};
const NAMES = Object.keys(FIXTURES).sort();

describe('parity with mermaid-lint fmt', () => {
  const configs: [string, MermaidLintConfig | undefined][] = [
    ['default config', undefined],
    ['fmt.indent: 2', { fmt: { indent: 2 } }],
    ['fmt.indent: "tab"', { fmt: { indent: 'tab' } }],
    ['fences: []', { fences: [] }],
  ];

  for (const [label, config] of configs) {
    it(`formats every fixture as fmt does (${label})`, async () => {
      const dir = project(FIXTURES, config);
      const fmt = fmtRun(dir, NAMES);
      for (const name of NAMES) {
        const out = await format(join(dir, name), FIXTURES[name]);
        expect(out, name).toBe(fmt.written[name]);
        // Stable under Prettier's own second pass.
        expect(await format(join(dir, name), out), `${name} twice`).toBe(out);
      }
    });

    it(`prettier --check and fmt --check flag the same files (${label})`, () => {
      const dir = project(FIXTURES, config);
      const fmt = fmtRun(dir, NAMES);
      const pretty = spawnSync(
        process.execPath,
        [PRETTIER_BIN, '--check', '--plugin', PLUGIN_DIST, ...NAMES],
        { cwd: dir, encoding: 'utf8' },
      );
      // Prettier names each file it would change on stderr as `[warn] name`.
      const flagged = (out: string) =>
        NAMES.filter((n) =>
          out.split(/\r?\n/).some((line) => line.trim().endsWith(n)),
        );
      expect(flagged(pretty.stderr)).toEqual(flagged(fmt.stdout));
      expect(pretty.status === 0).toBe(fmt.status === 0);
      if (config?.fences === undefined) {
        // The fixtures do need formatting, so the check is not vacuous.
        expect(flagged(fmt.stdout)).toContain('flowchart.md');
        expect(flagged(fmt.stdout)).toContain('diagram.mmd');
      }
    });
  }

  it('finds .mmd files when Prettier expands a directory', () => {
    const dir = project({ 'docs.mmd': FIXTURES['diagram.mmd'] });
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'sub', 'nested.mmd'), FIXTURES['diagram.mmd']);
    const pretty = spawnSync(
      process.execPath,
      [PRETTIER_BIN, '--check', '--plugin', PLUGIN_DIST, '.'],
      { cwd: dir, encoding: 'utf8' },
    );
    expect(pretty.status).toBe(1);
    expect(pretty.stderr).toContain('docs.mmd');
    expect(pretty.stderr).toMatch(/sub[\\/]nested\.mmd/);
  });

  it('reads the config nearest each file', async () => {
    const dir = project({}, { fmt: { indent: 2 } });
    mkdirSync(join(dir, 'tabs'));
    writeFileSync(
      join(dir, 'tabs', '.mermaidlintrc.json'),
      '{ "fmt": { "indent": "tab" } }',
    );
    const src = 'flowchart LR\nsubgraph S\nA\nend\n';
    expect(await format(join(dir, 'a.mmd'), src)).toBe(
      'flowchart LR\n  subgraph S\n    A\n  end\n',
    );
    expect(await format(join(dir, 'tabs', 'a.mmd'), src)).toBe(
      'flowchart LR\n\tsubgraph S\n\t\tA\n\tend\n',
    );
    // The fence in a list item takes the item's indentation, then fmt's.
    expect(
      await format(
        join(dir, 'tabs', 'a.md'),
        `- x\n\n  \`\`\`mermaid\n  ${src.replace(/\n(?=.)/g, '\n  ')}  \`\`\`\n`,
      ),
    ).toBe(
      '- x\n\n  ```mermaid\n  flowchart LR\n  \tsubgraph S\n  \t\tA\n  \tend\n  ```\n',
    );
  });
});

describe('where Prettier owns the fence', () => {
  it('keeps a blank line in a list-item fence empty', async () => {
    const out = await format('a.md', FIXTURES['list.md']);
    expect(out.split('\n')).toContain('');
    expect(out).not.toMatch(/^[ \t]+$/m);
  });

  it('keeps the trailing whitespace mermaid reads on a subgraph header', async () => {
    // Prettier alone trims it, which changes the subgraph's id (#283).
    const out = await format('a.md', FIXTURES['flowchart.md']);
    expect(out).toContain('    subgraph S \n');
    const bare = await prettier.format(FIXTURES['flowchart.md'], {
      filepath: 'a.md',
    });
    expect(bare).toContain('subgraph S\n');
  });

  it('formats a tilde fence, which Prettier itself rewrites with backticks', async () => {
    const src = '~~~mermaid\nflowchart TD\nsubgraph S\nA\nend\n~~~\n';
    expect(await format('a.md', src)).toBe(
      '```mermaid\nflowchart TD\n    subgraph S\n        A\n    end\n```\n',
    );
    // Without the plugin, too: the fence is Prettier's.
    expect(await prettier.format(src, { filepath: 'a.md' })).toMatch(
      /^```mermaid\n/,
    );
  });

  it('formats a tilde fence even when the config leaves tildes to others', async () => {
    // Prettier does not tell an embedded parser which marker the fence used,
    // so `fences: ["backtick"]` cannot be followed: fmt leaves the block
    // alone, the plugin formats it (see the README).
    const src = '~~~mermaid\nflowchart TD\nsubgraph S\nA\nend\n~~~\n';
    const dir = project({ 'a.md': src }, { fences: ['backtick'] });
    expect(fmtRun(dir, ['a.md']).written['a.md']).toBe(src);
    expect(await format(join(dir, 'a.md'), src)).toBe(
      '```mermaid\nflowchart TD\n    subgraph S\n        A\n    end\n```\n',
    );
  });

  it('formats a block mixing CRLF and LF, which Prettier makes uniform first', async () => {
    const src =
      '# T\r\n\r\n```mermaid\r\nflowchart TD\nsubgraph S\r\nA\nend\r\n```\r\n';
    const dir = project({ 'a.md': src });
    // fmt declines the block...
    expect(fmtRun(dir, ['a.md']).written['a.md']).toBe(src);
    // ...but Prettier normalizes line endings before any plugin sees the text.
    expect(await format(join(dir, 'a.md'), src)).toBe(
      '# T\n\n```mermaid\nflowchart TD\n    subgraph S\n        A\n    end\n```\n',
    );
  });

  it('agrees with fmt on a CRLF file when Prettier keeps CRLF', async () => {
    const md =
      '# T\r\n\r\n```mermaid\r\nflowchart TD\r\nsubgraph S \r\nA\r\nend\r\n```\r\n';
    const mmd = 'flowchart TD\r\nsubgraph S\r\nA\r\nend\r\n';
    const dir = project({ 'a.md': md, 'a.mmd': mmd });
    const fmt = fmtRun(dir, ['a.md', 'a.mmd']);
    for (const endOfLine of ['auto', 'crlf'] as const) {
      expect(await format(join(dir, 'a.md'), md, { endOfLine })).toBe(
        fmt.written['a.md'],
      );
      expect(await format(join(dir, 'a.mmd'), mmd, { endOfLine })).toBe(
        fmt.written['a.mmd'],
      );
    }
  });

  it('leaves the diagram alone when a line lacks the fence indentation', async () => {
    // CommonMark ends the list item, and with it the fence, at the line that
    // lacks the indentation; fmt declines the block (`fence-indent`). The
    // plugin only sees the part before that line, which does not balance, so
    // it leaves it as it is. Prettier reflows the rest as CommonMark reads it.
    const src =
      '- item\n\n  ```mermaid\n  flowchart TD\n  subgraph S\nA\n  end\n  ```\n';
    const out = await format('a.md', src);
    expect(out).toContain(
      '  ```mermaid\n  flowchart TD\n  subgraph S\n  ```\n',
    );
    expect(await prettier.format(src, { filepath: 'a.md' })).toBe(out);
  });

  it('leaves a ```mmd fence as Prettier alone leaves it, as fmt does', async () => {
    // Trailing whitespace and a blank line too: what Prettier does to them
    // without the plugin is what it does with it.
    const body = 'flowchart TD\nsubgraph S \nA\n\n\nend\n';
    const fenced = `\`\`\`mmd\n${body}\`\`\`\n`;
    const inList = `- item\n\n  \`\`\`mmd\n${body.replace(/^(?=.)/gm, '  ')}  \`\`\`\n`;
    for (const src of [fenced, inList, fenced.replaceAll('```', '~~~')]) {
      const alone = await prettier.format(src, { filepath: 'a.md' });
      expect(alone).toMatch(/^ *subgraph S\n *A$/m);
      expect(await format('a.md', src)).toBe(alone);
    }
    // And the `mermaid` fence beside it is still formatted.
    expect(
      await format('a.md', `${fenced}\n\`\`\`mermaid\n${body}\`\`\`\n`),
    ).toContain('```mermaid\nflowchart TD\n    subgraph S \n        A\n');
  });

  it('reads no config for a ```mmd fence, which it does not format', async () => {
    const dir = project({}, { fmt: { indent: 99 } } as MermaidLintConfig);
    const src = '```mmd\nflowchart TD\nA\n```\n';
    expect(await format(join(dir, 'a.md'), src)).toBe(src);
  });

  it('still formats a .mmd or .mermaid file, and one Prettier is told is mermaid', async () => {
    const src = 'flowchart TD\nsubgraph S\nA\nend\n';
    const out = 'flowchart TD\n    subgraph S\n        A\n    end\n';
    expect(await format('a.mmd', src)).toBe(out);
    expect(
      await prettier.format(src, { parser: 'mermaid', plugins: [plugin] }),
    ).toBe(out);
    for (const name of ['a.mmd', 'a.mermaid']) {
      expect(await format(name, src), name).toBe(out);
      const info = await prettier.getFileInfo(name, { plugins: [plugin] });
      expect(info.inferredParser, name).toBe('mermaid-file');
    }
  });

  it('also formats a blockquoted fence, which fmt does not', async () => {
    const body = 'flowchart TD\nsubgraph S\nA\nend\n';
    expect(
      await format(
        'a.md',
        `> \`\`\`mermaid\n> ${body.replace(/\n(?=.)/g, '\n> ')}> \`\`\`\n`,
      ),
    ).toBe(
      '> ```mermaid\n> flowchart TD\n>     subgraph S\n>         A\n>     end\n> ```\n',
    );
  });
});

describe('config', () => {
  it("trims the tail of a fence's last line, which fmt keeps", async () => {
    // Prettier's Markdown printer ends the body with a hardline of its own.
    const src = '```mermaid\ngantt\n    A task :a1, 2024-01-01, 3d  \n```\n';
    const dir = project({ 'a.md': src });
    expect(fmtRun(dir, ['a.md']).written['a.md']).toBe(src);
    expect(await format(join(dir, 'a.md'), src)).toBe(
      '```mermaid\ngantt\n    A task :a1, 2024-01-01, 3d\n```\n',
    );
  });

  it("trims a todayMarker's space on a fence's last line, which fmt keeps", async () => {
    const src = '```mermaid\ngantt\n    todayMarker off \n```\n';
    const dir = project({ 'a.md': src });
    expect(fmtRun(dir, ['a.md']).written['a.md']).toBe(src);
    expect(await format(join(dir, 'a.md'), src)).toBe(
      '```mermaid\ngantt\n    todayMarker off\n```\n',
    );
  });

  it('fails the file on an invalid config, as fmt exits 2', async () => {
    const dir = project({}, { fmt: { indent: 9 } } as MermaidLintConfig);
    await expect(
      format(join(dir, 'a.mmd'), 'flowchart TD\nA\n'),
    ).rejects.toThrow(/^mermaid-lint config error: /);
  });

  it('refuses a JavaScript config unless the option allows it', async () => {
    const dir = project({
      'mermaid-lint.config.mjs': 'export default { fmt: { indent: 2 } };\n',
    });
    const src = 'flowchart TD\nsubgraph S\nA\nend\n';
    await expect(format(join(dir, 'a.mmd'), src)).rejects.toThrow(
      /JavaScript config.*mermaidLintAllowJsConfig/,
    );
    expect(
      await format(join(dir, 'a.mmd'), src, {
        mermaidLintAllowJsConfig: true,
      } as prettier.Options),
    ).toBe('flowchart TD\n  subgraph S\n    A\n  end\n');
  });

  it('uses the defaults with no config and no file path', async () => {
    expect(
      await prettier.format('flowchart TD\nsubgraph S\nA\nend\n', {
        parser: 'mermaid',
        plugins: [plugin],
      }),
    ).toBe('flowchart TD\n    subgraph S\n        A\n    end\n');
  });
});

it('leaves other fences to Prettier', async () => {
  const src =
    '```js\nconst a   =   1\n```\n\n```text\nsubgraph S\nA\nend\n```\n';
  expect(await format('a.md', src)).toBe(
    await prettier.format(src, { filepath: 'a.md' }),
  );
});
