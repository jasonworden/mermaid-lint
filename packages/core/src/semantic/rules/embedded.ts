import type { Rule, RuleContext, RuleFinding } from '../types.js';

// Rules for a diagram embedded in another: on mermaid 13, a flowchart or
// state diagram's `mermaid <id> {` block. The semantic pass checks each
// inner diagram as a diagram of its own type and sets `ctx.embedded`.

/**
 * The config keys mermaid 13.0.0 keeps in an embedded diagram: one section
 * per diagram type. Every other top-level key is dropped, with a render
 * warning that has no position (`EMBED_CONFIG_IGNORED`) and that `parse`
 * never returns. mermaid-behavior.test.ts pins the list.
 */
export const EMBED_CONFIG_SECTIONS: ReadonlySet<string> = new Set([
  'flowchart',
  'swimlane',
  'agentflow',
  'sequence',
  'gantt',
  'journey',
  'timeline',
  'class',
  'state',
  'er',
  'pie',
  'quadrantChart',
  'xyChart',
  'requirement',
  'architecture',
  'mindmap',
  'ishikawa',
  'treemap',
  'kanban',
  'gitGraph',
  'c4',
  'c4beta',
  'sankey',
  'packet',
  'block',
  'eventmodeling',
  'treeView',
  'radar',
  'usecase',
  'venn',
  'wardley-beta',
  'cynefin',
  'railroad',
  'json',
  'zenuml',
]);

const unquote = (key: string): string => {
  const text = key.trim();
  const quote = text[0];
  return text.length >= 2 &&
    (quote === '"' || quote === "'") &&
    text.endsWith(quote)
    ? text.slice(1, -1)
    : text;
};

/** The keys at the top level of a `{…}` object written in JSON or YAML flow style. */
function topLevelKeys(text: string): string[] {
  const keys: string[] = [];
  let depth = 0;
  let quote = '';
  let key = '';
  let reading = false;
  for (const ch of text) {
    if (quote !== '') {
      if (ch === quote) quote = '';
      if (reading) key += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      if (reading) key += ch;
    } else if (ch === '{' || ch === '[') {
      depth++;
      reading = depth === 1 && ch === '{';
      key = '';
    } else if (ch === '}' || ch === ']') {
      depth--;
      reading = false;
    } else if (depth === 1 && ch === ',') {
      reading = true;
      key = '';
    } else if (reading && ch === ':') {
      if (unquote(key) !== '') keys.push(unquote(key));
      reading = false;
    } else if (reading) {
      key += ch;
    }
  }
  return keys;
}

const indentOf = (line: string): number =>
  line.length - line.trimStart().length;

// The scanners below parse by hand rather than with regexes whose adjacent
// quantifiers overlap, so a long line costs linear time.

/** What follows `config:` on a trimmed line, a YAML comment left out. */
function configValue(text: string): string | undefined {
  if (!text.startsWith('config')) return undefined;
  const rest = text.slice(6).trimStart();
  if (!rest.startsWith(':')) return undefined;
  const value = rest.slice(1);
  const comment = value.indexOf('#');
  return (comment === -1 ? value : value.slice(0, comment)).trim();
}

const isSpace = (ch: string | undefined): boolean =>
  ch === undefined || ch.trim() === '';

/** The key of a trimmed YAML block mapping line (`key: value`), unquoted. */
function yamlKey(text: string): string | undefined {
  let key: string;
  let rest: string;
  const quote = text[0];
  if (quote === '"' || quote === "'") {
    const close = text.indexOf(quote, 1);
    if (close === -1) return undefined;
    key = text.slice(1, close);
    rest = text.slice(close + 1).trimStart();
  } else {
    if (isSpace(quote) || quote === '#' || quote === ':') return undefined;
    let end = 0;
    while (end < text.length && text[end] !== ':' && text[end] !== '#') end++;
    key = text.slice(0, end).trimEnd();
    rest = text.slice(end);
  }
  return rest.startsWith(':') && isSpace(rest[1]) ? key : undefined;
}

