// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/theme-variables.ts); keep in step with it.
// Turns a palette (see palette.ts) into Mermaid's `themeVariables` for
// the `base` theme. This file holds no colours of its own, so it can be copied
// unchanged into another project: keep that project's colours in its palette.
//
// Most of what it sets works around Mermaid 12's base theme, which derives the
// variables we leave out, and gets several wrong on a dark page. Each block
// below says which diagram it fixes and why.

export type Mode = 'light' | 'dark';

/**
 * One mode's colours. Every value is a hex colour: Mermaid's colour engine
 * (khroma) cannot parse `oklch()` or CSS custom properties.
 */
export interface MermaidPalette {
  /** The page behind the diagrams: pie slice strokes, git and tag label backgrounds. */
  page: string;
  /** Labels, node text, titles and Gantt task text. */
  text: string;
  /** Arrows and edges. */
  line: string;
  /** Node fill: flowchart nodes, sequence actors, classes, Gantt tasks. */
  node: string;
  /** Accent border on nodes, subgraphs and Gantt tasks. */
  accent: string;
  /** Mermaid's secondary fill and border; also the active Gantt task fill. */
  secondary: string;
  secondaryBorder: string;
  /** Mermaid's tertiary fill and border. */
  tertiary: string;
  tertiaryBorder: string;
  /** Background behind edge labels. */
  edgeLabel: string;
  /** Subgraph and cluster fill. */
  cluster: string;
  /**
   * Subgraph title text, on `cluster`. Page CSS only (through the
   * `--mermaid-cluster-title` variable): it is often a darker `accent`, since
   * small uppercase titles need 4.5:1 contrast with the subgraph fill.
   */
  clusterTitle: string;
  /** Gantt section bands, which alternate. */
  band: string;
  bandAlt: string;
  /** Gantt grid lines. */
  grid: string;
  /** Gantt done tasks. */
  done: string;
  doneBorder: string;
  /** Border of active Gantt tasks (their fill is `secondary`). */
  activeBorder: string;
  /** Gantt critical tasks. */
  critical: string;
  criticalBorder: string;
  /** Gantt excluded days, such as weekends. */
  excluded: string;
  /** Gantt "today" line. */
  today: string;
  /** Note fill in sequence, state and class diagrams. */
  note: string;
  /** ER attribute rows, which alternate. */
  rowOdd: string;
  rowEven: string;
  /** Eight distinct hues for pie slices, git branches and xychart plots. */
  series: readonly string[];
  /** Text drawn on a series colour: pie slice labels, git branch labels. */
  onSeries: string;
}

export type ThemeVariables = Record<
  string,
  string | boolean | Record<string, string>
>;

// Multi-section diagrams (timeline, journey) colour each section from a
// cScale<N> background / cScaleLabel<N> foreground pair. Mermaid's base theme
// only defines the first several slots, so a diagram with many sections (say a
// 9-entry timeline) falls back to a default light fill on the overflow sections
// while the label stays light: unreadable light-on-light in dark mode. Pin all
// 12 slots to one surface/label pair so every section stays legible.
export function sectionScale(
  bkg: string,
  label: string,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (let i = 0; i < 12; i++) {
    vars[`cScale${i}`] = bkg;
    vars[`cScaleLabel${i}`] = label;
  }
  return vars;
}

// Pie slices, git branches and xychart plots need clearly different colours.
// Mermaid derives them from the node colours, which are deliberately close, so
// slices came out indistinguishable and branches black in dark mode. Spread one
// series of eight hues over pie1..pie12 (repeating) and git0..git7.
export function seriesColours(
  series: readonly string[],
  {
    onSeries,
    surface,
    text,
  }: { onSeries: string; surface: string; text: string },
): Record<string, string> {
  const vars: Record<string, string> = {
    pieOpacity: '1',
    pieStrokeColor: surface,
    pieOuterStrokeColor: surface,
    pieSectionTextColor: onSeries,
    pieTitleTextColor: text,
    pieLegendTextColor: text,
    commitLabelColor: text,
    commitLabelBackground: surface,
    tagLabelColor: text,
    tagLabelBackground: surface,
    tagLabelBorder: series[0] ?? text,
  };
  for (let i = 0; i < 12; i++)
    vars[`pie${i + 1}`] = series[i % series.length] ?? text;
  for (let i = 0; i < 8; i++) {
    const colour = series[i % series.length] ?? text;
    vars[`git${i}`] = colour;
    vars[`gitInv${i}`] = colour;
    vars[`gitBranchLabel${i}`] = onSeries;
  }
  return vars;
}

export function themeVariables(
  palette: MermaidPalette,
  mode: Mode,
): ThemeVariables {
  const p = palette;
  return {
    // The base theme reads `darkMode` when deriving every colour we don't set:
    // with it off it lightens ER rows to near-white and darkens git branches to
    // near-black, which is wrong on a dark page.
    darkMode: mode === 'dark',
    // Diagrams render on a transparent container, so they show the page.
    background: 'transparent',
    primaryColor: p.node,
    primaryBorderColor: p.accent,
    primaryTextColor: p.text,
    secondaryColor: p.secondary,
    secondaryBorderColor: p.secondaryBorder,
    tertiaryColor: p.tertiary,
    tertiaryBorderColor: p.tertiaryBorder,
    mainBkg: p.node,
    nodeBorder: p.accent,
    lineColor: p.line,
    textColor: p.text,
    edgeLabelBackground: p.edgeLabel,
    clusterBkg: p.cluster,
    clusterBorder: p.accent,
    titleColor: p.text,

    // Gantt: Mermaid derives a light-grey band and dim text in dark mode, so set
    // the section bands, grid and task text explicitly.
    sectionBkgColor: p.band,
    altSectionBkgColor: p.bandAlt,
    sectionBkgColor2: p.band,
    gridColor: p.grid,
    taskBkgColor: p.node,
    taskBorderColor: p.accent,
    taskTextColor: p.text,
    taskTextLightColor: p.text,
    taskTextDarkColor: p.text,
    taskTextOutsideColor: p.text,
    // Gantt task states and markers: the base theme fixes these whatever
    // `darkMode` says (light grey done tasks and excluded days, pure red
    // critical tasks, navy markers), which hides light task text.
    doneTaskBkgColor: p.done,
    doneTaskBorderColor: p.doneBorder,
    activeTaskBkgColor: p.secondary,
    activeTaskBorderColor: p.activeBorder,
    critBkgColor: p.critical,
    critBorderColor: p.criticalBorder,
    excludeBkgColor: p.excluded,
    todayLineColor: p.today,
    vertLineColor: p.series[3] ?? p.accent,

    // Notes (sequence, state, class): the base theme's light yellow glares on a
    // dark page.
    noteBkgColor: p.note,
    noteBorderColor: p.series[2] ?? p.accent,
    noteTextColor: p.text,

    // ER attribute rows: Mermaid lightens one row from mainBkg, which in dark
    // mode is a near-white row under light text.
    rowOdd: p.rowOdd,
    rowEven: p.rowEven,
    attributeBackgroundColorOdd: p.rowOdd,
    attributeBackgroundColorEven: p.rowEven,

    // Timeline and journey sections: in dark mode, one surface for every
    // section so none goes light-on-light. Light mode keeps Mermaid's varied
    // section colours, which read fine on a light page.
    ...(mode === 'dark' ? sectionScale(p.node, p.text) : {}),

    ...seriesColours(p.series, {
      onSeries: p.onSeries,
      surface: p.page,
      text: p.text,
    }),
    xyChart: { plotColorPalette: p.series.join(', ') },
  };
}
