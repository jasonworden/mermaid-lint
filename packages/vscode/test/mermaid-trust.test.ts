import { describe, expect, it } from 'vitest';
import { resolveWorkspaceMermaid } from '../src/mermaid-trust.js';

describe('resolveWorkspaceMermaid', () => {
  it('ignores "project" in an untrusted workspace, with a warning', () => {
    expect(
      resolveWorkspaceMermaid('project', '/repo', false, '12.4.1'),
    ).toEqual({
      source: { from: 'bundled' },
      warning:
        'mermaid-lint: this workspace isn\'t trusted, so "mermaid": "project" is ignored and the bundled mermaid 12.4.1 is used.',
    });
  });

  it('uses the project mermaid from the config directory when trusted', () => {
    expect(resolveWorkspaceMermaid('project', '/repo', true, '12.4.1')).toEqual(
      { source: { from: 'project', baseDir: '/repo' } },
    );
  });

  it('uses the bundled mermaid when the setting is unset', () => {
    expect(
      resolveWorkspaceMermaid(undefined, '/repo', false, '12.4.1'),
    ).toEqual({ source: { from: 'bundled' } });
    expect(
      resolveWorkspaceMermaid(undefined, undefined, true, '12.4.1'),
    ).toEqual({ source: { from: 'bundled' } });
  });

  it('uses the bundled mermaid for "bundled", trusted or not', () => {
    expect(
      resolveWorkspaceMermaid('bundled', '/repo', false, '12.4.1'),
    ).toEqual({ source: { from: 'bundled' } });
  });
});
