import { describe, expect, it } from 'vitest';
import { computeFix } from '../src/fix.js';

const TILDE = '# Doc\n\n~~~mermaid\nflowchart LR\n  A -> B\n~~~\n';
const TILDE_FIXED = '# Doc\n\n~~~mermaid\nflowchart LR\n  A --> B\n~~~\n';
const BACKTICK = '```mermaid\nflowchart LR\n  C -> D\n```\n';

describe('computeFix', () => {
  it('fixes a tilde-fenced diagram under the default fences', async () => {
    expect(await computeFix('a.md', TILDE)).toBe(TILDE_FIXED);
    expect(await computeFix('a.md', TILDE, {})).toBe(TILDE_FIXED);
  });

  it('leaves a tilde block alone when the config allows only backtick', async () => {
    expect(
      await computeFix('a.md', TILDE, { fences: ['backtick'] }),
    ).toBeNull();
    // ...while still fixing the backtick blocks it does allow.
    expect(
      await computeFix('a.md', `${TILDE}\n${BACKTICK}`, {
        fences: ['backtick'],
      }),
    ).toBe(`${TILDE}\n${BACKTICK.replace('C -> D', 'C --> D')}`);
  });

  it('leaves a backtick block alone when the config allows only tilde', async () => {
    expect(
      await computeFix('a.md', BACKTICK, { fences: ['tilde'] }),
    ).toBeNull();
  });

  it('returns null when nothing changes', async () => {
    expect(await computeFix('a.md', TILDE_FIXED)).toBeNull();
    expect(await computeFix('a.md', '# no diagrams\n')).toBeNull();
  });

  it('fixes a .mmd file as one diagram whatever the fences', async () => {
    expect(
      await computeFix('d.mmd', 'flowchart LR\n  A -> B\n', {
        fences: ['backtick'],
      }),
    ).toBe('flowchart LR\n  A --> B\n');
  });

  it("leaves a rule-backed fix alone where the config's rules turn it off", async () => {
    const md =
      '```mermaid\n%%{INIT: {"theme":"forest"}}%%\nflowchart LR\n  A --> B\n```\n';
    expect(await computeFix('a.md', md)).toBe(md.replace('INIT', 'init'));
    expect(
      await computeFix('a.md', md, {
        rules: { 'keyword-case-ignored': 'off' },
      }),
    ).toBeNull();
    expect(await computeFix('a.md', md, { semantic: false })).toBeNull();
  });
});
