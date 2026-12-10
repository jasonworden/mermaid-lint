// The probe corpus shared by parity-probe.mjs, mermaid13-probe.mjs and
// mermaid13-bench.mjs.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Corpus. Seeds are the parity fixtures plus every Mermaid block in tracked
// Markdown. Each seed also yields mutations that usually break it; mermaid.js
// decides which of them really are broken.
// ---------------------------------------------------------------------------

const JUNK = [
  '@@@@',
  '$$ !! ??',
  'A ; B',
  '))((',
  '= x',
  'x |',
  '####',
  '-->',
  '}',
  '[',
  '"open',
  '::: :::',
  '<<<',
  'end end',
  '12 34 ^^',
];

const TRAILERS = [
  ['space', ' '],
  ['tab', '\t'],
  ['semi', ';'],
  ['comma', ','],
];

const STATEMENT_RE = /^\s*(classDef|style|linkStyle|click|class)\b/;

function seeds(root, core) {
  const out = [];
  for (const sub of ['valid', 'invalid']) {
    const dir = join(root, 'packages/core/test/fixtures/parity', sub);
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith('.mmd'))
      .sort()) {
      out.push([`${sub}/${f}`, readFileSync(join(dir, f), 'utf8')]);
    }
  }
  const tracked = execFileSync('git', ['ls-files', '*.md'], { cwd: root })
    .toString()
    .trim()
    .split('\n')
    .filter(Boolean)
    .sort();
  for (const path of tracked) {
    const text = readFileSync(join(root, path), 'utf8');
    core.extractMermaidBlocks(path, text).forEach((block, i) => {
      if (block.body?.trim()) out.push([`${path}#${i}`, block.body]);
    });
  }
  return out;
}

export function mutations(name, body) {
  const out = [];
  const lines = body.split('\n');
  // Up to six non-header, non-blank lines.
  const picks = lines
    .map((l, i) => (l.trim() ? i : -1))
    .filter((i) => i > 0)
    .slice(0, 6);
  for (const i of picks) {
    const copy = [...lines];
    copy[i] = copy[i].slice(0, -1);
    out.push([`${name}~chop${i}`, copy.join('\n')]);
  }
  const bracket = body.search(/[\])}]/);
  if (bracket > 0) {
    out.push([
      `${name}~unclosed`,
      body.slice(0, bracket) + body.slice(bracket + 1),
    ]);
  }
  out.push([`${name}~half`, body.slice(0, Math.floor(body.length / 2))]);
  if (picks.length) {
    const copy = [...lines];
    copy.splice(picks[0], 0, lines[0]);
    out.push([`${name}~duphdr`, copy.join('\n')]);
  }
  const trimmed = body.replace(/\n+$/, '').split('\n');
  const indent = trimmed[trimmed.length - 1].match(/^\s*/)[0];
  const mid = Math.max(1, Math.floor(trimmed.length / 2));
  for (const junk of JUNK) {
    out.push([
      `${name}~end:${junk}`,
      `${trimmed.join('\n')}\n${indent}${junk}\n`,
    ]);
    const copy = [...trimmed];
    copy.splice(mid, 0, (copy[mid]?.match(/^\s*/)?.[0] ?? '') + junk);
    out.push([`${name}~mid:${junk}`, `${copy.join('\n')}\n`]);
  }
  // Trailers. merman trims a line before reading it and most of mermaid's
  // grammars do not, so a stray character at the end of a line is where the
  // two disagree most. Up to fourteen non-blank lines, header included.
  const nonBlank = trimmed
    .map((l, i) => (l.trim() ? i : -1))
    .filter((i) => i >= 0)
    .slice(0, 14);
  for (const i of nonBlank) {
    for (const [tag, trailer] of TRAILERS) {
      const copy = [...trimmed];
      copy[i] += trailer;
      out.push([`${name}~L${i}+${tag}`, copy.join('\n')]);
    }
  }
  // A whitespace-only line, which the indentation-sensitive grammars reject.
  for (const [tag, blank] of [
    ['spaces', '    '],
    ['tab', '\t'],
  ]) {
    const copy = [...trimmed];
    copy.splice(mid, 0, blank);
    out.push([`${name}~blank:${tag}`, copy.join('\n')]);
  }
  // Styling and click statements cut short, or followed by something.
  for (const i of nonBlank) {
    if (!STATEMENT_RE.test(trimmed[i])) continue;
    const lead = trimmed[i].match(/^\s*/)[0];
    const words = trimmed[i].trim().split(/\s+/);
    for (let k = 1; k < words.length; k++) {
      const copy = [...trimmed];
      copy[i] = lead + words.slice(0, k).join(' ');
      out.push([`${name}~L${i}:w${k}`, copy.join('\n')]);
    }
    for (const trailer of [' ;', ', ', ' "x', ';x']) {
      const copy = [...trimmed];
      copy[i] += trailer;
      out.push([`${name}~L${i}+${JSON.stringify(trailer)}`, copy.join('\n')]);
    }
    // A hex color rewritten as a CSS function, which some grammars cannot lex.
    if (/#[0-9a-fA-F]{3,8}\b/.test(trimmed[i])) {
      const copy = [...trimmed];
      copy[i] = copy[i].replace(/#[0-9a-fA-F]{3,8}\b/, 'rgb(1,2,3)');
      out.push([`${name}~L${i}:rgb`, copy.join('\n')]);
    }
  }
  return out;
}

export function buildCorpus(root, core) {
  const seen = new Set();
  const corpus = [];
  const add = (name, body) => {
    if (seen.has(body)) return;
    seen.add(body);
    corpus.push([name, body]);
  };
  for (const [name, body] of seeds(root, core)) {
    add(name, body);
    for (const [n, b] of mutations(name, body)) add(n, b);
  }
  return corpus;
}

// Upstream's docs fence their examples as `mermaid-example` (rendered beside
// its source) or `mermaid`. A fence longer than three backticks is a Markdown
// sample showing how to embed a diagram, not a diagram, so it is skipped.
const DOC_OPEN_RE = /^(\s*)```(?:mermaid-example|mermaid)\s*$/;

function docSeeds(dir) {
  const out = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const lines = readFileSync(join(dir, file), 'utf8').split('\n');
    let n = 0;
    for (let i = 0; i < lines.length; i++) {
      const open = DOC_OPEN_RE.exec(lines[i]);
      if (!open) continue;
      const close = lines.findIndex(
        (l, j) => j > i && l.trim() === '```' && l.startsWith(open[1]),
      );
      if (close < 0) break;
      const body = lines
        .slice(i + 1, close)
        .map((l) => (l.startsWith(open[1]) ? l.slice(open[1].length) : l))
        .join('\n');
      if (body.trim()) out.push([`docs/${file}#${n++}`, `${body}\n`]);
      i = close;
    }
  }
  return out;
}

/**
 * The parity corpus plus every example under `docsDirs`, unmutated, as
 * `[name, body, source]` with `source` either `'corpus'` or `'docs'`.
 */
export function buildProbeCorpus(root, core, docsDirs = []) {
  const corpus = buildCorpus(root, core).map(([name, body]) => [
    name,
    body,
    'corpus',
  ]);
  const seen = new Set(corpus.map(([, body]) => body));
  for (const dir of docsDirs) {
    for (const [name, body] of docSeeds(dir)) {
      if (seen.has(body)) continue;
      seen.add(body);
      corpus.push([name, body, 'docs']);
    }
  }
  return corpus;
}
