import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractMermaidBlocks } from '../../src/extract.js';
import { locateHeader } from '../../src/header.js';
import { resolveRules } from '../../src/rules.js';
import { block, only } from './helpers.js';

// undefined-target must never name an id the diagram has. "Has" is what
// mermaid 13's own model says, not what our scanners say: each input mermaid
// accepts is read as written, with every arrow written tight (`A-->B`) and
// spaced (`A --> B`), and with each statement the rule checks appended once
// for every id the model holds. The rule may report none of them. A wider
// run over mermaid's language-service goldens (all flowchart, state, class,
// ER, block, quadrant and agentflow inputs) found none either; this keeps
// the repo's fixtures and the cases that once failed.

type Kind =
  | 'flow'
  | 'agentflow'
  | 'state'
  | 'class'
  | 'er'
  | 'block'
  | 'quadrant';

function kindOf(type: string): Kind | null {
  const base = type.replace(/:$/, '').replace(/-beta$/, '');
  if (base === 'flowchart' || base === 'graph') return 'flow';
  if (base === 'agentflow') return 'agentflow';
  if (base.startsWith('stateDiagram')) return 'state';
  if (base.startsWith('classDiagram')) return 'class';
  if (base === 'erDiagram') return 'er';
  if (base === 'block') return 'block';
  if (base === 'quadrantChart') return 'quadrant';
  return null;
}

// biome-ignore lint/suspicious/noExplicitAny: mermaid's models are untyped here.
type Model = any;

interface BundledMermaid {
  prepare(text: string): Promise<{ parse: { model: Model } }>;
}
let mermaidInstance: Promise<BundledMermaid> | undefined;

/** mermaid 13's model of `text`, or null when it rejects it. */
async function model(text: string): Promise<Model | null> {
  mermaidInstance ??= import('mermaid').then((mod) =>
    (mod as unknown as { createMermaid(): BundledMermaid }).createMermaid(),
  );
  try {
    return (await (await mermaidInstance).prepare(text)).parse.model;
  } catch {
    return null;
  }
}

/** The ids (quadrant: class names) the model holds. */
function modelIds(kind: Kind, m: Model): string[] {
  const id = (x: Model) => x.id as string;
  switch (kind) {
    case 'flow':
      return [...m.vertices.map(id), ...m.subgraphs.map(id)];
    case 'agentflow':
      return [...m.vertices.map(id), ...(m.flows ?? []).map(id)];
    case 'state':
      // `[*]` is a start or end state with an id of mermaid's making.
      return m.states
        .filter((s: Model) => s.kind !== 'start' && s.kind !== 'end')
        .map(id);
    case 'class':
      return m.classes.map(id);
    case 'er':
      return m.entities.map((e: Model) => e.name as string);
    case 'block': {
      const out: string[] = [];
      const walk = (blocks: Model[]) => {
        for (const b of blocks) {
          out.push(b.id);
          walk(b.children ?? []);
        }
      };
      walk(m.blocks);
      return out;
    }
    case 'quadrant':
      return Object.keys(m.classes ?? {});
  }
}

const FLOW_ARROW =
  /[ \t]*(<?(?:-{2,}|={2,}|-\.+-|~{3,})[>ox]?(?:\|[^|\n]*\|)?)[ \t]*/g;
const ARROWS: Record<Kind, RegExp | null> = {
  flow: FLOW_ARROW,
  agentflow: FLOW_ARROW,
  block: FLOW_ARROW,
  state: /[ \t]*(-{2}>)[ \t]*/g,
  class:
    /[ \t]*(<\|--|--\|>|\*--|--\*|o--|--o|<--|-{2}>|<\|\.\.|\.\.\|>|<\.\.|\.\.>|--|\.\.)[ \t]*/g,
  er: /[ \t]*((?:\|\||\|o|o\||\}\||\}o)(?:--|\.\.)(?:\|\||\|o|o\||\|\{|o\{))[ \t]*/g,
  quadrant: null,
};

