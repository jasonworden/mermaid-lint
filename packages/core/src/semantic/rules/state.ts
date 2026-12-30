import type { Block } from '../../extract.js';
import { STATE_NOTE_TIGHT_COLON_RE } from '../../fix.js';
import { ID_CHARS } from '../../id-chars.js';
import {
  type StateNoteState,
  type StateSemicolon,
  scanStateNote,
  stateSemicolon,
} from '../../state-semicolon.js';
import { type AccDescrState, scanAccDescr } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * A state-diagram transition: `src --> tgt` with an optional `: label`. Both
 * endpoints may be the `[*]` start/end pseudostate or a plain state id. State
 * diagrams only ever use the `-->` arrow, so a line containing it is
 * unambiguously a transition — declarations (`state X { `, `state "d" as Y`),
 * `direction`, and `note` lines never match. Captures [1]=source, [2]=target,
 * [3]=label (the text after `:`, trimmed; `undefined` when absent).
 */
const STATE_TRANSITION_RE = new RegExp(
  String.raw`^\s*(\[\*\]|[${ID_CHARS}]+)\s*-->\s*(\[\*\]|[${ID_CHARS}]+)\s*(?::\s*(\S(?:.*\S)?)\s*)?$`,
);

/**
 * Opening line of a composite state: `state Foo {` (optionally `state "desc" as
 * Foo {`). The brace must end the line — the inline single-line form is not a
 * composite. Captures [1]=quoted-or-bare name, [2]=`as` alias (when present).
 */
const STATE_COMPOSITE_OPEN_RE = new RegExp(
  String.raw`^\s*state\s+("[^"]*"|[${ID_CHARS}]+)(?:\s+as\s+([${ID_CHARS}]+))?\s*\{\s*$`,
);

/** A lone closing brace for a composite state block. */
const STATE_COMPOSITE_CLOSE_RE = /^\s*\}\s*$/;

/** Explicit state declaration: `state Foo` or `state "Description" as Foo`. */
const STATE_DECL_RE = new RegExp(
  String.raw`^\s*state\s+(?:"[^"]*"\s+as\s+)?([${ID_CHARS}]+)(?:\s*(?:\{|$))`,
);

interface StateTransition {
  source: string;
  target: string;
  label: string;
  line: number;
}

function parseStateTransitions(lines: string[]): StateTransition[] {
  const transitions: StateTransition[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trimStart().startsWith('%%')) continue;
    const m = STATE_TRANSITION_RE.exec(raw);
    if (m === null) continue;
    transitions.push({
      source: m[1],
      target: m[2],
      label: m[3] ?? '',
      line: i + 1,
    });
  }
  return transitions;
}

function isState(block: Block): boolean {
  return block.type === 'stateDiagram' || block.type === 'stateDiagram-v2';
}

export const stateDuplicateState: Rule = {
  id: 'state-duplicate-state',
  appliesTo: isState,
  evaluate: ({ lines, fileLine }) => {
    const seen = new Map<string, number>();
    const findings: RuleFinding[] = [];

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      const decl = STATE_DECL_RE.exec(raw);
      if (decl === null) continue;
      const id = decl[1];
      const first = seen.get(id);
      if (first === undefined) {
        seen.set(id, i + 1);
      } else {
        findings.push({
          message: `state \`${id}\` is declared more than once (first on line ${fileLine(first)}); duplicate state declarations make labels and composite bodies ambiguous.`,
          line: i + 1,
        });
      }
    }

    return findings;
  },
};

export const stateDuplicateTransition: Rule = {
  id: 'state-duplicate-transition',
  appliesTo: isState,
  evaluate: ({ lines, fileLine }) => {
    const seen = new Map<string, number>(); // key -> first line
    const findings: RuleFinding[] = [];
    for (const t of parseStateTransitions(lines)) {
      const key = `${t.source} ${t.target} ${t.label}`;
      const firstLine = seen.get(key);
      if (firstLine === undefined) {
        seen.set(key, t.line);
      } else {
        findings.push({
          message: `duplicate transition: \`${t.source}\` → \`${t.target}\` is defined more than once (first on line ${fileLine(firstLine)}); duplicate transitions render stacked and are usually a copy-paste mistake.`,
          line: t.line,
        });
      }
    }
    return findings;
  },
};

