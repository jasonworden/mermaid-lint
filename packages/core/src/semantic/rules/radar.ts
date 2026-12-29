import type { Block } from '../../extract.js';
import { commaItemCount, parseCsvCells, stripHeaderColon } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

interface RadarAxis {
  /** What the spoke renders as: the explicit `["…"]` label, else the id. */
  label: string;
  line: number;
}

interface RadarCurve {
  /**
   * `true` for the `{axis: value}` form. Mermaid checks those itself — an
   * incomplete keyed curve is a parse error ("Missing entry for axis b") — so
   * the length rule skips them rather than double-reporting.
   */
  keyed: boolean;
  valueCount: number;
  /** The curve's numbers, and for the keyed form the axis each names. */
  values: number[];
  keys: string[];
  line: number;
}

interface ParsedRadar {
  axes: RadarAxis[];
  curves: RadarCurve[];
  /** The last `min` and `max` options, as mermaid keeps the last. */
  min?: { value: number; line: number };
  max?: { value: number; line: number };
}

const RADAR_AXIS_RE = /^axis\s+(\S.*)$/;
const RADAR_CURVE_RE = /^curve\b[^{]*\{(.*)\}\s*$/;
/** One option of a line that may hold several: `ticks 5, min 0, max 10`. */
const RADAR_OPTION_RE = /^(min|max)[ \t]+(-?\d+(?:\.\d+)?)$/;
const RADAR_OPTIONS_LINE_RE = /^(?:ticks|min|max|graticule|showLegend)[ \t]/;
/** A curve entry's key, quoted or not, with the blanks around it. */
const RADAR_ENTRY_KEY_RE = /^(?:\s*")?([^":,]+)(?:"\s*)?:/;
/** `m[Math]` — quotes are already stripped by {@link parseCsvCells}. */
const RADAR_AXIS_LABEL_RE = /^[^[\]]*\[(.*)\]$/;

function isRadar(block: Block): boolean {
  return stripHeaderColon(block.type) === 'radar-beta';
}

function radarAxisLabel(cell: string): string {
  const trimmed = cell.trim();
  return (RADAR_AXIS_LABEL_RE.exec(trimmed)?.[1] ?? trimmed).trim();
}

/**
 * Scan a radar-beta body for its axes and curves.
 *
 * Axes accumulate across every `axis` row rather than resetting per row —
 * `axis a, b` followed by `axis c, d` declares four spokes, so the count the
 * length rule compares against is the total.
 */
function parseRadar(lines: string[]): ParsedRadar {
  const parsed: ParsedRadar = { axes: [], curves: [] };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === '' || trimmed.startsWith('%%')) continue;

    const axis = RADAR_AXIS_RE.exec(trimmed);
    if (axis !== null) {
      for (const cell of parseCsvCells(axis[1]) ?? []) {
        parsed.axes.push({ label: radarAxisLabel(cell), line: i + 1 });
      }
      continue;
    }

    if (RADAR_OPTIONS_LINE_RE.test(trimmed)) {
      for (const text of trimmed.split(',')) {
        const option = RADAR_OPTION_RE.exec(text.trim());
        if (option === null) continue;
        parsed[option[1] as 'min' | 'max'] = {
          value: Number(option[2]),
          line: i + 1,
        };
      }
      continue;
    }

    const curve = RADAR_CURVE_RE.exec(trimmed);
    if (curve === null) continue;
    const entries = curve[1].split(',');
    parsed.curves.push({
      keyed: curve[1].includes(':'),
      valueCount: commaItemCount(curve[1]),
      values: entries
        .map((e) => Number(e.slice(e.indexOf(':') + 1).trim()))
        .filter((n) => Number.isFinite(n)),
      keys: entries.flatMap((e) => {
        const key = RADAR_ENTRY_KEY_RE.exec(e)?.[1];
        return key === undefined ? [] : [key.trim()];
      }),
      line: i + 1,
    });
  }

  return parsed;
}

