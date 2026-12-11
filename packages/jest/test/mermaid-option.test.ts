import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jest } from '@jest/globals';
import { makeMermaidProject } from '../../core/test/helpers/mermaid-project.js';
import { defineMermaidTests } from '../index.js';

// A diagram the bundled mermaid rejects (an unterminated edge label). The
// project below is a stub that accepts any text, so these tests register and
// pass only when `mermaid: 'project'` sends the verdict to the project's copy;
// with the option ignored, the bundled parser fails the block.
const tmp = mkdtempSync(join(tmpdir(), 'mermaid-lint-jest-option-'));
const file = join(tmp, 'doc.md');
writeFileSync(
  file,
  '# Test\n\n```mermaid\nflowchart LR\n  A -->|broken label B\n```\n',
);
const project = await makeMermaidProject({ version: '12.9.0' });
// Read at lint time, not at registration.
jest.spyOn(process, 'cwd').mockReturnValue(project);

defineMermaidTests({ paths: [file], mermaid: 'project' });
