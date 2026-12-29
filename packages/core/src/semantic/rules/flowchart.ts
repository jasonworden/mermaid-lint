import { extractEdges } from '../../edges.js';
import type { Block } from '../../extract.js';
import { ID_CHARS } from '../../id-chars.js';
import {
  type AccDescrState,
  BLANK_ACC_RE,
  blankTextLine,
  mayDeclareNodes,
  nodeDeclarations,
  scanAccDescr,
  usesFlowchartSyntax,
} from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * An agentflow `flow id["Title"] … end` header. It declares a container, not a
 * node, so it is never an orphan — but it does share the node id namespace, so
 * the duplicate-id rules still read it.
 */
const AGENTFLOW_CONTAINER_RE = /^\s*flow\s/;

function isAgentflow(block: Block): boolean {
  return block.type === 'agentflow' || block.type === 'agentflow-beta';
}

/**
 * The id an agentflow `flow` header gives its container: `flow id`, `flow
 * id["Title"]` or `flow id@{ … }`. `undefined` for an anonymous `flow`, a
 * quoted one, or a line that is no header. Captures [1]=the id.
 */
const AGENTFLOW_FLOW_ID_RE = /^\s*flow[ \t]+([^\s"[@;]+)(?=$|[\s[@;])/;

/**
 * An agentflow line split at the end of its `flow` header: the header (`''`
 * when the line opens with none), and the statements after the header's
 * `;`, which declare ordinary nodes (`flow x["T"]; a["A"]` puts the node
 * `a` in the flow).
 */
function splitFlowHeader(line: string): { header: string; rest: string } {
  if (!AGENTFLOW_CONTAINER_RE.test(line)) return { header: '', rest: line };
  const semi = line
    .replace(/"[^"]*"/g, (s) => `"${' '.repeat(s.length - 2)}"`)
    .indexOf(';');
  return semi < 0
    ? { header: line, rest: '' }
    : { header: line.slice(0, semi), rest: line.slice(semi + 1) };
}

/**
 * A node declared with mermaid's shape syntax, `id@{ … }`. Captures [1]=the
 * id, [2]=the braces' body, [3]=the `}`, or `''` when none follows.
 */
const SHAPE_DECL_RE = new RegExp(
  String.raw`(?<![${ID_CHARS}-])([${ID_CHARS}][${ID_CHARS}-]*)@\{([^}]*)(\}?)`,
  'g',
);

/**
 * The `id@{ … }` declarations in a line with its quoted strings blanked. A
 * `@{` that never closes takes the rest of the line, so a line of them is read
 * once, and it declares nothing.
 */
function shapeDeclarations(masked: string): RegExpExecArray[] {
  return [...masked.matchAll(SHAPE_DECL_RE)].filter((m) => m[3] !== '');
}

export const duplicateIds: Rule = {
  id: 'duplicate-ids',
  appliesTo: usesFlowchartSyntax,
  evaluate: ({ block, lines, fileLine }) => {
    const seen = new Map<string, { label: string; line: number }>();
    const findings: RuleFinding[] = [];
    // An agentflow node that shares a flow's id is not drawn, which
    // `agentflow-node-shares-flow-id` says; this rule leaves that pair to it,
    // and compares flows with flows and nodes with nodes.
    const flowsApart = isAgentflow(block);

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      if (!mayDeclareNodes(line)) continue;
      const { header, rest } = flowsApart
        ? splitFlowHeader(line)
        : { header: '', rest: line };
      const segments: [string, string][] = [
        [header, 'flow '],
        [rest, ''],
      ];

      for (const [text, space] of segments) {
        for (const { id, label } of nodeDeclarations(text)) {
          const bodyLine = lineIdx + 1;

          const prior = seen.get(space + id);
          if (prior === undefined) {
            seen.set(space + id, { label, line: bodyLine });
          } else if (prior.label !== label) {
            findings.push({
              message: `node "${id}" declared with label "${prior.label}" (line ${fileLine(prior.line)}) and "${label}" (line ${fileLine(bodyLine)})`,
              line: bodyLine,
            });
          }
        }
      }
    }

    return findings;
  },
};

export const noDuplicateNodeDeclarations: Rule = {
  id: 'no-duplicate-node-declarations',
  appliesTo: usesFlowchartSyntax,
  evaluate: ({ lines, fileLine }) => {
    const seen = new Map<string, { label: string; line: number }>();
    const findings: RuleFinding[] = [];

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      if (!mayDeclareNodes(line)) continue;

      for (const { id, label } of nodeDeclarations(line)) {
        const bodyLine = lineIdx + 1;

        const prior = seen.get(id);
        if (prior === undefined) {
          seen.set(id, { label, line: bodyLine });
        } else if (prior.label === label) {
          findings.push({
            message: `node \`${id}\` is declared with the same label more than once (first on line ${fileLine(prior.line)}); duplicate declarations are usually copy-paste noise.`,
            line: bodyLine,
          });
        }
      }
    }

    return findings;
  },
};

