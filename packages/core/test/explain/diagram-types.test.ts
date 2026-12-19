import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_TYPE_INFO,
  KNOWN_DIAGRAM_TYPES,
  getDiagramTypeInfo,
  isKnownDiagramType,
  nearestDiagramType,
} from '../../src/explain/diagram-types.js';
import { detectDiagramType } from '../../src/type-detect.js';

describe('isKnownDiagramType', () => {
  it('accepts exact keywords, aliases included', () => {
    for (const k of ['flowchart', 'graph', 'stateDiagram', 'venn-beta']) {
      expect(isKnownDiagramType(k)).toBe(true);
    }
  });
  it('accepts the keywords only mermaid 13 recognizes', () => {
    for (const k of ['json', 'json-beta', 'yaml', 'yaml-beta', 'zenuml']) {
      expect(isKnownDiagramType(k)).toBe(true);
    }
  });
  it('is case-sensitive and has no typo tolerance', () => {
    for (const k of ['Flowchart', 'flowchar', 'The', '#', 'unknown', '']) {
      expect(isKnownDiagramType(k)).toBe(false);
    }
  });
});

describe('nearestDiagramType', () => {
  it('corrects a one-character typo', () => {
    expect(nearestDiagramType('flowchat')).toBe('flowchart');
  });
  it('corrects a case-only mismatch', () => {
    expect(nearestDiagramType('sequencediagram')).toBe('sequenceDiagram');
  });
  it('declines when nothing is close', () => {
    expect(nearestDiagramType('xyzchart_nonexistent')).toBeUndefined();
  });
  // It serves mermaid 12's "No diagram type detected", and 12 has none of
  // the types 13 added, so it never suggests one.
  it('never suggests a keyword only mermaid 13 recognizes', () => {
    expect(nearestDiagramType('jsn')).toBeUndefined();
    expect(nearestDiagramType('yml')).toBeUndefined();
    expect(nearestDiagramType('ZenUML')).toBeUndefined();
  });
  it('breaks a real tie deterministically', () => {
    // 'ganh' is distance 2 from both 'gantt' and 'graph'; same length, so
    // the alphabetical rule decides.
    expect(nearestDiagramType('ganh')).toBe('gantt');
  });
});

/**
 * The `packages/docs/syntax/*.md` pages of the mermaid release core pins, read
 * from the mermaid repository at the `mermaid@<version>` tag (each is served at
 * https://mermaid.js.org/syntax/<name>.html). Pinned rather than fetched so
 * the test never touches the network: on a mermaid bump, check this list
 * against the new tag's `packages/docs/syntax` directory and update the version.
 */
const MERMAID_SYNTAX_PAGES: { version: string; slugs: readonly string[] } = {
  version: '13.0.0',
  slugs: [
    'agentflow',
    'all-examples',
    'architecture',
    'block',
    'c4',
    'classDiagram',
    'cynefin',
    'embedded-diagrams',
    'entityRelationshipDiagram',
    'eventmodeling',
    'flowchart',
    'gantt',
    'gitgraph',
    'grid-layout',
    'ishikawa',
    'json',
    'kanban',
    'mindmap',
    'packet',
    'pie',
    'quadrantChart',
    'radar',
    'railroad',
    'requirementDiagram',
    'sankey',
    'sequenceDiagram',
    'stateDiagram',
    'swimlanes',
    'timeline',
    'treeView',
    'treemap',
    'usecase',
    'userJourney',
    'venn',
    'wardley',
    'xyChart',
    'zenuml',
  ],
};

