import type { Block } from '../../extract.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * Lines that open a timeline directive rather than declare a time period.
 * Everything else (a `period : event : event` line, or a `: event`
 * continuation line) is a period entry.
 */
const TIMELINE_KEYWORD_RE = /^(?:timeline|title|section)\b/;
/** An accessible title or description, which mermaid reads in any case. */
const TIMELINE_ACC_RE = /^acc(?:title|descr)\s*[:{]/i;

/** A trimmed `section Name` line. Captures [1]=section name. */
const TIMELINE_SECTION_RE = /^section\s+(\S.*)$/;

function isTimeline(block: Block): boolean {
  return block.type === 'timeline';
}

/** True when a trimmed line is a time-period entry (not a keyword/comment). */
function isTimelineEntry(trimmed: string): boolean {
  if (trimmed.length === 0 || trimmed.startsWith('%%')) return false;
  return !TIMELINE_KEYWORD_RE.test(trimmed) && !TIMELINE_ACC_RE.test(trimmed);
}

export const timelineEmptySection: Rule = {
  id: 'timeline-empty-section',
  absence: true,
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

/**
 * The separators of a timeline line: each `:` that a space, a tab or the end
 * of the line follows. A `:` before any other character is event text
 * (`a ::b` is drawn as written).
 */
function separators(raw: string): number[] {
  const out: number[] = [];
  for (let p = raw.indexOf(':'); p !== -1; p = raw.indexOf(':', p + 1)) {
    const after = raw[p + 1];
    if (after === undefined || after === ' ' || after === '\t') out.push(p);
  }
  return out;
}

// A period line is `period : event : event…`; the fields after the first
// separator are events. The period slot (field 0) is ignored — a
// leading-colon continuation line has an empty field 0 by design, not an
// empty event.
//
// mermaid reads an event as a separator, one whitespace character,
// then the text up to the next separator or line break, and reject an event
// with no text at all (`: : b`, a `:` and a tab at the end of a line). A line
// that ends in `:` takes the line break for that whitespace and reads the
// next line as event text: what that line declares (a period, a section) is
// drawn as an event of this period instead, and a blank line or none is a
// syntax error. An event whose text is only whitespace (`:` and two spaces,
// or a next line that opens with an indented `:`) is drawn as an empty event
// bubble. Where mermaid rejects the line, its syntax error is the finding.
export const timelineEmptyEvent: Rule = {
  id: 'timeline-empty-event',
  appliesTo: isTimeline,
  evaluate: ({ lines, fileLine }) => {
    const findings: RuleFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (!isTimelineEntry(lines[i].trim())) continue;
      const raw = lines[i].replace(/\r$/, '');
      const seps = separators(raw);
      let blank = false;
      let rejected = false;
      let swallowed: number | undefined;
      seps.forEach((p, k) => {
        if (p + 1 === raw.length) {
          // The line break is the whitespace; the next line is the text.
          const next = continuationLine(lines, i);
          if (next === undefined) {
            rejected = true;
            return;
          }
          const line = lines[next].replace(/\r$/, '');
          const text = line.slice(0, separators(line)[0] ?? line.length);
          if (text === '') rejected = true;
          else if (text.trim() === '') blank = true;
          else swallowed = next;
          return;
        }
        const text = raw.slice(p + 2, seps[k + 1] ?? raw.length);
        if (text === '') rejected = true;
        else if (text.trim() === '') blank = true;
      });
      if (rejected || (swallowed === undefined && !blank)) continue;
      findings.push({
        message:
          swallowed !== undefined
            ? `time period ends in \`:\` with nothing after it, so mermaid reads line ${fileLine(swallowed + 1)} as more events of this period: what that line declares is drawn as event text. Remove the trailing \`:\`.`
            : 'time period has an empty event (a blank `:` field); it renders as an empty event bubble.',
        line: i + 1,
      });
    }
    return findings;
  },
};

export const timelineNoEntries: Rule = {
  id: 'timeline-no-entries',
  absence: true,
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
