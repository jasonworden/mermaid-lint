import type { Block } from '../../extract.js';
import { ID_CHARS } from '../../id-chars.js';
import type { Rule, RuleFinding } from '../types.js';

/** An element's id (its alias): word characters and `-`, in any script. */
const ID = `[${ID_CHARS}][${ID_CHARS}-]*`;

/**
 * An element, a boundary or a deployment node; [1]=its id. The label may be
 * left out (`Boundary(b1) {`).
 */
const C4_DECL_RE = new RegExp(
  String.raw`^\s*(?:(?:Person|System|SystemDb|SystemQueue|Container|ContainerDb|ContainerQueue|Component|ComponentDb|ComponentQueue)(?:_Ext)?|Boundary|Enterprise_Boundary|System_Boundary|Container_Boundary|Deployment_Node|Node|Node_L|Node_R)\s*\(\s*(${ID})\s*[,)]`,
);
/**
 * A relationship, in any of its forms (`Rel`, `BiRel`, `Rel_Back`, `Rel_U`,
 * ..., and `RelIndex`, whose first argument is its number); [1]=from, [2]=to.
 */
const C4_REL_RE = new RegExp(
  String.raw`^\s*(?:RelIndex\s*\([^,]*,|(?:Bi)?Rel(?:_[A-Za-z]+)?\s*\()\s*(${ID})\s*,\s*(${ID})\s*[,)]`,
);
const C4_UPDATE_ELEMENT_STYLE_RE = new RegExp(
  String.raw`^\s*UpdateElementStyle\s*\(\s*(${ID})\s*,`,
);
const C4_UPDATE_REL_STYLE_RE = new RegExp(
  String.raw`^\s*UpdateRelStyle\s*\(\s*(${ID})\s*,\s*(${ID})\s*,`,
);

/** An argument that gives an element another id: `$alias="b"`. */
const C4_ALIAS_RE = /\$alias\s*=\s*"([^"]*)"/;
/** An argument that gives a relationship another end: `$from="c"`. */
const C4_END_RE = /\$(?:from|to)\s*=/;

interface C4Declaration {
  id: string;
  line: number;
}

interface C4EndpointReference {
  source: string;
  target: string;
  line: number;
}

/** The C4 types, which share one grammar and one model. */
const C4_TYPES = new Set([
  'C4Context',
  'C4Container',
  'C4Component',
  'C4Dynamic',
  'C4Deployment',
]);

function isC4(block: Block): boolean {
  return C4_TYPES.has(block.type);
}

function collectC4Declarations(lines: string[]): C4Declaration[] {
  const declarations: C4Declaration[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trimStart().startsWith('%%')) continue;
    const decl = C4_DECL_RE.exec(raw);
    if (decl === null) continue;
    declarations.push({ id: decl[1], line: i + 1 });
  }
  return declarations;
}

/**
 * Each declared id, with the line of its first declaration, or of the
 * `$alias` that gives it.
 */
function firstC4Declarations(lines: string[]): Map<string, number> {
  const first = new Map<string, number>();
  for (let i = 0; i < lines.length; i++) {
    const alias = C4_ALIAS_RE.exec(lines[i])?.[1];
    if (alias !== undefined && !first.has(alias)) first.set(alias, i + 1);
  }
  for (const { id, line } of collectC4Declarations(lines)) {
    if (!first.has(id)) first.set(id, line);
  }
  return first;
}

/** Every line `re` matches that names a source and a target. */
function collectC4Pairs(lines: string[], re: RegExp): C4EndpointReference[] {
  const pairs: C4EndpointReference[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trimStart().startsWith('%%')) continue;
    const m = re.exec(raw);
    if (m === null) continue;
    pairs.push({ source: m[1], target: m[2], line: i + 1 });
  }
  return pairs;
}

