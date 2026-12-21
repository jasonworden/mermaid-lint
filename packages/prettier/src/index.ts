import { dirname, resolve } from 'node:path';
import {
  JavaScriptConfigError,
  type MermaidLintConfig,
  findConfig,
  formatBlockBody,
  formatText,
  validateConfig,
} from '@mermaid-lint/core';
import type {
  AstPath,
  Doc,
  Parser,
  ParserOptions,
  Plugin,
  Printer,
  SupportLanguage,
  SupportOptions,
} from 'prettier';
import { doc } from 'prettier';

const { hardline, literalline } = doc.builders;

/**
 * The tree the parser hands the printer: the whole text, since `fmt` lays
 * out lines rather than reprinting a parse tree, and what the printer needs
 * to lay it out the way `mermaid-lint fmt` would.
 */
interface MermaidRoot {
  type: 'mermaid-root';
  /** The diagram's source, as Prettier passed it to the parser. */
  text: string;
  /** One indentation level, from the project config's `fmt.indent`. */
  indent: number | 'tab' | undefined;
  /**
   * Whether the config's `fences` lets `fmt` format fenced blocks at all.
   * Only meaningful for a fence's body; see {@link parse}.
   */
  fenced: boolean;
  /** Whether the text is a code fence's body inside a Markdown file. */
  embedded: boolean;
  /**
   * Whether to print the text as Prettier prints a fence it has no formatter
   * for: the body of a fence that is not tagged `mermaid` (see
   * {@link parseFile}).
   */
  verbatim: boolean;
}

/** The plugin's own options, as Prettier passes them to the parser. */
interface PluginOptions {
  mermaidLintAllowJsConfig?: boolean;
}

/**
 * Find and check the mermaid-lint config for the file being formatted, as
 * the MCP server's `loadProjectConfig` does: the nearest one to the file,
 * else to the working directory, checked with core's `validateConfig`.
 *
 * @throws An `Error` whose message starts `mermaid-lint config error: ` when
 *   the config cannot be read, is JavaScript the plugin may not run, or holds
 *   invalid values. Prettier reports it as an error for that file, as
 *   `mermaid-lint fmt` exits 2: formatting with the defaults instead would
 *   disagree with the project's own `fmt --check`.
 */
async function loadConfig(
  filepath: string | undefined,
  allowJs: boolean,
): Promise<MermaidLintConfig> {
  // The file is only a place to start the search; it is never opened.
  const searchFrom =
    filepath === undefined ? undefined : dirname(resolve(filepath));
  const found = await findConfig(searchFrom, { javascript: allowJs }).catch(
    (err: unknown) => {
      if (err instanceof JavaScriptConfigError) {
        throw new Error(
          `mermaid-lint config error: ${err.path} is a JavaScript config, which the Prettier plugin does not run unless the mermaidLintAllowJsConfig option is set. Set it in your Prettier config if you trust this project, or use a JSON config.`,
        );
      }
      throw new Error(
        `mermaid-lint config error: ${err instanceof Error ? err.message : String(err)}`,
      );
    },
  );
  if (!found) return {};
  const problem = validateConfig(found.config);
  if (problem !== undefined) {
    throw new Error(`mermaid-lint config error: ${problem} (${found.path})`);
  }
  return found.config;
}

/**
 * Parse a diagram: look up the project config, and keep the text. Prettier
 * awaits an async parser, which is why the config is read here rather than
 * in the printer, which must be synchronous.
 */
async function parse(
  text: string,
  options: ParserOptions<MermaidRoot> & PluginOptions,
): Promise<MermaidRoot> {
  const config = await loadConfig(
    options.filepath,
    options.mermaidLintAllowJsConfig === true,
  );
  return {
    type: 'mermaid-root',
    text,
    indent: config.fmt?.indent,
    // `fences: []` turns off fmt's fenced formatting entirely. Prettier does
    // not tell an embedded parser which marker the fence used, so a config
    // naming only one marker cannot be followed here (see the README).
    fenced: config.fences === undefined || config.fences.length > 0,
    // Prettier's Markdown printer names itself as the parent parser when it
    // formats a fence's body with this plugin.
    embedded: options.parentParser !== undefined,
    verbatim: false,
  };
}

/**
 * Parse a `.mmd` file, or leave a fence's body alone.
 *
 * Prettier's Markdown printer matches a fence's info string against a
 * language's extensions as well as its name, so a ```` ```mmd ```` fence
 * reaches the language that owns `.mmd`. `mermaid-lint fmt` reads only
 * `mermaid` fences, and `mmd` is the tag for source shown as code, so that
 * fence's body is kept as written. It reads no config: nothing is laid out.
 */
