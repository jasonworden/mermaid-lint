import { expect, test } from '@jest/globals';
import { defineMermaidTests } from '../index.js';

// A `render` that is not a boolean throws when the tests are defined, as
// a bad `mermaid` does, rather than linting without the check.
test('defineMermaidTests rejects a render value that is not a boolean', () => {
  expect(() =>
    defineMermaidTests({ paths: [], render: 'yes' as never }),
  ).toThrow('@mermaid-lint/jest: render must be true or false, got: "yes"');
});
