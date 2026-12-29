import type { Block } from '../../extract.js';
import { ACC_ANY_CASE, stripHeaderColon } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * Accessibility rules that read only the diagram source (#230). The checks
 * that need rendered output — color as the only carrier of meaning, crashes
 * at render time — wait on a render tier (#183).
 *
 * Unlike the other modules under `rules/`, this one is grouped by concern
 * rather than by diagram type: both rules span many types, and each keeps its
 * own probed list of the types it applies to.
 */

/**
 * Diagram types in which `accTitle: …` becomes the SVG's `<title>` (and
 * `aria-labelledby`), probed by rendering each type on mermaid 13.0.0.
 *
 * Left out, because the author has no way to fix the finding:
 * - mindmap, block-beta, sankey-beta, eventmodeling and venn-beta reject
 *   `accTitle` outright;
 * - ishikawa-beta reads the line as node text.
 *
 * `packet`, `xychart`, `treemap` and `flowchart-elk` are mermaid's aliases of
 * listed types and accept `accTitle` the same way.
 */
const ACC_TITLE_TYPES = new Set([
  'flowchart',
  'flowchart-elk',
  'graph',
  'sequenceDiagram',
  'classDiagram',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'pie',
  'gitGraph',
  'packet-beta',
  'packet',
  'journey',
  'gantt',
  'quadrantChart',
  'requirementDiagram',
  'timeline',
  'kanban',
  'C4Context',
  'C4Container',
  'C4Component',
  'C4Dynamic',
  'C4Deployment',
  'zenuml',
  'xychart-beta',
  'xychart',
  'architecture-beta',
  'radar-beta',
  'treemap-beta',
  'treemap',
  'wardley-beta',
  'treeView-beta',
  'swimlane-beta',
  'railroad-beta',
  'railroad-ebnf-beta',
  'railroad-abnf-beta',
  'railroad-peg-beta',
  'cynefin-beta',
  'usecase-beta',
  'agentflow',
  'agentflow-beta',
]);

/**
 * An `accTitle` statement. The colon is required: without it, treeView-beta
 * reads `accTitle foo` as a node, and the other grammars reject it or read it
 * as something else. mermaid also accepts the statement after a `;` on a line
 * shared with another statement.
 */
const ACC_TITLE_RE = /(?:^|;)\s*accTitle\s*:/;
const ACC_TITLE_ANY_CASE_RE = new RegExp(ACC_TITLE_RE.source, 'i');

/**
 * A diagram with no `accTitle`. mermaid writes `accTitle` into the SVG as its
 * `<title>` and points `aria-labelledby` at it; without one, a screen reader
 * announces the diagram with no name. A visible `title` (statement or
 * frontmatter) does not stand in for it — probed, it produces no `<title>`.
 *
 * Only `accTitle` is required. `accDescr` is worth adding too, but a short
 * diagram can be described by its title alone, so the message recommends it
 * without the rule demanding it.
 *
 * Off by default: almost no diagram in the wild carries `accTitle`, so this is
 * a policy a repository opts into.
 */
export const requireAccTitle: Rule = {
  id: 'require-acc-title',
  appliesTo: (block: Block) =>
    ACC_TITLE_TYPES.has(stripHeaderColon(block.type)),
  evaluate: ({ block, lines, headerLine }) => {
    const base = stripHeaderColon(block.type).replace(/-beta$/, '');
    const re = ACC_ANY_CASE.has(base) ? ACC_TITLE_ANY_CASE_RE : ACC_TITLE_RE;
    const found = lines.some(
      (raw) => !raw.trimStart().startsWith('%%') && re.test(raw),
    );
    if (found) return [];
    return [
      {
        message:
          'diagram has no `accTitle`, so screen readers announce it with no name. Add `accTitle: <short title>` below the header, and ideally `accDescr: <one-sentence summary>`.',
        line: headerLine,
      },
    ];
  },
};

/**
 * Diagram types in which a `classDef` or `style` statement's `fill` and
 * `color` reach the rendered node, probed on mermaid 12.4.1 by rendering a
 * styled node and finding both colors in the SVG. kanban, ishikawa-beta and
 * treeView-beta accept a `classDef` line but render it as node text, so they
 * are left out; most other types reject the statement.
 */
const STYLED_TYPES = new Set([
  'flowchart',
  'flowchart-elk',
  'graph',
  'classDiagram',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'requirementDiagram',
  'block-beta',
  'block',
  'treemap-beta',
  'treemap',
  'swimlane-beta',
  'usecase-beta',
  'agentflow',
  'agentflow-beta',
]);

/**
 * A `classDef <names> <props>` or `style <ids> <props>` statement opening its
 * line. Like every rule here, it assumes one statement per line, so a styling
 * statement after a `;` is not read.
 */
const STYLE_STATEMENT_RE = /^\s*(classDef|style)\s+(\S+)\s+(\S.*)$/;

/** WCAG 2 AA minimum for normal-size text; mermaid labels default to 16px. */
const MIN_CONTRAST = 4.5;

/**
 * Split a style value on the commas between properties, keeping a comma
 * inside `rgb(…)` with its function.
 */
function splitProperties(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      out.push(value.slice(start, i));
      start = i + 1;
    }
  }
  out.push(value.slice(start));
  return out;
}

