import { extractEdges } from '../../edges.js';
import type { Block } from '../../extract.js';
import {
  mayDeclareNodes,
  nodeDeclarations,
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
 * A node declared with mermaid's shape syntax, `id@{ … }`, in a line with
 * its quoted strings blanked. Captures [1]=the id, [2]=the braces' body.
 */
const SHAPE_DECL_RE = /(?<![\w-])(\w[\w-]*)@\{([^}]*)\}/g;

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
      for (const m of masked.matchAll(SHAPE_DECL_RE)) {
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