/** Each top-level key of the frontmatter's `config`, with its body line. */
function frontmatterConfigKeys(lines: string[]): [string, number][] {
  // mermaid 13 reads frontmatter below blank lines and `%%` comments too.
  const open = lines.findIndex(
    (l) => l.trim() !== '' && !l.trimStart().startsWith('%%'),
  );
  if (open === -1 || lines[open].trim() !== '---') return [];
  const close = lines.findIndex((l, i) => i > open && l.trim() === '---');
  if (close === -1) return [];
  const yaml = lines.slice(open + 1, close);
  const content = yaml.filter(
    (l) => l.trim() !== '' && !l.trim().startsWith('#'),
  );
  if (content.length === 0) return [];
  let top = Number.POSITIVE_INFINITY;
  for (const l of content) top = Math.min(top, indentOf(l));
  const out: [string, number][] = [];
  for (let i = 0; i < yaml.length; i++) {
    if (indentOf(yaml[i]) !== top) continue;
    const config = configValue(yaml[i].trim());
    if (config === undefined) continue;
    if (config.startsWith('{')) {
      // Flow style, which may run over several lines.
      // Braces are counted as each line is added, never by rescanning.
      const parts = [config];
      let depth = 0;
      const count = (text: string) => {
        for (const ch of text) depth += ch === '{' ? 1 : ch === '}' ? -1 : 0;
      };
      count(config);
      for (let j = i + 1; j < yaml.length && depth > 0; j++) {
        parts.push(yaml[j].trim());
        count(yaml[j].trim());
      }
      const flow = parts.join(' ');
      for (const key of topLevelKeys(flow)) out.push([key, open + i + 2]);
      continue;
    }
    let child: number | undefined;
    for (let j = i + 1; j < yaml.length; j++) {
      const line = yaml[j];
      if (line.trim() === '' || line.trim().startsWith('#')) continue;
      if (indentOf(line) <= top) break;
      child ??= indentOf(line);
      if (indentOf(line) !== child) continue;
      const key = yamlKey(line.trim());
      if (key !== undefined) out.push([key, open + j + 2]);
    }
  }
  return out;
}

/**
 * The object an `%%{init: …}%%` or `%%{initialize: …}%%` directive sets, from
 * the directive's text (on one line or several, joined).
 */
function directiveObject(directive: string): string | undefined {
  const text = directive.trim();
  if (!text.startsWith('%%{') || !text.endsWith('}%%')) return undefined;
  const inner = text.slice(3, -3).trim();
  const name = inner.startsWith('initialize')
    ? 'initialize'
    : inner.startsWith('init')
      ? 'init'
      : undefined;
  if (name === undefined) return undefined;
  const rest = inner.slice(name.length).trimStart();
  if (!rest.startsWith(':')) return undefined;
  const object = rest.slice(1).trim();
  return object.startsWith('{') && object.endsWith('}') ? object : undefined;
}

/**
 * Each top-level key an `init` directive sets, with the body line it opens
 * on. A directive runs from a line starting `%%{` to the first line ending
 * `}%%`, which may be a later one: mermaid 13 reads one split over lines.
 * Each line is read once.
 */
function directiveConfigKeys(lines: string[]): [string, number][] {
  const out: [string, number][] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trimStart().startsWith('%%{')) continue;
    const start = i;
    while (i < lines.length - 1 && !lines[i].trimEnd().endsWith('}%%')) i++;
    const object = directiveObject(lines.slice(start, i + 1).join('\n'));
    if (object === undefined) continue;
    for (const key of topLevelKeys(object)) out.push([key, start + 1]);
  }
  return out;
}

export const embeddedConfigIgnored: Rule = {
  id: 'embedded-config-ignored',
  appliesTo: () => true,
  evaluate: ({ block, embedded }: RuleContext) => {
    if (!embedded) return [];
    // The raw body: the semantic pass hands rules `lines` with the
    // frontmatter blanked.
    const lines = block.body.split('\n');
    const findings: RuleFinding[] = [];
    for (const [key, line] of [
      ...frontmatterConfigKeys(lines),
      ...directiveConfigKeys(lines),
    ]) {
      if (EMBED_CONFIG_SECTIONS.has(key)) continue;
      findings.push({
        message: `this embedded diagram's config sets "${key}", which mermaid 13 drops when it draws the diagram: an embedded diagram keeps only the config section of a diagram type (such as "pie" or "flowchart").`,
        line,
      });
    }
    return findings;
  },
};
