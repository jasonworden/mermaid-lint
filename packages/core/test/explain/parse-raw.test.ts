import { describe, expect, it } from 'vitest';
import { parseRawError } from '../../src/explain/parse-raw.js';

describe('parseRawError', () => {
  it('reads a jison parse error', () => {
    const raw = [
      'Parse error on line 2:',
      '...ce->>Bob hello there',
      '-----------------------^',
      "Expecting 'TXT', got 'NEWLINE'",
    ].join('\n');
    expect(parseRawError(raw)).toEqual({
      family: 'jison-parse',
      expected: ['TXT'],
      got: 'NEWLINE',
    });
  });

  it('keeps a comma token out of the expected-list split', () => {
    const raw =
      "Parse error on line 3:\nx\n^\nExpecting ',', 'TXT', got 'NEWLINE'";
    expect(parseRawError(raw).expected).toEqual([',', 'TXT']);
  });

  it('reads a comma as the got token', () => {
    const raw = "Parse error on line 2:\nx\n^\nExpecting 'TXT', got ','";
    expect(parseRawError(raw).got).toBe(',');
  });

  it('reads a jison lexical error', () => {
    const raw =
      'Lexical error on line 1. Unrecognized text.\nflowchart ZZZZ\n---------^';
    expect(parseRawError(raw)).toEqual({
      family: 'jison-lexical',
      expected: [],
      got: undefined,
    });
  });

  it('reads a Langium single-token error', () => {
    const raw =
      "Parsing failed:  Parse error on line 2, column 10: Expecting token of type ':' but found `386`.";
    expect(parseRawError(raw)).toEqual({
      family: 'langium',
      expected: [':'],
      got: '386',
    });
  });

  it('reads a Langium token-sequence error', () => {
    const raw = [
      'Parsing failed:  Parse error on line 3, column 11: Expecting: one of these possible Token sequences:',
      '  1. [NUMBER]',
      '  2. [NEWLINE, NUMBER]',
      '  5. [ID]',
      "but found: '{'",
    ].join('\n');
    const parsed = parseRawError(raw);
    expect(parsed.family).toBe('langium');
    expect(parsed.expected).toEqual(['NUMBER', 'NEWLINE', 'ID']);
    expect(parsed.got).toBe('{');
  });

  it('flags the whole-body echo', () => {
    const raw =
      'No diagram type detected matching given configuration for text: flowchat LR\n  A --> B';
    expect(parseRawError(raw).family).toBe('no-diagram-type');
  });

  it('treats a module-thrown error as its own family', () => {
    const raw =
      'There can be only one root. No parent could be found for ("root2")';
    expect(parseRawError(raw)).toEqual({
      family: 'module',
      expected: [],
      got: undefined,
    });
  });

  // usecase-beta (mermaid 12) parses with Chevrotain directly. Raws verbatim
  // from a probe against the bundled mermaid.
  describe('usecase-beta (Chevrotain)', () => {
    it('reads the single-token form', () => {
      const raw =
        "Error parsing usecase diagram: Expecting token of type --> END <-- but found --> '}' <-- at line 4, column 3 [45,46)";
      expect(parseRawError(raw)).toEqual({
        family: 'chevrotain',
        expected: ['END'],
        got: '}',
      });
    });

    it('keeps only the first token of each alternative in the sequence form', () => {
      const raw =
        "Error parsing usecase diagram: Expecting: one of these possible Token sequences:\n  1. [CLASS]\n  2. [IDENTIFIER, METADATA_START, NEWLINE]\n  3. [IDENTIFIER, METADATA_START, IDENTIFIER]\n  4. [PLAIN_STRING, METADATA_START, NEWLINE]\nbut found: 'x' at line 3, column 3 [30,31)";
      expect(parseRawError(raw)).toEqual({
        family: 'chevrotain',
        expected: ['CLASS', 'IDENTIFIER', 'PLAIN_STRING'],
        got: 'x',
      });
    });

    it('names a line break and the end of input as tokens', () => {
      const newline =
        "Error parsing usecase diagram: Expecting token of type --> RPAREN <-- but found --> '\n' <-- at line 2, column 18 [30,31)";
      expect(parseRawError(newline).got).toBe('NEWLINE');
      const eof =
        "Error parsing usecase diagram: Expecting token of type --> END <-- but found --> '' <-- at line 3, column 1 [43,43)";
      expect(parseRawError(eof).got).toBe('EOF');
    });

    it('reads redundant input as an expected end of input', () => {
      const raw =
        'Error parsing usecase diagram: Redundant input, expecting EOF but found: @ at line 3, column 3 [25,26)';
      expect(parseRawError(raw)).toEqual({
        family: 'chevrotain',
        expected: ['EOF'],
        got: '@',
      });
    });

    it('reads a lexer error as an unexpected character', () => {
      const raw =
        'Error lexing usecase diagram: unexpected character: ->"<- at offset: 33, skipped 1 characters. at line 3, column 11 [33,34)';
      expect(parseRawError(raw)).toEqual({
        family: 'chevrotain',
        expected: [],
        got: '"',
      });
    });

    it('leaves an unrecognized Chevrotain message to the module family', () => {
      const raw =
        "Error parsing usecase diagram: Expecting: expecting at least one iteration which starts with one of these possible Token sequences::\n  <[IDENTIFIER]>\nbut found: 'x' at line 2, column 3 [1,2)";
      expect(parseRawError(raw).family).toBe('module');
    });

    it('leaves the post-parse checks, which carry no prefix, to the module family', () => {
      const raw =
        "ID 'User' has conflicting labels at line 3, column 9 [39,43); previous declaration at line 2, column 9 [21,25)";
      expect(parseRawError(raw).family).toBe('module');
    });
  });
});
