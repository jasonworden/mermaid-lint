import { describe, expect, it } from 'vitest';
import { RULE_DEFAULTS, type ResolvedRules } from '../../src/rules.js';
import { block, only, onlyOn } from './helpers.js';

const dupes = (body: string, type: string) =>
  onlyOn(block(body, type), 'railroad-duplicate-rule');

describe('railroad-duplicate-rule', () => {
  it.each([
    ['railroad-ebnf-beta', 'expr = term ;\n  term = "x" ;\n  expr = "y" ;'],
    [
      'railroad-ebnf-beta',
      'expr ::= term ;\n  term ::= "x" ;\n  expr ::= "y" ;',
    ],
    ['railroad-abnf-beta', 'expr = term ;\n  term = "x" ;\n  expr = "y" ;'],
    ['railroad-peg-beta', 'expr <- term ;\n  term <- "x" ;\n  expr <- "y" ;'],
    [
      'railroad-beta',
      'expr = nonterminal("term") ;\n  term = terminal("x") ;\n  expr = terminal("y") ;',
    ],
  ])('flags a second definition in %s', (type, rules) => {
    const warnings = dupes(`${type}\n  ${rules}`, type);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(4);
    expect(warnings[0].message).toBe(
      'railroad rule `expr` is defined more than once (first on line 2); mermaid draws each definition as a separate diagram instead of merging them.',
    );
  });

  it('keeps every rule from mermaid’s own examples clean', () => {
    const body =
      'railroad-ebnf-beta\n  title "Arithmetic Expression Grammar"\n  expression = term ( ( "+" | "-" ) term )* ;\n  term = factor ( ( "*" | "/" ) factor )* ;\n  factor = number | "(" expression ")" ;\n  number = digit+ ;\n  digit = "0" | "1" | "2" ;';
    expect(dupes(body, 'railroad-ebnf-beta')).toEqual([]);
  });

  it('tells names apart by case, as mermaid does', () => {
    expect(
      dupes(
        'railroad-ebnf-beta\n  Expr = "x" ;\n  expr = "y" ;',
        'railroad-ebnf-beta',
      ),
    ).toEqual([]);
  });

  it('reads a rule that spans lines, and two rules on one line', () => {
    const warnings = dupes(
      'railroad-ebnf-beta\n  a =\n    "x"\n  | "y" ; b = "z" ;\n  b = "w" ; a = "v" ;',
      'railroad-ebnf-beta',
    );
    expect(warnings.map((w) => [w.line, w.message.split('`')[1]])).toEqual([
      [5, 'b'],
      [5, 'a'],
    ]);
  });

  it('does not end a rule at a `;` inside a string', () => {
    expect(
      dupes(
        'railroad-beta\n  a = sequence(terminal(";"), terminal(\'a = b ;\')) ;\n  b = terminal("x") ;',
        'railroad-beta',
      ),
    ).toEqual([]);
  });

  it('skips EBNF and PEG comments, including ones that look like rules', () => {
    expect(
      dupes(
        'railroad-ebnf-beta\n  (* a = "z" ;\n     a = "q" ; *)\n  a = "x" ;',
        'railroad-ebnf-beta',
      ),
    ).toEqual([]);
    expect(
      dupes(
        'railroad-peg-beta\n  # A <- "z" ;\n  A <- "x" ; # A <- "q" ;',
        'railroad-peg-beta',
      ),
    ).toEqual([]);
  });

  it('skips title and accessibility statements', () => {
    expect(
      dupes(
        'railroad-ebnf-beta\n  title a = b ;\n  accTitle: a = b ;\n  accDescr: a = b ;\n  accDescr {\n    a = b ;\n  }\n  a = "x" ;',
        'railroad-ebnf-beta',
      ),
    ).toEqual([]);
  });

  it('cites the file line past frontmatter and comments', () => {
    const warnings = dupes(
      '---\ntitle: T\n---\nrailroad-ebnf-beta\n  %% a = "c" ;\n  a = "x" ;\n  a = "y" ;',
      'railroad-ebnf-beta',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].line).toBe(7);
    expect(warnings[0].message).toContain('first on line 6');
  });

  it('does not run on other diagram types', () => {
    expect(dupes('flowchart LR\n  a = b ;\n  a = c ;', 'flowchart')).toEqual(
      [],
    );
  });

  it('respects suppression and rule-off configuration', () => {
    const body =
      'railroad-ebnf-beta\n  a = "x" ;\n  %% mermaid-lint-disable-next-line railroad-duplicate-rule: kept on purpose\n  a = "y" ;';
    expect(dupes(body, 'railroad-ebnf-beta')).toEqual([]);
    const rules: ResolvedRules = {
      ...RULE_DEFAULTS,
      'railroad-duplicate-rule': 'off',
    };
    expect(
      only(
        block(
          'railroad-ebnf-beta\n  a = "x" ;\n  a = "y" ;',
          'railroad-ebnf-beta',
        ),
        'railroad-duplicate-rule',
        rules,
      ),
    ).toEqual([]);
  });
});
