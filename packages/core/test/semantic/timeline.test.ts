import { describe, expect, it } from 'vitest';
import { block, only } from './helpers.js';

describe('timeline-empty-section rule', () => {
  function timelineBlock(body: string): Block {
    return block(body, 'timeline');
  }

  it('returns [] when every section has an entry', () => {
    const b = timelineBlock(
      'timeline\n  section A\n    2002 : X\n  section B\n    2004 : Y',
    );
    expect(only(b, 'timeline-empty-section')).toEqual([]);
  });

  it('flags a section with no entries', () => {
    const b = timelineBlock(
      'timeline\n  section A\n    2002 : X\n  section Empty',
    );
    const warnings = only(b, 'timeline-empty-section');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].message).toContain('`Empty`');
    expect(warnings[0].line).toBe(4);
  });

  it('does not treat a title as a section entry', () => {
    const b = timelineBlock('timeline\n  title History\n  section Empty');
    const warnings = only(b, 'timeline-empty-section');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toContain('`Empty`');
  });
});

describe('timeline-empty-event rule', () => {
  function timelineBlock(body: string): Block {
    return block(body, 'timeline');
  }

  it('returns [] for periods with non-empty events', () => {
    const b = timelineBlock(
      'timeline\n  2002 : LinkedIn\n  2004 : Facebook : Google',
    );
    expect(only(b, 'timeline-empty-event')).toEqual([]);
  });

  it('does not flag a bare period with no events', () => {
    const b = timelineBlock('timeline\n  2002\n  2004 : Facebook');
    expect(only(b, 'timeline-empty-event')).toEqual([]);
  });

  // mermaid reads a line ending in `:` as going on: the next line
  // becomes more events of this period, and its own period is lost.
  it('says a trailing colon swallows the next line', () => {
    const b = timelineBlock(
      'timeline\n  2019 : Prototype built :\n  2021 : Public launch',
    );
    for (const [finding] of [only(b, 'timeline-empty-event')]) {
      expect(finding.line).toBe(2);
      expect(finding.message).toContain(
        'mermaid reads line 3 as more events of this period',
      );
    }
    // CRLF line endings, a section or a title below: the same.
    for (const body of [
      'timeline\r\n  2019 : Prototype built :\r\n  2021 : Public launch\r\n',
      'timeline\n  2019 : Prototype built :\n  section Later\n  2021 : Launch',
      'timeline\n  2019 : Prototype built :\n  title History',
    ]) {
      const found = only(timelineBlock(body), 'timeline-empty-event');
      expect(
        found.map((f) => f.line),
        body,
      ).toEqual([2]);
      expect(found[0].message, body).toContain('reads line 3');
    }
  });

  it('names the line below a comment, which mermaid skips', () => {
    const b = timelineBlock(
      'timeline\n  2019 : Prototype built :\n  %% note\n  2021 : Public launch',
    );
    const [finding] = only(b, 'timeline-empty-event');
    expect(finding.message).toContain('reads line 4 as more events');
  });

  it('says an empty bubble, not a swallowed line, where nothing is read on', () => {
    for (const body of [
      // Spaces after the `:` are the event's whitespace and its blank text.
      'timeline\n  2019 : Prototype built :  \n  2021 : Public launch',
      // The next line opens with `:`: a blank event, then that line's.
      'timeline\n  2019 : Prototype built :\n      : More\n  2021 : Launch',
    ]) {
      const found = only(timelineBlock(body), 'timeline-empty-event');
      expect(found, body).toHaveLength(1);
      expect(found[0].message, body).toContain('empty event bubble');
    }
  });

  it('leaves a trailing colon in a comment or the fixed period alone', () => {
    for (const body of [
      'timeline\n  %% 2019 : Prototype built :\n  2021 : Public launch',
      'timeline\n  2019 : Prototype built\n  2021 : Public launch',
    ]) {
      expect(only(timelineBlock(body), 'timeline-empty-event'), body).toEqual(
        [],
      );
    }
  });

  // An event with no text at all is a syntax error, which
  // mermaid reports; the rule describes no drawing for it.
  it('leaves an event mermaid rejects to its syntax error', () => {
    for (const body of [
      'timeline\n  2002 : : Facebook',
      'timeline\n  2019 : a : : b',
      // Nothing follows on the last line, or only a blank line.
      'timeline\n  2004 : Twitter :',
      'timeline\n  2019 : a :\n\n  2020 : c',
      'timeline\n  2019 : a :\n  %% note',
      // A tab is the event's whitespace, and no text follows it.
      'timeline\n  2019 : a :\t\n  2020 : c',
    ]) {
      const b = timelineBlock(body);
      expect(only(b, 'timeline-empty-event'), body).toEqual([]);
    }
  });

  it('reads a `:` before anything but whitespace as event text', () => {
    // mermaid draws the event `a ::b`.
    const b = timelineBlock('timeline\n  2019 : a ::b');
    expect(only(b, 'timeline-empty-event')).toEqual([]);
  });

  it('does not flag a leading-colon continuation event', () => {
    const b = timelineBlock('timeline\n  2002 : LinkedIn\n       : Facebook');
    expect(only(b, 'timeline-empty-event')).toEqual([]);
  });
});

describe('timeline-no-entries rule', () => {
  function timelineBlock(body: string): Block {
    return block(body, 'timeline');
  }

  it('returns [] when the timeline has time periods', () => {
    const b = timelineBlock('timeline\n  2002 : LinkedIn');
    expect(only(b, 'timeline-no-entries')).toEqual([]);
  });

  it('returns [] when the timeline has a section (covered by empty-section)', () => {
    const b = timelineBlock('timeline\n  section A');
    expect(only(b, 'timeline-no-entries')).toEqual([]);
  });

  it('flags a timeline with only a title', () => {
    const b = timelineBlock('timeline\n  title Just a title');
    const warnings = only(b, 'timeline-no-entries');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].severity).toBe('warn');
    expect(warnings[0].line).toBe(1);
  });
});

describe('timeline accessible text', () => {
  it('is no time period: a blank one is not an empty event', () => {
    for (const keyword of ['accTitle', 'accDescr', 'ACCDESCR']) {
      const b = block(
        `timeline\n  ${keyword}:\n  2001: a\n  2002: b`,
        'timeline',
      );
      expect(only(b, 'timeline-empty-event'), keyword).toEqual([]);
    }
    const b = block('timeline\n  section A\n  accTitle: x', 'timeline');
    expect(only(b, 'timeline-empty-section')).toHaveLength(1);
  });
});