describe('DIAGRAM_TYPE_INFO', () => {
  it('has exactly one entry per keyword, and mermaid 12 knows all but five', () => {
    const keywords = DIAGRAM_TYPE_INFO.map((i) => i.keyword);
    expect(new Set(keywords).size).toBe(keywords.length);
    expect(keywords.filter((k) => !KNOWN_DIAGRAM_TYPES.includes(k))).toEqual([
      'json',
      'json-beta',
      'yaml',
      'yaml-beta',
      'zenuml',
    ]);
  });

  it('is pinned against the syntax pages of the pinned mermaid release', async () => {
    const pkg = JSON.parse(
      await readFile(
        join(fileURLToPath(import.meta.url), '..', '..', '..', 'package.json'),
        'utf8',
      ),
    ) as { dependencies: Record<string, string> };
    expect(
      pkg.dependencies.mermaid,
      'mermaid was bumped: re-check MERMAID_SYNTAX_PAGES against its docs/syntax',
    ).toBe(MERMAID_SYNTAX_PAGES.version);
    const bad = DIAGRAM_TYPE_INFO.filter(
      (i) => !MERMAID_SYNTAX_PAGES.slugs.includes(i.docsSlug),
    ).map((i) => `${i.keyword} -> ${i.docsSlug}`);
    expect(bad, `no such mermaid syntax page: ${bad.join(', ')}`).toEqual([]);
  });

  it('pins each keyword to its docs slug', () => {
    expect(
      Object.fromEntries(DIAGRAM_TYPE_INFO.map((i) => [i.keyword, i.docsSlug])),
    ).toMatchInlineSnapshot(`
      {
        "C4Component": "c4",
        "C4Container": "c4",
        "C4Context": "c4",
        "C4Deployment": "c4",
        "C4Dynamic": "c4",
        "agentflow": "agentflow",
        "agentflow-beta": "agentflow",
        "architecture-beta": "architecture",
        "block": "block",
        "block-beta": "block",
        "classDiagram": "classDiagram",
        "classDiagram-v2": "classDiagram",
        "cynefin-beta": "cynefin",
        "erDiagram": "entityRelationshipDiagram",
        "eventmodeling": "eventmodeling",
        "flowchart": "flowchart",
        "flowchart-elk": "flowchart",
        "gantt": "gantt",
        "gitGraph": "gitgraph",
        "graph": "flowchart",
        "ishikawa-beta": "ishikawa",
        "journey": "userJourney",
        "json": "json",
        "json-beta": "json",
        "kanban": "kanban",
        "mindmap": "mindmap",
        "packet-beta": "packet",
        "pie": "pie",
        "quadrantChart": "quadrantChart",
        "radar-beta": "radar",
        "railroad-abnf-beta": "railroad",
        "railroad-beta": "railroad",
        "railroad-ebnf-beta": "railroad",
        "railroad-peg-beta": "railroad",
        "requirementDiagram": "requirementDiagram",
        "sankey-beta": "sankey",
        "sequenceDiagram": "sequenceDiagram",
        "stateDiagram": "stateDiagram",
        "stateDiagram-v2": "stateDiagram",
        "swimlane-beta": "swimlanes",
        "timeline": "timeline",
        "treeView-beta": "treeView",
        "treemap-beta": "treemap",
        "usecase-beta": "usecase",
        "venn-beta": "venn",
        "wardley-beta": "wardley",
        "xychart-beta": "xyChart",
        "yaml": "json",
        "yaml-beta": "json",
        "zenuml": "zenuml",
      }
    `);
  });

  it('gives aliases one shared type, label and page, and a type that is a keyword', () => {
    for (const info of DIAGRAM_TYPE_INFO) {
      const canonical = getDiagramTypeInfo(info.type);
      expect(canonical, info.keyword).toBeDefined();
      expect(canonical?.type, info.keyword).toBe(info.type);
      expect(canonical?.label, info.keyword).toBe(info.label);
      expect(canonical?.docsSlug, info.keyword).toBe(info.docsSlug);
      expect(info.label.trim(), info.keyword).toBe(info.label);
      expect(info.label.length, info.keyword).toBeGreaterThan(0);
    }
    expect(getDiagramTypeInfo('stateDiagram-v2')).toEqual({
      keyword: 'stateDiagram-v2',
      type: 'stateDiagram',
      label: 'state diagram',
      docsSlug: 'stateDiagram',
    });
    expect(getDiagramTypeInfo('graph')?.type).toBe('flowchart');
  });

  it('is frozen', () => {
    expect(Object.isFrozen(DIAGRAM_TYPE_INFO)).toBe(true);
    expect(DIAGRAM_TYPE_INFO.every((i) => Object.isFrozen(i))).toBe(true);
  });
});

describe('getDiagramTypeInfo', () => {
  // Header aliases mermaid's own detectors accept (C4's five headers,
  // classDiagram-v2, flowchart-elk, block(-beta)), which the formatter
  // also lays out: each must resolve, or a renderer falls back to a
  // generic label for a diagram mermaid renders.
  it.each([
    ['C4Context', 'C4Context'],
    ['C4Container', 'C4Context'],
    ['C4Component', 'C4Context'],
    ['C4Dynamic', 'C4Context'],
    ['C4Deployment', 'C4Context'],
    ['classDiagram-v2', 'classDiagram'],
    ['flowchart-elk TD', 'flowchart'],
    ['block', 'block'],
    ['block-beta', 'block'],
  ])('resolves the %s header to type %s', (header, type) => {
    const info = getDiagramTypeInfo(detectDiagramType(`${header}\n`));
    expect(info?.type).toBe(type);
  });

  it('labels a detected diagram', () => {
    const info = getDiagramTypeInfo(
      detectDiagramType('sequenceDiagram\n  A->>B: hi'),
    );
    expect(info?.label).toBe('sequence diagram');
    expect(info?.docsSlug).toBe('sequenceDiagram');
  });
  it('returns undefined for anything but an exact keyword', () => {
    for (const k of ['unknown', '---', 'Flowchart', 'ZenUML', 'JSON', '']) {
      expect(getDiagramTypeInfo(k)).toBeUndefined();
    }
  });

  // The types mermaid 13 added: each keyword is the one mermaid 13's own
  // `parse` reports as the diagram type, with the `-beta` spelling an alias.
  it.each([
    ['json', 'json'],
    ['json-beta', 'json'],
    ['yaml', 'yaml'],
    ['yaml-beta', 'yaml'],
    ['zenuml', 'zenuml'],
  ])('resolves the %s header to type %s', (header, type) => {
    const info = getDiagramTypeInfo(detectDiagramType(`${header}\n`));
    expect(info?.type).toBe(type);
  });
});