export const radarNoCurves: Rule = {
  id: 'radar-no-curves',
  absence: true,
  appliesTo: isRadar,
  evaluate: ({ lines, headerLine }) => {
    if (parseRadar(lines).curves.length > 0) return [];
    return [
      {
        message:
          'radar-beta has no `curve` rows and renders an empty grid; add at least one `curve name{...}`.',
        line: headerLine,
      },
    ];
  },
};

export const radarCurveLengthMismatch: Rule = {
  id: 'radar-curve-length-mismatch',
  appliesTo: isRadar,
  evaluate: ({ lines }) => {
    const radar = parseRadar(lines);
    if (radar.axes.length === 0) return [];

    const findings: RuleFinding[] = [];
    for (const curve of radar.curves) {
      if (curve.keyed || curve.valueCount === radar.axes.length) continue;
      findings.push({
        message: `radar-beta curve has ${curve.valueCount} values but ${radar.axes.length} axes are declared, so the curve is not drawn; mermaid 13 only warns about it.`,
        line: curve.line,
      });
    }
    return findings;
  },
};

export const radarDuplicateAxis: Rule = {
  id: 'radar-duplicate-axis',
  appliesTo: isRadar,
  evaluate: ({ lines, fileLine }) => {
    const seen = new Map<string, number>(); // label -> first line
    const findings: RuleFinding[] = [];
    const radar = parseRadar(lines);
    // A keyed curve that names one axis twice: mermaid draws the
    // first value and drop the second, silently.
    for (const curve of radar.curves) {
      if (!curve.keyed) continue;
      const keys = new Set<string>();
      for (const key of curve.keys) {
        if (keys.has(key)) {
          findings.push({
            message: `radar-beta curve gives axis "${key}" more than one value; mermaid draws the first and ignores the rest. Keep one.`,
            line: curve.line,
          });
          break;
        }
        keys.add(key);
      }
    }
    for (const axis of radar.axes) {
      const firstLine = seen.get(axis.label);
      if (firstLine === undefined) {
        seen.set(axis.label, axis.line);
        continue;
      }
      // A single `axis` row declares many axes, so the duplicate is often on
      // the row being reported — naming that same line back would just be
      // noise. Only cite the first sighting when it is a different row.
      const origin =
        firstLine === axis.line
          ? ''
          : ` (first on line ${fileLine(firstLine)})`;
      findings.push({
        message: `radar-beta axis "${axis.label}" is declared more than once${origin}; duplicate spokes render identical labels and are usually a copy-paste mistake.`,
        line: axis.line,
      });
    }
    return findings;
  },
};

/**
 * A `min` above the scale's top: the explicit `max`, else the largest value
 * of any curve, which mermaid uses when `max` is unset. mermaid
 * then draws every value on the rim. A `min` equal to the top is mermaid's
 * own `RADAR_EMPTY_RANGE` (every curve at the center), so it is not
 * reported here.
 */
export const radarMinAboveMax: Rule = {
  id: 'radar-min-above-max',
  appliesTo: isRadar,
  evaluate: ({ lines, fileLine }) => {
    const { min, max, curves } = parseRadar(lines);
    if (min === undefined) return [];
    const values = curves.flatMap((c) => c.values);
    const top =
      max?.value ??
      (values.length > 0
        ? values.reduce((a, b) => (b > a ? b : a))
        : undefined);
    if (top === undefined || min.value <= top) return [];
    const what =
      max === undefined
        ? `the largest value, ${top}, which sets the scale's top when \`max\` is unset`
        : max.line === min.line
          ? `\`max ${max.value}\``
          : `\`max ${max.value}\` (line ${fileLine(max.line)})`;
    return [
      {
        message: `radar-beta \`min ${min.value}\` is not below ${what}, so mermaid draws every value on the rim, so the curves show nothing. Make \`min\` smaller than \`max\`.`,
        line: max !== undefined && max.line > min.line ? max.line : min.line,
      },
    ];
  },
};
