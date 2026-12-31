// The report's types as a consumer gets them: the packed @mermaid-lint/cli
// (and the packed core its types come from), type-checked by a project that
// imports `JsonOutput` from it.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const PACKAGES = resolve(import.meta.dirname, '../..');
const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const project = mkdtempSync(join(tmpdir(), 'mermaid-lint-types-'));
const installed = join(project, 'node_modules/@mermaid-lint/cli');

/** Runs a shell command that must succeed. */
function must(command: string, cwd: string): void {
  const res = spawnSync(command, { cwd, encoding: 'utf8', shell: true });
  if (res.status !== 0) {
    throw new Error(`${command}: ${res.error ?? `${res.stdout}${res.stderr}`}`);
  }
}

/** Packs a workspace package and unpacks it into the project's node_modules. */
function install(name: string): void {
  const dir = join(project, 'node_modules/@mermaid-lint', name);
  mkdirSync(dir, { recursive: true });
  // Through a shell, since pnpm is a .cmd file on Windows. tar gets a relative
  // path: one of the `tar`s there reads `C:` as a host name.
  must(`pnpm pack --pack-destination "${dir}"`, join(PACKAGES, name));
  const tarball = readdirSync(dir).find((file) => file.endsWith('.tgz'));
  if (!tarball) throw new Error(`pnpm pack wrote no tarball for ${name}`);
  must(`tar -xzf ${tarball} --strip-components=1`, dir);
}

/** What tsc prints for `files`, the empty string when they type-check. */
function typeCheck(moduleResolution: string, files: string[]): string {
  const module = moduleResolution === 'nodenext' ? 'nodenext' : 'esnext';
  const res = spawnSync(
    process.execPath,
    [
      TSC,
      '--noEmit',
      '--strict',
      '--allowJs',
      '--checkJs',
      '--skipLibCheck',
      '--target',
      'es2022',
      '--module',
      module,
      '--moduleResolution',
      moduleResolution,
      ...files,
    ],
    { cwd: project, encoding: 'utf8' },
  );
  if (res.error) throw res.error;
  return res.stdout;
}

beforeAll(() => {
  install('core');
  install('cli');
  writeFileSync(join(project, 'package.json'), '{ "type": "module" }\n');
  writeFileSync(
    join(project, 'consumer.ts'),
    `import type { DiagramResult, FileResult, JsonOutput } from '@mermaid-lint/cli';

export function read(report: JsonOutput): string[] {
  const files: FileResult[] = report.files;
  const diagrams: DiagramResult[] = files.flatMap((file) => file.diagrams);
  const mermaid: string = report.versions.mermaid;
  return diagrams.flatMap((d) => [
    mermaid,
    d.error?.message ?? '',
    ...d.warnings.map((w) => w.ruleId.toUpperCase()),
  ]);
}
`,
  );
  writeFileSync(
    join(project, 'consumer.js'),
    `/** @param {import('@mermaid-lint/cli').JsonOutput} report */
export const errors = (report) => report.summary.errors.toFixed();
`,
  );
  // Each line is an error only if the types resolved: an unresolved import,
  // or one from core, would be \`any\` and allow anything.
  writeFileSync(
    join(project, 'misuse.ts'),
    `import type { JsonOutput } from '@mermaid-lint/cli';
declare const report: JsonOutput;
export const a = report.nope;
export const b = report.versions.nope;
export const c = report.files[0]?.warnings[0]?.nope;
`,
  );
}, 60_000);

describe("the packed package's types", () => {
  it('has the declaration file its `types` names', () => {
    const { types } = JSON.parse(
      readFileSync(join(installed, 'package.json'), 'utf8'),
    );
    expect(types).toBe('./dist/json-output.d.ts');
    expect(existsSync(join(installed, types))).toBe(true);
  });

  it.each(['nodenext', 'bundler'])(
    'resolve JsonOutput under moduleResolution %s',
    (moduleResolution) => {
      expect(typeCheck(moduleResolution, ['consumer.ts', 'consumer.js'])).toBe(
        '',
      );
      const misuse = typeCheck(moduleResolution, ['misuse.ts']);
      expect(misuse.match(/error TS\d+/g)).toEqual([
        'error TS2339',
        'error TS2339',
        'error TS2339',
      ]);
    },
  );
});