export const noDuplicateEdges: Rule = {
  id: 'no-duplicate-edges',
  appliesTo: usesFlowchartSyntax,
  evaluate: ({ lines, fileLine }) => {
    const edges = extractEdges(lines);
    const seen = new Map<string, number>(); // key -> firstLine
    const findings: RuleFinding[] = [];

    for (const e of edges) {
      const key = `${e.source} ${e.target} ${e.label ?? ''}`;
      const firstLine = seen.get(key);
      if (firstLine === undefined) {
        seen.set(key, e.line);
      } else {
        findings.push({
          message: `duplicate edge: \`${e.source}\` → \`${e.target}\` is defined more than once (first on line ${fileLine(firstLine)}); duplicate edges render stacked and are usually a copy-paste mistake.`,
          line: e.line,
        });
      }
    }

    return findings;
  },
};

export const noSelfLoop: Rule = {
  id: 'no-self-loop',
  appliesTo: usesFlowchartSyntax,
  evaluate: ({ lines }) => {
    const edges = extractEdges(lines);
    const findings: RuleFinding[] = [];

    for (const e of edges) {
      if (e.source === e.target) {
        findings.push({
          message: `node \`${e.source}\` has an edge to itself (self-loop), which is almost always unintentional.`,
          line: e.line,
        });
      }
    }

    return findings;
  },
};

export const noEmptyLabels: Rule = {
  id: 'no-empty-labels',
  appliesTo: usesFlowchartSyntax,
  evaluate: ({ lines }) => {
    const findings: RuleFinding[] = [];

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      if (!mayDeclareNodes(line)) continue;

      for (const { id, label } of nodeDeclarations(line)) {
        if (label === '') {
          findings.push({
            message: `node \`${id}\` has an empty label and will render as a blank shape.`,
            line: lineIdx + 1,
          });
        }
      }
    }

    return findings;
  },
};

// Known blind spot: a node used only via subgraph membership (not connected by
// any explicit edge) will appear as an orphan here even though it is not truly
// isolated in the rendered output. This is why `no-orphan-nodes` defaults to
// `off` — users must explicitly opt in.
export const noOrphanNodes: Rule = {
  id: 'no-orphan-nodes',
  appliesTo: usesFlowchartSyntax,
  evaluate: ({ block, lines }) => {
    const agentflow = isAgentflow(block);
    const edges = extractEdges(lines);
    const referenced = new Set<string>();
    for (const e of edges) {
      referenced.add(e.source);
      referenced.add(e.target);
    }

    // Track first declaration line per id
    const declared = new Map<string, number>(); // id -> first declaration line
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      if (!mayDeclareNodes(line)) continue;
      const text = agentflow ? splitFlowHeader(line).rest : line;

      for (const { id } of nodeDeclarations(text)) {
        if (!declared.has(id)) {
          declared.set(id, lineIdx + 1);
        }
      }
    }

    // Emit findings for declared nodes that are never referenced in an edge,
    // sorted by first declaration line.
    const orphans = [...declared.entries()]
      .filter(([id]) => !referenced.has(id))
      .sort(([, a], [, b]) => a - b);

    return orphans.map(([id, line]) => ({
      message: `node \`${id}\` is declared but never connected by an edge; it will not appear in most rendered layouts.`,
      line,
    }));
  },
};

