import { ID_CHARS, ID_START_CHARS } from '../../id-chars.js';
import {
  type AccDescrState,
  BLANK_ACC_RE,
  blankTextLine,
  clipName,
  scanAccDescr,
} from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

/** A class or member name: a letter or `_`, then word characters, in any script. */
const NAME = `[${ID_START_CHARS}][${ID_CHARS}]*`;

const CLASS_OPEN_RE = new RegExp(String.raw`^\s*class\s+(${NAME})\s*\{`);
const CLASS_CLOSE_RE = /^\s*\}/;
const CLASS_INLINE_RE = new RegExp(String.raw`^\s*(${NAME})\s*:`);
const CLASS_DECL_RE = new RegExp(
  String.raw`^\s*class\s+(${NAME})(?![${ID_CHARS}])`,
);
/**
 * The first `name(` on a member line. Captures [1]=the name, [2]=what the
 * parentheses hold, [3]=the `)`, or `''` when none follows: then no later
 * `name(` has one either. A name is only looked for at the start of a run of
 * word characters, past any digits it cannot start with.
 */
const METHOD_RE = new RegExp(
  String.raw`(?<![${ID_CHARS}])\d*(${NAME})\s*\(([^)]*)(\)?)`,
);

export const classDuplicateClass: Rule = {
  id: 'class-duplicate-class',
  appliesTo: (block) => block.type === 'classDiagram',
  evaluate: ({ lines, fileLine }) => {
    const seen = new Map<string, number>();
    const findings: RuleFinding[] = [];

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      const decl = CLASS_DECL_RE.exec(raw);
      if (decl === null) continue;
      const name = decl[1];
      const first = seen.get(name);
      if (first === undefined) {
        seen.set(name, i + 1);
      } else {
        findings.push({
          message: `class \`${name}\` is declared more than once (first on line ${fileLine(first)}); Mermaid merges class declarations, which is usually a copy-paste mistake.`,
          line: i + 1,
        });
      }
    }

    return findings;
  },
};

