import { describe, expect, it } from 'vitest';
import { block } from './helpers.js';
import { only } from './helpers.js';

function vn(...body: string[]): Block {
  return block(['venn-beta', ...body].join('\n'), 'venn-beta');
}

describe('venn-non-positive-size rule', () => {
  it('flags a zero-sized set, whose set and intersections both vanish', () => {
    const b = vn('  set A: 0', '  set B: 10', '  union A, B');
    const findings = only(b, 'venn-non-positive-size');
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('warn');
    expect(findings[0].line).toBe(2);
    expect(findings[0].message).toContain('`A`');
    expect(findings[0].message).toContain('(0)');
  });

  it('leaves a negative size to mermaid, which warns about it itself', () => {
    // mermaid 13 reports `VENN_INVALID_SIZE` for a size below 0, and core
    // reports that as `mermaid/VENN_INVALID_SIZE`; it accepts a 0 silently.
    const b = vn('  set A: -5', '  set B: 10', '  union A, B: -0.5');
    expect(only(b, 'venn-non-positive-size')).toEqual([]);
  });

  it('reports every spelling of zero', () => {
    // Each probed on mermaid 13.0.0: none draws a warning.
    const zeros = ['0', '-0', '+0', '00', '0.0', '-0.0', '.0', '-.0'];
    const b = vn(...zeros.map((z, i) => `  set S${i}: ${z}`), '  set B: 10');
    expect(only(b, 'venn-non-positive-size').map((f) => f.line)).toEqual(
      zeros.map((_, i) => i + 2),
    );
  });

  it('flags a non-positive union size with the union wording', () => {
    const b = vn('  set A', '  set B', '  union A, B: -3', '  union B, A: 0');
    const findings = only(b, 'venn-non-positive-size');
    expect(findings).toHaveLength(1);
    expect(findings[0].line).toBe(5);
    expect(findings[0].message).toContain('union `B, A`');
    expect(findings[0].message).toContain(
      'draws the sets without this overlap',
    );
  });

  it('reads a size past a label, and with no space after the colon', () => {
    const b = vn('  set A["Label"]: 0', '  set B:0', '  set C: 1');
    expect(only(b, 'venn-non-positive-size').map((f) => f.line)).toEqual([
      2, 3,
    ]);
  });

  it('returns [] for positive and implicit sizes', () => {
    // A set with no `: value` is sized by `addSubsetData`'s own default, which
    // is always positive — silence here, not a default-valued finding.
    const b = vn('  set A', '  set B: +5', '  set C: .5', '  union A, B');
    expect(only(b, 'venn-non-positive-size')).toEqual([]);
  });
});

describe('venn-single-set rule', () => {
  it('flags a one-set diagram on its declaration', () => {
    const b = vn('  set A');
    const findings = only(b, 'venn-single-set');
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('warn');
    expect(findings[0].line).toBe(2);
    expect(findings[0].message).toContain('`A`');
  });

  it('counts distinct identifiers, so a repeat is still one set', () => {
    // mermaid's `VENN_DUPLICATE` answers for the repeat; this rule answers for
    // the diagram having nothing to intersect, which two `set A`s still do not.
    const b = vn('  set A', '  set A');
    expect(only(b, 'venn-single-set')).toHaveLength(1);
  });

  it('returns [] for two sets, and for a body declaring none', () => {
    expect(only(vn('  set A', '  set B'), 'venn-single-set')).toEqual([]);
    expect(only(vn('  title Empty'), 'venn-single-set')).toEqual([]);
  });
});

describe('venn-self-union rule', () => {
  it('flags an identifier repeated inside one union', () => {
    const b = vn('  set A', '  set B', '  union A, A');
    const findings = only(b, 'venn-self-union');
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe('warn');
    expect(findings[0].line).toBe(4);
    expect(findings[0].message).toContain('`A`');
  });

  it('flags a repeat among distinct identifiers, and normalizes quotes', () => {
    const b = vn('  set A', '  set B', '  union A, B, "A"');
    const findings = only(b, 'venn-self-union');
    expect(findings).toHaveLength(1);
    expect(findings[0].line).toBe(4);
    expect(findings[0].message).toContain('`A`');
  });

  it('returns [] for a union over distinct sets', () => {
    const b = vn(
      '  set A',
      '  set B',
      '  set C',
      '  union A, B',
      '  union A, B, C',
    );
    expect(only(b, 'venn-self-union')).toEqual([]);
  });
});