/**
 * The last `fill` and `color` a statement sets, as written. CSS lets a later
 * declaration override an earlier one, so the last of each wins.
 */
function fillAndColor(value: string): { fill?: string; color?: string } {
  const out: { fill?: string; color?: string } = {};
  for (const prop of splitProperties(value)) {
    const colon = prop.indexOf(':');
    if (colon === -1) continue;
    const key = prop.slice(0, colon).trim().toLowerCase();
    const raw = prop
      .slice(colon + 1)
      .replace(/!important/i, '')
      .replace(/(?<!;);+\s*$/, '')
      .trim();
    if (key === 'fill') out.fill = raw;
    else if (key === 'color') out.color = raw;
  }
  return out;
}

type Rgb = readonly [number, number, number];

const HEX_RE = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Longest color value worth parsing. The longest named color is 20
 * characters and a spelled-out `rgba(…)` is well under this, so anything
 * longer is not a color this rule can judge, and skipping it bounds the work
 * done on a hostile line.
 */
const MAX_COLOR_LENGTH = 64;

/** One `rgb()` channel or alpha: a plain number, optionally a percentage. */
const NUMBER_TOKEN_RE = /^(?:\d+\.?\d*|\.\d+)%?$/;

/**
 * The arguments of `rgb(…)`/`rgba(…)`, comma- or space-separated with an
 * optional alpha after `,` or `/`, or `null` when the value is not that form.
 * A split rather than one regex: a pattern with adjacent optional-whitespace
 * groups backtracks polynomially on a long run of spaces.
 */
function rgbArguments(v: string): string[] | null {
  const open = v.startsWith('rgba(') ? 5 : v.startsWith('rgb(') ? 4 : 0;
  if (open === 0 || !v.endsWith(')')) return null;
  const tokens = v
    .slice(open, -1)
    .split(/[\s,/]+/)
    .filter((t) => t !== '');
  if (tokens.length < 3 || tokens.length > 4) return null;
  return tokens.every((t) => NUMBER_TOKEN_RE.test(t)) ? tokens : null;
}

function channel(token: string): number | null {
  const n = Number.parseFloat(token);
  if (!Number.isFinite(n)) return null;
  const v = token.endsWith('%') ? (n / 100) * 255 : n;
  return Math.min(255, Math.max(0, v));
}

function alpha(token: string | undefined): number {
  if (token === undefined) return 1;
  const n = Number.parseFloat(token);
  return token.endsWith('%') ? n / 100 : n;
}

/**
 * Parse a CSS color into opaque RGB, or `null` when it cannot be judged here:
 * an unrecognized form (`hsl()`, a theme variable, a typo), a keyword such as
 * `transparent` or `currentColor`, or any alpha below 1 — a translucent color
 * blends with whatever sits behind it, which the source does not say.
 */
