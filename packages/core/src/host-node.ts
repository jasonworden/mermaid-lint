// Registers the Node host. Imported for its side effect by `index.ts`, before
// anything that validates.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setHost } from './host.js';
import { loadMermaid } from './mermaid-source.js';
import { validateWithMerman } from './merman.js';

setHost({
  validateWithMerman,
  loadMermaid,
  files: { exists: existsSync, dirname, resolve },
});
