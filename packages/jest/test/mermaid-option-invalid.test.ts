import { expect, test } from '@jest/globals';
import { defineMermaidTests } from '../index.js';

// An unknown `mermaid` value throws when the tests are defined, rather than
// quietly validating with the bundled copy while the user believes their
// project's mermaid decided.
test('defineMermaidTests rejects an unknown mermaid value', () => {
  expect(() =>
    defineMermaidTests({ paths: [], mermaid: 'Project' as never }),
  ).toThrow(
    '@mermaid-lint/jest: mermaid must be "bundled" or "project", got: "Project"',
  );
});
