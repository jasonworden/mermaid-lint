#!/usr/bin/env node
// Times @mermaid-lint/eslint-plugin: where an ESLint run over Mermaid spends
// its time. Needs `pnpm -r build`: it loads the built plugin and core, and
// spawns the built CLI and ESLint's own bin.
//
// In a temp project whose `node_modules/mermaid` is the mermaid 13 core tests
// against, it writes a corpus: every valid parity fixture as a `.mmd` file,
// and 200 Markdown files, 20 of them with two mermaid fences and 180 with
// none. Then it reports, as medians of RUNS:
//
// - `preload()`: loading mermaid 13 with every type and theme, once;
// - `lintFiles` over the corpus, in process after `preload()`, with
//   `configs.recommended` and with `configs.all`;
// - the same corpus through ESLint's bin and through the built CLI with
//   `"mermaid": "project"`, each a fresh process, startup included;
// - inside `lintFiles` (`configs.all`): time in mermaid's `renderSync`, in the
//   rest of core's pass, and in ESLint and the plugin around it;
// - the semantic pass's share of core's pass (every rule on, then off);
// - the cost per fence-free Markdown file of turning the plugin on.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RUNS = 7;
const root = fileURLToPath(new URL('..', import.meta.url));
const pluginEntry = join(root, 'packages/eslint/dist/index.js');
const coreEntry = join(root, 'packages/core/dist/index.js');
const cliBin = join(root, 'packages/cli/dist/cli.js');
for (const f of [pluginEntry, coreEntry, cliBin]) {
  if (!existsSync(f)) {
    console.error(`Error: ${f} not found. Run "pnpm -r build" first.`);
    process.exit(1);
  }
}

// The plugin's own dependencies, as a project would install them.
const fromPlugin = createRequire(join(root, 'packages/eslint/package.json'));
const fromCore = createRequire(join(root, 'packages/core/package.json'));
const eslintDir = dirname(fromPlugin.resolve('eslint/package.json'));
const markdownEntry = fromPlugin.resolve('@eslint/markdown');
const mermaid13Dir = dirname(fromCore.resolve('mermaid-13/package.json'));

// --- corpus --------------------------------------------------------------

const fixtureDir = join(root, 'packages/core/test/fixtures/parity/valid');
const fixtures = readdirSync(fixtureDir)
  .sort()
  .map((name) => ({
    name,
    body: readFileSync(join(fixtureDir, name), 'utf8'),
  }));

const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'mermaid-eslint-bench-')));
mkdirSync(join(cwd, 'node_modules'));
symlinkSync(mermaid13Dir, join(cwd, 'node_modules', 'mermaid'), 'junction');
writeFileSync(
  join(cwd, 'package.json'),
  JSON.stringify({ name: 'bench', type: 'module' }),
);
writeFileSync(
  join(cwd, '.mermaidlintrc.json'),
  JSON.stringify({ mermaid: 'project' }),
);

for (const { name, body } of fixtures) {
  writeFileSync(join(cwd, name), body);
}
const PROSE =
  '# Notes\n\nSome prose with `inline code` and a [link](https://example.com).\n\n```js\nconst a = 1;\n```\n\n- one\n- two\n';
const mdFiles = [];
const fenceFree = [];
for (let i = 0; i < 200; i++) {
  const name = `doc-${String(i).padStart(3, '0')}.md`;
  let text = PROSE;
  if (i < 20) {
    const a = fixtures[(2 * i) % fixtures.length].body;
    const b = fixtures[(2 * i + 1) % fixtures.length].body;
    text += `\n\`\`\`mermaid\n${a.trimEnd()}\n\`\`\`\n\nMore prose.\n\n\`\`\`mermaid\n${b.trimEnd()}\n\`\`\`\n`;
  } else {
    fenceFree.push(name);
  }
  writeFileSync(join(cwd, name), text);
  mdFiles.push(name);
}
const mmdFiles = fixtures.map((f) => f.name);
const allFiles = [...mmdFiles, ...mdFiles];
const fenceCount = 40;

// --- helpers -------------------------------------------------------------

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const ms = (x) => `${x.toFixed(1)} ms`;

async function timeAsync(fn) {
  const t = performance.now();
  await fn();
  return performance.now() - t;
}

// --- in process ----------------------------------------------------------

const importStart = performance.now();
const { ESLint } = await import(pathToFileURL(fromPlugin.resolve('eslint')));
const { default: markdown } = await import(pathToFileURL(markdownEntry));
const { default: plugin } = await import(pathToFileURL(pluginEntry));
const core = await import(pathToFileURL(coreEntry));
const importMs = performance.now() - importStart;

