import { describe, expect, it } from 'vitest';
import { panelTokens } from '../src/style-guide/panel-tokens';

const flat = (css: string) => css.replace(/\s+/g, ' ').trim();

describe('panelTokens', () => {
  it('sets the :root tokens on every panel, and a theme on its own', () => {
    expect(
      flat(
        panelTokens(`
          :root { --a: 1; --b: var(--a); }
          :root[data-theme="light"] { --a: 2; }
          :root[data-theme='dark'] { --a: 3; }
        `),
      ),
    ).toBe(
      '.sg-panel { --a: 1; --b: var(--a); } .sg-panel[data-theme="light"] { --a: 2; } .sg-panel[data-theme="dark"] { --a: 3; }',
    );
  });

  it('keeps layers and media queries, which decide what wins', () => {
    expect(
      flat(
        panelTokens(
          '@layer base { :root, ::backdrop { --a: 1; } @media (min-width: 50em) { :root { --a: 2; } } }',
          ':root { --a: 3; }',
        ),
      ),
    ).toBe(
      '@layer base { .sg-panel { --a: 1; } @media (min-width: 50em) { .sg-panel { --a: 2; } } } .sg-panel { --a: 3; }',
    );
  });

  it('unsets a token that only one theme has, so none is inherited', () => {
    expect(
      flat(
        panelTokens(`
          :root { --a: 1; }
          :root[data-theme='light'] { --a: 2; --b: 3; }
        `),
      ),
    ).toBe(
      '.sg-panel { --a: 1; } .sg-panel { --b: initial; } .sg-panel[data-theme="light"] { --a: 2; --b: 3; }',
    );
  });

  it('counts a token as shared when another stylesheet has the rest', () => {
    expect(
      flat(
        panelTokens(
          '@layer base { :root { --a: 1; } }',
          ':root[data-theme="light"] { --a: 2; }',
        ),
      ),
    ).toBe(
      '@layer base { .sg-panel { --a: 1; } } .sg-panel[data-theme="light"] { --a: 2; }',
    );
  });

  it('leaves out everything else', () => {
    expect(
      panelTokens(`
        /* A comment. */
        @layer a, b;
        @keyframes spin { to { rotate: 1turn; } }
        @media print { a { color: red; } }
        :root { color-scheme: dark; }
        :root[data-has-sidebar] { --a: 1; }
        :root[data-theme="light"] .card { --a: 1; }
        a { --a: 1; }
      `),
    ).toBe('');
  });
});
