import { describe, expect, it } from 'vitest';
import { ID_CHARS, ID_START_CHARS } from '../src/id-chars.js';

describe('ID_CHARS', () => {
  const idChar = new RegExp(`^[${ID_CHARS}]$`);
  const idStart = new RegExp(`^[${ID_START_CHARS}]$`);

  it('is \\w, plus every code unit outside ASCII that \\s does not match', () => {
    const wrong: string[] = [];
    for (let code = 0; code <= 0xffff; code++) {
      const ch = String.fromCharCode(code);
      const expected = code < 0x80 ? /^\w$/.test(ch) : !/^\s$/.test(ch);
      if (idChar.test(ch) !== expected) wrong.push(code.toString(16));
    }
    expect(wrong).toEqual([]);
  });

  it('takes a name in any script, and no blank', () => {
    for (const name of [
      '可见的世界A',
      'ノード',
      '노드',
      'узел',
      'café',
      'αβγ',
    ]) {
      expect(new RegExp(`^[${ID_CHARS}]+$`).test(name), name).toBe(true);
    }
    for (const blank of [' ', '\t', '\u00a0', '\u3000', '\ufeff']) {
      expect(idChar.test(blank), JSON.stringify(blank)).toBe(false);
    }
  });

  it('ID_START_CHARS differs from it only in the ASCII digits', () => {
    for (let code = 0; code <= 0xffff; code++) {
      const ch = String.fromCharCode(code);
      expect(idStart.test(ch), code.toString(16)).toBe(
        idChar.test(ch) && !/^[0-9]$/.test(ch),
      );
    }
  });
});
