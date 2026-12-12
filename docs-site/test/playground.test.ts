import { describe, expect, it } from 'vitest';
import { buildPlaygroundExamples } from '../src/playground/examples';
import {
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
  });
});
