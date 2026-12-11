// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/palette.ts); keep in step with it.
import type { MermaidPalette } from './theme-variables';

// This project's diagram colours: a pink/green accent palette in place of
// Mermaid's stock blue, tuned to stay readable on each page background. Edit
// these to restyle every diagram; theme-variables.ts says where each
// colour is used. The page colours must match the page background in
// Base.astro. MermaidRuntime.astro also writes these as `--mermaid-*` CSS
// variables, which global.css uses for captions, subgraph titles and the
// lightbox.

export const LIGHT_PALETTE: MermaidPalette = {
  page: '#ffffff',
  text: '#2b2e33',
  line: '#566066',
  node: '#f3eef7',
  accent: '#c24c66',
  secondary: '#e7f1ec',
  secondaryBorder: '#5d8682',
  tertiary: '#f5f5f8',
  tertiaryBorder: '#5d8682',
  edgeLabel: '#f5f5f8',
  cluster: '#f0f0f4',
  // A darker accent: #c24c66 is only 4.1:1 on the subgraph fill.
  clusterTitle: '#b3405f',
  band: '#f5f5f8',
  bandAlt: '#ffffff',
  grid: '#d5d8dc',
  done: '#e4e6ea',
  doneBorder: '#9aa4ac',
  activeBorder: '#2f7f78',
  critical: '#f8dcd6',
  criticalBorder: '#c0392b',
  excluded: '#eceef1',
  today: '#c24c66',
  note: '#fdf1dc',
  rowOdd: '#ffffff',
  rowEven: '#f5f5f8',
  // Deep hues that hold white text and read on the light page.
  series: [
    '#c24c66',
    '#2f7f78',
    '#b0661c',
    '#4c63b6',
    '#8a4fb0',
    '#2e8a4e',
    '#b5477f',
    '#5f6670',
  ],
  onSeries: '#ffffff',
};

export const DARK_PALETTE: MermaidPalette = {
  // Tailwind's slate-900, the dark page background in Base.astro.
  page: '#0f172b',
  text: '#d3d6db',
  line: '#9aa4ac',
  node: '#2b2f37',
  accent: '#5dc49b',
  secondary: '#2f3a39',
  secondaryBorder: '#db8ab0',
  tertiary: '#262b33',
  tertiaryBorder: '#5dc49b',
  edgeLabel: '#22262e',
  cluster: '#262b33',
  clusterTitle: '#5dc49b',
  band: '#22262e',
  bandAlt: '#1b1e24',
  grid: '#3a4048',
  done: '#3a4048',
  doneBorder: '#9aa4ac',
  activeBorder: '#5dc49b',
  critical: '#4a2a2d',
  criticalBorder: '#f08f7f',
  excluded: '#2b2f37',
  today: '#f08f7f',
  note: '#3b3424',
  rowOdd: '#22262e',
  rowEven: '#2b2f37',
  // Bright hues that hold dark text and read on the dark page.
  series: [
    '#5dc49b',
    '#db8ab0',
    '#e0b45c',
    '#7fa8f0',
    '#b996e6',
    '#6cc4d4',
    '#f08f7f',
    '#a3aab2',
  ],
  onSeries: '#1b1e24',
};
