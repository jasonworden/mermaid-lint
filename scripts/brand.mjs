// Writes mermaid-lint's brand files from its mark,
// packages/core/assets/favicon.svg, which stays the one drawing of it: the
// wordmark and lockups in brand/, a 512px mark, and the docs site's share card.
// The guide is brand/README.md.
//
//   node scripts/brand.mjs
//
// All text is outlined Fredoka, so nothing that uses the files needs the font.
// scripts/brand.test.mjs checks that the committed files are what this writes.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import opentype from 'opentype.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

/** The mark's own colours, as favicon.svg draws them. For shapes, not text. */
export const MARK = {
  pink: '#e23d78',
  bristle: '#a81f55',
  amber: '#f08c00',
  teal: '#0e9f8e',
};

/**
 * The colours around the mark, per ground. `accent` is "lint" in the wordmark:
 * the docs site's text accent (docs-site/src/styles/site.css). The rest are
 * the merfolk-js family's greys, which the share card has always used.
 */
export const GROUNDS = {
  dark: {
    bg: '#14161f',
    ink: '#e8e9ee',
    muted: '#a3a8b5',
    line: '#2e3242',
    accent: '#8fd9bc',
    link: '#3fcfb8',
  },
  light: {
    bg: '#ffffff',
    ink: '#1f2430',
    muted: '#5b6270',
    line: '#e3e5ea',
    accent: '#b3405f',
    link: '#0b7a6e',
  },
};

const MARK_FILE = 'packages/core/assets/favicon.svg';
const TAGLINE = 'Stop shipping broken diagrams';
const round = (v) => Math.round(v * 100) / 100;

/** favicon.svg as a nested <svg> at (x, y), `size` pixels square. */
export function markAt(x, y, size) {
  const inner = readFileSync(join(ROOT, MARK_FILE), 'utf8')
    .replace(/^<svg[^>]*>\s*|\s*<\/svg>\s*$/g, '')
    .replace(/^\s*<!--.*-->\n/gm, '');
  return `<svg x="${round(x)}" y="${round(y)}" width="${round(size)}" height="${round(size)}" viewBox="0 0 64 64">\n${inner}\n</svg>`;
}

const fonts = new Map();
function font(weight) {
  if (!fonts.has(weight)) {
    const file = require.resolve(
      `@fontsource/fredoka/files/fredoka-latin-${weight}-normal.woff`,
    );
    const { buffer, byteOffset, byteLength } = readFileSync(file);
    fonts.set(
      weight,
      opentype.parse(buffer.slice(byteOffset, byteOffset + byteLength)),
    );
  }
  return fonts.get(weight);
}

/** Text as outlined path data, baseline at (x, y), and its advance width. */
export function outline(text, { x = 0, y = 0, size, weight = 600 }) {
  const f = font(weight);
  const missing = [...new Set(text)].filter(
    (ch) => f.charToGlyph(ch).index === 0,
  );
  if (missing.length > 0) {
    throw new Error(
      `Fredoka's Latin subset has no glyph for: ${missing.join(' ')}`,
    );
  }
  return {
    d: f.getPath(text, x, y, size).toPathData(2),
    width: f.getAdvanceWidth(text, size),
  };
}

/**
 * "mermaid-lint" set as the docs site's header sets it (SiteTitle.astro):
 * "mermaid" in ink, the hyphen as a short rounded amber bar, "lint" in the
 * accent. The bar's size and height above the baseline are the header's, in
 * ems. Returns markup with its baseline at (x, y), and the width.
 */
export function wordmark({ x = 0, y = 0, size, ground }) {
  const c = GROUNDS[ground];
  const first = outline('mermaid', { x, y, size });
  const bar = { width: 0.5 * size, height: 0.17 * size, margin: 0.09 * size };
  const barX = x + first.width + bar.margin;
  const barTop = y - (0.24 + 0.17) * size;
  const second = outline('lint', { x: barX + bar.width + bar.margin, y, size });
  const svg = [
    `<path d="${first.d}" fill="${c.ink}"/>`,
    `<rect x="${round(barX)}" y="${round(barTop)}" width="${round(bar.width)}" height="${round(bar.height)}" rx="${round(bar.height / 2)}" fill="${MARK.amber}"/>`,
    `<path d="${second.d}" fill="${c.accent}"/>`,
  ].join('\n');
  return {
    svg,
    width: first.width + 2 * bar.margin + bar.width + second.width,
  };
}