export const noDuplicateMethods: Rule = {
  id: 'no-duplicate-methods',
  appliesTo: (block) => block.type === 'classDiagram',
  evaluate: ({ lines, fileLine }) => {
    // methods[className][signature] = first bodyLine
    const methods = new Map<string, Map<string, number>>();
    const findings: RuleFinding[] = [];
    let currentClass: string | null = null;

    const getClassMap = (cls: string): Map<string, number> => {
      let m = methods.get(cls);
      if (m === undefined) {
        m = new Map();
        methods.set(cls, m);
      }
      return m;
    };

    const checkMember = (cls: string, memberLine: string, bodyLine: number) => {
      const mMethod = METHOD_RE.exec(memberLine);
      if (mMethod === null || mMethod[3] === '') return; // attribute, not a method
      const name = mMethod[1];
      const params = mMethod[2].trim().replace(/\s+/g, ' ');
      const key = `${name}(${params})`;
      const classMap = getClassMap(cls);
      const firstLine = classMap.get(key);
      if (firstLine === undefined) {
        classMap.set(key, bodyLine);
      } else {
        findings.push({
          message: `method \`${key}\` is declared more than once on class \`${cls}\` (first on line ${fileLine(firstLine)}).`,
          line: bodyLine,
        });
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const bodyLine = i + 1;
      if (raw.trimStart().startsWith('%%')) continue;

      if (currentClass !== null) {
        // Inside a class block
        if (CLASS_CLOSE_RE.test(raw)) {
          currentClass = null;
        } else {
          checkMember(currentClass, raw.trim(), bodyLine);
        }
        continue;
      }

      // Check for block opening
      const open = CLASS_OPEN_RE.exec(raw);
      if (open !== null) {
        currentClass = open[1];
        continue;
      }

      // Check for inline member: `Foo : member`
      const inline = CLASS_INLINE_RE.exec(raw);
      if (inline !== null) {
        const cls = inline[1];
        // Member is everything after the first `:`
        const colonIdx = raw.indexOf(':');
        if (colonIdx !== -1) {
          const member = raw.slice(colonIdx + 1).trim();
          checkMember(cls, member, bodyLine);
        }
      }
    }

    return findings;
  },
};

/** The rest of a name. `--` and `..` are links: `A--B` is a statement. */
const NAME_REST = String.raw`(?:[${ID_CHARS}]|-(?!-)|\.(?!\.))*`;
/** Blanks and a comment to the end of the line. */
const LINE_REST = String.raw`[ \t]*(?:%%(?!\{).*)?\r?$`;
/** A line with a class name and nothing else; [1]=the name. */
const BARE_CLASS_RE = new RegExp(
  '^\\s*(`[^`]+`|' +
    String.raw`[${ID_START_CHARS}]${NAME_REST}(?:~[^~\s]*~)?)${LINE_REST}`,
);
/** A line of two or more words and nothing else; [1]=the words, [2]=the first. */
const BARE_WORDS_RE = new RegExp(
  String.raw`^\s*(([${ID_START_CHARS}]${NAME_REST})(?:[ \t]+[${ID_CHARS}]${NAME_REST})+(?:~[^~\s]*~)?)${LINE_REST}`,
);
/** Words that open a statement: alone, they are one cut short, not a name. */
const CLASS_KEYWORDS = new Set([
  'class',
  'namespace',
  'note',
  'end',
  'direction',
  'title',
  'style',
  'classDef',
  'cssClass',
  'click',
  'link',
  'callback',
  'call',
  'href',
  'accTitle',
  'accDescr',
]);

/** Those that open no statement as `<keyword> text`, whatever follows. */
const TITLE_KEYWORDS = new Set(['title', 'accTitle', 'accDescr']);

/** What to write in place of a line of words, by its first word. */
function wordsHint(first: string, words: string): string {
  const rest = clipName(words.slice(first.length).trim());
  if (first === 'title') {
    return `A class diagram takes its title from the front matter: \`title: ${rest}\`.`;
  }
  if (first === 'accTitle' || first === 'accDescr') {
    return `Put a colon after the keyword: \`${first}: ${rest}\`.`;
  }
  const lower = first.toLowerCase();
  if (first !== lower && CLASS_KEYWORDS.has(lower)) {
    return `Keywords are case-sensitive: write \`${lower}\`.`;
  }
  return 'Write a class as `class Name`, and a member as `Name : member`.';
}

/**
 * A class name alone on its line. A flowchart declares a node that way, but a
 * class diagram reads it and draws nothing: a class needs the `class`
 * keyword, a relationship or a member. One the diagram declares elsewhere is
 * reported too, since the line does nothing there either. So is a line of
 * several words (`Class Foo`, `A int x`, `title Orders`), which mermaid reads
 * and drops the same way.
 */
export const classBareName: Rule = {
  id: 'class-bare-name',
  appliesTo: (block) => /^classDiagram(?:-v2)?$/.test(block.type),
  evaluate: ({ lines, headerLine }) => {
    const findings: RuleFinding[] = [];
    const acc: AccDescrState = { open: false };
    let depth = 0;
    let joined = false;
    for (let i = headerLine; i < lines.length; i++) {
      const raw = lines[i];
      if (/^\s*(?:%%|$)/.test(raw)) continue;
      if (scanAccDescr(acc, lines, i, false) !== null) continue;
      if (BLANK_ACC_RE.test(raw)) {
        i = blankTextLine(lines, i, false) ?? i;
        continue;
      }
      // mermaid drops a trailing comment with its line break, so this line
      // goes on from the one before: `A <|-- %% x` above `B`.
      const follows = joined;
      joined = /\S[ \t]*%%(?!\{)/.test(raw);
      if (depth === 0 && !follows) {
        const name = BARE_CLASS_RE.exec(raw)?.[1];
        if (name !== undefined && !CLASS_KEYWORDS.has(name)) {
          findings.push({
            message: `\`${name}\` on its own declares no class, so mermaid draws nothing for this line. Write \`class ${name}\`.`,
            line: i + 1,
          });
        }
        // mermaid finds `direction` anywhere on a line, and its value on the
        // next one too: `direction-text-drops-line` reports the text around.
        const words = raw.includes('direction')
          ? null
          : BARE_WORDS_RE.exec(raw);
        if (
          words !== null &&
          (!CLASS_KEYWORDS.has(words[2]) || TITLE_KEYWORDS.has(words[2]))
        ) {
          findings.push({
            message: `\`${clipName(words[1])}\` is no statement mermaid knows, so it draws nothing for this line. ${wordsHint(words[2], words[1])}`,
            line: i + 1,
          });
        }
      }
      for (const c of raw.replace(/"[^"]*"/g, '')) {
        if (c === '{') depth++;
        else if (c === '}') depth = Math.max(0, depth - 1);
      }
    }
    return findings;
  },
};
