import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

/** The built CLI. Tests run `dist`, so build before running them. */
export const BIN = resolve(import.meta.dirname, '../dist/cli.js');

/** Run the CLI in `cwd`, with `env` added to the process environment. */
export function run(args: string[], cwd: string, env?: Record<string, string>) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : process.env,
  });
}

/** Run the CLI in `cwd` with `stdinContent` piped to its stdin. */
export function runWithStdin(
  args: string[],
  cwd: string,
  stdinContent: string,
) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    input: stdinContent,
  });
}

/**
 * A valid diagram for each keyword mermaid 13 accepts without its `-beta`,
 * as `DIAGRAM_TYPE_INFO` lists them (an alias whose type ends in `-beta`).
 * The stdin tests run each one; `cli-config.test.ts` checks the keys against
 * that list, so a new alias needs a body here.
 */
export const UNSUFFIXED_DIAGRAMS: Record<string, string> = {
  architecture:
    'architecture\n  service a(server)[A]\n  service b(database)[B]\n  a:R --> L:b\n',
  cynefin: 'cynefin\n  complex\n    "Investigate root cause"\n',
  ishikawa: 'ishikawa\n  Problem\n    Cause A\n      Sub cause\n',
  packet: 'packet\n  0-15: "Src"\n',
  radar: 'radar\n  axis a, b\n  curve c{1, 2}\n',
  railroad: 'railroad\n  digit = choice(terminal("0"), terminal("1")) ;\n',
  'railroad-abnf': 'railroad-abnf\n  digit = "0" / "1" ;\n',
  'railroad-ebnf': 'railroad-ebnf\n  digit = "0" | "1" ;\n',
  'railroad-peg': 'railroad-peg\n  digit <- "0" / "1" ;\n',
  sankey: 'sankey\nA,B,10\n',
  swimlane: 'swimlane LR\n  subgraph sales [Sales]\n    lead[Qualify]\n  end\n',
  treemap: 'treemap\n"A"\n  "B": 10\n',
  treeView: 'treeView\n  "root"\n    "child"\n',
  usecase: 'usecase\n  actor Customer\n  Customer --> Checkout\n',
  venn: 'venn\n  set A\n  set B\n',
  wardley: 'wardley\n  title Map\n  component User [0.9, 0.5]\n',
  xychart: 'xychart\n  x-axis [a, b]\n  y-axis "v" 0 --> 10\n  bar [1, 2]\n',
};
