import { createRequire } from 'node:module';
import type { ConfigObject } from '@eslint/core';
import { type RuleId, defaultSeverityOn } from '@mermaid-lint/core';
import { mermaidLanguage } from './src/language.js';
import { rules } from './src/rules.js';
import { getHandle, preload } from './src/state.js';

// The same file from `index.ts` and from `dist/index.js`: the package's own
// name resolves to its root.
const { version } = createRequire(import.meta.url)(
  '@mermaid-lint/eslint-plugin/package.json',
) as { version: string };

const NAMESPACE = 'mermaid-lint';
const DIAGRAM_FILES = ['**/*.mmd', '**/*.mermaid'];
const MARKDOWN_FILES = ['**/*.md', '**/*.markdown'];

const plugin = {
  meta: {
    name: '@mermaid-lint/eslint-plugin',
    /**
     * The package's version, plus the project's mermaid as build metadata
     * once `preload()` has resolved (`0.78.1-beta.0+mermaid.13.0.0`).
     * `eslint --cache` hashes this, so a mermaid upgrade, which can change
     * verdicts, invalidates cached results as a plugin upgrade does.
     */
    get version(): string {
      const handle = getHandle();
      return handle ? `${version}+mermaid.${handle.version}` : version;
    },
  },
  languages: { mermaid: mermaidLanguage },
  rules,
  configs: {} as { recommended: ConfigObject[]; all: ConfigObject[] },
  preload,
};

/**
 * Two objects: one selects this plugin's language for diagram files, one
 * turns the rules on for those files and for Markdown. It sets no language
 * for Markdown, so a project's own `@eslint/markdown` setup stays its own.
 */
function config(
  name: string,
  severity: (id: string) => 'off' | 'warn' | 'error',
): ConfigObject[] {
  const plugins = { [NAMESPACE]: plugin };
  return [
    {
      name: `${NAMESPACE}/${name}/language`,
      files: DIAGRAM_FILES,
      plugins,
      language: `${NAMESPACE}/mermaid`,
    },
    {
      name: `${NAMESPACE}/${name}/rules`,
      files: [...DIAGRAM_FILES, ...MARKDOWN_FILES],
      plugins,
      rules: Object.fromEntries(
        Object.keys(rules).map((id) => [`${NAMESPACE}/${id}`, severity(id)]),
      ),
    },
  ];
}

/**
 * `syntax` as an error and each core rule at core's default severity on
 * mermaid 13, the only major the plugin runs.
 */
plugin.configs.recommended = config('recommended', (id) =>
  id === 'syntax' ? 'error' : defaultSeverityOn(id as RuleId, 13),
);
/** Every rule as an error, as `strict` turns every check on elsewhere. */
plugin.configs.all = config('all', () => 'error');

export default plugin;