export function parseColor(value: string): Rgb | null {
  const v = value.trim().toLowerCase();
  if (v.length > MAX_COLOR_LENGTH) return null;
  const hex = HEX_RE.exec(v);
  if (hex !== null) {
    let digits = hex[1];
    if (digits.length <= 4) {
      digits = [...digits].map((d) => d + d).join('');
    }
    if (digits.length === 8 && digits.slice(6) !== 'ff') return null;
    return [
      Number.parseInt(digits.slice(0, 2), 16),
      Number.parseInt(digits.slice(2, 4), 16),
      Number.parseInt(digits.slice(4, 6), 16),
    ];
  }
  const rgb = rgbArguments(v);
  if (rgb !== null) {
    if (alpha(rgb[3]) < 1) return null;
    const r = channel(rgb[0]);
    const g = channel(rgb[1]);
    const b = channel(rgb[2]);
    if (r === null || g === null || b === null) return null;
    return [r, g, b];
  }
  const named = NAMED_COLORS.get(v);
  if (named === undefined) return null;
  return [(named >> 16) & 0xff, (named >> 8) & 0xff, named & 0xff];
}

/** WCAG 2 relative luminance of an sRGB color. */
function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 2 contrast ratio between two opaque colors, from 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * A `classDef` or `style` that sets both `fill` and `color` with too little
 * contrast between them for the label to be read (WCAG 2 AA, 4.5:1).
 *
 * Only statements that set both are judged. When one is left to the theme the
 * pair depends on which theme renders the diagram, and the source does not
 * say. Colors this rule cannot parse, or that are translucent, are skipped
 * rather than guessed at.
 *
 * The finding is reported on the statement, once, however many nodes use the
 * class: that line is where the fix goes.
 */
export const lowContrastStyle: Rule = {
  id: 'low-contrast-style',
  appliesTo: (block: Block) => STYLED_TYPES.has(stripHeaderColon(block.type)),
  evaluate: ({ lines }) => {
    const findings: RuleFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      const match = STYLE_STATEMENT_RE.exec(lines[i]);
      if (match === null) continue;
      const [, keyword, target, value] = match;
      const { fill, color } = fillAndColor(value);
      if (fill === undefined || color === undefined) continue;
      const fillRgb = parseColor(fill);
      const colorRgb = parseColor(color);
      if (fillRgb === null || colorRgb === null) continue;
      const ratio = contrastRatio(fillRgb, colorRgb);
      if (ratio >= MIN_CONTRAST) continue;
      // Floor, so a ratio just under the bar never prints as the bar itself.
      const shown = (Math.floor(ratio * 100) / 100).toFixed(2);
      findings.push({
        message: `\`${keyword} ${target}\` sets text \`color:${color}\` on \`fill:${fill}\`, a contrast of ${shown}:1, below the ${MIN_CONTRAST}:1 WCAG AA minimum for normal text. Darken one or lighten the other.`,
        line: i + 1,
      });
    }
    return findings;
  },
};

/**
 * The CSS named colors (CSS Color Module Level 4), as `0xRRGGBB`.
 * `transparent` and `currentColor` are deliberately absent: neither is an
 * opaque color this rule can judge.
 */
