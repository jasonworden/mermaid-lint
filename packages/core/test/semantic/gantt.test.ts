import { describe, expect, it } from 'vitest';
import {
  LOOKALIKE_NAMES,
  SCRIPT_NAMES,
  block,
  only,
  ruleLines,
} from './helpers.js';

describe('gantt-duplicate-task-id rule', () => {
  function ganttBlock(body: string): Block {
    return block(body, 'gantt');
  }

  it('returns [] when task ids are unique', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n    B :b1, 2024-01-04, 2d',
    );
    expect(only(b, 'gantt-duplicate-task-id')).toEqual([]);
  });

  it('flags a task id defined more than once', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n    B :a1, 2024-01-04, 2d',
    );
    const warnings = only(b, 'gantt-duplicate-task-id');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`a1`');
    expect(warnings[0].line).toBe(4);
  });

  it('ignores auto-generated ids (tasks without an explicit id)', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :2024-01-01, 3d\n    B :2024-01-04, 2d',
    );
    expect(only(b, 'gantt-duplicate-task-id')).toEqual([]);
  });

  it('reads the id past leading status tags', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :done, t1, 2024-01-01, 3d\n    B :crit, t1, 2024-01-04, 2d',
    );
    const warnings = only(b, 'gantt-duplicate-task-id');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`t1`');
  });
});

describe('gantt-undefined-dependency rule', () => {
  function ganttBlock(body: string): Block {
    return block(body, 'gantt');
  }

  it('returns [] when every dependency is defined', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n    B :b1, after a1, 2d',
    );
    expect(only(b, 'gantt-undefined-dependency')).toEqual([]);
  });

  it('flags a reference to an undefined task id', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n    B :b1, after zzz, 2d',
    );
    const warnings = only(b, 'gantt-undefined-dependency');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`zzz`');
    expect(warnings[0].line).toBe(4);
    expect(warnings[0].message).toContain('midnight today');
  });

  it('does not flag a forward reference to a later task', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, after b1, 2d\n    B :b1, 2024-01-04, 3d',
    );
    expect(only(b, 'gantt-undefined-dependency')).toEqual([]);
  });

  it('resolves multiple space-separated dependencies', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n    B :b1, 2024-01-01, 2d\n    C :c1, after a1 b1, 1d',
    );
    expect(only(b, 'gantt-undefined-dependency')).toEqual([]);
  });

  it('handles the until dependency keyword', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n    B :b1, after a1, until nope',
    );
    const warnings = only(b, 'gantt-undefined-dependency');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`nope`');
  });

  it('does not misread a click interaction line as a task', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n  click a1 call cb(after x, foo)',
    );
    expect(only(b, 'gantt-undefined-dependency')).toEqual([]);
    expect(only(b, 'gantt-duplicate-task-id')).toEqual([]);
  });

  it('does not flag a time-of-day colon inside the start field', () => {
    const b = ganttBlock(
      'gantt\n  dateFormat YYYY-MM-DD HH:mm\n  section S\n    A :a1, 2024-01-01 09:00, 3d\n    B :b1, after a1, 2d',
    );
    expect(only(b, 'gantt-undefined-dependency')).toEqual([]);
  });
});

describe('gantt-empty-section rule', () => {
  function ganttBlock(body: string): Block {
    return block(body, 'gantt');
  }

  it('returns [] when every section has a task', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n  section T\n    B :b1, 2024-01-04, 2d',
    );
    expect(only(b, 'gantt-empty-section')).toEqual([]);
  });

  it('flags a section with no tasks', () => {
    const b = ganttBlock(
      'gantt\n  section S\n    A :a1, 2024-01-01, 3d\n  section Empty',
    );
    const warnings = only(b, 'gantt-empty-section');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`Empty`');
    expect(warnings[0].line).toBe(4);
  });

  it('does not treat a colon in the title as a task', () => {
    const b = ganttBlock(
      'gantt\n  title Project: Phase 1\n  section Empty\n  section S\n    A :a1, 2024-01-01, 3d',
    );
    const warnings = only(b, 'gantt-empty-section');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`Empty`');
  });
});

