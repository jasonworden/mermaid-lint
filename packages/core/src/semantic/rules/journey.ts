import type { Block } from '../../extract.js';
import { clipName } from '../helpers.js';
import type { Rule, RuleFinding } from '../types.js';

/**
 * Lines that open a journey directive rather than declare a task. A task is
 * `name: score: actors`, so directives with free text must be filtered before
 * the task-line check.
 */
const JOURNEY_KEYWORD_RE =
  /^(?:journey|userJourney|title|section|accTitle|accDescr)\b/;

/** A trimmed `section Name` line. Captures [1]=section name. */
const JOURNEY_SECTION_RE = /^section\s+(\S.*)$/;

/**
 * What follows a journey task's name: `: score`, then the end of the line or
 * the `:` before its actors. Captures [1]=happiness score, [2]=that `:`.
 * Sticky: a name may hold a colon, so each one is tried in turn.
 */
const JOURNEY_SCORE_RE = /:\s*(-?\d+(?:\.\d+)?)(?:\s*(:)\s*|$)/y;

interface JourneyTask {
  name: string;
  score: number;
  actors: string[];
  line: number;
}

function isJourney(block: Block): boolean {
  return block.type === 'journey' || block.type === 'userJourney';
}

/** The name, score and actors on a trimmed task line, or `null`. */
function readJourneyTask(
  trimmed: string,
): { name: string; score: string; actors: string } | null {
  // Neither the name nor the actors hold a line break, such as a lone `\r`.
  const firstBreak = trimmed.search(/[\r\u2028\u2029]/);
  const lastBreak = Math.max(
    ...['\r', '\u2028', '\u2029'].map((br) => trimmed.lastIndexOf(br)),
  );
  let colon = trimmed.indexOf(':', 1);
  while (colon !== -1 && (firstBreak === -1 || colon < firstBreak)) {
    JOURNEY_SCORE_RE.lastIndex = colon;
    const m = JOURNEY_SCORE_RE.exec(trimmed);
    if (m !== null) {
      const end = JOURNEY_SCORE_RE.lastIndex;
      if (m[2] === undefined || end > lastBreak) {
        const name = trimmed.slice(0, colon).trimEnd();
        return { name, score: m[1], actors: trimmed.slice(end) };
      }
    }
    colon = trimmed.indexOf(':', colon + 1);
  }
  return null;
}

function parseJourneyTasks(lines: string[]): JourneyTask[] {
  const tasks: JourneyTask[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.length === 0 || trimmed.startsWith('%%')) continue;
    if (JOURNEY_KEYWORD_RE.test(trimmed)) continue;
    const task = readJourneyTask(trimmed);
    if (task === null) continue;
    tasks.push({
      name: task.name,
      score: Number(task.score),
      actors: task.actors
        .split(',')
        .map((actor) => actor.trim())
        .filter((actor) => actor.length > 0),
      line: i + 1,
    });
  }
  return tasks;
}

function isJourneyTaskLine(trimmed: string): boolean {
  if (trimmed.length === 0 || trimmed.startsWith('%%')) return false;
  if (JOURNEY_KEYWORD_RE.test(trimmed)) return false;
  return readJourneyTask(trimmed) !== null;
}

export const journeyEmptySection: Rule = {
  id: 'journey-empty-section',
  absence: true,
  appliesTo: isJourney,
  evaluate: ({ lines }) => {
    interface Section {
      name: string;
      line: number;
      hasTask: boolean;
    }
    const findings: RuleFinding[] = [];
    let current: Section | null = null;

    const flush = () => {
      if (current !== null && !current.hasTask) {
        findings.push({
          message: `section \`${current.name}\` has no tasks and renders as an empty section header.`,
          line: current.line,
        });
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.length === 0 || trimmed.startsWith('%%')) continue;

      const sec = JOURNEY_SECTION_RE.exec(trimmed);
      if (sec !== null) {
        flush();
        current = { name: sec[1], line: i + 1, hasTask: false };
        continue;
      }
      if (current !== null && !current.hasTask && isJourneyTaskLine(trimmed)) {
        current.hasTask = true;
      }
    }
    flush();
    return findings;
  },
};

export const journeyScoreOutOfRange: Rule = {
  id: 'journey-score-out-of-range',
  appliesTo: isJourney,
  evaluate: ({ lines }) =>
    parseJourneyTasks(lines)
      .filter((task) => task.score < 1 || task.score > 5)
      .map((task) => ({
        message: `journey task \`${task.name}\` has score ${task.score}; Mermaid journey scores should be between 1 and 5.`,
        line: task.line,
      })),
};

export const journeyTaskWithoutActor: Rule = {
  id: 'journey-task-without-actor',
  appliesTo: isJourney,
  evaluate: ({ lines }) =>
    parseJourneyTasks(lines)
      .filter((task) => task.actors.length === 0)
      .map((task) => ({
        message: `journey task \`${task.name}\` has no actors; it renders without an owner lane and is usually incomplete.`,
        line: task.line,
      })),
};

export const journeyNoTasks: Rule = {
  id: 'journey-no-tasks',
  absence: true,
  appliesTo: isJourney,
  evaluate: ({ lines, headerLine }) => {
    if (parseJourneyTasks(lines).length > 0) return [];
    return [
      {
        message:
          'journey has no tasks; it parses but renders as an empty diagram.',
        line: headerLine,
      },
    ];
  },
};

/**
 * A task with a third colon and text after it. mermaid splits a task at its
 * colons and reads three parts, name, score and people, so the rest is
 * dropped. A colon in the task's name causes it too: `Wake at 7:30: 5: Me` is
 * the task "Wake at 7" with the score 30.
 */
export const journeyExtraText: Rule = {
  id: 'journey-extra-text',
  appliesTo: isJourney,
  evaluate: ({ lines, headerLine }) => {
    const findings: RuleFinding[] = [];
    for (let i = headerLine; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!isJourneyTaskLine(trimmed)) continue;
      const extra = trimmed.split(':').slice(3).join(':').trim();
      // A comment there is dropped too, as it should be.
      if (extra === '' || extra.startsWith('%%')) continue;
      findings.push({
        message: `mermaid reads a task as \`name: score: people\`, so \`${clipName(extra)}\`, after the third colon, is dropped. Separate people with commas, and write the task's name without a colon.`,
        line: i + 1,
      });
    }
    return findings;
  },
};