/** Each statement the rule checks for `kind`, naming `id`. */
function statements(kind: Kind, id: string): string[] {
  switch (kind) {
    case 'flow':
      return [`class ${id} zz`, `click ${id} "https://x.io"`];
    case 'agentflow':
      return [`style ${id} fill:#f00`, `class ${id} zz`];
    case 'state':
      return [
        `note right of ${id} : zz`,
        `class ${id} zz`,
        `style ${id} fill:#f00`,
      ];
    case 'class':
      return [
        `note for ${id} "zz"`,
        `click ${id} href "https://x.io"`,
        `link ${id} "https://x.io"`,
        `callback ${id} "cb"`,
        `style ${id} fill:#f00`,
        `cssClass "${id}" zz`,
      ];
    case 'er':
      return [`style ${id} fill:#f00`, `class ${id} zz`];
    case 'block':
      return [`class ${id} zz`];
    case 'quadrant':
      return [`zzP:::${id}: [0.5, 0.5]`];
  }
}

/** The cases that once got a report of an id that exists. */
const ONCE_FAILED = [
  'flowchart LR\n  A-->B\n  subgraph S\n    C-.->D\n  end',
  'flowchart LR\n  A---B\n  A==>D\n  A--text-->E\n  A--oF\n  A--xG\n  A~~~H',
  'flowchart LR\n  my-node-->B\n  A-->|yes|C;C-->D',
  'flowchart LR\n  A["First line\n  click here for docs"] --> B',
  'stateDiagram-v2\n  [*]-->Still\n  Still-->Moving\n  state Comp {\n    a-->b\n  }\n  Moving-->[*]',
  'stateDiagram-v2\n  A --> B\n  note right of A\n    class Foo is the main entry\n    style choices matter\n  end note',
  'classDiagram\n  Duck--|>Animal\n  Animal<|--Cat\n  Cat..>Food\n  class Page {\n    link url\n    style String\n    click handler\n  }',
  'erDiagram\n  CUSTOMER||--o{ORDER : places\n  ORDER {\n    string id PK\n    class section FK\n  }\n  CUSTOMER }|..|{ DELIVERY-ADDRESS : has',
  'block-beta\n  columns 2\n  A B\n  A-->B',
  'agentflow\n  A-->B\n  B-->C',
  'quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  P:::hot: [0.3, 0.6]\n  classDef hot color: #ff0000',
];

function corpus(): string[] {
  const out = [...ONCE_FAILED];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.mmd')) out.push(readFileSync(path, 'utf8'));
      else if (name.endsWith('.md')) {
        const text = readFileSync(path, 'utf8');
        for (const b of extractMermaidBlocks(path, text)) out.push(b.body);
      }
    }
  };
  walk(resolve(import.meta.dirname, '../fixtures'));
  return out;
}

const ON = resolveRules({ rules: { 'undefined-target': 'warn' } });

describe("undefined-target against mermaid 13's model", () => {
  it('names no id the model holds, however arrows are spaced', async () => {
    let checked = 0;
    const wrong: string[] = [];
    for (const text of corpus()) {
      const type = locateHeader(text.split('\n')).text.split(/\s+/)[0];
      const kind = kindOf(type);
      if (kind === null || (await model(text)) === null) continue;
      const re = ARROWS[kind];
      const variants = new Set([text]);
      if (re !== null) {
        variants.add(text.replace(re, '$1'));
        variants.add(text.replace(re, ' $1 '));
      }
      for (const variant of variants) {
        const m = await model(variant);
        if (m === null) continue;
        // An id mermaid made up (`subGraph0`, a block group's `id-1`) is not
        // one the author wrote, so not one they target.
        const ids = [...new Set(modelIds(kind, m))].filter(
          (id) => /^\w[\w-]*$/.test(id) && variant.includes(id),
        );
        const tail = variant.endsWith('\n') ? '' : '\n';
        const forms = ids.length === 0 ? 0 : statements(kind, ids[0]).length;
        for (let k = 0; k < forms; k++) {
          const appended = `${variant}${tail}${ids.map((id) => `  ${statements(kind, id)[k]}`).join('\n')}\n`;
          const tm = await model(appended);
          if (tm === null) continue;
          const has = new Set(modelIds(kind, tm));
          checked += ids.length;
          for (const f of only(block(appended, type), 'undefined-target', ON)) {
            const named =
              /names no \w+ "([^"]+)"/.exec(f.message)?.[1] ??
              /names no `classDef ([^`]+)`/.exec(f.message)?.[1];
            if (named !== undefined && has.has(named)) {
              wrong.push(`${f.message}\n${appended}`);
            }
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    // Guards the guard: a corpus that stopped parsing would pass vacuously.
    expect(checked).toBeGreaterThan(300);
  }, 120_000);
});