export const c4DuplicateId: Rule = {
  id: 'c4-duplicate-id',
  appliesTo: isC4,
  evaluate: ({ lines, fileLine }) => {
    const seen = new Map<string, number>();
    const findings: RuleFinding[] = [];

    for (const decl of collectC4Declarations(lines)) {
      const first = seen.get(decl.id);
      if (first === undefined) {
        seen.set(decl.id, decl.line);
      } else {
        findings.push({
          message: `C4 element or boundary id \`${decl.id}\` is declared more than once (first on line ${fileLine(first)}); C4 ids share one namespace, so duplicate declarations are ambiguous.`,
          line: decl.line,
        });
      }
    }

    return findings;
  },
};

/**
 * An `UpdateElementStyle` that styles nothing: its id is declared nowhere, or
 * only below it. mermaid applies a style as it reads it, to what is already
 * there.
 */
export const c4UndefinedElementStyle: Rule = {
  id: 'c4-undefined-element-style',
  appliesTo: isC4,
  evaluate: ({ lines, fileLine }) => {
    const declared = firstC4Declarations(lines);
    const findings: RuleFinding[] = [];

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      const style = C4_UPDATE_ELEMENT_STYLE_RE.exec(raw);
      if (style === null) continue;
      const id = style[1];
      const at = declared.get(id);
      if (at !== undefined && at <= i + 1) continue;
      findings.push({
        message:
          at === undefined
            ? `C4 UpdateElementStyle references undefined id \`${id}\`; declare the element or boundary before styling it.`
            : `C4 UpdateElementStyle styles \`${id}\` before it is declared (on line ${fileLine(at)}): mermaid applies a style only to what is already there, so this one does nothing. Move it below the declaration.`,
        line: i + 1,
      });
    }

    return findings;
  },
};

/**
 * An `UpdateRelStyle` that styles nothing: an endpoint is not declared, no
 * relationship runs from its source to its target (mermaid does not match
 * one written the other way round, a `BiRel` included), or that relationship
 * comes only below it.
 */
export const c4UndefinedRelationshipStyleEndpoint: Rule = {
  id: 'c4-undefined-relationship-style-endpoint',
  appliesTo: isC4,
  evaluate: ({ lines, fileLine }) => {
    const declared = firstC4Declarations(lines);
    const findings: RuleFinding[] = [];
    // A renamed end or element makes the ids as written no guide.
    const renamed = lines.some(
      (raw) => C4_END_RE.test(raw) || C4_ALIAS_RE.test(raw),
    );
    // `source target` -> the line of the first such relationship.
    const relationships = new Map<string, number>();
    for (const r of collectC4Pairs(lines, C4_REL_RE)) {
      const key = `${r.source} ${r.target}`;
      if (!relationships.has(key)) relationships.set(key, r.line);
    }

    for (const ref of collectC4Pairs(lines, C4_UPDATE_REL_STYLE_RE)) {
      const { source, target, line } = ref;
      const undeclared = [
        ['source', source],
        ['target', target],
      ].filter(([, id]) => !declared.has(id));
      for (const [end, id] of undeclared) {
        findings.push({
          message: `C4 UpdateRelStyle references undefined ${end} id \`${id}\`; declare the element before styling its relationship.`,
          line,
        });
      }
      if (undeclared.length > 0 || renamed) continue;
      const at = relationships.get(`${source} ${target}`);
      if (at !== undefined && at <= line) continue;
      if (at !== undefined) {
        findings.push({
          message: `C4 UpdateRelStyle styles the relationship from \`${source}\` to \`${target}\` before it is declared (on line ${fileLine(at)}): mermaid applies a style only to what is already there, so this one does nothing. Move it below the relationship.`,
          line,
        });
        continue;
      }
      const hint = relationships.has(`${target} ${source}`)
        ? `The one there is runs from \`${target}\` to \`${source}\`: name the ids in that order.`
        : 'Check the ids, or declare the relationship.';
      findings.push({
        message: `C4 UpdateRelStyle names no relationship: none runs from \`${source}\` to \`${target}\`, so it is applied to nothing. ${hint}`,
        line,
      });
    }

    return findings;
  },
};