const NAMED_COLORS = new Map<string, number>(
  Object.entries({
    aliceblue: 0xf0f8ff,
    antiquewhite: 0xfaebd7,
    aqua: 0x00ffff,
    aquamarine: 0x7fffd4,
    azure: 0xf0ffff,
    beige: 0xf5f5dc,
    bisque: 0xffe4c4,
    black: 0x000000,
    blanchedalmond: 0xffebcd,
    blue: 0x0000ff,
    blueviolet: 0x8a2be2,
    brown: 0xa52a2a,
    burlywood: 0xdeb887,
    cadetblue: 0x5f9ea0,
    chartreuse: 0x7fff00,
    chocolate: 0xd2691e,
    coral: 0xff7f50,
    cornflowerblue: 0x6495ed,
    cornsilk: 0xfff8dc,
    crimson: 0xdc143c,
    cyan: 0x00ffff,
    darkblue: 0x00008b,
    darkcyan: 0x008b8b,
    darkgoldenrod: 0xb8860b,
    darkgray: 0xa9a9a9,
    darkgreen: 0x006400,
    darkgrey: 0xa9a9a9,
    darkkhaki: 0xbdb76b,
    darkmagenta: 0x8b008b,
    darkolivegreen: 0x556b2f,
    darkorange: 0xff8c00,
    darkorchid: 0x9932cc,
    darkred: 0x8b0000,
    darksalmon: 0xe9967a,
    darkseagreen: 0x8fbc8f,
    darkslateblue: 0x483d8b,
    darkslategray: 0x2f4f4f,
    darkslategrey: 0x2f4f4f,
    darkturquoise: 0x00ced1,
    darkviolet: 0x9400d3,
    deeppink: 0xff1493,
    deepskyblue: 0x00bfff,
    dimgray: 0x696969,
    dimgrey: 0x696969,
    dodgerblue: 0x1e90ff,
    firebrick: 0xb22222,
    floralwhite: 0xfffaf0,
    forestgreen: 0x228b22,
    fuchsia: 0xff00ff,
    gainsboro: 0xdcdcdc,
    ghostwhite: 0xf8f8ff,
    gold: 0xffd700,
    goldenrod: 0xdaa520,
    gray: 0x808080,
    green: 0x008000,
    greenyellow: 0xadff2f,
    grey: 0x808080,
    honeydew: 0xf0fff0,
    hotpink: 0xff69b4,
    indianred: 0xcd5c5c,
    indigo: 0x4b0082,
    ivory: 0xfffff0,
    khaki: 0xf0e68c,
    lavender: 0xe6e6fa,
    lavenderblush: 0xfff0f5,
    lawngreen: 0x7cfc00,
    lemonchiffon: 0xfffacd,
    lightblue: 0xadd8e6,
    lightcoral: 0xf08080,
    lightcyan: 0xe0ffff,
    lightgoldenrodyellow: 0xfafad2,
    lightgray: 0xd3d3d3,
    lightgreen: 0x90ee90,
    lightgrey: 0xd3d3d3,
    lightpink: 0xffb6c1,
    lightsalmon: 0xffa07a,
    lightseagreen: 0x20b2aa,
    lightskyblue: 0x87cefa,
    lightslategray: 0x778899,
    lightslategrey: 0x778899,
    lightsteelblue: 0xb0c4de,
    lightyellow: 0xffffe0,
    lime: 0x00ff00,
    limegreen: 0x32cd32,
    linen: 0xfaf0e6,
    magenta: 0xff00ff,
    maroon: 0x800000,
    mediumaquamarine: 0x66cdaa,
    mediumblue: 0x0000cd,
    mediumorchid: 0xba55d3,
    mediumpurple: 0x9370db,
    mediumseagreen: 0x3cb371,
    mediumslateblue: 0x7b68ee,
    mediumspringgreen: 0x00fa9a,
    mediumturquoise: 0x48d1cc,
    mediumvioletred: 0xc71585,
    midnightblue: 0x191970,
    mintcream: 0xf5fffa,
    mistyrose: 0xffe4e1,
    moccasin: 0xffe4b5,
    navajowhite: 0xffdead,
    navy: 0x000080,
    oldlace: 0xfdf5e6,
    olive: 0x808000,
    olivedrab: 0x6b8e23,
    orange: 0xffa500,
    orangered: 0xff4500,
    orchid: 0xda70d6,
    palegoldenrod: 0xeee8aa,
    palegreen: 0x98fb98,
    paleturquoise: 0xafeeee,
    palevioletred: 0xdb7093,
    papayawhip: 0xffefd5,
    peachpuff: 0xffdab9,
    peru: 0xcd853f,
    pink: 0xffc0cb,
    plum: 0xdda0dd,
    powderblue: 0xb0e0e6,
    purple: 0x800080,
    rebeccapurple: 0x663399,
    red: 0xff0000,
    rosybrown: 0xbc8f8f,
    royalblue: 0x4169e1,
    saddlebrown: 0x8b4513,
    salmon: 0xfa8072,
    sandybrown: 0xf4a460,
    seagreen: 0x2e8b57,
    seashell: 0xfff5ee,
    sienna: 0xa0522d,
    silver: 0xc0c0c0,
    skyblue: 0x87ceeb,
    slateblue: 0x6a5acd,
    slategray: 0x708090,
    slategrey: 0x708090,
    snow: 0xfffafa,
    springgreen: 0x00ff7f,
    steelblue: 0x4682b4,
    tan: 0xd2b48c,
    teal: 0x008080,
    thistle: 0xd8bfd8,
    tomato: 0xff6347,
    turquoise: 0x40e0d0,
    violet: 0xee82ee,
    wheat: 0xf5deb3,
    white: 0xffffff,
    whitesmoke: 0xf5f5f5,
    yellow: 0xffff00,
    yellowgreen: 0x9acd32,
  }),
);