describe('gantt-ignored-exclude rule', () => {
  const rule = 'gantt-ignored-exclude';
  const g = (list: string) =>
    only(
      block(
        `gantt\n  dateFormat YYYY-MM-DD\n  ${list}\n  section S\n  T : 2024-01-04, 4d`,
        'gantt',
      ),
      rule,
    );

  it('reports words mermaid ignores, with the fix where there is one (warn)', () => {
    const w = g('excludes weekend');
    expect(w.map((x) => [x.line, x.severity])).toEqual([[3, 'warn']]);
    expect(w[0].message).toContain('mermaid ignores `weekend`');
    expect(w[0].message).toContain('Write `weekends` for `weekend`.');
    const two = g('excludes sat, Sundays, satruday');
    expect(two[0].message).toContain('`sat`, `Sundays`, `satruday`');
    expect(two[0].message).toContain(
      'Write `saturday` for `sat`, `sunday` for `Sundays`.',
    );
    expect(g('excludes holidays')[0].message).not.toContain('Write');
  });

  it('accepts what mermaid reads, in any case', () => {
    for (const list of [
      'excludes weekends',
      'Excludes WEEKENDS',
      'excludes saturday,Sunday',
      'excludes weekends, 2024-01-05, friday',
      'excludes 05/01/2024',
      'excludes weekends %% not sat',
      '%% excludes weekend',
    ]) {
      expect(g(list), list).toEqual([]);
    }
  });

  it('reads CRLF and frontmatter', () => {
    expect(
      only(
        block('gantt\r\n  excludes weekend\r\n  T : 2024-01-04, 4d', 'gantt'),
        rule,
      ).map((x) => x.line),
    ).toEqual([2]);
    expect(
      only(
        block(
          '---\ntitle: excludes weekend\n---\ngantt\n  excludes sat',
          'gantt',
        ),
        rule,
      ).map((x) => x.line),
    ).toEqual([5]);
  });
});

describe('gantt-date-format-replaced rule', () => {
  const rule = 'gantt-date-format-replaced';
  const find = (body: string) => only(block(body, 'gantt'), rule);
  const twice =
    'gantt\n  dateFormat DD-MM-YYYY\n  Design : 01-02-2024, 3d\n  dateFormat YYYY-MM-DD\n  Build : 2024-02-05, 5d';

  it('reports a second dateFormat with another format (warn)', () => {
    const w = find(twice);
    expect(w.map((x) => [x.line, x.severity])).toEqual([[4, 'warn']]);
    expect(w[0].message).toBe(
      "`dateFormat` is set again (before: `DD-MM-YYYY`, line 2). mermaid reads every task's dates with the last one, `YYYY-MM-DD`, the tasks above this line too. Keep one `dateFormat`.",
    );
  });

  it('names the last format on every repeat', () => {
    const w = find(
      'gantt\n  dateFormat DD-MM-YYYY\n  dateFormat MM-DD-YYYY\n  A : 01-02-2024, 1d\n  dateformat YYYY-MM-DD',
    );
    expect(w.map((x) => x.line)).toEqual([3, 5]);
    expect(w[0].message).toContain('the last one, `YYYY-MM-DD`');
    expect(w[1].message).toContain('before: `MM-DD-YYYY`, line 3');
  });

  it('leaves one dateFormat, the same one twice, comments and text alone', () => {
    for (const body of [
      'gantt\n  dateFormat YYYY-MM-DD\n  A : 2024-01-01, 1d',
      'gantt\n  dateFormat YYYY-MM-DD\n  A : 2024-01-01, 1d\n  dateFormat YYYY-MM-DD',
      'gantt\n  dateFormat YYYY-MM-DD\n  %% dateFormat DD-MM-YYYY\n  A : 2024-01-01, 1d',
      'gantt\n  title dateFormat DD-MM-YYYY\n  dateFormat YYYY-MM-DD\n  A : 2024-01-01, 1d',
      'gantt\n  dateFormat YYYY-MM-DD\n  section dateFormat X\n  A : 2024-01-01, 1d',
    ]) {
      expect(find(body), body).toEqual([]);
    }
  });

  it('reads uppercase keywords, CRLF and frontmatter', () => {
    expect(
      find(twice.replace('dateFormat YYYY', 'DATEFORMAT YYYY')),
    ).toHaveLength(1);
    expect(find(twice.replaceAll('\n', '\r\n'))[0].message).toContain(
      '(before: `DD-MM-YYYY`, line 2)',
    );
    expect(find(`---\ntitle: x\n---\n${twice}`).map((x) => x.line)).toEqual([
      7,
    ]);
  });
});

describe('gantt task ids outside ASCII', () => {
  const head = 'gantt\n  dateFormat YYYY-MM-DD\n  section 部分\n';

  it.each(LOOKALIKE_NAMES)('keeps %s apart from %s', (name, ascii) => {
    const body = `${head}  任务 :${name}, 2024-01-01, 1d\n  二 :${ascii}, after ${name}, 1d`;
    expect(ruleLines(body, 'gantt', 'gantt-undefined-dependency')).toEqual([]);
    expect(ruleLines(body, 'gantt', 'gantt-duplicate-task-id')).toEqual([]);
  });

  it.each(SCRIPT_NAMES)(
    'still reports what goes wrong under the id %s',
    (name) => {
      expect(
        ruleLines(
          `${head}  T :${name}, 2024-01-01, 1d\n  U :${name}, 2024-01-02, 1d`,
          'gantt',
          'gantt-duplicate-task-id',
        ),
      ).toEqual([5]);
      expect(
        ruleLines(
          `${head}  T :t1, 2024-01-01, 1d\n  U :u1, after ${name}, 1d`,
          'gantt',
          'gantt-undefined-dependency',
        ),
      ).toEqual([5]);
    },
  );
});
