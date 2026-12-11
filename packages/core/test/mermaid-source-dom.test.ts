import { describe, expect, it, vi } from 'vitest';
import { loadMermaid } from '../src/mermaid-source.js';
import { makeMermaidProject } from './helpers/mermaid-project.js';

// Its own file, so the DOM bootstrap has not run yet when the test starts.
const counter = vi.hoisted(() => ({ doms: 0 }));
vi.mock('jsdom', async (importOriginal) => {
  const real = await importOriginal<typeof import('jsdom')>();
  class CountingJSDOM extends real.JSDOM {
    constructor(...args: ConstructorParameters<typeof real.JSDOM>) {
      super(...args);
      counter.doms++;
    }
  }
  return { ...real, JSDOM: CountingJSDOM };
});

describe('loadMermaid DOM bootstrap', () => {
  it('shares one jsdom between concurrent first loads', async () => {
    expect(globalThis.window).toBeUndefined();
    const [a, b] = await Promise.all([
      makeMermaidProject({ version: '12.9.0' }),
      makeMermaidProject({ version: '12.9.0' }),
    ]);
    await Promise.all([
      loadMermaid({ from: 'project', baseDir: a }),
      loadMermaid({ from: 'project', baseDir: b }),
    ]);
    expect(counter.doms).toBe(1);
  });
});