const head = (width, height, label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round(width)} ${round(height)}" width="${round(width)}" height="${round(height)}" role="img" aria-label="${label}">\n<title>${label}</title>`;

/** Fredoka's ascender and descender at `size`, for a tight box around the name. */
function vertical(size) {
  const f = font(600);
  return {
    ascent: (f.ascender / f.unitsPerEm) * size,
    descent: (-f.descender / f.unitsPerEm) * size,
  };
}

/** The name alone, on a transparent ground, coloured for `ground`. */
export function wordmarkFile(ground) {
  const size = 96;
  const { ascent, descent } = vertical(size);
  const set = wordmark({ y: ascent, size, ground });
  return `${head(set.width, ascent + descent, 'mermaid-lint')}\n${set.svg}\n</svg>\n`;
}

/** The mark and the name side by side, on a transparent ground. */
export function lockupFile(ground) {
  const size = 96; // the name's font size
  const markSize = 1.5 * size;
  const gap = 0.3 * size;
  const set = wordmark({ size, ground });
  // The name's x-height middle sits on the mark's middle.
  const xMiddle =
    (font(600).tables.os2.sxHeight / font(600).unitsPerEm / 2) * size;
  const baseline = markSize / 2 + xMiddle;
  const name = wordmark({ x: markSize + gap, y: baseline, size, ground });
  return `${head(markSize + gap + set.width, markSize, 'mermaid-lint')}\n${markAt(0, 0, markSize)}\n${name.svg}\n</svg>\n`;
}

/** The 1200x630 card link previews show for mermaidlint.com. */
export function shareCard(ground = 'dark') {
  const c = GROUNDS[ground];
  const left = 96;
  const name = wordmark({ x: 392, y: 300, size: 104, ground });
  const tagline = outline(TAGLINE, { x: 392, y: 372, size: 38, weight: 400 });
  const site = outline('mermaidlint.com', { x: left, y: 558, size: 30 });
  const nodes = `<g transform="translate(${1200 - left - 196} 522)">
<path d="M22 22H174" stroke="${c.line}" stroke-width="6" stroke-linecap="round"/>
<rect width="44" height="44" rx="11" fill="${MARK.teal}"/>
<path d="M98 0 120 22 98 44 76 22Z" fill="${MARK.amber}" stroke="${MARK.amber}" stroke-width="5" stroke-linejoin="round"/>
<circle cx="174" cy="22" r="22" fill="${MARK.pink}"/>
</g>`;
  return `${head(1200, 630, `mermaid-lint: ${TAGLINE}`)}
<rect width="1200" height="630" fill="${c.bg}"/>
${markAt(left, 150, 256)}
${name.svg}
<path d="${tagline.d}" fill="${c.muted}"/>
<path d="M${left} 486H${1200 - left}" stroke="${c.line}" stroke-width="2"/>
<path d="${site.d}" fill="${c.link}"/>
${nodes}
</svg>
`;
}

/** Renders SVG markup to PNG at `width` pixels wide. */
export function png(svg, width) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: width } })
    .render()
    .asPng();
}

/**
 * The mark as the `logo` of a shields.io badge, which takes a custom logo only
 * inline, as a data URI: favicon.svg without its comments, on one line. The
 * README's mermaid-lint badge and the badge snippet in
 * docs/ci-and-precommit.md carry it, URI-encoded; brand.test.mjs holds them
 * to this, so after changing the mark, paste the new value into both.
 */
export function badgeLogo() {
  // Drops favicon.svg's comment lines whole; each comment is a line of its own.
  const svg = readFileSync(join(ROOT, MARK_FILE), 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('<!--'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .trim();
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

/** Every file this writes, by repo-relative path. */
export function files() {
  const out = {};
  for (const ground of ['dark', 'light']) {
    out[`brand/wordmark-on-${ground}.svg`] = wordmarkFile(ground);
    out[`brand/lockup-on-${ground}.svg`] = lockupFile(ground);
  }
  const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">\n${markAt(0, 0, 64)}\n</svg>`;
  out['brand/mark-512.png'] = png(mark, 512);
  out['docs-site/public/og-card.png'] = png(shareCard('dark'), 1200);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, content] of Object.entries(files())) {
    writeFileSync(join(ROOT, path), content);
    console.log(`wrote ${path}`);
  }
  console.log(`badge logo=${encodeURIComponent(badgeLogo())}`);
}
