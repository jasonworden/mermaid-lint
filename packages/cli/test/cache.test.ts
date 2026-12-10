import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type CachedFile,
  LintCache,
  cacheKey,
  canonicalJson,
  hashContent,
} from '../src/cache.js';

const RESULT: CachedFile = {
  blocks: [
    {
      line: 2,
      col: 1,
      type: 'flowchart',
      diagnostics: [
        {
          line: 3,
          column: 5,
          message: 'something is wrong',
          raw: 'Parse error on line 3',
          suggestion: '  A --> B',
          fixable: true,
          ruleId: 'mermaid',
          severity: 'error',
        },
      ],
      lines: 4,
      suppressions: { total: 1, byRule: { 'no-self-loop': 1 } },
    },
  ],
  document: [
    {
      line: 1,
      column: 1,
      message: 'suppression directive suppressed nothing',
      ruleId: 'suppression-unused',
      severity: 'warning',
    },
  ],
  fileSuppressions: { total: 1, byRule: { 'duplicate-ids': 1 } },
};

function tmp(): string {
  return mkdtempSync(join(tmpdir(), 'mermaid-lint-cache-'));
}

describe('canonicalJson', () => {
  it('orders object keys so equal settings serialize equally', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: 0 }], c: 'z' } })).toBe(
      canonicalJson({ a: { c: 'z', d: [2, { x: 0, y: 1 }] }, b: 1 }),
    );
  });

  it('keeps array order significant', () => {
    expect(canonicalJson(['backtick', 'tilde'])).not.toBe(
      canonicalJson(['tilde', 'backtick']),
    );
  });
});

describe('cacheKey', () => {
  const base = {
    versions: {
      cli: '1.0.0',
      core: '1.0.0',
      mermaid: '12.4.1',
      merman: '0.12.2',
    },
    rules: { 'duplicate-ids': 'error' },
    fences: ['backtick', 'tilde'],
  };

  it('is stable for equal settings', () => {
    expect(cacheKey(base)).toBe(cacheKey(structuredClone(base)));
  });

  it('changes when any version changes', () => {
    for (const name of ['cli', 'core', 'mermaid', 'merman'] as const) {
      const changed = structuredClone(base);
      changed.versions[name] = '9.9.9';
      expect(cacheKey(changed)).not.toBe(cacheKey(base));
    }
  });

  it('changes when the rules change', () => {
    expect(cacheKey({ ...base, rules: { 'duplicate-ids': 'warn' } })).not.toBe(
      cacheKey(base),
    );
  });
});

describe('hashContent', () => {
  it('is a sha256 hex digest that tracks the content', () => {
    expect(hashContent('a')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashContent('a')).not.toBe(hashContent('b'));
  });
});