/**
 * Diagram types in which mermaid draws an `accDescr {` block that runs too
 * far without a word, probed on mermaid 12.4.1 and 13.0.0 alike. Every one
 * reads the lines up to a later block's `}` as description text. Where the
 * block is never closed, the flowchart family, sequence and state diagrams
 * draw nothing after it (`unclosed: true`), and the description is lost too;
 * every other type with `accDescr` rejects it, the ones listed with
 * `unclosed: false` among them. So does xychart, as a warning
 * (`XYCHART_UNCLOSED_DESCRIPTION`), so it is not checked.
 */
const ACC_DESCR_TYPES = new Map<string, { unclosed: boolean }>([
  ...[
    'flowchart',
    'flowchart-elk',
    'graph',
    'swimlane-beta',
    'agentflow',
    'agentflow-beta',
    'sequenceDiagram',
    'stateDiagram',
    'stateDiagram-v2',
  ].map((t): [string, { unclosed: boolean }] => [t, { unclosed: true }]),
  ...[
    'requirementDiagram',
    'radar-beta',
    'radar',
    'classDiagram',
    'classDiagram-v2',
    'erDiagram',
    'wardley-beta',
    'wardley',
    'zenuml',
    'C4Context',
    'C4Container',
    'C4Component',
    'C4Dynamic',
    'C4Deployment',
  ].map((t): [string, { unclosed: boolean }] => [t, { unclosed: false }]),
]);

const ACC_DESCR_BRACE_RE = /^\s*accDescr\s*\{/;
const ACC_DESCR_ALONE_RE = /^\s*accDescr\s*\r?$/;

/**
 * An `accDescr {` block that mermaid reads to the end of the diagram, or to
 * a `}` that closes another block. Its lexer takes everything up to the
 * first `}` as the description, so a missing `}` takes every later line, and
 * a block opened inside it (a line ending in `{`: a composite state, a
 * requirement, a class, an entity, a C4 boundary, flowchart shape data) gives the description its `}`, and the
 * lines in between with it.
 */
export const unclosedAccDescr: Rule = {
  id: 'unclosed-acc-descr',
  appliesTo: (block) => ACC_DESCR_TYPES.has(stripHeaderColon(block.type)),
  evaluate: ({ block, lines, fileLine }) => {
    const type = stripHeaderColon(block.type);
    const findings: RuleFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (raw.trimStart().startsWith('%%')) continue;
      let open: { line: number; col: number } | null = null;
      if (ACC_DESCR_BRACE_RE.test(raw)) {
        open = { line: i, col: raw.indexOf('{') + 1 };
      } else if (ACC_DESCR_ALONE_RE.test(raw)) {
        // `accDescr` with its `{` on the next non-blank line.
        let next = i + 1;
        while (next < lines.length && lines[next].trim() === '') next++;
        if (next < lines.length && lines[next].trimStart().startsWith('{')) {
          open = { line: next, col: lines[next].indexOf('{') + 1 };
        }
      }
      if (open === null) continue;

      // The first `}` after the `{`, and the first line inside that ends in
      // `{` before it.
      let close: number | null = null;
      let inner: number | null = null;
      for (let n = open.line; n < lines.length; n++) {
        const text = n === open.line ? lines[n].slice(open.col) : lines[n];
        const brace = text.indexOf('}');
        if (brace !== -1) {
          close = n;
          // `curve b{1, 2}`: the `}` closes a `{` of its own line.
          if (n > open.line && text.lastIndexOf('{', brace) !== -1) inner ??= n;
          break;
        }
        if (n > open.line && /\{\s*\r?$/.test(text)) inner ??= n;
      }
      if (close === null) {
        if (ACC_DESCR_TYPES.get(type)?.unclosed) {
          findings.push({
            message:
              'this `accDescr {` is never closed, so mermaid draws nothing after it: every line below is dropped, and the description too. Close the description with `}`.',
            line: i + 1,
          });
        }
        break;
      }
      if (inner !== null) {
        findings.push({
          message: `this \`accDescr {\` is closed by the \`}\` on line ${fileLine(close + 1)}, which was meant to close ${inner === close ? 'a `{` on that line' : `the \`{\` on line ${fileLine(inner + 1)}`}: mermaid reads everything up to it as description text and does not draw it. Close the description with \`}\` before line ${fileLine(inner + 1)}.`,
          line: i + 1,
        });
      }
      i = close;
    }
    return findings;
  },
};