const preloadMs = await timeAsync(() => plugin.preload({ cwd }));
// A handle of the bench's own, for core and mermaid alone.
const handle = await core.preloadMermaid13(core.mermaidSource('project', cwd));

const mdLanguage = {
  files: ['**/*.md'],
  plugins: { markdown },
  language: 'markdown/gfm',
};

async function lintMs(configs, files, stats = false) {
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [mdLanguage, ...configs],
    stats,
  });
  const t = performance.now();
  const results = await eslint.lintFiles(files);
  const elapsed = performance.now() - t;
  return { elapsed, results };
}

/**
 * The median `lintFiles` time of each config in `configs`, compared fairly:
 * every config is warmed up several times before any is timed, and the timed
 * runs alternate between them. Timed one after the other with one warm-up
 * each, whichever went first was slower (`recommended` read slower than
 * `all`, which runs more rules), because the JIT was still warming up.
 */
async function medianLints(configs, files, runs = RUNS, warmups = 3) {
  for (let i = 0; i < warmups; i++) {
    for (const c of configs) await lintMs(c, files);
  }
  const times = configs.map(() => []);
  for (let i = 0; i < runs; i++) {
    for (const [j, c] of configs.entries()) {
      times[j].push((await lintMs(c, files)).elapsed);
    }
  }
  return times.map(median);
}

const [recommendedMs, allMs] = await medianLints(
  [plugin.configs.recommended, plugin.configs.all],
  allFiles,
);

// One `configs.all` run, split three ways so the parts sum to its total:
// mermaid's renderSync (wrapped on the plugin's handle), the rest of the
// plugin's rules (ESLint's `stats` times every rule's create and listeners;
// the first rule on a file runs core's pass), and everything else, which is
// ESLint and @eslint/markdown. `stats` adds a little timing overhead, so this
// run's total is printed with its parts. The plugin's handle is module
// state; `getHandle` is not public, so it is read from the built module.
const { getHandle } = await import(
  pathToFileURL(join(root, 'packages/eslint/dist/src/state.js'))
);
const pluginHandle = getHandle();
const original = pluginHandle.mermaid.renderSync;
let renderMs = 0;
let renderCalls = 0;
pluginHandle.mermaid.renderSync = function (...args) {
  const t = performance.now();
  try {
    return original.apply(this, args);
  } finally {
    renderMs += performance.now() - t;
    renderCalls++;
  }
};
const splitRuns = [];
for (let i = 0; i < RUNS; i++) {
  renderMs = 0;
  renderCalls = 0;
  const { elapsed, results } = await lintMs(plugin.configs.all, allFiles, true);
  if (results.some((r) => r.messages.some((m) => m.fatal))) {
    throw new Error('a file failed to lint');
  }
  let rulesMs = 0;
  for (const r of results) {
    for (const pass of r.stats.times.passes) {
      for (const [id, { total }] of Object.entries(pass.rules ?? {})) {
        if (id.startsWith('mermaid-lint/')) rulesMs += total;
      }
    }
  }
  splitRuns.push({ elapsed, renderMs, renderCalls, rulesMs });
}
pluginHandle.mermaid.renderSync = original;
const split = splitRuns.sort((a, b) => a.elapsed - b.elapsed)[
  Math.floor(RUNS / 2)
];

// Core's pass alone over the same texts, every rule on and every rule off.
const texts = allFiles.map((f) => [f, readFileSync(join(cwd, f), 'utf8')]);
const rulesAt = (sev) =>
  Object.fromEntries(core.ALL_RULE_IDS.map((id) => [id, sev]));
function corePassMs(rules) {
  const times = [];
  for (let i = 0; i <= RUNS; i++) {
    const t = performance.now();
    for (const [path, text] of texts) {
      core.lintDocumentSync(path, text, handle, {}, rules);
    }
    if (i > 0) times.push(performance.now() - t);
  }
  return median(times);
}
const coreOnMs = corePassMs(rulesAt('error'));
const coreOffMs = corePassMs(rulesAt('off'));