/** A label without the quotes around it, as mermaid draws it. */
function unquote(label: string): string {
  return label.replace(/^"(.*)"$/, '$1');
}

export const agentflowNodeSharesFlowId: Rule = {
  id: 'agentflow-node-shares-flow-id',
  appliesTo: isAgentflow,
  evaluate: ({ lines, fileLine }) => {
    // mermaid reads a vertex with a flow's id as that flow's group node: the
    // flow takes its styles and classes, and its label and shape are drawn
    // nowhere (12's `getData`, which its renderer draws from, and
    // `AgentflowBuilder.model` in 13.0.0's `diagram-agentflow`). A bare
    // reference (`x --> a`) is an edge to the flow, and is left alone.
    const flows = new Map<string, { line: number; title?: string }>();
    lines.forEach((line, i) => {
      const id = AGENTFLOW_FLOW_ID_RE.exec(line)?.[1];
      if (id === undefined || flows.has(id)) return;
      const title = [...nodeDeclarations(splitFlowHeader(line).header)].find(
        (d) => d.id === id,
      )?.label;
      flows.set(id, { line: i + 1, title: title && unquote(title) });
    });
    if (flows.size === 0) return [];
    const findings: RuleFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!mayDeclareNodes(line)) continue;
      const { rest } = splitFlowHeader(line);
      const declared = [...nodeDeclarations(rest)].map(({ id, label }) => ({
        id,
        label: unquote(label) as string | undefined,
      }));
      // `id@{ shape: …, label: "…" }`: its label, or none (the id is drawn).
      const masked = rest.replace(
        /"[^"]*"/g,
        (s) => `"${' '.repeat(s.length - 2)}"`,
      );
      for (const m of shapeDeclarations(masked)) {
        const at = (m.index ?? 0) + m[0].length - m[2].length - 1;
        const body = rest.slice(at, at + m[2].length);
        declared.push({
          id: m[1],
          label: /\blabel\s*:\s*"([^"]*)"/.exec(body)?.[1],
        });
      }
      for (const { id, label } of declared) {
        const flow = flows.get(id);
        if (flow === undefined) continue;
        const lost =
          label === undefined || label === flow.title
            ? "the node's shape is drawn nowhere"
            : `the node's label "${label}" and shape are drawn nowhere`;
        findings.push({
          message: `node "${id}" has the id of the flow on line ${fileLine(flow.line)}, so mermaid draws the flow alone: ${lost}, and an edge to "${id}" ends at the flow. Give the node an id of its own.`,
          line: i + 1,
        });
      }
    }
    return findings;
  },
};

/** A `subgraph` header. */
const SUBGRAPH_HEADER_RE = new RegExp(
  String.raw`^\s*subgraph(?![${ID_CHARS}-])`,
);

/** An agentflow `flow` header, named or not. */
const FLOW_HEADER_RE = /^\s*flow(?:[ \t;]|\r?$)/;

/** The `end` that closes a subgraph or flow. */
const CONTAINER_END_RE = /^\s*end[ \t]*(?:;[ \t]*)?\r?$/;

/**
 * A line that names nodes and nothing else: `A`, `A;`, `A:::hot`, `A & B`.
 * Captures [1]=the names, `&`-separated.
 */
const BARE_NODE = String.raw`[${ID_CHARS}][${ID_CHARS}-]*(?::::[${ID_CHARS}-]+)?`;
const BARE_NODES_RE = new RegExp(
  String.raw`^\s*(${BARE_NODE}(?:[ \t]*&[ \t]*${BARE_NODE})*)[ \t]*(?:;[ \t]*)?\r?$`,
);

/** A word that could be an id, wherever it stands on a line. */
const ID_WORD_RE = new RegExp(`[${ID_CHARS}][${ID_CHARS}-]*`, 'g');

/** A container a node can be listed in, and the one around it. */
interface Container {
  name: string;
  line: number;
  parent: number;
}