describe('venn statement scanning', () => {
  it('matches keywords case-insensitively, as the mermaid lexer does', () => {
    // Every rule in venn.jison carries the `i` flag, so `SET A` parses.
    const b = vn('  SET A', '  Set A', '  UNION A, A');
    // One distinct set, read in either case.
    expect(only(b, 'venn-single-set')).toHaveLength(1);
    expect(only(b, 'venn-self-union').map((f) => f.line)).toEqual([4]);
  });

  it('skips comments and blank lines', () => {
    // The comment's `set B` is no declaration, so `A` is the only set.
    const b = vn('  set A', '', '  %% set B');
    expect(only(b, 'venn-single-set')).toHaveLength(1);
  });

  it('reads a statement carrying a trailing comment', () => {
    const b = vn('  set A %% first', '  set B: 0 %% again');
    expect(only(b, 'venn-single-set')).toEqual([]);
    expect(only(b, 'venn-non-positive-size').map((f) => f.line)).toEqual([3]);
  });

  it('accepts identifiers containing dashes and underscores', () => {
    const b = vn('  set a-b', '  set c_d', '  union a-b, a-b');
    expect(only(b, 'venn-single-set')).toEqual([]);
    const [finding] = only(b, 'venn-self-union');
    expect(finding.line).toBe(4);
    expect(finding.message).toContain('`a-b`');
  });

  it('reads every statement on a line, since newlines do not terminate them', () => {
    // `document` is a list of `line`s and `line` is `statement | NEWLINE`, so
    // a newline is a line of its own rather than a terminator and one physical
    // line may carry several statements. Verified against mermaid 11.15.0:
    // `set A set B` renders two circles.
    expect(only(vn('  set A set B'), 'venn-single-set')).toEqual([]);
    // Both statements are on one line, so both findings cite that line.
    expect(
      only(vn('  set A: 0 set B: 0 set C'), 'venn-non-positive-size').map(
        (f) => f.line,
      ),
    ).toEqual([2, 2]);
  });

  it('does not scan past a keyword that swallows its line', () => {
    // `title` lexes as `title\s[^#\n;]+`, so it takes the rest of the line
    // with it: the `set B` here is title text, not a declaration. Reading one
    // would invent a second set and silence `venn-single-set`.
    const b = vn('  set A', '  title Comparing set B against set C');
    expect(only(b, 'venn-single-set')).toHaveLength(1);
  });

  it('ends a quoted label at the closing quote, not the first bracket', () => {
    // The lexer tries `["…"]` before `[…]` and its body is `[^"]*`, so a `]`
    // is legal inside a quoted label. Cutting at the first `]` would leave the
    // label's tail to be read as a size — mermaid renders this exactly as a
    // plain two-set diagram, with A labelled `]: -5`.
    expect(
      only(vn('  set A["]: -5"]', '  set B'), 'venn-non-positive-size'),
    ).toEqual([]);
    // …and the converse: a real size after such a label must still be read.
    expect(
      only(vn('  set A["x]y"]: 0', '  set B'), 'venn-non-positive-size').map(
        (f) => f.line,
      ),
    ).toEqual([2]);
    // A bare label cannot contain `]` at all, so it ends at the first one.
    expect(
      only(vn('  set A[a, b]: 0', '  set B'), 'venn-non-positive-size').map(
        (f) => f.line,
      ),
    ).toEqual([2]);
  });

  it('does not read a comment as a statement, but keeps one inside a label', () => {
    // A `%%` between statements opens a comment; a `%%` inside a label was
    // already consumed with it, the way the lexer takes `["50%% off"]` whole.
    expect(only(vn('  set A %% set B'), 'venn-single-set')).toHaveLength(1);
    expect(only(vn('  set A["50%% off"] set B'), 'venn-single-set')).toEqual(
      [],
    );
  });

  it('does not treat a keyword prefix as a statement', () => {
    // `settings` is one `IDENTIFIER` to the lexer, not `set` + `tings`; the
    // `\b` in the keyword pattern is what keeps it out.
    // Read as `set tings`, it would be a second set.
    const b = vn('  set A', '  text settings');
    expect(only(b, 'venn-single-set')).toHaveLength(1);
  });

  it('scans a pathological line in linear time', () => {
    // The scan is a left-to-right pass rather than one combined regex, which
    // would stack quantifiers over overlapping character sets and backtrack
    // super-linearly. A diagram body is user input and `checkSemantics` runs
    // ahead of any parse, so an unparseable body still reaches it. Shape
    // follows the magnitude test #143 established.
    //
    // The identifiers are *distinct* deliberately. A repeated one (`A, A, …`)
    // exercises neither hot path: `venn-self-union` reports at the second
    // identifier and stops, so a quadratic dedupe would pass this test — which
    // is exactly what an earlier `indexOf`-based one did, at 255ms for this
    // input. The clean union is the adversarial case for both.
    const long = `  union ${Array.from({ length: 20_000 }, (_, i) => `A${i}`).join(', ')}`;
    const started = performance.now();
    expect(only(vn(long), 'venn-self-union')).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
