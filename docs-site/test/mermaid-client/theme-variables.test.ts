// Copied from jasonworden/astro-mermaid-starter@4dfc151 (src/scripts/mermaid/theme-variables.test.ts); keep in step with it.
import { describe, expect, it } from 'vitest';

import {
  type MermaidPalette,
  sectionScale,
  seriesColours,
  themeVariables,
} from '../../src/mermaid/client/theme-variables';

// A palette with a different colour per role, so each test can tell which role
// a Mermaid variable came from. The project's real colours are tested in
// palette.test.ts.
const palette: MermaidPalette = {
  page: '#000001',
  text: '#000002',
  line: '#000003',
  node: '#000004',
  accent: '#000005',
  secondary: '#000006',
  secondaryBorder: '#000007',
  tertiary: '#000008',
  tertiaryBorder: '#000009',
  edgeLabel: '#00000a',
  cluster: '#00000b',
  clusterTitle: '#00001a',
  band: '#00000c',
  bandAlt: '#00000d',
  grid: '#00000e',
  done: '#00000f',
  doneBorder: '#000010',
  activeBorder: '#000011',
  critical: '#000012',
  criticalBorder: '#000013',
  excluded: '#000014',
  today: '#000015',
  note: '#000016',
  rowOdd: '#000017',
  rowEven: '#000018',
  series: [
    '#100000',
    '#200000',
    '#300000',
    '#400000',
    '#500000',
    '#600000',
    '#700000',
    '#800000',
  ],
  onSeries: '#000019',
};

const light = themeVariables(palette, 'light');
const dark = themeVariables(palette, 'dark');

describe('sectionScale', () => {
  it('pins all 12 section slots to one fill and label', () => {
    const result = sectionScale('#fff', '#000');
    for (let i = 0; i < 12; i++) {
      expect(result[`cScale${i}`]).toBe('#fff');
      expect(result[`cScaleLabel${i}`]).toBe('#000');
    }
    expect(Object.keys(result)).toHaveLength(24);
  });
});

describe('seriesColours', () => {
  it('gives every pie slice and git branch a series colour', () => {
    const vars = seriesColours(palette.series, {
      onSeries: '#fff',
      surface: '#111',
      text: '#222',
    });
    for (let i = 1; i <= 12; i++)
      expect(vars[`pie${i}`]).toBe(palette.series[(i - 1) % 8]);
    for (let i = 0; i < 8; i++) {
      expect(vars[`git${i}`]).toBe(palette.series[i]);
      expect(vars[`gitInv${i}`]).toBe(palette.series[i]);
      expect(vars[`gitBranchLabel${i}`]).toBe('#fff');
    }
    expect(vars.pieStrokeColor).toBe('#111');
    expect(vars.commitLabelColor).toBe('#222');
  });
});

describe('themeVariables', () => {
  // Mermaid's base theme derives unset colours (ER rows, git branches, …) from
  // this flag, so it must match the mode.
  it('sets darkMode from the mode', () => {
    expect(light.darkMode).toBe(false);
    expect(dark.darkMode).toBe(true);
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ])(
    'uses the palette text colour for every %s text variable',
    (_mode, vars) => {
      for (const key of [
        'primaryTextColor',
        'textColor',
        'titleColor',
        'taskTextColor',
        'taskTextLightColor',
        'taskTextDarkColor',
        'taskTextOutsideColor',
        'noteTextColor',
      ]) {
        expect(vars[key], key).toBe(palette.text);
      }
    },
  );

  // Mermaid's base theme hard-codes these whatever darkMode says: grey done
  // tasks and excluded days, pure red critical tasks, a light yellow note.
  it('sets the Gantt and note colours Mermaid would otherwise fix to light values', () => {
    expect(dark).toMatchObject({
      sectionBkgColor: palette.band,
      altSectionBkgColor: palette.bandAlt,
      sectionBkgColor2: palette.band,
      gridColor: palette.grid,
      doneTaskBkgColor: palette.done,
      doneTaskBorderColor: palette.doneBorder,
      activeTaskBkgColor: palette.secondary,
      activeTaskBorderColor: palette.activeBorder,
      critBkgColor: palette.critical,
      critBorderColor: palette.criticalBorder,
      excludeBkgColor: palette.excluded,
      todayLineColor: palette.today,
      vertLineColor: palette.series[3],
      noteBkgColor: palette.note,
      noteBorderColor: palette.series[2],
    });
  });

  // Mermaid lightens one ER attribute row from mainBkg, which in dark mode is a
  // near-white row under light text.
  it('sets both ER attribute rows', () => {
    expect(dark).toMatchObject({
      rowOdd: palette.rowOdd,
      rowEven: palette.rowEven,
      attributeBackgroundColorOdd: palette.rowOdd,
      attributeBackgroundColorEven: palette.rowEven,
    });
  });

  it('gives timeline and journey sections one surface in dark mode only', () => {
    expect(dark).toMatchObject(sectionScale(palette.node, palette.text));
    expect(light).not.toHaveProperty('cScale0');
  });

  it('colours pie, git and xychart from the series, on the page colour', () => {
    expect(dark).toMatchObject(
      seriesColours(palette.series, {
        onSeries: palette.onSeries,
        surface: palette.page,
        text: palette.text,
      }),
    );
    expect(dark.xyChart).toEqual({
      plotColorPalette: palette.series.join(', '),
    });
  });

  it('lets diagrams show the page through a transparent background', () => {
    expect(light.background).toBe('transparent');
    expect(dark.background).toBe('transparent');
  });
});