/** How a message names a container: `subgraph "a"`, or by its line. */
function containerName(kind: 'subgraph' | 'flow', header: string): string {
  const text = header.trim();
  if (text === '') return '';
  const quoted = /^"([^"]*)"/.exec(text);
  if (quoted !== null) return `${kind} "${quoted[1]}"`;
  const id = /^[^\s[(@;]+/.exec(text)?.[0];
  return id === undefined ? '' : `${kind} "${id}"`;
}

/**
 * The node ids among `wanted` that a flowchart statement names. The line is
 * read only when one of those ids is a word on it, and most name none of them.
 */
function namedNodes(text: string, wanted: Set<string>): string[] {
  const masked = text.replace(
    /"[^"]*"/g,
    (s) => `"${' '.repeat(s.length - 2)}"`,
  );
  if (!(masked.match(ID_WORD_RE) ?? []).some((w) => wanted.has(w))) return [];
  const ids = [...nodeDeclarations(text)].map((d) => d.id);
  for (const e of extractEdges([text])) ids.push(e.source, e.target);
  for (const m of shapeDeclarations(masked)) ids.push(m[1]);
  const bare = BARE_NODES_RE.exec(text);
  if (bare !== null) ids.push(...bareIds(bare[1]));
  return ids.filter((id) => wanted.has(id));
}

function bareIds(names: string): string[] {
  return names
    .split('&')
    .map((n) => n.trim().replace(/:::.*$/, ''))
    .filter((n) => n !== 'end');
}

/**
 * A node written again, alone on its line, in a later subgraph (or agentflow
 * flow) than the one that first lists it. mermaid keeps a node in
 * the first container that lists it (13's model shows the later one with the
 * node in `listed` but not in `nodes`), so the later container does not
 * contain it. A container nested in the first, or around it, is left alone:
 * the node is inside both either way. A node the later container only uses in
 * an edge is left alone too: linking to a node elsewhere is ordinary.
 */
