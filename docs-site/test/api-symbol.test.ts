import { describe, expect, it } from 'vitest';
import { apiSymbol } from '../src/api-symbol';

describe('apiSymbol', () => {
  it('names the package, the kind and the import for a generated reference page', () => {
    expect(apiSymbol('api/functions/lintdocument', 'lintDocument')).toEqual({
      package: '@mermaid-lint/core',
      kind: 'Function',
      importLine: "import { lintDocument } from '@mermaid-lint/core';",
    });
    expect(apiSymbol('api/variables/all_rule_ids', 'ALL_RULE_IDS')?.kind).toBe(
      'Variable',
    );
    expect(apiSymbol('api/classes/mermaidsourceerror', 'X')?.kind).toBe(
      'Class',
    );
  });

  it('imports a type with `import type`', () => {
    expect(
      apiSymbol('api/type-aliases/directivekind', 'DirectiveKind'),
    ).toEqual({
      package: '@mermaid-lint/core',
      kind: 'Type alias',
      importLine: "import type { DirectiveKind } from '@mermaid-lint/core';",
    });
    expect(apiSymbol('api/interfaces/block', 'Block')?.importLine).toBe(
      "import type { Block } from '@mermaid-lint/core';",
    );
  });

  it('is undefined for the API overview and every other page', () => {
    for (const id of [
      'api',
      'api/readme',
      'rules/duplicate-ids',
      'cli',
      'api/functions/a/b',
      'apiary/functions/x',
    ]) {
      expect(apiSymbol(id, 'x'), id).toBeUndefined();
    }
  });
});
