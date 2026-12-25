// Holds the brand files to scripts/brand.mjs, and the build to the mark and
// the docs site it copies colours from.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GROUNDS, MARK, badgeLogo, files } from './brand.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path));
// A Windows checkout may have turned LF into CRLF.
const text = (path) => read(path).toString().replace(/\r\n/g, '\n');

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (buffer) => [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];

describe('brand files', () => {
  const built = files();
  const svgs = Object.keys(built).filter((path) => path.endsWith('.svg'));

  it('are what scripts/brand.mjs writes (run it after changing the mark)', () => {
    for (const path of svgs) expect(text(path), path).toBe(built[path]);
  });

  it('need no font and draw only paths, shapes and the mark', () => {
    for (const path of svgs) {
      expect(text(path), path).not.toMatch(/<text|font-family|<image|<style/);
      expect(text(path), path).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it('are the sizes their names and uses call for', () => {
    expect(pngSize(read('brand/mark-512.png'))).toEqual([512, 512]);
    expect(pngSize(read('docs-site/public/og-card.png'))).toEqual([1200, 630]);
  });
});

describe('brand colours', () => {
  it("are the mark's own", () => {
    const used = new Set(
      text('packages/core/assets/favicon.svg').match(/#[0-9a-f]{6}/g),
    );
    expect(used).toEqual(new Set(Object.values(MARK)));
  });

  it('give "lint" the docs site\'s text accent and the hyphen its edge colour', () => {
    const css = text('docs-site/src/styles/site.css');
    const accentHigh = (block) =>
      block.match(/--sl-color-accent-high: (#[0-9a-f]{6})/)[1];
    const [dark, light] = css.split(':root[data-theme="light"]');
    expect(GROUNDS.dark.accent).toBe(accentHigh(dark));
    expect(GROUNDS.light.accent).toBe(accentHigh(light));
    expect(text('docs-site/src/components/SiteTitle.astro')).toContain(
      `background: ${MARK.amber};`,
    );
  });
});

describe('the mermaid-lint badge', () => {
  it('carries the mark as its logo (run node scripts/brand.mjs and paste the value it prints)', () => {
    const logo = `logo=${encodeURIComponent(badgeLogo())})`;
    for (const path of ['README.md', 'docs/ci-and-precommit.md']) {
      expect(text(path), path).toContain(logo);
    }
  });
});