describe('LintCache', () => {
  it('starts empty when there is no cache file', () => {
    const dir = tmp();
    const cache = LintCache.load(join(dir, '.mermaidlintcache'), 'k');
    expect(cache.get(join(dir, 'a.md'), 'h')).toBeUndefined();
  });

  it('round-trips an entry through save and load', () => {
    const dir = tmp();
    const file = join(dir, 'a.md');
    writeFileSync(file, 'x');
    const location = join(dir, '.mermaidlintcache');
    const cache = LintCache.load(location, 'k');
    cache.set(file, 'h', RESULT);
    cache.save();

    const reloaded = LintCache.load(location, 'k');
    expect(reloaded.get(file, 'h')).toEqual(RESULT);
  });

  it('misses when the content hash differs', () => {
    const dir = tmp();
    const file = join(dir, 'a.md');
    writeFileSync(file, 'x');
    const location = join(dir, '.mermaidlintcache');
    const cache = LintCache.load(location, 'k');
    cache.set(file, 'h', RESULT);
    cache.save();
    expect(LintCache.load(location, 'k').get(file, 'other')).toBeUndefined();
  });

  it('discards every entry when the key differs', () => {
    const dir = tmp();
    const file = join(dir, 'a.md');
    writeFileSync(file, 'x');
    const location = join(dir, '.mermaidlintcache');
    const cache = LintCache.load(location, 'k');
    cache.set(file, 'h', RESULT);
    cache.save();
    expect(LintCache.load(location, 'other').get(file, 'h')).toBeUndefined();
  });

  it('stores paths relative to the cache file, with forward slashes', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'docs'));
    const file = join(dir, 'docs', 'a.md');
    writeFileSync(file, 'x');
    const location = join(dir, '.mermaidlintcache');
    const cache = LintCache.load(location, 'k');
    cache.set(file, 'h', RESULT);
    cache.save();
    const stored = JSON.parse(readFileSync(location, 'utf8'));
    expect(Object.keys(stored.files)).toEqual(['docs/a.md']);
  });

  it('keeps entries for files this run did not lint', () => {
    const dir = tmp();
    const a = join(dir, 'a.md');
    const b = join(dir, 'b.md');
    writeFileSync(a, 'x');
    writeFileSync(b, 'y');
    const location = join(dir, '.mermaidlintcache');
    const first = LintCache.load(location, 'k');
    first.set(a, 'ha', RESULT);
    first.set(b, 'hb', RESULT);
    first.save();

    const second = LintCache.load(location, 'k');
    second.set(a, 'ha2', RESULT);
    second.save();
    expect(LintCache.load(location, 'k').get(b, 'hb')).toEqual(RESULT);
  });

  it('drops entries for files that no longer exist', () => {
    const dir = tmp();
    const a = join(dir, 'a.md');
    writeFileSync(a, 'x');
    const location = join(dir, '.mermaidlintcache');
    const cache = LintCache.load(location, 'k');
    cache.set(a, 'h', RESULT);
    cache.save();

    rmSync(a);
    LintCache.load(location, 'k').save();
    const stored = JSON.parse(readFileSync(location, 'utf8'));
    expect(stored.files).toEqual({});
  });

  for (const [label, contents] of [
    ['not JSON', '{not json'],
    ['JSON of the wrong shape', '[1, 2, 3]'],
    ['an unknown schema', JSON.stringify({ schema: 999, key: 'k', files: {} })],
    [
      'a malformed entry',
      JSON.stringify({
        schema: 1,
        key: 'k',
        files: { 'a.md': { hash: 'h', blocks: [{ line: 'two' }] } },
      }),
    ],
  ] as const) {
    it(`ignores a cache file that is ${label}, and rewrites it`, () => {
      const dir = tmp();
      const file = join(dir, 'a.md');
      writeFileSync(file, 'x');
      const location = join(dir, '.mermaidlintcache');
      writeFileSync(location, contents);

      const cache = LintCache.load(location, 'k');
      expect(cache.get(file, 'h')).toBeUndefined();
      cache.set(file, 'h', RESULT);
      cache.save();
      expect(LintCache.load(location, 'k').get(file, 'h')).toEqual(RESULT);
    });
  }

  it('misses on a schema 1 cache, whose entries lack document findings', () => {
    const dir = tmp();
    const file = join(dir, 'a.md');
    writeFileSync(file, 'x');
    const location = join(dir, '.mermaidlintcache');
    writeFileSync(
      location,
      JSON.stringify({
        schema: 1,
        key: 'k',
        files: { 'a.md': { hash: 'h', blocks: RESULT.blocks } },
      }),
    );
    expect(LintCache.load(location, 'k').get(file, 'h')).toBeUndefined();
  });

  it('ignores an entry without the summary counts', () => {
    const dir = tmp();
    const file = join(dir, 'a.md');
    writeFileSync(file, 'x');
    const location = join(dir, '.mermaidlintcache');
    const cache = LintCache.load(location, 'k');
    cache.set(file, 'h', RESULT);
    cache.save();
    const data = JSON.parse(readFileSync(location, 'utf8'));
    data.files['a.md'].blocks[0].lines = undefined;
    writeFileSync(location, JSON.stringify(data));
    expect(LintCache.load(location, 'k').get(file, 'h')).toBeUndefined();
  });

  it('ignores a cache location it cannot read', () => {
    const dir = tmp();
    // A directory: reading it throws EISDIR.
    const location = join(dir, 'cache-dir');
    mkdirSync(location);
    expect(() => LintCache.load(location, 'k')).not.toThrow();
  });

  it('writes atomically, leaving no temporary file behind', () => {
    const dir = tmp();
    const file = join(dir, 'a.md');
    writeFileSync(file, 'x');
    const location = join(dir, '.mermaidlintcache');
    const cache = LintCache.load(location, 'k');
    cache.set(file, 'h', RESULT);
    cache.save();
    expect(readdirSync(dir).sort()).toEqual(['.mermaidlintcache', 'a.md']);
  });

  it('throws from save when the location cannot be written, and cleans up', () => {
    const dir = tmp();
    const location = join(dir, 'cache-dir');
    mkdirSync(location);
    writeFileSync(join(location, 'keep'), '');
    const cache = LintCache.load(location, 'k');
    expect(() => cache.save()).toThrow();
    expect(readdirSync(dir)).toEqual(['cache-dir']);
    expect(existsSync(join(location, 'keep'))).toBe(true);
  });
});
