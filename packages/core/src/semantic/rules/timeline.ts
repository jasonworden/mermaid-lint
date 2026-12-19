import type { Block } from '../../extract.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * Lines that open a timeline directive rather than declare a time period.
 * Everything else (a `period : event : event` line, or a `: event`
 * continuation line) is a period entry.
 */
const TIMELINE_KEYWORD_RE = /^(?:timeline|title|section)\b/;

/** A `section Name` line. Captures [1]=section name (trimmed). */
const TIMELINE_SECTION_RE = /^section\s+(.+?)\s*$/;

function isTimeline(block: Block): boolean {
  return block.type === 'timeline';
}

/** True when a trimmed line is a time-period entry (not a keyword/comment). */
function isTimelineEntry(trimmed: string): boolean {
  if (trimmed.length === 0 || trimmed.startsWith('%%')) return false;
  return !TIMELINE_KEYWORD_RE.test(trimmed);
}

export const timelineEmptySection: Rule = {
  id: 'timeline-empty-section',
  appliesTo: isTimeline,
  evaluate: ({ lines }) => {
    interface Section {
      name: string;
      line: number;
      hasEntry: boolean;
    }
    const findings: RuleFinding[] = [];
    let current: Section | null = null;

    const flush = () => {
      if (current !== null && !current.hasEntry) {
        findings.push({
          message: `section \`${current.name}\` has no entries and renders as an empty section header.`,
          line: current.line,
        });
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.length === 0 || trimmed.startsWith('%%')) continue;

      const sec = TIMELINE_SECTION_RE.exec(trimmed);
      if (sec !== null) {
        flush();
        current = { name: sec[1], line: i + 1, hasEntry: false };
        continue;
      }
      if (current !== null && !current.hasEntry && isTimelineEntry(trimmed)) {
        current.hasEntry = true;
      }
    }
    flush();
    return findings;
  },
};

/**
 * The 0-indexed line a timeline line ending in `:` runs on into: the next one
 * that is not a `%%` comment (mermaid deletes those before parsing), or
 * `undefined` when none follows.
 */
function continuationLine(lines: string[], from: number): number | undefined {
  for (let j = from + 1; j < lines.length; j++) {
    if (!lines[j].trim().startsWith('%%')) return j;
  }
  return undefined;
}

// A period line is `period : event : event…`; the colon-separated fields after
// the first are events. The period slot (field 0) is ignored — a leading-colon
// continuation line has an empty field 0 by design, not an empty event.
//
// mermaid 12 and 13 read an event as `:`, one whitespace character, then the
// text up to the next `:` or line break. So a line that ends in `:` with
// nothing after it takes the line break for that whitespace and reads the
// next line as event text: what that line declares (a period, a section) is
// drawn as an event of this period instead. A blank event any other way
// (`:` and only spaces after it, or a next line that opens with `:`) is
// drawn as an empty event bubble.
export const timelineEmptyEvent: Rule = {
  id: 'timeline-empty-event',
  appliesTo: isTimeline,
  evaluate: ({ lines, fileLine }) => {
    const findings: RuleFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!isTimelineEntry(trimmed)) continue;
      const fields = trimmed.split(':');
      if (fields.length < 2) continue; // a bare period with no events
      const hasEmptyEvent = fields
        .slice(1)
        .some((event) => event.trim().length === 0);
      if (!hasEmptyEvent) continue;
      const raw = lines[i].endsWith('\r') ? lines[i].slice(0, -1) : lines[i];
      const next = raw.endsWith(':') ? continuationLine(lines, i) : undefined;
      const nextText = next === undefined ? '' : lines[next].trim();
      const swallows = nextText !== '' && !nextText.startsWith(':');
      findings.push({
        message:
          swallows && next !== undefined
            ? `time period ends in \`:\` with nothing after it, so mermaid reads line ${fileLine(next + 1)} as more events of this period: what that line declares is drawn as event text. Remove the trailing \`:\`.`
            : 'time period has an empty event (a blank `:` field); it renders as an empty event bubble.',
        line: i + 1,
      });
    }
    return findings;
  },
};

export const timelineNoEntries: Rule = {
  id: 'timeline-no-entries',
  appliesTo: isTimeline,
  evaluate: ({ lines, headerLine }) => {
    let hasSection = false;
    let hasEntry = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (TIMELINE_SECTION_RE.test(trimmed)) hasSection = true;
      else if (isTimelineEntry(trimmed)) hasEntry = true;
    }
    if (hasSection || hasEntry) return [];
    return [
      {
        message:
          'timeline has no sections or time periods; it parses but renders as an empty diagram.',
        line: headerLine,
      },
    ];
  },
};