// A composite state with no body renders as an empty container box. Brace depth
// is tracked with a stack so nested composites are handled; a nested composite
// counts as content for its parent.
export const stateEmptyComposite: Rule = {
  id: 'state-empty-composite',
  absence: true,
  appliesTo: isState,
  evaluate: ({ lines }) => {
    interface Frame {
      name: string;
      line: number;
      hasContent: boolean;
    }
    const stack: Frame[] = [];
    const findings: RuleFinding[] = [];

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;

      const open = STATE_COMPOSITE_OPEN_RE.exec(raw);
      if (open !== null) {
        // The composite itself is content for any enclosing composite.
        if (stack.length > 0) stack[stack.length - 1].hasContent = true;
        const name = (open[2] ?? open[1]).replace(/^"|"$/g, '');
        stack.push({ name, line: i + 1, hasContent: false });
        continue;
      }

      if (STATE_COMPOSITE_CLOSE_RE.test(raw)) {
        const frame = stack.pop();
        if (frame !== undefined && !frame.hasContent) {
          findings.push({
            message: `composite state \`${frame.name}\` has an empty body and renders as an empty box; add its substates or remove the braces.`,
            line: frame.line,
          });
        }
        continue;
      }

      // Any other non-blank line is body content for the innermost composite.
      if (raw.trim().length > 0 && stack.length > 0) {
        stack[stack.length - 1].hasContent = true;
      }
    }

    return findings;
  },
};

export const stateSelfTransition: Rule = {
  id: 'state-self-transition',
  appliesTo: isState,
  evaluate: ({ lines }) =>
    parseStateTransitions(lines)
      .filter((t) => t.source === t.target && t.source !== '[*]')
      .map((t) => ({
        message: `state \`${t.source}\` has a transition to itself (\`${t.source} --> ${t.source}\`); self-transitions are valid in state machines but are sometimes unintentional.`,
        line: t.line,
      })),
};

/**
 * `state "d" as A : x : y`: a described alias with a second `:` in its
 * description. mermaid's description token stops at the second `:`, so it
 * draws "x" and drops the rest. Captures [1]=the drawn text, [2]=the rest.
 */
const STATE_ALIAS_SECOND_COLON_RE = new RegExp(
  String.raw`^\s*state\s+"[^"]*"\s+as\s+[${ID_CHARS}]+\s*:([^:]*):([^\r]*)`,
);

/**
 * Text that mermaid cuts from a state diagram: the first character
 * of a note written `note left of A:text`, with no blank after the `:` (the
 * `--fix` inserts one), and whatever follows a second `:` in a described
 * alias's text, `state "d" as A : x : y` (no fix: a `:` cannot be kept
 * there, but `#58;` draws one).
 */
export const stateTruncatedText: Rule = {
  id: 'state-truncated-text',
  appliesTo: isState,
  evaluate: ({ lines }) => {
    const findings: RuleFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      const note = STATE_NOTE_TIGHT_COLON_RE.exec(raw);
      if (note !== null) {
        const text = note[2].trim();
        const drawn = text.slice(1).trim();
        findings.push({
          message: `mermaid drops the character right after the \`:\`, so this note reads ${drawn === '' ? 'nothing' : `"${drawn}"`} instead of "${text}". Put a space after the \`:\`.`,
          line: i + 1,
        });
        continue;
      }
      const alias = STATE_ALIAS_SECOND_COLON_RE.exec(raw);
      if (alias !== null) {
        const rest = `:${alias[2]}`.trimEnd();
        findings.push({
          message: `mermaid ends this state's text at the second \`:\`: it draws "${alias[1].trim()}" and drops \`${rest}\`. Write the colon as \`#58;\` to draw it.`,
          line: i + 1,
        });
      }
    }
    return findings;
  },
};

function semicolonMessage(slip: StateSemicolon): string {
  switch (slip.kind) {
    case 'end':
      return 'mermaid does not end a statement at a `;`: it draws a state named `;` after this one. Remove the `;`, or write `#59;` to draw it in the text.';
    case 'between':
      return `mermaid does not end a statement at a \`;\`: it draws a state named \`${slip.state}\`. Remove the \`;\` and put each statement on its own line.`;
    case 'text': {
      const drawn = slip.drawn === '' ? 'nothing' : `"${slip.drawn}"`;
      const write =
        slip.entity === undefined
          ? 'the semicolon as `#59;`'
          : `\`&${slip.entity};\` as \`#${slip.entity};\``;
      const split =
        slip.fixed === undefined
          ? ', or put the next statement on its own line'
          : '';
      return `mermaid ends this text at the \`;\`: it draws ${drawn} and reads \`${slip.rest}\` as new states. Write ${write} to draw it${split}.`;
    }
  }
}

/**
 * A `;` where mermaid reads none: it ends a transition's, a state's or a
 * one-line note's text, and the rest becomes states of its own; between
 * statements it is part of a state's name. `--fix` writes the `;` of a text
 * as `#59;`, unless a statement may follow it.
 */
export const stateSemicolonRule: Rule = {
  id: 'state-semicolon',
  appliesTo: isState,
  evaluate: ({ lines }) => {
    const findings: RuleFinding[] = [];
    const description: AccDescrState = { open: false };
    const note: StateNoteState = { open: false };
    for (let i = 0; i < lines.length; i++) {
      if (scanAccDescr(description, lines, i, false) !== null) continue;
      if (lines[i].trimStart().startsWith('%%')) continue;
      if (scanStateNote(note, lines[i])) continue;
      const slip = stateSemicolon(lines[i]);
      if (slip !== null) {
        findings.push({ message: semicolonMessage(slip), line: i + 1 });
      }
    }
    return findings;
  },
};
