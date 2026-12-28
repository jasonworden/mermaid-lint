// ESLint here checks one thing: that the site's CSS and browser code stay
// inside its browser support target. Biome lints and formats everything else.
// See docs/docs-site-browser-support.md.
import css from '@eslint/css';
import tsParser from '@typescript-eslint/parser';
import astro from 'eslint-plugin-astro';
import baselineJs from 'eslint-plugin-baseline-js';

// Baseline 2025. Keep it in step with `browserslist` in package.json.
const BASELINE = 2025;

export default [
  // Parses .astro files and hands each <script> to ESLint as a virtual
  // `Component.astro/0_0.ts` file. The frontmatter runs at build time and gets
  // no rule.
  ...astro.configs.base,
  // JavaScript features outside the target, in code that runs in readers'
  // browsers: <script> blocks and the playground. The rest of src/ runs in
  // Node at build time, where Baseline doesn't apply.
  {
    files: [
      'src/**/*.astro/*.ts',
      'src/playground/*.ts',
      'src/mermaid-options.ts',
      'src/back-to-top.ts',
      'src/search-keys.ts',
    ],
    ignores: ['src/playground/examples.ts'],
    languageOptions: { parser: tsParser },
    plugins: { 'baseline-js': baselineJs },
    rules: {
      // The plugin's `recommended` options, which that preset only sets for
      // .js files.
      'baseline-js/use-baseline': [
        'error',
        {
          available: BASELINE,
          includeWebApis: { preset: 'auto' },
          includeJsBuiltins: { preset: 'auto' },
        },
      ],
    },
  },
  // CSS features outside the target, in stylesheets. <style> blocks in .astro
  // files aren't checked: @eslint/css only reads .css files.
  {
    files: ['src/**/*.css'],
    language: 'css/css',
    plugins: { css },
    rules: {
      'css/use-baseline': ['error', { available: BASELINE }],
    },
  },
];