// The same diagrams through mermaid alone: renderSync, and the async parse.
// Each call gets a text never seen before (a leading `%% n` comment), so
// mermaid's cache of recent analyses cannot serve either side.
let serial = 0;
const fresh = (body) => `%% ${serial++}\n${body}`;
const bodies = [
  ...fixtures.map((f) => f.body),
  ...Array.from({ length: 20 }, (_, i) => [
    fixtures[(2 * i) % fixtures.length].body,
    fixtures[(2 * i + 1) % fixtures.length].body,
  ]).flat(),
];
function renderOnlyMs() {
  const times = [];
  for (let i = 0; i <= RUNS; i++) {
    const t = performance.now();
    for (const b of bodies) handle.mermaid.renderSync(fresh(b));
    if (i > 0) times.push(performance.now() - t);
  }
  return median(times);
}
async function parseOnlyMs() {
  const times = [];
  for (let i = 0; i <= RUNS; i++) {
    const t = performance.now();
    for (const b of bodies) await handle.mermaid.parse(fresh(b), {});
    if (i > 0) times.push(performance.now() - t);
  }
  return median(times);
}
const renderAloneMs = renderOnlyMs();
const parseAloneMs = await parseOnlyMs();

// Fence-free Markdown: @eslint/markdown alone, then with the plugin's rules.
// The difference is small beside GC noise, so it takes more runs.
const [noPluginMs, withPluginMs] = await medianLints(
  [[], plugin.configs.all],
  fenceFree,
  3 * RUNS,
);

// --- fresh processes -----------------------------------------------------

writeFileSync(
  join(cwd, 'eslint.config.mjs'),
  `import markdown from ${JSON.stringify(pathToFileURL(markdownEntry).href)};
import mermaidLint from ${JSON.stringify(pathToFileURL(pluginEntry).href)};
await mermaidLint.preload();
export default [
  { files: ['**/*.md'], plugins: { markdown }, language: 'markdown/gfm' },
  ...mermaidLint.configs.recommended,
];
`,
);
function processMs(args) {
  const times = [];
  for (let i = 0; i <= RUNS; i++) {
    const t = performance.now();
    const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
    const elapsed = performance.now() - t;
    // 1 is "found something": the valid fixtures carry semantic warnings.
    if (r.status !== 0 && r.status !== 1) {
      throw new Error(
        `${args.join(' ')} exited ${r.status}:\n${r.stdout}${r.stderr}`,
      );
    }
    if (i > 0) times.push(elapsed);
  }
  return median(times);
}
const eslintBinMs = processMs([join(eslintDir, 'bin/eslint.js'), ...allFiles]);
const cliMs = processMs([cliBin, ...allFiles]);

rmSync(cwd, { recursive: true, force: true });

// --- report --------------------------------------------------------------

const rows = [
  [
    'Corpus',
    `${mmdFiles.length} .mmd, ${mdFiles.length} .md (${fenceCount} fences in 20; 180 fence-free)`,
  ],
  ['Import ESLint, @eslint/markdown, plugin, core', ms(importMs)],
  ['`preload()`, once per process', ms(preloadMs)],
  ['`lintFiles`, `configs.recommended`', ms(recommendedMs)],
  ['`lintFiles`, `configs.all`', ms(allMs)],
  ['`lintFiles`, `configs.all`, timed with `stats`', ms(split.elapsed)],
  [
    '  of which in `renderSync`',
    `${ms(split.renderMs)} (${split.renderCalls} calls)`,
  ],
  [
    "  of which in the rest of the plugin's rules",
    ms(split.rulesMs - split.renderMs),
  ],
  [
    '  of which in ESLint and @eslint/markdown',
    ms(split.elapsed - split.rulesMs),
  ],
  ["Core's pass alone, every rule on", ms(coreOnMs)],
  ["Core's pass alone, every rule off", ms(coreOffMs)],
  ['mermaid `renderSync` alone, every diagram', ms(renderAloneMs)],
  ['mermaid `parse` (async) alone, every diagram', ms(parseAloneMs)],
  [
    '`parse` time as a share of `renderSync` time',
    `${((100 * parseAloneMs) / renderAloneMs).toFixed(0)}%`,
  ],
  [
    'Fence-free `.md`: plugin on vs off, per file',
    `${((withPluginMs - noPluginMs) / fenceFree.length).toFixed(3)} ms (${ms(noPluginMs)} -> ${ms(withPluginMs)} for ${fenceFree.length})`,
  ],
  ['`eslint` bin, fresh process, `recommended`', ms(eslintBinMs)],
  ['`mermaid-lint`, fresh process, `"mermaid": "project"`', ms(cliMs)],
];

console.log(
  `\n@mermaid-lint/eslint-plugin benchmark: mermaid ${handle.version}, Node ${process.version}, median of ${RUNS}\n`,
);
const width = Math.max(...rows.map(([k]) => k.length));
console.log(`| ${'Measure'.padEnd(width)} | Value |`);
console.log(`|${'-'.repeat(width + 2)}|---|`);
for (const [k, v] of rows) console.log(`| ${k.padEnd(width)} | ${v} |`);
console.log();
