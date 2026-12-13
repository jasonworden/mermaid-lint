import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
});

describe('host', () => {
  it('throws rather than giving a verdict when no host is registered', async () => {
    vi.resetModules();
    const { host } = await import('../src/host.js');
    expect(() => host()).toThrow(/no host registered/);
  });

  it('skips click-target-not-found on a host with no filesystem', async () => {
    vi.resetModules();
    const { setHost } = await import('../src/host.js');
    setHost({
      validateWithMerman: async () => ({ valid: true, code_name: 'OK' }),
      loadMermaid: async () => {
        throw new Error('not needed');
      },
    });
    const { clickTargetNotFound } = await import(
      '../src/semantic/rules/general.js'
    );
    const lines = ['flowchart LR', '  A-->B', '  click A href "./missing.md"'];
    const findings = clickTargetNotFound.evaluate({
      block: { path: 'a.mmd', body: lines.join('\n') },
      lines,
    } as never);
    expect(findings).toEqual([]);
  });
});
