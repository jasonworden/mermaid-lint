import { describe, expect, it } from 'vitest';
import { buildPlaygroundExamples } from '../src/playground/examples';
import {
  MAX_STATE_BYTES,
  type PlaygroundState,
  decodeState,
  encodeState,
} from '../src/playground/share';

describe('playground share links', () => {
  const state: PlaygroundState = {
    mode: 'md',
    text: '# Title\n\n```mermaid\nflowchart LR\n  A --> B["é 🙂 </script>"]\n```\n',
    config: '{ "strict": true }',
  };

  it('restores the state a link was made from', async () => {
    const hash = await encodeState(state);
    expect(hash).toMatch(/^s1=[A-Za-z0-9_-]+$/);
    expect(await decodeState(`#${hash}`)).toEqual(state);
  });

  it('survives a long document', async () => {
    const long = { ...state, text: 'flowchart LR\n  A --> B\n'.repeat(5000) };
    expect(await decodeState(await encodeState(long))).toEqual(long);
  });

  it('handles text that barely compresses', async () => {
    // Random text compresses to hundreds of kilobytes, which once overflowed
    // the stack when turned into base64 in one call.
    let text = '';
    let seed = 1;
    while (text.length < 400_000) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      text += seed.toString(36);
    }
    const big = { ...state, text };
    expect(await decodeState(await encodeState(big))).toEqual(big);
  });

  it('refuses a link that inflates past the limit', async () => {
    // Highly repetitive text: a small hash for a very large document.
    const bomb = { ...state, text: 'A'.repeat(MAX_STATE_BYTES + 1) };
    const hash = await encodeState(bomb);
    expect(hash.length).toBeLessThan(20_000);
    expect(await decodeState(hash)).toBeNull();
  });

  it('tells an unreadable link from no link', async () => {
    expect(await decodeState('')).toBeUndefined();
    expect(await decodeState('#some-heading')).toBeUndefined();
    expect(await decodeState('#s1=not-deflate')).toBeNull();
    expect(await decodeState('#s9=AAAA')).toBeNull();
  });
});

describe('playground examples', () => {
  it('builds, each one checked against core', async () => {
    // buildPlaygroundExamples throws when an example no longer shows what its
    // group says: a lint example with no finding, a format example already
    // formatted.
    const examples = await buildPlaygroundExamples();
    const ids = examples.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const group of ['Syntax errors', 'Formatting']) {
      expect(examples.some((e) => e.group === group)).toBe(true);
    }
    // It checks the filesystem, which a browser tab does not have.
    expect(ids).not.toContain('rule-click-target-not-found');
    // They run on mermaid 12 alone, and the playground runs mermaid 13.
    for (const ruleId of [
      'c4-undefined-relationship-endpoint',
      'sankey-self-loop',
      'xychart-no-series',
    ]) {
      expect(ids).not.toContain(`rule-${ruleId}`);
    }
    expect(ids).toContain('rule-no-self-loop');
    // Off by default on mermaid 13, so its example turns it on.
    const frontmatter = examples.find(
      (e) => e.id === 'rule-frontmatter-must-be-first',
    );
    expect(JSON.parse(frontmatter?.config ?? '{}')).toEqual({
      rules: { 'frontmatter-must-be-first': 'warn' },
    });
  });
});
