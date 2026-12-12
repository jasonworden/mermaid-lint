/** The package the generated API reference documents. */
export const API_PACKAGE = '@mermaid-lint/core';

/** starlight-typedoc's folder for each kind of symbol → what to call one. */
const KINDS: Record<string, { kind: string; typeOnly: boolean }> = {
  classes: { kind: 'Class', typeOnly: false },
  functions: { kind: 'Function', typeOnly: false },
  interfaces: { kind: 'Interface', typeOnly: true },
  'type-aliases': { kind: 'Type alias', typeOnly: true },
  variables: { kind: 'Variable', typeOnly: false },
};

export interface ApiSymbol {
  package: string;
  /** "Type alias", "Function", … */
  kind: string;
  /** How to import the symbol, e.g. `import type { X } from '@mermaid-lint/core';`. */
  importLine: string;
}

/**
 * What a generated API reference page documents, from its content id
 * (`api/type-aliases/directivekind`) and title (`DirectiveKind`). Undefined
 * for any other page, including the API overview, whose title is the package.
 */
export function apiSymbol(id: string, title: string): ApiSymbol | undefined {
  const [root, folder, ...rest] = id.split('/');
  const found = folder === undefined ? undefined : KINDS[folder];
  if (root !== 'api' || !found || rest.length !== 1) return undefined;
  return {
    package: API_PACKAGE,
    kind: found.kind,
    importLine: `import ${found.typeOnly ? 'type ' : ''}{ ${title} } from '${API_PACKAGE}';`,
  };
}