async function parseFile(
  text: string,
  options: ParserOptions<MermaidRoot> & PluginOptions,
): Promise<MermaidRoot> {
  if (options.parentParser === undefined) return parse(text, options);
  return {
    type: 'mermaid-root',
    text,
    indent: undefined,
    fenced: false,
    embedded: true,
    verbatim: true,
  };
}

/**
 * Lay out the diagram with core's formatter, as `mermaid-lint fmt` would,
 * and print it line by line.
 *
 * A line break is normally a `hardline`, which takes the indentation of the
 * Markdown around the fence (a list item's, say) and trims trailing
 * whitespace from the line before it, so a blank line inside an indented
 * fence stays empty, as `fmt` leaves it. A line `fmt` kept trailing
 * whitespace on (a flowchart subgraph header's, which mermaid reads) is
 * followed by a `literalline` instead, which keeps it.
 *
 * A `verbatim` body takes a `hardline` at every break, which is how
 * Prettier's Markdown printer prints a fence with no formatter, so the fence
 * comes out as it does without this plugin.
 */
function print(path: AstPath<MermaidRoot>): Doc {
  const { text, indent, fenced, embedded, verbatim } = path.node;
  let out: string;
  if (embedded) {
    // A fence's body, without its fence or the fence's indentation: what
    // fmt hands formatBlockBody for a Markdown block. Prettier has already
    // made its line endings uniform.
    out = fenced ? formatBlockBody(text, { indent }) : text;
  } else {
    // A file of its own is one whole diagram, as fmt reads a `.mmd` file,
    // whatever its name: keep its final newline as fmt does.
    out = formatText(text, { path: 'diagram.mmd', indent });
  }
  const lines = out.split('\n');
  const parts: Doc[] = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const keepsTail = !verbatim && /[ \t]$/.test(lines[i - 1]);
    parts.push(keepsTail ? literalline : hardline, lines[i]);
  }
  return parts;
}

/**
 * Two languages, so the plugin can tell a fence's tag from a file's
 * extension. Prettier's Markdown printer picks a fence's formatter by
 * matching its info string against every plugin language's name, aliases
 * and extensions, and tells the parser nothing about which matched:
 *
 * - `mermaid` has the name and alias, and no extension: it is what routes a
 *   ```` ```mermaid ```` fence here, and its parser is the one to name in a
 *   Prettier `overrides` entry.
 * - `mermaid-file` has the `.mmd` and `.mermaid` extensions, which is how
 *   Prettier finds those files when it expands a directory. A ```` ```mmd ````
 *   fence matches it too, and {@link parseFile} leaves that fence alone.
 *
 * The order matters: a ```` ```mermaid ```` fence matches `mermaid` by name
 * and `mermaid-file` by its `.mermaid` extension, and Prettier takes the
 * first language that matches. `mermaid` must stay first, or every fence
 * would be left as written; the parity tests fail if it does not.
 *
 * The Markdown parser and printer stay Prettier's own.
 *
 * @public
 */
export const languages: SupportLanguage[] = [
  {
    name: 'mermaid',
    parsers: ['mermaid'],
    aliases: ['mermaid'],
    vscodeLanguageIds: ['mermaid'],
  },
  {
    name: 'mermaid-file',
    parsers: ['mermaid-file'],
    extensions: ['.mmd', '.mermaid'],
  },
];

const locations = {
  astFormat: 'mermaid',
  locStart: () => 0,
  locEnd: (node: MermaidRoot) => node.text.length,
};

/**
 * The parsers: both keep the text whole. `mermaid` reads the project's
 * mermaid-lint config; `mermaid-file` does too for a file, and leaves a
 * fence's body alone.
 *
 * @public
 */
export const parsers: Record<string, Parser<MermaidRoot>> = {
  mermaid: { parse, ...locations },
  'mermaid-file': { parse: parseFile, ...locations },
};

/**
 * The `mermaid` printer: core's `fmt` layout, whitespace only.
 *
 * @public
 */
export const printers: Record<string, Printer<MermaidRoot>> = {
  mermaid: { print },
};

/**
 * The plugin's options.
 *
 * @public
 */
export const options: SupportOptions = {
  mermaidLintAllowJsConfig: {
    type: 'boolean',
    category: 'mermaid-lint',
    default: false,
    description:
      'Let a JavaScript mermaid-lint config (.mermaidlintrc.js, mermaid-lint.config.mjs, ...) run to decide fmt.indent. Off by default: formatting a file should not run code from the project it is in.',
  },
};

const plugin: Plugin<MermaidRoot> = { languages, parsers, printers, options };

export default plugin;