export const nodeInTwoContainers: Rule = {
  id: 'node-in-two-containers',
  appliesTo: usesFlowchartSyntax,
  evaluate: ({ block, lines, headerLine, fileLine }) => {
    const agentflow = isAgentflow(block);
    const kind = agentflow ? 'flow' : 'subgraph';
    const containers: Container[] = [];
    const owner = new Map<string, { container: number; line: number }>();
    const findings: RuleFinding[] = [];
    const acc: AccDescrState = { open: false };
    const open: number[] = [];
    let inString = false;
    const within = (inner: number, outer: number): boolean => {
      for (let c = inner; c !== -1; c = containers[c].parent) {
        if (c === outer) return true;
      }
      return false;
    };
    // Only a node some line names alone can be reported.
    const wanted = new Set<string>();
    for (const line of lines) {
      const bare = BARE_NODES_RE.exec(line);
      if (bare !== null) for (const id of bareIds(bare[1])) wanted.add(id);
    }
    if (wanted.size === 0) return [];
    const describe = (c: number): string =>
      containers[c].name ||
      `the ${kind} on line ${fileLine(containers[c].line)}`;

    for (let i = headerLine; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      if (scanAccDescr(acc, lines, i, false) !== null) continue;
      const quotes = (raw.match(/"/g) ?? []).length;
      if (inString) {
        if (quotes % 2 === 1) inString = false;
        continue;
      }
      if (quotes % 2 === 1) inString = true;

      let text = raw;
      const sub = !agentflow && SUBGRAPH_HEADER_RE.test(raw);
      if (sub || (agentflow && FLOW_HEADER_RE.test(raw))) {
        // `splitFlowHeader` wants a blank after `flow`; a bare `flow` (or
        // `flow;`) is a header too.
        const semi = raw.indexOf(';');
        const { header, rest } = !agentflow
          ? { header: raw, rest: '' }
          : AGENTFLOW_CONTAINER_RE.test(raw)
            ? splitFlowHeader(raw)
            : semi < 0
              ? { header: raw, rest: '' }
              : { header: raw.slice(0, semi), rest: raw.slice(semi + 1) };
        containers.push({
          name: containerName(
            kind,
            agentflow
              ? header.replace(/^\s*flow/, '')
              : raw.replace(SUBGRAPH_HEADER_RE, ''),
          ),
          line: i + 1,
          parent: open.at(-1) ?? -1,
        });
        open.push(containers.length - 1);
        text = rest;
      } else if (CONTAINER_END_RE.test(raw)) {
        open.pop();
        continue;
      }
      const here = open.at(-1);
      if (here === undefined || !mayDeclareNodes(text)) continue;

      const bare = BARE_NODES_RE.exec(text);
      if (bare !== null) {
        for (const id of bareIds(bare[1])) {
          const first = owner.get(id);
          if (first === undefined) continue;
          if (within(here, first.container) || within(first.container, here)) {
            continue;
          }
          findings.push({
            message: `node "${id}" is already in ${describe(first.container)} (line ${fileLine(first.line)}), and mermaid keeps a node in the first ${kind} that lists it: ${describe(here)} does not contain it. Remove one of the two lines.`,
            line: i + 1,
          });
        }
      }
      for (const id of namedNodes(text, wanted)) {
        if (!owner.has(id)) owner.set(id, { container: here, line: i + 1 });
      }
    }
    return findings;
  },
};

/** A whole-line `direction` statement; [1]=the direction. */
const DIRECTION_LINE_RE =
  /^\s*direction[ \t]+(TB|TD|BT|RL|LR)[ \t]*(?:;[ \t]*)?(?:%%.*)?\r?$/;
/** The header's own direction, by name or by arrow; [1]=either. */
const HEADER_DIRECTION_RE = /^\S+[ \t]+(TB|TD|BT|RL|LR|[<>^v])(?=[\s;]|$)/;
/** What each spelling draws, for the ones that name another. */
const SAME_DIRECTION: Record<string, string> = {
  TD: 'TB',
  v: 'TB',
  '^': 'BT',
  '<': 'RL',
  '>': 'LR',
};

/**
 * A `direction` outside every subgraph (or agentflow flow). A flowchart takes
 * its direction from the header alone, `TB` when that gives none, and mermaid
 * passes over the statement. One that asks for the direction the diagram has
 * loses nothing and is left alone.
 */
export const directionIgnored: Rule = {
  id: 'direction-ignored',
  appliesTo: (block) =>
    usesFlowchartSyntax(block) || block.type === 'flowchart-elk',
  evaluate: ({ block, lines, headerLine, headerText }) => {
    const agentflow = isAgentflow(block);
    const written = HEADER_DIRECTION_RE.exec(headerText)?.[1] ?? 'TB';
    const drawn = SAME_DIRECTION[written] ?? written;
    const findings: RuleFinding[] = [];
    const acc: AccDescrState = { open: false };
    let depth = 0;
    let inString = false;
    for (let i = headerLine; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      if (scanAccDescr(acc, lines, i, false) !== null) continue;
      if (BLANK_ACC_RE.test(raw)) {
        i = blankTextLine(lines, i, agentflow) ?? i;
        continue;
      }
      const odd = (raw.match(/"/g) ?? []).length % 2 === 1;
      if (inString) {
        if (odd) inString = false;
        continue;
      }
      if (odd) inString = true;
      if ((agentflow ? FLOW_HEADER_RE : SUBGRAPH_HEADER_RE).test(raw)) depth++;
      else if (CONTAINER_END_RE.test(raw)) depth = Math.max(0, depth - 1);
      if (depth > 0) continue;
      const m = DIRECTION_LINE_RE.exec(raw);
      if (m === null || (SAME_DIRECTION[m[1]] ?? m[1]) === drawn) continue;
      const kind = agentflow ? 'flow' : 'subgraph';
      const keyword = /^[^\s;]+/.exec(headerText)?.[0] ?? 'flowchart';
      findings.push({
        message: `\`direction ${m[1]}\` outside a ${kind} does nothing: mermaid takes the diagram's direction from its header, so it is drawn \`${drawn}\`. Write \`${keyword} ${m[1]}\` as the header, or move the line into a ${kind}.`,
        line: i + 1,
      });
    }
    return findings;
  },
};
